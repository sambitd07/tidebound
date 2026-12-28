// A shared 64 KiB noise tile replaces the four procedural hashes at each
// octave of the cloud, caustic and wave fields. Upload once per GPU device.
function tideNoiseEntries(device) {
 const side=256, texels=new Uint8Array(side*side);
 const fract=x=>x-Math.floor(x);
 for(let i=0;i<texels.length;i++){
  const x=(i&255)-128,y=(i>>>8)-128;
  const a=fract(x*.1031),b=fract(y*.1030),c=fract(x*.0973);
  const d=a*(b+33.33)+b*(c+33.33)+c*(a+33.33);
  texels[i]=Math.round(255*fract((a+b+2*d)*(c+d)));
 }
 const texture=device.createTexture({size:[side,side],format:'r8unorm',
  usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});
 device.queue.writeTexture({texture},texels,{bytesPerRow:side},[side,side]);
 const sampler=device.createSampler({addressModeU:'repeat',addressModeV:'repeat',
  minFilter:'linear',magFilter:'linear'});
 return [{binding:2,resource:texture.createView()},{binding:3,resource:sampler}];
}

// Shared sky radiance for the background, sea reflections and aerial haze.
// Colours stay linear until the renderer applies its final display transform.
const tideSkyWGSL = `
@group(0) @binding(2) var skyNoise:texture_2d<f32>;
@group(0) @binding(3) var skySampler:sampler;

fn tideNoise(q:vec2f)->f32 {
 // Hermite smooth each cell, leaving bilinear interpolation to the sampler.
 let f=fract(q);
 let uv=(floor(q)+f*f*(vec2f(3.)-2.*f)+vec2f(128.5))/256.;
 return textureSampleLevel(skyNoise,skySampler,uv,0.).r;
}

fn tideAir(ray:vec3f)->vec3f {
 let day=cam.sun.w;
 let dusk=cam.ambient.w;
 let up=clamp(ray.y,0.,1.);
 let forward=clamp(dot(ray,cam.sun.xyz),0.,1.);
 let edge=exp(-up*5.);
 let overhead=mix(vec3f(.003,.008,.032),vec3f(.034,.213,.57),day);
 var horizon=mix(vec3f(.034,.083,.147),vec3f(.56,.80,.95),day);
 horizon=mix(horizon,vec3f(.92,.29,.11)*(.56+.68*forward),dusk);
 var air=mix(overhead,horizon,edge);
 air+=vec3f(.48,.20,.28)*dusk*up*exp(-up*3.3);
 air+=mix(vec3f(.037,.067,.13),vec3f(.53,.44,.23),day)*pow(forward,12.);
 return air;
}

// Stereographic projection keeps constellations continuous across azimuth zero.
fn tideStars(ray:vec3f,time:f32)->vec3f {
 let uv=ray.xz/(1.+max(0.,ray.y))*117.;
 let cell=floor(uv);
 let chance=hash2(cell);
 if(chance<=.955){return vec3f(0.);}
 let delta=fract(uv)-vec2f(.14)-.72*vec2f(hash2(cell+vec2f(22.,57.)),hash2(cell-vec2f(11.,31.)));
 let light=1.-smoothstep(.01,.07+.045*chance,length(delta));
 let pulse=.8+.2*sin(time*1.2+chance*320.);
 return mix(vec3f(.43,.63,1.),vec3f(1.,.87,.64),fract(chance*91.))*light*pulse*smoothstep(.955,1.,chance);
}

// Reflected sky and deep water meet at the geometric horizon. Extend the
// same colour past the finite plane so its outer edges never pop into view.
fn tideHorizon(ray:vec3f)->vec3f {
 let deep=mix(vec3f(.006,.019,.047),vec3f(.017,.198,.275),cam.sun.w);
 return mix(tideAir(ray),deep,.39*smoothstep(0.,.002,-ray.y));
}

fn skyColor(ray:vec3f,time:f32)->vec3f {
 if(ray.y<0.){return tideHorizon(ray);}
 let day=cam.sun.w;
 let gold=cam.ambient.w;
 let sunDir=cam.sun.xyz;
 let spread=length(ray-sunDir);
 let visible=smoothstep(.01,.16,ray.y);
 var sky=tideAir(ray);
 if(day<.75){ sky+=tideStars(ray,time)*(1.-smoothstep(.02,.75,day))*visible; }
 // The same moving light illuminates the terrain and the cloud edges.
 let daylight=smoothstep(.35,.65,day);
 let disk=mix(.029,.023,daylight);
 let diskMask=1.-smoothstep(disk-.0015,disk+.0015,spread);
 var emission=mix(vec3f(.81,.90,1.),vec3f(1.,.94,.73),daylight);
 if(spread<.032 && daylight<1.){
  let maria=tideNoise((ray.xz+ray.y*vec2f(.73,-.67))*155.);
  emission*=mix(.56+.49*maria,1.,daylight);
 }
 sky+=emission*(diskMask*(.95+daylight)+(.19+.47*daylight)*exp(-spread*12.));
 // A high veil moves slowly behind a lower deck of individual cumulus.
 // World-space coordinates give the lower clouds more parallax when walking.
 if(ray.y<=.006){return sky;}
 let coverage=cam.weather.y;
 let wind=cam.weather.z;
 let breeze=time*.018+wind*.084*sin(time*.66);
 let drift=vec2f(-1.,.34)*breeze;
 let look=ray.xz/(ray.y+.125);
 let high=look*vec2f(3.3,4.7)+cam.walk.xz*.061+drift*.39;
 let cirrus=tideNoise(high)*.64+tideNoise(high*2.6)*.36;
 let vapor=mix(vec3f(.049,.083,.147),vec3f(.89,.92,.99),day);
 sky=mix(sky,vapor,.11*visible*smoothstep(.49,.86,cirrus));
 let base=cam.walk.xz*.17+look*max(.31,1.79-.17*cam.walk.y)+drift;
 let lift=look*(.036+.23*smoothstep(.09,.61,ray.y));
 let detail=tideNoise(base*32.+drift*.3)*.086+tideNoise(base*75.-drift*.8)*.038-.062;
 let threshold=.71-.385*coverage;
 let lightDir=sunDir.xz*(.31-.08*sunDir.y);
 let fringe=pow(max(0.,dot(ray,sunDir)),9.);
 let tint=mix(vec3f(.61,.74,1.),vec3f(1.,.96,.84),day);
 let shadowTone=mix(mix(vec3f(.009,.017,.049),vec3f(.156,.238,.397),day),vec3f(.184,.076,.145),gold);
 let lightTone=mix(mix(vec3f(.093,.146,.227),vec3f(1.,.972,.931),day),vec3f(1.,.58,.29),gold);
 var through=1.;
 var accumulated=vec3f(0.);
 // Traverse four altitude slices front-to-back. The column tap toward
 // the key light estimates optical thickness above each visible billow.
 for(var i=0;i<4;i++){
  let h=(f32(i)+.5)/4.;
  let uv=base+h*lift;
  let dome=.46*(h-.32)*(h-.32);
  let bank=tideNoise(uv);
  if(.57*bank+.43<threshold+dome-.038-detail){continue;}
  let fold=tideNoise(uv*2.45+vec2f(.47,-.24)*h+drift*.22);
  if(.57*bank+.24*fold+.19<threshold+dome-.038-detail){continue;}
  let tuft=tideNoise(uv*6.26+vec2f(-.53,.82)*h+drift*.5);
  let grain=tideNoise(uv*15.38+vec2f(.37)*h);
  let body=.57*bank+.24*fold+.135*tuft+.055*grain;
  let density=body-dome-threshold+detail;
  let alpha=.94*smoothstep(-.045,.089,density);
  if(alpha<.001){continue;}
  let toward=uv+lightDir;
  let occluder=.7*tideNoise(toward)+.3*tideNoise(toward*2.45+vec2f(.47,-.24)*h+drift*.22);
  let thickness=max(0.,occluder-threshold+.096-dome);
  let direct=exp(-thickness*(8.9-5.5*h));
  let reliefLight=clamp(.076+.21*h+.66*direct+.54*(body-occluder)+.09*(tuft-.5),0.,1.);
  let rim=(1.-smoothstep(-.046,.098,density))*direct;
  let lining=tint*rim*(.26+1.75*fringe)*(.26+.74*day);
  let sampleColor=mix(shadowTone,lightTone,reliefLight)+lining;
  accumulated+=through*alpha*sampleColor;
  through*=1.-alpha;
  if(through<.035){break;}
 }
 let horizon=smoothstep(.006,.135,ray.y);
 return mix(sky,sky*through+accumulated,horizon);
}
`;

