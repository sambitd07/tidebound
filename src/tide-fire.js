// Local lamp positions share the building model's scaled stone plinth.
// The mesh and fragment shader use the same gust clock, including in walk mode.
const tideFireWGSL = `
fn fireGlow(p:vec3f,time:f32)->vec3f{
 let dusk=1.-smoothstep(.1,.66,cam.sun.w);
 if(dusk<=.001 || cam.lights[0].w<=0.){return vec3f(0.);}
 var light=vec3f(0.);
 for(var i=0u;i<54u;i++){
  let site=cam.lights[i];
  if(site.w<=0.){break;}
  let q=p-site.xyz;
  if(dot(q,q)>.85){continue;}
  let tower=site.w>1.5;
  let d=q-vec3f(.078,.201,select(.179,.156,tower));
  let t=time+site.x*8.1+site.z*3.7;
  let pulse=1.+.089*sin(t*13.)+.053*sin(t*28.3)+.115*sin(t*4.2);
  let r=dot(d,d);
  // A small hot core, surrounded by a falloff across the plinth and roads.
  let flux=(1.-smoothstep(.05,.42,r))/(1.+48.*r);
  light+=vec3f(.49,.151,.024)*(flux*dusk*pulse);
  if(tower){
   let beacon=q-vec3f(.126,.46,-.066);
   let dist=dot(beacon,beacon);
   light+=vec3f(.48,.22,.046)*(1.-smoothstep(.004,.085,dist))/(1.+105.*dist);
  }
 }
 return light*dusk;
}
`;

