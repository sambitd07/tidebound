// One local solar clock drives the sky, shadow rays, terrain, sea and lamps.
// The renderer supplies seconds. No wall-clock, network or game-state dependency.
window.TideLight = (() => {
  const tau = 2*Math.PI, period = 12*60;
  const wrap = x => x-Math.floor(x);
  // Shorter nights, with continuous speed at sunrise, sunset and midnight.
  const phaseAt = u => u+.095*Math.sin(tau*u);
  function ramp(a,b,x) {
    const f = Math.max(0,Math.min(1,(x-a)/(b-a)));
    return f*f*(3-2*f);
  }
  const mix = (a,b,t) => a.map((v,i)=>v+(b[i]-v)*t);

  function sample(phase) {
    const angle=tau*phase, elevation=-Math.cos(angle);
    const daylight=ramp(-.32,.41,elevation);
    const golden=ramp(-.23,.07,elevation)*(1-ramp(.13,.62,elevation));
    const twilight=4*daylight*(1-daylight);
    const dawn=phase<.5;
    // A continuous orbit trades the warm key for a cool moon above the
    // horizon. Keeping y positive lets both use the same terrain shadow ray.
    const x=-Math.sin(angle), z=-.51*elevation;
    const y=.18+.78*Math.sqrt(elevation*elevation+.0016);
    const inv=1/Math.hypot(x,y,z);
    const sun=[x*inv,y*inv,z*inv];
    const fill=mix([.39,.53,.83],[1.01,1.01,1.00],daylight);
    const ambient=mix(fill,dawn ? [1.21,.94,.94] : [1.31,.95,.84],golden);
    const key=mix([.17,.27,.49],[1.02,1.01,1.0],daylight);
    const direct=mix(key,dawn ? [1.78,1.08,.72] : [2.08,1.04,.43],golden);
    return {phase,sun,ambient,direct,daylight,golden,twilight};
  }

  // Start in mid-morning, then sample solely from elapsed scene time.
  const start = .306;
  let lastTime=0, last=sample(phaseAt(start));
  function at(seconds) {
    if(!Number.isFinite(seconds) || seconds===lastTime) return last;
    lastTime=seconds;
    last=sample(phaseAt(wrap(start+seconds/period)));
    return last;
  }
  function uniforms(time) {
    const l=at(time);
    return [...l.sun,l.daylight,...l.ambient,l.golden,...l.direct,l.phase];
  }
  return {at,uniforms,current:()=>last};
})();

function tideSun(time) {
  const light=TideLight.at(time);
  return [...light.sun,light.daylight];
}

// All inputs and results here are linear, before the renderer's highlight rolloff.
// Distant sea converges to the same sky function used for the horizon.
const tideLightWGSL=`
fn litWorld(color:vec3f,p:vec3f,n:vec3f,v:vec3f,kind:f32,time:f32)->vec3f {
 let day=cam.sun.w;
 let gold=cam.ambient.w;
 let shade=cam.weather.y;
 let night=1.-day;
 let grazing=1.-clamp(dot(n,v),0.,1.);
 let overhead=clamp(n.y*.5+.5,0.,1.);
 let envelope=vec3f(.004,.009,.024)*night;
 let dusk=vec3f(.033,.012,.005)*gold;
 var c=color*(1.-.12*shade)+envelope+dusk;
 // A faint sky rim preserves the silhouettes of the pieces at night.
 c+=grazing*grazing*night*vec3f(.016,.028,.048)*overhead;
 // Satin dice and the pale pips' surroundings retain useful contrast.
 if(kind>1.){c*=1.+night*.35;}
 if(cam.walk.w>.5){
   let distanceToEye=length(p-cam.walk.xyz);
   let floorMist=exp(-max(0.,p.y)*1.9);
   let depth=max(0.,distanceToEye-.32);
   let extinction=(.012+.010*gold+.009*shade)*(.6+.4*floorMist);
   let haze=1.-exp(-depth*extinction);
   let horizon=smoothstep(5.,40.,distanceToEye);
   let air=tideAir(-v);
   c=mix(c,air,mix(haze,1.,horizon));
 }else{
   // On the strategy map reserve haze for the far shore. Low sun catches
   // behind the ridges without washing out the centre of the playing area.
   let depth=smoothstep(2.3,8.,-dot(p,v));
   let air=mix(vec3f(.038,.083,.17),vec3f(.42,.63,.68),day);
   let warm=mix(air,vec3f(.87,.46,.22),gold);
   c=mix(c,warm,depth*(.12+.10*gold+.055*shade));
 }
 return max(c,vec3f(0.));
}
`;

// The software path already has terrain relief and diffuse shading. Layer
// dawn/dusk warmth and sky fill over that cache without a per-pixel JS loop.
function tideLightFlat(ctx,w,h,time,camera) {
  const {sun,daylight,golden,phase}=TideLight.at(time);
  const night=1-daylight, cloud=camera?.weather?.[1]??0;
  ctx.save();
  ctx.globalCompositeOperation='multiply';
  const color=[1-.55*night,.99-.40*night-.1*golden,1-.15*night-.28*golden];
  ctx.fillStyle='rgb('+color.map(c=>Math.round(255*c*(1-.07*cloud))).join(',')+')';
  ctx.fillRect(0,0,w,h);
  ctx.globalCompositeOperation='screen';
  if(night>.001){
    ctx.fillStyle='rgba(16,32,62,'+(night*.64)+')';
    ctx.fillRect(0,0,w,h);
  }
  if(golden>.001){
    const yaw=camera?.yaw||0;
    const x=w*(.5+.52*(sun[0]*Math.cos(yaw)+sun[2]*Math.sin(yaw)));
    const light=ctx.createRadialGradient(x,0,0,x,0,Math.hypot(w,h));
    const tint=phase<.5?'225,134,116':'246,153,65';
    light.addColorStop(0,'rgba('+tint+','+(.39*golden)+')');
    light.addColorStop(1,'rgba('+tint+',0)');
    ctx.fillStyle=light;
    ctx.fillRect(0,0,w,h);
  }
  ctx.restore();
}
