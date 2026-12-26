// Movement is independent of game turns. Batch short pose histories so the
// receiver can animate between updates without posting every rendered frame.
window.TidePresence = (() => {
 const tracks=new Map(), period=420, lag=period+80;
 const fields=['x','y','z','heading','pitch','gait','sprint','slide','jumpHeight','stridePhase','moveForward','moveRight'];
 let session;
 function pose(){
  const p=cam.roam, [x,y,z]=p.base;
  const data={x,y,z,grounded:p.grounded};
  for(const field of fields)data[field]=Math.round((data[field]??p[field])*10000)/10000;
  return data;
 }
 function ingest(peers,now){
  const seen=new Set();
  for(const {id,seq,age,frames} of peers){
   if(!frames?.length||age>=5000||id==='me'||!state.players.some(p=>p.id===id))continue;
   seen.add(id);
   const track=tracks.get(id)??{queue:[],seq:-1};
   if(seq<=track.seq)continue;
   const q=track.queue, end=frames.at(-1).t;
   const until=now-age, prev=q.at(-1);
   if(prev&&until-prev.time>1500)q.length=0;
   for(const frame of frames){
    const time=until-end+frame.t;
    if(!q.length||time>q.at(-1).time)q.push({...frame,time,id});
   }
   if(q.length>32)q.splice(0,q.length-32);
   track.seq=seq;
   track.expires=until+5000;
   tracks.set(id,track);
  }
  for(const id of tracks.keys())if(!seen.has(id))tracks.delete(id);
 }
 function peers(){
  const now=performance.now(), time=now-lag, list=[];
  for(const [id,track] of tracks){
   if(now>=track.expires){tracks.delete(id);continue}
   const q=track.queue;
   while(q.length>1&&q[1].time<=time)q.shift();
   const [a,b]=q;
   if(!b||a.time>=time){list.push(a);continue}
   const f=(time-a.time)/(b.time-a.time);
   const value={id,grounded:f<.5?a.grounded:b.grounded};
   for(const field of fields){
    let diff=b[field]-a[field];
    if(field==='heading'||field==='stridePhase')diff=Math.atan2(Math.sin(diff),Math.cos(diff));
    value[field]=a[field]+f*diff;
   }
   list.push(value);
  }
  return list;
 }
 function post(room,frames,leave=false,signal){
  return fetch('/catan/api',{method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({type:'presence',room,frames,leave:leave||undefined}),keepalive:leave,signal});
 }
 function stop(){
  const s=session;
  if(!s)return;
  session=null;
  clearInterval(s.timer);
  s.request?.abort();
  tracks.clear();
  post(s.room,[],true).catch(()=>{});
 }
 async function tick(s){
  if(s!==session)return;
  if(document.hidden||!cam.roam||state?.code!==s.room)return stop();
  const now=performance.now(), frame=pose();
  if(now-s.samples.at(-1)?.t<1)s.samples.pop();
  s.samples.push({...frame,t:now});
  if([...tracks.values()].some(t=>now>=t.expires)){
   peers();
   if(matchMedia('(prefers-reduced-motion: reduce)').matches)drawBoard(true);
  }
  while(s.samples.length>10||now-s.samples[0].t>900)s.samples.shift();
  if(s.request||now<s.next)return;
  const changed=s.samples.some(sample=>fields.some(k=>sample[k]!==s.last?.[k])||sample.grounded!==s.last?.grounded);
  if(!changed&&!tracks.size&&now-s.poll<900)return;
  const send=changed||now-s.sent>2100;
  s.poll=now;
  const start=s.samples[0].t;
  const frames=send?s.samples.map(p=>({...p,t:Math.round(p.t-start)})):[];
  s.samples=[];
  s.request=new AbortController();
  const timeout=setTimeout(()=>s.request?.abort(),3000);
  try{
   const response=await post(s.room,frames,false,s.request.signal);
   if(!response.ok)throw Error('Presence unavailable');
   const data=await response.json();
   if(s!==session)return;
   if(send&&!data.skipped){s.last=frame;s.sent=now}
   ingest(data.peers,performance.now());
   if(tracks.size)cam.avoidSpawnOverlap?.(peers());
   s.backoff=0;
   s.next=now+period;
   if(matchMedia('(prefers-reduced-motion: reduce)').matches)drawBoard(true);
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
  const s=session={room:state.code,samples:[],next:0,sent:-Infinity};
  s.timer=setInterval(()=>tick(s),period/9);
  tick(s);
 }
 document.getElementById('game').addEventListener('roamchange',sync);
 document.addEventListener('visibilitychange',sync);
 window.addEventListener('pagehide',stop);
 window.addEventListener('pageshow',sync);
 return {peers,stop};
})();
