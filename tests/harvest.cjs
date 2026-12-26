// No browser required. Run with node tests/harvest.cjs.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const assert=require('node:assert/strict');
const source=fs.readFileSync(path.join(__dirname,'../src/tide-harvest.js'),'utf8');
let time=0,serial=0,layer=null,reduced=false,origin=0;
const queued=new Map(), draws=[],frames=[];
const board={clientWidth:960,clientHeight:560};
const sites={0:{owner:'me',level:2},1:{owner:'b',level:1},2:{owner:'b',level:2}};
const previous={code:'R',round:1,turn:1,dice:null};
const rolled={...previous,dice:[3,3],robber:1,sites,
  players:[{id:'me',color:'#ffee55'},{id:'b',color:'#6699ee'}],
  board:{
    tiles:[
      {x:0,y:0,ids:[0,1],number:6,kind:'timber'},
      {x:2,y:0,ids:[2],number:6,kind:'wool'},
      {x:-2,y:0,ids:[],number:6,kind:'grain'},
      {x:0,y:2,ids:[],number:8,kind:'ore'},
      {x:0,y:-2,ids:[2],number:6,kind:'clay'}
    ],
    vertices:[{x:1,y:0},{x:-.5,y:1},{x:1.5,y:-1}]
  },
  production:[{tile:0,at:0,count:2},{tile:0,at:1,count:1}]
};
const canvas={
  save(){},restore(){},setTransform(){},beginPath(){},closePath(){},moveTo(){},lineTo(){},
  clip(){},rect(){},stroke(){},fill(){},scale(){},rotate(){},ellipse(){},
  translate(x,y){draws.push([x,y]);},
  clearRect(){frames.push(draws.splice(0));}
};
const env={
  document:{
    hidden:false,
    getElementById:id=>id==='board'?board:{append(el){layer=el;}},
    createElementNS:()=>({dataset:{},style:{},getContext:()=>canvas,remove(){layer=null;}})
  },
  performance:{now:()=>time},
  requestAnimationFrame(fn){queued.set(++serial,fn);return serial;},
  cancelAnimationFrame(id){queued.delete(id);},
  matchMedia:()=>({matches:reduced})
};
env.window=env;
vm.runInNewContext(source,env);
const harvest=env.TideHarvest;
// It must be safe for the page to initialize before the renderer.
assert.equal(queued.size,0);
env.cam={sx:5,project:(x,z,y)=>[50+10*x+origin,50+10*z-y*7],viewport:{left:0,top:0,right:960,bottom:560}};
function tick(ms){
  time+=ms;
  const batch=[...queued.values()];
  queued.clear();
  for(const callback of batch)callback(time);
}
function start(next=rolled,old=previous){harvest.roll(old,next);}
function idle(){assert.equal(queued.size,0);assert.equal(layer,null);}
start(rolled,null);idle();
start(rolled,{...previous,code:'OTHER'});idle();
start(rolled,rolled);idle();
reduced=true;start();idle();reduced=false;harvest.reset();
env.document.hidden=true;start();idle();env.document.hidden=false;harvest.reset();
start({...rolled,dice:[3,4]});idle();harvest.reset();
start({...rolled,production:undefined});idle();harvest.reset();
start({...rolled,production:[],board:{...rolled.board,tiles:rolled.board.tiles.slice(0,2)}});
idle();harvest.reset();
start();
tick(1190);
assert.equal(layer,null,'no harvest before the dice settle');
tick(380);
assert.equal(layer.id,'harvest');
assert.equal(layer.dataset.sources,'0,2','only productive or unclaimed matching tiles');
assert.equal(layer.dataset.delivered,'3','city receives two and settlement one');
assert.equal(layer.dataset.roll,'3,3');
assert.match(layer.style.cssText,/pointer-events:none/);
assert.equal(draws.length,6,'two bursts, three flights, one unclaimed bloom');
const first=layer, from=draws[0][0];
start();tick(40);
assert.equal(first,layer,'polling should not recreate the canvas');
origin=10;tick(40);
assert.equal(draws[0][0]-from,96,'harvest must follow a camera pan');
origin=0;tick(650);
assert.ok(draws.some(([x])=>x===576),'landing pulse at the city');
tick(700);idle();
start();idle();
for(const kind of ['timber','grain','clay','wool','ore']){
  harvest.reset();
  const tile={...rolled.board.tiles[0],kind};
  start({...rolled,production:[{tile:0,at:0,count:1}],board:{...rolled.board,tiles:[tile]}});
  tick(1570);
  assert.equal(layer.dataset.delivered,'1','partial city payout');
  assert.equal(draws.length,2,'one flight and one burst');
  tick(1500);idle();
}
harvest.reset();start();tick(1400);harvest.reset();idle();
start();tick(1400);env.cam.roam={};tick(20);idle();env.cam.roam=null;
start({...rolled,turn:2},rolled);tick(1400);assert.ok(layer,'same result in a later turn');
env.document.hidden=true;tick(16);idle();
console.log('Harvest passed landing sync, all five goods, city and partial payouts, empty tiles, blocked tiles, shortage, camera, polling, motion preferences and cleanup.');
