// Play single steps on heel strikes. The existing effects mixer owns gain,
// mute, voice limits and playback. No looping sounds survive leaving Explore.
window.TideExploreAudio=(()=>{
 const variants=new Map(),fallen=new Set();
 let last,hit=false,landed=false;
 function play(name,level,n=1){
  if(!cam.roam||document.hidden)return;
  if(n>1){
   const previous=variants.get(name);
   let pick=1+Math.floor(Math.random()*(previous?n-1:n));
   if(pick>=previous)pick++;
   variants.set(name,pick);
   name+='_'+pick;
  }
  effect('fp_'+name,level*.2);
 }
 function material([x,y,z]){
  if(typeof pierSurface==='function'&&Number.isFinite(pierSurface(x,z)))return 'wood';
  if(typeof bridges!=='undefined')for(const [ax,az,dx,dz,inv] of bridges){
   const k=Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)*inv));
   if(Math.hypot(x-ax-k*dx,z-az-k*dz)<.104)return 'wood';
  }
  if(y<-.145)return 'water';
  let nearest=Infinity,kind;
  for(const tile of state?.board?.tiles||[]){
   const d=(x-tile.x)**2+(z-tile.y)**2;
   if(d<nearest){nearest=d;kind=tile.kind}
  }
  if(y<-.035||nearest>1.05||kind==='desert'||!kind)return 'sand';
  return kind==='ore'||kind==='clay'?'stone':'grass';
 }
 function step(p){
  const old=last;last=p;
  if(!old)return;
  if(p.fall){
   if(!old.fall){play('hurt_impact',.6,2);landed=false}
   if(!landed&&p.grounded){play('body_fall',.62);landed=true}
   return;
  }
  if(old.fall)return;
  if(!p.grounded&&old.grounded&&p.verticalSpeed>.8)play('jump',.45);
  if(!p.grounded)return;
  if(!old.grounded){play(old.verticalSpeed<-.88?'land_hard':'land_soft',.5);return}
  if(p.sliding&&!old.sliding)play('slide',.46);
  if(p.crouching&&!old.crouching&&!old.sliding&&p.slide>old.slide)play('crouch',.38);
  if(p.sliding||p.gait<.18)return;
  const heel=v=>Math.floor(v/Math.PI+.5);
  if(heel(p.stridePhase)===heel(old.stridePhase))return;
  const run=p.sprint>.36;
  play('footstep_'+material(p.base)+(run?'_run':'_walk'),p.crouching?.14:run?.38:.29,4);
 }
 function swing(){hit=false;play('punch_swing',.5,3)}
 function contacts(peers,[x,y,z],age){
  for(const p of peers){
   if(!p.fall){fallen.delete(p.id);continue}
   if(fallen.has(p.id))continue;
   fallen.add(p.id);
   if(!hit&&age>=90&&age<790&&Math.hypot(x-p.x,y-p.y,z-p.z)<.25){
    play('punch_hit',.68,4);hit=true;
   }
  }
 }
 function reset(){
  last=cam.roam;fallen.clear();
  for(const sound of activeEffects)if(sound.explore){sound.pause();activeEffects.delete(sound)}
 }
 document.getElementById('game').addEventListener('roamchange',reset);
 document.addEventListener('visibilitychange',reset);
 return {step,swing,contacts};
})();
