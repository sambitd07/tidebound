// Local Explore-only portraits of the other seats. No positions are sent or
// inferred from other clients. Each short route is checked against the same
// walkable ground as the observer before this room's cast is drawn.
const tidePlayerMesh = (() => {
  const {sin,cos,abs,min,max,hypot,atan2,PI} = Math;
  const clamp=(x,a,b)=>min(b,max(a,x));
  const wrap=a=>atan2(sin(a),cos(a));
  // Rig units are measured from each visitor's soles. Scale only local
  // distances, leaving the island, route centres and greeting distance fixed.
  const scale=.5, unit=.001*scale;
  const shadows=[];
  let routes=[], stamp='', lastTime=-Infinity;
  const floorAt=(x,z)=>walkSurface(x,z);

  function plan(s,cam) {
    const spawn=cam.roamSpawn();
    if(!spawn)return [];
    const {heading}=spawn, fx=sin(heading),fz=-cos(heading);
    const sites=Object.entries(s.sites).map(([id,v])=>({...s.board.vertices[id],owner:v.owner}));
    const walkable=(x,z)=>{
      if (!cam.canStand(x,z)||sites.some(p=>hypot(x-p.x,z-p.y)<.38)) return false;
      const h=floorAt(x,z);
      if(!Number.isFinite(h)||h<.03) return false;
      for(let i=0;i<8;i++){
        const u=x+.053*scale*cos(i*PI/4),v=z+.053*scale*sin(i*PI/4);
        if(!cam.canStand(u,v)||abs(floorAt(u,v)-h)>.028*scale) return false;
      }
      return true;
    };
    const originY=floorAt(spawn.x,spawn.z)+165*unit;
    const cast=[];
    for(const [seat,player] of s.players.entries()){
      if(player.id==='me') continue;
      // One islander greets the visitor. Other seats favour roads by home.
      const home=sites.find(p=>p.owner===player.id);
      const welcome=!cast.length||!home;
      const offset=[0,-.43,.43][cast.length]||0;
      const goalX=welcome?spawn.x+fx*(.51+.26*cast.length)-fz*offset:home.x;
      const goalZ=welcome?spawn.z+fz*(.43+.26*cast.length)+fx*offset:home.y;
      let best=null, scoreBest=Infinity, requireSight=welcome;
      function consider(x,z){
        const dx=x-spawn.x,dz=z-spawn.z,dist=hypot(dx,dz);
        if(dist<.46||hypot(x-cam.roam.eye[0],z-cam.roam.eye[2])<.22||cast.some(p=>hypot(x-p.cx,z-p.cz)<.44)) return;
        const score=hypot(x-goalX,z-goalZ)+(welcome?max(0,abs(dx*fz-dz*fx)-.35*dist)*4:0);
        if(score>=scoreBest||!walkable(x,z)) return;
        if(requireSight){
          const dy=floorAt(x,z)+133*unit-originY;
          for(let i=1;i<12;i++){
            const u=i/12;
            if(terrainHeight(spawn.x+dx*u,spawn.z+dz*u)>originY+u*dy) return;
          }
        }
        best={x,z};scoreBest=score;
      }
      for(let ring=0;ring<=11;ring++){
        const n=1+ring*6, d=ring*.073;
        if(d>scoreBest) break;
        for(let i=0;i<n;i++) consider(goalX+d*cos(2*PI*i/n),goalZ+d*sin(2*PI*i/n));
      }
      if(!best){
        // Even if trees obstruct the direct sight line there are still
        // navigable paths on the island. Prefer placing the seat to omitting it.
        requireSight=false;
        // Shared hex edges have clear paths even on very crowded islands.
        for(const e of s.board.edges){
          const a=s.board.vertices[e.a],b=s.board.vertices[e.b];
          consider((a.x+b.x)*.5,(a.y+b.y)*.5);
        }
      }
      if(!best) continue;
      let length=0, bearing=0;
      for(let i=0;i<8;i++){
        const angle=i*PI/8+seat*.21;
        for(let j=1;j<=5;j++){
          const d=j*.026*scale, dx=sin(angle)*d,dz=cos(angle)*d;
          if(!walkable(best.x+dx,best.z+dz)||!walkable(best.x-dx,best.z-dz)) break;
          if(d>length){length=d;bearing=angle}
        }
      }
      cast.push({seat,color:player.color,cx:best.x,cz:best.z,x:best.x,z:best.z,
        length,bearing,clock:0,steps:0,yaw:atan2(spawn.x-best.x,spawn.z-best.z),
        near:0,gait:0,wait:0,head:0,pitch:0,turn:0});
    }
    return cast;
  }

  function advance(person,eye,t,dt,quiet) {
    const p=person;
    const dist=hypot(eye[0]-p.x,eye[2]-p.z), watching=dist<.67;
    if(!watching && p.length>.04*scale && !quiet) p.clock+=dt*(.82+p.seat*.084);
    const offset=p.length*sin(p.clock);
    const x=p.cx+sin(p.bearing)*offset, z=p.cz+cos(p.bearing)*offset;
    const travel=hypot(x-p.x,z-p.z);
    p.steps+=travel*2*PI/(127*unit);
    const speed=dt?travel/dt:0;
    p.gait+=(min(1,speed/(75*unit))-p.gait)*min(1,dt*13);
    p.x=x;p.z=z;
    const look=atan2(eye[0]-x,eye[2]-z);
    const target=watching?look:p.bearing+(cos(p.clock)<0?PI:0);
    if(!quiet) p.yaw+=clamp(wrap(target-p.yaw),-dt*4.5,dt*4.5);
    const greet=watching && abs(wrap(look-p.yaw))<.85;
    p.near=greet?p.near+dt:0;
    const phase=p.near%7;
    const wave=quiet?0:clamp(min(phase*3.8,(2.3-phase)*3.8),0,1);
    p.wait+=(wave-p.wait)*min(1,dt*12);
    const y=floorAt(x,z);
    // The eyes spot visitors before the head turns. A damped spring gives the
    // head a little overshoot while stopping to wave or changing direction.
    const glance=watching?clamp(wrap(look-p.yaw),-.94,.94):.37*sin(t*.95+p.seat);
    const pitch=watching?clamp(atan2(eye[1]-y-170*unit,dist),-.65,.65):.065*sin(t*1.5+p.seat);
    p.turn+=((glance*.72-p.head)*91-p.turn*13)*dt;
    p.head+=p.turn*dt;
    p.pitch+=(pitch*.72-p.pitch)*min(1,dt*7);
    p.lookUp=pitch-p.pitch;
    shadows.push([x,y,z,57*unit]);
    portrait(p,x,y,z,glance,t,p.wait);
  }
  // The viewer and the portraits share a 165-unit eye line. Positive
  // local Z points out through the chest.
  // Three visitors at 1,206 triangles each. Stream consecutive frames
  // into reusable storage rather than allocating a second mesh per tick.
  const output=new Float32Array(6000*30);
  let cursor=0;
  function vertex(a,col,k){
    output[cursor++]=a[0];output[cursor++]=a[1];output[cursor++]=a[2];
    output[cursor++]=col[0]*k;output[cursor++]=col[1]*k;output[cursor++]=col[2]*k;
    output[cursor++]=.56;output[cursor++]=0;output[cursor++]=0;output[cursor++]=0;
  }
  function portrait(p,x,y,z,glance,time,wave){
    const {seat,color,gait,steps,yaw}=p;
    const cs=cos(yaw),sn=sin(yaw);
    const body=(u,h,v)=>[x+unit*(cs*u+sn*v),y+unit*h,z+unit*(cs*v-sn*u)];
    const beat=time*(2.15+.09*seat)+seat*1.7;
    const bob=1.85*sin(beat)+gait*(4.7*sin(2*steps-.35)+1.3*cos(steps))+
      wave*2.25*sin(time*7.2);
    const hipShift=2.4*sin(beat*.61)+gait*5.2*cos(steps-.3);
    const lean=.064*sin(beat*.73)+.12*gait*cos(steps-.66)+wave*(.09+.036*sin(time*8));
    // Pelvis and spine form a continuous bowed line. The limbs
    // and head follow the same anchors while swaying.
    const spine=(u,h,v)=>{
      const f=(h-77)/63;
      return [hipShift+u*.75+lean*53*f*f,93+(h-77)*.826+bob-lean*u*f,
        v*.87+gait*8*f*f+f*2*sin(beat-.7)];
    };
    const torso=(u,h,v)=>body(...spine(u,h,v));
    const neck=spine(0,139,0);
    const roll=-lean*.84+.126*sin(beat*.78-.52)+.12*gait*cos(steps-1.35)+wave*.13*sin(beat);
    const tilt=p.pitch+.046*sin(beat-.65)+.105*gait*sin(steps*2-1.47)+.075*wave*sin(time*7.2-1);
    const headYaw=p.head+.055*sin(beat*.71)+.067*gait*cos(steps-.77);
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
      // to the forearm even when a hand rises above shoulder height.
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
    for(const side of [-1,1]){
      // The foot advances only on the lifting half of the stride. On the
      // planted half, local motion counters the route's forward translation.
      const phase=steps+(side<0?PI:0);
      const step=sin(phase)*gait,lift=max(0,cos(phase))*gait;
      const footU=side*(13+lift*4), footV=2+step*23;
      const foot=body(footU,0,footV+5);
      const base=clamp((floorAt(foot[0],foot[2])-y)/unit,-28,28)+17*lift;
      const ankle=[footU,base+10,footV], hip=spine(side*11,82,0);
      const knee=[side*(13+5*lift)+hipShift*.43,51+(base+bob)*.45,5+step*12+21*lift];
      limb(hip,knee,8.1,6.5,color);
      round(body,...knee,7.3,7.3,7.3,color,7,4);
      limb(knee,ankle,6.6,5.4,color);
      round(body,footU,base+8,footV+5,9.6,8,16,color,8,5);
      // Connected pendulums. The elbow leads the wave, the forearm follows
      // it, and the hand folds back a fraction later, even during a turn.
      const raise=side===(seat%2?1:-1)?wave:0;
      const shoulder=spine(side*21,131,0);
      const sway=sin(beat*1.13+side*.6);
      const greeting=time*(6.8+seat*.47)+seat;
      // Offset the hanging shoulder against the torso sway so the loose
      // arm clears the waist even at the strongest lean.
      const rest=.39+.105*sway+.09*gait+max(0,-side*lean)*1.52;
      const arc=rest*(1-raise)+raise*(1.85+.18*sin(greeting));
      const bend=.11+.102*sin(beat*1.13-.73+side*.6)+raise*(2.79-.63*sin(greeting-.6));
      const swing=-.69*step+.086*sin(beat+.65*side);
      const reach=(from,L,angle,pitch)=>[
        from[0]+side*L*sin(angle)*cos(pitch),
        from[1]-L*cos(angle)*cos(pitch),
        from[2]+L*sin(pitch)];
      const elbow=reach(shoulder,36,arc,swing+.12*raise);
      const wrist=reach(elbow,35,bend,.18+.09*sway-.61*gait*sin(phase-.68)+.11*raise);
      const hand=reach(wrist,10,bend+.25*sin(beat-1.25)+raise*.56*sin(greeting-1.4),.29+swing*.38);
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
      const follow=clamp(glance-headYaw,-.53,.53);
      const dart=sin(time*5.7+side*.73)*.034+gait*.069*sin(steps*2-side*.7);
      const ux=follow+dart-side*.1,uy=clamp(p.lookUp,-.38,.38)+.052*sin(beat+side*.27);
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
    const key=JSON.stringify([s.code,s.board.variant,s.sites,s.trails,s.robber,s.players.map(v=>[v.id,v.color])]);
    if(key!==stamp){
      routes=plan(s,cam);
      stamp=key;
    }
    const quiet=typeof calm!=='undefined'&&calm.matches;
    const dt=quiet?0:clamp(time-lastTime,0,.07);
    lastTime=time;
    cursor=0;
    for(const person of routes) advance(person,cam.roam.eye,quiet?1:time,dt,quiet);
    return cursor?output.subarray(0,cursor):null;
  }
  mesh.shadows=shadows;
  return mesh;
})();
function tidePlayerShadows(){return tidePlayerMesh.shadows}
