const assert = require('node:assert/strict');
global.window = new EventTarget();
global.requestAnimationFrame = fn => { scheduled = fn; return 1 };
let scheduled, frames = 0;
class Board extends EventTarget {
  constructor() {
    super();
    Object.assign(this, {style:{}, clientWidth:800,clientHeight:600,clientTop:1,clientLeft:1, isConnected:true});
    this.controls = new Map();
  }
  getAttribute() { return null }
  removeAttribute() {}
  getBoundingClientRect(){return {left:10,top:20}}
  hasPointerCapture() { return false }
  setPointerCapture() {}
  closest() {return null}
  querySelector(id) {
    if (!this.controls.has(id)) this.controls.set(id,new Board());
    return this.controls.get(id);
  }
  focus(){}
}
require('../src/tide-camera.js');
const board = new Board();
const cam = window.TideCamera.create(board,()=>frames++);
const fire = (target,type,props={}) => target.dispatchEvent(Object.assign(new Event(type,{cancelable:true}),props));
const ptr = (type,x,y,id=1,extra={}) => fire(type === 'pointerdown' ? board : window,type,
  {clientX:x+11,clientY:y+21,pointerId:id,buttons:1,button:0,pointerType:'touch',...extra});
const point = () => cam.project(1,1).map((v,i)=>v*(i?6:8));
const near = (a,b) => assert(Math.abs(a-b) < 1e-6, a+' != '+b);
const xy = ([x,y],[a,b]) => {near(x,a);near(y,b)};
const first = point();
// Dragging the robber owns pointer and wheel input.
global.TidePlacement={dragPose:()=>({x:1,y:1})};
ptr('pointerdown',125,140);
ptr('pointermove',250,290);
ptr('pointerup',250,290);
assert(fire(board,'wheel',{deltaY:150,clientX:200,clientY:200}));
xy(point(),first);
delete global.TidePlacement;
ptr('pointerdown',125,140);
ptr('pointermove',129,139);
ptr('pointerup',129,139);
assert(fire(board,'click',{detail:1}));
ptr('pointerdown',125,140);
ptr('pointermove',210,190);
ptr('pointerup',210,190);
assert(cam.yaw > 0 && cam.pitch > .87);
assert(!fire(board,'click',{detail:1}));
assert(fire(board,'click',{detail:0}));
let [x,y] = point();
assert(!fire(board,'wheel',{deltaY:-140,clientX:x+11,clientY:y+21}));
assert(cam.zoom > 1);
xy(point(),[x,y]);
ptr('pointerdown',500,300,1,{button:2});
ptr('pointermove',550,270);
ptr('pointerup',550,270);
xy(point(),[x+50,y-30]);
fire(board.querySelector('#resetView'),'click');
xy(point(),first);
[x,y] = point();
ptr('pointerdown',x-50,y);
ptr('pointerdown',x+50,y,2);
ptr('pointermove',x-90,y+10);
ptr('pointermove',x+110,y+30,2);
xy(point(),[x+10,y+20]);
near(cam.zoom,Math.hypot(200,20)/100);
assert(cam.yaw < 0);
ptr('pointercancel',0,0);
ptr('pointerup',0,0,2);
assert(!fire(board,'click',{detail:1}));
assert(!fire(board,'keydown',{key:'Home'}));
xy(point(),first);
scheduled();
assert.equal(frames,1);
for (const [w,h] of [[360,345],[760,525],[1180,450],[430,700]]) {
  cam.resize(w,h);
  for (let i=0;i<36;i++) {
    const [px,py]=cam.project(5.15*Math.cos(i),5.15*Math.sin(i));
    assert(Math.min(px,100-px)*w/100>=19 && py*h/100>=13 && (100-py)*h/100>=13);
  }
}
cam.dispose();
fire(board.querySelector('#zoomIn'),'click');
near(cam.zoom,1);

