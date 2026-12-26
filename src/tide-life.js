// Each flock and port is baked once. The vertex tag selects an animated
// body part. The CPU and GPU use the same local pivots and wave phase.
const tideLifeWGSL = `
fn lifeMotion(point:vec3f,fx:vec4f,time:f32)->vec3f{
 let tag=fx.y;
 if(tag<=-26.){
  let wave=dot(fx.zw,vec2f(2.9,-3.7));
  let t=time*1.83+wave;
  let strength=.72+.8*cam.weather.z;
  let roll=.079*strength*sin(t);
  let pitch=.052*strength*sin(t*.77+.84);
  let rel=point-vec3f(fx.z,-.21,fx.w);
  let side=rel.x*cos(roll)-rel.y*sin(roll);
  let height=rel.y*cos(roll)+rel.x*sin(roll);
  let flutter=select(.0,select(.012,.027,tag< -27.),tag< -26.)*strength*sin(t*4.4+point.y*14.);
  return vec3f(fx.z+side+flutter,-.21+.016*strength*sin(t+.95)+height*cos(pitch)-rel.z*sin(pitch),
               fx.w+height*sin(pitch)+rel.z*cos(pitch));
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

function lifeMotion(x,y,z,tag,u,v,time,wind=.4) {
  const {sin,cos}=Math;
  if(tag<=-26) {
    const t=time*1.83+u*2.9-v*3.7, strength=.72+.8*wind;
    const roll=.079*strength*sin(t), pitch=.052*strength*sin(t*.77+.84);
    const side=(x-u)*cos(roll)-(y+.21)*sin(roll);
    const height=(y+.21)*cos(roll)+(x-u)*sin(roll);
    const flutter=(tag < -27 ? .027 : tag < -26 ? .012 : 0)*strength*sin(t*4.4+y*14);
    return [u+side+flutter,-.21+.016*strength*sin(t+.95)+height*cos(pitch)-(z-v)*sin(pitch),
            v+height*sin(pitch)+(z-v)*cos(pitch)];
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
  for(let i=start;i<verts.length;i+=10){
    verts[i+7]=-26;
    verts[i+8]=mx;
    verts[i+9]=mz;
  }
  for(const i of fabric) verts[i+7]=-27;
  verts[verts.length-3]=-28;
}
