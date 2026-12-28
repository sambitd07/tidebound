const shaderSource=`
struct Camera {
 bounds:vec4f, eye:vec4f, dieA:vec4f, dieB:vec4f,
 sun:vec4f, ambient:vec4f, direct:vec4f, weather:vec4f,
 walk:vec4f, right:vec4f, up:vec4f, forward:vec4f,
 lights:array<vec4f,54>, walkers:array<vec4f,7>, carry:vec4f, sails:array<vec4f,11>
}
@group(0) @binding(0) var<uniform> cam:Camera;
@group(0) @binding(1) var relief:texture_2d<f32>;
struct Output {
 @builtin(position) clip:vec4f,
 @location(0) pos:vec3f,
 @location(1) tint:vec3f,
 @location(2) @interpolate(flat) kind:f32,
 @location(3) uv:vec2f,
 @location(4) @interpolate(flat) actor:u32
}
@vertex fn vs(@builtin(instance_index) actor:u32,@location(0) point:vec3f,@location(1) tint:vec3f,@location(2) fx:vec4f)->Output{
 let eye=cam.eye;
 let cs=cos(cam.bounds.z);let sn=sin(cam.bounds.z);
 let t=clamp((cam.forward.w-fx.y)*1.65,0.,1.);
 let remain=1.-smoothstep(0.,1.,t);
 var p=point;
 if(fx.y<=-20.){p=lifeMotion(point,fx,cam.bounds.w);}
 else if(fx.y<=-10.){p=vegetationMotion(point,fx,cam.bounds.w);}
 var out:Output;out.actor=actor;
 out.tint=tint;out.kind=fx.x;
 if(fx.x< -1.){
  out.uv=sign(point.xz)*1.001;
  out.clip=vec4f(out.uv,.999999,1.);
  out.pos=cam.forward.xyz+cam.up.w*(out.uv.x*cam.right.w*cam.right.xyz+out.uv.y*cam.up.xyz);
  return out;
 }
 if(fx.y>0.){
  if(length(fx.zw)>.01){
   p.x+=fx.z*remain;p.z+=fx.w*remain;p.y+=sin(t*3.141593)*.84;
  }else{p.y=.11+(point.y-.11)*(1.-remain+.15*sin(t*5.5)*t*(1.-t));}
 }
 if(cam.walk.w>0.){
  let relative=p-cam.walk.xyz;
  let depth=dot(relative,cam.forward.xyz);
  let plane=vec2f(dot(relative,cam.right.xyz)/cam.right.w,dot(relative,cam.up.xyz))/cam.up.w;
  // The local body has a small independent depth interval. This avoids
  // clipping a raised hand against a door, while its fingers and sleeves
  // still occlude each other. Remote players use ordinary scene depth.
  let local=actor==1u;
  let nearZ=select(.0045,.002,local);
  let farZ=select(160.,1.,local);
  let zc=(depth-nearZ)*farZ/(farZ-nearZ);
  out.clip=vec4f(plane,zc,depth);
  out.uv=plane;
  out.pos=p;
  return out;
 }
 // Invert projection for the four sea corners. Even at the widest
 // framing the animated sea covers the entire viewport behind the HUD.
 if(fx.x<0.){
  let screen=sign(point.xz)*cam.bounds.xy*1.001-eye.xy;
  let back=(p.y*eye.w-screen.y)/eye.z;
  p.x=cs*screen.x-sn*back;
  p.z=sn*screen.x+cs*back;
 }
 let x=cs*p.x+sn*p.z;let z=-sn*p.x+cs*p.z;
 out.uv=(vec2f(x,p.y*eye.w-z*eye.z)+eye.xy)/cam.bounds.xy;
 out.clip=vec4f(out.uv,clamp(.5-(p.y*eye.z+z*eye.w)*.008,.001,.999),1.);
 out.pos=p;out.tint=tint;out.kind=fx.x;return out;
}
fn hash2(q:vec2f)->f32{
 var v=fract(q.xyx*vec3f(.1031,.1030,.0973));
 v+=vec3f(dot(v,v.yzx+vec3f(33.33)));
 return fract((v.x+v.y)*v.z);
}
fn noise2(q:vec2f)->f32{
 let a=floor(q);let b=fract(q);let f=b*b*(vec2f(3.)-2.*b);
 return mix(mix(hash2(a),hash2(a+vec2f(1.,0.)),f.x),mix(hash2(a+vec2f(0.,1.)),hash2(a+vec2f(1.)),f.x),f.y);
}
const reliefScale=512./12.;
fn sampleRelief(q:vec2f)->vec2f{
 let size=vec2f(textureDimensions(relief));
 let uv=q*reliefScale+.5*size;
 if(any(uv<vec2f(0.))||any(uv>=size)){return vec2f(-.3,1.5);}
 return textureLoad(relief,vec2i(uv),0).rg*vec2f(2.,1.5)-vec2f(.3,0.);
}
// Trace toward the key light in an orthographic height field. The visibility
// cone grows with distance, softening the outer edge of cast shadows.
fn shadow(p:vec3f,l:vec3f)->f32{
 var visibility=1.;var t=.036;
 for(var i=0;i<16;i++){
  let q=p+l*t;
  let gap=q.y-sampleRelief(q.xz).x;
  visibility=min(visibility,clamp(.45+gap/(.024+t*.15),0.,1.));
  if(visibility<.01||q.y>1.35){break;}
  t+=max(.029,gap*.65);
 }
 return visibility;
}
// A moving penumbra follows each die along the key light. Evaluate on
// the surface itself so the shadow wraps over hills and roofs.
fn actorShade(p:vec3f)->f32{
 var light=1.;
 for(var j=0u;j<7u;j++){
  let footprint=cam.walkers[j];
  if(footprint.w<=0.){break;}
  let offset=p.xz-footprint.xz;
  if(dot(offset,offset)>.8 || abs(p.y-footprint.y)>.066){continue;}
  let jump=select(0.,max(0.,-cam.carry.w),j==0u);
  let r=footprint.w+.11*jump;
  let direction=-cam.sun.xz*(r*3.6/max(.35,cam.sun.y));
  let along=clamp(dot(direction,offset)/max(.00001,dot(direction,direction)),0.,1.);
  let projectedOffset=offset+cam.sun.xz*(jump/max(.35,cam.sun.y));
  let distanceToLeg=length(projectedOffset-direction*along);
  let penumbra=1.-smoothstep(.3*r,(1.24+.8*along)*r,distanceToLeg);
  let contact=1.-smoothstep(0.,1.35*r,length(offset));
  let grounded=1.-smoothstep(.0,.13,jump);
  light=min(light,1.-.32*contact*grounded-.38*penumbra*(1.-along*.58)*cam.sun.w*(.55+.45*grounded));
 }
 return light;
}
fn dieShade(p:vec3f,die:vec4f)->f32{
 let height=die.y-p.y;
 if(die.w<=0.||height<0.){return 1.;}
 let delta=p.xz-die.xz+height*cam.sun.xz/max(.42,cam.sun.y);
 let dist=length(delta);
 let blur=die.w*.26+.21*height;
 let mask=1.-smoothstep(die.w*.76,die.w*1.22+blur,dist);
 return 1.-.68*mask*die.w/(die.w+.27*height);
}
${tideVegetationWGSL}
${tideLifeWGSL}
${tideSkyWGSL}
${tideRippleWGSL}
${tideLightWGSL}
${tideFireWGSL}
${tideWeatherWGSL}
fn present(color:vec3f,ndc:vec2f,time:f32)->vec4f{
 let uv=ndc*vec2f(.5,-.5)+vec2f(.5);
 var film=weatherColor(color,uv,time);
 film*=1.-.13*smoothstep(.65,1.5,length(ndc));
 film=film/(vec3f(1.)+max(film-vec3f(.72),vec3f(0.))*.68);
 return vec4f(pow(max(film,vec3f(0.)),vec3f(1./2.2)),1.);
}
@fragment fn fs(inData:Output)->@location(0) vec4f{
 let p=inData.pos;let time=cam.bounds.w;
 // Reconstruct screen coordinates after clipping, including the sea below the eye.
 let ndc=inData.uv*inData.clip.w;
 let view=vec3f(-sin(cam.bounds.z)*cam.eye.w,cam.eye.z,cos(cam.bounds.z)*cam.eye.w);
 let v=select(view,normalize(cam.walk.xyz-p),cam.walk.w>0.);
 let l=cam.sun.xyz;let h=normalize(v+l);
 var n=normalize(cross(dpdx(p),dpdy(p)));if(dot(n,v)<0.){n=-n;}
 let footprint=max(length(dpdx(p)),length(dpdy(p)));
 if(inData.kind< -1.5){return present(skyColor(normalize(p),time),ndc,time);}
 if(inData.kind>=2.){
  return present(pow(max(inData.tint,vec3f(0.)),vec3f(2.2)),ndc,time);
 }
 let water=inData.kind<0.;
 var albedo=pow(max(inData.tint,vec3f(0.)),vec3f(2.2));
 let die=inData.kind>1.;
 // Thin grass and flowers transmit light through both faces. Skip the
 // ceramic material, relief trace and four AO taps on these tiny blades.
 if(inData.actor==4u){
  let sunlit=.26+.62*abs(dot(l,n));
  let backlight=.17*max(dot(-v,l),0.);
  let green=albedo*(cam.ambient.rgb*vec3f(.43,.51,.46)+cam.direct.rgb*(sunlit+backlight));
  return present(litWorld(green,p,n,v,inData.kind,time),ndc,time);
 }
 var rough=clamp(select(inData.kind,inData.kind-1.,die),.18,.95);
 let metal=select(0.,.67,inData.kind>.0&&inData.kind<.32);
 var fill=vec3f(.24,.31,.40)+vec3f(.14,.16,.15)*n.y;
 var radiance=vec3f(0.);
 let field=sampleRelief(p.xz);
 let cloud=tideNoise(p.xz*.36+vec2f(time*.035,0.));
 let sun=smoothstep(.13,.74,cloud)*.36+.7;
 let grainWeight=1.-smoothstep(.006,.023,footprint);
 ${tideWaterWGSL} else{
  // Fade the shortest wavelengths as the camera retreats. The raised
  // ridges and the roughness map use the same world-space grain.
  let uv=p.xz+vec2f(.32,.67)*p.y;
  let broad=tideNoise(uv*7.);
  let grain=(tideNoise(uv*46.)-.5)*grainWeight;
  albedo*=.93+.14*broad+.19*grain;
  rough=clamp(rough+.12*grain,.21,.93);
  if(die){
   // Satin enamel with a soft sky reflection around the bevels.
   fill+=vec3f(.19,.18,.17);
   radiance+=vec3f(.08,.13,.17)*pow(1.-clamp(dot(n,v),0.,1.),3.);
  }else if(inData.kind>.6){
   let ridge=vec3f(grain,0.,broad-.5);
   n=normalize(n+.15*(ridge-n*dot(n,ridge)));
  }else if(inData.kind>.4){
   // Glazed ceramic miniature. Dark tile seams on sloped roofs, warm
   // reflected light on the walls and a narrow sky highlight at grazing angles.
   let roof=smoothstep(.4,.59,n.y)*(1.-smoothstep(.83,.97,n.y));
   let seam=smoothstep(.74,.98,abs(sin((p.y-.1)*104.72)));
   albedo*=1.-.25*seam*roof*grainWeight;
   radiance+=vec3f(.07,.13,.19)*pow(1.-clamp(dot(n,v),0.,1.),3.);
  }else{
   radiance+=albedo*vec3f(.37,.24,.10);
  }
  let occlusion=max(0.,sampleRelief(p.xz+vec2f(.12,0.)).x-p.y)+max(0.,sampleRelief(p.xz-vec2f(.12,0.)).x-p.y)+
    max(0.,sampleRelief(p.xz+vec2f(0.,.12)).x-p.y)+max(0.,sampleRelief(p.xz-vec2f(0.,.12)).x-p.y);
  let sky=exp(-occlusion*3.);
  fill*=.43+.57*sky;
  let bounce=max(0.,dot(n,normalize(vec3f(.73,.15,.68))));
  radiance+=albedo*vec3f(.065,.16,.19)*bounce*sky;
  radiance+=albedo*vec3f(.15,.084,.045)*(1.-n.y);
 }
 let nv=clamp(dot(n,v),.001,1.);let nl=clamp(dot(n,l),0.,1.);
 let nh=clamp(dot(n,h),0.,1.);let vh=clamp(dot(v,h),0.,1.);
 let a2=pow(rough,4.);let k=pow(rough+1.,2.)/8.;
 let distribution=a2/(3.14159*pow(nh*nh*(a2-1.)+1.,2.));
 let f0=mix(vec3f(select(.04,.021,water)),albedo,metal);
 let f=f0+(vec3f(1.)-f0)*pow(1.-vh,5.);
 let spec=distribution*f/(4.*(nv*(1.-k)+k)*(nl*(1.-k)+k));
 var visibility=1.;
 if(nl>0.&&length(p.xz)<f32(textureDimensions(relief).x)*.5/reliefScale-.1){visibility=.12+.88*shadow(p+n*.026,l);}
 let diffuse=(vec3f(1.)-f)*(1.-metal)*albedo;
 var rgb=(radiance+albedo*fill)*cam.ambient.rgb+visibility*sun*nl*(diffuse+spec*2.6)*cam.direct.rgb*vec3f(1.16,1.03,.84);
 if(die){rgb=max(rgb,albedo*.52);}
 if(inData.actor!=0u){
  // A soft sky fill on fabric and skin preserves player colors at night.
  rgb+=albedo*cam.ambient.rgb*(.095+.18*(1.-cam.sun.w));
 }else if(cam.walkers[0].w>0.&&!water&&p.y<.32){
  rgb*=actorShade(p);
 }
 if(cam.carry.w>0.&&inData.actor!=3u){
  rgb*=dieShade(p,cam.carry);
 }
 if(!die&&cam.dieA.w+cam.dieB.w>0.){
  rgb*=dieShade(p,cam.dieA)*dieShade(p,cam.dieB);
 }
 rgb=litWorld(rgb,p,n,v,inData.kind,time);
 if(water&&cam.walk.w>.5){
  // At grazing incidence the unresolved surface reflects the sky.
  rgb=mix(tideHorizon(-v),rgb,smoothstep(.024,.078,v.y));
 }
 if(cam.sun.w<.98&&cam.lights[0].w>0.){rgb+=fireGlow(p,time);}
 if(inData.actor==3u){
  rgb+=vec3f(.19,.101,.033)*pow(1.-nv,2.5)+.22*albedo;
 }
 return present(rgb,ndc,time);
}`;
const tau=Math.PI*2,bound=(n,a,b)=>Math.min(b,Math.max(a,n));
let verts=[],material=.73,born=0,flight=[0,0];
const calm=matchMedia('(prefers-reduced-motion: reduce)');
const stride=10,sea=-.21;
// Expand the grid with the island, preserving the physical texel size used
// by the walk solver, coast distances, Canvas and WebGPU.
const reliefStep=12/512;
let atlasSize=512,atlasRadius=6;
function reliefCell(value){return Math.floor((value+atlasRadius)/reliefStep)}
function randomStream(key){
 let seed=2166136261;
 for(const c of key)seed=Math.imul(seed^c.charCodeAt(0),16777619);
 return ()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296}
}
const swatches=new Map();
function rgb(h){
 if(!swatches.has(h))swatches.set(h,[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255));
 return swatches.get(h)
}
function tri(a,b,c,color,f=1){
 const [r,g,bl]=rgb(color);
 const surface=(color==='#f7bf59'||color==='#bc8750')?.29:material;
 for(const p of [a,b,c])verts.push(p[0],p[1],p[2],r*f,g*f,bl*f,surface,born,flight[0],flight[1]);
}
function quad(a,b,c,d,tint,k=1){tri(a,b,c,tint,k);tri(a,c,d,tint,k)}
function prism(x,z,r,y,h,color,sides=6,topR=r,angle=-Math.PI/6){
 let prev,cap;
 for(let i=0;i<=sides;i++){
  const u=Math.cos(tau*i/sides+angle),v=Math.sin(tau*i/sides+angle);
  const next=[x+r*u,y,z+r*v],top=[x+topR*u,y+h,z+topR*v];
  if(i){quad(prev,next,top,cap,color,.90+.04*u);if(topR)tri([x,y+h,z],cap,top,color)}
  prev=next;cap=top
 }
}