// The canvas fills the window. HUD and camera controls are separate siblings.
const stage = new Board();
stage.clientWidth = 1366;
stage.clientHeight = 768;
let hidden = false, dockCollapsed=false;
const game = {classList:{contains:name=>name==='hud-hidden'?hidden:name==='dock-collapsed' && dockCollapsed}};
const rect = (left,top,width,height) => ({
  getBoundingClientRect:()=>({left:left+11,top:top+21,width,height,right:left+11+width,bottom:top+21+height})
});
const layout = {
  'header':rect(0,0,1366,54),
  '#buildDock':rect(14,60,178,322),
  '#game .side':rect(1038,60,314,694),
  '#game .handPanel':rect(180,620,680,130),
  '#hand .th-card':rect(180,615,102,153),
  '#notice':rect(1040,240,300,32)
};
stage.ownerDocument = {
  getElementById:id=>id==='game'?game:board.querySelector('#'+id),
  querySelector:name=>layout[name]
};
const scene = window.TideCamera.create(stage,()=>scene.resize(1366,768));
const center = () => scene.project(0,0).map((v,i)=>v*(i?7.68:13.66));
function assertFramed() {
  for (let i=0; i<64; i++) {
    const [px,py]=scene.project(5.15*Math.cos(i),5.15*Math.sin(i));
    assert(px*13.66>=216 && px*13.66<=1020 && py*7.68>=68 && py*7.68<=572);
  }
}
assertFramed();
const old = center();
xy(old,[615,322.26]);
const sx = scene.sx;
hidden = true;
scene.resize(1366,768);
xy(center(),old);
const now = performance.now();
scheduled(now+120);
assert(center()[0]>old[0] && center()[0]<782);
scheduled(now+300);
xy(center(),[782,old[1]]);
assert(scene.sx <= sx);
// H only releases the right rail. The left panel toggles independently.
// Neither affects the top header or bottom hand.
dockCollapsed=true;
scene.resize(1366,768);
scheduled(performance.now()+300);
xy(center(),[683,old[1]]);
hidden=false;
scene.resize(1366,768);
scheduled(performance.now()+300);
xy(center(),[516,old[1]]);
dockCollapsed=false;
hidden = false;
scene.resize(1366,768);
scheduled(performance.now()+300);
xy(center(),old);
assertFramed();
fire(board.querySelector('#zoomIn'),'click');
assert(scene.zoom>1);
const close = scene.zoom;
hidden = true;
scene.resize(1366,768);
scheduled(performance.now()+300);
near(scene.zoom,close);
fire(board.querySelector('#resetView'),'click');
near(scene.zoom,1);
scheduled(performance.now()+300);
scene.dispose();
// Manual orientation survives both a reduced-motion toggle and rapid reversals.
window.matchMedia=()=>({matches:true});
const instant = window.TideCamera.create(stage,()=>{});
fire(stage,'keydown',{key:'ArrowUp'});
fire(stage,'keydown',{key:'ArrowRight'});
const originalPitch=instant.pitch, originalYaw=instant.yaw;
hidden=false;
instant.resize(1366,768);
near(instant.pitch,originalPitch);
near(instant.yaw,originalYaw);
xy(instant.project(0,0).map((v,i)=>v*(i?7.68:13.66)),old);
stage.ownerDocument.activeElement={closest:s=>s.includes('#roomChat')?{}:null};
assert(fire(stage,'keydown',{key:'ArrowRight'}));
near(instant.yaw,originalYaw);
delete stage.ownerDocument.activeElement;
const beforeRailScroll=instant.zoom;
assert(fire(board.querySelector('#zoomOut'),'wheel',{deltaY:150}));
near(instant.zoom,beforeRailScroll);
scheduled(performance.now()+300);
instant.dispose();
window.matchMedia=()=>({matches:false});
const dynamic = window.TideCamera.create(stage,()=>dynamic.resize(1366,768));
hidden=true;
dynamic.resize(1366,768);
scheduled(performance.now()+110);
const middle = dynamic.project(0,0);
hidden=false;
dynamic.resize(1366,768);
xy(dynamic.project(0,0),middle);
scheduled(performance.now()+300);
xy(dynamic.project(0,0).map((v,i)=>v*(i?7.68:13.66)),old);
dynamic.dispose();

// First-person controls operate independently of the strategic view.
const player = new Board();
let walking = false;
const shell = new EventTarget();
shell.classList = {
  contains:()=>false,
  toggle(name,value) { if (name==='roaming') walking = value; }
};
let notifications=0;
shell.addEventListener('roamchange',()=>notifications++);
const doc = new EventTarget();

