// Local rig coordinates use a standing eye height of 165. Convert to
// half-size world units once, after posing. +X right, +Y up, +Z forward.
const tideBodyMesh = (() => {
  const unit=.0005;
  const stream=new Float32Array(30*700);
  const colors=new Map();
  const {sin,cos,hypot,PI}=Math;
  const clip=v=>Math.max(0,Math.min(1,v));
  const ease=v=>{const t=clip(v);return t*t*(3-2*t)};
  const mix=(a,b,t)=>a+(b-a)*t;
  const offset=(p,x,y,z)=>[p[0]+x,p[1]+y,p[2]+z];
  function pigment(hex){
    if(!colors.has(hex)){
      const n=parseInt(hex.slice(1),16);
      colors.set(hex,[(n>>16)/255,((n>>8)&255)/255,(n&255)/255]);
    }
    return colors.get(hex);
  }
  let count,ox,oy,oz,cs,sn,color;
  function point(x,y,z){
    return [ox+unit*(cs*x+sn*z),oy+unit*y,oz+unit*(sn*x-cs*z)];
  }
  function vertex(p){
    stream[count++]=p[0];stream[count++]=p[1];stream[count++]=p[2];
    stream[count++]=color[0];stream[count++]=color[1];stream[count++]=color[2];
    stream[count++]=.52;stream[count++]=0;stream[count++]=0;stream[count++]=0;
  }
  function triangle(a,b,c){
    vertex(a);vertex(b);vertex(c);
  }
  function join(a,b){
    for(let i=0;i<a.length;i++){
      const j=(i+1)%a.length;
      triangle(a[i],a[j],b[j]);triangle(a[i],b[j],b[i]);
    }
  }
  // Each limb is a single faceted form with a rounded end.
  function bone(a,b,profile,n=7){
    const dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2];
    const len=hypot(dx,dy,dz)||1, span=hypot(dy,dz)||1;
    const rightX=span/len,rightY=-dx*dy/(len*span),rightZ=-dx*dz/(len*span);
    let first,last;
    for(const [t,w,h] of profile){
      const ring=[];
      for(let i=0;i<n;i++){
        const angle=i*2*PI/n;
        const q=w*cos(angle),r=h*sin(angle);
        ring.push(point(a[0]+t*dx+q*rightX,a[1]+t*dy+q*rightY-r*dz/span,
                        a[2]+t*dz+q*rightZ+r*dy/span));
      }
      if(last)join(last,ring);else first=ring;
      last=ring;
    }
    for(let i=1;i<n-1;i++){
      triangle(first[0],first[i+1],first[i]);
      triangle(last[0],last[i],last[i+1]);
    }
  }

  function hand(wrist,side,down,flop){
    const bend=1.32*down+flop*.39;
    const end=offset(wrist,-side*(2+flop),2-13*sin(bend),13*cos(bend));
    bone(wrist,end,[[0,4.4,4.3],[.35,7,6.5],[.71,7.2,6.5],[1,4.1,3.9]],8);
  }

  function upperBody(bob,back,slide,drop){
    const waist=[0,79+bob*.55-65*slide,back+23*slide];
    const chest=[0,149+bob-drop,back-2];
    bone(waist,chest,[[0,14,10],[.15,17,12],[.5,15,11],[.86,21,13],[1,14,10]],9);
  }

  function leg(side,phase,gait,sprint,forward,strafe,bob,back,air,rise,impact,slide){
    // At sprint speed only the centre of each stance is in contact.
    // The foot recovers behind the body, then reaches for the next stride.
    const wave=side*sin(phase), step=side*cos(phase);
    const swing=(wave*.37+Math.asin(wave)*1.26/PI)*gait;
    const lift=Math.max(0,step)*gait;
    const flight=ease((step+.75)/1.75)*gait*sprint;
    const stride=forward*(swing*(37+20*sprint)-flight*16);
    const dip=6*wave*wave*gait*(1-sprint);
    // Lower the hips and lead with one heel. Solve the knees from these
    // contacts throughout the blend so they fold before either leg extends.
    const hip=[side*10,91+bob*.55-impact*4-dip-65*slide,back+3+23*slide];
    const tuck=air*(.72+side*.15+.13*rise);
    const foot=[side*(11+4*slide)+strafe*swing*8,2+lift*9+flight*19+tuck*21,
                back+10+stride+tuck*(side*17+4-11*rise)+(86+12*side)*slide];
    // Solve the two-link leg in its forward plane. Limit extension during
    // long strides, then fold the knee forward as the heel comes up.
    const ankle=offset(foot,0,9,-2);
    const dx=ankle[0]-hip[0],dz=ankle[2]-hip[2];
    const raise=Math.max(0,hip[1]-ankle[1]-Math.sqrt(Math.max(0,85.5*85.5-dx*dx-dz*dz)));
    ankle[1]+=raise;foot[1]+=raise;
    const dy=hip[1]-ankle[1],span=hypot(dy,dz)||1;
    const bend=.5*Math.sqrt(Math.max(0,86*86-dx*dx-span*span));
    const knee=[(hip[0]+ankle[0])*.5,(hip[1]+ankle[1])*.5+bend*dz/span,
                (hip[2]+ankle[2])*.5+bend*dy/span];
    bone(hip,knee,[[0,8,9],[.63,7.4,7.8],[1.12,6.8,7]],7);
    bone(knee,ankle,[[0,7,7],[.38,7.2,7],[1.06,5.5,5.8]],7);
    // Push off the toe and point it slightly downward in flight. Keep
    // the foot level at ground contact, including on landing.
    const roll=flight*9+tuck*(4+3*rise);
    const heel=offset(foot,0,4+roll,-6),toe=offset(foot,side*(3+flight*4+2*air),3,20);
    bone(heel,toe,[[0,5,4],[.24,7.6,5.75],[.65,8,5.1],[.91,7.3,4.8],[1,4.6,3.5]],8);
  }

  return function tideBodyMesh(timeSeconds,state,cam){
    const pose=cam?.roam;
    if(!pose || !state)return null;
    const {eye,right,base,pitch=0,aspect=1.78,stridePhase:phase=0,gait=0,sprint=0}=pose;
    color=pigment(state.players.find(p=>p.id==='me')?.color||'#409b8b');
    count=0; cs=right[0];sn=right[2];
    // slide already includes camera easing and remains nonzero as momentum
    // ends. Keep it continuous during a release, interruption or jump.
    const slide=clip(pose.slide??0);
    const eyeHeight=pose.eyeHeight??(.0825-.0365*slide);
    const drop=165-eyeHeight/unit;
    ox=eye[0];oz=eye[2];oy=base?.[1]??eye[1]-eyeHeight;
    // base[1] already follows ballistic elevation. Only the camera's
    // residual bob and compression should change the upper body's pose.
    const bob=Math.max(-17,Math.min(17,(eye[1]-oy-eyeHeight)/unit));
    const air=pose.grounded===false?ease((pose.jumpHeight||0)/.095):0;
    const rise=Math.max(-1,Math.min(1,(pose.verticalSpeed||0)/1.17));
    const impact=clip(pose.landing||0);
    const cycle=gait*(1-air)*(1-.6*impact)*(1-slide);
    const down=ease((-pitch-.08)/1.03),back=-13-6*down;
    const narrow=1-ease((aspect-.5)/1.15);
    const breath=typeof calm!=='undefined'&&calm.matches?0:.48*sin(timeSeconds*2.8);
    const forward=pose.moveForward??1,strafe=pose.moveRight??0;
    upperBody(bob,back,slide,drop);
    for(const side of [-1,1]){
      leg(side,phase,cycle,sprint,forward,strafe,bob,back,air,rise,impact,slide);
      // The hand trails the elbow, then drops and rebounds on landing.
      const swing=-side*sin(phase-.22)*cycle;
      const drag=-side*sin(phase-.72)*cycle;
      const bounce=impact*sin((1-impact)*PI*2.35);
      const flop=drag*.62+side*(air*rise*.76+bounce*.85);
      const reach=swing*(4+4*sprint)-side*air*4;
      const brace=air*(3+rise*2)-impact*4;
      const shoulder=[side*20,141+bob-drop,back];
      const elbow=[side*(34-10*narrow*(1-down)+4*air+3*swing),
                   mix(120,111,down)+bob+breath+reach*.3+brace*.6,
                   back+24*(1-down)+reach*(.57+.88*down)+2*swing];
      const wrist=[side*(38-10*down-20*narrow*(1-down)+reach*.25+flop*3),
                   mix(137,82,down)+bob+breath+reach*.55+sprint*1.5+side+brace+3*bounce+drag*2,
                   mix(41,-5,down)+reach*(1+2.4*down)+2*narrow*(1-down)+air*4+impact*3+(drag-swing)*(4+7*down)];
      // Open the elbows for balance and drop the hands a little later
      // than the shoulders, keeping the centre clear on narrow displays.
      elbow[0]+=side*6*slide;
      elbow[1]-=drop+4*slide;
      elbow[2]+=6*slide;
      wrist[0]+=side*7*slide;
      wrist[1]-=drop+(8-5*down)*slide-4*slide*(1-slide);
      wrist[2]+=(3+11*down)*slide;
      bone(shoulder,elbow,[[0,8.3,8],[.55,7,7],[1.12,6,6]],8);
      bone(elbow,wrist,[[0,6.1,6.1],[.38,6,6],[1,4.4,4.4]],8);
      hand(wrist,side,down,flop);
    }
    return stream.subarray(0,count);
  };
})();
