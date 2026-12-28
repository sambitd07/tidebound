const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict');
const source=fs.readFileSync(path.join(__dirname,'../src/worker.template.js'),'utf8');
const rules=source.slice(source.indexOf('const GOODS='),source.indexOf('function publicId'));
const rolls=[];
const {createGame,addPlayer,action,view,goodSite,upgradeRoom}=new Function('crypto',rules+
  '\nreturn {createGame,addPlayer,action,view,goodSite,upgradeRoom}')({
  randomUUID:()=>crypto.randomUUID(),
  getRandomValues(buf){
    if(!rolls.length)return crypto.getRandomValues(buf);
    assert.equal(buf.length,1);
    buf[0]=rolls.shift()-1;
    return buf;
  }
});
function seat(s){const id='seat'+s.players.length;addPlayer(s,id,id)}
function act(s,type,params={}){action(s,s.players[s.turn].id,{type,...params})}
function expanded(n){
  const s=createGame('C0FFEE',true);
  for(let i=0;i<n;i++)seat(s);
  return s;
}
assert.throws(()=>createGame('ABC123','true'),/board size/);
{
  const s=createGame('ABC123');
  for(let i=0;i<4;i++)seat(s);
  assert.throws(()=>seat(s),/full/);
  assert.throws(()=>action(s,'seat1',{type:'reroll',expanded:true}),/host/);
  assert.throws(()=>act(s,'reroll',{expanded:1}),/board size/);
  act(s,'reroll',{expanded:true});
  assert.equal(s.board.tiles.length,30);
  assert.throws(()=>act(s,'start'),/five/);
  act(s,'reroll',{expanded:false});
  assert.equal(s.board.tiles.length,19);
  assert.equal(s.deck.length,25);
  delete s.expanded;
  delete s.starter;
  delete s.paired;
  delete s.primary;
  upgradeRoom(s);
  rolls.push(1,1,1); // Swap each successive seat with the first.
  act(s,'start');
  assert.equal(s.turn,0);
  assert.deepEqual(s.players.map(p=>p.id),['seat1','seat2','seat3','seat0']);
  assert.throws(()=>action(s,'seat0',{type:'camp',at:0}),/turn/);
  assert.equal(view(s,'seat1').players[0].id,'me');
  assert.equal(s.expanded,false);
  assert.equal(s.paired,false);
}
for(const n of [5,6]){
  const s=expanded(n);
  assert.equal(new Set(s.players.map(p=>p.color)).size,n);
  assert.throws(()=>act(s,'reroll',{expanded:false}),/Too many/);
  if(n===6)assert.throws(()=>seat(s),/full/);
  const before=s.board.variant;
  act(s,'reroll');
  assert.notEqual(s.board.variant,before);
  assert.equal(s.board.tiles.length,30);
  assert.equal(s.board.tiles[s.robber].kind,'desert');
  assert.deepEqual(view(s,'seat0').stock,Array(5).fill(24));
  assert.equal(s.deck.length,34);
  for(const [card,count] of Object.entries({Knight:20,Point:5,Invention:3,'Road Building':3,Monopoly:3}))
    assert.equal(s.deck.filter(c=>c===card).length,count);
  // Two leaders tie, last seat wins the tiebreak and starts setup.
  rolls.push(...Array(n-1).fill(1),6,6,...Array(2*(n-2)).fill(1),6,6,2,2,3,3);
  act(s,'start');
  assert.equal(s.starter,n-1);
  assert.equal(s.players[0].id,'seat1');
  assert.equal(rolls.length,0);
  const forward=s.players.map((_,i)=>(n-1+i)%n);
  for(const index of [...forward,...forward.toReversed()]){
    assert.equal(s.turn,index);
    const at=s.board.vertices.findIndex((_,v)=>goodSite(s,v));
    act(s,'camp',{at});
    act(s,'trail',{at:s.board.edges.findIndex(e=>e.a===at||e.b===at)});
  }
  assert.equal(Object.keys(s.sites).length,2*n);
  assert.equal(Object.keys(s.trails).length,2*n);
  assert.equal(s.phase,'roll');
  for(const primary of forward){
    assert.equal(s.round,1);
    assert.equal(s.turn,primary);
    assert.equal(s.primary,primary);
    assert.equal(s.paired,false);
    rolls.push(1,1);
    act(s,'roll');
    const p=s.players[s.turn], q=s.players[(primary+3)%n];
    p.hand=[1,0,0,0,0];
    act(s,'offer',{to:q.id,give:[1,0,0,0,0],want:[0,1,0,0,0]});
    act(s,'end');
    assert.equal(s.offers.length,0);
    assert.equal(s.turn,(primary+3)%n);
    assert.equal(s.primary,primary);
    assert.equal(s.paired,true);
    assert.deepEqual(s.dice,[1,1]);
    assert.equal(s.phase,'build');
    assert.throws(()=>act(s,'roll'),/rolled/);
    assert.throws(()=>act(s,'offer'),/only/);
    assert.throws(()=>act(s,'accept'),/closed/);
    assert.throws(()=>action(s,p.id,{type:'end'}),/turn/);
    q.hand=[4,0,1,1,1];
    act(s,'market',{give:0,want:1});
    assert.equal(q.hand[1],1);
    s.deck.push('Monopoly');
    q.cards=['Invention','Knight'];
    act(s,'dev');
    assert.throws(()=>act(s,'play',{card:'Monopoly',good:0}),/unavailable/);
    act(s,'play',{card:'Invention',goods:[0,0,2,0,0]});
    assert.throws(()=>act(s,'play',{card:'Knight'}),/unavailable/);
    act(s,'end');
    assert(q.cards.includes('Monopoly'));
    assert.equal(s.dice,null);
    assert.equal(s.phase,'roll');
  }
  assert.equal(s.round,2);
  assert.equal(s.turn,n-1);
}
{
  const s=expanded(5);
  s.phase='build';
  s.players[0].hand=[24,0,0,0,0];
  act(s,'offer',{to:'seat1',give:[24,0,0,0,0],want:[0,1,0,0,0]});
  assert.throws(()=>act(s,'offer',{to:'seat1',give:[24,0,0,0,0],want:[0,25,0,0,0]}),/Invalid/);
  act(s,'end');
  s.players[3].hand=[0,0,1,1,1];
  for(let k=0;k<5;k++)s.sites[k]={owner:'seat3',level:k<4?2:1};
  s.deck.push('Point');
  act(s,'dev');
  assert.equal(s.winner,'seat3');
  assert.equal(s.phase,'finished');
}
{
  const s=expanded(6);
  s.phase='build';
  // Both seats have nine points, the primary reaches ten before the handoff.
  for(let k=0;k<10;k++)s.sites[k]={owner:k<5?'seat0':'seat3',level:k%5<4?2:1};
  s.players[0].hand=[0,0,1,1,1];
  s.deck.push('Point');
  act(s,'dev');
  assert.equal(s.winner,'seat0');
  assert.throws(()=>act(s,'end'),/phase/);
}
console.log('Passed 5/6-player opening rolls, setup, stock, deck, paired turns, trades and victories.');
