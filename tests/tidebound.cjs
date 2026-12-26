const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const source=fs.readFileSync(process.argv[2]||path.join(__dirname,'../src/worker.template.js'),'utf8');
const code=source.slice(source.indexOf('const GOODS='),source.indexOf('function publicId'));
const dice=[];
const {createGame,addPlayer,action,view,awards,rate,points}=new Function('crypto',code+'\nreturn {createGame,addPlayer,action,view,awards,rate,points}')({
 getRandomValues(buf){if(!dice.length)return globalThis.crypto.getRandomValues(buf);buf[0]=dice.shift();return buf}
});
function game(){
 const s=createGame('ABC123');
 for(const id of ['a','b','c'])addPlayer(s,id,id);
 s.phase='build';return s;
}
{
 const s=game(),[a,b,c]=s.players;
 a.army=2;awards(s);assert.equal(s.largest,null);
 a.army=3;awards(s);assert.equal(s.largest,'a');
 b.army=3;awards(s);assert.equal(s.largest,'a');
 b.army=4;awards(s);assert.equal(s.largest,'b');
 s.board.edges=Array.from({length:11},(_,i)=>({a:i,b:i+1}));
 for(let i=0;i<5;i++)s.trails[i]='a';
 awards(s);assert.equal(s.longest,'a');assert.equal(points(s,'a'),2);
 for(let i=6;i<11;i++)s.trails[i]='c';
 awards(s);assert.equal(s.longest,'a');
 s.sites[2]={owner:'b',level:1};awards(s);assert.equal(a.length,3);assert.equal(s.longest,'c');
 s.sites[8]={owner:'b',level:1};awards(s);assert.equal(s.longest,null);
 s.board.edges=[{a:0,b:1},{a:1,b:2},{a:2,b:3},{a:3,b:0},{a:0,b:4},{a:4,b:5}];
 s.sites={};s.trails=Object.fromEntries(s.board.edges.map((_,i)=>[i,'a']));awards(s);
 assert.equal(a.length,6);assert.equal(s.longest,'a');
}
{
 const s=game(),[a,b,c]=s.players;
 s.phase='roll';a.hand=[7,0,0,0,0];b.hand=[0,9,0,0,0];c.hand=[0,0,8,0,0];
 dice.push(2,3);action(s,'a',{type:'roll'});assert.equal(s.phase,'discard');assert.deepEqual(s.due,{b:4,c:4});
 assert.equal(view(s,'a').discard,0);assert.equal(view(s,'b').discard,4);assert.equal(view(s,'b').due,undefined);
 const discard=(id,goods)=>action(s,id,{type:'discard',goods});
 assert.throws(()=>discard('b',[0,3,0,0,0]));assert.throws(()=>discard('b',[1,3,0,0,0]));
 discard('c',[0,0,4,0,0]);assert.throws(()=>discard('c',[0,0,4,0,0]));
 assert.throws(()=>action(s,'a',{type:'end'}));discard('b',[0,4,0,0,0]);assert.equal(s.phase,'robber');
 assert.throws(()=>action(s,'a',{type:'move',at:s.robber}));
 const at=(s.robber+1)%19,[v,w]=s.board.tiles[at].ids;
 s.sites[v]={owner:'b',level:1};s.sites[w]={owner:'c',level:1};
 assert.throws(()=>action(s,'a',{type:'move',at}));
 assert.throws(()=>action(s,'a',{type:'move',at,target:'c'}),/face-down/);
 action(s,'a',{type:'move',at,target:'c',pick:3});assert.equal(s.phase,'build');assert.equal(c.hand[2],3);assert.equal(a.hand[2],1);
}
{
 const s=game(),[a,b]=s.players,ports=s.board.ports;
 assert.equal(new Set(ports.flatMap(p=>[p.a,p.b])).size,18);
 assert.equal(rate(s,'a',0),4);s.sites[ports.find(p=>p.kind===-1).a]={owner:'a',level:1};
 assert.equal(rate(s,'a',0),3);s.sites[ports.find(p=>p.kind===0).b]={owner:'a',level:2};
 assert.equal(rate(s,'a',0),2);assert.equal(rate(s,'a',1),3);assert.equal(rate(s,'b',0),4);
 a.hand[0]=2;b.hand[1]=19;assert.throws(()=>action(s,'a',{type:'market',give:0,want:1}));
 b.hand[1]--;action(s,'a',{type:'market',give:0,want:1});assert.deepEqual(a.hand,[0,1,0,0,0]);
}
{
 const s=game(),[a]=s.players;
 for(let i=0;i<4;i++)s.sites[i]={owner:'a',level:2};
 a.cards=['Point'];a.hand=[0,0,1,1,1];s.deck=['Point'];
 assert.equal(view(s,'a').players[0].points,9);assert.equal(view(s,'b').players[0].points,8);
 action(s,'a',{type:'dev'});assert.equal(s.phase,'finished');assert.equal(s.winner,'a');assert.equal(view(s,'b').players[0].points,10);
 assert.throws(()=>action(s,'a',{type:'end'}));
}
console.log('Passed award ties, interrupted roads, loops, discard obligations, victim selection, ports, shortages, hidden scoring, and victory.');