// Shared shoreline field for the surf, shadow and reflection passes.
const tideRippleWGSL = `
fn coastDistance(q:vec2f, nearest:f32)->f32 {
 // Smooth the shoreline only. Deep water only needs the existing sample.
 if(nearest>.65){ return nearest; }
 let size=vec2f(textureDimensions(relief));
 let pixel=q*reliefScale+.5*size-vec2f(.5);
 let a=vec2i(floor(pixel));
 let f=fract(pixel);
 return 1.5*mix(
  mix(textureLoad(relief,a,0).g,textureLoad(relief,a+vec2i(1,0),0).g,f.x),
  mix(textureLoad(relief,a+vec2i(0,1),0).g,textureLoad(relief,a+vec2i(1),0).g,f.x),f.y);
}

// Four crossing wave trains. Use analytic slopes to avoid screen derivatives
// in a material-dependent branch and keep distant ripples smooth.
fn oceanSlope(q:vec2f, time:f32, gust:f32, width:f32)->vec2f {
 let u=vec4f(5.2,-3.6,15.8,9.);
 let w=vec4f(3.4,10.5,6.,-30.);
 let phase=q.x*u+q.y*w-time*vec4f(1.48,2.,2.5,3.36);
 // Fade each wave train before its crest is narrower than a pixel.
 let band=vec4f(1.)-smoothstep(vec4f(.031,.020,.012,.006),vec4f(.145,.091,.060,.034),vec4f(width));
 let slope=cos(phase+vec4f(1.2,2.7,-2.,4.)*gust)*vec4f(.012,.005,.0028,.00145)*band;
 return vec2f(dot(u,slope),dot(w,slope));
}

// The green channel bounds the empty span along the reflected ray.
fn islandReflection(p:vec3f, ray:vec3f, coast:f32)->f32 {
 var travel=max(.035,coast*.88);
 var hit=0.;
 for(var i=0;i<7;i++){
  if(travel>1.15){break;}
  let testPoint=p+travel*ray;
  let samplePoint=sampleRelief(testPoint.xz);
  let weight=smoothstep(-.035,.055,samplePoint.x-testPoint.y);
  hit=max(hit,weight*(1.-smoothstep(.16,1.15,travel)));
  if(weight>.85){break;}
  travel+=max(.067+travel*.12,samplePoint.y*.86);
 }
 return hit;
}

// Sand disappears under blue water with depth. A second, advected pattern
// bends over the static reef to keep refracted light separate from the bed.
fn reefBed(q:vec2f,slope:vec2f,depth:f32,time:f32,detail:f32)->vec3f {
 let uv=q+slope*(.058+.18*depth);
 let sand=tideNoise(uv*4.7);
 let colony=tideNoise(uv*10.+vec2f(4.1,8.9));
 let speck=tideNoise(uv*39.);
 let rocky=smoothstep(.53,.72,.48*sand+.35*colony+.17*speck);
 let pool=mix(vec3f(.013,.31,.33),vec3f(.21,.54,.40),sand);
 let kelp=mix(vec3f(.016,.165,.204),vec3f(.069,.32,.239),speck);
 var bed=mix(pool,kelp,rocky);
 let coral=smoothstep(.71,.89,speck)*rocky;
 bed=mix(bed,vec3f(.41,.206,.118),coral);
 if(detail>.01){
  // Small fish cross the shoals. Adjacent schools have distinct courses.
  let cell=floor(uv*1.42);
  let seed=hash2(cell);
  if(seed<=.42){return bed*exp(-vec3f(2.57,1.07,.74)*depth);}
  let heading=seed*6.28318;
  let dir=vec2f(cos(heading),sin(heading));
  let center=fract(uv*1.42)-vec2f(.5);
  let local=vec2f(dot(center,dir),dot(center,vec2f(-dir.y,dir.x)));
  if(abs(local.y)>.102){return bed*exp(-vec3f(2.57,1.07,.74)*depth);}
  let clock=time*.44+heading*3.;
  let travel=sin(clock)*.31;
  var school=0.;
  for(var i=0;i<3;i++){
   let k=f32(i)-1.;
   let dx=(local.x-travel+abs(k)*.076)*sign(cos(clock));
   let dy=local.y-.064*k-.014*sin(clock*7.+k+dx*39.);
   let fish=1.-smoothstep(.74,1.16,length(vec2f(dx*22.,dy*67.)));
   let fin=(1.-smoothstep(.047,.073,-dx))*smoothstep(.033,.059,-dx)*(1.-smoothstep(.004,.023,abs(dy)));
   school=max(school,max(fish,fin));
  }
  bed*=1.-.59*detail*school*smoothstep(.42,.9,seed)*smoothstep(.14,.35,abs(cos(clock)));
 }
 return bed*exp(-vec3f(2.57,1.07,.74)*depth);
}
`;