doc.getElementById=id=>id==='game'?shell:null;
doc.querySelector=()=>null;
player.ownerDocument=doc;
player.requestPointerLock=()=>{
  doc.pointerLockElement=player;
  fire(doc,'pointerlockchange');
};
doc.exitPointerLock=()=>{
  doc.pointerLockElement=null;
  fire(doc,'pointerlockchange');
};

global.groundHeight=(x,z)=>Math.hypot(x,z)>2 ? -.21 : .08+.04*x;
global.terrainHeight=(x,z)=>groundHeight(x,z);
const walk = window.TideCamera.create(player,()=>walk.resize(800,600));
// Seat order yields deterministic, distinct positions on a shared approach.
const spawns=[];
for(let seat=0;seat<4;seat++) {
  global.state={players:[0,1,2,3].map(i=>({id:i===seat?'me':String(i)}))};
  const start=walk.roamSpawn();
  assert(walk.canStand(start.x,start.z));
  for (const other of spawns) {
    const d=Math.hypot(other.x-start.x,other.z-start.z);
    assert(d>.12 && d<.8);
  }
  assert.deepEqual(start,walk.roamSpawn());
  spawns.push(start);
}
const occupied=spawns[3];
window.TidePresence={peers:()=>[{...occupied,id:'0',y:.08}]};
const replacement=walk.roamSpawn();
assert(Math.hypot(replacement.x-occupied.x,replacement.z-occupied.z)>.12);
delete window.TidePresence;
delete global.state;
let time = performance.now();
function step(frames=1) {
  for(let i=0;i<frames;i++) {
    const fn = scheduled;
    scheduled = null;
    time += 1000/60;
    fn?.(time);
  }
}
function key(code,pressed=true) {
  return fire(window,pressed?'keydown':'keyup',{code,key:code});
}
fire(player,'keydown',{key:'ArrowRight'});
fire(player,'keydown',{key:'+'});
step();
const beforeWalk = walk.project(1,1);
walk.enterRoam();
step();
assert(walking && walk.roam);
const pos=()=>walk.roam.eye.slice();
const chatPosition=pos();
doc.activeElement={closest:selector=>selector.includes('#roomChat')?{}:null};
for (const code of ['KeyW','KeyC','ArrowRight','Space','Escape']) assert(key(code));
step(12);
assert.deepEqual(pos(),chatPosition);
assert(walk.roam.grounded);
delete doc.activeElement;
const originalApproach=walk.roam.base.slice();
const overlap=([x,y,z])=>[{id:'other',x,y,z}];
walk.avoidSpawnOverlap(overlap(originalApproach));
step();
assert(Math.hypot(originalApproach[0]-pos()[0],originalApproach[2]-pos()[2])>.14);
const relocated=walk.roam.base.slice();
walk.avoidSpawnOverlap(overlap(relocated));
assert.deepEqual(walk.roam.base,relocated);
walk.exitRoam();step();
walk.enterRoam();step();
const length=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
const dot=(a,b)=>a.reduce((sum,v,i)=>sum+v*b[i],0);
const start=pos();
const {right,up,forward}=walk.roam;
for(const axis of [right,up,forward]) near(dot(axis,axis),1);
near(dot(right,up),0);
near(dot(right,forward),0);
near(dot(forward,up),0);
assert(!key('KeyW'));
step(48);
const normal=pos();
walk.avoidSpawnOverlap(overlap(walk.roam.base));
assert.deepEqual(normal,pos(),'a late peer update cannot move a walking player');
assert(length(start,normal)>.1);
key('ShiftLeft');
step(48);
assert(length(normal,pos())>length(start,normal)*1.3);
fire(window,'blur');
const paused=pos();
step(10);
near(paused[0],pos()[0]); near(paused[2],pos()[2]);
key('ArrowRight');
step(12);
key('ArrowRight',false);
assert(dot(walk.roam.forward,forward)<.995);
key('KeyW');
step(1500);
const [a,b,c]=pos();
assert(Math.hypot(a,c)<=2 && b>groundHeight(a,c));
key('KeyW',false);
assert(!key('Escape'));
step();
assert(!walking && !walk.roam);
xy(walk.project(1,1),beforeWalk);
assert.equal(notifications,4);
assert(key('KeyW'));
walk.enterRoam();
step();
walk.exitRoam(); walk.enterRoam('touch');step();
const initialHeading=walk.roam.forward.slice();
fire(player,'pointerdown',{clientX:610,clientY:210,pointerId:1,buttons:1,button:0,pointerType:'touch'});
fire(window,'pointermove',{clientX:690,clientY:210,pointerId:1,buttons:1,pointerType:'touch'});
fire(window,'pointerup',{clientX:690,clientY:210,pointerId:1,buttons:0,pointerType:'touch'});
step();
assert(dot(initialHeading,walk.roam.forward)<.99);
walk.reset();
step();
assert(!walking && !walk.roam);
// Desktop pointer lock is acquired at entry. Releasing it restores the strategy view.
walk.enterRoam();
step();
fire(player,'pointerdown',{clientX:300,clientY:100,pointerId:2,buttons:1,button:0,pointerType:'mouse'});
fire(window,'pointerup',{pointerId:2,buttons:0,pointerType:'mouse'});
const pointerHeading=walk.roam.forward.slice();
fire(doc,'mousemove',{movementX:200,movementY:-80});
step();
assert(dot(pointerHeading,walk.roam.forward)<.95);
doc.exitPointerLock();
assert(!walk.roam && !walking);
step();
walk.enterRoam();
step();
walk.exitRoam(); walk.enterRoam('touch');step();
const joystickStart=pos();
fire(player,'pointerdown',{clientX:110,clientY:350,pointerId:3,buttons:1,button:0,pointerType:'touch'});
fire(window,'pointermove',{clientX:110,clientY:260,pointerId:3,buttons:1,pointerType:'touch'});
step(32);
fire(window,'pointercancel',{pointerId:3,buttons:0,pointerType:'touch'});
assert(length(joystickStart,pos())>.06);
const stop=pos();
step(10);
near(stop[0],pos()[0]); near(stop[2],pos()[2]);
assert(!fire(window,'keydown',{key:'w'}));
step(32);
assert(length(stop,pos())>.06);
fire(window,'keyup',{key:'w'});
step();
walk.exitRoam();
step();