// Painted harbor miniatures. The taller port has its own lantern tower.
function building(x,z,color,level){
  const start=verts.length;
  const oldMaterial=material;
  material=.49;
  const port=level===2, slate='#273647', ivory='#fff0cb', gold='#f7bf59';
  const pt=(u,y,w)=>[x+u,y,z+w];
  function panel(a,b,c,d,tint,light){
    tri(a,b,c,tint,light);
    tri(a,c,d,tint,light);
  }
  function box(u,w,y,rx,rz,h,tint){
    const ring=dy=>[pt(u-rx,y+dy,w-rz),pt(u+rx,y+dy,w-rz),
      pt(u+rx,y+dy,w+rz),pt(u-rx,y+dy,w+rz)];
    const low=ring(0),high=ring(h);
    for(let i=0;i<4;i++){
      const j=(i+1)%4;
      panel(low[i],low[j],high[j],high[i],tint,[.72,.8,.96,.85][i]);
    }
    panel(...high,tint,1);
  }
  prism(x,z,.245,.084,.078,slate,12,.237);
  prism(x,z,.237,.162,.045,color,12,.224);
  prism(x,z,.195,.207,.012,ivory,12,.186);
  const u=port?-.065:0,w=port?.035:0,rx=port?.087:.125,rz=port?.105:.102;
  const eave=port?.38:.352,ridge=eave+.107;
  box(u,w,.219,rx,rz,eave-.219,ivory);
  for(const s of [-1,1]){
    const ext=w+s*(rz+.014);
    tri(pt(u-rx,eave,w+s*rz),pt(u+rx,eave,w+s*rz),pt(u,ridge,w+s*rz),ivory,.95);
    const side=u+s*(rx+.018);
    panel(pt(side,eave-.014,w-rz-.014),pt(side,eave-.014,w+rz+.014),
      pt(u,ridge,w+rz+.014),pt(u,ridge,w-rz-.014),color,s>0?.78:1);
    box(u,ext-s*.013,.219,.028,.003,.085,slate);
    box(u,w+s*(rz+.002),eave+.008,.015,.003,.023,slate);
    for(const offset of [-.056,.048]){
      box(u+s*(rx+.002),w+offset,.267,.003,.018,.046,slate);
      box(u+s*(rx+.006),w+offset,.276,.002,.011,.029,gold);
    }
  }
  box(u,w,ridge-.005,.009,rz+.018,.013,ivory);
  if(port){
    const tx=x+.105,tz=z-.055;
    prism(tx,tz,.092,.219,.203,color,8,.074);
    prism(tx,tz,.091,.422,.025,slate,8,.097);
    prism(tx,tz,.072,.447,.073,gold,8);
    for(const s of [-1,1])for(const t of [-1,1])
      box(.105+s*.048,-.055+t*.048,.447,.008,.008,.075,slate);
    prism(tx,tz,.101,.52,.025,ivory,8,.098);
    prism(tx,tz,.098,.545,.063,color,8,.012);
    prism(tx,tz,.013,.608,.01,gold,6,.009);
  }else{
    box(.075,-.045,.365,.021,.021,.093,slate);
    box(.075,-.045,.458,.026,.026,.014,ivory);
  }
  // Scale the whole miniature, including its base, about the terrain
  // anchor. Both renderers and the shadow atlas consume the same vertices.
  for(let i=start;i<verts.length;i+=stride){
    verts[i]=x+(verts[i]-x)*1.2;
    verts[i+1]=.1+(verts[i+1]-.1)*1.2;
    verts[i+2]=z+(verts[i+2]-z)*1.2;
  }
  material=oldMaterial;
}

// A shared vertex gets one approach per road. Each owner's approaches
// meet at tangent arcs, leaving other players' end caps separate.
const joinInset=.14;
function roadJunction(v,arms,color){
 const center=y=>[v.x,y,v.y];
 const layers=[[.073,.09,.158,'#503a2e'],[.074,.158,.191,color]];
 arms.sort((a,b)=>a-b);
 for(let i=0;i<arms.length;i++){
  const a=arms[i],b=arms[(i+1)%arms.length];
  const turn=(b-a+tau)%tau-Math.PI;
  const radius=-joinInset/Math.tan(turn/2);
  const c=Math.cos(a),s=Math.sin(a);
  const x=v.x+c*joinInset-s*radius,z=v.y+s*joinInset+c*radius;
  // The arc centre is the intersection of the two approach normals.
  // Each strip shares that centre, so its width stays constant.
  const arc=(u,w,y)=>[x-Math.sin(a+turn*u)*(w-radius),y,z+Math.cos(a+turn*u)*(w-radius)];
  for(const [r,,hi,paint] of layers){
   tri(center(hi),arc(0,-r,hi),arc(0,r,hi),paint)
  }
  for(let j=0;j<6;j++){
   const u=j/6,t=(j+1)/6;
   for(const [r,lo,hi,paint] of layers){
    const p=arc(u,r,hi),q=arc(t,r,hi);
    tri(center(hi),p,q,paint);
    quad(arc(u,r,lo),arc(t,r,lo),q,p,paint,.78)
   }
   const inner=.057,outer=.075;
   for(const r of [inner,outer]){
    quad(arc(u,r,.19),arc(t,r,.19),arc(t,r,.205),arc(u,r,.205),color,.8)
   }
   quad(arc(u,inner,.205),arc(t,inner,.205),arc(t,outer,.205),arc(u,outer,.205),color)
  }
 }
}
function roadNetwork(board,color,animate,now){
 const nodes=new Map(),routes=[];
 function end(index,other,id,placed){
  let node=nodes.get(index);
  if(!node){
   node={v:board.vertices[index],site:state.sites[index],groups:new Map()};
   nodes.set(index,node)
  }
  let group=node.groups.get(id);
  if(!group){
   group={arms:[],born:placed};
   node.groups.set(id,group)
  }
  group.born=Math.min(group.born,placed);
  group.arms.push(Math.atan2(other.y-node.v.y,other.x-node.v.x));
  return group
 }
 bridges.length=0;
 for(const [i,id] of Object.entries(state.trails)){
  const {a,b}=board.edges[i],p=board.vertices[a],q=board.vertices[b];
  const placed=animate&&previousState.trails[i]!==id?now:0;
  routes.push({p,q,id,placed,start:end(a,q,id,placed),finish:end(b,p,id,placed)});
  const dx=q.x-p.x,dz=q.y-p.y;
  bridges.push([p.x,p.y,dx,dz,1/(dx*dx+dz*dz)])
 }
 for(const {v,site,groups} of nodes.values()){
  for(const [id,g] of groups){
   g.join=!site&&g.arms.length>1;
   // Hide the cap under a building, or leave two owners a visible gap.
   g.cut=site ? .225 : g.join ? joinInset : groups.size>1 ? .085 : 0;
   if(g.join){
    born=g.born;
    roadJunction(v,g.arms,color(id))
   }
  }
 }
 for(const {p,q,id,placed,start,finish} of routes){
  born=placed;
  road(p,q,color(id),start,finish)
 }
}