const tideWaterWGSL = `
 if(water){
  if(cam.walk.w>0. && v.y<=.024){return present(tideHorizon(-v),ndc,time);}
  let q=p.xz;
  let gust=tideNoise(q*2.4+vec2f(-.16,.08)*time);
  // A grazing view compresses entire wave trains into a handful of rows.
  // Broaden reflections there instead of letting sharp highlights strobe.
  let grazing=select(1.,smoothstep(.022,.24,v.y),cam.walk.w>0.);
  let calmSea=grazing*(1.-smoothstep(.011,.045,footprint));
  let windStrength=.78+cam.weather.z*.52;
  var slope=oceanSlope(q,time,gust,footprint)*windStrength*grazing;
  if(footprint<.013){
   let capillary=tideNoise(q*28.-vec2f(.64,.41)*time);
   slope+=(.5-capillary)*vec2f(.061,-.038)*grazing*(1.-smoothstep(.003,.013,footprint));
  }
  let coast=coastDistance(q,field.y);
  let shelf=exp(-coast*2.75);
  n=normalize(vec3f(-slope.x,1.,-slope.y));
  fill=vec3f(.38,.47,.55);
  let ray=reflect(-v,n);
  let sky=tideAir(ray);
  let illumination=.06+.94*cam.sun.w;
  var reflected=0.;
  if(coast<1.15){ reflected=islandReflection(p,ray,coast); }
  let fresnel=.021+.979*pow(1.-clamp(dot(n,v),0.,1.),5.);
  radiance+=mix(sky,vec3f(.043,.096,.065)*illumination,reflected)*fresnel;
  let glint=pow(clamp(dot(ray,cam.sun.xyz),0.,1.),220.);
  radiance+=mix(vec3f(.14,.21,.36),vec3f(1.,.78,.43),cam.sun.w)*glint*(1.-reflected);

  let depthColor=mix(vec3f(.004,.045,.101),vec3f(.007,.17,.234),.27+.46*cloud+.27*gust);
  albedo=mix(depthColor,vec3f(.024,.51,.455),shelf);
  if(coast>.09 && coast<1.24){
   let detail=1.-smoothstep(.005,.016,footprint);
   let bed=reefBed(q,slope,coast,time,detail);
   let shoal=smoothstep(.09,.26,coast)*(1.-smoothstep(.68,1.24,coast));
   albedo=mix(albedo,bed,shoal*(.40+.28*detail));
  }
  albedo*=1.-.36*reflected;
  // Wind breaks the reflected sky into strips along the exposed crests.
  let wind=vec2f(q.x*8.+q.y*2.,q.y*27.-q.x*7.);
  let facets=tideNoise(wind+vec2f(-.54,.37)*time+slope*3.);
  let sparkle=smoothstep(.77,.98,facets)*smoothstep(.025,.145,dot(slope,vec2f(.46,.89)));
  radiance+=vec3f(.32,.49,.52)*sparkle*sun*(1.-shelf)*illumination*calmSea;
  albedo*=.87+.22*mix(.5,facets,calmSea);
  rough=.29+.22*(1.-calmSea);
  if(coast<.64){
   // Crossed bands concentrate sunlight on the shallows. Breakers travel
   // toward decreasing coast distance, losing definition on the beach.
   let fleck=tideNoise(q*24.+slope*2.+vec2f(-.26,.34)*time);
   let caustic=sin(19.*q.x+8.*q.y+gust*6.+time)+sin(15.*q.y-7.*q.x+fleck*2.-time*.8);
   let fade=1.-smoothstep(.12,.64,coast);
   albedo+=vec3f(.10,.17,.105)*fade*smoothstep(1.15,2.,caustic);
   let breaker=cos(coast*31.+time*2.25+gust*3.3+fleck*1.1);
   let lace=smoothstep(.57,.98,breaker)*smoothstep(.18,.72,fleck);
   let wash=1.-smoothstep(.008,.074+.038*gust,coast);
   let foam=clamp(.82*lace*fade*fade+wash*(.39+.46*fleck),0.,1.);
   albedo=mix(albedo,vec3f(.72,.89,.83),foam);
   rough+=foam*.4;
  }
 }
`;

