// The public portTrip record advances only on an accepted 2:1 or 3:1 trade.
// Each port has its own slot. Repeated trades queue without teleporting a hull.
const TideLife = (() => {
  const trips=new Map(), uniforms=new Float32Array(11*4);
  let room, seq=0;
  function reset() {
    trips.clear();
    uniforms.fill(0);
    room=undefined;
    seq=0;
  }
  function trade(old,s) {
    if(!s || !old || old.code!==s.code) {
      reset();
      room=s?.code;
      seq=s?.portTrip?.seq||0;
      return;
    }
    if(s.code!==room) {reset();room=s.code;}
    const key=s.portTrip;
    if(!key || key.seq<=Math.max(seq,old.portTrip?.seq||0)) return;
    seq=key.seq;
    if(Date.now()-key.at>20000 || globalThis.document?.hidden ||
       globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const port=s.board.ports[key.port];
    if(!port || ![key.give,key.get].every(i=>Number.isInteger(i)&&i>=0&&i<5))return;
    const {point}=portFrame(s.board,port);
    const [x,,z]=point(0,0,0),[a,,b]=point(0,0,1);
    const entry={dx:a-x,dz:b-z,give:key.give,get:key.get};
    const live=trips.get(key.port);
    if(live) live.next=entry;
    else trips.set(key.port,entry);
  }

  const turn=.30, reach=1.02, berth=.37, arc=Math.PI*turn;
  const smooth=x=>{x=Math.min(1,Math.max(0,x));return x*x*(3-2*x);};
  function sample(time,s) {
    uniforms.fill(0);
    if(room!==s?.code || !trips.size) return uniforms;
    if(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      trips.clear();
      return uniforms;
    }
    for(let [id,trip] of trips) {
      trip.start??=time;
      if(time-trip.start>=7){
        if(!trip.next){trips.delete(id);continue;}
        trip=trip.next;
        trips.set(id,trip);
        trip.start=time;
      }
      const t=Math.max(0,(time-trip.start)/7);
      // Two tangent turns in open water. The last few feet are stern first
      // so the boat ends in its original berth, bow pointing out to sea.
      const d=smooth((t-.112)/.655)*(reach*2-berth+2*arc);
      let forward,side,yaw;
      if(d<reach) {
        forward=d;side=yaw=0;
      } else if(d<reach+arc) {
        yaw=(d-reach)/turn;
        forward=reach+turn*Math.sin(yaw);
        side=turn*(1-Math.cos(yaw));
      } else if(d<2*reach-berth+arc) {
        forward=2*reach+arc-d;side=2*turn;yaw=Math.PI;
      } else {
        yaw=Math.PI+(d-2*reach+berth-arc)/turn;
        forward=berth+turn*Math.sin(yaw)-berth*smooth((t-.767)/.11);
        side=turn*(1-Math.cos(yaw));
      }
      const {dx,dz,give,get}=trip;
      // The six hex-edge normals lie at multiples of 60 degrees. Pack the
      // berth bearing and goods into the integer part; retain fractional time.
      const bearing=(Math.round(Math.atan2(dz,dx)*3/Math.PI)+6)%6;
      const packed=1+bearing*25+get*5+give+.5*t;
      uniforms.set([dx*forward-dz*side,dz*forward+dx*side,yaw,packed],id*4);
    }
    return uniforms;
  }
  return {trade,reset,sample};
})();
if(typeof window!=='undefined') window.TideLife=TideLife;
function tideSailUniforms(time,state) {return TideLife.sample(time,state);}

// Each flock and port is baked once. The vertex tag selects an animated
// body part. The CPU and GPU use the same local pivots and wave phase.
const tideLifeWGSL = `
fn lifeMotion(point:vec3f,fx:vec4f,time:f32)->vec3f{
 let tag=fx.y;
 if(tag<=-26.){
  let id=floor((-tag-26.)/20.);
  let part=-tag-26.-20.*id;
  let trip=cam.sails[u32(id)];
  let origin=fx.zw+trip.xy;
  let progress=2.*fract(trip.w);
  let c=cos(trip.z);let s=sin(trip.z);
  let spin=mat2x2f(c,s,-s,c);
  if(part>=3. && trip.w<=0.){return vec3f(fx.z,-.28,fx.w);}
  if(part==3.){
   let wake=smoothstep(.12,.22,progress)*(1.-smoothstep(.64,.76,progress));
   let r=wake*(.96+.045*sin(12.*time+7.*point.x+9.*point.z));
   let pos=origin+r*(spin*(point.xz-fx.zw));
   return vec3f(pos.x,-.205,pos.y);
  }
  var p=point;
  if(part>=4.){
   let info=u32(trip.w)-1u;
   let slot=floor((part-4.)/5.);
   let coming=progress>=.464;
   let good=select(info%5u,(info/5u)%5u,coming);
   if(u32(part-4.)%5u!=good || (coming&&slot>0.)){return vec3f(fx.z,-.28,fx.w);}
   let handoff=select(smoothstep(.413,.464,progress),1.-smoothstep(.464,.509,progress),coming);
   let carry=select(1.-smoothstep(.014*slot,.014*slot+.082,progress),smoothstep(.883,.988,progress),coming);
   let bearing=f32(info/25u)*1.04719755;
   p.x+=carry*(.285*sin(bearing)-.19*cos(bearing));
   p.z-=carry*(.285*cos(bearing)+.19*sin(bearing));
   p.y+=.108*carry+.25*sin(3.141593*carry)-.28*handoff;
  }
  let wave=dot(fx.zw,vec2f(2.9,-3.7));
  let t=time*1.83+wave;
  let strength=.72+.8*cam.weather.z;
  let roll=.079*strength*sin(t);
  let pitch=.052*strength*sin(t*.77+.84);
  let rel=p-vec3f(fx.z,-.21,fx.w);
  let side=rel.x*cos(roll)-rel.y*sin(roll);
  let height=rel.y*cos(roll)+rel.x*sin(roll);
  let flutter=select(0.,select(.012,.027,part==2.),part==1.||part==2.)*strength*sin(t*4.4+p.y*14.);
  let pos=origin+spin*vec2f(side+flutter,height*sin(pitch)+rel.z*cos(pitch));
  return vec3f(pos.x,-.21+.016*strength*sin(t+.95)+height*cos(pitch)-rel.z*sin(pitch),pos.y);
 }
 let phase=floor(fx.w)*.314159;
 let t=time*(.86+.17*cos(phase*3.))+phase;
 let browse=smoothstep(-.56,.52,sin(t));
 let stridePhase=t*3.0+.37;
 let strideWeight=1.-browse;
 var along=.022*sin(t-1.57);
 var up=.003*sin(t*2.)+.005*strideWeight*abs(sin(stridePhase));
 if(tag== -21. || tag== -25.){
  let dip=browse*(.99+.046*sin(t*9.5))+.047*sin(t*2.);
  let d=fract(fx.w)-.25;
  let y=point.y-.196;
  along+=d*(cos(dip)-1.)+y*sin(dip);
  up+=y*(cos(dip)-1.)-d*sin(dip);
  if(tag== -25.){up+=.009*sin(t*13.)*pow(max(0.,cos(t*2.)),8.);}
 }else if(tag== -22. || tag== -23.){
  let ankle=clamp((.174-point.y)/.073,0.,1.);
  let leg=select(-1.,1.,tag== -22.);
  along+=ankle*leg*.021*strideWeight*cos(stridePhase);
  up=up*(1.-ankle)+ankle*.017*strideWeight*max(0.,leg*sin(stridePhase));
 }else if(tag== -24.){up+=.008*sin(t*7.);}
 return point+vec3f(cos(fx.z)*along,up,sin(fx.z)*along);
}
`;

function lifeMotion(x,y,z,tag,u,v,time,wind=.4,sails) {
  const {sin,cos}=Math;
  if(tag<=-26) {
    const id=Math.floor((-tag-26)/20), part=-tag-26-20*id, offset=id*4;
    const packed=sails?.[offset+3]||0, progress=2*(packed%1);
    const yaw=sails?.[offset+2]||0, c=cos(yaw),s=sin(yaw);
    const px=u+(sails?.[offset]||0),pz=v+(sails?.[offset+1]||0);
    const smooth=n=>{n=Math.min(1,Math.max(0,n));return n*n*(3-2*n);};
    if(part>=3&&!packed)return [u,-.28,v];
    if(part===3) {
      const wake=smooth((progress-.12)/.10)*(1-smooth((progress-.64)/.12));
      const r=wake*(.96+.045*sin(12*time+7*x+9*z));
      return [px+r*((x-u)*c-(z-v)*s),-.205,pz+r*((x-u)*s+(z-v)*c)];
    }
    if(part>=4) {
      const info=Math.floor(packed)-1, slot=Math.floor((part-4)/5);
      const coming=progress>=.464;
      const type=coming?Math.floor(info/5)%5:info%5;
      if((part-4)%5!==type || (coming&&slot>0))return [u,-.28,v];
      const handoff=coming?1-smooth((progress-.464)/.045):smooth((progress-.413)/.051);
      const carry=coming?smooth((progress-.883)/.105):1-smooth((progress-slot*.014)/.082);
      const bearing=Math.floor(info/25)*Math.PI/3;
      x+=carry*(.285*sin(bearing)-.19*cos(bearing));
      z-=carry*(.285*cos(bearing)+.19*sin(bearing));
      y+=.108*carry+.25*sin(Math.PI*carry)-.28*handoff;
    }
    const t=time*1.83+u*2.9-v*3.7, strength=.72+.8*wind;
    const roll=.079*strength*sin(t), pitch=.052*strength*sin(t*.77+.84);
    const side=(x-u)*cos(roll)-(y+.21)*sin(roll);
    const height=(y+.21)*cos(roll)+(x-u)*sin(roll);
    const flutter=(part===2?.027:part===1?.012:0)*strength*sin(t*4.4+y*14);
    const a=side+flutter,b=height*sin(pitch)+(z-v)*cos(pitch);
    return [px+a*c-b*s,-.21+.016*strength*sin(t+.95)+height*cos(pitch)-(z-v)*sin(pitch),
            pz+a*s+b*c];
  }
  const phase=Math.floor(v)*.314159,t=time*(.86+.17*cos(phase*3))+phase;
  const r=Math.min(1,Math.max(0,(sin(t)+.56)/1.08)), browse=r*r*(3-2*r);
  const step=t*3+.37, weight=1-browse;
  let along=.022*sin(t-1.57),up=.003*sin(t*2)+.005*weight*Math.abs(sin(step));
  if(tag===-21 || tag===-25) {
    const dip=browse*(.99+.046*sin(t*9.5))+.047*sin(t*2);
    const d=v-Math.floor(v)-.25;
    along+=d*(cos(dip)-1)+(y-.196)*sin(dip);
    up+=(y-.196)*(cos(dip)-1)-d*sin(dip);
    if(tag===-25)up+=.009*sin(t*13)*Math.pow(Math.max(0,cos(t*2)),8);
  }else if(tag===-22 || tag===-23) {
    const ankle=Math.min(1,Math.max(0,(.174-y)/.073)),leg=tag===-22?1:-1;
    along+=ankle*leg*.021*weight*cos(step);
    up=up*(1-ankle)+ankle*.017*weight*Math.max(0,leg*sin(step));
  }else if(tag===-24)up+=.008*sin(t*7);
  return [x+cos(u)*along,y+up,z+sin(u)*along];
}

// Forward is local +u. Store the neck lever arm in the fractional part
// of the phase channel to rotate the muzzle without stretching the face.
function grazingSheep(x,z,ground,a,scale=1,seedValue=0) {
  const c=Math.cos(a),s=Math.sin(a);
  const seed=Math.floor(Math.abs(Math.sin(x*43.8+z*91.2+a+seedValue)*287.6))%20;
  const p=(u,y,v)=>[x+scale*(u*c-v*s),ground+(y-.101)*scale,z+scale*(u*s+v*c)];
  const fleece=seed%4===0?'#e9dbbd':'#fff8e8',face='#42342e',hoof='#2a2224';
  let first=verts.length;
  function group(tag){
    for(let i=first;i<verts.length;i+=10) {
      verts[i+7]=tag;
      verts[i+8]=a;
      verts[i+9]=seed+.25+(verts[i]-x)*c+(verts[i+2]-z)*s-.044;
    }
    first=verts.length;
  }
  function puff(u,y,v,w,h,d,color,n=6){
    const top=p(u,y+h,v),bottom=p(u,y-h,v);
    const ring=Array.from({length:n},(_,i)=>p(u+w*Math.cos(i*2*Math.PI/n),y,v+d*Math.sin(i*2*Math.PI/n)));
    for(let i=0;i<n;i++){
      const next=ring[(i+1)%n];
      tri(top,ring[i],next,color);
      tri(bottom,next,ring[i],color,.88);
    }
  }
  for(const u of [-.054,.054]) for(const v of [-.032,.032]) {
    const [X,,Z]=p(u,0,v);
    prism(X,Z,.012*scale,ground-.002,.024,hoof,4,.010*scale);
    prism(X,Z,.010*scale,ground+.022,.052,face,4,.015*scale);
    group(u*v>0?-22:-23);
  }
  // A scalloped saddle of wool over a broad, closed belly.
  const ring=(r,y)=>Array.from({length:10},(_,i)=>{
    const angle=i*Math.PI/5;
    return p(-.008+.092*r*Math.cos(angle),y+(i%2)*.006,.066*r*Math.sin(angle));
  });
  const lo=ring(.72,.145),mid=ring(1,.194),hi=ring(.75,.23);
  for(let i=0;i<10;i++) {
    const j=(i+1)%10;
    tri(lo[i],lo[j],p(-.01,.141,0),'#cdbfa6');
    quad(lo[i],lo[j],mid[j],mid[i],'#e2d7bd');
    quad(mid[i],mid[j],hi[j],hi[i],fleece,i%2 ? .96 : 1);
    tri(hi[i],hi[j],p(-.012,.25,0),fleece);
  }
  group(-20);
  puff(-.098,.179,0,.018,.026,.019,fleece,5);
  group(-24);
  puff(.094,.21,0,.051,.046,.043,face,8);
  puff(.126,.192,0,.023,.021,.03,'#624940');
  puff(.087,.243,0,.035,.019,.034,fleece);
  const earTips=[];
  for(const side of [-1,1]) {
    const q=(u,y,v)=>p(u,y,side*v);
    tri(q(.106,.22,.038),q(.124,.221,.024),q(.114,.208,.036),'#fbebcb');
    tri(q(.109,.218,.038),q(.121,.219,.029),q(.114,.211,.036),'#191819');
    tri(q(.142,.198,.008),q(.147,.196,.006),q(.143,.194,.016),hoof);
    tri(q(.079,.218,.022),q(.101,.23,.029),q(.063,.221,.067),face);
    earTips.push(verts.length-10);
    tri(q(.081,.218,.029),q(.091,.225,.035),q(.068,.221,.062),'#bc8073');
    earTips.push(verts.length-10);
  }
  group(-21);
  for(const tip of earTips) verts[tip+7]=-25;
}

// Local +v points out to sea. A deep keel keeps the hull seated on the
// water as its rails rock, and the rigging follows the same rigid transform.
function rockingBoat(board,port) {
  const {point}=portFrame(board,port);
  const start=verts.length;
  const boat=(u,y,v)=>point(.285+u,y,.775+v);
  const [mx,,mz]=boat(0,0,0);
  const oak='#75402b',trim='#e3b672',rope='#43382c',ivory='#fff2d5';
  const color=['#24765e','#c35031','#e5a639','#8eaf50','#63799d'][port.kind]||'#256d90';
  const shape=[[-.055,-.19],[.055,-.19],[.084,-.065],[.078,.071],[.049,.157],[0,.222],[-.049,.157],[-.078,.071],[-.084,-.065]];
  const ring=(w,d,y)=>shape.map(([u,v])=>boat(u*w,y+Math.max(0,Math.abs(v)-.115)*.21,v*d));
  const keel=ring(.39,.71,-.286),lower=ring(.8,.9,-.191),stripe=ring(.93,.97,-.144),
        rail=ring(1,1,-.114),lip=ring(1.02,1,-.099);
  for(let i=0;i<shape.length;i++){
    const j=(i+1)%shape.length;
    quad(keel[i],keel[j],lower[j],lower[i],oak);
    quad(lower[i],lower[j],stripe[j],stripe[i],color);
    quad(stripe[i],stripe[j],rail[j],rail[i],oak);
    quad(rail[i],rail[j],lip[j],lip[i],trim);
    tri(lip[i],lip[j],boat(0,-.119,0),'#ab7342');
  }
  for(const v of [-.132,-.073,.064]){
    quad(boat(-.071,-.093,v),boat(.071,-.093,v),boat(.071,-.093,v+.019),boat(-.071,-.093,v+.019),trim);
  }
  prism(mx,mz,.01,-.12,.446,oak,6,.006);
  const fabric=[];
  for(const side of [-1,1]){
    const high=side>0 ? .174 : .245, clew=side*.161;
    const sail=side>0?color:ivory;
    const top=boat(.002,high,0),foot=boat(.002,-.053,0),tip=boat(.01,-.036,clew);
    const crest=boat(.048,.037,clew*.32),belly=boat(.043,-.032,clew*.48);
    // Fixed corners preserve tension while the two interior points billow.
    const patch=(a,b,c,tint,light)=>{
      const i=verts.length;
      tri(a,b,c,tint,light);
      [a,b,c].forEach((pt,k)=>{if(pt===crest || pt===belly) fabric.push(i+10*k)});
    };
    patch(top,foot,crest,sail,1);
    patch(foot,belly,crest,sail,.93);
    patch(crest,belly,tip,sail,.89);
    patch(top,crest,tip,sail,.97);
    quad(boat(0,.256,0),boat(.003,.256,0),boat(.003,-.081,side*.191),boat(0,-.081,side*.191),rope);
  }
  tri(boat(0,.317,0),boat(0,.258,0),boat(.015,.29,-.123),color);
  // Each port owns 20 tags: hull, fabric, pennant, wake and up to three
  // cargo slots with five material variants. Unused geometry folds to a point.
  const index=Math.max(0,board.ports?.indexOf(port)??0), base=-26-20*index;
  function tag(from,part){
    for(let i=from;i<verts.length;i+=10){
      verts[i+7]=base-part;
      verts[i+8]=mx;
      verts[i+9]=mz;
    }
  }
  tag(start,0);
  for(const i of fabric) verts[i+7]=base-1;
  verts[verts.length-3]=base-2;
  const wake=verts.length;
  for(const side of [-1,1]){
    const sea=(u,v)=>boat(side*u,-.265,v);
    quad(sea(.070,.104),sea(.087,.064),sea(.163,-.26),sea(.135,-.245),'#b4ece2');
    tri(sea(.135,-.245),sea(.162,-.25),sea(.213,-.493),'#fffce4');
    tri(sea(.096,-.242),sea(.119,-.286),sea(.155,-.56),'#98ddd9');
    for(let i=0;i<4;i++) {
      const u=.052+i*.017,v=-.215-i*.083;
      tri(sea(u,v),sea(u+.027,v-.043),sea(u-.005,v-.062),i%2?'#a4e6dd':'#f8ffea');
    }
  }
  tag(wake,3);
  const loads=['#bd7f42','#d65d33','#edb736','#f8f1d6','#7897a9'];
  loads.forEach((tint,good)=>{
    for(let slot=0;slot<(port.kind===-1?3:2);slot++){
      const from=verts.length;
      const box=(u,y,v)=>boat(u+(slot===2?0:slot===1?.034:-.034),y-.09+(slot===2?.064:0),v-.116);
      const corners=[[-.032,-.042],[.032,-.042],[.032,.042],[-.032,.042]];
      const lo=corners.map(([a,b])=>box(a,0,b)), hi=corners.map(([a,b])=>box(a,.064,b));
      for(let i=0;i<4;i++){
        const j=(i+1)%4;
        quad(lo[i],lo[j],hi[j],hi[i],tint,i%2?.83:.95);
      }
      quad(...hi,tint,1.18);
      quad(box(-.008,.065,-.042),box(.008,.065,-.042),box(.008,.065,.042),box(-.008,.065,.042),'#5b422e');
      tag(from,4+slot*5+good);
    }
  });
}
