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
let reads=0;
const env = {
  SESSION_SIGNING_KEY:crypto.randomUUID(),
  TIDEBOUND_PASSWORD:crypto.randomUUID(),
  GAME_DB:{
    prepare(query){
      const stmt = db.prepare(query);
      let args=[];
      return {
        bind(...values){args=values;return this},
        first(){reads++;return stmt.get(...args)??null},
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
  const [a,b,c,d]=await Promise.all(Array.from({length:4},login));
  const online=cookie=>send(cookie,{type:'online'});
  await send('',{type:'online'},401);
  await send(a,{type:'online'},403,'https://another.test');
  assert.deepEqual(await online(a),{online:1});
  assert.deepEqual(await online(a),{online:1});
  assert.deepEqual(await online(b),{online:2});
  now+=45000;
  assert.equal((await online(a)).online,2);
  now+=15000;
  assert.equal((await online(a)).online,1);
  assert.equal((await online(d)).online,2);
  await request('/logout',{method:'POST',headers:{Origin:origin,Cookie:d}});
  assert.equal((await online(a)).online,1);
  const room=(await send(a,{type:'create',name:'A'})).code;
  const joined=await send(b,{type:'join',room,name:'B'});
  const id=joined.players[0].id;
  const pulse=await request('/api?room='+room,{headers:{Cookie:b,'X-Tide-Online':'touch'}});
  const cached=await request('/api?room='+room,{headers:{Cookie:a,'X-Tide-Online':'count','If-None-Match':(await request('/api?room='+room,{headers:{Cookie:a}})).headers.get('ETag')}});
  assert.equal(pulse.status,200);
  assert.equal(cached.status,304);
  assert.equal(cached.headers.get('X-Tide-Online'),'2');
  await send(c,{type:'join',room,name:'C'});
  const post=(who,frames=[],extra={},status=200)=>send(who,{type:'presence',room,frames,...extra},status);
  const poll=()=>request('/api?room='+room,{headers:{Cookie:a}});
  const watch=(cookie,etag,code=room)=>request('/api?room='+code+'&presence=1',{
    headers:{Cookie:cookie,...(etag?{'If-None-Match':etag}:{})}
  });
  const tag=(await poll()).headers.get('ETag');
  assert.equal((await watch('')).status,401);
  const quiet=await watch(b,tag);
  assert.equal(quiet.status,200);
  assert.deepEqual((await quiet.json()).peers,[]);
  const quietTag=quiet.headers.get('ETag');
  assert.notEqual(quietTag,tag);
  assert.equal((await watch(d,quietTag)).status,403);
  assert.equal((await watch(b,quietTag)).status,304);
  assert.ok(tag);
  const saved=()=>db.prepare('SELECT revision,data FROM tidebound_v2_rooms WHERE code=?').get(room);
  const initial=saved();
  await post('',walk,{},401);
  await send(a,{type:'presence',room,frames:walk},403,'https://other.test');
  await post(d,walk,{},403);
  await post(d,[],{},403);
  await post(a,walk,{id},400);
  await post(a,walk,{seq:now},400);
  await post(a,walk,{leave:true},400);
  for(const frames of [
    null,{},[null],[...walk,pose(500)],[pose(50),pose(0)],[pose(0),pose(0)],
    ...[{id},{x:100},{x:null},{grounded:1},{y:'1'},{slide:-1},{t:-1},{t:1001},{pitch:3},
      {heading:30},{sprint:true},{moveForward:2},{stridePhase:1000},{gait:1.2},{jumpHeight:12},
      {punch:-.01},{punch:1.01},{punch:null},{fall:-.01},{fall:1.01},{fall:true},
      {hitX:-1.01},{hitX:1.01},{hitZ:-1.01},{hitZ:1.01},{hitZ:'0'},
      {swing:-1},{swing:.5},{swing:4294967296},{swing:'1'},
      {punch:.25,x:undefined},{fall:1,unknown:0},{constructor:1}]
      .map(bad=>[{...pose(0),...bad}])
  ])await post(a,frames,{},400);

  assert.deepEqual(await post(b),{peers:[]});
  assert.deepEqual(await post(a,walk),{peers:[]});
  const first=now;
  const compact=(cookie,tag)=>request('/api?room='+room+'&presence=1',{
   headers:{Cookie:cookie,'If-None-Match':tag,'X-Tide-Poll':'compact'}});
  const delta=await compact(b,quietTag);
  assert.deepEqual(await delta.json(),{code:room,motionOnly:true,peers:[{id,frames:walk,seq:first,age:0}]});
  assert.equal((await compact(b,delta.headers.get('ETag'))).status,304);
  assert.equal((await compact(d,quietTag)).status,403);
  assert.ok((await (await compact(a,quietTag)).json()).board);
  const count=reads;
  const moving=await watch(b,quietTag);
  assert.equal(reads,count+1,'Passive presence must use the existing room query');
  assert.equal(moving.status,200);
  const movingTag=moving.headers.get('ETag');
  assert.notEqual(movingTag,quietTag);
  assert.deepEqual((await moving.json()).peers,[{id,frames:walk,seq:first,age:0}]);
  assert.deepEqual((await (await watch(a)).json()).peers,[],'Do not include own pose');
  now+=139;
  assert.equal((await watch(b,movingTag)).status,304,'Elapsed time alone should not invalidate the view');
  assert.deepEqual(await post(b),{peers:[{id,frames:walk,seq:first,age:139}]});
  assert.deepEqual(await post(a,[pose(0,1)]),{peers:[],skipped:true});
  now+=1;
  const racing=await Promise.all([post(a,[pose(0,2)]),post(a,[pose(0,3)])]);
  assert.equal(racing.filter(r=>r.skipped).length,1);
  assert.equal((await watch(b,movingTag)).status,200,'Movement invalidates a passive viewer tag');
  const seen=(await post(c,[pose(0)])).peers;
  assert.equal(seen.length,1);
  assert.equal(seen[0].seq,now);
  assert.ok([2,3].includes(seen[0].frames[0].x));
  assert.equal((await post(b)).peers.length,2);
  const together=await watch(b);
  const togetherTag=together.headers.get('ETag');
  assert.equal((await together.json()).peers.length,2);
  assert.equal((await post(a)).peers.length,1);
  assert.deepEqual(saved(),initial);
  assert.equal((await poll()).headers.get('ETag'),tag);
  assert.equal((await poll()).status,200);
  assert.equal('peers' in await (await poll()).json(),false);

  const other=(await send(a,{type:'create',name:'A'})).code;
  await send(b,{type:'join',room:other,name:'B'});
  assert.deepEqual(await post(b,[],{room:other}),{peers:[]});
  assert.equal((await post(a,walk,{room:other})).skipped,true);
  assert.deepEqual((await (await watch(b,undefined,other)).json()).peers,[]);
  await post(a,[],{leave:true});
  const left=await watch(b,togetherTag);
  assert.equal(left.status,200);
  assert.equal((await left.json()).peers.length,1);
  assert.deepEqual((await post(b)).peers.map(p=>p.id),[(await (await poll()).json()).players[2].id]);
  assert.equal((await post(a,walk)).skipped,true);
  now+=140;
  assert.equal((await post(a,walk)).skipped,undefined);
  now+=4999;
  assert.deepEqual((await post(b)).peers,[{id,frames:walk,age:4999,seq:now-4999}]);
  const last=await watch(b);
  assert.deepEqual((await last.json()).peers,[{id,frames:walk,age:4999,seq:now-4999}]);
  now++;
  const expired=await watch(b,last.headers.get('ETag'));
  assert.equal(expired.status,200);
  assert.deepEqual((await expired.json()).peers,[]);
  assert.deepEqual(await post(b),{peers:[]});
  assert.equal(db.prepare('SELECT count(*) AS n FROM tidebound_presence').get().n,2);
  assert.deepEqual(saved(),initial);
  await send(a,{type:'start',room});
  // Original 14-field poses can be mixed with partial and complete animation data.
  const mixed=[pose(0),{...pose(50),punch:.5},{...pose(100),swing:12},
    {...pose(150),punch:0,fall:1,hitX:-1,hitZ:1,swing:4294967295},
    {...pose(200),punch:1,fall:0,hitX:1,hitZ:-1,swing:0}];
  await post(a,mixed);
  assert.deepEqual((await post(b)).peers,[{id,frames:mixed,age:0,seq:now}]);
  // The last remaining guest can keep a started game alive without
  // changing its revision. A background heartbeat never returns the board.
  const minutes=60000;
  const tagBefore=(await request('/api?room='+room,{headers:{Cookie:b}})).headers.get('ETag');
  now+=4*minutes;
  const heartbeat=await request('/api?room='+room,{headers:{Cookie:b,'If-None-Match':'*'}});
  assert.equal(heartbeat.status,304);
  assert.equal(await heartbeat.text(),'');
  now+=4*minutes;
  assert.equal((await watch(d)).status,403);
  assert.equal((await request('/api?room='+room,{headers:{Cookie:b,'If-None-Match':tagBefore}})).status,304);
  now+=5*minutes+30000;
  assert.equal((await watch(a,tagBefore)).status,404);
  await send(b,{type:'join',room,name:'B'},400);
  assert.equal(saved(),undefined);
  const lobby=(await send(a,{type:'create',name:'Lobby'})).code;
  now+=4*minutes;
  assert.equal((await watch(d,null,lobby)).status,403);
  now+=minutes+30000;
  await send(c,{type:'join',room:lobby,name:'C'},400);
  assert.equal((await watch(a,null,lobby)).status,404);
  const abandoned=(await send(a,{type:'create',name:'Idle'})).code;
  now+=5*minutes+30000;
  const fresh=(await send(a,{type:'create',name:'New'})).code;
  assert.equal(db.prepare('SELECT code FROM tidebound_v2_rooms WHERE code=?').get(abandoned),undefined);
  // Simulate the existing production schema and a first poll after deployment.
  db.exec('DROP INDEX tidebound_room_activity; ALTER TABLE tidebound_v2_rooms DROP COLUMN last_seen; ALTER TABLE tidebound_v2_rooms DROP COLUMN seat_until');
  assert.equal((await watch(a,null,fresh)).status,200);
  now+=5*minutes+30000;
  assert.equal((await watch(a,null,fresh)).status,404);
  // Upgrade a database from the previous single-clock release.
  const group=[a,b,c,d,await login(),await login()];
  const table=(await send(a,{type:'create',name:'First',expanded:true})).code;
  for(const [i,cookie] of group.entries())if(i)await send(cookie,{type:'join',room:table,name:'Player '+i});
  db.exec('ALTER TABLE tidebound_v2_rooms DROP COLUMN seat_until');
  const roster=(cookie,tag)=>request('/api?room='+table,{headers:{Cookie:cookie,...(tag?{'If-None-Match':tag,'X-Tide-Poll':'compact'}:{})}});
  await roster(a);
  await Promise.all(group.map(cookie=>roster(cookie)));
  const initialRoster=await roster(a), rosterTag=initialRoster.headers.get('ETag');
  assert.equal(initialRoster.headers.get('X-Tide-Offline'),'0');
  now+=30000;
  const lastSeat=await roster(group[5]);
  assert.equal(lastSeat.headers.get('X-Tide-Offline'),'31');
  const back=await roster(a,rosterTag);
  assert.equal(back.status,304);
  assert.equal(back.headers.get('X-Tide-Offline'),'30');
  await send(c,{type:'join',room:table,name:'Player 2'});
  assert.equal((await roster(a,rosterTag)).headers.get('X-Tide-Offline'),'26');
  const started=await send(a,{type:'start',room:table});
  const status=await roster(a);
  const expected=started.players.reduce((m,p,i)=>['Player 1','Player 3','Player 4'].includes(p.name)?m|(1<<i):m,0);
  assert.equal(+status.headers.get('X-Tide-Offline'),expected);
  for(let i=0;i<18;i++){
   now+=20000;
   assert.equal((await roster(group[5])).status,200);
  }
  now+=30000+5*minutes-1;
  assert.equal((await roster(await login())).status,403,'still recoverable during grace');
  now++;
  assert.equal((await roster(group[5])).status,404,'last seat offline for five minutes');
  console.log('Passed six-seat disconnects, cached polls, reconnect, shuffle and final-seat expiry.');
  console.log('Passed lobby and game timeout, background refresh, outsider isolation, cleanup and migration.');
  console.log('Presence passed auth, timing, concurrent throttling, leave, TTL, isolation and stable game revisions.');
}
test().finally(()=>db.close()).catch(e=>{console.error(e);process.exitCode=1});
