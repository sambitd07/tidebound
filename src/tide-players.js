// The camera and every visible explorer share the same 19-joint skeleton.
// TidePresence supplies interpolated poses. Only a hit owns simulation state,
// keyed by the remote public ID or an isolated local symbol.
const tidePlayerMesh = (() => {
  const {sin,cos,abs,min,max,hypot,PI}=Math;
  const clamp=(v,lo,hi)=>min(hi,max(lo,v));
  const number=(v,fallback=0)=>Number.isFinite(v)?v:fallback;
  const clip=v=>clamp(number(v),0,1);
  const smooth=v=>{const t=clip(v);return t*t*(3-2*t)};
  const unit=.0005, shadows=[];
  // The viewer and the remote rigs share a 165-unit eye line. Positive
  // local Z points out through the chest.
  // Three remote explorers at 1,206 triangles each. Stream consecutive frames
  // into reusable storage rather than allocating a second mesh per tick.
  const output=new Float32Array(6000*30);
  let cursor=0;
  function vertex(a,col,k,material=.56){
    output[cursor++]=a[0];output[cursor++]=a[1];output[cursor++]=a[2];
    output[cursor++]=col[0]*k;output[cursor++]=col[1]*k;output[cursor++]=col[2]*k;
    output[cursor++]=material;output[cursor++]=0;output[cursor++]=0;output[cursor++]=0;
  }
  const localId=Symbol("local explorer");
  const falls=new Set();
  let impact=0,room=null;
  function release(id){
    if(falls.delete(id)&&typeof tideRagdollReset==='function')tideRagdollReset(id);
  }
  function clear(){
    previousBoard.clear();
    mesh.moving=false;
    for(const id of falls)if(id!==localId)release(id);
    shadows.length=0;
  }
  // Reconstruct a rigid orientation from the solved particle axes. The
  // joints bend independently, but neither the skull nor the eyes shear.
  function frameOf(origin,across,up){
    const normalize=(v,fallback)=>{
      const length=hypot(...v);
      return length>1e-6?v.map(a=>a/length):fallback;
    };
    const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
    const Y=normalize(up,[0,1,0]);
    const Z=normalize(cross(across,Y),abs(Y[2])<.9?[0,0,1]:[1,0,0]);
    const X=normalize(cross(Y,Z),[1,0,0]);
    return (u,h,v)=>origin.map((value,i)=>value+X[i]*u+Y[i]*h+Z[i]*v);
  }
  const delta=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
  const mix=(a,b,t)=>a+(b-a)*t;
  function poseRig(p,seat,time){
    const {x,y,z}=p;
    const yaw=number(p.heading),cs=cos(yaw),sn=sin(yaw);
    const body=(u,h,v)=>[x+unit*(cs*u+sn*v),y+unit*h,z+unit*(sn*u-cs*v)];
    const steps=number(p.stridePhase),sprint=clip(p.sprint),slide=clip(p.slide);
    // The foot height already includes ballistic travel and moving platforms.
    // Jump height controls the bend of the limbs only.
    const air=p.grounded===false?smooth(number(p.jumpHeight)/.095):0;
    const heels=smooth((slide-.648)/.352);
    const gait=clip(p.gait)*(1-air)*(1-.48*slide)*(1-heels);
    const forward=clamp(number(p.moveForward,1),-1,1);
    const strafe=clamp(number(p.moveRight),-1,1);
    const pitch=clamp(number(p.pitch),-1.42,1.42);
    const fall=clip(p.fall),punch=clip(p.punch);
    // Draw the right fist back, accelerate to contact, then return to the
    // stride. Normalized timings match the local first-person motion.
    const wind=smooth(punch/.11)*(1-smooth((punch-.11)/.13))*(1-fall);
    const strike=smooth((punch-.105)/.285)*(1-smooth((punch-.46)/.34))*(1-fall);
    const aim=clamp(pitch,-.95,.95);
    const beat=time*(2.15+.09*seat)+seat*1.7;
    const bob=1.35*sin(beat)+gait*((3.1+1.6*sprint)*cos(2*steps)-1.2*cos(steps));
    const hipShift=1.8*sin(beat*.61)-gait*4.2*cos(steps-.3);
    const lean=.04*sin(beat*.73)+.10*gait*cos(steps-.66)-.13*gait*strafe;
    // Weight shifts onto the front leg before the fist arrives. Keep the
    // feet planted while the shoulder follows through the contact plane.
    const slope=gait*forward*(7+11*sprint)+air*3+strike*26-wind*4;
    // Blend down into a heel-led slide, matching the camera's 73-unit drop.
    const spine=(u,h,v)=>{
      const f=(h-77)/63;
      const twist=(strike*.38-wind*.21)*f;
      return [hipShift+u*.75*cos(twist)-v*.87*sin(twist)+lean*53*f*f,
        93+(h-77)*.826+bob-lean*u*f-(65+8*f)*slide,
        u*.75*sin(twist)+v*.87*cos(twist)+strike*12+slope*f*f+f*2*sin(beat-.7)+(22-28*f)*slide];
    };
    const neck=spine(0,139,0);
    const roll=-lean*.84+.055*sin(beat*.78-.52)+.12*gait*cos(steps-1.35);
    const tilt=pitch*.63+.038*sin(beat-.65)+.086*gait*sin(steps*2-1.47);
    const headYaw=.034*sin(beat*.71)+.067*gait*cos(steps-.77);
    const cr=cos(roll),sr=sin(roll),cp=cos(tilt),sp=sin(tilt),ch=cos(headYaw),sh=sin(headYaw);
    const neckBounce=1.9*sin(beat-.9)+2.9*gait*sin(steps*2-1.64);
    const headPoint=(u,h,v)=>{
      const a=(h-144)*1.085;
      const b=a*cp+v*sp,forward=v*cp-a*sp;
      const across=u*cr-b*sr;
      return [neck[0]+across*ch+forward*sh,neck[1]+b*cr+u*sr+neckBounce,
        neck[2]+forward*ch-across*sh];
    };
    // Only adjust soles for small local slopes. The received foot plane
    // takes precedence on moving platforms and during jumps.
    const surface=typeof walkSurface==='function'?walkSurface:null;
    const ground=surface&&p.grounded!==false?surface(x,z):NaN;
    const rig={pelvis:spine(0,77,0),chest:spine(0,131,0),head:headPoint(0,163,0)};
    for(const side of [-1,1]){
      const phase=steps+(side<0?PI:0);
      const step=sin(phase)*gait,lift=max(0,cos(phase))*gait;
      const flight=smooth((cos(phase)+.75)/1.75)*sprint*gait;
      const tuck=air*(.74+.18*side);
      const reachZ=forward*(step*(27+17*sprint)-flight*16);
      const footU=side*(13+lift*4+4*slide)+strafe*step*14;
      const footV=7+reachZ+tuck*(side*17+4)+14*slide+(72+12*side)*heels;
      let base=lift*11+flight*19+tuck*23;
      if(abs(ground-y)<.009){
        const foot=body(footU,0,footV);
        const relief=number(surface(foot[0],foot[2]),ground)-ground;
        base+=clamp(relief/unit,-16,16)*(1-slide);
      }
      const ankle=[footU,base+10,footV-3],hip=spine(side*11,82,0);
      const dy=hip[1]-ankle[1],dz=ankle[2]-hip[2],span=hypot(dy,dz)||1;
      const bend=.5*Math.sqrt(max(0,88*88-span*span-(hip[0]-ankle[0])**2));
      const knee=[(hip[0]+ankle[0])/2+side*(3+4*lift+6*slide),
        (hip[1]+ankle[1])/2+bend*dz/span,
        (hip[2]+ankle[2])/2+bend*dy/span];
      // Counter-swing opposite the stride, spread for balance in the air,
      // then sweep back to brace against the ground during a slide.
      const shoulder=spine(side*21,131,0);
      const sway=sin(beat*1.13+side*.6);
      const arc=.39+.08*sway+.09*gait+max(0,-side*lean)*1.52+.94*air+.28*slide;
      const swing=-step*forward*(.69+.37*sprint)+.06*sway+.1*air+.28*slide-.64*heels;
      const reach=(from,L,angle,pitch)=>[
        from[0]+side*L*sin(angle)*cos(pitch),
        from[1]-L*cos(angle)*cos(pitch),
        from[2]+L*sin(pitch)];
      const jab=side===1?strike:0,draw=side===1?wind:0;
      const guard=side<0?strike*.55:0;
      const elbow=reach(shoulder,36+13*jab,mix(arc,.15,jab)+draw*.36,
        mix(swing-draw*.48-guard*.25,PI*.5+aim-.12,jab));
      const drag=-gait*forward*sin(phase-.68);
      const wrist=reach(elbow,35+15*jab,mix(.13+.1*sway+.72*air+.34*slide,-.13,jab),
        mix(.18+.1*sway+drag*(.61+.23*sprint)+.36*sprint*gait+.35*air+.42*slide-1.24*heels+
          draw*1.69+guard*2.35,PI*.5+aim+.12,jab));
      const hand=reach(wrist,10,mix(.12+.25*sin(beat-1.25)+.44*air,0,jab),
        mix(.29+swing*.38-.89*slide+draw*1.61+guard*2.3,PI*.5+aim,jab));
      if(slide>0){
        wrist[1]=max(wrist[1],14);
        hand[1]=max(hand[1],11);
      }
      const suffix=side<0?'L':'R';
      for(const [key,value] of Object.entries({hip,knee,ankle,foot:[footU,base+8,footV],shoulder,elbow,wrist,hand}))
        rig[key+suffix]=value;
    }

    return {rig,body,cs,sn,spine,headPoint,beat,gait,steps,tilt,headYaw,pitch,fall};
  }

  function worldPose(id,p,clock,{rig,body,fall}){
    const target={};
    for(const key in rig)target[key]=body(...rig[key]);
    if(!fall||typeof tideRagdoll!=='function'){
      release(id);
      return target;
    }
    let impulse;
    if(!falls.has(id)){
      const dx=number(p.hitX),dz=number(p.hitZ),speed=.28/(hypot(dx,dz)||1);
      impulse={id:++impact,velocity:[dx*speed,.16,dz*speed]};
      falls.add(id);
    }
    const sn=sin(number(p.heading)),cs=cos(number(p.heading));
    const f=number(p.moveForward),r=number(p.moveRight);
    return tideRagdoll(id,clock,target,impulse,fall,{
      base:[p.x,p.y,p.z],air:p.grounded===false,
      x:sn*f+cs*r,z:sn*r-cs*f
    });
  }

  // The first-person camera and body consume world-space joint centres.
  // No local mesh, peer shadow or nameplate is emitted by this path.
  function localRagdoll(p,clock){
    if(!p){release(localId);return null}
    const [x,y,z]=p.base??[p.x,p.y,p.z];
    if(![x,y,z,clock].every(Number.isFinite))return null;
    const pose={...p,x,y,z,pitch:p.lookPitch??p.pitch};
    const quiet=typeof calm!=='undefined'&&calm.matches;
    const rig=poseRig(pose,number(p.seat),quiet?1:clock);
    return worldPose(localId,pose,clock,rig);
  }
  window.TidePlayers={localRagdoll};

  function portrait(p,seat,color,time,clock){
    const {x,y,z}=p;
    const pose=poseRig(p,seat,time);
    const {rig,body,cs,sn,spine,headPoint,beat,gait,steps,tilt,headYaw,pitch,fall}=pose;
    let torso=(u,h,v)=>body(...spine(u,h,v));
    let face=(u,h,v)=>body(...headPoint(u,h,v));
    const triangle=(a,b,c,tint,k=1)=>{
      const col=rgb(tint);
      vertex(a,col,k);vertex(b,col,k);vertex(c,col,k);
    };
    const panel=(a,b,c,d,color,k)=>{triangle(a,b,c,color,k);triangle(a,c,d,color,k)};
    const ring=(frame,u,h,v,w,d,n)=>Array.from({length:n},(_,i)=>{
      const a=(i+.5)*2*PI/n;
      return frame(u+sin(a)*w,h,v+cos(a)*d);
    });
    function limb(a,b,r,R,c) {
      // The second cross axis follows the bone's pitch, keeping rings square
      // to each arm as it swings.
      const dy=b[1]-a[1],dz=b[2]-a[2],dx=b[0]-a[0];
      const len=hypot(dy,dz), L=hypot(dx,len);
      function point(o,i,width){
        const s=sin(i*PI/3)*width, q=cos(i*PI/3)*width;
        if(len<.0001) return body(o[0],o[1]+s,o[2]+q);
        return body(o[0]+s*len/L,o[1]-(q*dz+s*dx*dy/L)/len,o[2]+(q*dy-s*dx*dz/L)/len);
      }
      let A=point(a,0,r),B=point(b,0,R);
      for(let i=1;i<=6;i++){
        const C=point(a,i,r), D=point(b,i,R);
        panel(A,C,D,B,c);
        A=C;B=D;
      }
    }
    // A lathed ellipsoid gives knees, mitts and eyes a shared faceted shape.
    function round(frame,u,h,v,w,H,d,c,n=7,rows=4){
      let prev;
      for(let j=1;j<rows;j++){
        const lat=j*PI/rows;
        const next=ring(frame,u,h-H*cos(lat),v,w*sin(lat),d*sin(lat),n);
        for(let i=0;i<n;i++){
          const k=(i+1)%n;
          if(prev) panel(prev[i],prev[k],next[k],next[i],c);
          else triangle(frame(u,h-H,v),next[k],next[i],c);
          if(j===rows-1) triangle(next[i],next[k],frame(u,h+H,v),c);
        }
        prev=next;
      }
    }
    let throat=headPoint(0,157,0);
    if(fall>0&&typeof tideRagdoll==='function'){
      const solved=worldPose(p.id,p,clock,pose);
      // Physics runs in island coordinates. Convert back into the original
      // rig's frame so normal and simulated poses share the same mesh.
      for(const key in rig){
        const joint=solved[key],a=(joint[0]-x)/unit,b=(joint[2]-z)/unit;
        rig[key]=[cs*a+sn*b,(joint[1]-y)/unit,sn*a-cs*b];
      }
      const across=delta(rig.shoulderR,rig.shoulderL);
      const up=delta(rig.chest,rig.pelvis);
      const trunk=frameOf(rig.pelvis,across,up);
      const backLength=hypot(...up);
      torso=(u,h,v)=>body(...trunk(u*.75,(h-77)*backLength/54,v*.87));
      const skull=frameOf(rig.head,across,delta(rig.head,rig.chest));
      throat=skull(0,-7,0);
      face=(u,h,v)=>body(...skull(u,(h-163)*1.085,v));
    }else release(p.id);
    for(const side of ['L','R']){
      const hip=rig['hip'+side],knee=rig['knee'+side],ankle=rig['ankle'+side],foot=rig['foot'+side];
      const shoulder=rig['shoulder'+side],elbow=rig['elbow'+side],wrist=rig['wrist'+side],hand=rig['hand'+side];
      limb(hip,knee,8.1,6.5,color);
      round(body,...knee,7.3,7.3,7.3,color,7,4);
      limb(knee,ankle,6.6,5.4,color);
      round(body,...foot,9.6,8,16,color,8,5);
      round(body,...shoulder,8.6,8.8,8.5,color,6,3);
      limb(shoulder,elbow,8.4,6.3,color);
      round(body,...elbow,6.8,6.7,6.8,color,6,3);
      limb(elbow,wrist,6.5,5.5,color);
      limb(wrist,hand,5.7,6.8,color);
      round(body,...hand,8.8,11,8.6,color,8,5);
    }

    // One unbroken seat colour from the soles to the crown. A waisted
    // surface bends with the spine, without separate costume pieces.
    let previous;
    for(const [h,w,d] of [[76,4,4],[80,16,13],[88,20,15],[103,18,14],
      [120,22,16],[130,24,16],[138,17,13],[141,8,9]]){
      const next=ring(torso,0,h,0,w,d,10);
      for(let i=0;i<10;i++){
        const j=(i+1)%10;
        if(previous)panel(previous[i],previous[j],next[j],next[i],color);
        else triangle(torso(0,75,0),next[i],next[j],color);
      }
      previous=next;
    }
    // Link the neck to the animated head, including the delayed bounce.
    limb(rig.chest,throat,8.5,7.9,color);
    round(face,0,163,0,21,19.8,19.6,color,12,7);
    // Gaze leads the head. The two pupils settle at slightly different
    // speeds, and the sclera squashes to a sliver during a blink.
    const blinkCycle=(time+1.29+seat*.719)%(3.8+seat*.32);
    const blink=1-.93*max(0,1-abs(blinkCycle-.11)/.105);
    for(const side of [-1,1]){
      const eyeX=side*10.2,eyeY=164+.36*side,eyeZ=17;
      const follow=-headYaw;
      const dart=sin(time*5.7+side*.73)*.034+gait*.069*sin(steps*2-side*.7);
      const ux=follow+dart-side*.1,uy=clamp(pitch-tilt,-.38,.38)+.052*sin(beat+side*.27);
      const uz=Math.sqrt(max(.1,1-ux*ux-uy*uy));
      const radius=9.3;
      round(face,eyeX,eyeY,eyeZ,radius,radius*blink,radius,'#fffdf4',10,6);
      round(face,eyeX+ux*8.5,eyeY+uy*8.5*blink,eyeZ+uz*8.5,
        4.35,4.55*blink,2.45,'#172024',9,5);
    }
    return face(0,163,0);
  }

  const previousBoard=new Map();
  const boardFields=['x','y','z','heading','pitch','gait','sprint','slide','jumpHeight','stridePhase','fall','punch'];
  function mapView(cam){
    // Read display dimensions rather than the supersampled render target.
    const pixel=clamp(2*number(cam.sy,4)/max(1,number(window.innerHeight,800)),.001,.026);
    const yaw=number(cam.yaw),pitch=number(cam.pitch,.84);
    const c=cos(yaw),s=sin(yaw),h=sin(pitch),v=cos(pitch);
    return {pixel,scale:clamp(245*pixel,1,2.35),right:[c,0,s],up:[s*h,v,-c*h]};
  }

  function miniature(view,start,p,head,color){
    const {scale,pixel,right,up}=view;
    // Enlarge only the drawn figure around its transmitted soles. A flying
    // explorer's altitude and all physics stay in island coordinates.
    if(scale!==1){
      for(let i=start;i<cursor;i+=10){
        output[i]=p.x+(output[i]-p.x)*scale;
        output[i+1]=p.y+(output[i+1]-p.y)*scale;
        output[i+2]=p.z+(output[i+2]-p.z)*scale;
      }
    }
    const centre=[p.x,p.y,p.z].map((base,i)=>
      base+(head[i]-base)*scale+up[i]*(.012*scale+8*pixel));
    // A camera-facing, depth-tested kite. Its rim and facets share edges,
    // avoiding coplanar outlines or an interactive overlay above the board.
    const corner=(x,y)=>centre.map((v,i)=>v+pixel*(right[i]*x+up[i]*y));
    const ring=k=>[corner(0,4*k),corner(5*k,0),corner(0,-6*k),corner(-5*k,0)];
    const outside=ring(1),inside=ring(.72);
    const ink=rgb('#1b2927'),tint=rgb(color);
    function tri(a,b,c,t,k){
      vertex(a,t,k,2);vertex(b,t,k,2);vertex(c,t,k,2);
    }
    for(let i=0;i<4;i++){
      const j=(i+1)%4;
      tri(outside[i],outside[j],inside[i],ink,1);
      tri(inside[i],outside[j],inside[j],ink,1);
      tri(centre,inside[i],inside[j],tint,[1,.78,.89,1][i]);
    }
  }

  function mesh(time,s,cam) {
    if(room!==s?.code){clear();room=s?.code}
    shadows.length=0;
    mesh.moving=false;
    if(!s?.players?.length){clear();window.TidePlayerTags.clear();return null}
    const peers=window.TidePresence?.peers()||[];
    if(!peers.length){clear();window.TidePlayerTags.clear();return null}
    const quiet=typeof calm!=='undefined'&&calm.matches;
    const board=cam.roam?null:mapView(cam);
    const heads=[];
    cursor=0;
    for(const [seat,player] of s.players.entries()){
      if(player.id==='me'||shadows.length===3)continue;
      const p=peers.find(peer=>peer?.id===player.id);
      if(!p||![p.x,p.y,p.z].every(Number.isFinite))continue;
      const shadow=[p.x,p.y,p.z,57*unit*(board?board.scale:1)];
      if(p.fall>0)shadow.fall=clip(p.fall);
      if(p.jumpHeight>0)shadow.jumpHeight=number(p.jumpHeight);
      shadows.push(shadow);
      const start=cursor;
      const head=portrait(p,seat,player.color,quiet?1:time,quiet?performance.now()*.001:time);
      if(board){
        miniature(board,start,p,head,player.color);
        const last=previousBoard.get(p.id);
        if(!last||p.fall>0||p.punch>0||boardFields.some(k=>abs(number(last[k])-number(p[k]))>.00001))mesh.moving=true;
        previousBoard.set(p.id,{...p});
      }
      heads.push({player,pose:p,head});
    }
    for(const id of falls)if(id!==localId&&!heads.some(h=>h.player.id===id))release(id);
    if(board){
      for(const id of previousBoard.keys())if(!heads.some(h=>h.player.id===id))previousBoard.delete(id);
      window.TidePlayerTags.clear();
    }else{
      previousBoard.clear();
      window.TidePlayerTags.update(heads,cam.roam);
    }
    return cursor?output.subarray(0,cursor):null;
  }
  window.addEventListener?.('pagehide',clear);
  window.document?.getElementById('game')?.addEventListener('roamchange',clear);
  mesh.shadows=shadows;
  return mesh;
})();
function tidePlayerShadows(){return tidePlayerMesh.shadows}


