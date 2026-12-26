// Run after building. An explicit Worker or template path is optional.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(process.argv[2] || path.join(__dirname,'../dist/_worker.js'),'utf8');
const start = source.lastIndexOf('const GOODS=');
const end = source.indexOf('function publicId', start);
assert.ok(start >= 0 && end > start, 'Could not locate the game engine');
const rolls = [];
const {createGame,addPlayer,action,view,upgradeRoom} = new Function('crypto',
  source.slice(start,end)+'\nreturn {createGame,addPlayer,action,view,upgradeRoom}')({
    getRandomValues(buf) {
      if (!rolls.length) return crypto.getRandomValues(buf);
      assert.equal(buf.length,1);
      buf[0] = rolls.shift()-1;
      return buf;
    },
  });

function fixture() {
  const s = createGame('C0FFEE');
  for (const id of ['a','b','c']) addPlayer(s,id,id);
  assert.deepEqual(view(s,'a').production,[]);
  delete s.production;
  assert.deepEqual(upgradeRoom(s).production,[], 'Older rooms need an empty harvest');
  s.phase='roll';
  s.robber=9;
  // Put both sixes on distant corners, keeping real tile and vertex indices.
  for (const tile of s.board.tiles) if (tile.number===6) tile.number=3;
  const left = s.board.tiles[0], right = s.board.tiles[18];
  Object.assign(left,{number:6,kind:'timber'});
  Object.assign(right,{number:6,kind:'ore'});
  const [a,,b]=left.ids, [c]=right.ids;
  s.sites[a]={owner:'a',level:2};
  s.sites[b]={owner:'b',level:1};
  s.sites[c]={owner:'c',level:1};
  return {s,a,b,c};
}

function roll(s,expected,second=3) {
  const before=s.players.map(p=>p.hand.slice());
  rolls.push(3,second);
  action(s,s.players[s.turn].id,{type:'roll'});
  assert.deepEqual(s.production,expected);
  // The same events appear to everyone without revealing any private fields.
  for (const p of s.players) {
    const publicState=view(s,p.id);
    assert.deepEqual(publicState.production,expected);
    const actual=p.hand.map((n,i)=>n-before[s.players.indexOf(p)][i]);
    const paid=[0,0,0,0,0];
    for (const {tile,at,count} of publicState.production) {
      assert.ok(s.board.tiles[tile].ids.includes(at));
      assert.notEqual(tile,s.robber);
      if (s.sites[at].owner===p.id) paid[s.board.tiles[tile].kind==='timber'?0:4]+=count;
    }
    assert.deepEqual(actual,paid);
  }
}

{
  const {s,a,b,c}=fixture();
  roll(s,[{tile:0,at:a,count:2},{tile:0,at:b,count:1},{tile:18,at:c,count:1}]);
  const saved=structuredClone(s.production);
  action(s,'a',{type:'end'});
  assert.deepEqual(view(upgradeRoom(JSON.parse(JSON.stringify(s))),'b').production,saved);
  roll(s,[],4); // Seven replaces the previous harvest even with no production.
}
{
  const {s,c}=fixture();
  s.robber=0;
  roll(s,[{tile:18,at:c,count:1}]);
}
{
  const {s,c}=fixture();
  s.players[2].hand[0]=17;
  roll(s,[{tile:18,at:c,count:1}]); // Two claimants, only two of three timber left.
}
{
  const {s,a,b,c}=fixture();
  s.sites[b].owner='a';
  s.players[2].hand[0]=18;
  roll(s,[{tile:0,at:a,count:1},{tile:18,at:c,count:1}]);
}
{
  const {s,b}=fixture();
  delete s.sites[b];
  s.players[1].hand=[19,0,0,0,19];
  roll(s,[]);
}
console.log('Production passed public payouts, blocked tiles, shortages, persistence and seven.');
