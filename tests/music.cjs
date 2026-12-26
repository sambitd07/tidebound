// Run with node tests/music.cjs. Exercise the real controller with fake media
// and a monotonic clock. No network, real playback, or wall-clock delay.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../src/tide-music.js'),'utf8');

function harness(tracks=['meadow','harbor','grove']) {
  let now=0,serial=0,where=null,daylight=1;
  const timers=new Map(), played=[], unavailable=new Set(), pending=new Map();
  class Audio {
    constructor(){this.paused=true;this.volume=1;}
    play(){
      assert.equal(this.volume,0,'start silently');
      assert(this.loop);
      const name=this.src.match(/^\/catan\/audio\/(\w+)\.mp3$/)[1];
      played.push(name);
      if(env.blocked)return Promise.reject({name:'NotAllowedError'});
      if(unavailable.has(name))return Promise.reject(Error('network failure'));
      this.paused=false;
      if(pending.has(name))return new Promise(resolve=>pending.set(name,resolve));
      return Promise.resolve();
    }
    pause(){this.paused=true;}
    removeAttribute(k){delete this[k];}
    load(){}
  }
  const env={
    TideTracks:tracks,Audio,document:{hidden:false},performance:{now:()=>now},
    TideLight:{current:()=>({daylight})},
    setInterval(fn,ms){timers.set(++serial,{fn,ms,next:now+ms});return serial;},
    clearInterval(id){timers.delete(id);}
  };
  env.window=env;
  vm.runInNewContext(source,env,{filename:'tide-music.js'});
  const music=env.TideMusic;
  async function tick(delta) {
    const end=now+delta;
    for(;;){
      await Promise.resolve();
      const next=[...timers.values()].sort((a,b)=>a.next-b.next)[0];
      if(!next||next.next>end)break;
      now=next.next;next.next+=next.ms;next.fn();
      const list=music.status().channels;
      assert(list.length<=2,'too many music channels');
      assert(list.every(c=>c.volume>=0&&c.volume<=.045),'gain outside slider range');
    }
    now=end;
  }
  const update=(s,gain=.0225,action)=>music.update(s,{gain,action,position:()=>where});
  const move=(x,z)=>{where=x==null?null:{base:[x,.23,z]};};
  const level=()=>music.status().channels.reduce((sum,c)=>sum+c.volume,0);
  const name=()=>music.status().channels.at(-1)?.name;
  return {env,update,tick,music,played,unavailable,pending,timers,move,level,name,night(){daylight=0;}};
}

