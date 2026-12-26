// Node 24. Run against the built Worker, or pass a template path for source-only checks.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {DatabaseSync} = require('node:sqlite');
const source = fs.readFileSync(process.argv[2] || path.join(__dirname,'../dist/_worker.js'),'utf8')
  .replace(/__(?:GAME_HTML|GAME_LOGIN)__/g,'""')
  .replace('export default {async fetch','return {async fetch');
let now = Date.now();
const worker = new Function('Date',source)({now:()=>now});
const db = new DatabaseSync(':memory:');
const env = {
  SESSION_SIGNING_KEY:crypto.randomUUID(),
  TIDEBOUND_PASSWORD:crypto.randomUUID(),
  GAME_DB:{
    prepare(query){
      const stmt = db.prepare(query);
      let args=[];
      return {
        bind(...values){args=values;return this},
        first(){return stmt.get(...args)??null},
        run(){return {meta:stmt.run(...args)}},
      };
    }
  }
};
const origin='https://example.test';
const request=(path,options)=>worker.fetch(new Request(origin+'/catan'+path,options),env);
async function login(){
  const res=await request('',{method:'POST',headers:{Origin:origin},
    body:new URLSearchParams({password:env.TIDEBOUND_PASSWORD})});
  assert.equal(res.status,303);
  return res.headers.get('Set-Cookie').split(';')[0];
}
async function send(cookie,data,status=200,from=origin){
  const res=await request('/api',{method:'POST',headers:{
    Cookie:cookie,Origin:from,'Content-Type':'application/json'
  },body:JSON.stringify(data)});
  const payload=await res.json();
  assert.equal(res.status,status,payload.error||'Unexpected success');
  assert.match(res.headers.get('Cache-Control'),/no-store/);
  return payload;
}
const pose=(t,x=0)=>({x,y:.2,z:-1,heading:.1,pitch:-.05,gait:.6,sprint:.8,slide:.1,
  jumpHeight:0,stridePhase:3,grounded:true,moveForward:-1,moveRight:0,t});
const walk=Array.from({length:10},(_,i)=>pose(i*50,i/10));


