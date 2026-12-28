const GAME_HTML = __GAME_HTML__;
const GAME_LOGIN = __GAME_LOGIN__;
const enc=new TextEncoder();
const baseHeaders={'Cache-Control':'private, no-store','X-Robots-Tag':'noindex,nofollow','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
function HTML(body,status=200){return new Response(body,{status,headers:{...baseHeaders,'Content-Type':'text/html; charset=utf-8'}})}
function hex(bytes){return Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('')}
async function equal(a,b){const x=new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(a)));const y=new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(b)));let m=0;for(let i=0;i<x.length;i++)m|=x[i]^y[i];return m===0;}
async function sign(data,env){let key=await crypto.subtle.importKey('raw',enc.encode(env.SESSION_SIGNING_KEY),{name:'HMAC',hash:'SHA-256'},false,['sign']);return hex(new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode(data))))}
function redirect(cookie,destination='/catan'){return new Response(null,{status:303,headers:{...baseHeaders,'Location':destination,'Set-Cookie':cookie}})}
function jsonResponse(data,status=200){return new Response(JSON.stringify(data),{status,headers:{...baseHeaders,'Content-Type':'application/json; charset=utf-8'}})}

// Tidebound: server-authoritative original island trading game.
const GOODS=['timber','clay','grain','wool','ore'];
const COLORS=['#ed9c58','#56cabb','#c5a4ef','#ef7186','#77bafa','#cbd967'];
const COSTS={trail:[1,1,0,0,0],camp:[1,1,1,1,0],haven:[0,0,2,0,3],dev:[0,0,1,1,1]};
const zero=()=>GOODS.map(()=>0);
const random=n=>{const x=new Uint32Array(1);crypto.getRandomValues(x);return x[0]%n};
function shuffle(a){for(let i=a.length-1;i>0;i--){let j=random(i+1);[a[i],a[j]]=[a[j],a[i]]}return a}
function boardTopology(board){
 const corners=board.vertices.map(()=>[]),pairs=[];
 board.tiles.forEach((t,i)=>{
  for(const v of t.ids)corners[v].push(i);
  for(let j=0;j<i;j++)if(t.ids.some(v=>board.tiles[j].ids.includes(v)))pairs.push([i,j]);
 });
 return {corners,pairs};
}
// One pip is one outcome out of 36. Score each dimension independently of room state.
function boardScores(board,topology=boardTopology(board)){
 const {tiles,ports}=board,{corners,pairs}=topology;
 const pip=tiles.map(t=>t.number?6-Math.abs(7-t.number):0);
 const yieldByKind=zero(),counts=zero();
 tiles.forEach((t,i)=>{if(t.number){const g=GOODS.indexOf(t.kind);yieldByKind[g]+=pip[i];counts[g]++}});
 const score=penalty=>Math.max(0,Math.round(100-penalty));
 // Compare equally sized productive intersections, excluding coast and desert.
 const inland=corners.filter(c=>c.length===3&&c.every(i=>pip[i]));
 const mean=tiles.length===30?88/28:58/18;
 const variance=inland.reduce((n,c)=>n+(c.reduce((a,i)=>a+pip[i],0)-3*mean)**2,0)/Math.max(1,inland.length);
 const probability=score(4*variance);
 const resources=score(8*yieldByKind.reduce((n,y,i)=>n+Math.abs(y/counts[i]-mean),0));
 let repeated=0,similar=0,touching=0,hot=0;
 for(const [i,j] of pairs){
  if(tiles[i].number===tiles[j].number)repeated++;
  if(pip[i]===pip[j])similar++;
  if(pip[i]===5&&pip[j]===5)hot++;
  if(tiles[i].kind===tiles[j].kind)touching++;
 }
 // Express neighbor and harbor penalties per standard island so the two
 // sizes can be judged on the same scale (42 neighbor pairs, 9 ports).
 const numbers=score((12*repeated+2*similar+20*hot)*42/pairs.length);
 const clustering=score(5*touching*42/pairs.length);
 // Discount a specialized port next to its own supply and bunches of generic ports.
 let advantage=0;
 ports.forEach((p,k)=>{
  if(p.kind===-1){if(ports[(k+1)%ports.length].kind===-1)advantage+=4;return}
  for(const i of new Set([...corners[p.a],...corners[p.b]]))if(tiles[i].kind===GOODS[p.kind])advantage+=3*pip[i];
 });
 const portScore=score(advantage*9/ports.length);
 const overall=Math.round((probability+resources+numbers+clustering+portScore)/5);
 return {probability,resources,numbers,clustering,ports:portScore,overall};
}
// Extension A–Y, Za–Zc. Row-major tile indices trace the counter-clockwise
// rings from the northeast corner. Half a turn also fits this elongated board.
const extensionSpiral=[2,1,0,3,7,12,18,23,27,28,29,26,22,17,11,6,
 5,4,8,13,19,24,25,21,16,10,9,14,20,15];
