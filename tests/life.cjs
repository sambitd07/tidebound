// Exercise the same triangle stream and motion kernel as the software renderer.
const assert=require('node:assert/strict');
const read=name=>require('node:fs').readFileSync(__dirname+'/../src/'+name,'utf8');
const renderer=read('tide-renderer.js'), scenery=read('tide-scenery.js');
const mesh=renderer.slice(renderer.indexOf('const tau='),renderer.indexOf('function building('));
const frame=scenery.slice(scenery.indexOf('function portFrame('),scenery.indexOf('function portModels('));
const {sheep,boat,pose,life,sample,buildBoat}=new Function('matchMedia',mesh+frame+read('tide-life.js')+`
return {
  sheep(a,s){verts=[];grazingSheep(1,2,.101,a,s,42);return new Float32Array(verts)},
  boat(){verts=[];rockingBoat({vertices:[{x:1,y:-.5},{x:1,y:.5}],tiles:[{ids:[0,1],x:0,y:0}]},{a:0,b:1,kind:2});return new Float32Array(verts)},
  buildBoat(board,id){verts=[];rockingBoat(board,board.ports[id]);return new Float32Array(verts)},
  pose:lifeMotion,life:TideLife,sample:tideSailUniforms
}`)(()=>({matches:false}));
function check(stream,expected,maxTriangles){
  assert.equal(stream.length%30,0);
  assert.ok(stream.length/30<maxTriangles);
  const result=new Map();
  for(let i=0;i<stream.length;i+=10) {
    const tag=stream[i+7];
    const group=result.get(tag)||[];
    group.push((time,wind,sails)=>pose(stream[i],stream[i+1],stream[i+2],tag,stream[i+8],stream[i+9],time,wind,sails));
    result.set(tag,group);
  }
  assert.deepEqual(new Set(result.keys()),new Set(expected));
  return result;
}
const distance=([x,y,z],[a,b,c])=>Math.hypot(x-a,y-b,z-c);
for(const a of [0,1.25,-2.1,4.7])for(const s of [.9,1]){
  const parts=check(sheep(a,s),[-20,-21,-22,-23,-24,-25],250);
  const head=parts.get(-21),legs=parts.get(-22);
  let low=Infinity,high=-Infinity;
  const start=distance(head[0](0),head[1](0));
  for(let step=0;step<100;step++){
    const t=step*.13;
    const muzzle=Math.min(...head.map(f=>f(t)[1]));
    low=Math.min(low,muzzle);high=Math.max(high,muzzle);
    assert.ok(Math.min(...legs.map(f=>f(t)[1]))>=.098,'hooves above ground');
    assert.ok(Math.abs(distance(head[0](t),head[1](t))-start)<1e-5,'rigid head rotation');
  }
  assert.ok(low>.089 && low<.123 && high-low>.05,'graze and raise muzzle');
}
const ship=check(boat(),Array.from({length:14},(_,i)=>-26-i),300);
const hull=ship.get(-26),beam=distance(hull[0](0),hull[1](0));
for(let i=0;i<80;i++){
  const t=i*.1;
  const heights=hull.map(f=>f(t,1)[1]);
  assert.ok(Math.min(...heights)<-.21 && Math.max(...heights)>.25,'keel submerged and mast clear');
  assert.ok(Math.abs(distance(hull[0](t,1),hull[1](t,1))-beam)<1e-6,'rigid hull');
}
const flag=ship.get(-28)[0];
assert.ok(distance(flag(0,1),flag(1,1))>.01);
const board={vertices:[{x:1,y:-.5},{x:1,y:.5}],tiles:[{ids:[0,1],x:0,y:0}],
  ports:Array.from({length:9},(_,i)=>({a:0,b:1,kind:i===8?-1:2}))};
const base={code:'BAY123',board,portTrip:null};
const transfer=(seq,port=0,age=0)=>({...base,portTrip:{seq,port,give:2,get:4,at:Date.now()-age}});
const first=transfer(1);
const empty=view=>Array.from(view).every(v=>v===0);
const span=(part,t,sails)=>Math.max(...part.map(f=>distance(f(t,1,sails),part[0](t,1,sails))));
life.trade(null,first);
assert(empty(sample(0,first)),'room re-entry must not replay a previous trade');
life.trade(first,first);
assert(empty(sample(0,first)),'polling must not replay a previous trade');
life.trade(first,transfer(2,0,30000));
assert(empty(sample(0,first)),'stale trades must not launch ships');
life.reset();
life.trade(base,first);
let far=0,prior,previousHeading=0;
for(let step=0;step<420;step++){
  const t=step/60, sails=sample(t,first);
  const center=[sails[0],0,sails[1]];
  assert(sails.length===44&&empty(sails.subarray(4)),'only the transacting port should sail');
  assert(center[0]>-.001,'ship must stay seaward of berth');
  assert(Number.isFinite(sails[2])&&Math.abs(sails[2]-previousHeading)<.08,'smooth heading');
  assert(!prior||distance(prior,center)<.03,'smooth ship travel');
  prior=center; previousHeading=sails[2];
  far=Math.max(far,center[0]);
  assert(Math.abs(distance(hull[0](t,1,sails),hull[1](t,1,sails))-beam)<1e-6,'rigid moving keel');
  if(step===120){
    assert(span(ship.get(-29),t,sails)>.3,'wake opens underway');
    assert(span(ship.get(-32),t,sails)>.06&&span(ship.get(-37),t,sails)>.06,'outgoing grain crates');
    assert.equal(span(ship.get(-34),t,sails),0,'incoming cargo hidden');
    life.trade(first,first);
  }
  if(step===250){
    assert(span(ship.get(-34),t,sails)>.06,'incoming ore on deck');
    assert.equal(span(ship.get(-32),t,sails),0,'outgoing cargo unloaded');
  }
}
assert(far>1.3,'outward sailing excursion');
assert(distance(prior,[0,0,0])<1e-5,'returns to dock');
assert(empty(sample(7,first)),'entire voyage finished');
life.trade(base,first);
assert(empty(sample(8,first)),'duplicate seq');
const ship9=check(buildBoat(board,8),Array.from({length:19},(_,i)=>-186-i),350);
const market=transfer(2,8);
life.trade(first,market);
sample(8,market);
const together=transfer(3,0);
life.trade(market,together);
const outbound=sample(10,market);
assert(outbound[32]>.1&&outbound[3]>0,'concurrent port trips');
assert(span(ship9.get(-202),2,outbound)>.06,'third outgoing cargo at general port');
life.trade(together,transfer(4,8));
assert(sample(15,market)[35]>0,'second trade at same port leaves after return');
life.reset();
assert(empty(sample(16,market)),'reset cancels movement');
// The 5-6 player board adds a wool port and a generic port.
board.ports.push({a:0,b:1,kind:3},{a:0,b:1,kind:-1});
const expansion=transfer(1,9),last=transfer(2,10);
life.trade(base,expansion);
life.trade(expansion,last);
sample(16,last);
const fleet=sample(18,last);
assert(empty(fleet.subarray(0,36))&&fleet[36]>.1&&fleet[40]>.1,'expanded ports launch independently');
life.reset();
globalThis.matchMedia=()=>({matches:true});
life.trade(base,first);
assert(empty(sample(20,first)),'reduced motion');
delete globalThis.matchMedia;
console.log('Passed flock motion, vessel rigging, simultaneous port trips, trade replay guards, heading, cargo, wake, return and motion preferences.');