walk.dispose();
// Confirm the lower body travels independently of eye motion and walls stop both.
global.groundHeight=()=>.1;
global.walkSurface=(x,z)=>.1+.028*Math.max(0,1-Math.abs(z-1.1)/.12);
global.terrainHeight=(x,z)=>z>.52 && z<.57 ? .63 : walkSurface(x,z);
const traveler = window.TideCamera.create(player,()=>traveler.resize(800,600));
const spawn = traveler.roamSpawn();
near(spawn.x,0);
near(spawn.z,1.36);
assert(!traveler.canStand(0,.59));
traveler.enterRoam();
step();
const actor=()=>traveler.roam;
const startFov=actor().tanHalfFov;
near(actor().eye[1]-actor().base[1],.0825);
key('KeyW');
step();
const firstStep=spawn.z-actor().base[2];
step(12);
const cruise=actor().base[2];
step();
assert(cruise-actor().base[2]>2*firstStep);
assert(actor().gait>.7);
assert(cruise-actor().base[2]>.0025 && cruise-actor().base[2]<.0031);
const strideStart=actor().stridePhase;
const carriage=[];
for(let i=0;i<30;i++){
  step();
  carriage.push(actor().eye[0]-actor().base[0]);
  const clearance=actor().eye[1]-actor().base[1];
  assert(clearance>.070 && clearance<.095);
}
const strideDelta=(actor().stridePhase-strideStart+2*Math.PI)%(2*Math.PI);
assert(strideDelta>2.8 && strideDelta<3.35);
assert(Math.max(...carriage)-Math.min(...carriage)>.0015);
key('ShiftLeft');
step(16);
assert(actor().sprint>.5 && actor().tanHalfFov>startFov);
step(125);
assert(actor().base[2]>.590 && actor().base[2]<.62);
assert(actor().gait<.01 && actor().sprint<.01);
key('ShiftLeft',false);
key('KeyW',false);
step(48);
const standstill=actor().base.slice();
step(10);
assert.deepEqual(actor().base,standstill);
traveler.exitRoam();
step();
traveler.dispose();
window.matchMedia=()=>({matches:true});
global.walkSurface=global.groundHeight;
global.terrainHeight=global.groundHeight;
global.tidePlayerShadows=()=>[[0,.1,.74,.0285]];
const quiet=window.TideCamera.create(player,()=>{});
quiet.enterRoam();
step();
key('KeyW');
key('ShiftLeft');
for(let i=0;i<85;i++){
  step();
  near(quiet.roam.eye[1],.1825);
  near(quiet.roam.eye[0],0);
  near(quiet.roam.tanHalfFov,startFov);
}
assert(quiet.roam.base[2]>=.8085 && quiet.roam.base[2]<.83);
quiet.exitRoam();
step();
quiet.dispose();
// Ground acceleration, retaining forward velocity when looking around mid-air,
// a single jump per key press and a soft return to terrain height.
window.matchMedia=()=>({matches:false});
global.tidePlayerShadows=()=>[];
// Count terrain queries deterministically. Bursty mouse input shares a single
// pose update and stationary turns require no walking collision checks.
let samples=0, paints=0, vertexReads=0;
const geometry={vertices:Array.from({length:54},()=>({get x(){vertexReads++;return 1;},y:1}))};
global.walkSurface=()=>{samples++;return .1;};
global.terrainHeight=()=>.1;
const perf=window.TideCamera.create(player,stamp=>{
  near(stamp,time);
  perf.resize(800,600,geometry);
  paints++;
});
perf.enterRoam();
step();
paints=samples=vertexReads=0;
const previousPose=perf.roam;
for (let i=0;i<100;i++) fire(doc,'mousemove',{movementX:1,movementY:0});
assert(perf.moving);
const coalesced=perf.roam===previousPose;
step();
assert(!perf.moving);
const turns=samples;
assert.equal(paints,1);
near(perf.roam.heading,.23);
samples=paints=0;
key('KeyW');key('ShiftLeft');
step(60);
console.log({turns,walkSamples:samples,vertexReads,paints,coalesced});
assert.equal(turns,0);
assert(coalesced);
assert.equal(paints,60);
assert(samples>0 && samples<=60*18);
assert.equal(vertexReads,0);
perf.exitRoam();
step();
perf.dispose();
// Single-cell posts between radial samples must never slip into the avatar.
global.walkSurface=global.groundHeight=()=>.1;
const cell=12/512;
const poleX=cell/2,poleZ=46.5*cell;
global.terrainHeight=(x,z)=>Math.abs(x-poleX)<cell*.49&&Math.abs(z-poleZ)<cell*.49?.48:.1;
const contact=window.TideCamera.create(player,()=>{});
contact.worldChanged(512);
assert(!contact.canStand(0,poleZ-.04),'a narrow post intersects the player cylinder');
global.terrainHeight=(x,z)=>Math.hypot(x,z)<.25?.20:.1;
contact.worldChanged(512);
assert(!contact.canStand(0,0),'short boulder blocks feet below eye level');
assert(contact.canStand(.45,0));
global.walkSurface=(x,z)=>Math.abs(x)<.075?.191:.1;
global.terrainHeight=(x,z)=>Math.abs(x)<.075?.205:.1;
contact.worldChanged(512);
assert(contact.canStand(0,0),'road deck remains traversable');
global.walkSurface=global.terrainHeight=global.groundHeight;
contact.worldChanged(512);
contact.enterRoam();
step();
const [homeX,,homeZ]=contact.roam.base;
global.terrainHeight=(x,z)=>Math.hypot(x-homeX,z-homeZ)<.29?.58:.1;
contact.worldChanged(512);
const [safeX,safeY,safeZ]=contact.roam.base;
assert(contact.canStand(safeX,safeZ));
assert(Math.hypot(safeX-homeX,safeZ-homeZ)>.31);
assert(Math.hypot(safeX-homeX,safeZ-homeZ)<.46);
near(safeY,.1);
assert(contact.roam.grounded);
contact.exitRoam();
step();
global.terrainHeight=global.groundHeight;
global.collisionHeight=(x,z)=>Math.abs(z)<.02 && Math.abs(x)<.2?.49:.1;
contact.worldChanged(512);
assert(!contact.canStand(.04,.055),'a turning windmill blade blocks its swept area');
delete global.collisionHeight;
// A crowded center can exhaust all preferred trail approaches.
global.terrainHeight=(x,z)=>Math.hypot(x,z)<2.55?.65:.1;
contact.worldChanged(512);
const open=contact.roamSpawn();
assert(contact.canStand(open.x,open.z),'fallback spawn clears crowded interior');
global.terrainHeight=global.groundHeight;
contact.dispose();
const runner=window.TideCamera.create(player,()=>{});
const active=()=>runner.roam;
runner.worldChanged(512);
runner.enterRoam();
step();
assert(doc.pointerLockElement===player);
assert(active().grounded);
key('KeyW'); key('ShiftLeft');
step(25);
const startRun=active().base[2];
step(12);
assert(startRun-active().base[2]>.16);
assert(!key('Space'));
step(4);
assert(!active().grounded && active().jumpHeight>.04 && active().verticalSpeed>0);
const takeoff=active().base.slice();
key('KeyW',false);
fire(doc,'mousemove',{movementX:680,movementY:0});
step(7);
assert(takeoff[2]-active().base[2]>.085);
near(active().base[0],takeoff[0]);
key('KeyW');
step(8);
const peak=active();
assert(peak.jumpHeight>.175 && peak.jumpHeight<.205);
assert(peak.base[0]>takeoff[0]+.003 && peak.base[2]<takeoff[2]-.16);
key('KeyW',false);
fire(window,'keydown',{code:'Space',key:' ',repeat:true});
step(8);
assert(active().verticalSpeed<0 && active().jumpHeight<peak.jumpHeight);
step(14);
assert(active().grounded && active().landing>.3);
near(active().base[1],.1);
step(36);
assert(active().grounded && !active().landing);
near(active().eye[1],.1825);
key('Space',false);
key('ShiftLeft',false);
runner.exitRoam();
step();
// A high wall stops horizontal movement even at the jump apex.
global.terrainHeight=(x,z)=>z<.92 ? .63 : .1;
runner.worldChanged(512);
runner.enterRoam();
step();
key('ShiftLeft'); key('KeyW'); step(15);
key('Space'); step(50);
assert(active().base[2]>.94 && active().grounded);
runner.exitRoam(); step();
// A low ridge can be vaulted, without landing below the top.
global.terrainHeight=(x,z)=>z>.92 && z<.96 ? .245 : .1;
runner.worldChanged(512);
runner.enterRoam();
step();
key('ShiftLeft'); key('KeyW'); step(14);
key('Space');
let cleared=false;
for(let i=0;i<50;i++){
  step();
  const [,y,z]=active().base;
  if (z>.92 && z<.96) {assert(y>=.245);cleared=true;}
}
assert(cleared && active().grounded && active().base[2]<.87);
key('Escape'); step();
assert(!runner.roam && !doc.pointerLockElement);
// Lowering and raising the eyes must be progressive, including a slide jump.
global.terrainHeight=global.groundHeight;
runner.worldChanged(512);
runner.enterRoam();
step();
const standing=active().eyeHeight;
const stillPosition=active().base.slice();
assert(!key('KeyC'));step(20);
assert(!active().sliding && active().crouching && active().eyeHeight<standing-.02);
assert.deepEqual(active().base,stillPosition);
assert(!runner.moving);
key('KeyC',false);step(18);
near(active().eyeHeight,standing);
key('KeyW');step(20);
const walkPos=active().base[2];
key('KeyC');step(30);
assert(active().crouching && !active().sliding && active().slide>.6);
assert(walkPos-active().base[2]<.07 && walkPos-active().base[2]>.04);
key('KeyW',false);
key('KeyC',false);
key('KeyW');key('ShiftLeft');step(20);
assert(!key('KeyC'));
step();
assert(active().sliding && active().slide>0 && active().slide<.1);
const slideStart=active().base[2];
key('KeyW',false);
step(11);
near(active().slide,1);
near(active().eyeHeight,.046);
assert(slideStart-active().base[2]>.13);
key('KeyC',false);
step();
assert(!active().sliding && active().slide>.8);
step(16);
near(active().eyeHeight,standing);
key('KeyW'); step(18);
assert(fire(window,'keydown',{code:'ControlLeft',key:'Control',ctrlKey:true}));
assert(!active().sliding);
key('KeyC');
step(10);
assert(active().sliding && active().slide>.95);
const jumpStart=active().base[2];
assert(!fire(window,'keydown',{code:'Space',key:' '}));
step(2);
assert(!active().grounded && !active().sliding && active().slide>.6);
step(12);
assert(active().base[2]<jumpStart-.08);
near(active().slide,0);
key('Space',false);key('KeyC',false);
step(35);
assert(active().grounded);
key('KeyC');step(60);
assert(!active().sliding && active().crouching);
key('KeyC',false);
runner.exitRoam();step();
// A low rock raises the soles. Camera movement stays smooth crossing either edge.
global.collisionHeight=(x,z)=>Math.abs(z-.84)<.04?.12:.1;
runner.worldChanged(512);
runner.enterRoam();step();
key('KeyW');key('ShiftLeft');step(13);key('KeyC');
let lastHeight=active().eye[1], highest=.10, maxStep=0;
for (let i=0;i<58;i++) {
  step();
  highest=Math.max(highest,active().base[1]);
  maxStep=Math.max(maxStep,Math.abs(active().eye[1]-lastHeight));
  assert(active().grounded);
  lastHeight=active().eye[1];
}
assert(highest>.119 && maxStep<.014 && active().base[2]<.73);
runner.exitRoam();step();
delete global.collisionHeight;
global.movingObstacles=()=>[{x:0,z:.72,r:.06,low:.1,top:.18}];
runner.worldChanged(512);
runner.enterRoam();step();
key('KeyW');key('ShiftLeft');step(55);
assert(active().base[2]>.81 && active().base[2]<.84);
key('Space');step(44);
assert(active().base[2]<.60 && active().verticalSpeed<0);
step(20);
assert(active().base[2]<.60 && active().grounded);
runner.exitRoam();step();
delete global.movingObstacles;
// Raised geometry has a distinct underside and top. Standing cannot pass,
// a sliding player can coast in, remain tucked at rest and rise on exit.
global.collisionHeight=()=>.1;
global.overheadAt=(x,z)=>z>.53&&z<.87 ? {low:.164,top:.215} : null;
runner.worldChanged(512);
assert(!runner.canStand(0,.67) && runner.canStand(0,.67,1));
runner.enterRoam();step();
key('KeyW');key('ShiftLeft');step(50);
assert(active().base[2]>.89);
runner.exitRoam();step();
runner.enterRoam();step();
key('KeyW');key('ShiftLeft');step(22);
key('KeyC');step(22);
assert(active().base[2]<.83 && active().base[2]>.59);
key('KeyW',false);key('ShiftLeft',false);key('KeyC',false);step(30);
assert(active().slide>.8 && active().eye[1]<.164 && !active().sliding);
key('Space');step(5);
assert(active().grounded && active().eye[1]<.164);
key('Space',false);
key('KeyW');key('ShiftLeft');step(120);
assert(active().base[2]<.48 && active().slide===0);
runner.exitRoam();step();
// Don't jump through a high canopy. Returning to the ground restores control.
global.overheadAt=()=>({low:.245,top:.31});
runner.worldChanged(512);
runner.enterRoam();step();
key('Space');
let bump=0;
for(let i=0;i<45;i++) {step();bump=Math.max(bump,active().eye[1]);}
assert(bump>.20 && bump<.245 && active().grounded);
runner.exitRoam();step();
delete global.overheadAt;
delete global.collisionHeight;
// Combat uses Explore input exclusively. Falling stops motion immediately,
// leaves Escape available and restores the previous aim on recovery.
let punches=0;
let combat={active:false};
window.TideCombat={punch(){punches++;},local(){return combat;}};
fire(doc,'mousedown',{button:0});
assert(key('KeyF'));assert.equal(punches,0);
runner.worldChanged(512);runner.enterRoam();step();
fire(doc,'mousedown',{button:2});
assert.equal(punches,0);
fire(doc,'mousedown',{button:0});
key('KeyF');
fire(window,'keydown',{code:'KeyF',key:'f',repeat:true});
assert.equal(punches,2);
combat={active:true,punch:.33};
runner.combatChanged();step();
assert(active().punch===.33 && runner.moving);
const originalAim=active().forward.slice();
key('KeyW');step(8);
combat={active:true,fall:1,hitX:1,hitZ:0};
runner.combatChanged();step();
const launch=active().base.slice();
near(active().eyeHeight,.023);
assert(active().fall===1 && active().hitX===1 && active().pitch>0);
near(dot(active().right,active().up),0);near(dot(active().right,active().forward),0);
key('KeyF');key('Space');key('KeyW');
fire(doc,'mousedown',{button:0});
fire(doc,'mousemove',{movementX:125,movementY:25});step(18);
assert.equal(punches,2);
assert(active().base[0]>launch[0]+.09,'hit carries the player forward');
assert(active().base[1]>launch[1]+.02,'feet leave the floor');
assert.equal(active().moveForward,1);
key('KeyW',false);key('KeyD');step(29);
assert(active().grounded && active().moveRight===1);
const scoot=active().base.slice();step(18);
assert(Math.hypot(active().base[0]-scoot[0],active().base[2]-scoot[2])>.02,'steer while down');
key('KeyD',false);step(38);
combat={active:false};
step(12);
const dropped=active().base.slice();
assert(dropped[0]>launch[0]+.11,'recover where launched');
assert(!active().fall && !runner.moving);
near(dot(originalAim,active().forward),1);
// A solved knockdown moves the eyes and tilts the view relative to the moving
// authoritative feet or feeding simulated pitch back into the solver.
let resets=0, simulated=null;
window.TidePlayers={localRagdoll(p,clock){
  assert(Number.isFinite(clock) && Math.abs(clock-performance.now()/1000)<.1);
  if (!p) {resets++;return null;}
  near(p.pitch,-.115);
  assert(p.base[0]>=dropped[0]);
  const [x,y,z]=p.base;
  simulated={head:[x+.03,y+.041,z+.025],chest:[x+.016,y+.023,z+.012],pelvis:[x,y+.01,z]};
  return simulated;
}};
combat={active:true,fall:.8,hitX:1,hitZ:0};
runner.combatChanged();step();
assert.equal(active().ragdoll,simulated);
assert.deepEqual(active().eye,simulated.head);
assert(active().base[0]>dropped[0]);
near(active().lookPitch,-.115);
assert(active().pitch>active().lookPitch && active().roll>0);
near(dot(active().right,active().up),0);
near(dot(active().forward,active().up),0);
const firstRoll=active().roll;
combat.fall=.25;
step();
near(active().roll,firstRoll);
combat={active:false};
step();
assert.equal(resets,1);
assert(!active().ragdoll);
near(dot(originalAim,active().forward),1);
combat={active:true,fall:.7};
runner.combatChanged();step();
key('Escape');step();
assert.equal(resets,2);
delete window.TidePlayers;
assert(!runner.roam);
delete window.TideCombat;
let lockFailures=0;
shell.addEventListener('roamlockerror',()=>lockFailures++);
player.requestPointerLock=()=>{throw new Error('Mouse capture denied')};
runner.worldChanged(512);
runner.enterRoam();
step();
assert(!runner.roam && lockFailures===1);
// A pending lock request must never fall back to desktop drag-look.
player.requestPointerLock=()=>{};
runner.worldChanged(512);
runner.enterRoam();
step();
const pendingHeading=active().heading;
fire(player,'pointerdown',{clientX:350,clientY:200,pointerId:9,buttons:1,button:0,pointerType:'mouse'});
fire(window,'pointermove',{clientX:610,clientY:370,pointerId:9,buttons:1,pointerType:'mouse'});
fire(window,'pointerup',{pointerId:9,buttons:0,pointerType:'mouse'});
step();
near(active().heading,pendingHeading);
fire(doc,'pointerlockerror');
step();
assert(!runner.roam && lockFailures===2);
runner.dispose();

console.log('Tidebound camera, independent panels, chat focus, spawn spacing, movement and collision tests passed.');