const extensionTokens=[2,5,4,6,3,9,8,11,11,10,6,3,8,4,8,10,11,12,10,5,4,9,5,9,12,3,2,6];
function balanceBoard(board,pick){
 const {tiles,ports}=board,topology=boardTopology(board);
 const adjacent=tiles.map(()=>new Set());
 if(!board.expanded)for(const [i,j] of topology.pairs){adjacent[i].add(j);adjacent[j].add(i)}
 function mix(a){
  for(let i=a.length-1;i>0;i--){
   const j=pick(i+1);
   [a[i],a[j]]=[a[j],a[i]];
  }
  return a;
 }
 function standardTokens(kinds){
  const available=mix(tiles.map((_,i)=>i).filter(i=>kinds[i]!=='desert'));
  // Find four independent positions, backtracking if the first choices block the rest.
  function hotSites(start,chosen){
   if(chosen.length===4)return chosen;
   for(let k=start;k<available.length;k++){
    const i=available[k];
    if(chosen.some(j=>adjacent[i].has(j)))continue;
    const result=hotSites(k+1,[...chosen,i]);
    if(result)return result;
   }
  }
  const hot=hotSites(0,[]);
  hot.forEach((i,k)=>tiles[i].number=k<2?6:8);
  const rest=available.filter(i=>!tiles[i].number);
  // With at least four hexes left there is always a non-neighbor pair.
  for(const n of mix([3,4,5,9,10,11])){
   const k=rest.findIndex(i=>rest.some(j=>i!==j&&!adjacent[i].has(j)));
   const i=rest.splice(k,1)[0];
   const j=rest.splice(rest.findIndex(j=>!adjacent[i].has(j)),1)[0];
   tiles[i].number=tiles[j].number=n;
  }
  tiles[rest[0]].number=2;tiles[rest[1]].number=12;
 }
 const terrain=[...GOODS,...GOODS,...GOODS,'timber','wool','grain','desert'];
 const harbors=[-1,-1,-1,-1,0,1,2,3,4];
 if(board.expanded){
  terrain.push(...GOODS,...GOODS,'desert');
  harbors.push(-1,3);
 }
 let best;
 for(let trial=0;trial<24;trial++){
  const kinds=mix([...terrain]);
  tiles.forEach((t,i)=>{t.kind=kinds[i];t.number=null});
  if(board.expanded){
   const rotate=pick(2);
   let token=0;
   for(const pos of extensionSpiral){
    const tile=tiles[rotate?29-pos:pos];
    if(tile.kind!=='desert')tile.number=extensionTokens[token++];
   }
  }else standardTokens(kinds);
  const portKinds=mix([...harbors]);
  ports.forEach((p,i)=>p.kind=portKinds[i]);
  const scores=boardScores(board,topology);
  const quality=scores.overall+0.25*Math.min(...Object.values(scores));
  if(!best||quality>best.quality)best={quality,scores,kinds,numbers:tiles.map(t=>t.number),portKinds};
 }
 tiles.forEach((t,i)=>{t.kind=best.kinds[i];t.number=best.numbers[i]});
 ports.forEach((p,i)=>p.kind=best.portKinds[i]);
 board.scores=best.scores;
 return board;
}
const islandCount=1_000_000;
function freshIsland(expanded=false,previousBoard){
 const variant=1+random(islandCount);
 if(!previousBoard||previousBoard.tiles.length!==(expanded?30:19))return island(variant,expanded);
 // A reroll always changes the terrain, even if the random draw repeats.
 for(let i=0;i<islandCount;i++){
  const id=1+(variant-1+i)%islandCount;
  if(id===previousBoard.variant)continue;
  const board=island(id,expanded);
  if(board.tiles.some((t,j)=>t.kind!==previousBoard.tiles[j].kind))return board;
 }
 throw new Error('No alternate island found');
}
function island(variant=1+random(islandCount),expanded=false){
 // Mulberry32 makes each island number reproducible. Dice and cards use
 // independent server randomness, never this public map seed.
 let seed=variant;
 function pick(n){
  let t=seed=(seed+0x6d2b79f5)|0;
  t=Math.imul(t^t>>>15,t|1);
  t^=t+Math.imul(t^t>>>7,t|61);
  return Math.floor(((t^t>>>14)>>>0)*n/4294967296);
 }
 const tiles=[], vertices=[], edges=[], vmap=new Map(),emap=new Map();
 const radius=expanded?3:2;
 for(let r=-radius;r<=radius;r++)for(let q=0;q<radius+3-Math.abs(r);q++){
  const x=Math.sqrt(3)*(q-(radius+2-Math.abs(r))/2),y=1.5*r,ids=[];
  for(let i=0;i<6;i++){let a=(60*i-30)*Math.PI/180,px=x+Math.cos(a),py=y+Math.sin(a),key=px.toFixed(4)+','+py.toFixed(4);key=key.replace(/-0\.0000/g,'0.0000');if(!vmap.has(key)){vmap.set(key,vertices.length);vertices.push({x:px,y:py})}ids.push(vmap.get(key))}
  for(let i=0;i<6;i++){let a=ids[i],b=ids[(i+1)%6],key=[a,b].sort((x,y)=>x-y).join(':');if(!emap.has(key)){emap.set(key,edges.length);edges.push({a,b})}}
  tiles.push({x,y,ids});
 }
 const coast=edges.filter(e=>tiles.filter(t=>t.ids.includes(e.a)&&t.ids.includes(e.b)).length===1);
 const angle=e=>Math.atan2(vertices[e.a].y+vertices[e.b].y,vertices[e.a].x+vertices[e.b].x);
 coast.sort((a,b)=>angle(a)-angle(b));
 const offset=pick(coast.length),length=expanded?11:9;
 const ports=Array.from({length},(_,i)=>({...coast[(offset+Math.floor(i*coast.length/length))%coast.length]}));
 return balanceBoard({tiles,vertices,edges,ports,variant,expanded},pick);
}
function developmentDeck(expanded){
 const special=['Road Building','Invention','Monopoly'];
 return shuffle([...Array(expanded?20:14).fill('Knight'),...Array(5).fill('Point'),
  ...special,...special,...(expanded?special:[])]);
}
function initialRobber(board){
 const deserts=board.tiles.flatMap((t,i)=>t.number?[]:[i]);
 return deserts.length===1?deserts[0]:deserts[random(deserts.length)];
}
function createGame(code,expanded=false){
 requireGame(typeof expanded==='boolean','Choose a board size');
 const board=freshIsland(expanded);
 return {code,expanded,board,robber:initialRobber(board),deck:developmentDeck(expanded),
  players:[],phase:'lobby',turn:0,starter:0,primary:0,paired:false,round:1,dice:null,
  production:[],portTrip:null,sites:{},trails:{},offers:[],feed:[],chat:[],transcript:[],
  previousTurn:[],winner:null,setup:0};
}
class GameInputError extends Error {}
function requireGame(ok,message){if(!ok)throw new GameInputError(message)}
function addLog(s,msg){
 s.feed.unshift(msg);s.feed=s.feed.slice(0,30);
 (s.transcript??=[]).push(msg);
 if(s.transcript.length>80)s.transcript.shift();
}
function beginTurn(s){
 s.previousTurn=s.transcript||[];s.transcript=[];
 addLog(s,current(s).name+' begins round '+s.round+'.');
}
function distributeProduction(s,roll){
 const supply=stock(s), demand=zero(), owners=GOODS.map(()=>new Set()), claims=[];
 s.board.tiles.forEach((t,tile)=>{
  if(t.number!==roll||tile===s.robber)return;
  const good=GOODS.indexOf(t.kind);
  for(const at of t.ids){
   const site=s.sites[at];
   if(!site)continue;
   demand[good]+=site.level;
   owners[good].add(site.owner);
   claims.push({tile,at,good,site});
  }
 });
 // A shortage cancels shared claims. A sole claimant receives the remaining
 // supply in board order. Publish only the goods that actually changed hands.
 const short=[];
 supply.forEach((n,i)=>{
  if(demand[i]<=n)return;
  short.push(GOODS[i]);
  if(owners[i].size>1)supply[i]=0;
 });
 const gain=s.players.map(()=>zero());
 for(const {tile,at,good,site} of claims){
  const count=Math.min(site.level,supply[good]);
  if(!count)continue;
  supply[good]-=count;
  gain[s.players.findIndex(p=>p.id===site.owner)][good]+=count;
  s.production.push({tile,at,count});
 }
 gain.forEach((amounts,k)=>{
  const goods=[];
  amounts.forEach((n,i)=>{
   if(!n)return;
   s.players[k].hand[i]+=n;
   goods.push(n+' '+GOODS[i]);
  });
  if(goods.length){
   addLog(s,s.players[k].name+' collected '+goods.join(', ')+'.');
  }
 });
 if(short.length)addLog(s,'Bank shortage: '+short.join(', ')+'.');
 else if(!s.production.length)addLog(s,'No goods produced.');
}
function upgradeRoom(s){
 // Older rooms keep their exact layout, robber, dice and pieces.
 s.expanded??=false;
 s.starter??=0;
 s.primary??=s.turn;
 s.paired??=false;
 s.board.variant??=1;
 s.board.scores??=boardScores(s.board);
 s.transcript??=[];
 s.chat??=[];
 s.previousTurn??=[];
 s.production??=[];
 s.portTrip??=null;
 return s;
}
function player(s,id){return s.players.find(p=>p.id===id)}
function addPlayer(s,name,id){requireGame(s.phase==='lobby','Game already started');requireGame(s.players.length<(s.expanded?6:4),'Room is full');requireGame(!s.players.some(p=>p.name.toLowerCase()===name.toLowerCase()),'Nickname already taken');s.players.push({id,name,color:COLORS[s.players.length],hand:zero(),cards:[],fresh:[],army:0});addLog(s,name+' joined.')}
function neighbors(s,v){return s.board.edges.filter(e=>e.a===v||e.b===v).map(e=>e.a===v?e.b:e.a)}
function points(s,id,hidden=true){
 const p=player(s,id);
 return Object.values(s.sites).filter(x=>x.owner===id).reduce((a,x)=>a+x.level,0)+2*Number(s.longest===id)+2*Number(s.largest===id)+(hidden?[...p.cards,...p.fresh].filter(c=>c==='Point').length:0)
}
function supplySize(s){return s.expanded?24:19}
function stock(s){return GOODS.map((_,i)=>supplySize(s)-s.players.reduce((n,p)=>n+p.hand[i],0))}
// Quote and settle through the same owned port. Break ties in board order.
function marketRoute(s,id,good){
 let generic=-1;
 for(const [port,p] of s.board.ports.entries()){
  if(s.sites[p.a]?.owner!==id&&s.sites[p.b]?.owner!==id)continue;
  if(p.kind===good)return {port,rate:2};
  if(p.kind===-1&&generic===-1)generic=port;
 }
 return {port:generic,rate:generic===-1?4:3};
}
function rate(s,id,i){return marketRoute(s,id,i).rate}
// Only road or settlement placement can change road lengths. Knights
// change just the army award, so avoid a traversal on other actions.
function awards(s,roads=true){
 if(roads)for(const p of s.players){
 const edges=s.board.edges.filter((e,i)=>s.trails[i]===p.id);
 function walk(v,used){if(used.size&&s.sites[v]&&s.sites[v].owner!==p.id)return used.size;
 let best=used.size;for(const e of edges)if(!used.has(e)&&(e.a===v||e.b===v)){used.add(e);best=Math.max(best,walk(e.a===v?e.b:e.a,used));used.delete(e)}return best}
 p.length=Math.max(0,...edges.flatMap(e=>[walk(e.a,new Set()),walk(e.b,new Set())]))
 }
 for(const [award,key,min] of [['largest','army',3],['longest','length',5]]){
 const high=Math.max(...s.players.map(p=>p[key])),leaders=s.players.filter(p=>p[key]===high&&high>=min);
 s[award]=leaders.length===1?leaders[0].id:leaders.some(p=>p.id===s[award])?s[award]:null}
}
function victims(s,id,at){return s.players.filter(p=>p.id!==id&&p.hand.some(Boolean)&&s.board.tiles[at].ids.some(v=>s.sites[v]?.owner===p.id))}
function countPieces(s,id,level){return Object.values(s.sites).filter(x=>x.owner===id&&x.level===level).length}
function checkVec(s,x){return Array.isArray(x)&&x.length===5&&x.every(n=>Number.isInteger(n)&&n>=0&&n<=supplySize(s))}
const total=x=>x.reduce((a,b)=>a+b,0);
function canPay(p,c){return c.every((n,i)=>p.hand[i]>=n)}
function pay(p,c){requireGame(canPay(p,c),'Not enough goods');c.forEach((n,i)=>p.hand[i]-=n)}
function validIndex(x,a){return Number.isInteger(x)&&x>=0&&x<a.length}
function linked(s,id,v){return s.sites[v]?.owner===id||(!s.sites[v]&&s.board.edges.some((e,i)=>(e.a===v||e.b===v)&&s.trails[i]===id))}
function goodSite(s,v){return !s.sites[v]&&neighbors(s,v).every(n=>!s.sites[n])}
function current(s){return s.players[s.turn]}
function checkWinner(s,p){if(points(s,p.id)>=10){s.winner=p.id;s.phase='finished';s.offers=[];addLog(s,p.name+' established a thriving island network!')}}
// Resolve the opening roll on the server. Only tied leaders roll again.
function openingRoll(s){
 let seats=s.players.map((_,i)=>i);
 while(seats.length>1){
  const totals=seats.map(()=>2+random(6)+random(6));
  addLog(s,'Starting rolls: '+seats.map((i,k)=>s.players[i].name+' '+totals[k]).join(', ')+'.');
  const best=Math.max(...totals);
  seats=seats.filter((_,k)=>totals[k]===best);
 }
 return seats[0];
}
function advance(s){
 const p=current(s),n=s.players.length;
 addLog(s,p.name+(s.expanded?' finished their part of the turn.':' ended the turn.'));
 p.cards.push(...p.fresh);p.fresh=[];s.played=false;s.offers=[];
 // Both portions share a roll and a turn transcript. Only the active seat changes.
 if(s.expanded&&!s.paired){
  s.primary=s.turn;
  s.turn=(s.primary+3)%n;s.paired=true;s.phase='build';
  addLog(s,current(s).name+' may build, play a card and trade with the bank.');
 }else{
  s.turn=((s.paired?s.primary:s.turn)+1)%n;
  s.primary=s.turn;s.paired=false;
  if(s.turn===s.starter)s.round++;
  s.dice=null;s.phase='roll';beginTurn(s);
 }
 checkWinner(s,current(s));
}
function action(s,id,a){
 const p=player(s,id);requireGame(p,'Join the room first');requireGame(a&&typeof a.type==='string','Invalid action');
 // Room conversation is independent of the turn, setup, dice and winner.
 if(a.type==='chat'){
  const text=typeof a.text==='string'?a.text.trim():'';
  requireGame(text.length>0&&text.length<=240&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text),'Enter a message of 1 to 240 characters');
  const now=Date.now();
  requireGame(p.lastChatAt===undefined||now-p.lastChatAt>=750,'Wait a moment before sending another message');
  p.lastChatAt=now;
  s.chat.push({id:crypto.randomUUID(),from:id,text});
  if(s.chat.length>40)s.chat.shift();
  return
 }
 if(a.type==='reroll'){
  requireGame(s.phase==='lobby'&&s.players[0].id===id,'Only the host can change the board before play');
  const expanded=a.expanded===undefined?s.expanded:a.expanded;
  requireGame(typeof expanded==='boolean','Choose a board size');
  requireGame(expanded||s.players.length<=4,'Too many players for a standard board');
  if(expanded!==s.expanded)s.deck=developmentDeck(expanded);
  s.expanded=expanded;
  s.board=freshIsland(expanded,s.board);
  s.robber=initialRobber(s.board);
  addLog(s,p.name+' selected board '+s.board.variant+'.');return
 }
 if(a.type==='start'){
  requireGame(s.phase==='lobby'&&s.players[0].id===id,'Only the host can start');
  requireGame(s.players.length>=(s.expanded?5:2),s.expanded?'At least five players needed':'At least two players needed');
  // Randomize the entire rotation once. Each seat keeps its identity and color.
  shuffle(s.players);
  s.turn=s.primary=s.starter=s.expanded?openingRoll(s):0;
  s.phase='found';addLog(s,current(s).name+' chooses the first founding camp.');return
 }
 if(a.type==='accept'||a.type==='decline'||a.type==='cancel'){
  requireGame(s.phase==='build'&&!s.paired,'Trading is closed');const o=s.offers.find(o=>o.id===a.offer);requireGame(o,'Offer no longer available');
  requireGame(a.type==='cancel'?o.from===id:o.to===id,'Not your offer');
  if(a.type==='accept'){const from=player(s,o.from);requireGame(canPay(from,o.give)&&canPay(p,o.want),'One player no longer has the offered goods');pay(from,o.give);pay(p,o.want);o.give.forEach((n,i)=>p.hand[i]+=n);o.want.forEach((n,i)=>from.hand[i]+=n);addLog(s,p.name+' traded with '+from.name+'.')}
  if(a.type!=='accept')addLog(s,p.name+(a.type==='cancel'?' withdrew':' declined')+' an offer.');
  s.offers=s.offers.filter(x=>x.id!==o.id);return
 }
 if(a.type==='discard'){
 const n=s.due?.[id];requireGame(s.phase==='discard'&&n&&checkVec(s,a.goods)&&total(a.goods)===n,'Select the required discard');pay(p,a.goods);delete s.due[id];addLog(s,p.name+' discarded '+n+' goods.');if(!Object.keys(s.due).length)s.phase='robber';return}
 requireGame(current(s)?.id===id,'Wait for your turn');
 if(s.phase==='found'){
 requireGame(a.type==='camp'&&validIndex(a.at,s.board.vertices)&&goodSite(s,a.at),'Choose an open settlement site');
 s.sites[a.at]={owner:id,level:1};if(s.reverse)for(const t of s.board.tiles)if(t.number&&t.ids.includes(a.at))p.hand[GOODS.indexOf(t.kind)]++;
 addLog(s,p.name+' founded a camp.');s.setup=a.at;s.phase='foundTrail';return}
 if(s.phase==='foundTrail'){
 const e=s.board.edges[a.at];requireGame(a.type==='trail'&&validIndex(a.at,s.board.edges)&&!s.trails[a.at]&&[e.a,e.b].includes(s.setup),'Connect to your new settlement');
 s.trails[a.at]=id;s.phase='found';
 const n=s.players.length;
 if(s.reverse){
  if(s.turn===s.starter)s.phase='roll';
  else s.turn=(s.turn+n-1)%n;
 }else if((s.turn+1)%n===s.starter)s.reverse=true;
 else s.turn=(s.turn+1)%n;
 addLog(s,p.name+' placed a starting trail.');
 if(s.phase==='roll')beginTurn(s);
 awards(s);return}
 if(s.phase==='robber'){
 requireGame(a.type==='move'&&validIndex(a.at,s.board.tiles)&&a.at!==s.robber,'Choose another hex');
 const targets=victims(s,id,a.at);
 if(targets.length){
  const victim=targets.find(q=>q.id===a.target);
  requireGame(victim,'Choose a neighboring player');
  requireGame(Number.isInteger(a.pick)&&a.pick>=0&&a.pick<total(victim.hand),'Choose a face-down card');
  // Shuffle individual resource cards privately. Never persist or return their order.
  const cards=victim.hand.flatMap((count,good)=>Array(count).fill(good));
  const good=shuffle(cards)[a.pick];
  victim.hand[good]--;
  p.hand[good]++;
 }else requireGame(a.target===undefined&&a.pick===undefined,'No eligible player on this tile');
 s.robber=a.at;s.phase=s.resume;addLog(s,p.name+' moved the robber to tile '+(a.at+1)+(targets.length?' and stole one good.':'.'));checkWinner(s,p);return}
 if(a.type==='play'){
 let index=p.cards.indexOf(a.card);requireGame(['roll','build'].includes(s.phase)&&!s.played&&index>=0&&a.card!=='Point','Card unavailable');
 s.resume=s.phase;
 if(a.card==='Knight'){p.army++;s.phase='robber'}
 if(a.card==='Road Building'){s.phase='free';s.free=2}
 if(a.card==='Monopoly'){requireGame(validIndex(a.good,GOODS),'Choose a resource');for(const q of s.players)if(q!==p){p.hand[a.good]+=q.hand[a.good];q.hand[a.good]=0}}
 if(a.card==='Invention'){requireGame(checkVec(s,a.goods)&&total(a.goods)<=2&&total(a.goods)>0&&a.goods.every((n,i)=>stock(s)[i]>=n),'Choose up to two available resources');a.goods.forEach((n,i)=>p.hand[i]+=n)}
 p.cards.splice(index,1);s.played=true;addLog(s,p.name+' played '+a.card);
 if(a.card==='Knight')awards(s,false);
 checkWinner(s,p);return}
 if(s.phase==='free'&&a.type==='skip'){s.phase=s.resume;addLog(s,p.name+' skipped the remaining free trails.');return}
 if(a.type==='roll'){
 requireGame(s.phase==='roll','Already rolled');s.dice=[1+random(6),1+random(6)];const n=total(s.dice);s.production=[];s.phase='build';
 if(n===7){s.due={};for(const q of s.players)if(total(q.hand)>7)s.due[q.id]=Math.floor(total(q.hand)/2);s.phase=Object.keys(s.due).length?'discard':'robber';s.resume='build'}
 addLog(s,p.name+' rolled '+s.dice.join(' + ')+' = '+n+'.');
 if(n===7)addLog(s,s.phase==='discard'?'Players with more than seven goods must discard.':'Move the robber.');
 else distributeProduction(s,n);
 return}
 requireGame(s.phase==='build'||(s.phase==='free'&&a.type==='trail'),'Finish the current phase');
 if(a.type==='end'){advance(s);return}
 if(a.type==='trail'){requireGame(validIndex(a.at,s.board.edges)&&!s.trails[a.at]&&Object.values(s.trails).filter(x=>x===id).length<15,'Road unavailable');const e=s.board.edges[a.at];requireGame(linked(s,id,e.a)||linked(s,id,e.b),'Connect to your network');if(s.phase==='free'){if(!--s.free)s.phase=s.resume}else pay(p,COSTS.trail);s.trails[a.at]=id}
 else if(a.type==='camp'){requireGame(validIndex(a.at,s.board.vertices)&&goodSite(s,a.at)&&linked(s,id,a.at)&&countPieces(s,id,1)<5,'Settlement unavailable');pay(p,COSTS.camp);s.sites[a.at]={owner:id,level:1}}
 else if(a.type==='haven'){requireGame(validIndex(a.at,s.board.vertices)&&s.sites[a.at]?.owner===id&&s.sites[a.at].level===1&&countPieces(s,id,2)<4,'City unavailable');pay(p,COSTS.haven);s.sites[a.at].level=2}
 else if(a.type==='dev'){requireGame(s.deck.length,'Deck empty');pay(p,COSTS.dev);p.fresh.push(s.deck.pop())}
 else if(a.type==='market'){
  requireGame(validIndex(a.give,GOODS)&&validIndex(a.want,GOODS)&&a.give!==a.want&&stock(s)[a.want]>0,'Choose different available goods');
  const route=marketRoute(s,id,a.give),cost=zero();
  cost[a.give]=route.rate;
  pay(p,cost);
  p.hand[a.want]++;
  if(route.port!==-1)s.portTrip={seq:(s.portTrip?.seq??0)+1,port:route.port,give:a.give,get:a.want,at:Date.now()};
 }
 else if(a.type==='offer'){
  requireGame(!s.paired,'Player 2 may trade only with the bank');
  const to=player(s,a.to);const validVec=x=>checkVec(s,x)&&x.some(n=>n>0);
  requireGame(to&&to.id!==id&&validVec(a.give)&&validVec(a.want)&&canPay(p,a.give)&&!a.give.some((n,i)=>n&&a.want[i]),'Invalid trade');requireGame(s.offers.length<12,'Too many offers');
  s.offers.push({id:crypto.randomUUID(),from:id,to:to.id,give:a.give,want:a.want});addLog(s,p.name+' offered a trade to '+to.name+'.')
 }else throw new GameInputError('Unknown action');
 const did={camp:'built a camp',haven:'upgraded a camp to a haven',trail:'built a trail',dev:'bought a development card',market:'traded at the market'};
 if(did[a.type])addLog(s,p.name+' '+did[a.type]+'.');
 if(a.type==='trail'||a.type==='camp')awards(s);
 checkWinner(s,p);
}
function view(s,id){const p=player(s,id);const {deck,due,chat=[],...pub}=s;
 const messages=chat.map(m=>({id:m.id,from:m.from===id?'me':m.from,text:m.text}));
 return {...pub,chat:messages,remaining:deck.length,discard:due?.[id]||0,cards:p.cards,fresh:p.fresh,stock:stock(s),rates:GOODS.map((_,i)=>rate(s,id,i)),targets:s.board.tiles.map((_,i)=>victims(s,id,i).map(x=>x.id)),players:s.players.map(x=>({id:x.id===id?'me':x.id,name:x.name,color:x.color,count:x.hand.reduce((a,b)=>a+b,0),points:points(s,x.id,x.id===id||s.phase==="finished"),army:x.army,length:x.length||0,route:s.longest===x.id,military:s.largest===x.id,devCount:x.cards.length+x.fresh.length})),sites:Object.fromEntries(Object.entries(s.sites).map(([k,v])=>[k,{...v,owner:v.owner===id?'me':v.owner}])),trails:Object.fromEntries(Object.entries(s.trails).map(([k,v])=>[k,v===id?'me':v])),offers:s.offers.filter(o=>o.from===id||o.to===id).map(o=>({...o,from:o.from===id?'me':o.from,to:o.to===id?'me':o.to})),winner:s.winner===id?'me':s.winner,hand:p.hand}}
