const assert=require('node:assert/strict');
const fs=require('node:fs');
const source=fs.readFileSync(__dirname+'/../src/tide-players.js','utf8');
const rgb=hex=>hex.slice(1).match(/../g).map(x=>parseInt(x,16)/255);
const floor=()=>.1;
const calm={matches:false},window={};
const {mesh,shadows}=new Function('window','walkSurface','rgb','calm',
  source+'\nreturn {mesh:tidePlayerMesh,shadows:tidePlayerShadows}')(window,floor,rgb,calm);
const cam={roam:{eye:[0,.1825,0]}};
const players=['#ed9c58','#56cabb','#c5a4ef','#ef7186'].map((color,i)=>({color,id:i?String(i):'me'}));
const state={players};
const pose={id:'1',x:.5,y:.1,z:-.5,heading:0,pitch:0,gait:0,sprint:0,slide:0,
  jumpHeight:0,stridePhase:0,grounded:true,moveForward:1,moveRight:0};
let peers=[];
const draw=(t=0)=>mesh(t,state,cam);
assert.equal(draw(),null,'no presence service');
window.TidePresence={peers:()=>peers};
assert.equal(draw(),null,'seats alone never create explorers');
peers=['me','missing'].map(id=>({...pose,id})).concat({...pose,x:NaN});
assert.equal(draw(),null,'ignore self, unknown IDs and invalid coordinates');
peers=[pose,pose];
const initial=draw().slice();
assert.ok(initial.length%30===0&&initial.length/30<2000);
assert.deepEqual(shadows(),[[.5,.1,-.5,.0285]]);
assert.equal(mesh(0,state,{}),null);
assert.equal(shadows().length,0);
peers=[3,2,1].map(i=>({...pose,x:i,id:String(i)}));
const all=draw();
assert.equal(all.length,3*initial.length);
for(let n=0;n<3;n++){
  const colors=new Set();
  for(let i=initial.length*n;i<initial.length*(n+1);i+=10){
    colors.add('#'+[3,4,5].map(k=>Math.round(all[i+k]*255).toString(16).padStart(2,'0')).join(''));
    assert.ok(Math.abs(all[i]-n-1)<.06);
  }
  assert.deepEqual(colors,new Set([players[n+1].color,'#fffdf4','#172024']));
}
peers=[];
assert.equal(draw(),null,'disconnected peers disappear immediately');
assert.equal(shadows().length,0);

function sample(overrides={},time=0){
  const packet={...pose,...overrides};
  peers=[packet];
  const data=draw(time);
  assert.ok(data.every(Number.isFinite));
  assert.deepEqual(shadows(),[[packet.x,packet.y,packet.z,.0285]]);
  let top=-Infinity,sole=Infinity,reach=-Infinity,pupilX=0,pupilZ=0,handHeight=0;
  for(let i=0;i<data.length;i+=10){
    const x=data[i]-packet.x,y=data[i+1]-packet.y,z=data[i+2]-packet.z;
    top=Math.max(top,y);
    sole=Math.min(sole,y);
    if(y<.021)reach=Math.max(reach,-z);
    if(data[i+3]<.12){pupilX+=x;pupilZ+=z}
    if(Math.abs(x)>.018)handHeight=Math.max(handHeight,y);
  }
  return {top,sole,reach,pupilX,pupilZ,handHeight,data:data.slice()};
}
const idle=sample();
assert.ok(idle.top>.087&&idle.top<.10&&Math.abs(idle.sole)<1e-6);
assert.ok(idle.pupilZ<0&&sample({heading:Math.PI/2}).pupilX>0,'head tracks transmitted heading');
for(let i=0;i<=16;i++){
  const still=sample({},i*.5);
  assert.ok(still.handHeight<.082,'no autonomous gestures');
  assert.ok(Math.abs(still.sole)<1e-6);
}
const step={stridePhase:Math.PI/2,gait:1};
const walk=sample(step),run=sample({...step,sprint:1});
assert.ok(walk.reach>idle.reach+.01);
assert.ok(run.reach>walk.reach+.002&&run.sole>0,'run extends stride with a brief flight phase');
assert.notDeepEqual(sample({...step,moveForward:0,moveRight:1}).data,walk.data);
const jump=sample({grounded:false,jumpHeight:.14,y:.24});
assert.ok(jump.sole>.003&&jump.sole<.015,'jump tucks legs without reapplying elevation');
assert.ok(Math.abs(jump.top-idle.top)<.008);
let prev=idle;
for(let i=1;i<=30;i++){
  const sliding=sample({slide:i/30});
  assert.ok(Math.abs(sliding.top-prev.top)<.003,'continuous slide blend');
  assert.ok(Math.abs(sliding.sole)<1e-6);
  prev=sliding;
}
assert.ok(prev.top<idle.top-.031&&prev.reach>idle.reach+.04,'slide lowers head and leads with feet');
calm.matches=true;
assert.deepEqual(sample({},1).data,sample({},9).data);
assert.notDeepEqual(sample({x:.51},1).data,sample({},1).data,'reduced motion still tracks peer positions');
console.log('Live explorer roster, disconnect, scale, orientation, walk, run, jump and slide passed.');
