const assert=require('node:assert/strict');
const fs=require('node:fs');
const source=fs.readFileSync(__dirname+'/../src/tide-ragdoll.js','utf8');
const kit=new Function('walkSurface',source+';return {solve:tideRagdoll,reset:tideRagdollReset}');
const floor=()=>.1;
const {solve,reset}=kit(floor);
const target={};
const add=(key,x,y,z)=>target[key]=[x*.0005,.1+y*.0005,-z*.0005];
add('pelvis',0,93,0);add('chest',0,138,0);add('head',0,165,0);
for(const s of [-1,1]){
  const limb=(name,x,y,z)=>add(name+(s===-1?'L':'R'),s*x,y,z);
  limb('shoulder',16,138,0);limb('elbow',30,104,0);limb('wrist',35,70,5);limb('hand',36,60,6);
  limb('hip',8,97,0);limb('knee',12,53,7);limb('ankle',13,10,4);limb('foot',13,8,7);
}
const dist=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
const hit={id:1,velocity:[.28,.16,0]};

const rest=structuredClone(target);
const links=[['pelvis','chest'],['chest','head'],['shoulderL','shoulderR'],['hipL','hipR']];
for(const side of ['L','R']){
  for(const chain of [['shoulder','elbow','wrist','hand'],['hip','knee','ankle','foot']]){
    for(let i=1;i<chain.length;i++)links.push([chain[i-1]+side,chain[i]+side]);
  }
}
for(const [x,z] of [[1,0],[-1,0],[0,1],[0,-1],[.6,.8]]){
  reset();
  const event={id:1,velocity:[.28*x,.16,.28*z]};
  let previous=target;
  for(let i=0;i<=108;i++){
    const t=i/60;
    const p=solve('a',t,target,event);
    for(const [name,joint] of Object.entries(p)){
      assert.ok(joint.every(Number.isFinite));
      assert.ok(joint[1]>=.1,'no joint below ground');
      assert.ok(dist(joint,previous[name])<.019,'continuous motion at 60 Hz');
    }
    for(const [a,b] of links){
      const error=Math.abs(dist(p[a],p[b])-dist(target[a],target[b]));
      assert.ok(error<.0024,'bone lengths hold throughout fall and recovery: '+a+' to '+b);
    }
    if(i===6) assert.ok(x*(p.head[0]-p.pelvis[0])+z*(p.head[2]-p.pelvis[2])>.01,
      'upper body rotates ahead of hips');
    if(i===55){
      assert.ok(p.head[1]>=.11199 && p.head[1]<.124,'skull rests on surface');
      assert.ok(p.pelvis[1]<.118,'pelvis falls under gravity');
      assert.ok(p.head[0]*x+p.head[2]*z>.049,'impulse direction respected');
      assert.ok(dist(p.head,previous.head)<.001,'floor friction settles the body');
    }
    previous=p;
  }
  assert.equal(previous,target,'identical event does not trigger a second hit');
}
assert.deepEqual(target,rest,'simulation never writes incoming network samples');
reset();
function sample(id,fps){
  solve(id,0,target,hit);
  for(let i=1;i<fps/2;i++)solve(id,i/fps,target);
  return solve(id,.5,target);
}
const slow=sample('a',24),fast=sample('b',120);
for(const key in slow)assert.ok(dist(slow[key],fast[key])<1e-8,'fixed simulation steps');
reset('a');
assert.equal(solve('a',.6,target),target);
assert.notEqual(solve('b',.6,target),target,'disconnect only removes one body');
reset();
assert.equal(solve('b',.7,target),target);
const slope=x=>.1+.18*x;
const hillside=kit(slope);
const late=hillside.solve('c',4,target,hit,1);
assert.ok(late.head[1]<.15,'late join catches up to ground contact');
for(let frame=0;frame<=60;frame++){
  const p=hillside.solve('c',4+frame/60,target,null,1);
  for(const [x,y,z] of Object.values(p)) assert.ok(y>=slope(x,z),'no penetration on slopes');
}
assert.equal(hillside.solve('c',6,target,null,0),target,'authoritative recovery');
const wall=new Function('walkSurface','collisionHeight',source+';return tideRagdoll')(floor,(x,z)=>x>.05?.29:.1);
for(let frame=0;frame<72;frame++){
  const pose=wall('blocked',frame/60,target,hit);
  for(const joint of Object.values(pose)){
    assert(joint[0]<=.05,'joints stop against a solid wall');
    assert(joint[1]<.25,'wall cannot launch the body vertically');
  }
}
// Same collision trajectory, different inputs. Steering must change the
// actual articulated pose even with no additional footprint displacement.
function toss(id,steer){
  const frames=[];
  for(let n=0;n<=144;n++){
    const t=n/144,x=.2*Math.min(t/.4,1),y=Math.max(0,.73*t-1.8*t*t);
    const goal=Object.fromEntries(Object.entries(target).map(([k,[a,b,c]])=>[k,[a+x,b+y,c]]));
    const pose=solve(id,t,goal,n?null:hit,Math.min(1,t/.38),{base:[x,.1+y,0],air:y>0,x:0,z:steer});
    assert(Object.values(pose).every(v=>v.every(Number.isFinite)&&v[1]>=.1));
    frames.push(pose);
  }
  return frames;
}
const idle=toss('idle',0),steered=toss('steer',1);
assert(idle[30].pelvis[1]>.19,'launch lifts pelvis');
assert(idle[144].pelvis[0]>.17,'body follows displaced footprint');
assert(dist(idle[44].handL,steered[44].handL)>.005,'steering twists limbs in flight');
assert(dist(idle[138].footR,steered[138].footR)>.005,'grounded limbs respond to effort');
console.log('Passed articulated falls, impact direction, constraints, terrain contact, recovery and peer isolation.');
