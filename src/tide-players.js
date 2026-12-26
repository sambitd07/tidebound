// Only render other explorers whose live poses belong to this room's roster.
// TidePresence owns interpolation, expiry and the network clock. Each frame
// is a pure pose sample, so reconnects never inherit another player's gait.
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
  function vertex(a,col,k){
    output[cursor++]=a[0];output[cursor++]=a[1];output[cursor++]=a[2];
    output[cursor++]=col[0]*k;output[cursor++]=col[1]*k;output[cursor++]=col[2]*k;
    output[cursor++]=.56;output[cursor++]=0;output[cursor++]=0;output[cursor++]=0;
  }
  function portrait(p,seat,color,time){
    const {x,y,z}=p;
    const yaw=number(p.heading),cs=cos(yaw),sn=sin(yaw);
    const body=(u,h,v)=>[x+unit*(cs*u+sn*v),y+unit*h,z+unit*(sn*u-cs*v)];
    const steps=number(p.stridePhase),sprint=clip(p.sprint),slide=clip(p.slide);
    // The foot height already includes ballistic travel and moving platforms.
    // Jump height controls the bend of the limbs only.
    const air=p.grounded===false?smooth(number(p.jumpHeight)/.095):0;
    const gait=clip(p.gait)*(1-air)*(1-slide);
    const forward=clamp(number(p.moveForward,1),-1,1);
    const strafe=clamp(number(p.moveRight),-1,1);
    const pitch=clamp(number(p.pitch),-1.42,1.42);
    const beat=time*(2.15+.09*seat)+seat*1.7;
    const bob=1.35*sin(beat)+gait*((3.1+1.6*sprint)*cos(2*steps)-1.2*cos(steps));
    const hipShift=1.8*sin(beat*.61)-gait*4.2*cos(steps-.3);
    const lean=.04*sin(beat*.73)+.10*gait*cos(steps-.66)-.13*gait*strafe;
    const slope=(gait*forward*(7+11*sprint)+air*3);
    // Blend down into a heel-led slide, matching the camera's 73-unit drop.
    const spine=(u,h,v)=>{
      const f=(h-77)/63;
      return [hipShift+u*.75+lean*53*f*f,93+(h-77)*.826+bob-lean*u*f-(65+8*f)*slide,
        v*.87+slope*f*f+f*2*sin(beat-.7)+(22-28*f)*slide];
    };
    const torso=(u,h,v)=>body(...spine(u,h,v));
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
    const face=(u,h,v)=>body(...headPoint(u,h,v));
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
    // Only adjust soles for small local slopes. The received foot plane
    // takes precedence on moving platforms and during jumps.
    const surface=typeof walkSurface==='function'?walkSurface:null;
    const ground=surface&&p.grounded!==false?surface(x,z):NaN;
    for(const side of [-1,1]){
      const phase=steps+(side<0?PI:0);
      const step=sin(phase)*gait,lift=max(0,cos(phase))*gait;
      const flight=smooth((cos(phase)+.75)/1.75)*sprint*gait;
      const tuck=air*(.74+.18*side);
      const reachZ=forward*(step*(27+17*sprint)-flight*16);
      const footU=side*(13+lift*4+4*slide)+strafe*step*14;
      const footV=7+reachZ+tuck*(side*17+4)+(86+12*side)*slide;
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
      limb(hip,knee,8.1,6.5,color);
      round(body,...knee,7.3,7.3,7.3,color,7,4);
      limb(knee,ankle,6.6,5.4,color);
      round(body,footU,base+8,footV,9.6,8,16,color,8,5);

      // Counter-swing opposite the stride, spread for balance in the air,
      // then sweep back to brace against the ground during a slide.
      const shoulder=spine(side*21,131,0);
      const sway=sin(beat*1.13+side*.6);
      const arc=.39+.08*sway+.09*gait+max(0,-side*lean)*1.52+.94*air+.28*slide;
      const swing=-step*forward*(.69+.37*sprint)+.06*sway+.1*air-.36*slide;
      const reach=(from,L,angle,pitch)=>[
        from[0]+side*L*sin(angle)*cos(pitch),
        from[1]-L*cos(angle)*cos(pitch),
        from[2]+L*sin(pitch)];
      const elbow=reach(shoulder,36,arc,swing);
      const drag=-gait*forward*sin(phase-.68);
      const wrist=reach(elbow,35,.13+.1*sway+.72*air+.34*slide,
        .18+.1*sway+drag*(.61+.23*sprint)+.36*sprint*gait+.35*air-.82*slide);
      const hand=reach(wrist,10,.12+.25*sin(beat-1.25)+.44*air,.29+swing*.38-.89*slide);
      if(slide>0){
        wrist[1]=max(wrist[1],14);
        hand[1]=max(hand[1],11);
      }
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
    limb(spine(0,136,0),headPoint(0,157,0),8.5,7.9,color);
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
  }

  function mesh(time,s,cam) {
    shadows.length=0;
    if(!cam.roam || !s?.players?.length) return null;
    const peers=window.TidePresence?.peers()||[];
    if(!peers.length)return null;
    const quiet=typeof calm!=='undefined'&&calm.matches;
    cursor=0;
    for(const [seat,player] of s.players.entries()){
      if(player.id==='me'||shadows.length===3)continue;
      const p=peers.find(peer=>peer?.id===player.id);
      if(!p||![p.x,p.y,p.z].every(Number.isFinite))continue;
      shadows.push([p.x,p.y,p.z,57*unit]);
      portrait(p,seat,player.color,quiet?1:time);
    }
    return cursor?output.subarray(0,cursor):null;
  }
  mesh.shadows=shadows;
  return mesh;
})();
function tidePlayerShadows(){return tidePlayerMesh.shadows}
