const assert=require('node:assert/strict');
const src=require('node:fs').readFileSync(__dirname+'/../src/tide-explore-audio.js','utf8');
const game=new EventTarget(),document=new EventTarget(),window={},cam={roam:null},voices=new Set();
document.getElementById=()=>game;
const gains=[],heard=[],tile={x:0,y:0,kind:'wool'},bridges=[];
new Function('window','document','cam','effect','activeEffects','state','bridges',src)(window,document,cam,(n,g)=>{heard.push(n);gains.push(g)},voices,{board:{tiles:[tile]}},bridges);
const {step,swing,contacts}=window.TideExploreAudio;
swing();contacts([{id:1,fall:1}],[0,0,0],200);assert(!heard.length);
const base=[0,.1,0],p={base,grounded:true,gait:1,slide:0,stridePhase:0};
const change=()=>game.dispatchEvent(new Event('roamchange'));
cam.roam=p;change();
for(const [kind,y,surface] of [['wool',.1,'grass'],['desert',.1,'sand'],['ore',.1,'stone'],['clay',.1,'stone'],['timber',-.16,'water'],['grain',.1,'wood']]){
  tile.kind=kind;base[1]=y;if(surface==='wood')bridges.push([0,0,1,0,1]);
  for(let i=0;i<5;i++){
    step({...p,stridePhase:i%2?0:Math.PI,sprint:1});
    assert(heard.at(-1).startsWith('fp_footstep_'+surface+'_run_'));
    assert.notEqual(heard.at(-1),heard.at(-2));
  }
  step(p);assert(heard.at(-1).includes('_walk_'));
}
step({...p,crouching:true,slide:.3});step({...p,sliding:true});step({...p,grounded:false,verticalSpeed:1});step(p);
swing();contacts([{id:2,fall:.2,x:0,y:.1,z:.1}],base,200);
step({...p,fall:.2,grounded:false});step({...p,fall:1});
assert.deepEqual(heard.slice(-8).map(n=>n.replace(/_[0-9]$/,'')),['fp_crouch','fp_slide','fp_jump','fp_land_soft','fp_punch_swing','fp_punch_hit','fp_hurt_impact','fp_body_fall']);
let stops=0;voices.add({explore:true,pause(){stops++}});voices.add({pause(){assert.fail()}});
assert.deepEqual(gains.slice(-8),[.38,.46,.45,.5,.5,.68,.6,.62].map(g=>g*.2));
assert.equal(gains[0],.38*.2);
const count=heard.length;cam.roam=null;change();swing();step(p);step({...p,sliding:true});
assert.equal(heard.length,count);assert.equal(stops,1);assert.equal(voices.size,1);
console.log('Passed terrain, variant, movement and impact audio, board silence and exit cleanup.');
