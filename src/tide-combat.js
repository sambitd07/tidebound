// Playful knockdowns are local to Explore. A peer can report a swing, never
// a hit on someone else. The receiving browser checks reach and direction.
window.TideCombat=(()=>{
 const handled=new Map();
 let windup=-Infinity,knocked=-Infinity,serial=0,hitX=0,hitZ=0;
 const smooth=x=>{x=Math.min(1,Math.max(0,x));return x*x*(3-2*x)};
 function local(){
  const now=performance.now(), age=now-knocked, t=(now-windup)/440;
  const fall=smooth(age/380)*(1-smooth((age-1250)/520));
  const punch=t<1?Math.max(.001,t):0;
  return {punch,fall,hitX:fall?hitX:0,hitZ:fall?hitZ:0,
   swing:punch?serial:0,active:age<1770||!!punch};
 }
 function punch(){
  const now=performance.now();
  if(!cam.roam||document.hidden||now-knocked<1770||now-windup<540)return;
  windup=now;
  window.TideExploreAudio?.swing();
  serial=((serial+1)>>>0)||1;
  cam.combatChanged?.();
 }
 function contact(a,b){
  const dx=b.x-a.x,dz=b.z-a.z,d=Math.hypot(dx,dz);
  if(d>.102||d<.015)return Infinity;
  const forward=dx*Math.sin(a.heading)-dz*Math.cos(a.heading);
  if(forward<d*.68||Math.abs(dx*Math.cos(a.heading)+dz*Math.sin(a.heading))>.055)return Infinity;
  const origin=[a.x,a.y+.068-.033*a.slide,a.z];
  const target=[b.x,b.y+.054-.03*b.slide,b.z];
  const y=target[1]-origin[1];
  if(Math.abs(y)>.072||Math.abs(y-d*Math.sin(a.pitch))>.054)return Infinity;
  if(typeof tideTagOccluded==='function'&&tideTagOccluded(origin,target))return Infinity;
  return d*d+y*y;
 }
 function observe(others){
  if(!cam.roam||!others.length)return;
  window.TideExploreAudio?.contacts(others,cam.roam.base,performance.now()-windup);
  const now=performance.now();
  for(const a of others){
   if(!a.swing||a.punch<.29||a.punch>.84||a.fall>.1)continue;
   const previous=handled.get(a.id);
   if(previous&&(a.swing===previous.swing||now-previous.time<455))continue;
   handled.set(a.id,{swing:a.swing,time:now});
   if(now-knocked<2200)continue;
   const [x,y,z]=cam.roam.base;
   const hit=contact(a,{x,y,z,slide:cam.roam.slide});
   if(!Number.isFinite(hit)||others.some(b=>b!==a&&b.fall<.2&&contact(a,b)<hit))continue;
   const distance=Math.hypot(x-a.x,z-a.z);
   hitX=(x-a.x)/distance;hitZ=(z-a.z)/distance;
   knocked=now;windup=-Infinity;
   cam.combatChanged?.();
  }
 }
 function clear(){
  windup=knocked=-Infinity;handled.clear();
 }
 document.getElementById('game').addEventListener('roamchange',clear);
 return {local,punch,observe};
})();