// Painted timber causeway, aligned with any board edge.
function road(a,b,color,start,finish){
  const dx=b.x-a.x,dz=b.y-a.y,len=Math.hypot(dx,dz);
  if(!len)return;
  const pt=(u,w,y)=>[a.x+dx*u-dz*w/len,y,a.y+dz*u+dx*w/len];
  const from=start.cut/len,to=1-finish.cut/len;
  function beam(a,b,left,right,bottom,top,paint,brightness=1){
    const loop=[[a,left],[b,left],[b,right],[a,right]];
    const lo=loop.map(([u,w])=>pt(u,w,bottom)),hi=loop.map(([u,w])=>pt(u,w,top));
    for(let i=0;i<4;i++){
      const j=(i+1)%4,light=[.68,.8,.85,.61][i]*brightness;
      if((i===1&&finish.join&&b===to)||(i===3&&start.join&&a===from))continue;
      tri(lo[i],lo[j],hi[j],paint,light);
      tri(lo[i],hi[j],hi[i],paint,light);
    }
    tri(hi[0],hi[1],hi[2],paint,brightness);
    tri(hi[2],hi[3],hi[0],paint,brightness);
  }
  beam(from,to,-.073,.073,.09,.158,'#503a2e');
  const count=Math.max(1,Math.round((to-from)*len*7)),span=(to-from)/count;
  for(let i=0;i<count;i++){
    const lo=i===0&&start.join?from:from+i*span+.004;
    const hi=i===count-1&&finish.join?to:from+(i+1)*span-.004;
    beam(lo,hi,-.074,.074,.158,.191,color,i%2?.92:1);
  }
  for(const side of [-1,1]){
    const w=.066*side;
    beam(from+(start.join?0:.02),to-(finish.join?0:.02),w-.009,w+.009,.19,.205,color);
    for(const t of [from+.12,to-.12]){
      const [x,,z]=pt(t,w,0);
      prism(x,z,.022,.123,.094,'#694838',5,.018);
      prism(x,z,.019,.217,.011,'#f6d28a',5,.016);
    }
  }
}

// A masked night courier with a flared cloak and bronze clasp.
function robber(x,z){
  const ring=(r,y,h,paint,rt=r,n=8)=>prism(x,z,r,y,h,paint,n,rt,Math.PI/8);
  ring(.188,.087,.063,'#172031',.188,12);
  ring(.189,.15,.019,'#bc8750',.173,12);
  ring(.173,.169,.032,'#323847',.15,12);
  ring(.153,.201,.205,'#342d49',.082);
  ring(.085,.399,.062,'#433857',.122);
  ring(.122,.461,.053,'#433857',.075);
  ring(.113,.49,.097,'#252438',.105);
  ring(.105,.587,.07,'#403652',.046);
  ring(.046,.657,.019,'#4f4364',.012);
  for(const side of [-1,1]){
    const shoulder=[x+side*.117,.462,z+.037];
    const hem=[x+side*.127,.204,z+.086];
    tri(shoulder,hem,[x+side*.013,.204,z+.16],'#493c61',side>0?.86:1);
    tri(shoulder,[x+side*.013,.204,z+.16],[x,.447,z+.118],'#5d4d70',side>0?.88:1);
    tri([x,.625,z+.091],[x+side*.086,.562,z+.099],[x,.49,z+.115],'#101827');
    tri([x+side*.016,.561,z+.117],[x+side*.061,.571,z+.112],[x+side*.04,.544,z+.121],'#ffd690');
  }
  prism(x,z+.117,.025,.43,.037,'#efb866',6,.021);
}


const cv=$('canvas'),flat=$('flat');
const cam=TideCamera.create($('board'),cameraChanged);
function project(x,z,y){return cam.project(x,z,y)}

// The playable surface is one continuous mesh. Adjacent sectors share the
// entire outer row. Only exposed edges continue down to the underwater shelf.
function sculptIsland(board){
 const paint={timber:'#608d54',clay:'#bb724e',grain:'#d6ac58',wool:'#a0be67',ore:'#86928c',desert:'#e6bc78'};
 const rand=randomStream(JSON.stringify(board.tiles));
 const coast=[],normals=new Map();
 function pushNormal(i,x,z){
  const a=normals.get(i)||[0,0];a[0]+=x;a[1]+=z;normals.set(i,a)
 }
 const step=10;
 for(const t of board.tiles){
  let ring=[];
  for(let i=0;i<6;i++){
   const a=t.ids[i],b=t.ids[(i+1)%6],v=board.vertices[a],w=board.vertices[b];
   for(let j=0;j<step;j++){
    ring.push([v.x+(w.x-v.x)*j/step,.1,v.y+(w.y-v.y)*j/step])
   }
   if(!board.tiles.some(s=>s!==t&&s.ids.includes(a)&&s.ids.includes(b))){
    coast.push({a,b});pushNormal(a,w.y-v.y,v.x-w.x);pushNormal(b,w.y-v.y,v.x-w.x)
   }
  }
  const shade=paint[t.kind]||'#aeaf69';
  // Stagger triangular rows so ridges are local, without radial creases.
  let last=[[t.x,.1,t.y]];
  for(let n=1;n<=step;n++){
   const row=[];
   for(let i=0;i<6;i++){
    const [ax,,az]=ring[i*step],[bx,,bz]=ring[(i+1)%6*step];
    for(let j=0;j<n;j++){
     const scale=.969/step;
     const x=t.x+((ax-t.x)*(n-j)+(bx-t.x)*j)*scale;
     const z=t.y+((az-t.y)*(n-j)+(bz-t.y)*j)*scale;
     const h=t.kind==='grain'?.004:.022;
     const jitter=n===step?0:.039;
     row.push([x+jitter*(rand()-.5),.099+h*(rand()-.5),z+jitter*(rand()-.5)])
    }
   }
   for(let i=0;i<row.length;i++){
    const j=i-Math.floor(i/n);
    const a=last[j%last.length],b=row[i],c=row[(i+1)%row.length];
    const tone=(n===step?.93:1)+.068*(rand()-.5)+.045*Math.cos(b[0]*5+b[2]*8);
    tri(a,b,c,shade,tone);
    if(i%n<n-1)tri(a,c,last[(j+1)%last.length],shade,tone+.04*(rand()-.5));
    if(n===step)quad(b,ring[i],ring[(i+1)%row.length],c,'#b49464',1+.065*(rand()-.5))
   }
   last=row
  }
 }
 const ends=new Map();
 function shoreColumn(x,z,nx,nz){
  const mag=Math.hypot(nx,nz);
  const d=.3+.06*Math.sin(x*8+z*3)+.04*Math.cos(z*13-x*4)+.068*rand();
  const at=(f,y)=>[x+nx/mag*d*f,y,z+nz/mag*d*f];
  return [at(0,.1),at(.21,.074+rand()*.025),at(.42,-.04+rand()*.105),
    at(.65,-.14+rand()*.055),at(1,-.207+rand()*.018),at(1.21,-.29)]
 }
 for(const [id,n] of normals){
  const v=board.vertices[id];ends.set(id,shoreColumn(v.x,v.y,...n))
 }
 for(const {a,b} of coast){
  const v=board.vertices[a],w=board.vertices[b];
  let prev=ends.get(a);
  for(let j=1;j<=step;j++){
   const next=j===step?ends.get(b):shoreColumn(v.x+(w.x-v.x)*j/step,v.y+(w.y-v.y)*j/step,w.y-v.y,v.x-w.x);
   const stone=rand()<.28,tones=['#b6a364',stone?'#97846c':'#c99c6b',stone?'#ac9378':'#e1bd85','#f6dc9e','#e5c584'];
   for(let k=0;k<5;k++)quad(prev[k],next[k],next[k+1],prev[k+1],tones[k],.92+rand()*.12);
   if(stone){
    const [x,,z]=next[3],r=.032+rand()*.067;
    prism(x,z,r,-.213,.075+rand()*.132,'#8a8270',5,r*.71,rand()*tau)
   }
   prev=next
  }
 }
}

