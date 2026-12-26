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
// Board mode samples the same live packet but only draws a small, constant
// screen-size diamond above the miniature. Height and heading remain live.
{
  window.innerHeight=800;
  const board={roam:null,sy:4,pitch:.78,yaw:.43};
  const base=mesh(0,state,board).slice();
  assert.ok(base.every(Number.isFinite));
  assert.ok(base.length>initial.length&&base.length-initial.length<500);
  assert.ok(mesh.moving);
  assert.equal(window.TidePlayerTags.visibleCount,0);
  assert.ok(shadows()[0][3]>.0285);
  const factor=shadows()[0][3]/.0285;
  for(let i=0;i<initial.length;i+=10){
    for(const [k,anchor] of [pose.x,pose.y,pose.z].entries()){
      assert.ok(Math.abs(base[i+k]-anchor-(initial[i+k]-anchor)*factor)<2e-7);
    }
  }
  for(const [yaw,pitch,sy] of [[.43,.78,4],[2.6,1.25,1],[0,.25,6]]){
    const data=mesh(0,state,{...board,yaw,pitch,sy});
    const xs=[],ys=[],unit=2*sy/window.innerHeight;
    let foundColor=false;
    for(let i=initial.length;i<data.length;i+=10){
      const x=data[i],y=data[i+1],z=data[i+2];
      xs.push((x*Math.cos(yaw)+z*Math.sin(yaw))/unit);
      ys.push((y*Math.cos(pitch)+(x*Math.sin(yaw)-z*Math.cos(yaw))*Math.sin(pitch))/unit);
      if(rgb(players[1].color).every((c,j)=>Math.abs(data[i+j+3]-c)<1e-6))foundColor=true;
    }
    assert.ok(foundColor,'locator has the correct seat tint');
    for(const values of [xs,ys])assert.ok(Math.abs(Math.max(...values)-Math.min(...values)-10)<.001);
  }
  assert.equal(mesh.moving,false,'camera motion is independent of peer motion');
  peers=[{...pose,x:.58,y:.38,jumpHeight:.28,grounded:false}];
  const airborne=mesh(.3,state,board);
  assert.ok(mesh.moving);
  assert.ok(Math.min(...airborne.filter((v,i)=>i%10===1))>=.38);
  assert.equal(shadows()[0].jumpHeight,.28,'altitude is never magnified');
  peers=[];
  assert.equal(mesh(.4,state,board),null);
  assert.equal(shadows().length,0);
  assert.equal(mesh.moving,false);
  console.log('Board miniatures, zoom-independent seat locator, flight and departure passed.');
}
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
  assert.deepEqual([...shadows()[0]],[packet.x,packet.y,packet.z,.0285]);
  assert.equal(shadows()[0].jumpHeight||0,packet.jumpHeight);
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
  render(0,state,{roam:null,yaw:0,pitch:.75,sy:4});
  assert.equal(children.size,0,'board mode removes all nameplates');
  frame(guest);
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
// Run the production solver and renderer together. No body state may
// survive a despawn or cause another impact during recovery.
{
  const solver=fs.readFileSync(__dirname+'/../src/tide-ragdoll.js','utf8');
  const w={TidePresence:{peers:()=>peers}};
  const {render,feet}=new Function('window','walkSurface','rgb','calm',
    solver+'\n'+source+'\nreturn {render:tidePlayerMesh,feet:tidePlayerShadows}')(w,floor,rgb,{matches:false});
  let head;
  w.TidePlayerTags.update=items=>{head=items[0].head};
  const frame=(time,extra={})=>{
    peers=[{...pose,...extra}];
    const data=render(time,state,cam);
    assert.ok(data.every(Number.isFinite));
    let minY=Infinity,maxY=-Infinity,fist=-Infinity,fistX=0;
    for(let i=0;i<data.length;i+=10){
      minY=Math.min(minY,data[i+1]);maxY=Math.max(maxY,data[i+1]);
      if(pose.z-data[i+2]>fist){fist=pose.z-data[i+2];fistX=data[i]-pose.x}
    }
    assert.ok(head[1]>=minY&&head[1]<=maxY);
    return {head,minY,maxY,fist,fistX};
  };
  const rest=frame(0),strike=frame(0,{punch:.39}),follow=frame(0,{punch:.46});
  assert.ok(strike.fist>.073&&strike.fist<.09&&strike.fist>rest.fist+.022&&strike.fistX>0,'right fist extends');
  assert.deepEqual(follow,strike);
  assert.deepEqual(frame(0,{punch:1}),rest,'recovery returns both hands');
  for(const hitX of [-1,1]){
    let previous=rest;
    for(let j=1;j<=108;j++){
      const t=j/60;
      const u=Math.max(0,Math.min(1,t/.38,(1.77-t)/.52));
      const fall=u*u*(3-2*u);
      const live=frame(t,{fall,hitX,hitZ:0});
      assert.ok(live.minY>.095,'surface contact');
      assert.ok((feet()[0].fall||0)===fall);
      assert.ok(Math.hypot(...live.head.map((v,i)=>v-previous.head[i]))<.02,'continuous head and tag');
      if(j===60){
        assert.ok(live.head[1]<.13,'head rests near ground');
        assert.ok((live.head[0]-pose.x)*hitX>.02,'impact direction drives collapse');
      }
      previous=live;
    }
    assert.deepEqual(previous,frame(1.8),'full recovery');
  }
  frame(2,{fall:1,hitX:1});
  peers=[];
  assert.equal(render(2.1,state,cam),null);
  assert.deepEqual(frame(0),rest,'reconnect discards previous fall');
  console.log('Right fist, directed ragdoll, name anchor, recovery and cleanup passed.');
}

