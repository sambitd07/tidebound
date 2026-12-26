;(function(){
'use strict';
const kinds=['timber','clay','grain','wool','ore','desert'], lands=['Woodland','Clay hills','Wheat fields','Pasture','Mountains','Desert'];
const pictures=[
 '<path fill="#a56837" d="M3 16 18 6q6-1 7 6L10 23z"/><path fill="#d19353" d="M3 16 18 6q4-1 5 2L8 19z"/><path fill="#824522" d="M8 21 23 11q6-1 7 6L15 28z"/><path fill="#b27543" d="M8 21 23 11q3-1 5 2L13 24z"/><g fill="#ffdb93" stroke="#774326"><ellipse cx="6" cy="20" rx="4" ry="5" transform="rotate(-30 6 20)"/><ellipse cx="12" cy="25" rx="4" ry="5" transform="rotate(-30 12 25)"/></g><path stroke="#c0823d" fill="none" d="M5 18q-2 4 2 4M11 23q-2 4 2 4"/>',
 '<path fill="#af5037" d="M2 14 19 6l11 5v9l-17 8-11-5z"/><path fill="#ffaf77" d="M2 14 19 6l11 5-17 8z"/><path fill="#e77a4b" d="m2 14 11 5v9L2 23z"/><path stroke="#843924" fill="none" d="m2 18 11 5 17-8m-9 4v5m3-10v4M8 17v4"/>',
 '<g transform="rotate(24 16 16)"><path d="M16 30V7" stroke="#daa034" stroke-width="2"/><path fill="#ffdf79" d="M16 11q-5-5 0-10 5 5 0 10M15 16q-7-1-7-9 7 2 7 9M17 16q7-1 7-9-7 2-7 9M15 22q-7-1-7-9 7 2 7 9M17 22q7-1 7-9-7 2-7 9"/><path fill="#dfa239" d="M15 28q-7-1-7-9 7 2 7 9M17 28q7-1 7-9-7 2-7 9"/></g>',
 '<path fill="#b0c9cb" d="M4 18Q0 10 8 9 10 1 17 6 25 2 26 11q8 2 2 10 0 7-8 6-6 6-11-1-8 0-5-8"/><path fill="#fff7de" d="M4 18Q0 10 8 9 10 1 17 6 25 2 26 11q7 4-1 9-3 6-9 2-6 5-8-2z"/><path fill="none" stroke="#bbbfaf" stroke-linecap="round" stroke-width="1.5" d="M10 16q0-7 7-6 6 1 3 6-4 4-5-1"/>',
 '<path fill="#778691" d="M2 21 8 8l11-4 11 12-4 9-15 3z"/><path fill="#c5d8db" d="m8 8 11-4 4 10-11 2z"/><path fill="#9fb4bc" d="m8 8 4 8L2 21z"/><path fill="#546070" d="m12 16 11-2 3 11-15 3z"/><path fill="#ebe7cb" d="m8 8 11-4-6 5-1 7z"/><path fill="#d7a866" d="m17 20 3-2 2 2-3 3z"/>',
 '<circle fill="#ffdf91" cx="22" cy="9" r="5"/><path fill="#ffda84" d="M2 22 13 10l16 15H2z"/><path fill="#b67b43" d="M13 10l16 15H10z"/><path fill="#e6b666" d="m10 25 13-10 8 10z"/>'
];
function icon(kind){
 const i=Number.isInteger(kind)?kind:kinds.indexOf(String(kind).toLowerCase());
 return pictures[i]?'<svg aria-hidden="true" class="ti-icon" viewBox="0 0 32 32">'+pictures[i]+'</svg>':'';
}
const metrics=[
 ['probability','Roll odds','Compares production odds at intersections of three productive tiles.'],
 ['resources','Resource yield','Compares average yield per tile across the five resources.'],
 ['numbers','Number spread','Rewards spacing between matching numbers and rolls with similar odds.'],
 ['clustering','Terrain mix','Rewards layouts with fewer adjacent tiles of the same terrain.'],
 ['ports','Port placement','Rewards spacing between generic ports and distance between specialized ports and their own resources.']
];
function scores(board){
 if(!board?.scores)return '';
 const value=k=>Math.min(100,Math.max(0,Math.round(board.scores[k])||0));
 return '<div class="ti-balance"><strong>Map balance</strong><span><b>'+value('overall')+'</b> / 100</span></div>'+
 metrics.map(([k,label,tip])=>'<button type="button" class="ti-score" data-tip="'+tip+'" aria-label="'+label+', '+value(k)+' out of 100. '+tip+'"><span>'+label+'</span><span class="ti-track"><i style="width:'+value(k)+'%"></i></span><b>'+value(k)+'</b></button>').join('');
}
let s,panel,opener,tip,anchor,timer,selected=-1,last='';
const tile=i=>s?.board?.tiles?.[i];
const escape=name=>String(name).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const chance=t=>((6-Math.abs(7-t.number))*100/36).toFixed(1)+'%';
function details(i){
 const t=tile(i),k=kinds.indexOf(t.kind),active=t.number&&s.robber!==i;
 let html='<div class="ti-head">'+icon(k)+'<div><small>Tile '+(i+1)+'</small><h2 id="ti-land">'+lands[k]+'</h2></div></div>';
 if(t.number){
   html+='<div class="ti-output"><strong>'+t.number+'</strong><div><b>'+kinds[k]+'</b><br>'+chance(t)+' roll chance</div></div>';
   html+='<div class="ti-supply"><span>Bank stock <b>'+s.stock[k]+'</b></span><span>Your rate <b>'+s.rates[k]+'∶1</b></span></div>';
 }else html+='<p>The desert produces no goods.</p>';
 if(s.robber===i)html+='<p class="ti-warning">'+(t.number?'Robber blocks production':'Robber here')+'</p>';
 const sites=t.ids.map(v=>s.sites[v]).filter(Boolean);
 html+='<h3>On this tile</h3>';
 if(!sites.length)html+='<p>No settlements or cities yet.</p>';
 for(const site of sites){
   const player=s.players.find(p=>p.id===site.owner);
   const name=site.owner==='me'?'You':escape(player?.name||'Player');
   const color=/^#[a-f0-9]{6}$/i.test(player?.color)?player.color:'#fff';
   html+='<div class="ti-site"><i style="background:'+color+'"></i><b>'+name+'</b><span>'+(site.level===2?'City':'Settlement')+'</span><strong>+'+(active?site.level:0)+'</strong></div>';
 }
 if(active)html+='<p class="ti-note">Each settlement earns 1 '+kinds[k]+' and each city earns 2 on a '+t.number+', subject to bank stock.</p>';
 const ports=s.board.ports.filter(p=>t.ids.includes(p.a)||t.ids.includes(p.b));
 if(ports.length)html+='<h3>Nearby ports</h3>';
 for(const p of ports){
   const mine=[p.a,p.b].some(v=>s.sites[v]?.owner==='me');
   html+='<div class="ti-port">'+(p.kind===-1?'3∶1 any good':icon(p.kind)+'2∶1 '+kinds[p.kind])+(mine?'<strong>Yours</strong>':'')+'</div>';
 }
 return html;
}
function close(){
 hideTip();
 if(!panel||panel.hidden)return;
 const returnFocus=panel.contains(document.activeElement);
 panel.hidden=true; selected=-1;
 if(returnFocus&&opener?.isConnected){
   opener.focus({preventScroll:true});
   hideTip();
 }
 opener=null;
}
function refresh(){
 if(!tile(selected))return close();
 const html=details(selected);
 if(html!==last)panel.lastElementChild.innerHTML=last=html;
}
function inspectTile(index){
 index=Number(index);
 if(!Number.isInteger(index)||!tile(index))return;
 hideTip();
 if(!panel){
   panel=document.createElement('section');
   panel.id='ti-panel';
   panel.setAttribute('aria-labelledby','ti-land');
   panel.innerHTML='<button type="button" aria-label="Close tile details"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path stroke="currentColor" stroke-width="1.8" stroke-linecap="round" d="M3 3l10 10M13 3 3 13"/></svg></button><div aria-live="polite" tabindex="0" aria-label="Tile details"></div>';
   panel.firstElementChild.addEventListener('click',close);
   (document.querySelector('.board')||document.body).append(panel);
 }
 if(!panel.contains(document.activeElement))opener=document.activeElement;
 selected=index;
 refresh();
 panel.hidden=false;
 panel.lastElementChild.scrollTop=0;
 if(opener?.matches?.(':focus-visible'))panel.firstElementChild.focus({preventScroll:true});
}
function update(state){
 if(s?.code!==state?.code||s?.board?.variant!==state?.board?.variant)close();
 s=state;
 if(selected>=0)refresh();
 if(anchor&&!anchor.isConnected)hideTip();
}
function tileTip(i){
 const t=tile(i);
 if(!t)return '';
 return lands[kinds.indexOf(t.kind)]+(t.number?' · '+t.kind+' on '+t.number+' ('+chance(t)+')':' · No production')+(s.robber===i?' · Robber here':'')+'\nInspect tile';
}
function hideTip(){
 clearTimeout(timer);
 if(tip)tip.hidden=true;
 if(anchor?.getAttribute('aria-describedby')==='ti-tip')anchor.removeAttribute('aria-describedby');
 anchor=null;
}
function showTip(el){
 if(!el?.isConnected||!el.getClientRects().length)return hideTip();
 const text=el.dataset.tip||tileTip(Number(el.dataset.tipTile??el.dataset.inspectTile));
 if(!text)return hideTip();
 if(!tip){
  tip=document.createElement('div');
  tip.id='ti-tip';
  tip.setAttribute('role','tooltip');
 }
 (el.closest('dialog[open]')||document.body).append(tip);
 tip.textContent=text;tip.hidden=false;
 if(!el.hasAttribute('aria-describedby'))el.setAttribute('aria-describedby','ti-tip');
 const card=el.matches?.('.th-card')&&el.querySelector('.th-body');
 const r=(card||el).getBoundingClientRect(),w=tip.offsetWidth,h=tip.offsetHeight;
 // A rail hint opens beside the control so that it never covers the next score.
 const beside=el.closest('.side')&&r.left>w+14;
 const x=beside?r.left-w-8:r.left+(r.width-w)/2;
 const y=beside?r.top+(r.height-h)/2:r.top>h+12?r.top-h-8:r.bottom+8;
 tip.style.left=Math.max(6,Math.min(innerWidth-w-6,x))+'px';
 tip.style.top=Math.max(6,Math.min(innerHeight-h-6,y))+'px';
}
function queueTip(e){
 const el=e.target.closest?.('[data-tip],[data-tip-tile],[data-inspect-tile]');
 if(e.pointerType==='touch'||!el||el===anchor)return;
 hideTip();anchor=el;
 timer=setTimeout(()=>showTip(el),el.matches?.('.th-card')?375:e.type==='focusin'?60:260);
}
function leaveTip(e){
 if(anchor&&!anchor.contains(e.relatedTarget))hideTip();
}
document.addEventListener('pointerover',queueTip);
document.addEventListener('focusin',queueTip);
document.addEventListener('pointerout',leaveTip);
document.addEventListener('focusout',leaveTip);
document.addEventListener('pointerdown',hideTip,true);
document.addEventListener('click',e=>{
 const chip=e.target.closest('[data-inspect-tile]');
 if(chip)inspectTile(chip.dataset.inspectTile);
 const score=e.target.closest('.ti-score');
 if(score){hideTip();anchor=score;showTip(score)}
});
document.addEventListener('keydown',e=>{
 if(e.key!=='Escape'||e.defaultPrevented)return;
 hideTip();
 if(!panel||panel.hidden||document.querySelector('dialog[open],#soundMenu[open]'))return;
 e.preventDefault();
 close();
},true);
window.addEventListener('scroll',hideTip,true);
window.addEventListener('resize',hideTip);
window.TideInspector={update,inspectTile,icon,scores,close};
window.inspectTile=inspectTile;
})();