// Bake the shelf once per atlas. Animate crest highlights in island space.
let tideShelfCache;
function tideBakeShelf(ctx, field, radius) {
 const size=Math.sqrt(field.length/2);
 if (!Number.isInteger(size) || !ctx.canvas?.ownerDocument) return;
 const sheet=ctx.canvas.ownerDocument.createElement('canvas');
 sheet.width=sheet.height=size;
 const ink=sheet.getContext('2d');
 if (!ink) return;
 const pixels=ink.createImageData(size,size), crests=[];
 for(let i=0;i<field.length/2;i++){
  const depth=field[2*i+1]/255*1.5;
  if(depth>=1.48) continue;
  const foam=Math.max(0,1-depth/.083), k=4*i;
  pixels.data[k]=30+foam*164;
  pixels.data[k+1]=184+foam*51;
  pixels.data[k+2]=166+foam*62;
  pixels.data[k+3]=255*Math.exp(-depth*2.8);
  if(depth>.045 && depth<.42 && i%17===0){
   const x=i%size,z=Math.floor(i/size);
   crests.push([2*radius*(x+.5)/size-radius,2*radius*(z+.5)/size-radius,depth*31+Math.sin(x*.21+z*.1)]);
  }
 }
 ink.putImageData(pixels,0,0);
 return {field,sheet,crests};
}