// First-person simulation shares the remote skeleton. Its solver identity
// cannot collide with a roster ID, even when the caller passes one.
{
  const solver=fs.readFileSync(__dirname+'/../src/tide-ragdoll.js','utf8');
  const w={TidePresence:{peers:()=>peers}};
  const render=new Function('window','walkSurface','rgb','calm',
    solver+'\n'+source+'\nreturn tidePlayerMesh')(w,floor,rgb,{matches:false});
  const local=w.TidePlayers.localRagdoll;
  let remote;
  w.TidePlayerTags.update=items=>{remote=items[0].head};
  const p={...pose,seat:1};
  const base=[p.x,p.y,p.z];
  const sampleLocal=(extra,t)=>local({...p,...extra},t);
  const sampleRemote=(extra,t)=>{
    peers=[{...p,...extra}];
    render(t,state,cam);
    return remote;
  };
  const error=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
  const standing=sampleLocal({},0);
  assert.equal(Object.keys(standing).length,19);
  assert.deepEqual(local({base,heading:0,pitch:1,lookPitch:0,seat:1},0),standing);
  assert.ok(error(sampleRemote({},0),standing.head)<1e-8);
  assert.equal(local(null),null);
  assert.equal(local({base:[NaN,0,0]},0),null);
  const hit={hitX:1,hitZ:0};
  for(let i=1;i<=108;i++){
    const t=i/60;
    const u=Math.max(0,Math.min(1,t/.38,(1.77-t)/.52));
    const current={...hit,fall:u*u*(3-2*u)};
    const joints=sampleLocal(current,t);
    assert.ok(Object.values(joints).flat().every(Number.isFinite));
    assert.ok(error(joints.head,sampleRemote(current,t))<1e-8,'same solved head for local and remote');
    assert.deepEqual(sampleLocal(current,t),joints,'same clock does not advance twice');
  }
  // An uninterrupted local body and one interrupted only by remote cleanup
  // must have identical positions throughout the fall.
  function knockdown(removePeers){
    local(null);
    const result=[];
    for(let i=1;i<=60;i++){
      const t=i/60;
      const fall=Math.min(t/.38,1);
      if(removePeers){
        if(i%2)sampleRemote({fall,hitX:-1,hitZ:0},t);
        else{peers=[];render(t,state,cam)}
      }
      result.push(sampleLocal({...hit,fall},t));
    }
    return result;
  }
  const intact=knockdown(false);
  assert.deepEqual(knockdown(true),intact);
  assert.ok(intact.at(-1).head[1]<.13&&intact.at(-1).head[0]>pose.x+.02);
  local(null);
  assert.deepEqual(sampleLocal({},0),standing);
  console.log('First-person joints, shared physics, idempotent sampling and independent resets passed.');
}
