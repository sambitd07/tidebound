// Optional direct motion transport. Membership, signaling and all game
// actions stay on the authenticated room connection.
window.TideRealtime=(()=>{
 const label='tide-pose-v1', magic=0x54420100;
 // Preserve the 40-byte pose prefix. The extension carries four int16
 // action components, followed by an unsigned 32-bit swing sequence.
 const legacyBytes=40, packetBytes=52;
 const liveWindow=950;
 const fields=[
  ['x',-12,12,2000],['y',-8,8,2000],['z',-12,12,2000],
  ['heading',-6.29,6.29,5000],['pitch',-1.58,1.58,10000],
  ['gait',0,1,10000],['sprint',0,1,10000],['slide',0,1,10000],
  ['jumpHeight',0,5,5000],['stridePhase',0,6.29,5000],
  ['moveForward',-1,1,10000],['moveRight',-1,1,10000],
  ['punch',0,1,10000],['fall',0,1,10000],['hitX',-1,1,10000],['hitZ',-1,1,10000]
 ];
 function timestamp(t){return Number.isFinite(t)&&t>=0&&t<=Number.MAX_SAFE_INTEGER}
 function encode(frame,seq){
  if(!frame||!timestamp(frame.t)||typeof frame.grounded!=='boolean')return;
  const swing=frame.swing===undefined?0:frame.swing;
  if(!Number.isInteger(swing)||swing<0||swing>0xffffffff)return;
  const data=new DataView(new ArrayBuffer(packetBytes));
  data.setUint32(48,swing);
  data.setUint32(0,magic+Number(frame.grounded));
  data.setUint32(4,seq);
  data.setFloat64(8,frame.t);
  for(let i=0;i<fields.length;i++){
   const [key,min,max,scale]=fields[i];
   const v=16+i*2>=legacyBytes&&frame[key]===undefined?0:frame[key];
   if(!Number.isFinite(v)||v<min-.000001||v>max+.000001)return;
   data.setInt16(16+i*2,Math.round(v*scale))
  }
  return data
 }
 function equalPose(a,b){
  if(!b||a.getUint32(0)!==b.getUint32(0))return false;
  for(let i=16;i<packetBytes;i+=4)if(a.getUint32(i)!==b.getUint32(i))return false;
  return true
 }
 function decode(packet,peer){
  if(!(packet instanceof ArrayBuffer)||(packet.byteLength!==legacyBytes&&packet.byteLength!==packetBytes))return;
  const data=new DataView(packet),flags=data.getUint32(0),seq=data.getUint32(4),t=data.getFloat64(8);
  if((flags&~1)!==magic||!timestamp(t)||seq<=peer.sequence||t<=peer.time)return;
  const frame={grounded:!!(flags&1),t,swing:packet.byteLength===packetBytes?data.getUint32(48):0};
  for(let i=0;i<fields.length;i++){
   const [key,min,max,scale]=fields[i],offset=16+i*2;
   const value=offset<packet.byteLength?data.getInt16(offset)/scale:0;
   if(value<min||value>max)return;
   frame[key]=value
  }
  peer.sequence=seq;peer.time=t;
  return frame
 }
 function create({self,room,onPose,onClose}){
  const peers=new Map(),retry=new Map(),seen=new Map();
  const Peer=window.RTCPeerConnection;
  let closed=false,sequence=0;
  const noop=()=>{};
  if(!Peer||!window.crypto?.randomUUID||!Number.isInteger(self)||self<0){
   return {update:noop,drain:()=>[],send:noop,connected:()=>false,close:noop}
  }
  function seat(id){
   if(closed||!state||state.code!==room||id==='me')return -1;
   // A lobby explorer can still be connected when play order is shuffled.
   if(state.players[self]?.id!=='me')self=state.players.findIndex(p=>p.id==='me');
   if(self<0)return -1;
   return state.players.findIndex(player=>player.id===id)
  }
  function current(p){return peers.get(p.id)===p&&seat(p.id)>=0}
  function stale(p){
   if(p.live){p.live=false;onClose(p.id)}
  }
  function drop(p,failed=false){
   if(peers.get(p.id)!==p)return;
   peers.delete(p.id);
   if(failed){
    const delay=Math.min(30000,(retry.get(p.id)?.delay||750)*2);
    retry.set(p.id,{delay,until:performance.now()+delay})
   }
   p.finishICE?.();
   p.channel?.close();p.pc.close();
   stale(p)
  }
  function attach(p,channel){
   if(!current(p)||p.channel||channel.label!==label){channel.close();return}
   p.channel=channel;
   channel.binaryType='arraybuffer';
   channel.onopen=()=>{p.signal=null};
   channel.onclose=channel.onerror=()=>drop(p,true);
   channel.onmessage=event=>{
    if(!current(p))return;
    const frame=decode(event.data,p);
    if(!frame)return;
    p.received=performance.now();
    p.live=true;p.signal=null;
    retry.delete(p.id);
    // Identity comes exclusively from the room's authenticated signaling
    // envelope. A movement packet contains no player or room identifier.
    onPose(p.id,frame)
   }
  }
  // A single offer/answer includes the gathered candidates. No trickle
  // requests are needed. Bound the wait when a STUN server is unreachable.
  function gather(p){
   const pc=p.pc;
   if(pc.iceGatheringState==='complete')return;
   return new Promise(resolve=>{
    const finish=()=>{
     clearTimeout(timer);
     p.finishICE=pc.onicecandidate=pc.onicegatheringstatechange=null;
     resolve()
    };
    const timer=setTimeout(finish,4500);
    p.finishICE=finish;
    pc.onicecandidate=e=>{if(!e.candidate)finish()};
    pc.onicegatheringstatechange=()=>{if(pc.iceGatheringState==='complete')finish()}
   })
  }
  async function negotiate(p,offer){
   const pc=p.pc;
   if(offer)await pc.setRemoteDescription({type:'offer',sdp:offer.sdp});
   if(!current(p))return;
   const local=await (offer?pc.createAnswer():pc.createOffer());
   if(!current(p))return;
   await pc.setLocalDescription(local);
   if(!current(p))return;
   await gather(p);
   if(!current(p))return;
   const {type,sdp}=pc.localDescription;
   if(!sdp||sdp.length>24576)throw Error('Invalid session description');
   p.signal={to:p.id,type,sdp,key:p.key};
   p.nextSignal=0
  }
  function start(id,offer){
   let p;
   try{
    const key=offer?.key??window.crypto.randomUUID();
    const pc=new Peer({iceServers:[{urls:'stun:stun.cloudflare.com:3478'}]});
    p={id,key,pc,started:performance.now(),sequence:0,time:-1,received:-Infinity};
    peers.set(id,p);
    pc.onconnectionstatechange=pc.oniceconnectionstatechange=()=>{
     if(pc.connectionState==='failed'||pc.iceConnectionState==='failed'||pc.connectionState==='closed')drop(p,true)
    };
    if(offer)pc.ondatachannel=e=>attach(p,e.channel);
    else attach(p,pc.createDataChannel(label,{ordered:false,maxRetransmits:0}));
    negotiate(p,offer).catch(()=>drop(p,true))
   }catch{
    if(p)drop(p,true);
    else retry.set(id,{delay:15000,until:performance.now()+15000})
   }
  }
  function update(ids,signals=[]){
   if(closed)return;
   const now=performance.now(),active=new Set(ids.filter(id=>seat(id)>=0));
   for(const [key,until] of seen)if(now>=until)seen.delete(key);
   for(const id of retry.keys())if(!active.has(id))retry.delete(id);
   for(const p of peers.values()){
    if(!active.has(p.id)){drop(p);continue}
    if(now-p.received>=liveWindow)stale(p);
    if(now-Math.max(p.started,p.received)>15000)drop(p,true)
   }
   // Only the lower seat offers. Repeated mailbox responses cannot cause
   // glare, and an old answer cannot be attached to a fresh connection.
   for(const id of active)if(self<seat(id)&&!peers.has(id)&&!(retry.get(id)?.until>now))start(id);
   for(const signal of signals||[]){
    const {from:id,type,sdp,key}=signal;
    if(!active.has(id)||typeof key!=='string'||!key||typeof sdp!=='string'||!sdp||
       sdp.length>24576||/^m=(?!application )/im.test(sdp))continue;
    const ref=id+'/'+key;
    if(seen.has(ref))continue;
    const p=peers.get(id);
    if(type==='offer'&&self>seat(id)){
     if(p?.key===key)continue;
     seen.set(ref,now+20000);
     if(p)drop(p);
     start(id,signal)
    }else if(type==='answer'&&self<seat(id)&&p?.key===key&&p.pc.signalingState==='have-local-offer'){
     seen.set(ref,now+20000);
     p.signal=null;
     p.pc.setRemoteDescription({type,sdp}).catch(()=>drop(p,true))
    }
   }
  }
  function drain(){
   const signals=[],now=performance.now();
   for(const p of peers.values())if(current(p)&&p.signal&&now>=p.nextSignal){
    signals.push(p.signal);
    p.nextSignal=now+2500
    // Limit each POST to three SDP messages. Remaining seats stay due.
    if(signals.length===3)break;
   }
   return signals
  }
  function send(frame){
   if(!peers.size)return;
   const now=performance.now();
   let data;
   for(const p of peers.values()){
    const channel=p.channel;
    if(channel?.readyState!=='open'||!current(p)||channel.bufferedAmount>1600)continue;
    data??=encode(frame,++sequence);
    if(!data)return;
    if(now-p.sent<400&&equalPose(data,p.last))continue;
    try{
     channel.send(data.buffer);
     p.sent=now;p.last=data
    }catch{drop(p,true)}
   }
  }
  function connected(id){
   const p=peers.get(id);
   return !!p?.live&&current(p)&&p.channel?.readyState==='open'&&performance.now()-p.received<liveWindow
  }
  function close(){
   closed=true;
   for(const p of peers.values())drop(p);
   retry.clear();seen.clear()
  }
  return {update,drain,send,connected,close}
 }
 return {create}
})();