// Unscaled, integer-aligned labels stay crisp even when the 3D target is
// rendered below the display resolution. Names always come from the roster.
window.TidePlayerTags=(()=>{
  const labels=new Map();
  let visibleCount=0,moving=false;
  // Each row is a five-bit ink mask. Trim empty columns for narrow letters.
  const glyphs={
    A:[14,17,17,31,17,17,17],B:[30,17,17,30,17,17,30],C:[15,16,16,16,16,16,15],
    D:[30,17,17,17,17,17,30],E:[31,16,16,30,16,16,31],F:[31,16,16,30,16,16,16],
    G:[15,16,16,19,17,17,15],H:[17,17,17,31,17,17,17],I:[14,4,4,4,4,4,14],
    J:[7,2,2,2,2,18,12],K:[17,18,20,24,20,18,17],L:[16,16,16,16,16,16,31],
    M:[17,27,21,21,17,17,17],N:[17,25,25,21,19,19,17],O:[14,17,17,17,17,17,14],
    P:[30,17,17,30,16,16,16],Q:[14,17,17,17,21,18,13],R:[30,17,17,30,20,18,17],
    S:[15,16,16,14,1,1,30],T:[31,4,4,4,4,4,4],U:[17,17,17,17,17,17,14],
    V:[17,17,17,17,17,10,4],W:[17,17,17,21,21,27,17],X:[17,17,10,4,10,17,17],
    Y:[17,17,10,4,4,4,4],Z:[31,1,2,4,8,16,31],
    a:[0,0,14,1,15,17,15],b:[16,16,30,17,17,17,30],c:[0,0,15,16,16,16,15],
    d:[1,1,15,17,17,17,15],e:[0,0,14,17,31,16,15],f:[3,4,4,15,4,4,4],
    g:[0,0,15,17,17,15,1,14],h:[16,16,30,17,17,17,17],i:[4,0,12,4,4,4,14],
    j:[2,0,6,2,2,2,2,12],k:[16,16,18,20,24,20,18],l:[12,4,4,4,4,4,2],
    m:[0,0,26,21,21,21,21],n:[0,0,30,17,17,17,17],o:[0,0,14,17,17,17,14],
    p:[0,0,30,17,17,30,16,16],q:[0,0,15,17,17,15,1,1],r:[0,0,11,12,8,8,8],
    s:[0,0,15,16,14,1,30],t:[0,8,30,8,8,8,6],u:[0,0,17,17,17,17,15],
    v:[0,0,17,17,17,10,4],w:[0,0,17,17,21,21,10],x:[0,0,17,10,4,10,17],
    y:[0,0,17,17,17,15,1,14],z:[0,0,31,2,4,8,31],
    0:[14,17,19,21,25,17,14],1:[4,12,4,4,4,4,14],2:[14,17,1,2,4,8,31],
    3:[30,1,1,14,1,1,30],4:[2,6,10,18,31,2,2],5:[31,16,16,30,1,1,30],
    6:[14,16,16,30,17,17,14],7:[31,1,2,4,8,8,8],8:[14,17,17,14,17,17,14],
    9:[14,17,17,15,1,1,14],'-':[0,0,0,31],'.':[0,0,0,0,0,0,4],
    '_':[0,0,0,0,0,0,31],"'" :[4,4,8],'!':[4,4,4,4,4,0,4],' ':[]
  };
  function pixelText(label,name){
    label.textContent=name;
    const letters=Array.from(name,c=>glyphs[c]);
    if(!letters.every(Boolean))return;
    const bitmap=window.document.createElement('canvas');
    const ctx=bitmap.getContext?.('2d');
    if(!ctx)return;
    let cursor=0;
    const dots=[];
    for(const rows of letters){
      const mask=rows.reduce((v,b)=>v|b,0);
      if(!mask){cursor+=4;continue}
      for(let bit=16;bit;bit>>=1){
        if(bit>mask)continue;
        for(let y=0;y<rows.length;y++)if(rows[y]&bit)dots.push([cursor,y]);
        cursor++;
        if(!(mask&(bit-1)))break;
      }
      cursor++;
    }
    bitmap.width=cursor*2;
    bitmap.height=18;
    ctx.fillStyle='#151416';
    for(const [x,y] of dots)ctx.fillRect(2*x+2,2*y+2,2,2);
    ctx.fillStyle='#fff';
    for(const [x,y] of dots)ctx.fillRect(2*x,2*y,2,2);
    bitmap.setAttribute('aria-hidden','true');
    label.classList.add('tide-name-pixels');
    label.append(bitmap);
  }
  function clear(){
    for(const label of labels.values())label.el.remove();
    labels.clear();
    visibleCount=0;
    moving=false;
  }
  const motionFields=['x','y','z','heading','pitch','gait','sprint','slide','jumpHeight','stridePhase','punch','fall'];
  function update(heads,view){
    const board=window.document?.getElementById('board');
    if(!board||!heads.length||!view?.forward)return clear();
    const w=board.clientWidth,h=board.clientHeight;
    const {eye,right,up,forward,tanHalfFov}=view;
    const focal=h/(2*tanHalfFov);
    const placed=[];
    moving=false;
    for(const [id,label] of labels){
      if(!heads.some(item=>item.player.id===id)){
        label.el.remove();labels.delete(id);
      }
    }
    // Sort front to back so stacked names never obscure a nearer explorer.
    for(const item of heads){
      const [x,y,z]=item.head;
      const dx=x-eye[0],dy=y-eye[1],dz=z-eye[2];
      const dot=v=>dx*v[0]+dy*v[1]+dz*v[2];
      item.depth=dot(forward);
      item.side=dot(right);item.rise=dot(up);
      item.distance=Math.hypot(dx,dy,dz);
    }
    heads.sort((a,b)=>a.depth-b.depth);
    for(const {player,pose,head,depth,side,rise,distance} of heads){
      let label=labels.get(player.id);
      if(label&&label.name!==player.name){
        label.el.remove();labels.delete(player.id);label=null;
      }
      if(typeof player.name!=='string'||!player.name.trim())continue;
      const px=w/2+side*focal/depth;
      const py=h/2-rise*focal/depth;
      if(!(depth>.019&&distance<4&&px>0&&px<w&&py>0&&py<h)||
          (typeof tideTagOccluded==='function'&&tideTagOccluded(eye,head))){
        if(label)label.el.hidden=true;
        continue;
      }
      if(!label){
        const el=window.document.createElement('span');
        el.className='tide-name-tag';
        el.dir='auto';
        pixelText(el,player.name);
        board.append(el);
        label={el,name:player.name,width:el.offsetWidth,height:el.offsetHeight};
        labels.set(player.id,label);
      }
      // Project the upper tangent of the animated head, including steep
      // look-down views. The crown stays clear of the bottom of the text.
      const r=.011,edge=(rise*depth+r*Math.sqrt(depth*depth+rise*rise-r*r))/(depth*depth-r*r);
      const x=Math.round(px-label.width/2),y=Math.round(h/2-focal*edge-label.height-5);
      const end=x+label.width,bottom=y+label.height;
      if(x<4||end>w-4||y<4||bottom>h-4||
          placed.some(a=>x<a.end+2&&end>a.x-2&&y<a.bottom+2&&bottom>a.y-2)){
        label.el.hidden=true;
        continue;
      }
      if(pose.fall>0||pose.punch>0||!label.last||label.el.hidden||motionFields.some(k=>Math.abs(label.last[k]-pose[k])>.00001))moving=true;
      label.last=pose;
      label.el.style.transform='translate('+x+'px,'+y+'px)';
      label.el.hidden=false;
      placed.push({x,y,end,bottom});
    }
    if(visibleCount!==placed.length)moving=true;
    visibleCount=placed.length;
  }
  window.addEventListener?.('pagehide',clear);
  window.document?.getElementById('game')?.addEventListener('roamchange',clear);
  return {clear,update,get visibleCount(){return visibleCount},get moving(){return moving}};
})();
