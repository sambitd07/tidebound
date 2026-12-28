// Run with node tests/realtime.cjs. Two isolated clients exchange their
// actual binary payloads through a simulated unordered RTC data channel.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {webcrypto:crypto}=require('node:crypto');
const src=fs.readFileSync(__dirname+'/../src/tide-realtime.js','utf8');
let now=0, pcs=[],received=[],closed=[];
class Channel{
 constructor(label,opts){this.label=label;Object.assign(this,opts);this.readyState='connecting';this.bufferedAmount=0;this.sent=[]}
 send(data){this.sent.push(data.slice(0));this.other.onmessage({data:data.slice(0)})}
 close(){if(this.readyState==='closed')return;this.readyState='closed';this.onclose?.()}
}
class Peer{
 constructor(opts){pcs.push(this);assert.match(opts.iceServers[0].urls,/stun:stun.cloudflare/);this.iceGatheringState='gathering';this.signalingState='stable'}
 createDataChannel(...args){return this.ch=new Channel(...args)}
 async createOffer(){return {type:'offer',sdp:'v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n'}}
 async createAnswer(){return {...await this.createOffer(),type:'answer'}}
 async setLocalDescription(d){this.localDescription=d;this.signalingState=d.type==='offer'?'have-local-offer':'stable'}
 async setRemoteDescription(d){this.remoteDescription=d;this.signalingState=d.type==='offer'?'have-remote-offer':'stable'}
 finish(){this.iceGatheringState='complete';this.localDescription.sdp+='a=candidate:1\r\n';this.onicecandidate?.({candidate:null})}
 close(){this.closed=true;this.connectionState='closed';this.onconnectionstatechange?.()}
}
function create(n,PeerType=Peer){
 let window={crypto,RTCPeerConnection:PeerType},state={code:'ROOM',players:[{id:n?'a':'me'},{id:n?'me':'b'}]};
 new Function('window','state','performance',src)(window,state,{now:()=>now});
 const result=window.TideRealtime.create({room:'ROOM',self:n,onPose:(id,pose)=>received.push({id,pose}),onClose:id=>closed.push(id)});
 result.state=state;
 return result
}
const flush=()=>new Promise(resolve=>setImmediate(resolve));
(async()=>{
 const none=create(0,null);none.update(['b'],[]);assert.deepEqual(none.drain(),[]);none.close();
 // Each client knows its own seat as 'me' and the other by public ID.
 const a=create(0),b=create(1);
 a.update(['me','unknown','b'],[]);b.update(['a'],[]);
 await flush();
 assert.equal(pcs.length,1);assert.deepEqual(a.drain(),[]);
 // No partial offer before gathering completes. A signal can be repeated
 // across many presence polls, but must not create redundant connections.
 const offerer=pcs[0];offerer.finish();await flush();
 const [offer]=a.drain();assert.equal(offer.to,'b');assert(offer.sdp.includes('candidate'));assert.equal(offer.type,'offer');
 const msg={...offer,from:'a'};
 b.update(['a'],[{...msg,from:'spoof'},{...msg,sdp:'m=audio 9 RTP/AVP 0'},msg,msg]);await flush();
 assert.equal(pcs.length,2);
 const answerer=pcs[1];answerer.finish();await flush();
 const [answer]=b.drain();assert.equal(answer.to,'a');assert.equal(answer.key,offer.key);assert.equal(answer.type,'answer');
 a.update(['b'],[{...answer,from:'b',key:crypto.randomUUID()}]);assert(!offerer.remoteDescription);
 a.update(['b'],[{...answer,from:'b'}]);await flush();assert.equal(offerer.remoteDescription.type,'answer');
 // Reordering lobby seats must not invalidate an established peer.
 a.state.players.reverse();b.state.players.reverse();
 const ach=offerer.ch,bch=new Channel(ach.label);
 assert.equal(ach.ordered,false);assert.equal(ach.maxRetransmits,0);
 ach.other=bch;bch.other=ach;answerer.ondatachannel({channel:bch});
 ach.readyState=bch.readyState='open';ach.onopen();bch.onopen();
 // One idle heartbeat per ~400ms and an immediate change on stop.
 const f={grounded:true,x:1.44,y:0.1,z:2.135,heading:3.14,pitch:0,gait:1,sprint:0,slide:0,jumpHeight:0,stridePhase:0,moveForward:1,moveRight:0,t:now};
 a.send(f);assert.equal(received.length,1);assert.equal(received[0].id,'a');assert.equal(received[0].pose.x,1.44);
 assert(b.connected('a'));assert(!a.connected('b'));
 for(let i=0;i<120;i++){now+=33;a.send({...f,t:now})}
 assert.equal(received.length,10);
 now+=33;a.send({...f,gait:0,moveForward:0,t:now});assert.equal(received.length,11);
 now+=33;a.send({...f,x:NaN,t:now});a.send({...f,x:13,t:now});assert.equal(received.length,11);
 // Malformed, stale or oversized payloads cannot update the pose or
 // advance the receiver's sequence, even with a high packet number.
 const old=ach.sent[0],bad=old.slice(0);
 const view=new DataView(bad);view.setUint32(4,10000);view.setFloat64(8,now);view.setInt16(16,32000);
 for(const data of [old,ach.sent.at(-1),new Uint8Array(80).buffer,bad,'{}'])bch.onmessage({data});
 assert.equal(received.length,11);
 for(let i=0;i<60;i++){now+=33;a.send({...f,x:i*.01,t:now})}
 assert.equal(received.length,71);
 // Verify backpressure, roster checks and both connection directions.
 ach.bufferedAmount=99999;
 now+=33;a.send({...f,t:now});
 assert.equal(received.length,71);
 ach.bufferedAmount=0;
 a.state.players.reverse();b.state.players.reverse();
 b.state.players.pop();
 now+=33;a.send({...f,t:now});
 assert.equal(received.length,71);
 b.state.players.push({id:'me'});
 b.send({...f,t:now});
 assert(a.connected('b'));
 assert.equal(received.at(-1).id,'b');
 // These updates change only the combat pose, inside the idle heartbeat
 // window. Every transition, including the return to idle, must reach a.
 const neutral={punch:0,fall:0,hitX:0,hitZ:0,swing:0};
 function checkCombat(expected){
  const pose=received.at(-1).pose;
  for(const [key,value] of Object.entries(expected))assert.equal(pose[key],value,key);
 }
 checkCombat(neutral);
 const next={...neutral};
 for(const [key,value] of [['punch',.7321],['fall',1],['hitX',-1],['hitZ',.8765],
                           ['swing',1],['swing',0xffffffff],['swing',0]]){
  next[key]=value;
  const count=received.length;
  now+=15;b.send({...f,...next,t:now});
  assert.equal(received.length,count+1,'lost isolated '+key+' change');
  assert.equal(bch.sent.at(-1).byteLength,52);
  checkCombat(next);
 }
 now+=15;b.send({...f,t:now});checkCombat(neutral);
 const sent=bch.sent.length;
 for(const invalid of [{punch:-.25},{fall:1.01},{hitX:1.1},{hitZ:NaN},{punch:null},
                       {swing:1.5},{swing:-1},{swing:4294967296},{swing:'2'}]){
  now+=2;b.send({...f,...invalid,t:now});
 }
 assert.equal(bch.sent.length,sent,'encoded invalid action');
 const sample=bch.sent.at(-1),count=received.length;
 function newer(length){
  const copy=sample.slice(0,length),view=new DataView(copy);
  view.setFloat64(8,now);view.setUint32(4,999);
  return view;
 }
 for(const [offset,value] of [[40,-1],[42,10001],[44,-10001],[46,10001]]){
  const bad=newer(52);
  bad.setInt16(offset,value);
  ach.onmessage({data:bad.buffer});
 }
 for(const length of [39,41,48,51])ach.onmessage({data:newer(length).buffer});
 assert.equal(received.length,count,'accepted malformed extension');
 // Construct an old sender's exact 40-byte frame and make sure a rejected
 // packet did not consume this sequence number or timestamp.
 const legacy=newer(40);
 legacy.setInt16(16,2600);
 ach.onmessage({data:legacy.buffer});
 assert.equal(received.length,count+1);
 assert.equal(received.at(-1).pose.x,1.3);
 checkCombat(neutral);
 ach.onmessage({data:legacy.buffer});
 assert.equal(received.length,count+1,'accepted legacy replay');
 now+=1700;assert(!b.connected('a'));b.update(['a'],[msg]);assert.deepEqual(closed,['a']);assert.equal(pcs.length,2);
 now+=33;a.send({...f,t:now});assert(b.connected('a'));
 b.update([],[]);assert(!b.connected('a'));assert.equal(closed.length,2);assert(answerer.closed);
 ach.close();a.update(['b'],[]);assert.equal(pcs.length,2);
 now+=2000;a.update(['b'],[]);await flush();assert.equal(pcs.length,3);
 a.close();b.close();pcs[2].finish();await flush();assert.deepEqual(a.drain(),[]);
 assert(pcs.every(p=>p.closed));
 assert.deepEqual(closed,['a','a','b']);
 const host=create(0), others=['b','c','d','e','f'];
 host.state.players.push(...others.slice(1).map(id=>({id})));
 host.update(others,[]);await flush();
 for(const pc of pcs.slice(3))pc.finish();
 await flush();
 const first=host.drain(),second=host.drain();
 assert.deepEqual([first.length,second.length],[3,2]);
 assert.deepEqual([...first,...second].map(s=>s.to).sort(),others);
 assert.deepEqual(host.drain(),[]);
 host.close();
 console.log('Verified WebRTC signaling, late ICE, UUID matching, replay/spoof checks, 30 Hz motion, legacy and extended action packets, 400ms heartbeat, stale recovery, retries, close and unsupported browsers.');
})().catch(e=>{console.error(e);process.exitCode=1});