async function test(){
  const [a,b,c,d,outsider]=await Promise.all(Array.from({length:5},login));
  const room=(await send(a,{type:'create',name:'A'})).code;
  await send(b,{type:'join',room,name:'B'});
  await send(c,{type:'join',room,name:'C'});
  const last=await send(d,{type:'join',room,name:'D'});
  const poll=()=>request('/api?room='+room,{headers:{Cookie:a}});
  const initial=await poll();
  const [aid,bid,cid]=last.players.map(p=>p.id);
  const did=(await initial.json()).players[3].id;
  const original=db.prepare('SELECT * FROM tidebound_v2_rooms WHERE code=?').get(room);
  function post(who,signals=[],frames=[],status=200,extra={}){
    return send(who,{type:'presence',room,frames,signals,...extra},status);
  }
  const inbox=async who=>(await post(who)).signals||[];
  const offer={to:bid,type:'offer',key:crypto.randomUUID(),sdp:'v=0\r\ns=demo\r\n'};
  const incoming=({to,...message},from=aid)=>({from,...message});
  await post('',[offer],walk,401);
  await post(outsider,[offer],walk,403);
  await post(a,[offer],[],400,{leave:true});
  for(const changed of [{key:'bad'}, {type:'candidate'}, {from:cid}, {to:aid}, {to:'unknown'},
    {sdp:''}, {sdp:'x'.repeat(24577)}, {sdp:32}]){
    await post(a,[{...offer,...changed}],[],400);
  }
  await post(a,[offer,offer],[],400);
  await post(a,[null],[],400);
  await post(a,[offer],[],413,{padding:'p'.repeat(98304)});
  await send(a,{type:'chat',room,text:'q'.repeat(9000)},413);
  // No mailbox writes for an absent recipient or sender.
  await post(a,[offer],walk);
  await post(b,[],walk);
  assert.deepEqual(await inbox(b),[]);
  await post(c,[offer]);
  await post(c,[],walk);
  await post(d,[],walk);
  assert.deepEqual(await inbox(b),[]);

  // Non-trickle SDP can exceed both the ordinary API limit and 32 KiB in a batch.
  const batch=[bid,cid,did].map((to,i)=>({...offer,to,sdp:'v=0\r\ns='+i+'x'.repeat(15000)}));
  await post(a,batch);
  const board=await request('/api?room='+room+'&presence=1',{headers:{Cookie:b}});
  const passive=await board.json();
  assert.equal(passive.peers.length,3);
  assert.equal(passive.signals,undefined);
  assert.ok(!JSON.stringify(passive).includes(offer.key),'GET must not return private session descriptions');
  for(const peer of passive.peers)assert.deepEqual(Object.keys(peer).sort(),['age','frames','id','seq']);
  assert.deepEqual(await inbox(a),[]);
  for(const [i,cookie] of [b,c,d].entries())assert.deepEqual(await inbox(cookie),[incoming(batch[i])]);
  const answer={...offer,to:aid,type:'answer',sdp:'v=0\r\ns=answer\r\n'};
  await post(b,[answer]);
  assert.deepEqual(await inbox(a),[incoming(answer,bid)]);
  assert.deepEqual(await inbox(b),[incoming(batch[0])]);
  const replace={...offer,key:crypto.randomUUID()};
  now+=499;
  await post(a,[replace]);
  assert.deepEqual(await inbox(b),[incoming(batch[0])]);
  now++;
  await post(a,[replace]);
  assert.deepEqual(await inbox(b),[incoming(replace)]);
  const count=()=>db.prepare('SELECT count(*) AS n FROM tidebound_signals').get().n;
  assert.equal(count(),4);
  const second=(await send(a,{type:'create',name:'A'})).code;
  await send(b,{type:'join',room:second,name:'B'});
  for(const cookie of [a,b])assert.deepEqual((await post(cookie,[],walk,200,{room:second})).signals||[],[]);
  assert.deepEqual(db.prepare('SELECT * FROM tidebound_v2_rooms WHERE code=?').get(room),original);
  assert.equal((await poll()).headers.get('ETag'),initial.headers.get('ETag'));

  // Keep peers alive while an offer expires. Retrying identical SDP does not renew it.
  for(const ms of [3500,4000,4000,3499]){
    now+=ms;
    await post(a,[],walk);
    await post(b,[],walk);
  }
  await post(a,[replace]);
  assert.deepEqual(await inbox(b),[incoming(replace)]);
  now++;
  assert.deepEqual(await inbox(b),[]);
  assert.equal(count(),0);
  await post(a,[offer]);
  assert.deepEqual(await inbox(b),[incoming(offer)]);
  await post(a,[],[],200,{leave:true});
  assert.deepEqual(await inbox(b),[]);
  assert.equal(count(),0);
  now+=150;
  await post(a,[offer],walk);
  assert.deepEqual(await inbox(b),[incoming(offer)]);
  now+=3000;
  await post(a,[],walk);
  now+=2000;
  assert.deepEqual(await inbox(b),[],'Inactive receiver saw pending SDP');
  await post(b,[],walk);
  now+=3000;
  assert.deepEqual(await inbox(b),[],'Inactive sender remained visible');
  now+=15000;
  await post(a,[],walk,200,{room:second});
  await post(b,[],walk,200,{room:second});
  await post(a,[offer],[],200,{room:second});
  assert.equal(count(),1,'Fresh signaling should reap expired dormant rooms');
  assert.equal(db.prepare('SELECT code FROM tidebound_signals').get().code,second);
  console.log('Signaling passed membership, live peers, addressing, bounds, cooldown, expiry, room isolation and revision privacy.');
}
test().finally(()=>db.close()).catch(e=>{console.error(e);process.exitCode=1});