// Barycentric scan conversion serves both the world-space shadow atlas and
// the depth-tested Canvas fallback. Clipping bounds cost when zoomed in.
// Cache soft cast shadows for the software path. Each facet samples the
// same light ray and relief map as the shader, once per scene rebuild.
function bakeShadows(mesh,heights){
 const shade=new Float32Array(mesh.length/(stride*3));
 for(let i=0,k=0;i<mesh.length;i+=stride*3,k++){
  const x=(mesh[i]+mesh[i+10]+mesh[i+20])/3;
  const y=(mesh[i+1]+mesh[i+11]+mesh[i+21])/3;
  const z=(mesh[i+2]+mesh[i+12]+mesh[i+22])/3;
  let visibility=1;
  for(let d=.045;d<.78;d*=1.42){
   const u=reliefCell(x-.63*d),v=reliefCell(z-.42*d);
   if(u<0||v<0||u>=atlasSize||v>=atlasSize)break;
   const gap=y+d-heights[u+v*atlasSize];
   visibility=Math.min(visibility,.72+gap/(.04+d*.2));
   if(visibility<=0)break
  }
  shade[k]=.71+.29*Math.max(0,visibility)
 }
 return shade
}
// Group nearby triangles once. The software camera can reject whole
// stands of trees and fields behind the viewer before animating vertices.
const batchLength=30*96;
let batches=[],sailingMask=0;
function boundsFor(mesh){
 const groups=[];
 for(let i=0;i<mesh.length;i+=batchLength){
  let x=Infinity,y=Infinity,z=Infinity,a=-Infinity,b=-Infinity,c=-Infinity;
  const end=Math.min(mesh.length,i+batchLength);
  let ships=0;
  for(let j=i;j<end;j+=stride){
   if(mesh[j+7]<=-26)ships|=1<<Math.floor((-mesh[j+7]-26)/20);
   x=Math.min(x,mesh[j]);a=Math.max(a,mesh[j]);
   y=Math.min(y,mesh[j+1]);b=Math.max(b,mesh[j+1]);
   z=Math.min(z,mesh[j+2]);c=Math.max(c,mesh[j+2])
  }
  // A ship can leave its home dock. Its static bounds cannot reject the moving hull.
  const radius=Math.hypot(a-x,b-y,c-z)/2+.23;
  groups.push([(a+x)/2,(b+y)/2,(c+z)/2,radius,ships,y,b])
 }
 return groups
}
function raster(mesh,depth,width,height,pixels,time,shading,solidsOnly=false){
 const atlas=!pixels;
 const c=Math.cos(cam.yaw),s=Math.sin(cam.yaw),h=Math.sin(cam.pitch),v=Math.cos(cam.pitch);
 const kx=atlas?1/reliefStep:width/(2*cam.sx), ky=atlas?1/reliefStep:height/(2*cam.sy);
 const ox=width/2+(atlas?0:kx*cam.panX)-.5,oy=height/2-(atlas?0:ky*cam.panY)-.5;
 const p=new Float64Array(9),roam=!atlas&&cam.roam;
 const near=mesh===bodyMesh ? .002 : .0045,focal=roam?height/(2*roam.tanHalfFov):0;
 const sun=cam.sun||[-.5,.8,-.34];
 const actor=mesh===bodyMesh||mesh===playerMesh;
 const tint=actor?cam.ambient.map(k=>Math.sqrt(k)):[1,1,1];
 const clipped=new Float64Array(12);
 const motionTime=Math.round(sceneSeconds*24)/24;
 const cull=roam&&mesh===landscape;
 const slopeX=width/(2*focal),slopeY=height/(2*focal);
 const marginX=Math.hypot(1,slopeX),marginY=Math.hypot(1,slopeY);
 function outside(group){
  if(group[4]&sailingMask)return false;
  const {eye,right,up,forward}=roam;
  const x=group[0]-eye[0],y=group[1]-eye[1],z=group[2]-eye[2],r=group[3];
  const d=x*forward[0]+y*forward[1]+z*forward[2];
  return d+r<near||Math.abs(x*right[0]+y*right[1]+z*right[2])>d*slopeX+r*marginX||
    Math.abs(x*up[0]+y*up[1]+z*up[2])>d*slopeY+r*marginY
 }
 function perspective(){
  for(let j=0;j<9;j+=3){
   const inv=1/p[j+2];
   p[j]=width*.5-.5+focal*p[j]*inv;
   p[j+1]=height*.5-.5-focal*p[j+1]*inv;
   p[j+2]=inv
  }
 }
 // Clip polygons which straddle the eye before the perspective divide.
 // A triangle cut by one plane produces either three or four vertices.
 function clipNear(i){
  let count=0;
  for(let j=0;j<9;j+=3){
   const k=(j+6)%9;
   if((p[k+2]>=near)!==(p[j+2]>=near)){
    const t=(near-p[k+2])/(p[j+2]-p[k+2]);
    clipped[count++]=p[k]+(p[j]-p[k])*t;
    clipped[count++]=p[k+1]+(p[j+1]-p[k+1])*t;
    clipped[count++]=near
   }
   if(p[j+2]>=near){
    clipped[count++]=p[j];clipped[count++]=p[j+1];clipped[count++]=p[j+2]
   }
  }
  for(let a=3;a+5<count;a+=3){
   for(let j=0;j<3;j++){
    p[j]=clipped[j];p[j+3]=clipped[a+j];p[j+6]=clipped[a+3+j]
   }
   perspective();scan(i)
  }
 }
 for(let i=0;i<mesh.length;i+=stride*3){
  if(cull&&i%batchLength===0&&outside(batches[i/batchLength])){i+=batchLength-stride*3;continue}
  // Moving boats must not leave static shadows at their berths.
  if(mesh[i+6]<0||(atlas&&mesh[i+7]<=-26)||(solidsOnly&&(mesh[i+7]===-10||mesh[i+7]===-1||mesh[i+7]===-12)))continue;
  let dx=0,dz=0,lift=0,rise=1;
  if(!atlas&&mesh[i+7]>0&&!calm.matches){
   const t=bound((time-mesh[i+7])*1.65,0,1),ease=t*t*(3-2*t);
   dx=mesh[i+8]*(1-ease);dz=mesh[i+9]*(1-ease);
   if(dx||dz)lift=Math.sin(t*Math.PI)*.84;else rise=ease
  }
  for(let j=0;j<3;j++){
   const o=i+j*stride,tag=mesh[o+7];
   let x=mesh[o]+dx,y=.11+(mesh[o+1]-.11)*rise+lift,z=mesh[o+2]+dz;
   if(!atlas&&tag<=-10){
    const deform=tag<=-20?lifeMotion:vegetationMotion;
    [x,y,z]=deform(x,y,z,tag,mesh[o+8],mesh[o+9],motionTime,cam.weather[2],cam.sails)
   }
   if(roam){
    const {eye,right,up,forward}=roam;
    x-=eye[0];y-=eye[1];z-=eye[2];
    p[j*3]=x*right[0]+y*right[1]+z*right[2];
    p[j*3+1]=x*up[0]+y*up[1]+z*up[2];
    p[j*3+2]=x*forward[0]+y*forward[1]+z*forward[2];
    continue
   }
   const back=c*z-s*x;
   p[3*j]=ox+kx*(atlas?x:c*x+s*z);
   p[3*j+1]=oy+ky*(atlas?z:back*h-y*v);
   p[3*j+2]=atlas?y:back*v+y*h
  }
  if(roam){
   if(Math.max(p[2],p[5],p[8])<near)continue;
   if(Math.min(p[2],p[5],p[8])<near){clipNear(i);continue}
   perspective()
  }
  scan(i)
 }
 function scan(i){
  const x0=p[0],y0=p[1],d0=p[2],x1=p[3],y1=p[4],x2=p[6],y2=p[7];
  const left=Math.max(0,Math.ceil(Math.min(x0,x1,x2))),right=Math.min(width-1,Math.floor(Math.max(x0,x1,x2)));
  const top=Math.max(0,Math.ceil(Math.min(y0,y1,y2))),bottom=Math.min(height-1,Math.floor(Math.max(y0,y1,y2)));
  if(left>right||top>bottom)return;
  const ax=x1-x0,ay=y1-y0,bx=x2-x0,by=y2-y0,det=ax*by-bx*ay;
  if(Math.abs(det)<1e-8)return;
  const ux=by/det,uy=-bx/det,vx=-ay/det,vy=ax/det;
  const ad=p[5]-d0,bd=p[8]-d0;
  const crown=solidsOnly&&mesh[i+7]===-11;
  let ink=0;
  if(!atlas){
   const u=i+stride,w=u+stride;
   const a=mesh[u]-mesh[i],b=mesh[u+1]-mesh[i+1],d=mesh[u+2]-mesh[i+2];
   const e=mesh[w]-mesh[i],f=mesh[w+1]-mesh[i+1],g=mesh[w+2]-mesh[i+2];
   const nx=b*g-d*f,ny=d*e-a*g,nz=a*f-b*e;
   const face=roam?-(nx*roam.forward[0]+ny*roam.forward[1]+nz*roam.forward[2]):ny*h+(nz*c-nx*s)*v;
   const direct=(nx*sun[0]+ny*sun[1]+nz*sun[2])*(face<0?-1:1);
   const light=mesh[i+6]>=2?1:(.75+.45*Math.max(0,direct/(Math.sqrt(nx*nx+ny*ny+nz*nz)||1)))*(shading?.[i/30]??1);
   ink=0xff000000|(Math.min(255,mesh[i+3]*light*255*tint[0]))|(Math.min(255,mesh[i+4]*light*250*tint[1])<<8)|(Math.min(255,mesh[i+5]*light*242*tint[2])<<16)
  }
  for(let y=top;y<=bottom;y++){
   let u=(left-x0)*ux+(y-y0)*uy,vv=(left-x0)*vx+(y-y0)*vy,index=y*width+left;
   for(let x=left;x<=right;x++,index++,u+=ux,vv+=vx){
    if(u<-.00001||vv<-.00001||u+vv>1.00001)continue;
    const z=d0+ad*u+bd*vv;
    if(crown){recordCanopy(index,z,z);continue}
    if(z>depth[index]){
     if(!atlas&&mesh[i+6]>=3&&((index*73)%101)/101>mesh[i+6]-3)continue;
     depth[index]=z;if(!atlas)pixels[index]=ink
    }
   }
  }
 }
}

// A chamfer distance transform on the bare coastline keeps foam off docks.
function makeAtlas(ground){
 const n=atlasSize,rows=n*n;
 const heights=new Float32Array(rows).fill(-.3);
 raster(ground,heights,n,n);
 const dist=new Uint8Array(rows);
 for(let i=0;i<rows;i++)dist[i]=heights[i]>sea?0:255;
 for(const dir of [1,-1]){
  for(let i=dir===1?0:rows-1;i>=0&&i<rows;i+=dir){
   if(!dist[i])continue;
   const k=i-dir*n;
   dist[i]=Math.min(dist[i],(dist[i-dir]??255)+4,(dist[k]??255)+4,
     (dist[k-1]??255)+6,(dist[k+1]??255)+6)
  }
 }
 return {heights,dist}
}