const tideFireMesh=(()=>{
 // Up to nine buildings per seat, with fewer than 150 triangles per hearth.
 const vertices=new Float32Array(54*150*30);
 const {sin,cos,PI}=Math;
 const step=t=>t*t*(3-2*t);
 const fract=x=>x-Math.floor(x);
 const unit=x=>Math.min(1,Math.max(0,x));
 const circle=(n,angle=0)=>Array.from({length:n},(_,i)=>[
   cos(2*PI*i/n+angle),sin(2*PI*i/n+angle)
 ]);
 const flameRing=circle(5),lampRing=circle(8,-PI/6);
 let cursor,ox,oz,kind;
 // Positions are site-relative, in renderer world units. RGB is sRGB.
 function vertex(point){
   const i=cursor;
   vertices[i]=ox+point[0];vertices[i+1]=point[1];vertices[i+2]=oz+point[2];
   vertices[i+3]=point[3];vertices[i+4]=point[4];vertices[i+5]=point[5];
   vertices[i+6]=kind;
   cursor+=10;
 }
 function triangle(a,b,c){vertex(a);vertex(b);vertex(c)}
 function quad(a,b,c,d){triangle(a,b,c);triangle(a,c,d)}
 function windows(city,brightness){
   const u=city?-.065:0,w=city?.035:0,rx=city?.087:.125;
   // Match the glowing panes to the inset frames in building().
   const pane=(x,y,z)=>[x*1.2,.1+(y-.1)*1.2,z*1.2,brightness,.77*brightness,.33*brightness];
   for(const sign of [-1,1]){
     const x=u+sign*(rx+.009);
     for(const dz of [-.056,.048]){
       const z=w+dz;
       quad(pane(x,.276,z-.011),pane(x,.305,z-.011),pane(x,.305,z+.011),pane(x,.276,z+.011));
     }
     const z=w+sign*((city?.105:.102)+.006),eave=city?.38:.352;
     quad(pane(u-.013,eave+.008,z),pane(u+.013,eave+.008,z),
          pane(u+.013,eave+.031,z),pane(u-.013,eave+.031,z));
   }
   if(city){
     const glass=(i,h)=>pane(.105+.073*lampRing[i][0],h,-.055+.073*lampRing[i][1]);
     for(let i=0;i<8;i++){
       const j=(i+1)%8;
       quad(glass(i,.447),glass(i,.52),glass(j,.52),glass(j,.447));
     }
   }
 }
 function log(x,z,angle){
   const c=cos(angle),s=sin(angle);
   const beam=(a,b,h,v)=>[x+a*c-b*s,h,z+a*s+b*c,v,v*.48,v*.23];
   const a=beam(-.043,-.009,.244,.19),b=beam(-.043,.009,.244,.19);
   const c1=beam(.032,-.009,.255,.33),d=beam(.032,.009,.255,.33);
   const e=beam(-.043,0,.26,.38),f=beam(.032,0,.271,.6);
   quad(a,c1,f,e);quad(b,d,f,e);
   triangle(a,b,e);triangle(c1,d,f);
 }
 function tongue(x,z,r,h,t,lean,heat){
   // The narrow tip follows the broader base with a phase lag.
   const sway=.009*sin(t*7.8);
   const base=[],mid=[];
   for(const [u,v] of flameRing){
     base.push([x+u*r,.252,z+v*r,heat,.93*heat,.53*heat]);
     mid.push([x+sway+lean*.24+u*r*.73,.252+h*.42,z+v*r*.72,heat,.56*heat,.092*heat]);
   }
   const tip=[x+lean+.011*sin(t*7.8-1.3),.252+h,z+.009*sin(t*5.1),heat*.97,.235*heat,.044*heat];
   for(let i=0;i<5;i++){
     const j=(i+1)%5;
     quad(base[i],base[j],mid[j],mid[i]);triangle(mid[i],mid[j],tip);
   }
 }
 function sparks(x,z,t,wind,heat){
   for(let i=0;i<5;i++){
     const a=fract(t*(.84+i*.084)+i*.413),v=t*4+i*7.21;
     const width=.0031*sin(a*PI)*heat;
     const X=x+.025*sin(v)+wind*a*a*.092, Z=z+.022*cos(v*.9);
     const Y=.288+a*(.135+.018*i);
     const pt=(dx,dy,dz)=>[X+dx,Y+dy,Z+dz,heat,(.94-.58*a)*heat,.14*heat];
     const top=pt(width*wind,3*width,0),low=pt(0,-width,0);
     triangle(pt(width,0,0),pt(-width,0,0),top);
     triangle(pt(0,0,width),pt(0,0,-width),low);
     triangle(pt(0,0,width),pt(0,0,-width),top);
   }
 }
 // Small embers shed from the flame, cooling along the wind instead of
 // drawing translucent clouds into the opaque scene depth buffer.
 function embers(x,y,z,t,wind,heat){
   for(let i=0;i<6;i++){
     const a=fract(t*(.65+.028*i)+.377*i),phase=t*2.1+i*3.45;
     const r=.00155*sin(PI*a)*heat;
     const X=x+wind*a*a*.145+.029*sin(phase+a*4);
     const Z=z+.022*cos(phase*.67+a*3);
     const Y=y+a*(.13+.013*i);
     const ring=(u,h,v)=>[X+u*r,Y+h*r,Z+v*r,heat*(1-.43*a),heat*(.72-.54*a),.072];
     const tip=ring(wind,3,0),tail=ring(-wind,-1.6,0);
     quad(tip,ring(1,0,0),tail,ring(-1,0,0));
     quad(tip,ring(0,0,1),tail,ring(0,0,-1));
   }
 }
 return function tideFireMesh(time,state,cam){
   const dusk=step(unit((.66-(cam.sun?.[3]??1))/.56));
   if(dusk<.001||!state?.sites)return null;
   const wind=Math.max(-1,Math.min(1,cam.weather?.[2]??0));
   const strength=Math.sqrt(dusk);
   cursor=0;
   let count=0;
   for(const id in state.sites){
     if(count++>=54)break;
     const site=state.sites[id],v=state.board.vertices[id];
     ox=v.x;oz=v.y;
     const city=site.level===2,x=.078,z=city?.156:.179,t=time+ox*8.1+oz*3.7;
     const pulse=1+.089*sin(t*13)+.053*sin(t*28.3)+.115*sin(t*4.2);
     kind=2;
     windows(city,.55+dusk*(.414+.027*sin(t*3.5)));
     if(dusk<.02)continue;
     log(x,z,.58);log(x,z,2.46);
     const heat=.54+.46*strength;
     const h=.119*pulse*strength;
     const lean=(wind*.031+.009*sin(t*4.11))*dusk;
     tongue(x,z,.031,h,t,lean,heat);
     tongue(x-.019,z+.01,.016,h*(.58+.19*cos(t*7)),t+.7,lean-.009,heat);
     tongue(x+.02,z-.008,.015,h*(.57+.2*sin(t*5)),t-.4,lean+.008,heat);
     sparks(x,z,t,wind,heat);
     embers(x,.25+h*.75,z,t,wind,heat);

   }
   return cursor?vertices.subarray(0,cursor):null;
 }
})();
