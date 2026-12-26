/*
 * Run with node tests/dice.cjs. No browser, GPU, real time, or dependencies.
 * Inspect the triangle stream that the renderer receives, independently of
 * face labels, game-state totals, or the implementation's rotation math.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname,'../src',file),'utf8');
const source = read('tide-dice.js');
const rules = read('worker.template.js');
const engine = rules.slice(rules.indexOf('const GOODS='),rules.indexOf('function publicId'));
const board = new Function('crypto',engine+'\nreturn island()')(crypto);
const elevations = [.02, .14, .31];
const eps = 0.006;

// Keep timers and mesh time on the same monotonic clock. A skipped frame
// should not cause another sound or an early reveal on the next poll.
function client(floor=.2) {
  let now = 10000, serial = 0;
  const timers = new Map(), nodes = new Map(), sounds = [];
  const node = () => ({
    children: [], dataset: {}, style: {}, scrollTop: 0, scrollHeight: 0, clientHeight: 100,
    replaceChildren(...items) { this.children = items; },
    append(...items) { this.children.push(...items); },
    setAttribute(key,value) { this[key] = value; },
    removeAttribute(key) { delete this[key]; },
  });
  function get(id) {
    if (!nodes.has(id)) nodes.set(id,node());
    return nodes.get(id);
  }
  const env = {
    console, document: {getElementById:get, createElement:node}, performance: {now:()=>now},
    setTimeout(fn,ms) {
      const id = ++serial;
      timers.set(id,{at:now+ms,fn});
      return id;
    },
    clearTimeout(id) {timers.delete(id);},
    cam:{sx:7,sy:5,panX:0,panY:0,pitch:1,yaw:0},
    terrainHeight:()=>floor,
    effect:name=>sounds.push({name,time:now}),
    matchMedia:()=>({matches:false})
  };
  env.window = env;
  vm.runInNewContext(source,env,{filename:'tide-dice.js'});
  const dice = env.TideDice;
  function tick(ms) {
    const end = now + ms;
    for (;;) {
      const next = [...timers].sort((a,b)=>a[1].at-b[1].at)[0];
      if (!next || next[1].at>end) break;
      timers.delete(next[0]);
      now=next[1].at;
      next[1].fn();
    }
    now=end;
    return dice.mesh(now/1000,board);
  }
  return {dice,get,tick,sounds,cam:env.cam};
}
function state(a,b,round=1,turn=0) {
  return {code:'ABC123',board,round,turn,dice:a?[a,b]:null,phase:a?'build':'roll',
    transcript:a?['Player begins.','Player rolled '+a+' + '+b+' = '+(a+b)+'.']:['Player begins.'],
    previousTurn:[]};
}

function inspect(dice,mesh,expected,floor) {
  assert.ok(mesh?.length>0 && mesh.length%30===0, 'Expected a nonindexed xyz/rgb/material triangle stream');
  const bodies=Array.from(dice.bodies(),p=>({...p}));
  assert.equal(bodies.length,2);
  const [a,b]=bodies;
  const distance=Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
  assert.ok(distance>=a.r+b.r-eps,'Inscribed spheres overlap');
  const extents=bodies.map(()=>({bottom:Infinity,top:-Infinity,pips:new Set(),reach:-Infinity}));
  for(let i=0;i<mesh.length;i+=10){
    const x=mesh[i],y=mesh[i+1],z=mesh[i+2];
    assert.ok(Number.isFinite(x+y+z),'Non-finite die vertex');
    const along=((x-a.x)*(b.x-a.x)+(y-a.y)*(b.y-a.y)+(z-a.z)*(b.z-a.z))/distance;
    // Each standard cube has six faces and 21 pips, so their mesh sizes
    // match regardless of which two numbers they display.
    const j=i<mesh.length/2?0:1, d=bodies[j], e=extents[j];
    e.bottom=Math.min(e.bottom,y);
    e.top=Math.max(e.top,y);
    e.reach=Math.max(e.reach,j?distance-along:along);
    if(expected && i%30===0 && y>=d.y+d.r-eps &&
      Math.abs(mesh[i+3]-.12)<.01 && Math.abs(mesh[i+4]-.15)<.01 && Math.abs(mesh[i+5]-.10)<.01){
      // All triangles in a pip fan share a single center.
      e.pips.add(x+','+z);
    }
  }
  assert.ok(extents[0].reach+extents[1].reach<distance,'Dice intersect at the center plane');
  for(const [i,e] of extents.entries()){
    assert.ok(e.bottom>=floor-eps,'Die penetrated ground by '+(floor-e.bottom));
    if(expected){
      assert.ok(Math.abs(e.bottom-floor)<eps,'Settled die floats at '+e.bottom);
      assert.ok(Math.abs(e.top-floor-2*bodies[i].r)<2*eps,'Settled die tilted');
      assert.equal(e.pips.size,expected[i],'Wrong top face on die '+(i+1)+' for '+expected);
    }
  }
  return extents.map(e=>e.bottom-floor);
}
async function allFaces() {
  for(let a=1;a<=6;a++) for(let b=1;b<=6;b++){
    const floor=elevations[a%3];
    const {dice,tick,get,cam,sounds}=client(floor);
    // Exercise a full desktop map and a zoomed portrait viewport.
    if(b%2){
      Object.assign(get('board'),{clientWidth:390,clientHeight:600});
      Object.assign(cam,{sx:1.55,sy:2.38,panX:.9,panY:-.5,viewport:{left:20,right:370,top:40,bottom:580}});
    }
    cam.yaw=(a-1)*Math.PI/3;
    cam.pitch=.7+.1*b;
    dice.update(state());
    const result=state(a,b);
    const reveal=dice.update(result);
    assert.ok(dice.active());
    assert.ok(get('dice').hidden,'Revealed the roll before touchdown');
    assert.equal(get('transcript').children.length,1);
    // Sample both trajectories. After the first fall there must be a
    // rebound and a period of rest, with genuine angular motion en route.
    const heights=[[],[]], starts=[], spins=[0,0];
    for(let t=0;t<=1200;t+=20){
      const mesh=tick(t?20:0);
      if(t===0) for(let i=0;i<mesh.length;i+=10) {
        const z=mesh[i+2]*Math.cos(cam.yaw)-mesh[i]*Math.sin(cam.yaw);
        const projected=mesh[i+1]*Math.cos(cam.pitch)-z*Math.sin(cam.pitch)+cam.panY;
        assert.ok(projected>cam.sy,'Dice must enter the scene from above the viewport');
      }
      const clearance=inspect(dice,mesh,t===1200?[a,b]:null,floor);
      for(const [j,d] of Array.from(dice.bodies()).entries()){
        heights[j].push(clearance[j]);
        if(!t) starts.push({...d});
        spins[j]=Math.max(spins[j],(d.y-floor-clearance[j])/d.r);
      }
      if(t===200||t===800)assert.strictEqual(dice.update(state(a,b)),reveal);
      if(t===1200)assert.equal(get('diceStage').dataset.phase,'settled');
    }
    for(const [j,d] of Array.from(dice.bodies()).entries()){
      const h=heights[j];
      assert.ok(h[0]>.35 && h[0]>h[8],'Die did not drop');
      const impact=h.findIndex(x=>x<.085);
      assert.ok(impact>0 && Math.max(...h.slice(impact+1))>.1,'No bounce after landing');
      assert.ok(spins[j]>1.13,'Die did not tumble');
      assert.ok(Math.hypot(d.x-starts[j].x,d.z-starts[j].z)>.1,'No horizontal travel');
    }
    const held=dice.bodies().map(d=>({...d}));
    const delay=a+b===7 ? 600 : 200;
    tick(delay-1);
    assert.ok(get('dice').hidden,'Result revealed too early');
    tick(1);
    assert.ok(!get('dice').hidden,'Result not revealed on schedule');
    inspect(dice,tick(1000-delay),[a,b],floor);
    assert.deepEqual(dice.bodies().map(d=>({...d})),held,'Dice must remain still for a full second');
    assert.equal(tick(300),null);
    await reveal;
    assert.equal(get('dice').title,a+' + '+b+' = '+(a+b));
    assert.equal(get('transcript').children.at(-1).textContent,result.transcript.at(-1));
    assert.equal(dice.active(),false);
    assert.equal(get('diceStage').dataset.phase,undefined);
    dice.update(result);
    assert.ok(!tick(2000),'Poll replayed a settled throw');
    assert.deepEqual(sounds.map(s=>s.name),['dice_roll']);
    assert.ok(sounds[0].time>10300 && sounds[0].time<10600,'Audio out of sync with first impact');
  }
}

async function reconnect(){
  const {dice,get,tick,sounds}=client();
  const first=state(5,5);
  dice.update(first);
  assert.ok(!tick(0),'Should restore rather than replay');
  assert.equal(get('dice').title,'5 + 5 = 10');
  assert.deepEqual(sounds,[]);
  // A polling client can miss the interim null between identical results.
  const next=state(5,5,1,1);
  dice.update(next);
  assert.ok(tick(300));
  tick(1800);
  assert.equal(sounds.length,1);
  dice.update(state(5,5,2,1));
  assert.ok(tick(100));
  dice.reset();
  assert.ok(!tick(2000));
  assert.equal(sounds.length,1,'Reset left a pending sound');
  assert.ok(get('dice').hidden);
  dice.update(first);
  assert.ok(!tick(2000),'Room re-entry replayed a previous roll');
  assert.equal(sounds.length,1);
}
// A pending Promise alone does not keep Node alive.
const watchdog=setTimeout(()=>{throw Error('Dice tests did not complete')},30000);
(async()=>{
  await allFaces();
  await reconnect();
  console.log('Dice passed all 36 face pairs, fall, bounce, ground contact, sound, polling, cancellation and reconnect.');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>clearTimeout(watchdog));