let staticKey='',sceneKey='',previousState=null;
let staticShade,pieceShade,landscape,pieces,atlas,field,animatedUntil=0;
let device,context,pipeline,uniform,bindings,depthImage,reliefImage,skyEntries;
let terrainBuffer,pieceBuffer,frameRequest=0,lastPaint=0;
let aaPipeline,aaBindings,aaImage;
const touchDisplay=matchMedia('(pointer: coarse)');
let fallbackLayer,fallbackDepth,fallbackPixels,fallbackDirty=true;
const stageTime=()=>performance.now()/1000;
const worldStart=stageTime();
const actorStart=48+4*54;
const carryStart=actorStart+4*7;
const sailStart=carryStart+4;
const cameraData=new Float32Array(sailStart+4*11);
cam.sails=cameraData.subarray(sailStart);
let playerMesh,bodyMesh,playerBuffer,bodyBuffer;
const bridges=[];
// Traverse planks at deck height, with a short smooth step up at the sides.
function walkSurface(x,z){
 const base=Math.max(groundHeight(x,z),pierSurface(x,z));
 let y=base;
 for(const [ax,az,dx,dz,inv] of bridges){
  const s=bound(((x-ax)*dx+(z-az)*dz)*inv,0,1);
  const qx=x-ax-s*dx,qz=z-az-s*dz,d2=qx*qx+qz*qz;
  if(d2>=.137*.137)continue;
  const dist=Math.sqrt(d2);
  const t=bound((.137-dist)/.065,0,1);
  y=Math.max(y,base+(.191-base)*t*t*(3-2*t))
 }
 return y
}
// Nameplates live in the overlay, so test the same line of sight in both
// renderers. Reuse the mesh batches to avoid reading back the GPU depth
// buffer. Triangles preserve openings under tree crowns and between piers.
let pieceBatches=[];
function tideTagOccluded(origin,target){
 const [x,y,z]=origin,dx=target[0]-x,dy=target[1]-y,dz=target[2]-z;
 const length2=dx*dx+dy*dy+dz*dz;
 if(!(length2>0))return true;
 const near=.0045/Math.sqrt(length2),low=Math.min(y,target[1]),high=Math.max(y,target[1]);
 function blocked(mesh,groups){
  for(let g=0;g<groups.length;g++){
   const group=groups[g];
   if(group[5]>high||group[6]<low)continue;
   const a=group[0]-x,b=group[1]-y,c=group[2]-z;
   const t=bound((a*dx+b*dy+c*dz)/length2,0,1);
   const rx=a-t*dx,ry=b-t*dy,rz=c-t*dz;
   if(rx*rx+ry*ry+rz*rz>group[3]*group[3])continue;
   const end=Math.min(mesh.length,(g+1)*batchLength);
   for(let i=g*batchLength;i<end;i+=3*stride){
    // Keep windblown grass, moving animals and sails from flickering tags.
    const tag=mesh[i+7];
    if(mesh[i+6]<0||tag===-10||tag===-12||tag<=-20)continue;
    const j=i+stride,k=j+stride;
    const ux=mesh[j]-mesh[i],uy=mesh[j+1]-mesh[i+1],uz=mesh[j+2]-mesh[i+2];
    const vx=mesh[k]-mesh[i],vy=mesh[k+1]-mesh[i+1],vz=mesh[k+2]-mesh[i+2];
    // Two-sided Moller-Trumbore intersection with the eye-to-face segment.
    const px=dy*vz-dz*vy,py=dz*vx-dx*vz,pz=dx*vy-dy*vx;
    const det=ux*px+uy*py+uz*pz;
    if(Math.abs(det)<1e-11)continue;
    const sx=x-mesh[i],sy=y-mesh[i+1],sz=z-mesh[i+2];
    const u=(sx*px+sy*py+sz*pz)/det;
    if(u<0||u>1)continue;
    const qx=sy*uz-sz*uy,qy=sz*ux-sx*uz,qz=sx*uy-sy*ux;
    const v=(dx*qx+dy*qy+dz*qz)/det;
    if(v<0||u+v>1)continue;
    const hit=(vx*qx+vy*qy+vz*qz)/det;
    if(hit>near&&hit<1)return true;
   }
  }
  return false
 }
 return blocked(pieces,pieceBatches)||blocked(landscape,batches)
}
function samplePlayers(time){
 const clock=calm.matches?0:time;
 playerMesh=tidePlayerMesh(clock,state,cam);
 bodyMesh=cam.roam?tideBodyMesh(clock,state,cam):null;
 cameraData.fill(0,actorStart,carryStart);
 let index=actorStart;
 if(cam.roam){
  const [x,,z]=cam.roam.eye;
  cameraData.set([x,walkSurface(x,z),z,.0185],index);
  index+=4
 }
 // Keep the shadow array contiguous when there is no local body. A remote
 // jumper's collision point stays at the feet, but its shadow follows the sun.
 for(const foot of tidePlayerShadows()){
  if(index>=carryStart)break;
  const jump=foot.jumpHeight||0;
  const slope=jump/Math.max(.35,cam.sun[1]);
  cameraData[index++]=foot[0]-cam.sun[0]*slope;
  cameraData[index++]=foot[1]-jump;
  cameraData[index++]=foot[2]-cam.sun[2]*slope;
  cameraData[index++]=foot[3]+jump*.11
 }
}
let fireBuffer,fireMesh,ground,sceneSeconds=0;
function groundHeight(x,z){
 if(!ground||Math.abs(x)>=atlasRadius||Math.abs(z)>=atlasRadius)return sea;
 const u=reliefCell(x),v=reliefCell(z);
 return Math.max(sea,ground[v*atlasSize+u])
}
// The drag is a local preview. Board queries and authoritative move
// validation continue to see the original state until the server responds.
let robberDrag=null,heldModel,heldMesh,heldBuffer,dragFrame=0;
function unprojectBoard(clientX,clientY,y=.11){
 const rect=cv.getBoundingClientRect();
 const x=((clientX-rect.left)*2/rect.width-1)*cam.sx-cam.panX;
 const z=(((clientY-rect.top)*2/rect.height-1)*cam.sy+cam.panY+y*Math.cos(cam.pitch))/Math.sin(cam.pitch);
 const c=Math.cos(cam.yaw),s=Math.sin(cam.yaw);
 return [x*c-z*s,x*s+z*c]
}
function redrawDrag(){
 if(dragFrame)return;
 dragFrame=requestAnimationFrame(()=>{
  dragFrame=0;
  if(!state?.board||!landscape||document.hidden)return;
  rebuildScene(state.board);
  lastPaint=performance.now();
  renderFrame(lastPaint*.001)
 })
}
function setRobberDrag(x,z,lift=.72){
 if(cam.roam||!state?.board||state.phase!=='robber'||![x,z,lift].every(Number.isFinite))return;
 robberDrag={x,z,lift:bound(lift,0,1.5),source:state.robber,code:state.code};
 redrawDrag()
}
function clearRobberDrag(index){
 if(!robberDrag)return;
 const dest=state?.board?.tiles[index];
 if(dest&&index!==robberDrag.source&&state.code===robberDrag.code){
  const drop=robberDrag;
  Object.assign(drop,{index,start:stageTime(),toX:dest.x+.3,toZ:dest.y});
  // Pending victim selection or a failed action never leaves a false
  // placement on the map. A successful response replaces the preview.
  setTimeout(()=>{if(robberDrag===drop)clearRobberDrag()},780)
 }else robberDrag=null;
 redrawDrag()
}
function sampleRobber(time){
 cameraData.fill(0,carryStart,sailStart);
 heldMesh=null;
 if(cam.roam){cameraData[carryStart+3]=-(cam.roam.jumpHeight||0);return}
 if(!robberDrag)return;
 if(!heldModel){
  const saved=verts;verts=[];
  robber(0,0);
  heldModel=new Float32Array(verts);verts=saved
 }
 const {x,z,lift,start,toX,toZ}=robberDrag;
 const t=start==null?0:calm.matches?1:bound((time-start)/.22,0,1);
 const eased=t*t*(3-2*t),scale=1+.13*(1-eased);
 const X=x+((toX??x)-x)*eased,Z=z+((toZ??z)-z)*eased,Y=lift*(1-eased);
 heldVertices??=heldModel.slice();heldMesh=heldVertices;
 for(let i=0;i<heldMesh.length;i+=stride){
  heldMesh[i]=X+scale*heldModel[i];
  heldMesh[i+1]=.1+Y+scale*(heldModel[i+1]-.1);
  heldMesh[i+2]=Z+scale*heldModel[i+2]
 }
 cameraData.set([X,Y+.22,Z,.204*scale],carryStart)
}
let heldVertices;
function sampleWorld(time){
 sceneSeconds=calm.matches?0:Math.max(0,time-worldStart);
 const light=TideLight.uniforms(sceneSeconds);
 cam.sun=light.slice(0,4);cam.ambient=light.slice(4,8);cam.direct=light.slice(8,12);
 cam.weather=tideWeather(sceneSeconds);
 cameraData.set(light,16);
 cameraData.set(cam.weather,28);
 fireMesh=tideFireMesh(sceneSeconds,state,cam);
 samplePlayers(time);
 sampleRobber(time);
 cam.sails.set(tideSailUniforms(sceneSeconds,state,cam));
 sailingMask=0;
 for(let id=0;id<cam.sails.length/4;id++)if(cam.sails[id*4+3])sailingMask|=1<<id
}
let diceBuffer,rollMesh=null,rollBodies=[],rollLayer,rollDepth,rollPixels;
const maskedTokens=new Set();
// The relief atlas captures one animation pose. Include the full sweep of
// rotor tips and grazing sheep for walking, without changing dice physics,
// baked lighting or the terrain surface used for placement.
let sweptHeights,propHeights,robberHop;
// A height map alone treats every canopy as a wall down to the ground.
// Retain both sides of suspended geometry in the cells it actually spans.
const canopies=new Map();
function recordCanopy(cell,low,top){
 const volume=canopies.get(cell);
 if(!volume)canopies.set(cell,{low,top});
 else{
  volume.low=Math.min(volume.low,low);
  volume.top=Math.max(volume.top,top)
 }
}
function overheadAt(x,z){
 if(Math.abs(x)>=atlasRadius||Math.abs(z)>=atlasRadius)return null;
 const u=reliefCell(x),v=reliefCell(z);
 return canopies.get(v*atlasSize+u)??null
}
// Rasterize solid scenery independently from the visual relief. Stamping
// vertices also catches thin stems and stone tips between pixel centers.
function addSolids(grid,mesh){
 raster(mesh,grid,atlasSize,atlasSize,null,0,null,true);
 for(let i=0;i<mesh.length;i+=stride){
  if(mesh[i+7]===-10||mesh[i+7]===-1||mesh[i+7]===-12||mesh[i+7]<=-26||mesh[i+6]<0)continue;
  const u=reliefCell(mesh[i]);
  const v=reliefCell(mesh[i+2]);
  if(u<0||v<0||u>=atlasSize||v>=atlasSize)continue;
  const k=v*atlasSize+u;
  if(mesh[i+7]===-11)recordCanopy(k,mesh[i+1],mesh[i+1]);
  else grid[k]=Math.max(grid[k],mesh[i+1])
 }
}
function buildMotionHull(mesh){
 const heights=new Float32Array(atlasSize*atlasSize).fill(sea);
 const step=reliefStep;
 function mark(x,y,z){
  const u=reliefCell(x),v=reliefCell(z),k=v*atlasSize+u;
  heights[k]=Math.max(heights[k],y)
 }
 for(let i=0;i<mesh.length;i+=stride){
  const tag=mesh[i+7];
  if(tag!==-12&&(tag> -20||tag< -25))continue;
  const x=mesh[i],y=mesh[i+1],z=mesh[i+2],u=mesh[i+8],v=mesh[i+9];
  if(tag===-12){
   // The sail revolves around a horizontal axle at y=.315. Sample
   // the swept disc to leave room below its raised outer edges.
   const radius=Math.hypot(u,y-.315);
   if(radius<.17)continue;
   const c=Math.cos(v),s=Math.sin(v),n=Math.ceil(4*radius/step);
   for(let j=-n;j<=n;j++){
    const d=radius*j/n;
    const ax=reliefCell(x+(d-u)*c),az=reliefCell(z+(d-u)*s);
    const extent=Math.sqrt(Math.max(0,radius*radius-d*d));
    recordCanopy(az*atlasSize+ax,.315-extent,.315+extent)
   }
  }else if(y>.17){
   // Use the union of the two ends of a stride and the neutral pose.
   const dx=.022*Math.cos(u),dz=.022*Math.sin(u);
   mark(x,y+.009,z);
   mark(x+dx,y+.009,z+dz);
   mark(x-dx,y+.009,z-dz)
  }
 }
 return heights
}
function collisionHeight(x,z){
 if(!propHeights||Math.abs(x)>=atlasRadius||Math.abs(z)>=atlasRadius)return sea;
 const u=reliefCell(x),v=reliefCell(z);
 const k=v*atlasSize+u;
 return Math.max(sweptHeights[k],propHeights[k])
}
// Dice models have identical vertex counts (21 pips each). Measure
// vertical extent from their actual pose so an overhead throw is clear.
let movingDice=[],lastBodies;
function movingObstacles(){
 if(lastBodies!==rollBodies){
  lastBodies=rollBodies;
  movingDice=rollBodies.map(({x,z},i)=>{
   const size=rollMesh.length/rollBodies.length;
   let low=Infinity,top=-Infinity,r2=0;
   for(let j=i*size;j<(i+1)*size;j+=stride){
    low=Math.min(low,rollMesh[j+1]);top=Math.max(top,rollMesh[j+1]);
    const dx=rollMesh[j]-x,dz=rollMesh[j+2]-z;
    r2=Math.max(r2,dx*dx+dz*dz)
   }
   return {x,z,low,top,r:Math.sqrt(r2)}
  })
 }
 if(robberHop){
  const {x,z,dx,dz,start}=robberHop;
  const t=bound((stageTime()-start)*1.65,0,1);
  if(t===1)robberHop=null;
  else{
   const k=1-t*t*(3-2*t),lift=Math.sin(t*Math.PI)*.84;
   return [...movingDice,{x:x+dx*k,z:z+dz*k,r:.189,low:.087+lift,top:.676+lift}]
  }
 }
 return movingDice
}
function terrainHeight(x,z){
 if(!field||Math.abs(x)>=atlasRadius||Math.abs(z)>=atlasRadius)return sea;
 const u=reliefCell(x),v=reliefCell(z);
 return Math.max(sea,field[2*(v*atlasSize+u)]/127.5-.3)
}
function maskDiceOverlays(){
 if(!rollMesh&&!maskedTokens.size)return;
 const width=cv.clientWidth,height=cv.clientHeight;
 const circles=cam.roam?[]:rollBodies.map(({x,y,z,r})=>{
  const [a,b]=project(x,z,y);
  return [a*width/100,b*height/100,Math.sqrt(3)*r*width/(2*cam.sx)]
 });
 const hidden=new Set();
 if(circles.length)for(const token of $('overlay').children){
  const x=parseFloat(token.style.left)*width/100,y=parseFloat(token.style.top)*height/100;
  const padding=.53*Math.hypot(token.offsetWidth||36,token.offsetHeight||36);
  if(circles.some(([a,b,r])=>(x-a)**2+(y-b)**2<(r+padding)**2))hidden.add(token)
 }
 for(const token of maskedTokens)if(!hidden.has(token)){
  token.style.removeProperty('visibility');maskedTokens.delete(token)
 }
 for(const token of hidden)if(!maskedTokens.has(token)){
  token.style.visibility='hidden';maskedTokens.add(token)
 }
}

function rebuildScene(board){
 const accepted=!!robberDrag&&robberDrag.code===state.code&&robberDrag.index===state.robber;
 if(robberDrag&&(state.phase!=='robber'||state.code!==robberDrag.code||
    state.robber!==robberDrag.source||cam.roam))robberDrag=null;
 const key=JSON.stringify([state.code,board.variant,board.tiles,board.ports]);
 const changes=JSON.stringify([!!robberDrag,state.trails,state.sites,state.robber,state.players.map(p=>[p.id,p.color])]);
 if(key===staticKey&&changes===sceneKey)return;
 if(key!==staticKey){
  const size=board.tiles.length>19?640:512;
  if(state.code!==previousState?.code||size!==atlasSize)cam.reset(false);
  atlasSize=size;
  atlasRadius=atlasSize*reliefStep/2;
  verts=[];sculptIsland(board);
  atlas=makeAtlas(new Float32Array(verts));ground=atlas.heights.slice();
  const propsStart=verts.length;
  board.tiles.forEach((tile,i)=>terrainModels(tile,i,board));
  portModels(board);
  material=-1;
  quad([-64,sea,-64],[64,sea,-64],[64,sea,64],[-64,sea,64],'#14748c');
  material=-2;
  quad([-1,0,-1],[1,0,-1],[1,0,1],[-1,0,1],'#d5eef8');
  material=.73;
  landscape=new Float32Array(verts);
  batches=boundsFor(landscape);
  canopies.clear();
  sweptHeights=buildMotionHull(landscape);
  addSolids(sweptHeights,landscape.subarray(propsStart));
  foliageBuffer?.destroy();foliageBuffer=null;foliagePatches=[];
  raster(landscape,atlas.heights,atlasSize,atlasSize);
  staticShade=bakeShadows(landscape,atlas.heights);
  terrainBuffer?.destroy();terrainBuffer=null;
  staticKey=key;previousState=null
 }
 const color=id=>state.players.find(p=>p.id===id)?.color||'#ffffff';
 const now=stageTime(),animate=previousState&&!calm.matches;
 verts=[];
 const t=board.tiles[state.robber];
 robberHop=null;
 if(animate&&!accepted&&state.robber!==previousState.robber){
  const from=board.tiles[previousState.robber];born=now;flight=[from.x-t.x,from.y-t.y];
  robberHop={x:t.x+.30,z:t.y,dx:flight[0],dz:flight[1],start:now}
 }
 if(t&&!robberDrag)robber(t.x+.30,t.y);
 flight=[0,0];
 const roadsStart=verts.length;
 roadNetwork(board,color,animate,now);
 const roadsEnd=verts.length;
 cameraData.fill(0,48,actorStart);
 let lightIndex=48;
 for(const [i,s] of Object.entries(state.sites)){
  born=animate&&previousState.sites[i]?.level!==s.level?now:0;
  const v=board.vertices[i];building(v.x,v.y,color(s.owner),s.level);
  if(lightIndex<actorStart){cameraData.set([v.x,.1,v.y,s.level],lightIndex);lightIndex+=4}
 }
 born=0;pieces=new Float32Array(verts);verts=[];
 pieceBatches=boundsFor(pieces);
 animatedUntil=animate&&!robberDrag?now+.67:0;
 // Road decks, curbs and posts are part of the walkable causeway.
 propHeights=new Float32Array(atlasSize*atlasSize).fill(sea);
 addSolids(propHeights,pieces.subarray(0,roadsStart));
 addSolids(propHeights,pieces.subarray(roadsEnd));
 const heights=atlas.heights.slice();
 raster(pieces,heights,atlasSize,atlasSize);
 pieceShade=bakeShadows(pieces,heights);
 field=new Uint8Array(heights.length*2);
 for(let i=0;i<heights.length;i++){
  field[2*i]=bound(Math.round((heights[i]+.3)*127.5),0,255);
  field[2*i+1]=atlas.dist[i]
 }
 sceneKey=changes;previousState=state;
 cam.worldChanged?.(atlasSize,atlasRadius);
 pieceBuffer?.destroy();pieceBuffer=null;
 fallbackDirty=true
}

