// node tests/steal.cjs after building, or pass a Worker template for source checks.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(process.argv[2] || path.join(__dirname,'../dist/_worker.js'),'utf8');
const start = source.lastIndexOf('const GOODS=');
const end = source.indexOf('function publicId',start);
assert(start>=0 && end>start);
const draws = [];
const {createGame,addPlayer,action,view} = new Function('crypto',
  source.slice(start,end)+'\nreturn {createGame,addPlayer,action,view}')({
    getRandomValues(buf){
      if (!draws.length) return crypto.getRandomValues(buf);
      assert.equal(buf.length,1);
      buf[0]=draws.shift();
      return buf;
    },
  });
const base=createGame('F00D42');
for(const id of ['a','b','c','d']) addPlayer(base,id,id);
const at=(base.robber+1)%base.board.tiles.length;
const [v,,w,,u]=base.board.tiles[at].ids;
base.sites[v]={owner:'b',level:1};
base.sites[u]={owner:'a',level:1};
base.players[0].hand=[0,0,1,0,0];
base.players[1].hand=[2,1,0,0,1];
base.players[1].cards=['Point','Knight'];
base.players[1].fresh=['Monopoly'];
base.phase='roll';
function seven(s){
  draws.push(2,3);
  action(s,'a',{type:'roll'});
  assert.deepEqual(s.dice,[3,4]);
  assert.equal(s.phase,'robber');
}
function reject(s,extra,who='a'){
  const before=structuredClone(s);
  assert.throws(()=>action(s,who,{type:'move',at,...extra}));
  assert.deepEqual(s,before);
}
{
  const s=structuredClone(base);
  s.players[1].hand.fill(0);
  seven(s);
  assert.deepEqual(view(s,'a').targets[at],[],'Private development cards are ineligible');
  reject(s,{target:'b',pick:0});
  const players=structuredClone(s.players);
  action(s,'a',{type:'move',at});
  assert.deepEqual(s.players,players);
  assert.equal(s.phase,'build');
  assert.equal(s.robber,at);
  assert.doesNotMatch(s.transcript.at(-1),/stole/);
}
{
  const s=structuredClone(base);
  seven(s);
  assert.deepEqual(view(s,'a').targets[at],['b']);
  for(const pick of [undefined,null,false,-1,.5,4,'0',{},[0]])reject(s,{target:'b',pick});
  for(const target of [undefined,null,'a','c','d','me','absent'])reject(s,{target,pick:0});
  reject(s,{target:'b',pick:0},'d');
  reject(s,{target:'b',pick:0,at:s.robber});

  // Fisher-Yates swapping each tail with slot zero maps [0,0,1,4] to
  // [0,1,4,0]. All four slots must work, including both copies of timber.
  let spectator;
  for(const [pick,good] of [0,1,4,0].entries()){
    const trial=structuredClone(s);
    draws.push(0,0,0);
    action(trial,'a',{type:'move',at,target:'b',pick});
    assert.equal(draws.length,0);
    const expected=structuredClone(s.players);
    expected[0].hand[good]++;
    expected[1].hand[good]--;
    assert.deepEqual(trial.players,expected);
    assert.deepEqual(view(trial,'a').hand,expected[0].hand);
    assert.deepEqual(view(trial,'b').hand,expected[1].hand);
    assert.deepEqual(trial.deck,s.deck);
    const observer=view(trial,'d');
    assert.equal(observer.players[1].hand,undefined);
    assert.equal(observer.players[1].cards,undefined);
    assert.equal(observer.players[1].fresh,undefined);
    // Every pick yields an identical complete third-party state, including logs.
    spectator??=observer;
    assert.deepEqual(observer,spectator);
    reject(trial,{target:'b',pick});
  }
}
for(const phase of ['roll','build']){
  const s=structuredClone(base);
  s.phase=phase;
  s.players[0].cards=['Knight'];
  s.players[2].hand=[0,0,0,1,0];
  s.sites[w]={owner:'c',level:2};
  action(s,'a',{type:'play',card:'Knight'});
  assert.deepEqual(view(s,'a').targets[at],['b','c']);
  reject(s,{pick:0});
  reject(s,{target:'c',pick:1});
  reject(s,{target:'d',pick:0});
  const untouched=structuredClone(s.players[1]);
  action(s,'a',{type:'move',at,target:'c',pick:0});
  assert.deepEqual(s.players[1],untouched);
  assert.equal(s.players[0].hand[3],1);
  assert.equal(s.players[2].hand[3],0);
  assert.equal(s.phase,phase);
  assert.equal(s.players[0].army,1);
  reject(s,{target:'c',pick:0});
}
console.log('Robber passed hidden positions, private hands, no target, multiple targets, seven, Knight and duplicate moves.');
