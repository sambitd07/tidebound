// Exercise the actual generated island, movement grid and streamed props.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const read=name=>fs.readFileSync(__dirname+'/../src/'+name+'.js','utf8');
const worker=read('worker.template'),renderer=read('tide-renderer');
const engine=worker.slice(worker.indexOf('const GOODS='),worker.indexOf('function publicId'));
const geometry=renderer.slice(renderer.indexOf('const tau='),renderer.indexOf('\nuseFlat();'));
const dice=read('tide-dice').replace('return {update, reset, mesh,','return {model, pose, update, reset, mesh,');
let seed=833;
const crypto={getRandomValues(a){for(let i=0;i<a.length;i++)a[i]=seed=seed*16807%2147483647;return a}};
const window=new EventTarget();
const board=Object.assign(new EventTarget(),{
 style:{},clientWidth:1200,clientHeight:800,getAttribute(){return null},
 querySelector(){return null},removeAttribute(){},focus(){}
});
// Keep the real controls, movement and collider. Select a known start point
// on the generated map and drive requestAnimationFrame with a fixed clock.
const camera=read('tide-camera').replace('const spawn=roamSpawn(peers);',
 'const spawn=window.spawn||roamSpawn(peers);');
const clock='let nextFrameCallback;function requestAnimationFrame(fn){nextFrameCallback=fn;return 1}';
const scene=new Function('assert','crypto','window','$','matchMedia',engine+
 clock+camera+read('tide-life')+read('tide-scenery')+dice+`
 const TideCamera=window.TideCamera;
 let state={board:island(),code:'ISLAND',players:[{id:'me',color:'#ea4422'}],sites:{},trails:{},robber:3};
 `+geometry+`
 rebuildScene(state.board);
 const {tiles,vertices,edges}=state.board;
 assert.equal(piers.length,state.board.ports.length);
 for(const port of state.board.ports){
  const {point}=portFrame(state.board,port);
  for(let i=0;i<=60;i++){
   const v=.08+.01*i,[x,,z]=point(0,0,v);
   assert(Math.abs(pierSurface(x,z)-pierHeight(v))<1e-6);
   assert(cam.canStand(x,z),'walkable pier centre at '+v);
  }
  assert.equal(pierHeight(.5),pierHeight(.74),'flat outer landing');
 }
 // A short isolated rock can be stepped on. Taller rocks remain solid.
 let rocks=0,steps=0,fields=0;
 for(let i=0;i<landscape.length;i+=stride){
  const x=landscape[i],z=landscape[i+2],y=landscape[i+1],tag=landscape[i+7];
  const h=groundHeight(x,z),solid=collisionHeight(x,z);
  if(h<.08)continue;
  if(tag===0&&y>h+.02&&solid<h+.07&&solid>=y){
   if(solid>h+.033){
    assert(!cam.canStand(x,z),'high rock is solid');rocks++
   }else if(cam.canStand(x,z))steps++
  }
  if(tag===-10&&y>.155&&cam.canStand(x,z))fields++;
 }
 assert(rocks>100,'solid geological props present');
 assert(steps>10,'small steps are walkable');
 assert(fields>100,'soft crops are walkable');
 const t=tiles[state.robber];
 assert(!cam.canStand(t.x+.3,t.y),'robber');
 const index=edges.findIndex(({a,b})=>{
  const p=vertices[a],q=vertices[b];
  return cam.canStand((p.x+q.x)/2,(p.y+q.y)/2)
 });
 assert(index>=0);
 const {a,b}=edges[index],p=vertices[a],q=vertices[b];
 state={...state,trails:{[index]:'me'},sites:{[a]:{owner:'me',level:1}}};
 rebuildScene(state.board);
 assert(!cam.canStand(p.x,p.y),'new settlement');
 assert(cam.canStand((p.x+q.x)/2,(p.y+q.y)/2),'road deck');
 // Sample the actual deck triangles along each hex approach. Joined
 // decks must stay covered through the turn, unlike competing end caps.
 const center=vertices.findIndex((_,v)=>edges.filter(e=>e.a===v||e.b===v).length===3);
 const hub=vertices[center];
 const spokes=edges.flatMap(({a,b},i)=>a===center||b===center?[{i,p:vertices[a===center?b:a]}]:[]);
 const snapshot=state;
 function junction(...owners){
  state={...snapshot,sites:{},trails:Object.fromEntries(owners.map((id,i)=>[spokes[i].i,id]))};
  verts=[];roadNetwork(state.board,id=>id==='me'?'#ea4422':'#2299cc',false,0);
  assert(verts.every(Number.isFinite));
  return (x,z,y)=>{
   for(let k=0;k<verts.length;k+=3*stride){
    const at=j=>k+j*stride;
    if([0,1,2].some(j=>Math.abs(verts[at(j)+1]-y)>1e-6))continue;
    const sides=[0,1,2].map(j=>{
     const i=at(j),n=at((j+1)%3);
     return (x-verts[i])*(verts[n+2]-verts[i+2])-(z-verts[i+2])*(verts[n]-verts[i]);
    });
    if(sides.every(d=>d>=-1e-9)||sides.every(d=>d<=1e-9))return true;
   }
   return false;
  }
 }
 for(const owners of [['me','me'],['me','me','me'],['me','me','other']]){
  const covered=junction(...owners);
  for(let i=0;i<owners.length;i++){
   const {p}=spokes[i],dx=p.x-hub.x,dz=p.y-hub.y;
   if(owners[i]==='other')continue;
   for(let j=0;j<=16;j++){
    const d=j*.01;
    assert(covered(hub.x+d*dx,hub.y+d*dz,.191),'continuous deck');
   }
   for(const side of [-.066,.066])for(const d of [.138,.142]){
    assert(covered(hub.x+d*dx-side*dz,hub.y+d*dz+side*dx,.205),'continuous trim');
   }
  }
 }
 assert(!junction('me','other')(hub.x,hub.y,.191),'separate owner caps');
 state=snapshot;
 verts=[];roadNetwork(state.board,()=>state.players[0].color,false,0);verts=[];
 const saved=verts;verts=[];
 foliageClusters(state.board,()=>{});
 const growth=new Float32Array(verts);verts=saved;
 addSolids(sweptHeights,growth);cam.worldChanged(atlasSize);
 let tiny=0;
 for(let i=0;i<growth.length;i+=stride){
  if(growth[i+7]!==0)continue;
  const x=growth[i],z=growth[i+2],y=growth[i+1];
  if(y>groundHeight(x,z)+.034){
   assert(!cam.canStand(x,z),'tall mushroom');tiny++
  }
 }
 assert(tiny>0);
 // Search the generated island for a through route beneath a crown.
 const point=(x,z,h,d)=>[x+d*Math.sin(h),z-d*Math.cos(h)];
 let path;
 for(const [i,volume] of canopies){
  const x=(i%atlasSize+.5)*12/atlasSize-6,z=(Math.floor(i/atlasSize)+.5)*12/atlasSize-6;
  const gap=volume.low-walkSurface(x,z);
  if(gap<.062||gap>.093||cam.canStand(x,z)||!cam.canStand(x,z,1))continue;
  for(let k=0;k<12;k++){
   const h=k*Math.PI/6;
   let ok=true;
   for(let step=-32;step<=30;step++){
    const q=point(x,z,h,step*.01);
    if(!cam.canStand(...q,step>=-12&&step<=18?1:0)||collisionHeight(...q)>walkSurface(...q)+.009){ok=false;break}
   }
   if(ok){path={x,z,heading:h};break}
  }
  if(path)break
 }
 assert(path,'reachable opening under raised geometry');
 function travel(sliding){
  const {x,z,heading}=path;
  const [sx,sz]=point(x,z,heading,-.32);
  window.spawn={x:sx,z:sz,heading};
  cam.enterRoam('touch');
  const key=code=>window.dispatchEvent(Object.assign(new Event('keydown',{cancelable:true}),{code}));
  key('KeyW');key('ShiftLeft');
  let wasUnder=false;
  for(let i=0;i<50;i++){
   if(sliding&&i===8)key('KeyC');
   if(nextFrameCallback){
    const cb=nextFrameCallback;nextFrameCallback=null;
    cb(1000+i*1000/60);
   }
   const [ax,,az]=cam.roam.base;
   if(Math.hypot(ax-x,az-z)<.016&&cam.roam.slide>.95)wasUnder=true;
  }
  const [ax,,az]=cam.roam.base;
  cam.exitRoam();
  return {progress:(ax-x)*Math.sin(heading)-(az-z)*Math.cos(heading),wasUnder}
 }
 const walking=travel(false),sliding=travel(true);
 assert(walking.progress<0,'upright player collides with the crown');
 assert(sliding.wasUnder&&sliding.progress>.13,'slide passes through the opening');
 const {model,pose}=window.TideDice;
 const models=[model(1,0),model(6,1)];
 rollMesh=new Float32Array(models[0].length+models[1].length);
 for(const elapsed of [.1,.42,1.9,2.4]){
  rollBodies=models.map((m,i)=>pose({
   yaw:0,path:Array(13).fill({x:i,z:0,floor:.1}),side:1,value:i?6:1,r:.15,drop:2,depth:0
  },elapsed,i,m,rollMesh,i*models[0].length));
  const moving=movingObstacles();
  assert.equal(moving.length,2);
  for(const obj of moving){
   assert(obj.r>0&&obj.low<obj.top);
   if(elapsed===.1)assert(obj.low>1);
   if(elapsed===1.9)assert(Math.abs(obj.low-.1)<.0001)
  }
 }
 rollBodies=[];rollMesh=null;
 assert.equal(movingObstacles().length,0);
 // Changing lobby size keeps the physical resolution, including outlying piers.
 cam.exitRoam();
 const classic=state;
 const large=island(24,true);
 state={...classic,board:large,robber:large.tiles.findIndex(t=>!t.number),trails:{},sites:{},
   players:Array.from({length:6},(_,i)=>({id:String(i),color:'#ea4422'}))};
 rebuildScene(state.board);
 cam.resize(1200,800,state.board);
 assert.equal(atlasSize,640);
 assert.equal(piers.length,11);
 assert.equal(atlasRadius*2/atlasSize,12/512);
 assert(staticShade.every(Number.isFinite),'all expanded shadows in range');
 for(const {x,y} of state.board.vertices){
  assert(groundHeight(x,y)>-.18);
  const image=cam.project(x,y);
  assert(image.every(v=>v>0&&v<100),'all vertices visible');
 }
 for(const port of state.board.ports){
  const {point}=portFrame(state.board,port);
  for(let i=0;i<=60;i++){
   const [x,,z]=point(0,0,.08+.01*i);
   assert(cam.canStand(x,z),'walkable expanded pier at '+x+','+z);
  }
 }
 const starts=[];
 for(const seat of state.players){
  seat.id='me';
  const spawn=cam.roamSpawn([]);
  assert(spawn&&cam.canStand(spawn.x,spawn.z));
  assert(starts.every(p=>Math.hypot(p.x-spawn.x,p.z-spawn.z)>=.14),'distinct simultaneous spawns');
  starts.push(spawn);
  seat.id=String(starts.length-1);
 }
 state=classic;
 rebuildScene(state.board);
 assert.equal(atlasSize,512);
 assert.equal(piers.length,9);
 assert.equal(atlasRadius,6);
 console.log('Passed expanded piers, six spawns, size changes, step and slide clearance, trees, mushrooms, wheat, buildings, robber, road junctions and moving dice.',{rocks,steps,fields,tiny});
`);
scene(assert,crypto,window,id=>id==='board'?board:{clientWidth:0},()=>({matches:false}));
