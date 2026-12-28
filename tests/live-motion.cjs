// Real presence clients on one deterministic clock. The transport runs the
// worker's pose validator and models its latest-batch storage and cooldown.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const read=file=>fs.readFileSync(__dirname+'/../src/'+file,'utf8');
const source=read('tide-presence.js'),worker=read('worker.template.js');
const validate=new Function('requireGame',worker.slice(worker.indexOf('const poseLimits='),worker.indexOf('async function explorerExchange('))+';return validatePresence')(assert.ok);
function simulation(){
 let now=10000, serial=0;
 const timers=new Map(), rows=new Map(), calls=[], failures=[];
 function timer(fn,delay,repeat=false){
  const id=++serial, ms=Math.max(1,Math.floor(delay));
  timers.set(id,{fn,at:now+ms,repeat:repeat?ms:0});
  return id;
 }
 async function advance(ms){
  const end=now+ms;
  // Let each asynchronous fetch and response.json() resolve before the next tick.
  for(;;){
   await new Promise(resolve=>setImmediate(resolve));
   if(failures.length)throw failures[0];
   let next;
   for(const pair of timers)if(pair[1].at<=end&&(!next||pair[1].at<next[1].at))next=pair;
   if(!next)break;
   const [id,t]=next;
   now=t.at;
   if(t.repeat)t.at+=t.repeat;else timers.delete(id);
   t.fn();
  }
  now=end;
 }
 function client(id){
  const window=new EventTarget(),game=new EventTarget();
  const document=Object.assign(new EventTarget(),{hidden:false,getElementById:()=>game});
  const cam={roam:null},state={code:'TEST01',players:[{id:'me'},{id:id==='a'?'b':'a'}]};
  const c={window,document,state,cam,draws:0,override:null};
  function fetch(url,opts){
   const request=JSON.parse(opts.body);
   try{
    assert.equal(url,'/catan/api');
    assert.equal(opts.method,'POST');
    assert.equal(request.type,'presence');
    validate(request);
   }catch(error){failures.push(error);throw error}
   calls.push({id,now,request,opts});
   if(c.override)return c.override(request,opts);
   const {room,frames,leave}=request, key=room+'/'+id;
   if(leave)rows.delete(key);
   else if(frames.length){
    if(now-rows.get(key)?.seq<140)return Promise.resolve(response({peers:[],skipped:true}));
    rows.set(key,{room,id,frames,seq:now});
   }
   const peers=Array.from(rows.values()).filter(row=>row.room===room&&row.id!==id&&now-row.seq<5000)
    .map(row=>({...row,age:now-row.seq}));
   return Promise.resolve(response({peers}));
  }
  const clear=id=>timers.delete(id);
  new Function('window','document','cam','state','fetch','performance','setInterval','clearInterval',
   'setTimeout','clearTimeout','matchMedia','drawBoard',source)(
    window,document,cam,state,fetch,{now:()=>now},(fn,delay)=>timer(fn,delay,true),clear,
    timer,clear,()=>({matches:!!c.reduced}),()=>c.draws++);
  const trigger=(target,name)=>target.dispatchEvent(new Event(name));
  return Object.assign(c,{
   enter(x=0){
    cam.roam={base:[x,.1,1],heading:0,pitch:0,grounded:true,gait:0,sprint:0,slide:0,
     jumpHeight:0,stridePhase:0,moveForward:0,moveRight:0};
    trigger(game,'roamchange');
   },
   exit(){cam.roam=null;trigger(game,'roamchange')},
   hide(hidden){document.hidden=hidden;trigger(document,'visibilitychange')},
   calls:()=>calls.filter(entry=>entry.id===id),
   peers:window.TidePresence.peers
  });
 }
 return {advance,client,timers,rows,now:()=>now};
}
const response=body=>({ok:true,json:async()=>body});
async function exchange(){
 const {advance,client,timers}=simulation(),a=client('a'),b=client('b');
 await advance(100);
 assert.equal(a.calls().length,0);
 a.enter();b.enter(1);
 await advance(1100);
 assert.equal(a.peers()[0].id,'b');
 assert.equal(b.peers()[0].id,'a');
 // Simulate continuous camera changes faster than the network sample rate.
 for(let i=1;i<=120;i++){
  Object.assign(a.cam.roam,{base:[i/100,.1,1],gait:1,moveRight:1,stridePhase:i*.04});
  await advance(16);
 }
 const batches=a.calls().filter(c=>c.request.frames.length);
 assert(batches.length>=10&&batches.length<=14,'bounded request rate');
 assert(batches.some(c=>c.request.frames.length>=5),'multiple samples per post');
 for(let i=1;i<batches.length;i++)assert(batches[i].now-batches[i-1].now>=140);
 const sample=b.peers()[0];
 assert(sample.x>.82&&sample.x<1.2&&sample.gait===1,'playback follows movement with bounded lag');
 await advance(6100);
 assert.equal(b.peers()[0].x,1.2,'heartbeat keeps idle explorer visible');
 assert(a.calls().some(c=>!c.request.frames.length),'idle read without write');
 a.exit();
 assert.deepEqual(a.peers(),[]);
 const last=a.calls().at(-1),count=a.calls().length;
 assert(last.request.leave&&last.opts.keepalive);
 await advance(1100);
 assert.deepEqual(b.peers(),[]);
 assert.equal(a.calls().length,count,'no polling after exit');
 b.exit();
 await advance(0);
 assert.equal(timers.size,0);
}
async function interpolation(){
 const {advance,client,now}=simulation(),a=client('a');
 const key=(x,t,angle)=>({x,y:.1+x*.1,z:1,t,heading:angle,stridePhase:angle,pitch:0,
  grounded:x===0,gait:x,sprint:x,slide:x,jumpHeight:.1*x,moveForward:x,moveRight:0});
 const walk={id:'b',age:0,seq:10000,frames:[key(0,0,6.2),key(1,190,.08)]};
 const invalid=['me','not-in-room'].map(id=>({...walk,id}));
 a.override=async()=>response({peers:[{...walk,age:now()-walk.seq},...invalid]});
 a.reduced=true;
 a.enter();
 await advance(0);
 assert.equal(a.peers().length,1);
 assert(a.draws>0);
 const points=[];
 for(let i=0;i<21;i++){await advance(12);points.push(a.peers()[0])}
 const mid=points.find(p=>p.x>.35&&p.x<.65);
 assert(mid,'interpolation between samples');
 assert(Math.abs(Math.sin(mid.heading))<.05&&Math.abs(Math.sin(mid.stridePhase))<.05,'short arc across 2π');
 for(const k of ['gait','slide','sprint','moveForward'])assert(Math.abs(mid[k]-mid.x)<1e-6);
 assert(Math.abs(mid.jumpHeight-.1*mid.x)<1e-6);
 assert(points.every((p,i)=>!i||p.x>=points[i-1].x));
 await advance(900);
 assert.equal(a.peers()[0].x,1,'duplicate sequence cannot rewind playback');
 assert.equal(a.peers()[0].grounded,false);
 await advance(4000);
 assert.deepEqual(a.peers(),[],'stale duplicate cannot refresh the lease');
 a.exit();
}
async function lifecycle(){
 const {advance,client,timers}=simulation(),a=client('a');
 let resolveOld;
 a.override=()=>new Promise(resolve=>{resolveOld=resolve});
 a.enter();
 const old=a.calls()[0];
 await advance(950);
 assert.equal(a.calls().length,1,'only one exchange can be in flight');
 a.override=null;
 a.hide(true);
 assert(old.opts.signal.aborted);
 assert.equal(a.calls().at(-1).request.leave,true);
 a.state.code='TEST02';
 a.hide(false);
 resolveOld(response({peers:[{id:'b',seq:101,age:0,frames:old.request.frames}]}));
 await advance(0);
 assert.deepEqual(a.peers(),[],'ignore late response from prior room');
 assert.equal(a.calls().at(-1).request.room,'TEST02');
 a.window.dispatchEvent(new Event('pagehide'));
 await advance(0);
 assert(a.calls().at(-1).request.leave);
 assert.equal(timers.size,0);
}
async function offlineExpiry(){
 const {advance,client,timers}=simulation(),a=client('a');
 a.reduced=true;
 a.override=async request=>response({peers:[{id:'b',seq:10000,age:0,frames:request.frames}]});
 a.enter();
 await advance(20);
 assert.equal(a.peers().length,1);
 const draws=a.draws;
 a.override=(_,{signal})=>new Promise((_,reject)=>{
  signal.addEventListener('abort',()=>reject(new Error('Timeout')),{once:true});
 });
 await advance(5100);
 assert(a.calls()[1].opts.signal.aborted,'abort a stalled exchange');
 assert(a.draws>draws,'reduced-motion view refreshes on offline expiry');
 assert.deepEqual(a.peers(),[]);
 a.override=null;
 a.exit();
 await advance(0);
 assert.equal(timers.size,0);
}
async function briefMovement(){
 const {advance,client}=simulation(),a=client('a');
 a.enter();client("b").enter(1);
 await advance(1200);
 a.cam.roam.base[0]=.12;
 await advance(125);
 a.cam.roam.base[0]=0;
 await advance(440);
 assert(a.calls().some(c=>c.request.frames.some(p=>p.x===.12)),'brief movement during idle polling');
 a.exit();
}
async function retry(){
 const {advance,client}=simulation(),a=client('a');
 let tries=0;
 a.override=async()=>++tries===1?{ok:false}:response({peers:[],skipped:tries===2});
 a.enter();
 await advance(800);
 assert.equal(a.calls().length,1,'back off on error');
 await advance(1100);
 assert(tries>=3);
 assert(a.calls()[2].request.frames.length,'retry pose skipped by rate limit');
 a.exit();
}
async function fastPath(){
 const {advance,client,now}=simulation(),a=client('a'),b=client('b');
 let hooks,live=false;
 a.window.TideRealtime={create(opts){
  hooks=opts;
  return {update(){},send(){},drain:()=>[],connected:()=>live,close(){}};
 }};
 a.enter();b.enter(1);await advance(1200);
 const baseline=a.calls().length;
 live=true;
 const start=now();
 let previous=1, peak=0;
 for(let i=0;i<200;i++){
  const x=1+i*.01;
  // Inject variable delay and isolated losses without losing the sender clock.
  if(i%21!==9)hooks.onPose('b',{...b.cam.roam,x,y:.1,z:1,t:start+i*33,gait:1});
  await advance(i%2?44:22);
  const point=a.peers()[0];
  assert(point&&point.x>=previous-.003,'smoothly bridge missing samples');
  peak=Math.max(peak,point.x-previous);
  previous=point.x;
 }
 assert(peak<.035&&previous>2.92,'bounded speed and playback delay');
 assert.equal(a.calls().length,baseline,'no movement polling with a full peer mesh');
 live=false;
 hooks.onClose('b');
 await advance(240);
 assert(a.calls().length>baseline,'fall back immediately after loss');
 await advance(12000);
 const steady=a.calls().length;
 await advance(5000);
 assert(a.calls().length-steady<=17,'bound sustained relay requests');
 a.exit();b.exit();
 const solo=client('solo');
 solo.state.players=[{id:'me'}];
 solo.enter();await advance(6000);
 assert.equal(solo.calls().length,0,'no discovery traffic in a solo room');
 solo.exit();
}
async function passiveView(){
 const {advance,client,timers,rows,now}=simulation(),a=client('a'),b=client('b');
 const snapshot=()=>{
  const peers=[...rows.values()].filter(row=>row.id!=='b'&&now()-row.seq<5000)
   .map(row=>({...row,age:now()-row.seq}));
  return {...b.state,peers};
 };
 a.enter(.3);await advance(100);
 b.window.TidePresence.board(snapshot());
 assert.equal(b.peers().length,1);
 assert.equal(b.peers()[0].x,.3);
 for(let i=0;i<25;i++){
  a.cam.roam.base[0]+=.04;
  Object.assign(a.cam.roam,{gait:1,moveRight:1,stridePhase:i*.12});
  await advance(100);
 }
 const changed=snapshot(), target=changed.peers[0].frames.at(-1).x;
 assert(target>.75,'explorer must publish to a passive seat');
 b.window.TidePresence.board(changed);
 assert.equal(b.peers()[0].x,.3,'viewer should not warp on a fresh batch');
 await advance(450);
 const mid=b.peers()[0];
 assert(mid.x>.3&&mid.x<target,'passive viewer interpolates the gap');
 await advance(2000);
 assert.equal(b.peers()[0].x,target);
 assert.equal(b.peers()[0].gait,0,'freeze at rest rather than mid-stride');
 b.window.TidePresence.board(changed);
 assert.equal(b.peers()[0].x,target,'a duplicate response must not replay motion');
 b.window.TidePresence.board({...changed,code:'STALE',peers:[]});
 assert.equal(b.peers().length,1);
 assert.equal(b.calls().length,0,'no board network requests');
 const bad=['me','other-seat'].map(id=>({...changed.peers[0],id}));
 b.window.TidePresence.board({...changed,peers:bad});
 assert.deepEqual(b.peers(),[],'removals and roster checks');
 b.reduced=true;
 b.window.TidePresence.board(snapshot());
 assert.equal(b.peers()[0].x,snapshot().peers[0].frames.at(-1).x,'reduced motion snaps to latest');
 const draws=b.draws;
 assert(draws>0);
 await advance(6600);
 assert(b.draws>draws,'reduced motion redraw on expiry');
 assert.deepEqual(b.peers(),[],'offline expiry on the board');
 b.window.TidePresence.board(snapshot());
 assert.equal(b.peers().length,1);
 b.window.TidePresence.stop();
 assert.deepEqual(b.peers(),[],'reset on room exit');
 assert.equal(b.calls().length,0);
 a.exit();await advance(0);
 assert.equal(timers.size,0);
}
async function mixedRoom(){
 const {advance,client,timers}=simulation(),a=client('a'),b=client('b');
 let live=false;
 a.window.TideRealtime={create(){
  return {update(){},send(){},drain:()=>[],connected:id=>live&&id==='b',close(){}};
 }};
 a.state.players.push({id:'c'});
 a.enter();b.enter(1);await advance(1200);
 live=true;
 const before=a.calls().length;
 await advance(10800);
 const samples=a.calls().slice(before).filter(x=>x.request.frames.length);
 assert(samples.length>=5&&samples.length<=7,'low-rate snapshots for passive seats with direct peers');
 assert(a.calls().length-before<=7,'no high-rate relay in mixed room');
 a.exit();b.exit();await advance(0);
 assert.equal(timers.size,0);
}
(async()=>{
 await passiveView();await mixedRoom();
 const {advance,client}=simulation();
 const ids=[...'abcdef'],players=ids.map(id=>{
  const c=client(id);
  c.state.players=ids.map(other=>({id:id===other?'me':other}));
  c.enter();return c;
 });
 await advance(13000);
 const count=()=>players.reduce((n,c)=>n+c.calls().length,0);
 const baseline=count();
 for(let i=0;i<600;i++){
  players.forEach(c=>c.cam.roam.base[0]=i/1000);
  await advance(100);
 }
 const calls=count()-baseline;
 assert(calls>500&&calls<=552);
 for(const c of players){
  assert.equal(c.peers().length,5);
  assert.ok(c.peers().every(p=>p.x>.56));
 }
 players.forEach(c=>c.exit());
 console.log('Six moving clients without WebRTC:',calls,'relay requests in one steady minute.');
 await fastPath();await exchange();await interpolation();await lifecycle();await offlineExpiry();await briefMovement();await retry();
 console.log('Passed passive viewer interpolation, mixed room publishing, live movement batching, interpolation, idle heartbeat, exit, expiry, abort and retry.');
})().catch(error=>{console.error(error);process.exitCode=1});
