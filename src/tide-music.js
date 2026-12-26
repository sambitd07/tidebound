// Two lazy media channels share the user's music gain. The previous cue stays
// audible while its successor starts, including while the network is slow.
window.TideMusic = (() => {
  const alternative = {meadow:'calm_turns', grove:'island_setup', harbor:'main_theme'};
  // Only the optional cues present in this build can be requested.
  const packaged = new Set(window.TideTracks || []);
  const retryAfter = new Map();
  let game, position, gain=0, channels=[], watch, fade, target='';
  let location='', candidate='', entered=0, switched=0, exploring=false;
  let event='', until=0, coastline=[], chart;
  const now=()=>performance.now();

  function distanceToEdge(x,z,board,{a,b}) {
    const from=board.vertices[a], to=board.vertices[b];
    const dx=to.x-from.x, dz=to.y-from.y;
    const t=Math.max(0,Math.min(1,((x-from.x)*dx+(z-from.y)*dz)/(dx*dx+dz*dz)));
    return Math.hypot(x-from.x-t*dx,z-from.y-t*dz);
  }

  function region(s,base) {
    const [x,,z]=base, {board}=s;
    if (chart!==board) {
      chart=board;
      coastline=(board.edges||[]).filter(e=>
        board.tiles.filter(t=>t.ids.includes(e.a)&&t.ids.includes(e.b)).length===1);
    }
    for(const id of Object.keys(s.sites)) {
      const v=board.vertices[id];
      if(Math.hypot(x-v.x,z-v.y)<.48) return 'trading_market';
    }
    if(board.ports.some(e=>distanceToEdge(x,z,board,e)<.68) ||
       coastline.some(e=>distanceToEdge(x,z,board,e)<.28)) return 'harbor';
    let tile, nearest=Infinity;
    for(const t of board.tiles) {
      const d=Math.hypot(x-t.x,z-t.y);
      if(d<nearest){nearest=d;tile=t;}
    }
    if(nearest>1.02) return 'harbor';
    const night=(window.TideLight?.current().daylight??1)<.21;
    if(tile.kind==='timber') return 'grove';
    if(tile.kind==='wool'||tile.kind==='grain') return night?'grove':'meadow';
    if(tile.kind==='ore') return night?'calm_turns':'final_points';
    return night?'grove':'calm_turns';
  }

  function localTheme(time) {
    const roam=game && position?.();
    const base=roam?.base || roam?.eye;
    if(!base) {
      exploring=false;
      location=candidate='';
      return '';
    }
    const next=region(game,base);
    if(!exploring) {
      exploring=true;
      location=candidate=next;
      switched=entered=time;
    }
    if(next!==candidate){candidate=next;entered=time;}
    // Crossing a corner or glancing past a pier should not restart a cue.
    if(next!==location && time-entered>=1800 && time-switched>=6500) {
      location=next;
      switched=time;
    }
    return location;
  }

  function theme(time) {
    const local=localTheme(time);
    if(!game) return 'main_theme';
    if(game.phase==='finished') return '';
    if(game.phase==='discard'||game.phase==='robber') return 'robber_ominous';
    if(game.players.some(p=>p.points>=8)) return 'final_points';
    if(time<until) return event;
    if(game.offers.length) return 'trading_market';
    if(local) return local;
    if(game.phase==='lobby') return 'main_theme';
    if(game.phase.startsWith('found')) return 'island_setup';
    return 'calm_turns';
  }

  function noteEvents(s,action) {
    if(!s || !game || game.code!==s.code) {
      event=location=candidate='';
      until=0;
      exploring=false;
      return;
    }
    if((s.longest&&s.longest!==game.longest)||(s.largest&&s.largest!==game.largest)) {
      event='final_points';
      until=now()+18000;
    } else if(!s.phase.startsWith('found') && (
      ['offer','market','accept','camp','haven'].includes(action) ||
      (s.offers.length>game.offers.length) ||
      (s!==game && Object.keys(s.sites).some(id=>s.sites[id].level!==game.sites[id]?.level)))) {
      if(event==='final_points'&&now()<until) return;
      event='trading_market';
      until=now()+12000;
    }
  }

  function remove(channel) {
    const index=channels.indexOf(channel);
    if(index<0) return;
    channels.splice(index,1);
    const audio=channel.audio;
    audio.onerror=null;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
  }

  function silence() {
    clearInterval(fade);
    clearInterval(watch);
    fade=watch=null;
    target='';
    for(const channel of [...channels]) remove(channel);
  }

  function gains() {
    for(const channel of channels) channel.audio.volume=gain*channel.weight;
  }

  function fail(channel,error) {
    if(!channels.includes(channel)) return;
    // A denied play() concerns the interaction, not the media. Keep the
    // old bed running and retry on the next score update without blacklisting.
    if(error?.name==='NotAllowedError') {
      remove(channel);
      clearInterval(watch);
      watch=null;
      return;
    }
    retryAfter.set(channel.name,now()+45000);
    remove(channel);
    clearInterval(fade);
    fade=null;
    if(channels.length && !channels[0].loading) {
      channels[0].weight=1;
      gains();
    }
    choose();
  }

  function begin(channel) {
    if(!channels.includes(channel)) return;
    channel.loading=false;
    const previous=channels.find(c=>c!==channel);
    let step=0;
    const steps=previous?40:15;
    clearInterval(fade);
    fade=setInterval(()=>{
      const t=++step/steps;
      channel.weight=t*t*(3-2*t);
      if(previous) previous.weight=1-channel.weight;
      gains();
      if(step>=steps) {
        clearInterval(fade);
        fade=null;
        if(previous) remove(previous);
      }
    },60);
  }

  function choose() {
    const time=now();
    if(!gain || document.hidden || game?.phase==='finished') {
      silence();
      return;
    }
    if(!watch) watch=setInterval(choose,500);
    const cue=theme(time);
    target=packaged.has(cue) ? cue : (alternative[cue] || cue);
    const name=[target,alternative[target],'calm_turns','main_theme']
      .find(id=>id && !(retryAfter.get(id)>time));
    const loading=channels.find(c=>c.loading);
    if(loading && time-loading.started>9000) return fail(loading);
    if(!name) return;
    if(loading && loading.name!==name) remove(loading);
    if(channels.some(c=>c.name===name)||channels.length===2) return;
    const audio=new Audio();
    const channel={audio,name,weight:0,loading:true,started:time};
    channels.push(channel);
    audio.loop=true;
    audio.volume=0;
    audio.onerror=()=>fail(channel);
    audio.src='/catan/audio/'+name+'.mp3';
    try {
      audio.play().then(()=>begin(channel),error=>fail(channel,error));
    } catch(error) {
      fail(channel,error);
    }
  }

  function update(s,options) {
    noteEvents(s,options.action);
    game=s;
    position=options.position;
    gain=options.gain;
    gains();
    choose();
  }
  function status() {
    return {target,channels:channels.map(({name,audio})=>({name,volume:audio.volume,paused:audio.paused}))};
  }
  return {update,status};
})();
