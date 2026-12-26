// Perspective and stride regressions for the local avatar, independent of the GPU.
const assert=require('node:assert/strict');
const source=require('node:fs').readFileSync(__dirname+'/../src/tide-body.js','utf8');
const mesh=new Function(source+'\nreturn tideBodyMesh')();
const state={players:[{id:'other',color:'#ff00ff'},{id:'me',color:'#56cabb'}]};
assert.equal(mesh(0,state,{}),null);
function sample(overrides={}){
  const pose={eyeHeight:.0825,eye:[1,.1825,2],base:[1,.1,2],right:[1,0,0],pitch:-.115,aspect:16/9,...overrides};
  const data=mesh(0,state,{roam:pose});
  assert.ok(data.length>0 && data.length%30===0 && data.length/30<2000);
  const pts=[],c=Math.cos(pose.pitch),s=Math.sin(pose.pitch),tan=Math.tan(Math.PI/5);
  for(let i=0;i<data.length;i+=10){
    const dx=data[i]-pose.eye[0],dy=data[i+1]-pose.eye[1],dz=data[i+2]-pose.eye[2];
    const x=dx*pose.right[0]+dz*pose.right[2],z=dx*pose.right[2]-dz*pose.right[0];
    const depth=dy*s+z*c;
    const u=x/(depth*tan*pose.aspect),v=(dy*c-z*s)/(depth*tan);
    const color=data.slice(i+3,i+6).reduce((rgb,val)=>rgb*256+Math.round(val*255),0);
    assert.ok(Number.isFinite(x+dy+z+color));
    assert.ok(Math.hypot(x,dy,z)>.002);
    pts.push({x,worldY:data[i+1],y:dy+pose.eyeHeight,z,color,u,v,visible:depth>.002 && Math.max(Math.abs(u),Math.abs(v))<1});
  }
  assert.ok(pts.every(p=>p.color===0x56cabb),'all vertices use only the local seat colour');
  return pts;
}
for(const color of ['#ed9c58','#56cabb','#c5a4ef','#ef7186']){
  const data=mesh(.7,{players:[{id:'me',color}]},{roam:{eye:[0,.0825,0],right:[1,0,0]}});
  for(let i=0;i<data.length;i+=10){
    const rgb=data.slice(i+3,i+6).reduce((value,k)=>value*256+Math.round(k*255),0);
    assert.equal(rgb,parseInt(color.slice(1),16));
  }
}
for(const aspect of [16/9,4/3,.56]){
  const idle=sample({aspect}).filter(p=>p.visible);
  assert.ok(idle.some(p=>p.u<0) && idle.some(p=>p.u>0));
  assert.ok(idle.every(p=>p.v<-.3 && Math.abs(p.u)>.4),'resting hands leave the sightline clear');
  const feet=sample({aspect,pitch:-1.42});
  const hands=feet.filter(p=>Math.abs(p.x)>.011 && p.y<.045 && p.y>.0275);
  assert.ok(hands.length && hands.every(p=>p.y<.045 && p.z<.005),'relaxed hands beside hips');
  assert.ok(feet.some(p=>p.visible && p.y<.0075),'feet in view looking down');
}
for(const side of [-1,1]){
  const pts=sample({pitch:-1.3,gait:1,moveForward:1,stridePhase:Math.PI*.5*side,right:[.6,0,.8]});
  const feet=pts.filter(p=>p.y<.008);
  const hands=pts.filter(p=>Math.abs(p.x)>.011 && p.y<.045 && p.y>.0275);
  const mean=(list,dir)=>{
    const group=list.filter(p=>p.x*dir>0);
    return group.reduce((sum,p)=>sum+p.z,0)/group.length;
  };
  assert.ok(mean(feet,side)-mean(feet,-side)>.035,'foot reach matches walking speed');
  assert.ok(mean(hands,-side)>mean(hands,side),'contralateral arm swing');
}

// World-space sole positions follow the camera's feet, independently of its
// gaze. A lifted eye alone would leave the feet behind at launch.
const soles=pts=>pts.filter(p=>p.y<.0215);
const lowest=pts=>Math.min(...soles(pts).map(p=>p.worldY));
const height=jump=>sample({pitch:-1.37,eye:[1,.1825+jump,2],base:[1,.1+jump,2],
  jumpHeight:jump,grounded:false,verticalSpeed:0});
