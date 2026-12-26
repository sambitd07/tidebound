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
// Holding crouch still permits a short alternating gait, while sliding
// extends both heels and suppresses the step. Include sprint carry-over.
const crouchWalk=phase=>slidePose(.648,{sliding:false,gait:1,stridePhase:phase});
const leftStep=crouchWalk(-Math.PI/2),rightStep=crouchWalk(Math.PI/2);
const leadingSole=pts=>Math.max(...pts.filter(p=>p.x>0&&p.y<.001).map(p=>p.z));
assert(leadingSole(rightStep)>leadingSole(leftStep)+.01,'crouching retains alternating steps');
assert(leadingSole(seated)>leadingSole(rightStep)+.02,'only a slide extends the lead heel');
for(const moveForward of [-1,0,1])for(const slide of [.648,.73,.81]){
  for(let i=0;i<16;i++){
    const pts=slidePose(slide,{gait:1,sprint:1,stridePhase:i*Math.PI/8,moveForward,moveRight:moveForward?0:1});
    assert(pts.every(p=>p.y>-.0001),'knees stay above the floor through the crouch-to-slide transition');
  }
}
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
// A closed swing eases back to the exact rest pose, including its wrist.
const frontHand=(pts,side)=>Math.max(...pts.filter(p=>p.y>.049&&side*p.x>.002).map(p=>p.z));
assert.deepEqual(sample({punch:1}),sample());
const wound=sample({punch:.12}),contact=sample({punch:.39});
assert(frontHand(wound,1)<frontHand(standing,1)-.003,'right fist coils back');
assert(frontHand(contact,1)>frontHand(standing,1)+.008,'cross extends to contact');
assert(frontHand(contact,1)>frontHand(contact,-1)+.01,'other hand guards');
for(const pitch of [-1.1,-.3,.35,.9]){
  const strike=sample({punch:.39,pitch});
  assert(strike.some(p=>p.visible&&p.x>0&&Math.abs(p.u)<.18&&Math.abs(p.v)<.18),'punch follows aim');
}
const continuous=(a,b,limit)=>a.every((p,i)=>Math.hypot(p.x-b[i].x,p.y-b[i].y,p.z-b[i].z)<limit);
for(const slide of [0,.5,1]){
  let last;
  for(let i=0;i<=96;i++){
    const pts=slidePose(slide,{punch:i/96});
    if(last)assert(continuous(pts,last,.004),'punch follows a continuous arc');
    last=pts;
  }
}
for(const punch of [0,.14,.39,.65,.85]){
  const lowStrike=slidePose(1,{punch,pitch:-1.42});
  assert(lowStrike.every(p=>p.y>=-.0001),'knuckles clear the floor while sliding and aiming down');
}
// Compare an actual world-space solve against the local mesh. The
// camera may turn or roll independently while the same points fall.
const solve=new Function(require('node:fs').readFileSync(__dirname+'/../src/tide-ragdoll.js','utf8')+
  '\nreturn tideRagdoll')();
const rest={head:[0,.083,0],chest:[0,.066,0],pelvis:[0,.045,0]};
for(const [key,s] of [['L',-1],['R',1]]){
  rest['shoulder'+key]=[s*.01,.066,0];
  rest['elbow'+key]=[s*.016,.049,0];
  rest['wrist'+key]=[s*.017,.036,-.009];
  rest['hand'+key]=[s*.017,.033,-.013];
  rest['hip'+key]=[s*.005,.045,0];
  rest['knee'+key]=[s*.006,.025,-.007];
  rest['ankle'+key]=[s*.006,.005,0];
  rest['foot'+key]=[s*.006,.004,-.003];
}
const event={id:1,velocity:[.21,.16,.19]};
const draw=(rig,extra={})=>mesh(0,state,{roam:{
  ragdoll:rig,fall:1,eye:[0,.08,.18],base:[0,0,0],right:[1,0,0],heading:0,...extra
}}).slice();
let last;
for(let i=0;i<=72;i++){
  const joints=solve('local',i/60,rest,event);
  const data=draw(joints);
  assert(data.length>0&&data.every(Number.isFinite));
  if(last)assert.equal(data.length,last.length);
  last=data;
  if(i%12)continue;
  // Each anchor is surrounded by the correct limb, regardless of gaze.
  for(const [name,[x,y,z]] of Object.entries(joints)){
    if(name==='head')continue;
    let distance=Infinity;
    for(let j=0;j<data.length;j+=10)
      distance=Math.min(distance,Math.hypot(data[j]-x,data[j+1]-y,data[j+2]-z));
    assert(distance<.008,'mesh follows '+name);
  }
  const turned=draw(joints,{heading:1.3,right:[.3,.4,.86],eye:[.08,.105,.11]});
  assert(turned.every((n,k)=>Math.abs(n-data[k])<.000001),'world joints independent of camera');
  assert.deepEqual(draw({...joints,head:[99,99,99]}),data,'first-person mesh excludes head');
  assert.equal(draw(joints,{forward:[0,0,1]}).length,0,'skip limbs entirely behind the eye');
}
assert(Math.max(...last.filter((_,i)=>i%10===1))<.03,'simulated body lands');
assert.notDeepEqual(draw(rest),last,'impact changes the world-space mesh');
console.log('Passed first-person gait, crouch, slide, punch, world-space ragdoll and camera independence.');