function uploadMesh(data){
 const buffer=device.createBuffer({size:Math.max(40,data.byteLength),usage:GPUBufferUsage.VERTEX|GPUBufferUsage.COPY_DST});
 if(data.byteLength)device.queue.writeBuffer(buffer,0,data);
 return buffer
}
function streamMesh(buffer,mesh){
 if(!mesh?.byteLength)return buffer;
 if(!buffer||buffer.size<mesh.byteLength){
  buffer?.destroy();
  buffer=device.createBuffer({size:Math.ceil(mesh.byteLength/65536)*65536,
   usage:GPUBufferUsage.VERTEX|GPUBufferUsage.COPY_DST})
 }
 device.queue.writeBuffer(buffer,0,mesh);
 return buffer
}
// The scene remains opaque. Capture only the sidebar and its optical margin
// after multisample resolve. The text and hit targets stay in the DOM above it.
const railGlassSource=`
struct Pane {
 box:vec4f,      // centre and half-extents in CSS pixels relative to the canvas
 crop:vec4f,     // copied texture origin in device pixels and XY render scale
 optics:vec4f    // radius, horizontal/vertical edge light position, spare
}
@group(0) @binding(0) var backdrop:texture_2d<f32>;
@group(0) @binding(1) var linearSampler:sampler;
@group(0) @binding(2) var<uniform> pane:Pane;

@vertex fn lensVS(@builtin(vertex_index) i:u32)->@builtin(position) vec4f{
 let p=vec2f(f32((i<<1u)&2u),f32(i&2u));
 return vec4f(p*2.-vec2f(1.),0.,1.);
}
fn rounded(p:vec2f,h:vec2f,r:f32)->f32{
 let q=abs(p)-h+vec2f(r);
 return length(max(q,vec2f(0.)))+min(max(q.x,q.y),0.)-r;
}
fn gaussian(x:f32)->f32{return exp(-x*x);}
fn capture(p:vec2f)->vec3f{
 let uv=(p*pane.crop.zw-pane.crop.xy)/vec2f(textureDimensions(backdrop));
 return textureSampleLevel(backdrop,linearSampler,uv,0.).rgb;
}
// Two rotated rings scatter detail behind labels. The footprint tapers
// through the shoulder of the lens to retain a clear, refracted edge.
fn scatter(p:vec2f,blur:f32)->vec3f{
 var c=capture(p)*.16;
 var axis=vec2f(blur,0.);
 for(var i=0;i<6;i++){
  c+=capture(p+.51*axis)*.085;
  c+=capture(p+vec2f(.866*axis.x-.5*axis.y,.5*axis.x+.866*axis.y))*.055;
  axis=vec2f(.5*axis.x-.866*axis.y,.866*axis.x+.5*axis.y);
 }
 return c;
}
@fragment fn lensFS(@builtin(position) pixel:vec4f)->@location(0) vec4f{
 let pos=pixel.xy/pane.crop.zw;
 let halfSize=pane.box.zw;
 let p=pos-pane.box.xy;
 let r=pane.optics.x;
 let d=rounded(p,halfSize,r);
 let bottom=rounded(p-vec2f(.65,6.8),halfSize,r);
 let source=capture(pos);
 if(d>1. && bottom>17.){return vec4f(source,1.);}
 let corner=halfSize-vec2f(r*.61);
 let spot=p-corner;
 let hot=exp(-dot(spot,spot)/950.);
 let warm=exp(-dot(spot,spot)/9600.);
 let amber=vec3f(1.,.60,.21);
 let ivory=vec3f(1.,.94,.78);
 let lower=smoothstep(halfSize.y-38.,halfSize.y,p.y);
 let shadow=1.-.28*gaussian(max(0.,bottom)*.091);
 var behind=source*shadow+warm*amber*.47*gaussian((bottom-3.)/7.);
 // The far interface of the slab is displaced down from the front face.
 if(bottom<1.&&d> -1.){
  let thickness=clamp(d/7.,0.,1.);
  let side=mix(capture(pos-vec2f(.8,10.+4.*thickness)),amber,.17);
  var bevel=side*(.46+.42*thickness)+amber*(.09+.18*lower+.38*warm);
  bevel+=ivory*(.62+.4*hot)*gaussian((bottom+.75)/.82);
  bevel*=1.-.38*gaussian((d-1.2)/.86);
  behind=mix(behind,bevel,1.-smoothstep(-.25,.75,bottom));
 }
 if(d>.8){return vec4f(behind,1.);}
 let q=abs(p)-halfSize+vec2f(r);
 let gradient=max(q,vec2f(0.));
 let flatNormal=select(vec2f(0.,1.),vec2f(1.,0.),q.x>q.y);
 let norm=sign(p)*select(flatNormal,normalize(gradient+vec2f(.0001)),max(q.x,q.y)>0.);
 let inset=max(0.,-d);
 let shoulder=exp(-inset/8.);
 let bend=norm*(18.*shoulder+3.6*gaussian((inset-6.)/4.));
 let sampleAt=pos-bend-p*.012;
 let blur=mix(.65,5.2,smoothstep(1.,15.,inset));
 var transmitted=scatter(sampleAt,blur);
 // Slightly different optical paths for red and blue in the thick bevel.
 if(inset<20.){
  transmitted.r=mix(transmitted.r,capture(sampleAt-norm*1.75).r,.58*shoulder);
  transmitted.b=mix(transmitted.b,capture(sampleAt+norm*1.75).b,.58*shoulder);
 }
 let luminance=dot(transmitted,vec3f(.2126,.7152,.0722));
 let core=smoothstep(3.,20.,inset);
 let attenuation=1./(.99+1.81*luminance);
 var color=transmitted*mix(.94,attenuation,core);
 color+=vec3f(.058,.044,.035)*(.67+.33*core);
 // Concentrate reflected light on the top-left return and the caustic
 // around the lower-right corner. The centre stays calm behind the text.
 let a=p/halfSize;
 let upper=clamp(dot(norm,vec2f(-.76,-.65)),0.,1.);
 let glint=gaussian((a.x-pane.optics.y)*5.5)*max(0.,-norm.y)
          +gaussian((a.y-pane.optics.z)*6.8)*max(0.,norm.x);
 color+=ivory*(.029+.042*upper*shoulder)*smoothstep(-.42,.87,-a.y-.46*a.x);
 color+=amber*warm*.18*gaussian(inset/24.);
 color+=ivory*glint*.19*gaussian(inset/10.);
 color*=1.-(.54-.26*hot)*gaussian((inset-2.15)/1.13);
 color*=1.-.24*gaussian((inset-8.)/1.8);
 color+=ivory*(.24+.40*upper+.40*hot+.34*glint)*gaussian((inset-.55)/.72);
 color+=ivory*(.22+.22*upper+.56*warm)*gaussian((inset-6.55)/.79);
 color+=amber*(.08+.46*hot)*gaussian((inset-4.1)/2.5);
 color+=vec3f(1.,.82,.45)*hot*.73*gaussian((inset-2.)/4.2);
 return vec4f(mix(color,behind,smoothstep(-.4,.65,d)),1.);
}`;
const glassPreference=matchMedia('(prefers-reduced-transparency: reduce), (forced-colors: active), (prefers-contrast: more)');
let railGlass;
function glassMode(on){
 const game=$('game');
 if(game?.classList&&game.classList.contains('gpu-glass')!==on)game.classList.toggle('gpu-glass',on)
}
async function createRailGlass(format){
 const opticsModule=device.createShaderModule({label:'Sidebar optics',code:railGlassSource});
 const lens=await device.createRenderPipelineAsync({
  label:'Sidebar refraction',layout:'auto',
  vertex:{module:opticsModule,entryPoint:'lensVS'},
  fragment:{module:opticsModule,entryPoint:'lensFS',targets:[{format}]},
  primitive:{topology:'triangle-list'}
 });
 const params=device.createBuffer({size:48,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});
 const sampler=device.createSampler({magFilter:'linear',minFilter:'linear'});
 let paneTexture,paneGroup;
 return (encoder,target)=>{
  const game=$('game'),rail=$('controlRail');
  if(!rail?.getBoundingClientRect||!game?.classList||cam.roam||glassPreference.matches||
    game.classList.contains('hud-hidden')||game.classList.contains('roaming'))return false;
  const box=rail.getBoundingClientRect(),screen=cv.getBoundingClientRect();
  if(!(box.width>0&&box.height>0&&screen.width>0&&screen.height>0))return false;
  const sx=cv.width/screen.width,sy=cv.height/screen.height;
  const x=box.left-screen.left,y=box.top-screen.top;
  const left=Math.max(0,Math.floor((x-27)*sx)),top=Math.max(0,Math.floor((y-27)*sy));
  const right=Math.min(cv.width,Math.ceil((x+box.width+27)*sx));
  const bottom=Math.min(cv.height,Math.ceil((y+box.height+27)*sy));
  const w=right-left,h=bottom-top;
  if(w<=0||h<=0)return false;
  if(!paneTexture||paneTexture.width!==w||paneTexture.height!==h){
   paneTexture?.destroy();
   paneTexture=device.createTexture({label:'Scene below sidebar',size:[w,h],format,
    usage:GPUTextureUsage.COPY_DST|GPUTextureUsage.TEXTURE_BINDING});
   paneGroup=device.createBindGroup({layout:lens.getBindGroupLayout(0),entries:[
    {binding:0,resource:paneTexture.createView()},{binding:1,resource:sampler},{binding:2,resource:{buffer:params}}
   ]})
  }
  const radius=Math.min(28,box.width/2,box.height/2);
  const offset=calm.matches?0:Math.sin(cam.yaw)*.16;
  device.queue.writeBuffer(params,0,new Float32Array([
   x+box.width/2,y+box.height/2,box.width/2,box.height/2,left,top,sx,sy,radius,.32+offset,-.26+offset,0
  ]));
  encoder.copyTextureToTexture({texture:target,origin:[left,top]},{texture:paneTexture},[w,h]);
  const pass=encoder.beginRenderPass({label:'Glass over scene',colorAttachments:[
   {view:target.createView(),loadOp:'load',storeOp:'store'}
  ]});
  pass.setScissorRect(left,top,w,h);
  pass.setPipeline(lens);pass.setBindGroup(0,paneGroup);pass.draw(3);pass.end();
  return true
 }
}

