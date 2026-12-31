// The phone bar forwards actions to the same validated controls as the rail.
const TideMobile=(()=>{
 const compact=matchMedia('(max-width: 700px), (max-width: 1024px) and (pointer: coarse), (max-height: 500px) and (max-width: 960px)');
 const game=$('game'),hud=$('hudToggle'),dock=$('dockToggle');
 const details=$('phoneDetails'),build=$('phoneBuild'),cards=$('phoneCards');
 let lastRoom,lastPhase;
 // Fullscreen the document, not just the canvas. The header and dialogs
 // live outside the board. Never release fullscreen started by another UI.
 const landscape=matchMedia('(orientation: landscape) and (pointer: coarse)');
 const root=document.documentElement,screenButton=$('phoneScreen');
 const current=()=>document.fullscreenElement||document.webkitFullscreenElement;
 const enter=root.requestFullscreen||root.webkitRequestFullscreen;
 const exit=document.exitFullscreen||document.webkitExitFullscreen;
 const supported=!!(enter&&exit&&(document.fullscreenEnabled??document.webkitFullscreenEnabled??true));
 let wanted=false,owned=false,pending=false,retry=false;
 function paintScreen(){
  screenButton.hidden=!supported||!wanted||!!current()&&!owned;
  const label=owned?'Exit fullscreen':'Fullscreen';
  screenButton.setAttribute('aria-label',label);
  screenButton.title=label;
  screenButton.querySelector('path').setAttribute('d',owned?
   'M9 3v6H3m12-6v6h6M9 21v-6H3m12 6v-6h6':
   'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6');
 }
 function release(){
  retry=false;
  if(owned&&current()===root){
   try{exit.call(document)?.catch(()=>{})}catch{}
  }
 }
 function changed(){
  if(current()===root&&pending){
   owned=true;pending=false;retry=false;
   if(!wanted)release();
  }else if(current()!==root&&owned){
   owned=false;retry=false;
  }
  paintScreen();
 }
 function denied(){
  pending=false;retry=wanted&&!current();paintScreen();
 }
 function request(){
  if(!supported||!wanted||pending||current())return;
  pending=true;
  try{
   const result=enter.call(root,{navigationUI:'hide'});
   result?.then(changed,denied);
  }catch{denied()}
 }
 function updateScreen(){
  const touchExplore=game.classList.contains('touch-roam')&&!!cam.roam;
  const next=!!state&&compact.matches&&(landscape.matches||touchExplore);
  if(next===wanted)return;
  wanted=next;
  if(wanted)request();else release();
  paintScreen();
 }
 for(const type of ['fullscreenchange','webkitfullscreenchange'])document.addEventListener(type,changed);
 document.addEventListener('webkitfullscreenerror',()=>{if(pending)denied()});
 landscape.addEventListener?.('change',updateScreen);
 game.addEventListener('roamchange',updateScreen);
 screenButton.onclick=()=>owned?release():request();
 // Some browsers require transient activation even after a rotation.
 $('board').addEventListener('click',e=>{if(retry&&e.isTrusted)request()},true);
 const open=button=>button.getAttribute('aria-expanded')==='true';
 function panes(which){
  const rail=which==='details',tools=which==='build',hand=which==='cards';
  setPane(hud,!rail);setPane(dock,!tools);
  game.classList.toggle('show-hand',hand);
  for(const [button,value] of [[details,rail],[build,tools],[cards,hand]])button.setAttribute('aria-expanded',String(value));
  if(which!=='chat'&&open($('chatToggle')))$('chatToggle').click();
  if(which)TideInspector.close();
  if(rail){
   $('controlRail').scrollTop=0;
   $('railBody').scrollTop=0;
   if(state?.offers.some(o=>o.to==='me'))$('offers').scrollIntoView?.({block:'nearest'});
  }
  if(state)drawBoard(true);
 }
 function modeChanged(){
  updateScreen();
  document.body.classList.toggle('compact-game',compact.matches);
  if(compact.matches){panes(null);if(state)sync()}
  else{
   game.classList.remove('show-hand');
   setPane(hud,false);setPane(dock,false);
   if(state)drawBoard(true);
  }
 }
 function sync(){
  updateScreen();
  if(!state||!compact.matches)return;
  const {phase,players,turn,code}=state,host=players[0].id==='me',mine=players[turn].id==='me';
  const lobby=phase==='lobby',building=mine&&phase==='build';
  if(code!==lastRoom||lastPhase!==phase)panes(null);
  lastRoom=code;lastPhase=phase;
  $('phoneCode').textContent=code;
  $('phonePhase').textContent=lobby?'Room '+code:$('round').textContent;
  $('phoneRoll').textContent=state.dice?'Rolled '+(state.dice[0]+state.dice[1]):'';
  $('phoneRound').hidden=lobby;
  const message=lobby?$('seats').textContent+' players · '+$('islandLabel').textContent:
   !mine||phase==='finished'?$('turnStatus').textContent:
   ({found:'Place a settlement',foundTrail:'Place a road',robber:'Move the robber',free:'Place a free road',roll:'Your turn · Roll the dice',discard:'Discard resources'})[phase]||
   (mode?'Choose a highlighted site':state.paired?'Your turn · Player 2':'Your turn');
  $('phoneMessage').textContent=state.discard?'Discard '+state.discard+' goods':message;
  const action=$('phoneAction'),secondary=$('phoneTrade');
  const target=lobby&&host?'start':mine&&phase==='roll'?'roll':building?'end':null;
  action.hidden=!target;
  if(target){
   action.dataset.target=target;
   action.textContent=mode&&building?'Cancel':target==='start'?'Start':$(target).textContent;
   action.disabled=$(target).disabled;
  }
  secondary.hidden=lobby?!host:!building;
  secondary.textContent=lobby?'New map':state.paired?'Bank':'Trade';
  secondary.dataset.target=lobby?'reroll':'tradeBtn';
  build.hidden=!building;
  cards.hidden=lobby||!$('hand').children.length;
  cards.textContent='Cards';
  cards.setAttribute('aria-label','Cards, '+$('handCount').textContent);
  details.textContent=(lobby?'Players':'Details')+(state.offers.some(o=>o.to==='me')?' •':'');
  if(open(dock)&&!building)panes(null);
 }
 for(const [button,name] of [[details,'details'],[build,'build'],[cards,'cards']]){
  button.onclick=()=>panes(open(button)?null:name);
 }
 for(const button of [$('phoneAction'),$('phoneTrade')])button.onclick=()=>{
  panes(null);
  if(button.dataset.target==='end'&&mode)cancelBuild();
  else $(button.dataset.target).click();
 };
 $('phoneMessage').onclick=()=>panes(open(details)?null:'details');
 $('phoneCopy').onclick=async()=>{
  await $('copyRoom').onclick();
  if($('copyRoom').textContent==='Copied!'){
   $('phoneCode').textContent='Copied!';
   setTimeout(()=>$('phoneCode').textContent=code,1600);
  }
 };
 $('phoneDismiss').onclick=()=>panes(null);
 $('chatToggle').addEventListener('click',()=>{if(compact.matches)panes('chat')},true);
 game.addEventListener('click',e=>{
  if(!compact.matches)return;
  if(e.target.closest('#buildDock button,.th-card,#exploreBtn,#start'))panes(null);
 },true);
 $('board').addEventListener('pointerdown',()=>{
  if(compact.matches&&open($('chatToggle')))$('chatToggle').click();
 },true);
 compact.addEventListener?.('change',modeChanged);
 if(compact.matches)modeChanged();
 $('phoneCopy').setAttribute('title','Copy room code');
 const vv=window.visualViewport;
 function keyboard(){
  game.style.setProperty('--keyboard',Math.max(0,innerHeight-vv.height-vv.offsetTop)+'px');
 }
 vv?.addEventListener('resize',keyboard);
 vv?.addEventListener('scroll',keyboard);
 return {sync,compact,updateScreen};
})();
