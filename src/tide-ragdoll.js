// Verlet integration and position-based constraints for the Explore rig.
// Positions are in island world units. The camera moves the collision footprint. Both
// clients integrate the limbs relative to that same moving frame.
const tideRagdoll = (() => {
  const rigs=new Map(), dt=1/144;
  const names=['pelvis','chest','head'];
  for(const side of ['L','R']) {
    for(const joint of ['shoulder','elbow','wrist','hand','hip','knee','ankle','foot']) names.push(joint+side);
  }
  const {max,min,hypot}=Math;
  const clamp=v=>max(0,min(1,v));
  const ease=v=>{const u=clamp(v);return u*u*(3-2*u)};
  const floorAt=(x,z)=>typeof walkSurface==='function'?walkSurface(x,z):0;
  // Use the same solid columns as walking. Unlike a standing capsule,
  // hands and feet can land independently on different steps.
  function contactFloor(x,z){
    const ground=floorAt(x,z);
    if(typeof collisionHeight!=='function')return ground;
    const top=collisionHeight(x,z);
    return top>ground+.012?top:ground;
  }
  const sizes={
    pelvis:[.0078,4], chest:[.008,5],head:[.012,2.4],
    shoulder:[.0044,1.3],elbow:[.0035,.7],wrist:[.003,.46],hand:[.005,.55],
    hip:[.0045,1.7],knee:[.0038,1.2],ankle:[.003,.62],foot:[.004,.7]
  };
  const distance=(a,b)=>hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);

  function launch(pose,now,event,fall){
    const joints={},bones=[],limits=[];
    for(const name of names){
      const [r,mass]=sizes[name.replace(/[LR]$/,'')];
      const p=pose[name].slice();
      joints[name]={name,p,last:p.slice(),r,weight:1/mass};
    }
    function link(a,b){
      const A=joints[a],B=joints[b];
      const rest=max(.0001,distance(A.p,B.p));
      bones.push({A,B,lo:rest,hi:rest});
      return rest;
    }
    function range(a,b,lo,hi=Infinity){limits.push({A:joints[a],B:joints[b],lo,hi})}

    // Triangulated shoulder girdle and pelvis prevent the torso collapsing
    // to a line while still allowing the neck and spine to pivot.
    const spine=link('pelvis','chest'),neck=link('chest','head');
    link('hipL','hipR');link('shoulderL','shoulderR');
    range('pelvis','head',.80*(spine+neck));
    for(const side of ['L','R']){
      const other=side==='L'?'R':'L';
      const shoulder='shoulder'+side,elbow='elbow'+side,wrist='wrist'+side,hand='hand'+side;
      const hip='hip'+side,knee='knee'+side,ankle='ankle'+side,foot='foot'+side;
      link('chest',shoulder);link('pelvis',hip);
      link('chest',hip);link('pelvis',shoulder);
      link(hip,shoulder);link(hip,'shoulder'+other);
      const arm=link(shoulder,elbow)+link(elbow,wrist);
      const leg=link(hip,knee)+link(knee,ankle);
      link(wrist,hand);link(ankle,foot);
      // Angular stops expressed as endpoint spans by the cosine rule.
      // Rounded hands and feet also keep their distance from the torso.
      range(shoulder,wrist,arm*.28,arm*.998);
      range(hip,ankle,leg*.32,leg*.999);
      range(knee,foot,leg*.43);
      range(elbow,hand,arm*.43);
      range('head',shoulder,.011);
      range('head',hand,.016);
      range('head',elbow,.015);
      range('chest',hand,.012);
      range('pelvis',wrist,.011);
      range('pelvis',hand,.012);
      range('pelvis',knee,.017);
    }
    range('kneeL','kneeR',.008);
    range('footL','footR',.009);

    const velocity=event?.velocity||[];
    const vx=Number.isFinite(velocity[0])?velocity[0]:0;
    const vz=Number.isFinite(velocity[2])?velocity[2]:0;
    const vy=Number.isFinite(velocity[1])?max(-.12,min(.45,velocity[1])):.16;
    const speed=hypot(vx,vz),dx=speed?vx/speed:0,dz=speed?vz/speed:1;
    const kick=speed?min(.56,speed):.28;
    // A right cross strikes off-centre. Apply yaw around the spine,
    // strongest at the shoulders, so the limbs carry angular momentum.
    const spin=kick*17;
    // A chest-height impulse produces angular momentum even on level ground.
    // Hands trail the upper arms, with a small outward kick on each side.
    for(const name of names){
      const {p,last}=joints[name];
      const lever=clamp((p[1]-pose.pelvis[1]+.04)/.074);
      const side=name.endsWith('L')?-1:name.endsWith('R')?1:0;
      const free=/^(hand|wrist|elbow)/.test(name);
      const thrust=kick*(.08+1.42*lever*lever);
      const spread=side*kick*(free?.37:.043);
      const omega=spin*(.28+lever);
      last[0]-=(dx*thrust+dz*spread+omega*(p[2]-pose.pelvis[2]))*dt;
      last[1]-=(vy*(.53+.55*lever)+(free?.047*side:0))*dt;
      last[2]-=(dz*thrust-dx*spread-omega*(p[0]-pose.pelvis[0]))*dt;
    }
    const lag=fall>.15?.30*fall:0;
    return {joints,points:Object.values(joints),bones,limits,time:now-lag,start:now-lag,
      event:event?.id,peak:fall||0,restoring:false};
  }

  function constrain({A,B,lo,hi}){
    const a=A.p,b=B.p,x=b[0]-a[0],y=b[1]-a[1],z=b[2]-a[2];
    const d=Math.sqrt(x*x+y*y+z*z);
    if(d<1e-10||(d>=lo&&d<=hi))return;
    const amount=(d-(d<lo?lo:hi))/(d*(A.weight+B.weight));
    const u=amount*A.weight,v=amount*B.weight;
    a[0]+=x*u;a[1]+=y*u;a[2]+=z*u;
    b[0]-=x*v;b[1]-=y*v;b[2]-=z*v;
  }
  function step(rig,anchor,drive,shift){
    const air=drive?.air;
    const effort=drive?hypot(drive.x,drive.z):0;
    const age=rig.time-rig.start;
    const kick=Math.sin(age*15);
    // Carry momentum through touchdown, with the head and limbs trailing
    // the pelvis. Opposing forces twist the spine without propelling it.
    if(shift)for(const {p,last,name,r} of rig.points){
      // Do not translate a hanging limb through a wall when the footprint
      // moves. Leave that joint behind and let the bone constraints pull.
      const blocked=contactFloor(p[0]+shift[0],p[2]+shift[2])+r>p[1]+.014;
      for(let i=0;i<3;i++){
        if(i!==1&&blocked)continue;
        p[i]+=shift[i];last[i]+=shift[i];
      }
      if(!effort)continue;
      const side=name.endsWith('L')?-1:name.endsWith('R')?1:0;
      const limb=/^(hand|wrist|foot|ankle)/.test(name);
      const pull=limb?side*kick*5:name==='head'||name==='chest'?2.5:-.65;
      p[0]+=drive.x*pull*dt*dt;
      p[2]+=drive.z*pull*dt*dt;
      if(limb)p[1]+=effort*(2.7+side*kick*5)*dt*dt;
    }
    for(const {p,last} of rig.points){
      for(let i=0;i<3;i++){
        const velocity=(p[i]-last[i])*.994;
        last[i]=p[i];
        p[i]+=velocity;
      }
      // While airborne, the moving frame already integrates gravity.
      p[1]-=(air ? .68 : 3.6)*dt*dt;
    }
    const pelvis=rig.joints.pelvis.p;
    const dx=pelvis[0]-anchor[0],dz=pelvis[2]-anchor[2],travel=hypot(dx,dz);
    if(travel>.085){
      const k=1-.085/travel;
      for(const {p} of rig.points){p[0]-=dx*k;p[2]-=dz*k}
    }
    // Resolve the surface at the predicted landing point. A steep step
    // blocks lateral motion instead of catapulting the player onto its top.
    for(const joint of rig.points){
      const {p,last,r}=joint;
      let floor=contactFloor(p[0],p[2])+r;
      if(floor>last[1]+.014){
        p[0]=last[0];p[2]=last[2];
        floor=contactFloor(p[0],p[2])+r;
      }
      joint.floor=floor;
    }
    for(let pass=0;pass<8;pass++){
      for(const link of rig.limits) constrain(link);
      for(const link of rig.bones) constrain(link);
      for(const {p,last,r,floor} of rig.points){
        // Constraints can push a joint across a wall even after the
        // integration pass. Resolve against its last clear position.
        if(typeof collisionHeight==='function' && collisionHeight(p[0],p[2])+r>max(last[1],p[1])+.014){
          p[0]=last[0];p[2]=last[2];
        }
        p[1]=max(floor,p[1]);
      }
    }
    for(const {p,last,r} of rig.points){
      const floor=contactFloor(p[0],p[2])+r;
      if(p[1]>floor+.0001)continue;
      const incoming=max(0,last[1]-p[1]);
      p[1]=floor;
      last[1]=floor-incoming*.24;
      last[0]+=(p[0]-last[0])*.52;
      last[2]+=(p[2]-last[2])*.52;
    }
  }

  // fall is the interpolated network envelope. Without one, use the same
  // 1.25 s knockdown and .52 s stand-up interval as the local camera.
  function solve(id,now,pose,event,fall,drive){
    let rig=rigs.get(id);
    if(!Number.isFinite(now)||!pose||names.some(k=>pose[k]?.length!==3||!pose[k].every(Number.isFinite)))return pose;
    const controlled=Number.isFinite(fall);
    const fresh=event&&(!rig||event.id!==rig.event);
    if(fresh||(!rig&&controlled&&fall>0)){
      rig=launch(pose,now,event,fall);
      rig.base=drive?.base;
      rigs.set(id,rig);
    }
    if(!rig||rig.done)return pose;
    const elapsed=now-rig.start;
    const amount=controlled?clamp(fall):1-ease((elapsed-1.25)/.52);
    if(elapsed<0||(!amount&&(rig.peak>0||elapsed>1.77))){
      // Retain the event ID only, so repeated network frames cannot hit twice.
      rigs.set(id,{done:true,event:rig.event});
      return pose;
    }
    if(amount<rig.peak-.0001)rig.restoring=true;
    rig.peak=max(rig.peak,amount);
    // Fixed steps keep the same strike reproducible at different refresh
    // rates. Bound catch-up following a backgrounded tab.
    rig.time=max(rig.time,now-.5);
    const steps=Math.floor((now-rig.time+1e-9)/dt);
    const shift=steps&&drive&&rig.base?drive.base.map((v,i)=>(v-rig.base[i])/steps):null;
    if(steps&&drive)rig.base=drive.base;
    for(let n=0;n<steps;n++){
      step(rig,pose.pelvis,drive,shift);
      rig.time+=dt;
    }
    const recovery=rig.restoring?1-amount:0;
    const result={};
    for(const name of names){
      const {p,r}=rig.joints[name], goal=pose[name];
      const q=[0,0,0];
      for(let i=0;i<3;i++)q[i]=p[i]+(goal[i]-p[i])*recovery;
      q[1]=max(q[1],floorAt(q[0],q[2])+r);
      result[name]=q;
    }
    // A position blend alone shortens bones as a horizontal body rises.
    // Reproject the blended pose onto its skeleton. Ease the rest spans
    // toward the live animation so the final step joins its exact gait.
    if(recovery>0){
      const final=ease((recovery-.89)/.11);
      const projected={};
      for(const name of names){
        const joint=rig.joints[name];
        projected[name]={p:result[name],weight:joint.weight,r:joint.r};
      }
      const shapes=rig.bones.map(({A,B,lo})=>{
        const a=A.name,b=B.name;
        const length=lo+(distance(pose[a],pose[b])-lo)*recovery;
        return {A:projected[a],B:projected[b],lo:length,hi:length};
      });
      for(let pass=0;pass<14;pass++){
        for(const shape of shapes)constrain(shape);
        for(const name of names){
          const {p,r}=projected[name];
          p[1]=max(p[1],floorAt(p[0],p[2])+r);
        }
      }
      if(final)for(const name of names){
        const q=result[name],goal=pose[name];
        for(let i=0;i<3;i++)q[i]+=(goal[i]-q[i])*final;
      }
    }
    return result;
  }
  solve.reset=id=>{if(id===undefined)rigs.clear();else rigs.delete(id)};
  return solve;
})();
function tideRagdollReset(id){tideRagdoll.reset(id)}