const peak=height(.19), higher=height(.24);
assert.ok(lowest(peak)>.295 && lowest(peak)<.307,'ankles fold under the body at the apex');
assert.ok(Math.abs(lowest(higher)-lowest(peak)-.05)<1e-5,'airborne mesh translates with the camera base');
const footReach=pts=>{
  const z=soles(pts).map(p=>p.z);
  return Math.max(...z)-Math.min(...z);
};
const walking=sample({pitch:-1.35,gait:1,stridePhase:Math.PI/2});
const running=sample({pitch:-1.35,gait:1,stridePhase:Math.PI/2,sprint:1});
assert.ok(footReach(running)>footReach(walking)+.01,'sprint has a longer stride');
assert.ok(lowest(running)>.1015,'both feet clear the floor in the running flight phase');
const crouch=sample({pitch:-1.35,landing:1,grounded:true,eye:[1,.1795,2]});
assert.ok(Math.abs(lowest(crouch)-.1)<.001,'heels plant at impact');
const frontKnee=pts=>Math.max(...pts.filter(p=>p.y>.015&&p.y<.0335&&Math.abs(p.x)<.0105).map(p=>p.z));
assert.ok(frontKnee(crouch)>frontKnee(sample({pitch:-1.35}))+.002,'knees bend to absorb the landing');
for(let i=0;i<24;i++){
  const stridePhase=Math.PI*i/12;
  const walking=sample({gait:1,stridePhase,pitch:-1.35});
  assert.ok(Math.abs(lowest(walking)-.1)<.001,'walking always has a planted foot');
  for(const aspect of [.56,16/9]){
    const run=sample({gait:1,sprint:1,stridePhase,aspect});
    assert.ok(run.every(p=>!p.visible||Math.abs(p.u)>.22||p.v<-.25),'sprinting keeps the centre clear');
  }
}
for(let i=0;i<=24;i++){
  const t=i/24, jump=.76*t*(1-t);
  const pose={eye:[1,.1825+jump,2],base:[1,.1+jump,2],jumpHeight:jump,
    grounded:i===0||i===24,verticalSpeed:1.17*(1-2*t),gait:(1-t)**5,sprint:1,
    moveForward:.8,moveRight:.6,stridePhase:t*2*Math.PI,right:[-.8,0,.6]};
  const pts=sample({...pose,pitch:-1.42});
  assert.ok(lowest(pts)>=.0999+jump,'soles track the raised foot plane');
  assert.ok(soles(pts).some(p=>p.visible),'feet in frame throughout the jump');
  const front=sample(pose);
  assert.ok(front.every(p=>!p.visible||Math.abs(p.u)>.22||p.v<-.25),'arms keep the centre clear');
}
// The camera owns the easing curve. Releasing slide, including to jump,
// must not pop the rig back to standing while the view is still low.
const slidePose=(slide,extra={})=>{
  const eyeHeight=.0825-.0365*slide;
  return sample({eyeHeight,eye:[1,.1+eyeHeight,2],slide,sliding:true,...extra});
};
const standing=slidePose(0),seated=slidePose(1);
assert(Math.max(...standing.map(p=>p.y))<.077,'standing shoulders below half-scale eyes');
assert(Math.max(...seated.map(p=>p.y))<.041,'torso follows lowered view');
assert(Math.max(...soles(seated).map(p=>p.z))>.045,'front leg extends along the ground');
assert(seated.some(p=>p.visible && p.z>.034),'sliding knees visible below the horizon');
assert.deepEqual(seated,slidePose(1,{sliding:false}),'momentum ending must not snap the mesh');
for(const aspect of [.56,16/9]){
  let previous;
  for(let i=0;i<=48;i++){
    const slide=i/48;
    const pts=slidePose(slide,{aspect,sprint:1,gait:1,stridePhase:1.4});
    assert(pts.every(p=>p.y>-.0001),'the floor supports the whole body');
    assert(pts.every(p=>!p.visible||Math.abs(p.u)>.22||p.v<-.25),'slide preserves the central view');
    if(previous)assert(pts.every((p,j)=>Math.hypot(p.x-previous[j].x,p.y-previous[j].y,p.z-previous[j].z)<.005),
      'slide starts and stops without pose discontinuities');
    previous=pts;
  }
}
for(let i=0;i<=12;i++){
  const slide=1-i/12,jump=.009*i,eyeHeight=.0825-.0365*slide;
  const pts=slidePose(slide,{sliding:false,grounded:false,jumpHeight:jump,verticalSpeed:1.04,
    eye:[1,.1+jump+eyeHeight,2],base:[1,.1+jump,2],pitch:-.6});
  assert(pts.every(p=>p.worldY>=.0999+jump),'jump from slide stays above the moving foot plane');
}
console.log('Passed half-scale local avatar, stride, jump, landing and slide transitions.');