// Public identifiers are separate from private session tokens.
function publicId(token){return crypto.subtle.digest('SHA-256',enc.encode(token)).then(x=>hex(new Uint8Array(x)))}
const GAME_COOKIE='__Secure-tidebound';
function gcookie(req){return (req.headers.get('Cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(GAME_COOKIE+'='))?.slice(GAME_COOKIE.length+1)||''}
async function gameToken(req,env){let [expires,nonce,sig]=gcookie(req).split('.');if(!expires||!nonce||!sig||!/^\d+$/.test(expires)||+expires<Date.now())return null;return await equal(sig,await sign('tidebound.'+expires+'.'+nonce,env))?nonce:null}
// Keep the Origin header on same-origin login and logout form submissions.
function gamePage(body,status=200){
 const page=HTML(body,status);
 page.headers.set('Referrer-Policy','same-origin');
 return page;
}
// Exploration is transient. A pose never changes the turn, room revision or ETag.
const poseLimits={
 x:[-12,12], y:[-8,8], z:[-12,12], heading:[-6.29,6.29], pitch:[-1.58,1.58],
 gait:[0,1], sprint:[0,1], slide:[0,1], jumpHeight:[0,5], stridePhase:[0,6.29],
 moveForward:[-1.000001,1.000001], moveRight:[-1.000001,1.000001], t:[0,1000]
};
const optionalPoseLimits={punch:[0,1],fall:[0,1],hitX:[-1,1],hitZ:[-1,1],swing:[0,4294967295]};
const poseFields=new Set(['grounded',...Object.keys(poseLimits),...Object.keys(optionalPoseLimits)]);
const poseRanges=Object.entries({...poseLimits,...optionalPoseLimits});
function validatePresence(a){
 requireGame(Array.isArray(a.frames)&&a.frames.length<=10,'Invalid pose batch');
 requireGame(a.leave===undefined||a.leave===true&&a.frames.length===0,'Invalid leave');
 requireGame(Object.keys(a).every(k=>['type','room','frames','leave','signals'].includes(k)),'Unexpected presence field');
 if(a.signals!==undefined){
  requireGame(Array.isArray(a.signals)&&a.signals.length<=3&&(!a.leave||!a.signals.length),'Invalid signal batch');
  const recipients=new Set();
  for(const signal of a.signals){
   requireGame(signal&&Object.keys(signal).length===4&&typeof signal.to==='string'&&!recipients.has(signal.to),'Invalid signal target');
   requireGame(signal.type==='offer'||signal.type==='answer','Invalid signal type');
   requireGame(typeof signal.key==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(signal.key),'Invalid signal key');
   requireGame(typeof signal.sdp==='string'&&signal.sdp.trim()&&enc.encode(signal.sdp).length<=24576,'Invalid signal description');
   recipients.add(signal.to);
  }
 }
 let last=-1;
 for(const frame of a.frames){
  requireGame(frame&&typeof frame.grounded==='boolean'&&Object.keys(frame).every(k=>poseFields.has(k)),'Invalid pose');
  for(const [k,[min,max]] of poseRanges){
   const value=frame[k];
   if(value===undefined&&Object.hasOwn(optionalPoseLimits,k))continue;
   requireGame(Number.isFinite(value)&&value>=min&&value<=max&&(k!=='swing'||Number.isInteger(value)),'Invalid pose value');
  }
  requireGame(frame.t>last,'Pose times must increase');
  last=frame.t;
 }
}

// Non-trickle offers and answers stay outside the game record. A mailbox
// holds only the latest message in each direction for a pair of explorers.
async function explorerExchange(db,a,id,others,now){
 if(!others.length)return {peers:[]};
 const exchange=async()=>{
  if(a.leave){
   await db.prepare('DELETE FROM tidebound_signals WHERE code=? AND (sender=? OR recipient=?)')
    .bind(a.room,id,id).run();
  }
  let published=false;
  for(const {to,type,sdp,key} of a.signals||[]){
   // Check both live memberships in the write itself. Overlapping requests
   // cannot bypass the per-pair cooldown, or refresh an identical offer.
   const result=await db.prepare(
    'INSERT INTO tidebound_signals(code,sender,recipient,sent,message) SELECT ?,?,?,?,? '+
    "WHERE 2=(SELECT count(*) FROM tidebound_presence WHERE code=? AND participant IN (?,?) AND seq>? AND frames!='[]') "+
    'ON CONFLICT(code,recipient,sender) DO UPDATE SET sent=excluded.sent,message=excluded.message '+
    'WHERE sent<=? AND (message!=excluded.message OR sent<=?)'
   ).bind(a.room,id,to,now,JSON.stringify({type,sdp,key}),a.room,id,to,now-5000,now-500,now-15000).run();
   if(result.meta.changes)published=true;
  }
  const slots=others.map(()=>'?').join(',');
  const row=await db.prepare(
   "SELECT json_group_array(json_object('id',p.participant,'frames',json(p.frames),'seq',p.seq,"+
   "'sent',s.sent,'message',s.message)) AS peers FROM tidebound_presence p "+
   'LEFT JOIN tidebound_signals s ON s.code=p.code AND s.sender=p.participant AND s.recipient=? '+
   "AND EXISTS (SELECT 1 FROM tidebound_presence me WHERE me.code=p.code AND me.participant=? AND me.seq>? AND me.frames!='[]') "+
   "WHERE p.code=? AND p.seq>? AND p.frames!='[]' AND p.participant IN ("+slots+')'
  ).bind(id,id,now-5000,a.room,now-5000,...others).first();
  const received=Date.now(), peers=[], signals=[];
  let expired=false;
  for(const {id:from,frames,seq,sent,message} of JSON.parse(row.peers)){
   const age=Math.max(0,received-seq);
   if(age>=5000)continue;
   peers.push({id:from,frames,seq,age});
   if(!message)continue;
   if(received-sent>=15000)expired=true;
   else signals.push({from,...JSON.parse(message)});
  }
  // Never deliver expired data. Also reap dormant rooms on the next exchange,
  // using the timestamp index instead of scanning every room on every poll.
  if(expired||published){
   await db.prepare('DELETE FROM tidebound_signals WHERE sent<=?').bind(received-15000).run();
  }
  return signals.length?{peers,signals}:{peers};
 };
 try{return await exchange()}catch(error){
  if(!/no such table: (?:main\.)?tidebound_signals\b/i.test(error.message))throw error;
  await db.prepare('CREATE TABLE IF NOT EXISTS tidebound_signals ('+
   'code TEXT NOT NULL,sender TEXT NOT NULL,recipient TEXT NOT NULL,sent INTEGER NOT NULL,'+
   'message TEXT NOT NULL,PRIMARY KEY(code,recipient,sender)) WITHOUT ROWID').run();
  await db.prepare('CREATE INDEX IF NOT EXISTS tidebound_signal_expiry ON tidebound_signals(sent)').run();
  return exchange();
 }
}

function ensurePresence(db){
 return db.prepare('CREATE TABLE IF NOT EXISTS tidebound_presence ('+
  'participant TEXT NOT NULL,code TEXT NOT NULL,seq INTEGER NOT NULL,frames TEXT NOT NULL,'+
  'PRIMARY KEY(participant,code)) WITHOUT ROWID').run();
}

// A passive viewer needs only poses. Probe the presence primary key once per
// room seat during the ordinary refresh, without touching signaling mailboxes.
const roomSeats=COLORS.map((_,i)=>"json_extract(r.data,'$.players["+i+"].id')").join(',');
// On a conditional poll, return only seat IDs from D1 when the revision
// matches. Always check membership, even on 304 and motion-only responses.
const seatList="json_array("+roomSeats+") AS seats";
const pollColumns="SELECT r.last_seen,r.seat_until,r.revision,CASE WHEN r.revision<>? THEN r.data END AS data,"+seatList;
const roomWithPeers=pollColumns+",(SELECT json_group_array("+
 "json_object('id',p.participant,'seq',p.seq,'frames',p.frames)) FROM tidebound_presence p "+
 "WHERE p.code=r.code AND p.participant IN ("+roomSeats+") AND p.participant<>? "+
 "AND p.seq>? AND p.frames!='[]') AS peers FROM tidebound_v2_rooms r WHERE r.code=?";

async function presence(db,a,id,read){
 validatePresence(a);
 const room=await read(a.room,false,null,true);
 const members=room?JSON.parse(room.seats).filter(Boolean):[];
 if(!members.includes(id))return jsonResponse({error:'Join this room first'},403);
 const others=members.filter(p=>p!==id);
 if(!a.leave)await touchRoom(db,a.room,room,id);
 for(const signal of a.signals||[])requireGame(others.includes(signal.to),'Invalid signal target');
 const now=Date.now();
 const exchange=async()=>{
  let skipped=false;
  if(a.leave){
   // Clear immediately, retaining the last write time so a leave cannot reset the cooldown.
   await db.prepare("UPDATE tidebound_presence SET frames='[]' WHERE participant=? AND code=? AND frames!='[]'")
    .bind(id,a.room).run();
  }else if(a.frames.length){
   // One atomic rate check per participant across rooms, including concurrent requests.
   const result=await db.prepare(
    'INSERT INTO tidebound_presence(participant,code,seq,frames) SELECT ?,?,?,? '+
    'WHERE NOT EXISTS (SELECT 1 FROM tidebound_presence WHERE participant=? AND seq>?) '+
    'ON CONFLICT(participant,code) DO UPDATE SET seq=excluded.seq,frames=excluded.frames'
   ).bind(id,a.room,now,JSON.stringify(a.frames),id,now-140).run();
   skipped=result.meta.changes===0;
  }
  const response=await explorerExchange(db,a,id,others,now);
  if(skipped)response.skipped=true;
  return jsonResponse(response);
 };
 try{return await exchange()}catch(error){
  if(!/no such table: (?:main\.)?tidebound_presence\b/i.test(error.message))throw error;
  // Existing deployments and fresh local databases need no manual migration.
  if(!a.frames.length)return jsonResponse({peers:[]});
  await ensurePresence(db);
  return exchange();
 }
}

// One short lease per signed-in browser session, independent of seats and
// motion. Only the aggregate is returned to the lobby.
async function onlinePlayers(db,id,count){
 const now=Date.now(),cutoff=now-60000;
 const touch=()=>db.prepare('INSERT INTO tidebound_online (participant,seen) VALUES (?,?) ON CONFLICT(participant) DO UPDATE SET seen=excluded.seen WHERE tidebound_online.seen<=?')
   .bind(id,now,now-12000).run();
 try{await touch()}catch(e){
  if(!/no such table: (?:main[.])?tidebound_online/.test(e.message))throw e;
  await db.prepare('CREATE TABLE IF NOT EXISTS tidebound_online (participant TEXT PRIMARY KEY, seen INTEGER NOT NULL)').run();
  await touch();
 }
 if(!count)return;
 await db.prepare('DELETE FROM tidebound_online WHERE seen<=?').bind(cutoff).run();
 return (await db.prepare('SELECT COUNT(*) AS total FROM tidebound_online WHERE seen>?').bind(cutoff).first()).total;
}

// Seat deadlines are keyed by participant ID, so a shuffle cannot swap
// connection status. The indexed last_seen holds the last deadline in the
// room. Only after that seat goes offline does the five-minute grace begin.
const activeLease=30000,backgroundLease=90000;
const roomTimeout=5*60*1000;
async function ensureRooms(db){
 await db.prepare("CREATE TABLE IF NOT EXISTS tidebound_v2_rooms (code TEXT PRIMARY KEY, revision INTEGER NOT NULL, data TEXT NOT NULL, last_seen INTEGER, seat_until TEXT NOT NULL DEFAULT '{}')").run();
 const index=()=>db.prepare('CREATE INDEX IF NOT EXISTS tidebound_room_activity ON tidebound_v2_rooms(last_seen)').run();
 try{await index()}catch(e){
  if(!/no such column: .*last_seen/i.test(e.message))throw e;
  // A deployment must not immediately expire existing rooms. Concurrent
  // first requests may both see the previous schema.
  try{await db.prepare('ALTER TABLE tidebound_v2_rooms ADD COLUMN last_seen INTEGER').run()}
  catch(err){if(!/duplicate column name: last_seen/i.test(err.message))throw err}
  await index();
 }
 const initialize=()=>db.prepare("UPDATE tidebound_v2_rooms SET last_seen=?,seat_until='{}' WHERE last_seen IS NULL").bind(Date.now()+activeLease).run();
 try{await initialize()}catch(e){
  if(!/no such column: .*seat_until|has no column named seat_until/i.test(e.message))throw e;
  try{await db.prepare("ALTER TABLE tidebound_v2_rooms ADD COLUMN seat_until TEXT NOT NULL DEFAULT '{}'").run()}
  catch(err){if(!/duplicate column name: seat_until/i.test(err.message))throw err}
  await initialize();
 }
}
function offlineMask(seats,id,leases){
 const now=Date.now();
 return String(seats.reduce((mask,seat,i)=>seat&&seat!==id&&!(leases[seat]>now)?mask|(1<<i):mask,0));
}
function roomResponse(s,id,leases){
 const result=jsonResponse(view(s,id));
 result.headers.set('X-Tide-Offline',offlineMask(s.players.map(p=>p.id),id,leases));
 return result;
}
async function touchRoom(db,code,row,id,background=false){
 const leases=JSON.parse(row.seat_until);
 const until=Date.now()+(background?backgroundLease:activeLease);
 // Skip redundant refreshes. Update a single JSON key atomically so
 // concurrent heartbeats from other players cannot overwrite each other.
 if((leases[id]||0)<=until-10000){
  const path='$."'+id+'"';
  await db.prepare('UPDATE tidebound_v2_rooms SET seat_until=json_set(seat_until,?,?),last_seen=MAX(COALESCE(last_seen,0),?) WHERE code=? AND COALESCE(json_extract(seat_until,?),0)<=?')
   .bind(path,until,until,code,path,until-10000).run();
 }
 return leases;
}

async function gameRoute(req,env,url,path){
 if(!env.TIDEBOUND_PASSWORD||!env.SESSION_SIGNING_KEY||!env.GAME_DB)return gamePage('<h1>Game setup pending</h1><p>The host needs to configure access.</p>',503);
 if(req.method==='POST'&&req.headers.get('Origin')!==url.origin)return jsonResponse({error:'Forbidden'},403);
 if(path==='/catan/logout'&&req.method==='POST'){
  const token=await gameToken(req,env);
  if(token)try{await env.GAME_DB.prepare('DELETE FROM tidebound_online WHERE participant=?').bind(await publicId(token)).run()}catch{}
  return redirect(GAME_COOKIE+'=; Path=/catan; Max-Age=0; Secure; HttpOnly; SameSite=Strict','/catan');
 }
 if(path==='/catan'||path==='/catan/'){
  if(req.method==='POST'){
   let pw;try{pw=(await req.formData()).get('password')}catch{}
   if(typeof pw!=='string'||pw.length>256||!await equal(pw,env.TIDEBOUND_PASSWORD))return gamePage(GAME_LOGIN.replace('__ERROR__','<p>Incorrect password.</p>'),401);
   const data=(Date.now()+86400000)+'.'+hex(crypto.getRandomValues(new Uint8Array(24)));return redirect(GAME_COOKIE+'='+data+'.'+await sign('tidebound.'+data,env)+'; Path=/catan; Max-Age=86400; Secure; HttpOnly; SameSite=Strict','/catan');
  }
  if(req.method==='GET'||req.method==='HEAD')return gamePage(await gameToken(req,env)?GAME_HTML:GAME_LOGIN.replace('__ERROR__',''));
 }
 const audio=/^[/]catan[/]audio[/][a-z0-9_]+[.]mp3$/.test(path);
 if(path!='/catan/api'&&!audio)return jsonResponse({error:'Not found'},404);
 const token=await gameToken(req,env);if(!token)return jsonResponse({error:'Unlock first'},401);
 if(audio){
  if(!['GET','HEAD'].includes(req.method))return new Response(null,{status:405});
  const asset=await env.ASSETS.fetch(req);
  if(!asset.ok||!asset.headers.get('Content-Type')?.startsWith('audio/'))return new Response(null,{status:asset.status===416?416:404});
  const headers=new Headers(asset.headers);
  headers.set('Cache-Control','private, max-age=3600');
  return new Response(asset.body,{status:asset.status,headers});
 }
 const id=await publicId(token),db=env.GAME_DB;
 try{

  const read=async (code,withPeers=false,revision=null,seatsOnly=false)=>{
   const lookup=()=>seatsOnly
    ? db.prepare("SELECT r.last_seen,r.seat_until,r.revision,"+seatList+" FROM tidebound_v2_rooms r WHERE r.code=?").bind(code).first()
    : withPeers
    ? db.prepare(roomWithPeers).bind(revision??-1,id,Date.now()-5000,code).first()
    : revision!==null
    ? db.prepare(pollColumns+" FROM tidebound_v2_rooms r WHERE r.code=?").bind(revision,code).first()
    : db.prepare('SELECT last_seen,seat_until,revision,data FROM tidebound_v2_rooms WHERE code=?').bind(code).first();
   let row;
   try{row=await lookup()}catch(e){
    if(/no such table: (?:main\.)?tidebound_v2_rooms\b|no such column: (?:r\.)?(?:last_seen|seat_until)\b/i.test(e.message))await ensureRooms(db);
    else if(!withPeers||!/no such table: (?:main\.)?tidebound_presence\b/i.test(e.message))throw e;
    else await ensureRooms(db);
    if(withPeers)await ensurePresence(db);
    row=await lookup();
   }
   const cutoff=Date.now()-roomTimeout;
   if(row?.last_seen!=null&&row.last_seen<=cutoff){
    // A simultaneous member refresh may have already extended the lease.
    const removed=await db.prepare('DELETE FROM tidebound_v2_rooms WHERE code=? AND last_seen<=?').bind(code,cutoff).run();
    if(removed.meta.changes)return null;
    row=await lookup();
   }
   return row;
  };
  if(req.method==='GET'){
   const code=url.searchParams.get('room')||'';
   if(!/^[A-F0-9]{6}$/.test(code))return jsonResponse({error:'Invalid room code'},400);
   const withPeers=url.searchParams.get('presence')==='1';
   const conditional=req.headers.get('If-None-Match')||'';
   const cached=req.headers.get('X-Tide-Poll')==='compact'&&conditional.match(/^"v7-([A-F0-9]{6})-([0-9]{1,12})-([a-f0-9]+)(?:-p[0-9._]*)?"$/);
   const revision=cached&&cached[1]===code&&cached[3]===id?Number(cached[2]):null;
   const heartbeat=!withPeers&&conditional==='*';
   const row=await read(code,withPeers,revision,heartbeat);
   if(!row)return jsonResponse({error:'Room not found'},404);
   const s=row.data?upgradeRoom(JSON.parse(row.data)):null;
   const seats=s?s.players.map(p=>p.id):JSON.parse(row.seats);
   if(!seats.includes(id))return jsonResponse({error:'Join this room first'},403);
   const leases=await touchRoom(db,code,row,id,heartbeat);
   const now=Date.now();
   const peers=withPeers?JSON.parse(row.peers).filter(p=>now-p.seq<5000):[];
   // Sequence plus seat distinguishes simultaneous updates and removals. Age
   // ticks alone do not force clients to download a full room every poll.
   const poses=withPeers?'-p'+peers.map(p=>seats.indexOf(p.id)+'.'+p.seq).sort().join('_'):'';
   const tag='"v7-'+code+'-'+row.revision+'-'+id+poses+'"';
   const headers={...baseHeaders,'Cache-Control':'private, no-cache',Vary:'Cookie',ETag:tag,'X-Tide-Offline':offlineMask(seats,id,leases)};
   // Refresh the lease on the existing authenticated poll, including 304s.
   const pulse=req.headers.get('X-Tide-Online');
   if(pulse==='touch'||pulse==='count'){
    try{
     const total=await onlinePlayers(db,id,pulse==='count');
     if(total!==undefined)headers['X-Tide-Online']=String(total);
    }catch{} // A missing count must never interrupt a turn.
   }
   const matches=conditional.split(',').map(x=>x.trim());
   if(matches.some(x=>x===tag||x==='W/'+tag||x==='*'))return new Response(null,{status:304,headers});
   const state=s?view(s,id):{code,motionOnly:true};
   if(withPeers)state.peers=peers.map(p=>({id:p.id,seq:p.seq,age:Math.max(0,now-p.seq),frames:JSON.parse(p.frames)}));
   return new Response(JSON.stringify(state),{headers:{...headers,'Content-Type':'application/json; charset=utf-8'}});
  }
  if(req.method!=='POST'||!req.headers.get('Content-Type')?.startsWith('application/json'))return jsonResponse({error:'Method not allowed'},405);
  if(Number(req.headers.get('Content-Length'))>98304)return jsonResponse({error:'Too large'},413);
  const raw=await req.text();
  if(raw.length>98304||enc.encode(raw).length>98304)return jsonResponse({error:'Too large'},413);
  let a;try{a=JSON.parse(raw)}catch{return jsonResponse({error:'Invalid JSON'},400)}
  if(raw.length>8000&&!(a?.type==='presence'&&Array.isArray(a.signals)&&a.signals.length))return jsonResponse({error:'Too large'},413);
  requireGame(a&&typeof a.type==='string','Invalid action');
  if(a.type==='online')return jsonResponse({online:await onlinePlayers(db,id,true)});
  const name=typeof a.name==='string'?a.name.trim():'';
  if(a.type==='create'){requireGame(name.length>0&&name.length<=24,'Enter a nickname (1–24 characters)');
  await ensureRooms(db);
  // Reclaim abandoned rooms even when nobody ever tries the old code.
  await db.prepare('DELETE FROM tidebound_v2_rooms WHERE code IN (SELECT code FROM tidebound_v2_rooms WHERE last_seen<=? ORDER BY last_seen LIMIT 32)').bind(Date.now()-roomTimeout).run();
  for(let i=0;i<5;i++){
   const code=hex(crypto.getRandomValues(new Uint8Array(3))).toUpperCase();
   const s=createGame(code,a.expanded);
   addPlayer(s,name,id);
   const until=Date.now()+activeLease,leases={[id]:until};
   const r=await db.prepare('INSERT INTO tidebound_v2_rooms(code,revision,data,last_seen,seat_until) VALUES(?,1,?,?,?) ON CONFLICT(code) DO NOTHING')
    .bind(code,JSON.stringify(s),until,JSON.stringify(leases)).run();
   if(r.meta.changes===1)return roomResponse(s,id,leases);
  }
  throw new Error('Could not create room')}
  requireGame(typeof a.room==='string'&&/^[A-F0-9]{6}$/.test(a.room),'Invalid room code');
  if(a.type==='presence')return await presence(db,a,id,read);
  for(let i=0;i<COLORS.length;i++){let row=await read(a.room);requireGame(row,'Room not found');let s=upgradeRoom(JSON.parse(row.data));
   if(a.type==='join'){if(player(s,id))return roomResponse(s,id,await touchRoom(db,a.room,row,id));requireGame(name.length>0&&name.length<=24,'Enter a nickname (1–24 characters)');addPlayer(s,name,id)}
   else action(s,id,a);
   const until=Date.now()+activeLease,path='$."'+id+'"';
   const r=await db.prepare('UPDATE tidebound_v2_rooms SET revision=revision+1,data=?,last_seen=MAX(COALESCE(last_seen,0),?),seat_until=json_set(seat_until,?,MAX(COALESCE(json_extract(seat_until,?),0),?)) WHERE code=? AND revision=?')
    .bind(JSON.stringify(s),until,path,path,until,a.room,row.revision).run();
   if(r.meta.changes===1)return roomResponse(s,id,JSON.parse(row.seat_until));
  }return jsonResponse({error:'Room changed; try again'},409)
 }catch(e){return e instanceof GameInputError?jsonResponse({error:e.message},400):jsonResponse({error:'Game unavailable'},503)}
}

export default {async fetch(request,env){
  let url=new URL(request.url);let path;try{path=decodeURIComponent(url.pathname)}catch{return new Response('Bad request',{status:400});}
  if(path==='/catan'||path.startsWith('/catan/'))return gameRoute(request,env,url,path);
  if(path==='/')return new Response(null,{status:302,headers:{...baseHeaders,Location:'/catan'}});
  return new Response('Not found',{status:404,headers:baseHeaders});
}};
