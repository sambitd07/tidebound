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
  const [a,b,c,d]=await Promise.all(Array.from({length:4},login));
  const room=(await send(a,{type:'create',name:'A'})).code;
  const joined=await send(b,{type:'join',room,name:'B'});
  const id=joined.players[0].id;
  await send(c,{type:'join',room,name:'C'});
  const post=(who,frames=[],extra={},status=200)=>send(who,{type:'presence',room,frames,...extra},status);
  const poll=()=>request('/api?room='+room,{headers:{Cookie:a}});
  const tag=(await poll()).headers.get('ETag');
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
  now+=139;
  assert.deepEqual(await post(b),{peers:[{id,frames:walk,seq:first,age:139}]});
  assert.deepEqual(await post(a,[pose(0,1)]),{peers:[],skipped:true});
  now+=1;
  const racing=await Promise.all([post(a,[pose(0,2)]),post(a,[pose(0,3)])]);
  assert.equal(racing.filter(r=>r.skipped).length,1);
  const seen=(await post(c,[pose(0)])).peers;
  assert.equal(seen.length,1);
  assert.equal(seen[0].seq,now);
  assert.ok([2,3].includes(seen[0].frames[0].x));
  assert.equal((await post(b)).peers.length,2);
  assert.equal((await post(a)).peers.length,1);
  assert.deepEqual(saved(),initial);
  assert.equal((await poll()).headers.get('ETag'),tag);
  assert.equal((await poll()).status,200);
  assert.equal('peers' in await (await poll()).json(),false);

  const other=(await send(a,{type:'create',name:'A'})).code;
  await send(b,{type:'join',room:other,name:'B'});
  assert.deepEqual(await post(b,[],{room:other}),{peers:[]});
  assert.equal((await post(a,walk,{room:other})).skipped,true);
  await post(a,[],{leave:true});
  assert.deepEqual((await post(b)).peers.map(p=>p.id),[(await (await poll()).json()).players[2].id]);
  assert.equal((await post(a,walk)).skipped,true);
  now+=140;
  assert.equal((await post(a,walk)).skipped,undefined);
  now+=4999;
  assert.deepEqual((await post(b)).peers,[{id,frames:walk,age:4999,seq:now-4999}]);
  now++;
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
  console.log('Presence passed auth, timing, concurrent throttling, leave, TTL, isolation and stable game revisions.');
}
test().finally(()=>db.close()).catch(e=>{console.error(e);process.exitCode=1});