// CPU fallback uses the same camera basis, celestial direction and weather.
// The horizon falls outside the viewport when looking straight up or down.
function tideSkyFlat(ctx,w,h,time,cam) {
 const {forward:f,right:r,up:u,tanHalfFov}=cam.roam;
 const lens=h/(2*tanHalfFov), horizon=h*.5+lens*f[1]/Math.max(.001,u[1]);
 const sun=cam.sun||[-.5,.7,.5,1],day=sun[3],gold=cam.ambient?.[3]||0;
 const [,cloud,wind]=cam.weather||[0,.2,.25,0];
 const color=(night,noon,sunset,alpha=1)=>'rgba('+night.map((n,i)=>{
  const tone=n+(noon[i]-n)*day;
  return Math.round(tone+(sunset[i]-tone)*gold);
 }).join(',')+','+alpha+')';
 const edge=color([47,75,104],[186,220,235],[255,152,90]);
 const sky=ctx.createLinearGradient(0,Math.max(0,horizon-h),0,horizon);
 sky.addColorStop(0,color([10,17,45],[46,116,195],[62,60,117]));
 sky.addColorStop(.74,color([25,42,76],[113,181,224],[224,118,93]));
 sky.addColorStop(1,edge);
 ctx.fillStyle=sky;
 ctx.fillRect(0,0,w,h);
 const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
 if(horizon>0){
  if(day<.68){
   ctx.fillStyle='rgba(228,245,255,'+(.68-day)+')';
   for(let i=1;i<=950;i++){
    const t=i*2.39996,y=i/952,d=Math.sqrt(1-y*y),dir=[d*Math.cos(t),y,d*Math.sin(t)];
    const z=dot(dir,f);
    if(z<=.18) continue;
    const size=1+(i%3)*.35;
    ctx.fillRect(w/2+lens*dot(dir,r)/z,h/2-lens*dot(dir,u)/z,size,size);
   }
  }
  const z=dot(sun,f);
  if(z>.2){
   const x=w/2+lens*dot(sun,r)/z,y=h/2-lens*dot(sun,u)/z;
   const radius=(.030-.007*day)*lens/z;
   const glow=ctx.createRadialGradient(x,y,0,x,y,radius*6);
   glow.addColorStop(0,day>.5?'#fff9ce':'#e8f4ff');
   glow.addColorStop(.16,day>.5?'#fff9ce':'#e8f4ff');
   glow.addColorStop(.168,day>.5?'#ffd98b88':'#c8dfff66');
   glow.addColorStop(1,'#ffffff00');
   ctx.fillStyle=glow;
   ctx.fillRect(x-radius*6,y-radius*6,radius*12,radius*12);
  }
  // Distant clouds cross behind nearer banks. The gradient tracks the
  // sun's screen direction so the brightest shoulder rotates with the view.
  ctx.save();
  const toward=dot(sun,r);
  const top=color([38,60,90],[251,249,240],[255,198,131]);
  const mid=color([24,41,70],[208,223,238],[231,153,126]);
  const base=alpha=>color([15,24,52],[124,155,188],[103,75,118],alpha);
  const shade=base(.63),edgeFade=base(0);
  for(let i=0;i<58;i++){
   const distance=49-.52*i,t=i*2.39996-time*.0017-.008*wind*Math.sin(.66*time);
   const y=.11+(i*.32)%1.14;
   const dir=[Math.cos(t)-cam.roam.eye[0]/distance,y-cam.roam.eye[1]/distance,Math.sin(t)-cam.roam.eye[2]/distance];
   const z=dot(dir,f);
   if(z<.28)continue;
   const x=w/2+lens*dot(dir,r)/z,cy=h/2-lens*dot(dir,u)/z,s=lens*(.029+i*.00074)/z;
   if(x<-5*s||x>w+5*s||cy<-3*s||cy>h+3*s)continue;
   const opacity=Math.max(0,Math.min(1,1.22+1.6*cloud-(i*1.71)%2.68));
   if(!opacity)continue;
   ctx.globalAlpha=opacity*(.54+.30*i/58);
   // Vary the billow heights along the bank. Transparent outer stops keep
   // the overlapping wisps soft without a full-canvas blur pass.
   for(let j=-4;j<=4;j++){
    const height=s*(1.58+.41*Math.sin(i*6.97+j*17)-.22*Math.abs(j));
    const px=x+s*(.61*j+.23*Math.sin(i+j*11));
    const py=cy-height*.62+.16*s*Math.sin(i*31+j);
    ctx.save();
    ctx.translate(px,py);
    ctx.scale(s*(1.66+.54*Math.cos(j+i)),height);
    const tone=ctx.createRadialGradient(toward*.28,-.61,0,0,0,1.28);
    tone.addColorStop(0,top);tone.addColorStop(.33,mid);tone.addColorStop(.66,shade);
    tone.addColorStop(1,edgeFade);
    ctx.fillStyle=tone;
    ctx.fillRect(-1.3,-1.3,2.6,2.6);
    ctx.restore();
   }
  }
  ctx.restore();
 }
 if(horizon>=h)return;
 const line=Math.max(0,horizon);
 const seaColor=ctx.createLinearGradient(0,horizon,0,horizon+h*.76);
 seaColor.addColorStop(0,color([33,58,91],[137,187,210],[194,130,94]));
 seaColor.addColorStop(.09,color([21,49,71],[47,117,145],[108,97,119]));
 seaColor.addColorStop(1,color([8,23,44],[18,79,101],[35,51,79]));
 ctx.fillStyle=seaColor;
 ctx.fillRect(0,line,w,h-line);
 const [x0,y0,z0]=cam.roam.eye,dy=-.21-y0;
 function wave(x,z,len){
  const dx=x-x0,dz=z-z0,depth=dx*f[0]+dy*f[1]+dz*f[2];
  if(depth<.025)return;
  const k=lens/depth;
  const px=w/2+k*(dx*r[0]+dy*r[1]+dz*r[2]);
  const py=h/2-k*(dx*u[0]+dy*u[1]+dz*u[2]);
  const size=Math.min(26,len*k);
  if(py<line||py>=h||px< -size||px>w||size<=.25)return;
  // Keep subpixel highlights from popping in as the horizon moves.
  ctx.globalAlpha=Math.min(1,(py-horizon)/(.082*h))*Math.min(1,size*.24);
  ctx.fillRect(px-size*.5,py,size,Math.min(2.3,.012*k));
 }
 ctx.fillStyle='rgba(171,220,243,'+(.06+.26*day)+')';
 for(let i=1;i<=790;i++){
  const phase=i*7.61+time*1.32;
  const len=.12*Math.sin(phase);
  if(len>0)wave(i*7.467%19-9.5,i*3.681%19-9.5+.036*Math.cos(phase),len);
 }
 ctx.fillStyle='rgba(217,255,244,'+(.19+.53*day)+')';
 for(const [x,z,phase] of tideShelfCache?.crests||[]){
  const len=.064*Math.cos(phase+time*2.25);
  if(len>0)wave(x,z,len);
 }
}

