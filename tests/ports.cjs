// Pass an optional Worker path, or run after building from any working directory.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(process.argv[2] || path.join(__dirname,'../dist/_worker.js'),'utf8');
const start = source.lastIndexOf('const GOODS=');
const end = source.indexOf('function publicId',start);
assert.ok(start>=0 && end>start,'Could not locate the game engine');
let now = 1700000000000;
const {createGame,upgradeRoom,addPlayer,action,view} = new Function('Date',
  source.slice(start,end)+'\nreturn {createGame,upgradeRoom,addPlayer,action,view}')({now:()=>now});
const s = createGame('ABC123');
const players = ['a','b','c','d'];
for(const id of players)addPlayer(s,id,id);
assert.equal(s.portTrip,null);
delete s.portTrip;
assert.equal(upgradeRoom(s).portTrip,null);
s.phase='build';
const [a,b] = s.players;
const ports=s.board.ports;
const generic=ports.findIndex(p=>p.kind===-1);
const specialized=ports.findIndex(p=>p.kind===0);
const foreign=ports.findIndex(p=>p.kind===1);
const trade=(give,want)=>action(s,'a',{type:'market',give,want,port:foreign,seq:99,at:1});
function check(expected){
  const snapshot=upgradeRoom(JSON.parse(JSON.stringify(s)));
  for(const id of players)assert.deepEqual(view(snapshot,id).portTrip,expected);
}

// Another player's matching port never grants a discount or launches a trip.
s.sites[ports[foreign].a]={owner:'b',level:1};
a.hand=[4,7,0,0,0];
assert.equal(view(s,'a').rates[1],4);
trade(1,4);
assert.deepEqual(a.hand,[4,3,0,0,1]);
check(null);

// Either endpoint qualifies, including an upgraded haven.
s.sites[ports[generic].a]={owner:'a',level:1};
s.sites[ports[specialized].b]={owner:'a',level:2};
assert.deepEqual(view(s,'a').rates,[2,3,3,3,3]);
trade(1,3);
assert.deepEqual(a.hand,[4,0,0,1,1]);
const first={seq:1,port:generic,give:1,get:3,at:now};
check(first);
assert.throws(()=>trade(1,4),/Not enough goods/);
assert.throws(()=>trade(0,0),/different available goods/);
b.hand[2]=19;
assert.throws(()=>trade(0,2),/different available goods/);
assert.throws(()=>action(s,'b',{type:'market',give:2,want:3}),/Wait for your turn/);
assert.deepEqual(a.hand,[4,0,0,1,1]);
check(first);

// A specialist wins over a generic port. Same-timestamp trades get distinct IDs.
now+=100;
trade(0,4);
check({seq:2,port:specialized,give:0,get:4,at:now});
trade(0,4);
const last={seq:3,port:specialized,give:0,get:4,at:now};
assert.deepEqual(a.hand,[0,0,0,1,3]);
check(last);
action(s,'a',{type:'end'});
s.phase='build';
action(s,'b',{type:'market',give:2,want:0});
assert.equal(b.hand[2],15);
check(last);
console.log('Port trips passed ownership, rate selection, observer views, rejection, sequence and ordinary bank trades.');