// Keep the dense ground cover separate from collision, shadow and map
// meshes. Upload once per island and draw only nearby visible patches.
let foliageBuffer=null,foliagePatches=[];
function prepareFoliage(){
 if(foliageBuffer||typeof foliageClusters!=='function')return;
 const saved=verts;
 verts=[];
 foliageClusters(state.board,(x,z,r,start,end,ends)=>{
  if(end>start)foliagePatches.push([x,groundHeight(x,z)+.05,z,r+.13,start/stride,(end-start)/stride,ends])
 });
 const plants=new Float32Array(verts);
 verts=saved;
 foliageBuffer=uploadMesh(plants);
 addSolids(sweptHeights,plants);
 cam.worldChanged?.(atlasSize,atlasRadius)
}
function drawRoamLandscape(pass,roam){
 const {eye,right,up,forward}=roam;
 const sy=roam.tanHalfFov,sx=sy*cv.width/cv.height;
 const mx=Math.sqrt(1+sx*sx),my=Math.sqrt(1+sy*sy);
 function visible(group){
  const x=group[0]-eye[0],y=group[1]-eye[1],z=group[2]-eye[2],r=group[3];
  const d=x*forward[0]+y*forward[1]+z*forward[2];
  return d+r>.0045&&Math.abs(x*right[0]+y*right[1]+z*right[2])<=d*sx+r*mx&&
   Math.abs(x*up[0]+y*up[1]+z*up[2])<=d*sy+r*my
 }
 // Merge adjacent visible runs. Always submit the final sea and sky quads.
 const size=batchLength/stride;
 let start=0;
 for(let i=0;i<batches.length-1;i++){
  if((batches[i][4]&sailingMask)||visible(batches[i]))continue;
  if(start<i)pass.draw((i-start)*size,1,start*size);
  start=i+1
 }
 pass.draw(landscape.length/stride-start*size,1,start*size);
 if(!foliageBuffer)return;
 pass.setVertexBuffer(0,foliageBuffer);
 for(const patch of foliagePatches){
  const dx=patch[0]-eye[0],dz=patch[2]-eye[2],d2=dx*dx+dz*dz;
  if(d2>16||!visible(patch))continue;
  // Thin by whole plants. Truncating arbitrary triangle ranges cut
  // through flowers and shrubs, leaving detached petals at mid-distance.
  const fraction=Math.min(bound(1.3-.22*d2,.25,1),(16-d2)*.05);
  const ends=patch[6];
  const count=ends?Math.round(ends.length*fraction):0;
  const n=ends?(count?ends[count-1]/stride-patch[4]:0):patch[5];
  if(n)pass.draw(n,1,patch[4],4)
 }
}
function bindRelief(){
 reliefImage?.destroy();
 reliefImage=device.createTexture({size:[atlasSize,atlasSize],format:'rg8unorm',usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});
 const bind=program=>device.createBindGroup({layout:program.getBindGroupLayout(0),entries:[
  {binding:0,resource:{buffer:uniform}},{binding:1,resource:reliefImage.createView()},...skyEntries
 ]});
 bindings=bind(pipeline);
 if(aaPipeline)aaBindings=bind(aaPipeline)
}
function paintGPU(time){
 if(!terrainBuffer)terrainBuffer=uploadMesh(landscape);
 if(!pieceBuffer){
  pieceBuffer=uploadMesh(pieces);
  if(reliefImage?.width!==atlasSize)bindRelief();
  device.queue.writeTexture({texture:reliefImage},field,{bytesPerRow:atlasSize*2},[atlasSize,atlasSize])
 }
 sampleWorld(time);
 cameraData.set([cam.sx,cam.sy,cam.yaw,sceneSeconds,cam.panX,cam.panY,Math.sin(cam.pitch),Math.cos(cam.pitch)]);
 cameraData.fill(0,8,16);
 const roam=cam.roam;
 if(roam){
  prepareFoliage();
  cameraData.set([...roam.eye,1,...roam.right,cv.width/cv.height,...roam.up,roam.tanHalfFov,...roam.forward,time],32)
 }else{
  cameraData.set([0,0,0,0,1,0,0,cv.width/cv.height,0,1,0,1,0,0,-1,time],32)
 }
 fireBuffer=streamMesh(fireBuffer,fireMesh);
 playerBuffer=streamMesh(playerBuffer,playerMesh);
 bodyBuffer=streamMesh(bodyBuffer,bodyMesh);
 heldBuffer=streamMesh(heldBuffer,heldMesh);
 if(rollMesh){
  rollBodies.forEach(({x,y,z,r},i)=>cameraData.set([x,y,z,r],8+i*4));
  diceBuffer=streamMesh(diceBuffer,rollMesh)
 }
 device.queue.writeBuffer(uniform,0,cameraData);
 const target=context.getCurrentTexture();
 // A 4x color/depth pair costs ~32 bytes per pixel. Above the budget,
 // retain the native high-density target and rely on CSS downsampling.
 const aa=aaPipeline&&(!roam||(roamLevel===0&&cv.width*cv.height<1750000))&&!touchDisplay.matches&&cv.width*cv.height<=3250000;
 const sampleCount=aa?4:1;
 if(!depthImage||depthImage.width!==cv.width||depthImage.height!==cv.height||depthImage.sampleCount!==sampleCount){
  depthImage?.destroy();aaImage?.destroy();
  const attachment={size:[cv.width,cv.height],sampleCount,usage:GPUTextureUsage.RENDER_ATTACHMENT};
  depthImage=device.createTexture({...attachment,format:'depth24plus'});
  aaImage=aa?device.createTexture({...attachment,format:target.format}):null
 }
 const encoder=device.createCommandEncoder();
 const pass=encoder.beginRenderPass({
  colorAttachments:[{
   view:(aaImage||target).createView(),resolveTarget:aa?target.createView():undefined,
   loadOp:'clear',clearValue:[.01,.04,.06,1],storeOp:aa?'discard':'store'
  }],
  depthStencilAttachment:{view:depthImage.createView(),depthLoadOp:'clear',depthClearValue:1,depthStoreOp:'discard'}
 });
 pass.setPipeline(aa?aaPipeline:pipeline);pass.setBindGroup(0,aa?aaBindings:bindings);
 if(roam)pass.setViewport(0,0,cv.width,cv.height,.15,1);
 pass.setVertexBuffer(0,terrainBuffer);
 // The sky quad is the last six vertices. Skip its fragment cost on the map.
 if(roam)drawRoamLandscape(pass,roam);
 else pass.draw(landscape.length/stride-6);
 if(pieces.length){pass.setVertexBuffer(0,pieceBuffer);pass.draw(pieces.length/stride)}
 if(rollMesh){
  pass.setVertexBuffer(0,diceBuffer);pass.draw(rollMesh.length/stride)
 }
 if(fireMesh?.length){
  pass.setVertexBuffer(0,fireBuffer);pass.draw(fireMesh.length/stride)
 }
 if(playerMesh?.length){
  pass.setVertexBuffer(0,playerBuffer);pass.draw(playerMesh.length/stride,1,0,2)
 }
 if(heldMesh){
  pass.setViewport(0,0,cv.width,cv.height,0,.36);
  pass.setVertexBuffer(0,heldBuffer);pass.draw(heldMesh.length/stride,1,0,3)
 }
 if(bodyMesh?.length){
  pass.setViewport(0,0,cv.width,cv.height,0,.149);
  pass.setVertexBuffer(0,bodyBuffer);pass.draw(bodyMesh.length/stride,1,0,1)
 }
 pass.end();
 glassMode(railGlass?.(encoder,target)===true);
 device.queue.submit([encoder.finish()])
}
// The strategy view stores orthographic depth. Invert the camera only
// inside the small footprint of each player to avoid painting over roofs.
function boardActorShadeFlat(pixels,depth,w,h){
 const cs=Math.cos(cam.yaw),sn=Math.sin(cam.yaw);
 const pitch=Math.sin(cam.pitch),tilt=Math.cos(cam.pitch);
 const sx=2*cam.sx/w,sy=2*cam.sy/h;
 for(let i=actorStart;i<carryStart&&cameraData[i+3]>0;i+=4){
  const x=cameraData[i],y=cameraData[i+1],z=cameraData[i+2],r=1.5*cameraData[i+3];
  const [u,v]=project(x,z,y);
  const cx=u*w/100-.5,cy=v*h/100-.5;
  const footDepth=(cs*z-sn*x)*tilt+y*pitch;
  const left=Math.max(0,Math.floor(cx-r/sx)),right=Math.min(w,Math.ceil(cx+r/sx));
  const top=Math.max(0,Math.floor(cy-r/sy)),bottom=Math.min(h,Math.ceil(cy+r/sy));
  for(let row=top;row<bottom;row++){
   const dy=(row-cy)*sy;
   for(let col=left;col<right;col++){
    const k=row*w+col,d=depth[k]-footDepth;
    if(Math.abs(pitch*d-tilt*dy)>.035)continue;
    const dx=(col-cx)*sx,dz=tilt*d+pitch*dy;
    const coverage=1-(dx*dx+dz*dz)/(r*r);
    if(coverage>0)pixels[k]=0x25190e|((coverage*111)<<24)
   }
  }
 }
}
// Shade the ground under the walkers using the cached inverse depth.
// The world-space test keeps shadows off intervening trees and buildings.
function actorShadeFlat(pixels,depth,w,h){
 const {eye,forward,up,right,tanHalfFov}=cam.roam;
 const focal=h/(2*tanHalfFov);
 for(let i=actorStart;i<carryStart;i+=4){
  const jump=i===actorStart?cam.roam.jumpHeight||0:0;
  const radius=cameraData[i+3]+.11*jump;
  if(!radius)break;
  const x=cameraData[i]-eye[0],y=cameraData[i+1]-eye[1],z=cameraData[i+2]-eye[2];
  const dist=x*forward[0]+y*forward[1]+z*forward[2];
  if(dist<.0045)continue;
  const centreX=w/2+focal*(x*right[0]+z*right[2])/dist;
  const centreY=h/2-focal*(x*up[0]+y*up[1]+z*up[2])/dist;
  const reach=2*focal*radius/dist;
  const left=Math.max(0,Math.floor(centreX-reach)),rightEdge=Math.min(w,Math.ceil(centreX+reach));
  const top=Math.max(0,Math.floor(centreY-reach)),bottom=Math.min(h,Math.ceil(centreY+reach));
  const invR=1/(radius*radius*2.25);
  for(let row=top;row<bottom;row++){
   const v=(h/2-row-.5)/focal;
   for(let col=left;col<rightEdge;col++){
    const j=row*w+col,d=1/depth[j];
    if(!Number.isFinite(d)||Math.abs((forward[1]+up[1]*v)*d-y)>.035)continue;
    const u=(col+.5-w/2)/focal;
    const dx=d*(forward[0]+up[0]*v+right[0]*u)-x,dz=d*(forward[2]+up[2]*v+right[2]*u)-z;
    const coverage=1-(dx*dx+dz*dz)*invR;
    if(coverage>0)pixels[j]=0x25190e|((coverage*111/(1+jump*10))<<24)
   }
  }
 }
}
let lastFlatWorld=-10;
function paintFlat(time){
 sampleWorld(time);
 const w=flat.width,h=flat.height;
 const c=flat.getContext('2d');
 if(!c)return;
 if(!fallbackLayer||fallbackLayer.width!==w||fallbackLayer.height!==h){
  fallbackLayer=document.createElement('canvas');fallbackLayer.width=w;fallbackLayer.height=h;
  fallbackPixels=c.createImageData(w,h);fallbackDepth=new Float32Array(w*h);fallbackDirty=true
 }
 if(fallbackDirty||sceneSeconds-lastFlatWorld>.095){
  lastFlatWorld=sceneSeconds;
  const pixels=new Uint32Array(fallbackPixels.data.buffer);
  pixels.fill(0);
  if(cam.roam){
   // Water is composited under the land. Seed the inverse depth of its
   // horizontal plane to conceal submerged cliffs and dock foundations.
   const {eye,forward,up,tanHalfFov}=cam.roam;
   for(let y=0;y<h;y++){
    const rayY=forward[1]+up[1]*tanHalfFov*(1-(2*y+1)/h);
    fallbackDepth.fill(Math.max(0,rayY/(sea-eye[1])),w*y,w*(y+1))
   }
  }else fallbackDepth.fill(-Infinity);
  raster(landscape,fallbackDepth,w,h,pixels,time,staticShade);
  raster(pieces,fallbackDepth,w,h,pixels,time,pieceShade);
  fallbackLayer.getContext('2d').putImageData(fallbackPixels,0,0);
  fallbackDirty=time<animatedUntil&&!calm.matches
 }
 tideWaterFlat(c,w,h,sceneSeconds,cam,field,atlasRadius);
 c.drawImage(fallbackLayer,0,0);
 tideLightFlat(c,w,h,sceneSeconds,cam);
 if(heldMesh||rollMesh||fireMesh?.length||playerMesh?.length||bodyMesh?.length){
  // Reuse cached world pixels and depth for moving explorers, dice and fire.
  if(!rollLayer||rollLayer.width!==w||rollLayer.height!==h){
   rollLayer=document.createElement('canvas');rollLayer.width=w;rollLayer.height=h;
   rollPixels=c.createImageData(w,h);rollDepth=new Float32Array(w*h)
  }
  const shadows=heldMesh?[...rollBodies,{x:cameraData[carryStart],y:cameraData[carryStart+1],
   z:cameraData[carryStart+2],r:cameraData[carryStart+3]}]:rollBodies;
  if(!cam.roam)for(const {x,y,z,r} of shadows){
   if(r<=0)continue;
   const floor=terrainHeight(x,z),gap=Math.max(0,y-floor);
   const slope=gap/Math.max(.42,cam.sun[1]);
   const [a,b]=project(x-cam.sun[0]*slope,z-cam.sun[2]*slope,floor);
   const size=(r*1.5+.2*gap)*w/(2*cam.sx);
   c.save();
   c.translate(a*w/100,b*h/100);c.scale(1,Math.sin(cam.pitch));
   const shadow=c.createRadialGradient(0,0,size*.25,0,0,size);
   shadow.addColorStop(0,'rgba(18,25,47,'+(.55*r/(r+.25*gap))+')');
   shadow.addColorStop(1,'rgba(18,25,47,0)');
   c.fillStyle=shadow;c.fillRect(-size,-size,2*size,2*size);c.restore()
  }
  rollDepth.set(fallbackDepth);
  const pixels=new Uint32Array(rollPixels.data.buffer);
  pixels.fill(0);
  if(cam.roam)actorShadeFlat(pixels,rollDepth,w,h);
  else if(playerMesh?.length)boardActorShadeFlat(pixels,rollDepth,w,h);
  if(rollMesh)raster(rollMesh,rollDepth,w,h,pixels,time);
  if(fireMesh?.length)raster(fireMesh,rollDepth,w,h,pixels,time);
  if(playerMesh?.length)raster(playerMesh,rollDepth,w,h,pixels,time);
  if(heldMesh){
   rollDepth.fill(-Infinity);
   raster(heldMesh,rollDepth,w,h,pixels,time)
  }
  if(bodyMesh?.length){
   // Drop the world's occlusion buffer for the foreground limbs only.
   rollDepth.fill(-Infinity);
   raster(bodyMesh,rollDepth,w,h,pixels,time)
  }
  rollLayer.getContext('2d').putImageData(rollPixels,0,0);
  c.drawImage(rollLayer,0,0)
 }else if(rollLayer)rollLayer=rollDepth=rollPixels=null
 tideWeatherFlat(c,w,h,sceneSeconds,cam);
}
// Count completed render calls from both camera input and idle animation.
let fpsStart=0,fpsFrames=0,fpsMean=0;
let roamLevel=0,slowWindows=0,fastWindows=0,roamSized=false,resizeRoam=false;
const roamScales=[1,.91,.79,.68,.58];
// A sustained drop first removes 4x multisampling. Reduce only the 3D
// target, keeping the HUD at display density. Recover much more slowly.
function tuneRoam(rate){
 if(!pipeline||calm.matches)return;
 slowWindows=rate<50?slowWindows+1:0;
 fastWindows=rate>57?fastWindows+1:0;
 const next=roamLevel+(slowWindows>=3?1:fastWindows>=24?-1:0);
 if(next<0||next>=roamScales.length||next===roamLevel)return;
 roamLevel=next;resizeRoam=true;
 slowWindows=fastWindows=0
}
function cameraChanged(stamp){
 if(!cam.roam||!roamSized||resizeRoam||!state?.board||!Number.isFinite(stamp)){
  drawBoard(true);return
 }
 // Camera motion changes only the view. State, layout and render target
 // sizes are updated by the game, ResizeObserver and quality transitions.
 if(document.hidden||stamp<=lastPaint)return;
 lastPaint=stamp;
 fallbackDirty=true;
 renderFrame(stamp*.001)
}
function countRoamFrame(now){
 if(!cam.roam||!fpsStart||now-fpsStart>2500){
  fpsStart=cam.roam?now:0;fpsFrames=fpsMean=0;
  return
 }
 fpsFrames++;
 const elapsed=now-fpsStart;
 if(elapsed<500)return;
 const rate=1000*fpsFrames/elapsed;
 tuneRoam(rate);
 fpsMean=fpsMean?fpsMean*.45+rate*.55:rate;
 const output=$('roamFPS');
 if(output)output.textContent=Math.round(fpsMean)+' FPS';
 fpsFrames=0;fpsStart=now
}
function renderFrame(time){
 rollMesh=TideDice.mesh?.(time,state.board)||null;
 rollBodies=rollMesh?TideDice.bodies():[];
 maskDiceOverlays();
 if(pipeline){
  try{paintGPU(time)}catch(error){useFlat(error);return}
 }else paintFlat(time);
 countRoamFrame(performance.now())
}
function nextFrame(stamp){
 frameRequest=0;
 if(!state||document.hidden||!landscape||calm.matches)return;
 const rolling=rollMesh||TideDice.active?.();
 // Canvas keeps the world at 10 Hz, but can composite a walking peer
 // over that cached depth layer at 30 Hz without rerasterizing the island.
 const movingPeer=!pipeline&&(cam.roam?window.TidePlayerTags?.moving:tidePlayerMesh.moving);
 const rate=rolling?(pipeline?60:30):stamp<animatedUntil*1000?60:pipeline?(cam.roam?60:30):movingPeer?30:10;
 // Keep fractional frame time on high-refresh displays. At 144 Hz a
 // fixed three-tick wait would deliver 48 FPS and spuriously lower detail.
 const interval=1000/rate;
 if(!cam.moving&&stamp-lastPaint>=interval-.5){
  if(resizeRoam)drawBoard(true);
  else {
   renderFrame(stamp*.001);
   lastPaint=stamp-lastPaint>=2*interval?stamp:lastPaint+interval
  }
 }
 frameRequest=requestAnimationFrame(nextFrame)
}
function drawBoard(force=false){
 if(!state?.board)return;
 const W=cv.clientWidth,H=cv.clientHeight;
 if(!W||!H)return;
 const oldScene=sceneKey,oldStatic=staticKey;
 rebuildScene(state.board);
 cam.resize(W,H,state.board);
 const mobile=touchDisplay.matches;
 roamSized=!!cam.roam;resizeRoam=false;
 if(!roamSized)roamLevel=slowWindows=fastWindows=0;
 const budget=pipeline?(mobile?1800000:roamSized?2700000:4750000):cam.roam?850000:(mobile?1100000:1750000);
 const density=bound(window.devicePixelRatio||1,pipeline&&!mobile?1.35:1,pipeline?(mobile?1.9:2.5):1.5);
 const maxSide=pipeline?device.limits.maxTextureDimension2D:8192;
 const scale=pipeline&&roamSized?roamScales[roamLevel]:1;
 const ratio=scale*Math.min(density,Math.sqrt(budget/(W*H)),maxSide/W,maxSide/H);
 const target=pipeline?cv:flat;
 const w=Math.max(1,Math.round(W*ratio)),h=Math.max(1,Math.round(H*ratio));
 const resized=target.width!==w||target.height!==h;
 if(resized){target.width=w;target.height=h}
 if(!cam.roam)drawOverlay(state.board);
 if(force||resized||oldScene!==sceneKey||oldStatic!==staticKey||rollMesh||TideDice.active?.()){
  fallbackDirty=true;lastPaint=performance.now();
  renderFrame(lastPaint*.001)
 }
 if(!frameRequest&&!calm.matches&&!document.hidden)frameRequest=requestAnimationFrame(nextFrame)
}
function rendererTitle(label){
 for(const id of ['roamFPS','rendererStatus']){
  const indicator=$(id);
  if(indicator)indicator.title=label
 }
}
async function requestTerrainDevice(gpu){
 // The browser chooses the adapter. Retry its default if the preferred
 // adapter is unavailable or cannot create a device.
 async function open(adapter){
  if(!adapter)throw Error('No WebGPU adapter');
  const device=await adapter.requestDevice();
  if(!device)throw Error('No WebGPU device');
  return {device,adapter}
 }
 try{
  return await open(await gpu.requestAdapter({powerPreference:'high-performance'}))
 }catch{
  return open(await gpu.requestAdapter())
 }
}
function terrainAdapterLabel(device,adapter){
 const details=['vendor','architecture'].map(key=>
  device.adapterInfo?.[key]?.trim()||adapter.info?.[key]?.trim()
 ).filter(Boolean);
 return ['WebGPU',...details].join(' · ')
}
function useFlat(reason){
 if(reason)console.warn('Using Canvas terrain',reason);
 pipeline=null;glassMode(false);
 flat.hidden=false;flat.style.display='block';cv.style.visibility='hidden';
 $('rendererStatus').textContent='Canvas';
 rendererTitle('Canvas');
 drawBoard(true)
}
async function initGPU(){
 if(!navigator.gpu)throw Error('WebGPU unavailable');
 const selected=await requestTerrainDevice(navigator.gpu);
 device=selected.device;
 rendererTitle(terrainAdapterLabel(device,selected.adapter));
 context=cv.getContext('webgpu');
 const format=navigator.gpu.getPreferredCanvasFormat();
 context.configure({device,format,alphaMode:'opaque',
  usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.COPY_SRC});
 const module=device.createShaderModule({code:shaderSource});
 const descriptor={
  layout:'auto',
  vertex:{module,entryPoint:'vs',buffers:[{arrayStride:stride*4,attributes:[
   {shaderLocation:0,offset:0,format:'float32x3'},
   {shaderLocation:1,offset:12,format:'float32x3'},
   {shaderLocation:2,offset:24,format:'float32x4'}
  ]}]},
  fragment:{module,entryPoint:'fs',targets:[{format}]},
  primitive:{topology:'triangle-list'},
  depthStencil:{format:'depth24plus',depthWriteEnabled:true,depthCompare:'less'}
 };
 const ready=await device.createRenderPipelineAsync(descriptor);
 if(!touchDisplay.matches){
  try{
   aaPipeline=await device.createRenderPipelineAsync({...descriptor,multisample:{count:4}})
  }catch{aaPipeline=null}
 }
 uniform=device.createBuffer({size:cameraData.byteLength,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});
 skyEntries=typeof tideNoiseEntries==='function'?tideNoiseEntries(device):[];
 try{railGlass=await createRailGlass(format)}
 catch(error){console.warn('Using CSS sidebar material',error)}
 pipeline=ready;
 device.lost.then(info=>useFlat(info.message));
 device.addEventListener('uncapturederror',event=>{if(pipeline)useFlat(event.error)});
 flat.hidden=true;flat.style.display='none';cv.style.visibility='visible';
 fallbackLayer=fallbackDepth=fallbackPixels=null;
 $('rendererStatus').textContent='';
 drawBoard(true)
}
useFlat();
initGPU().catch(useFlat);
new ResizeObserver(()=>drawBoard(true)).observe(cv);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)drawBoard(true)});
calm.addEventListener('change',()=>drawBoard(true));
glassPreference.addEventListener('change',()=>drawBoard(true));
if($('controlRail'))new ResizeObserver(()=>drawBoard(true)).observe($('controlRail'));
