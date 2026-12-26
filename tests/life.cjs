// Exercise the same triangle stream and motion kernel as the software renderer.
const assert=require('node:assert/strict');
const read=name=>require('node:fs').readFileSync(__dirname+'/../src/'+name,'utf8');
const renderer=read('tide-renderer.js'), scenery=read('tide-scenery.js');
const mesh=renderer.slice(renderer.indexOf('const tau='),renderer.indexOf('function building('));
const frame=scenery.slice(scenery.indexOf('function portFrame('),scenery.indexOf('function portModels('));
const {sheep,boat,pose}=new Function('matchMedia',mesh+frame+read('tide-life.js')+`
return {
  sheep(a,s){verts=[];grazingSheep(1,2,.101,a,s,42);return new Float32Array(verts)},
  boat(){verts=[];rockingBoat({vertices:[{x:1,y:-.5},{x:1,y:.5}],tiles:[{ids:[0,1],x:0,y:0}]},{a:0,b:1,kind:2});return new Float32Array(verts)},
  pose:lifeMotion
}`)(()=>({matches:false}));
function check(stream,expected,maxTriangles){
  assert.equal(stream.length%30,0);
  assert.ok(stream.length/30<maxTriangles);
  const result=new Map();
  for(let i=0;i<stream.length;i+=10) {
    const tag=stream[i+7];
    const group=result.get(tag)||[];
    group.push((time,wind)=>pose(stream[i],stream[i+1],stream[i+2],tag,stream[i+8],stream[i+9],time,wind));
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
const ship=check(boat(),[-26,-27,-28],150);
const hull=ship.get(-26),beam=distance(hull[0](0),hull[1](0));
for(let i=0;i<80;i++){
  const t=i*.1;
  const heights=hull.map(f=>f(t,1)[1]);
  assert.ok(Math.min(...heights)<-.21 && Math.max(...heights)>.25,'keel submerged and mast clear');
  assert.ok(Math.abs(distance(hull[0](t,1),hull[1](t,1))-beam)<1e-6,'rigid hull');
}
const flag=ship.get(-28)[0];
assert.ok(distance(flag(0,1),flag(1,1))>.01);
console.log('Passed flock grazing, rigid head motion, hoof clearance, waterline, rocking hull and pennant movement.');
