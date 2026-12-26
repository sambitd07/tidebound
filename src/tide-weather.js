// Cosmetic, local weather. Renderer owns time, visibility and frame scheduling.
// cam.weather = (reserved, cloud cover, wind, reserved), all normalized.
const TideWeather = (() => {
  const calm = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  const profiles = {
    clear:  [.10, .18],
    breezy: [.31, .68],
    cloudy: [.78, .46],
    mist:   [.91, .07],
  };
  // Each page gets its own sequence. Replaying a frame or switching renderers
  // uses the same fronts, regardless of how many frames the machine rendered.
  const seed = Math.floor(Math.random()*4294967296);
  let cursor = seed;
  function random() {
    cursor = (Math.imul(cursor,1664525)+1013904223) >>> 0;
    return cursor/4294967296;
  }
  // Each row lists a minimum and maximum stay, then cumulative probabilities
  // for the next front.
  const fronts = {
    clear:  [23,50, [.55,'breezy'], [.86,'cloudy'], [1,'mist']],
    breezy: [14,35, [.37,'clear'], [.92,'cloudy'], [1,'mist']],
    cloudy: [13,32, [.40,'breezy'], [.77,'clear'], [1,'mist']],
    mist:   [11,25, [.50,'clear'], [.75,'breezy'], [1,'cloudy']],
  };
  function nextFront(from,begin) {
    const [low,high,...choices] = fronts[from];
    const choice = random();
    const to = choices.find(([threshold])=>choice<threshold)[1];
    const fade = begin+low+(high-low)*random();
    const duration = 14+random()*12;
    return {from,begin,to,fade,end:fade+duration};
  }
  let current = nextFront('clear',0);
  function at(time) {
    const t = calm?.matches || !Number.isFinite(time) ? 0 : Math.max(0,time);
    // A long-suspended tab need not replay days of unseen weather.
    if (t < current.begin || t-current.end > 86400) {
      const day = Math.floor(t/86400);
      cursor = (seed + day) >>> 0;
      current = nextFront('clear',day*86400);
    }
    while (t >= current.end && current.end > current.begin)
      current = nextFront(current.to,current.end);
    const {from,to,fade,end} = current;
    const u = end > fade ? Math.max(0,(t-fade)/(end-fade)) : 0;
    return {from,to,t,fraction:u*u*(3-2*u)};
  }
  function sample(time) {
    const {from,to,t,fraction} = at(time);
    const a = profiles[from], b = profiles[to];
    const cloud = a[0]+(b[0]-a[0])*fraction;
    const baseWind = a[1]+(b[1]-a[1])*fraction;
    const gust = Math.sin(t*.58)*.055 + Math.sin(t*1.17)*.025;
    const wind = baseWind * (1+gust);
    return [0,cloud,wind,0];
  }
  function label(time) {
    const {from,to,fraction} = at(time);
    return fraction > .5 ? to : from;
  }
  return {sample,label};
})();
const tideWeather = TideWeather.sample;
const tideWeatherLabel = TideWeather.label;

const tideWeatherWGSL = /* wgsl */ `
fn weatherColor(color:vec3f,uv:vec2f,time:f32)->vec3f {
  let cloud = cam.weather.y;
  let wind = cam.weather.z;
  let mist = smoothstep(.62,.88,cloud)*(1.-smoothstep(.15,.38,wind));
  if (mist < .002) {return color;}
  let daylight = cam.sun.w;
  let haze = mix(vec3f(.041,.076,.099),vec3f(.57,.65,.63),daylight);
  var far = .28 + .63*(1.-uv.y);
  if (cam.walk.w > .5) {
    let elevation = cam.forward.y + cam.up.y*(1.-2.*uv.y)*cam.up.w;
    far = .2 + .8*(1.-smoothstep(.0,.5,abs(elevation)));
  }
  return mix(color,haze,far*.42*mist);
}
`;


// Keep Canvas mist aligned with the horizon in both camera modes.
function tideWeatherFlat(ctx,w,h,time,cam) {
  const [,cloud,wind] = cam.weather || tideWeather(time);
  const ramp = (a,b,x) => {
    const t = Math.min(1,Math.max(0,(x-a)/(b-a)));
    return t*t*(3-2*t);
  };
  const mist = ramp(.62,.88,cloud)*(1-ramp(.15,.38,wind));
  if (mist < .002 || !w || !h) return;
  const daylight = cam.sun?.[3] ?? (typeof TideLight !== 'undefined' ? TideLight.at(time).daylight : 1);
  const fog = [.041,.076,.099].map((v,i) => Math.round(255*Math.sqrt(v+([.57,.65,.63][i]-v)*daylight)));
  ctx.save();
  ctx.setTransform(1,0,0,1,0,0);
  ctx.globalCompositeOperation = 'source-over';
  const haze = ctx.createLinearGradient(0,0,0,h);
  const r = cam.roam;
  for (let i=0;i<=12;i++) {
    const u = i/12;
    const far = r ? .2+.8*(1-ramp(0,.5,Math.abs(r.forward[1]+r.up[1]*(1-2*u)*r.tanHalfFov))) : .28+.63*(1-u);
    haze.addColorStop(u,'rgba('+fog.join(',')+','+(far*.42*mist)+')');
  }
  ctx.fillStyle=haze;
  ctx.fillRect(0,0,w,h);
  ctx.restore();
}