const game={
  code:'ABC123',phase:'build',players:[{points:3},{points:6}],offers:[],sites:{},
  board:{
    tiles:[{x:0,y:0,kind:'grain',ids:[0,1]},{x:1.732,y:0,kind:'timber',ids:[2,3]}],
    vertices:[{x:0,y:-.9},{x:.5,y:-.9},{x:1.7,y:.8},{x:2.2,y:.8}],
    ports:[{a:0,b:1}],edges:[{a:0,b:1},{a:2,b:3}]
  }
};
async function mixing(){
  const h=harness();
  h.update(null,0);
  assert.equal(h.played.length,0);
  h.update(null);
  await h.tick(950);
  assert.equal(h.name(),'main_theme');
  assert.equal(h.level(),.0225);
  h.update(game);
  await h.tick(1200);
  const pair=h.music.status().channels;
  assert.equal(pair.length,2);
  assert(pair.every(c=>Math.abs(c.volume-.01125)<1e-8));
  h.update(game,.036);
  assert.equal(h.level(),.036);
  await h.tick(2000);
  for(let i=0;i<20;i++)h.update({...game},.036);
  assert.deepEqual(h.played,['main_theme','calm_turns']);
  h.update(game,0);
  assert.equal(h.timers.size,0);
  assert.equal(h.level(),0);
  h.update(game,.009);
  await h.tick(1000);
  assert.equal(h.level(),.009);
  h.env.document.hidden=true;
  h.update(game);
  assert.equal(h.level(),0);
  assert.equal(h.timers.size,0);
}
async function locations(){
  const h=harness();
  h.move(0,0);h.update(game);await h.tick(1000);
  assert.equal(h.name(),'meadow');
  for(let i=0;i<8;i++){h.move(i%2?0:1.732,0);await h.tick(1100);}
  assert.deepEqual(h.played,['meadow'],'alternating over border switched music');
  h.move(1.732,0);await h.tick(5100);
  assert.equal(h.name(),'grove');
  h.move(0,-.7);await h.tick(7500);
  assert.equal(h.name(),'harbor');
  h.move(1.78,.68);await h.tick(7500);
  assert.equal(h.name(),'harbor','shoreline');
  h.move(0,0);h.night();await h.tick(7500);
  assert.equal(h.name(),'grove');
  h.move(null);await h.tick(3200);
  assert.equal(h.name(),'calm_turns');
  h.update({...game,sites:{0:{level:1}}});
  await h.tick(3200);
  assert.equal(h.name(),'trading_market');
  h.move(0,-.8);await h.tick(16000);
  assert.equal(h.name(),'trading_market','standing near settlement');
}
async function events(){
  const h=harness();
  const hear=async (s,name,action)=>{
    h.update({...game,...s},.0225,action);
    await h.tick(3000);
    assert.equal(h.name(),name);
  };
  await hear({phase:'foundTrail'},'island_setup');
  await hear({phase:'discard'},'robber_ominous');
  await hear({phase:'robber'},'robber_ominous');
  await hear({offers:[{}]},'trading_market');
  await hear({},'trading_market','accept');
  await h.tick(13000);
  assert.equal(h.name(),'calm_turns');
  await hear({longest:'me'},'final_points');
  await h.tick(20000);
  assert.equal(h.name(),'calm_turns');
  await hear({players:[{points:8}]},'final_points');
  await hear({phase:'finished'},undefined);
  assert.equal(h.timers.size,0);
}
async function packagedTracks(){
  for(const tracks of [[],['meadow'],['harbor','grove'],['grove','harbor','meadow']]) {
    const h=harness(tracks);
    const scene={...game,board:{...game.board,tiles:[...game.board.tiles,{x:3.464,y:0,kind:'ore',ids:[]}]}};
    const hear=async(x,z,track)=>{
      h.move(x,z);h.update(scene);
      await h.tick(9500);
      assert.equal(h.music.status().target,track);
      assert.equal(h.name(),track);
    };
    await hear(0,0,tracks.includes('meadow')?'meadow':'calm_turns');
    await hear(1.732,0,tracks.includes('grove')?'grove':'island_setup');
    await hear(1.7,.78,tracks.includes('harbor')?'harbor':'main_theme');
    await hear(3.464,0,'final_points');
    for(const id of ['meadow','harbor','grove']) {
      assert.equal(h.played.includes(id),tracks.includes(id),'Requested an unbundled cue: '+id);
    }
  }
}
async function recovery(){
  const h=harness();
  h.env.blocked=true;
  h.update(game);await h.tick(5000);
  assert.deepEqual(h.played,['calm_turns'],'autoplay restriction must not blacklist the whole score');
  h.env.blocked=false;
  h.played.length=0;
  h.update(game);await h.tick(1200);
  h.unavailable.add('meadow');h.move(0,0);
  await h.tick(6000);
  assert.equal(h.level(),.0225);
  assert.deepEqual(h.played,['calm_turns','meadow']);
  h.unavailable.clear();await h.tick(46000);
  assert.equal(h.name(),'meadow');
  h.pending.set('harbor',null);h.move(0,-.7);
  await h.tick(4000);
  assert.equal(h.level(),.0225,'old channel should play while buffering');
  await h.tick(11500);
  assert.equal(h.name(),'main_theme','buffer timeout should select fallback');
  h.pending.get('harbor')();
  await h.tick(4000);
  assert.equal(h.name(),'main_theme','late play promise resurrected an old channel');
  assert.equal(h.level(),.0225);
}
(async()=>{
  await mixing();await locations();await events();await recovery();await packagedTracks();
  console.log('Passed asset manifests, lazy score, live gain, crossfade, mute, biome hysteresis, settlements, events and retry.');
})().catch(e=>{console.error(e);process.exitCode=1;});