function tideWaterFlat(ctx,width,height,timeSeconds=0,cam,field,radius=6) {
 ctx.save();
 if(field && tideShelfCache?.field!==field) tideShelfCache=tideBakeShelf(ctx,field,radius);
 if(cam?.roam){
  tideSkyFlat(ctx,width,height,timeSeconds,cam);
  ctx.restore();
  return;
 }
 const deep=ctx.createLinearGradient(0,0,width*.28,height);
 deep.addColorStop(0,'#326b85');
 deep.addColorStop(.52,'#166079');
 deep.addColorStop(1,'#103955');
 ctx.fillStyle=deep;
 ctx.fillRect(0,0,width,height);
 if(cam && field){
  const {sx,sy,yaw,panX,panY,pitch}=cam;
  const a=width/(2*sx),b=height/(2*sy),c=Math.cos(yaw),s=Math.sin(yaw),d=b*Math.sin(pitch);
  ctx.transform(a*c,-d*s,a*s,d*c,width/2+a*panX,height/2+b*(.21*Math.cos(pitch)-panY));
  if(tideShelfCache){
   ctx.drawImage(tideShelfCache.sheet,-radius,-radius,2*radius,2*radius);
   ctx.fillStyle='rgba(226,255,244,.45)';
   for(const [x,z,phase] of tideShelfCache.crests){
    const len=.064*(Math.cos(phase+2.25*timeSeconds)-.38);
    if(len>0) ctx.fillRect(x-len,z,2*len,.015);
   }
  }
  ctx.fillStyle='rgba(188,242,248,.19)';
  for(let i=1;i<=580;i++){
   const x=i*7.467%19-9.5,z=i*3.681%19-9.5;
   const t=timeSeconds*1.5+i*2.64;
   const len=.105*Math.sin(t)-.029;
   if(len>0) ctx.fillRect(x,z+Math.cos(t)*.035,len,.013);
  }
 }
 ctx.restore();
 if(cam?.sun){
  ctx.save();
  const day=cam.sun[3],gold=cam.ambient?.[3]||0;
  ctx.fillStyle='rgba(5,15,42,'+((1-day)*.61)+')';
  ctx.fillRect(0,0,width,height);
  if(gold>0){
   ctx.fillStyle='rgba(190,100,75,'+gold*.19+')';
   ctx.fillRect(0,0,width,height);
  }
  ctx.restore();
 }
}
