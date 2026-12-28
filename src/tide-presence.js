// Direct movement snapshots and the room relay share a single render clock.
// Keep game turns and chat on their existing authenticated polling cadence.
window.TidePresence = (() => {
 const tracks=new Map(), direct=new Map();
 const fields=['x','y','z','heading','pitch','gait','sprint','slide','jumpHeight','stridePhase','moveForward','moveRight','punch','fall','hitX','hitZ'];
 const relayPeriod=160, relayDelay=190;
 let session;
 function pose(){
  const p=cam.roam, [x,y,z]=p.base;
  const data={x,y,z,pitch:p.lookPitch??p.pitch,grounded:p.grounded,...window.TideCombat?.local()};
  delete data.active;
  for(const field of fields)data[field]=Math.round((data[field]??p[field]??0)*10000)/10000;
  return data;
 }
 function ingest(rows,now){
  const seen=new Set();
  for(const {id,seq,age,frames} of rows){
   if(!frames?.length||age>=5000||id==='me'||!state.players.some(p=>p.id===id))continue;
   seen.add(id);
   const track=tracks.get(id)??{queue:[],seq:-1};
   if(seq<=track.seq)continue;
   const q=track.queue, end=frames.at(-1).t;
   const until=now-age, prev=q.at(-1);
   if(prev&&until-prev.time>1500)q.length=0;
   for(const frame of frames){
    const time=until-end+frame.t;
    if(!q.length||time>q.at(-1).time)q.push({swing:0,punch:0,fall:0,hitX:0,hitZ:0,...frame,time,id});
   }
   if(q.length>32)q.splice(0,q.length-32);
   track.seq=seq;
   track.expires=until+5000;
   tracks.set(id,track);
  }
  for(const id of tracks.keys())if(!seen.has(id)){
   // Connected players can let their database lease expire.
   if(session?.rtc?.connected(id))seen.add(id);
   else{tracks.delete(id);direct.delete(id)}
  }
  return [...seen];
 }
 function redrawQuiet(){
  if(matchMedia('(prefers-reduced-motion: reduce)').matches)drawBoard(true);
 }
 function receive(s,id,frame){
  if(session!==s||!tracks.has(id))return;
  const now=performance.now();
  let stream=direct.get(id);
  if(!stream||now-stream.arrival>950){
   stream={queue:[],delay:64,jitter:0,offset:now-frame.t};
   direct.set(id,stream);
  }
  const q=stream.queue, prev=q.at(-1);
  if(prev){
   const dt=frame.t-prev.t;
   if(dt<=0)return;
   // Estimate the peers' clock offset from low-delay packets. Network jitter
   // changes the buffer, never the spacing between animation samples.
   const variation=Math.abs((now-stream.arrival)-dt);
   stream.jitter+=(Math.min(60,variation)-stream.jitter)*.12;
   stream.delay+=((58+Math.min(50,stream.jitter*2))-stream.delay)*.12;
   const transit=now-frame.t;
   stream.offset+=Math.max(-2,Math.min(.15,transit-stream.offset));
   // Heartbeats can be hundreds of milliseconds apart. Start the next
   // motion at the end of the pause instead of stretching it over the gap.
   if(dt>140)q.push({...prev,t:frame.t-33});
  }
  q.push({...frame,id});
  if(q.length>16)q.splice(0,q.length-16);
  stream.arrival=now;
  tracks.get(id).expires=now+5000;
  redrawQuiet();
 }
 function sample(q,time,key){
  while(q.length>2&&q[1][key]<=time)q.shift();
  const [a,b]=q;
  if(!b||time<=a[key])return a;
  const span=b[key]-a[key], late=time-b[key];
  const f=Math.min(1,(time-a[key])/span);
  const result={id:a.id,swing:f<.5?a.swing:b.swing,grounded:f<.5?a.grounded:b.grounded};
  for(const field of fields){
   // Progress wraps to zero at rest. Do not play a strike in reverse.
   if(field==='punch'&&a.swing!==b.swing){
    result.punch=f<.5?a.punch:b.punch;
    continue;
   }
   let diff=b[field]-a[field];
   if(field==='heading'||field==='stridePhase')diff=Math.atan2(Math.sin(diff),Math.cos(diff));
   result[field]=a[field]+f*diff;
  }
  // Bridge a lost packet with bounded horizontal motion; never predict a
  // jump, position beyond a long gap, or a player who has stopped.
  if(late>0&&span>=10&&span<110&&(b.gait>.1||b.slide>.1||!b.grounded)){
   const dx=b.x-a.x,dz=b.z-a.z;
   const factor=Math.min(45,late)/Math.max(span,Math.hypot(dx,dz)*900);
   result.x+=dx*factor;result.z+=dz*factor;
  }
  return result;
 }
 // Passive seats use only the latest batch attached to the existing room
 // refresh. Keep this playback separate from the interactive combat stream:
 // entering Explore must never rewind or forward a spectator snapshot.
 const boardTracks=new Map();
 function forget(id){
  clearTimeout(boardTracks.get(id)?.timer);
  boardTracks.delete(id);
 }
 function clearBoard(){
  for(const id of boardTracks.keys())forget(id);
 }
 function board(snapshot){
  if(!state||state.code!==snapshot.code||session||cam.roam||document.hidden||
     !Array.isArray(snapshot.peers))return;
  const now=performance.now(), seen=new Set();
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  for(const {id,seq,age,frames} of snapshot.peers){
   if(id==='me'||!state.players.some(p=>p.id===id)||!frames?.length||age>=5000)continue;
   seen.add(id);
   const previous=boardTracks.get(id);
   if(previous?.room===snapshot.code&&previous.seq>=seq)continue;
   const from=previous?.room===snapshot.code&&previous.expires>now?
     sample(previous.queue,now,'time'):null;
   const q=[];
   const last=frames.at(-1);
   const quiet={gait:0,sprint:0,moveRight:0,moveForward:0,punch:0,swing:0};
   const point=p=>({swing:0,punch:0,fall:0,hitX:0,hitZ:0,...p,id});
   if(reduced||age>2500){
    q.push({...point(last),...quiet,time:now});
   }else{
    // Interpolate only between authenticated samples. Bridge the gap before
    // this batch, replay its original cadence, then ease the walker to rest.
    const first=frames[0];
    let start=now;
    if(from){
     q.push({...from,time:now});
     start+=Math.min(1350,250+680*Math.hypot(first.x-from.x,first.z-from.z));
    }
    for(const p of frames)q.push({...point(p),time:start+p.t-first.t});
    q.push({...point(last),...quiet,time:q.at(-1).time+215});
   }
   forget(id);
   // The next normal room refresh clears a departed player immediately.
   // Allow one full polling/backoff cycle if that refresh stalls offline.
   const lease=snapshot.phase==='finished'?16500:snapshot.phase==='lobby'?11000:6500;
   const track={queue:q,room:snapshot.code,seq,expires:now+lease};
   track.timer=setTimeout(()=>{
    if(boardTracks.get(id)!==track)return;
    forget(id);
    redrawQuiet();
   },lease);
   boardTracks.set(id,track);
  }
  for(const id of boardTracks.keys())if(!seen.has(id))forget(id);
  redrawQuiet();
 }
 function boardPeers(now){
  const list=[];
  for(const [id,t] of boardTracks){
   if(!state||state.code!==t.room||now>=t.expires||!state.players.some(p=>p.id===id)){
    forget(id);continue;
   }
   list.push(sample(t.queue,now,'time'));
  }
  return list;
 }
 function peers(){
  if(!cam.roam)return boardPeers(performance.now());
  const now=performance.now(), list=[];
  for(const [id,track] of tracks){
   if(now>=track.expires){tracks.delete(id);direct.delete(id);continue}
   const stream=direct.get(id);
   const live=stream&&now-stream.arrival<950;
   const target=live?sample(stream.queue,now-stream.offset-stream.delay,'t'):
     sample(track.queue,now-(session?.relayDelay??relayDelay),'time');
   const prev=track.last;
   // Blend short timeline corrections at a frame-rate independent rate.
   // Skip long pauses and actual respawns.
   if(prev&&now-track.paint<180&&Math.hypot(target.x-prev.x,target.z-prev.z)<.5){
    const amount=1-Math.exp(-(now-track.paint)/(live?12:32));
    const out={id,swing:target.swing,grounded:target.grounded};
    for(const field of fields){
     if(field==='punch'&&prev.swing!==target.swing){out.punch=target.punch;continue}
     let diff=target[field]-prev[field];
     if(field==='heading'||field==='stridePhase')diff=Math.atan2(Math.sin(diff),Math.cos(diff));
     out[field]=Math.abs(diff)<.00001?target[field]:prev[field]+amount*diff;
    }
    track.last=out;
   }else track.last=target;
   track.paint=now;
   list.push(track.last);
  }
  return list;
 }
 function post(room,frames,leave=false,signal,signals){
  return fetch('/catan/api',{method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({type:'presence',room,frames,leave:leave||undefined,signals:signals?.length?signals:undefined}),keepalive:leave,signal});
 }
 function stop(){
  clearBoard();
  const s=session;
  if(!s)return;
  session=null;
  clearInterval(s.timer);
  s.request?.abort();
  s.rtc?.close();
  tracks.clear();direct.clear();
  if(s.poll!==undefined)post(s.room,[],true).catch(()=>{});
 }
 async function tick(s){
  if(s!==session)return;
  if(document.hidden||!cam.roam||state?.code!==s.room)return stop();
  if(tracks.size)window.TideCombat?.observe(peers());
  const now=performance.now(), frame=pose();
  s.rtc?.send({...frame,t:now});
  if(now-s.samples.at(-1)?.t<1)s.samples.pop();
  s.samples.push({...frame,t:now});
  if([...tracks.values()].some(t=>now>=t.expires)){
   peers();redrawQuiet();
  }
  while(now-s.samples[0].t>900)s.samples.shift();
  // Decimate quiet history without losing a brief movement between polls.
  if(s.samples.length>10){
   let index=1,span=Infinity;
   for(let i=1;i<s.samples.length-1;i++){
    const dt=s.samples[i+1].t-s.samples[i-1].t;
    if(dt<span){span=dt;index=i}
   }
   s.samples.splice(index,1);
  }
  if(s.request||now<s.next)return;
  const linked=tracks.size>0&&[...tracks.keys()].every(id=>s.rtc?.connected(id));
  // Once every other seat has a live channel, no discovery is necessary.
  // Roster changes still arrive via normal game synchronization.
  if((state.players.length===1&&!tracks.size)||
     (linked&&state.players.every(p=>p.id==='me'||s.rtc.connected(p.id)))){
   s.samples.length=0;
   s.sleeping=true;
   s.relaySince=null;
   return;
  }
  if(s.sleeping){s.sleeping=false;s.retry=true;s.sent=-Infinity}
  const changed=s.samples.some(sample=>fields.some(k=>sample[k]!==s.last?.[k])||sample.grounded!==s.last?.grounded||sample.swing!==s.last?.swing);
  const signals=s.rtc?.drain()||[];
  // Keep D1 out of the fast path. Briefly poll faster during negotiation,
  // then bound sustained relay traffic on networks that block WebRTC.
  if(linked||!tracks.size)s.relaySince=null;
  else s.relaySince??=now;
  const sustained=s.relaySince!=null&&now-s.relaySince>=10000;
  // A passive seat cannot discover the walker through WebRTC. Maintain a
  // low-rate relay snapshot even if all other explorers have direct links.
  const passive=linked||!tracks.size;
  // Bound total relay requests per room when direct connections fail.
  // At six seats this keeps two hours of sustained movement below 66k POSTs.
  const period=sustained?Math.max(300,state.players.length*110):relayPeriod;
  s.relayDelay=period+30;
  const interval=passive?(!linked&&now-s.started<3000?540:1600):period;
  if(!signals.length&&!s.retry&&now-s.poll<interval)return;
  const send=changed||now-s.sent>2000||(passive&&interval===1600)||signals.length>0||s.retry;
  s.poll=now;
  const start=s.samples[0].t;
  const frames=send?s.samples.map(p=>({...p,t:Math.round(p.t-start)})):[];
  s.samples=[];
  s.request=new AbortController();
  const timeout=setTimeout(()=>s.request?.abort(),3000);
  try{
   const response=await post(s.room,frames,false,s.request.signal,signals);
   if(!response.ok)throw Error('Presence unavailable');
   const data=await response.json();
   if(s!==session)return;
   if(send&&!data.skipped){s.last=frame;s.sent=now}
   s.retry=!!data.skipped;
   const ids=ingest(data.peers,performance.now());
   s.rtc?.update(ids,data.signals||[]);
   if(tracks.size)cam.avoidSpawnOverlap?.(peers());
   s.backoff=0;
   s.next=now+relayPeriod;
   redrawQuiet();
  }catch{
   s.backoff=Math.min(8000,(s.backoff||500)*2);
   s.next=performance.now()+s.backoff;
  }finally{
   clearTimeout(timeout);
   s.request=null;
  }
 }
 function sync(){
  if(!cam.roam||!state||document.hidden)return stop();
  if(session?.room===state.code)return;
  stop();
  const s=session={room:state.code,started:performance.now(),samples:[],next:0,sent:-Infinity};
  s.rtc=window.TideRealtime?.create({
   self:state.players.findIndex(p=>p.id==='me'),room:s.room,
   onPose:(id,frame)=>receive(s,id,frame),
   onClose:id=>{
    if(session!==s)return;
    direct.delete(id);
    tracks.delete(id);
    s.retry=true;
    redrawQuiet();
   }
  });
  s.timer=setInterval(()=>tick(s),33);
  tick(s);
 }
 document.getElementById('game').addEventListener('roamchange',sync);
 document.addEventListener('visibilitychange',sync);
 window.addEventListener('pagehide',stop);
 window.addEventListener('pageshow',sync);
 return {peers,stop,board};
})();
