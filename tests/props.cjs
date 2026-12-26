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
const scene=new Function('assert','crypto','window','$','matchMedia',engine+
 read('tide-camera')+read('tide-life')+read('tide-scenery')+dice+`
 const TideCamera=window.TideCamera;
 let state={board:island(),code:'ISLAND',players:[{id:'me',color:'#ea4422'}],sites:{},trails:{},robber:3};
 `+geometry+`
 rebuildScene(state.board);
 const {tiles,vertices,edges}=state.board;
 // A visible pebble too small for the old .078 clearance still blocks.
 let rocks=0,fields=0;
 for(let i=0;i<landscape.length;i+=stride){
  const x=landscape[i],z=landscape[i+2],y=landscape[i+1],tag=landscape[i+7];
  const h=groundHeight(x,z),solid=collisionHeight(x,z);
  if(h<.08)continue;
  if(tag===0&&y>h+.02&&solid<h+.07&&solid>=y){
   assert(!cam.canStand(x,z),'small stone is solid');rocks++
  }
  if(tag===-10&&y>.155&&cam.canStand(x,z))fields++;
 }
 assert(rocks>100,'small geological props present');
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
 const saved=verts;verts=[];
 foliageClusters(state.board,()=>{});
 const growth=new Float32Array(verts);verts=saved;
 addSolids(sweptHeights,growth);cam.worldChanged(atlasSize);
 let tiny=0;
 for(let i=0;i<growth.length;i+=stride){
  if(growth[i+7]!==0)continue;
  const x=growth[i],z=growth[i+2],y=growth[i+1];
  if(y>groundHeight(x,z)+.018){
   assert(!cam.canStand(x,z),'rigid mushroom');tiny++
  }
 }
 assert(tiny>0);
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
 console.log('Passed small props, mushrooms, wheat, buildings, robber, roads and moving dice.',{rocks,fields,tiny});
`);
scene(assert,crypto,window,()=>board,()=>({matches:false}));
