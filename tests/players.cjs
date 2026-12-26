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

// Tags are attached to the board, independent of the graphics backend.
{
  const game=new EventTarget(),host=new EventTarget(),children=new Set();
  const board={clientWidth:960,clientHeight:540,append(el){children.add(el)}};
  const visible=()=>Array.from(children).filter(el=>!el.hidden);
  let blocked=false,lastHead=null;
  const occluded=(eye,head)=>{lastHead=head;return blocked};
  const textInk=[];
  host.document={
    getElementById:id=>id==='game'?game:board,
    createElement(tag){
      assert.ok(tag==='span'||tag==='canvas');
      return {style:{},classList:{add(){}},offsetWidth:70,offsetHeight:24,
        remove(){children.delete(this)},setAttribute(){},append(child){this.bitmap=child},
        set innerHTML(v){throw Error('Name used as HTML')},
        getContext:()=>({fillRect(...rect){textInk.push(rect)}})};
    }
  };
  host.TidePresence={peers:()=>peers};
  const render=new Function('window','walkSurface','rgb','calm','tideTagOccluded',
    source+'\nreturn tidePlayerMesh')(host,floor,rgb,calm,occluded);
  const viewer={roam:{eye:[0,.1825,0],forward:[0,0,-1],right:[1,0,0],up:[0,1,0],tanHalfFov:.72}};
  const guest={...pose,x:0,z:-.45};
  players[1].name='Reef 7';
  players[2].name='Another';
  const tags=host.TidePlayerTags;
  const frame=(...list)=>{peers=list;render(0,state,viewer)};
  const xy=()=>visible()[0].style.transform.match(/-?\d+/g).map(Number);
  frame();
  assert.equal(children.size,0);
  frame(guest);
  assert.equal(tags.visibleCount,1);
  assert.equal(visible()[0].textContent,'Reef 7');
  assert.ok(visible()[0].bitmap&&textInk.length>10);
  assert.ok(lastHead[1]>.176&&lastHead[1]<.19,'visibility tested at head');
  const [baseX,baseY]=xy();
  frame(guest);
  assert.equal(tags.moving,false);
  frame({...guest,x:.036,y:.18,jumpHeight:.08,grounded:false});
  assert.equal(tags.moving,true);
  assert.ok(xy()[0]>baseX&&xy()[1]<baseY-45,'tracks motion and airborne head');
  frame({...guest,slide:1});
  assert.ok(xy()[1]>baseY+20,'tracks lowered head');
  frame(guest,{...guest,id:'2',z:-.8});
  assert.equal(visible().length,1,'nearer tag takes precedence over overlap');
  frame(guest,{...guest,id:'2',x:.23});
  assert.equal(visible().length,2);
  players[1].name='<img onerror=bad> 舟';
  frame(guest);
  assert.equal(visible()[0].textContent,players[1].name,'Unicode and markup are literal text');
  assert.equal(visible()[0].bitmap,undefined);
  blocked=true;frame(guest);
  assert.equal(visible().length,0);
  blocked=false;
  for(const bad of [{z:.1},{z:-4.5},{x:.56},{y:.5},{x:-.557}]){
    frame({...guest,...bad});
    assert.equal(visible().length,0,'hide behind, distant, offscreen and clipped tags');
  }
  frame(guest);
  assert.equal(visible().length,1);
  frame();
  assert.equal(children.size,0,'despawn removes the label');
  frame(guest);
  game.dispatchEvent(new Event('roamchange'));
  assert.equal(children.size,0,'exit removes the label immediately');
  frame(guest);
  host.dispatchEvent(new Event('pagehide'));
  assert.equal(children.size,0);
  console.log('Live name tags, safe text, head tracking, clip/occlusion and removal passed.');
}
