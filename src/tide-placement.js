/* Projected DOM labels share the camera's projection on both graphics paths.
   Preserve button identity on camera changes so focus and pointer capture survive. */
const TidePlacement = (() => {
  const costs = {trail:[1,1,0,0,0], camp:[1,1,1,1,0], haven:[0,0,2,0,3]};
  function legal(s, type) {
    if (!s || s.players[s.turn]?.id !== 'me' || !Object.hasOwn(costs,type)) return [];
    const {board:b, sites, trails, phase} = s;
    if (phase === 'build') {
      if (costs[type].some((cost,i) => s.hand[i] < cost)) return [];
    } else if (type !== ({found:'camp',foundTrail:'trail',free:'trail'})[phase]) return [];

    const owned = Object.values(sites).filter(site => site.owner === 'me');
    const linked = v => sites[v] ? sites[v].owner === 'me' :
      b.edges.some((e,i) => (v===e.a || v===e.b) && trails[i]==='me');
    const result = [];
    if (type === 'trail') {
      if (Object.values(trails).filter(owner => owner === 'me').length >= 15) return [];
      b.edges.forEach(({a,b},i) => {
        if (!trails[i] && (phase === 'foundTrail' ? a===s.setup || b===s.setup : linked(a) || linked(b))) result.push(i);
      });
    } else if (type === 'haven') {
      if (owned.filter(site => site.level === 2).length >= 4) return [];
      b.vertices.forEach((_,i) => {
        if (sites[i]?.owner === 'me' && sites[i].level === 1) result.push(i);
      });
    } else {
      if (owned.filter(site => site.level === 1).length >= 5) return [];
      b.vertices.forEach((_,i) => {
        if (sites[i] || b.edges.some(e => (e.a===i && sites[e.b]) || (e.b===i && sites[e.a]))) return;
        if (phase === 'found' || linked(i)) result.push(i);
      });
    }
    return result;
  }

  function installStyle() {
    const css = document.createElement('style');
    css.textContent = `
/* Hidden overflow can be scrolled by keyboard focus independently of the canvas. */
#overlay {overflow:clip}
#overlay .tb-map {
  position:absolute; transform:translate(-50%,-50%); display:grid; place-items:center;
  white-space:nowrap; margin:0; padding:0; font:700 12px/1 system-ui,sans-serif; letter-spacing:0;
  border:0; background:transparent; box-shadow:none; pointer-events:auto;
  touch-action:none; user-select:none; border-radius:50%; -webkit-tap-highlight-color:transparent;
}
#overlay .tb-map > * {pointer-events:none}
#overlay .tb-map:focus-visible {outline:2px solid #fff;outline-offset:2px;z-index:4}
#overlay .tb-token {
  width:var(--coin); height:var(--coin); color:#392810; font:bold calc(var(--coin)*.59)/1 Georgia,serif;
  font-variant-numeric:lining-nums; background:radial-gradient(ellipse at 40% 22%,#e8dcc7 5%,#e8d5ad 65%,#c08e3a);
  border:1px solid #61411e; box-shadow:0 1px 0 #fff4c7 inset,0 1px 0 #8c602e,0 2px 4px #081e24a6;
  transition:box-shadow .16s ease,filter .16s ease;
}
#overlay .tb-pips {display:flex;gap:1px;position:absolute;bottom:10%}
#overlay .tb-pips i {background:currentColor;border-radius:50%;width:max(1.5px,calc(var(--coin)*.079));aspect-ratio:1}
#overlay .tb-token b {margin-bottom:10%;font-weight:bold}
#overlay .tb-token.tb-hot {color:#ac341e}
#overlay .tb-token.tb-blocked {
  background:linear-gradient(145deg,#435254,#1c2529);color:#ebdec0;border-color:#e6be81;
  box-shadow:0 2px 4px #1118;
}
#overlay .tb-blocked::after {content:"";position:absolute;width:100%;height:2px;background:#fb7358;transform:rotate(-42deg);border-radius:1px}
#overlay .tb-token.tb-move {box-shadow:0 0 0 2px #ffda87,0 0 0 3px #633a1c,0 3px 6px #291a0ca6}
#overlay .tb-token.tb-pay {animation:tb-payday 1s ease-out 2}
#overlay .tb-token:is(:hover,:focus-visible) {filter:brightness(1.12);box-shadow:0 0 0 2px white,0 2px 7px #092326}
#overlay .tb-port {
  display:flex;gap:2px;letter-spacing:-.02em;color:#fff6d8;
  background:#0c2c37de;border:1px solid #f0d69890;border-radius:16px;
  padding:2px 4px;font-size:clamp(10px,calc(var(--coin)*.4),13px);box-shadow:0 1px 3px #081e2466
}
#overlay .tb-port .resourceIcon {width:1.15em;height:1.15em;margin:0}
#overlay .tb-port.tb-owned {border-color:var(--crew);box-shadow:0 0 0 1px var(--crew)}
#overlay .tb-robber-handle {
  z-index:3; cursor:grab; border:1px dashed #f6cd82;
  box-shadow:0 0 0 1px #1a222977,0 0 8px #ffd87d66;
}
#overlay .tb-robber-handle:hover {border-style:solid;box-shadow:0 0 8px #ffdc86}
#overlay.tb-dragging .tb-robber-handle {cursor:grabbing;opacity:0}
#overlay.tb-dragging .tb-token {opacity:.45}
#overlay.tb-dragging .tb-drop-target {opacity:.15}
#overlay .tb-drop-outline {position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
#overlay .tb-drop-outline polygon {fill:#f6c95833;stroke:#ffe4a1;stroke-width:2.5px;stroke-linejoin:round;filter:drop-shadow(0 1px 1px #493310)}

#overlay .tb-pin {
  width:var(--hit);height:var(--hit);z-index:2;
  color:var(--crew);cursor:pointer;
}
#overlay .tb-pin::before {
  content:"";display:block;border-radius:50%;width:27%;height:27%;box-sizing:border-box;
  border:1.5px solid #fff5cb;background:#143938aa;
  box-shadow:0 0 0 1px #1733309c,0 1px 3px #091e2077;
  transition:width .13s ease,height .13s ease,background .13s ease;
}
#overlay .tb-haven::before {width:56%;height:56%;background:transparent;border:2px dashed #ffdf86}
#overlay .tb-trail::before {width:48%;height:20%;transform:rotate(var(--bearing));border-radius:9px}
#overlay .tb-ghost {
  position:absolute;bottom:50%;width:105%;height:112%;opacity:0;translate:0 -14%;
  filter:drop-shadow(0 2px 2px #092222b0);transition:opacity .12s,translate .17s;
}
#overlay .tb-trail .tb-ghost {
  bottom:auto;translate:0 0;width:var(--span);height:22%;transform:rotate(var(--bearing));
  border-radius:2px;background:var(--crew);border:1px solid #fff1cf;box-shadow:0 -2px inset #0003;
}
#overlay .tb-pin:is(:focus-visible,:active) {z-index:4}
#overlay .tb-pin:is(:focus-visible,:active)::before {width:50%;height:50%;background:var(--crew)}
#overlay .tb-pin:is(:focus-visible,:active) .tb-ghost {opacity:.95;translate:0 0}
@media (hover:hover) {
  #overlay .tb-pin:hover {z-index:4}
  #overlay .tb-pin:hover::before {width:50%;height:50%;background:var(--crew)}
  #overlay .tb-pin:hover .tb-ghost {opacity:.95;translate:0 0}
}
@keyframes tb-payday {0%,80%,100% {outline:0 solid transparent} 20% {outline:3px solid #ffe595;outline-offset:1px} 75% {outline:1px solid #ffe59500;outline-offset:9px}}
@media (prefers-reduced-motion:reduce) {#overlay .tb-map,#overlay .tb-map::before,#overlay .tb-ghost,#overlay .tb-token.tb-pay {transition:none;animation:none}}
`;
    document.head.append(css);
  }

  // Tiny isometric studies of a cottage and a tower compound for hover previews.
  function preview(type) {
    if (type === 'trail') return node('span',null,'tb-ghost');
    const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('class','tb-ghost');
    svg.setAttribute('viewBox','0 0 40 44');
    svg.setAttribute('aria-hidden','true');
    function face(d,fill) {
      const path = document.createElementNS(svg.namespaceURI,'path');
      path.setAttribute('d',d);
      path.setAttribute('fill',fill);
      path.setAttribute('stroke','#34291e');
      path.setAttribute('stroke-width','1.2');
      path.setAttribute('stroke-linejoin','round');
      svg.append(path);
    }
    if (type === 'haven') {
      face('M21 16L31 12L37 15V33L26 37L21 35Z','#eadfbd');
      face('M31 4L38 15L27 19L20 16Z','currentColor');
      face('M27 19L31 4L38 15Z','#0002');
      face('M30 22L33 21V26L30 27Z','#443327');
    }
    face('M4 26L15 13L25 23V36L15 41L4 36Z','#fff2cc');
    face('M15 41V27L25 23V36Z','#b69b6c');
    face('M2 26L9 13L21 9L29 21L15 27L9 17Z','currentColor');
    face('M8 37V30Q11 27 12 31V39Z','#523728');
    face('M18 30L21 29V33L18 34Z','#513b22');
    return svg;
  }
  let drag=null;
  const canMove = s => s?.phase === 'robber' && s.players[s.turn]?.id === 'me';
  function active(d){
    return !busy && canMove(state) && !cam.roam && state.code===d.code &&
      state.robber===d.from && state.board.variant===d.variant;
  }
  function release(at=-1) {
    const d=drag;
    if(!d)return;
    drag=null;
    d.events.abort();
    if(d.handle.hasPointerCapture?.(d.id))d.handle.releasePointerCapture(d.id);
    d.layer.classList.remove('tb-dragging');
    d.outline.setAttribute('points','');
    d.coins[d.target]?.classList.remove('tb-drop-target');
    if(at>=0 && at!==d.from && active(d)){
      clearRobberDrag(at);
      TideDialogs.steal(at);
    }else clearRobberDrag();
  }
  // Test the exact six sides in world space, never the tile's bounding circle.
  function destination(x,z){
    const root3=Math.sqrt(3);
    return state.board.tiles.findIndex((tile,i)=>{
      const dx=Math.abs(x-tile.x),dz=Math.abs(z-tile.y);
      return i!==state.robber && dx<=root3/2 && dz+dx/root3<=1;
    });
  }
  function highlight(d,index){
    d.coins[d.target]?.classList.remove('tb-drop-target');
    d.target=index;
    d.coins[index]?.classList.add('tb-drop-target');
    const tile=state.board.tiles[index];
    const points=tile ? tile.ids.map(i=>{
      const v=state.board.vertices[i];
      return project(v.x,v.y,.11).join(',');
    }).join(' ') : '';
    d.outline.setAttribute('points',points);
  }
  function follow(e,finish=false){
    const d=drag;
    if(!d || e.pointerId!==d.id)return;
    if(!active(d))return release();
    if(!d.moved && Math.hypot(e.clientX-d.startX,e.clientY-d.startY)<4){
      if(finish)release();
      return;
    }
    d.moved=true;
    const [x,z]=unprojectBoard(e.clientX,e.clientY,.11);
    const hit=document.elementFromPoint?.(e.clientX,e.clientY);
    const clear=!document.elementFromPoint || hit===d.layer || d.layer.contains(hit) ||
      hit===$('canvas') || hit===$('flat') || hit===$('board');
    const at=clear ? destination(x,z) : -1;
    if(finish)return release(at);
    if(at!==d.target)highlight(d,at);
    if(Number.isFinite(x+z))setRobberDrag(x,z,.36);
  }
  function grab(e,handle,layer,coins,outline){
    if(drag || e.button!==0 || e.isPrimary===false || !canMove(state) || cam.roam || busy)return;
    e.preventDefault();
    const events=new AbortController();
    const d=drag={events,handle,layer,coins,outline,id:e.pointerId,startX:e.clientX,startY:e.clientY,
      from:state.robber,code:state.code,variant:state.board.variant,target:-1,moved:false};
    const listen=(target,type,cb)=>target.addEventListener(type,cb,{capture:true,signal:events.signal});
    const cancel=()=>release();
    const cancelPointer=event=>{if(event.pointerId===d.id)cancel()};
    listen(window,'pointermove',event=>follow(event));
    listen(window,'pointerup',event=>follow(event,true));
    listen(window,'pointercancel',cancelPointer);
    listen(handle,'lostpointercapture',cancelPointer);
    listen(window,'blur',cancel);
    listen(window,'resize',cancel);
    listen(document,'visibilitychange',cancel);
    listen($('game'),'roamchange',cancel);
    listen($('leave'),'click',cancel);
    listen(window,'keydown',event=>{
      if(event.key==='Escape'){
        event.preventDefault();event.stopImmediatePropagation();cancel();
      }
    });
    // Window listeners remain a fallback on platforms without pointer capture.
    try { handle.setPointerCapture?.(e.pointerId) } catch {}
    layer.classList.add('tb-dragging');
    const tile=state.board.tiles[state.robber];
    setRobberDrag(tile.x+.3,tile.y,.36);
  }

  function robberControls(s,layer,fragment,pin,coins){
    const tile=s.board.tiles[s.robber];
    const label='Drag the robber to a new tile, or press Enter to choose a destination';
    const handle=pin('tb-robber-handle',label,tile.x+.3,tile.y,.38);
    handle.dataset.tip=label;
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('class','tb-drop-outline');
    svg.setAttribute('viewBox','0 0 100 100');
    svg.setAttribute('preserveAspectRatio','none');
    svg.setAttribute('aria-hidden','true');
    const outline=document.createElementNS(svg.namespaceURI,'polygon');
    outline.setAttribute('vector-effect','non-scaling-stroke');
    svg.append(outline);
    fragment.append(svg);
    handle.onpointerdown=e=>grab(e,handle,layer,coins,outline);
    handle.oncontextmenu=e=>e.preventDefault();
    handle.onclick=e=>{
      if(!e.detail && !drag && canMove(state)){
        coins.find((el,i)=>i!==s.robber && el.tabIndex===0)?.focus({preventScroll:true});
      }
    };
    coins.forEach((coin,i)=>{
      if(i!==s.robber)coin.onkeydown=e=>{
        if(e.key==='Escape' && !drag){
          e.preventDefault();
          handle.focus({preventScroll:true});
        }
      };
    });
    return handle;
  }

  let previous, previousMode, anchors, robberHandle;
  function populate(b, layer) {
    const s = state, type = mode;
    const fragment = document.createDocumentFragment();
    anchors = [];
    const me = s.players.find(p => p.id === 'me');
    layer.style.setProperty('--crew',me?.color || '#eeb566');
    function pin(className, label, x, z, y, road) {
      const el = node('button',null,'tb-map '+className);
      el.type = 'button';
      el.setAttribute('aria-label',label);
      fragment.append(el);
      anchors.push({el,x,z,y,road});
      return el;
    }
    const moving = canMove(s), coins=[];
    const roll = s.dice?.[0]+s.dice?.[1];
    b.tiles.forEach((tile,i) => {
      const n = tile.number, blocked = i === s.robber;
      const move = moving && !blocked;
      const label = (move?'Move robber to ':'Inspect ')+tile.kind+(n?' '+n:'')+(blocked?', blocked':'');
      const coin = pin('tb-token',label,tile.x,tile.y,.23);
      coins.push(coin);
      coin.append(node('b',n || '–'));
      if (n) {
        const dots = node('span',null,'tb-pips');
        for (let k=0; k<6-Math.abs(7-n); k++) dots.append(node('i'));
        coin.append(dots);
      }
      if (n === 6 || n === 8) coin.classList.add('tb-hot');
      if (blocked) coin.classList.add('tb-blocked');
      else if (roll === n && s.phase === 'build' && previous?.code === s.code && previous.phase === 'roll') coin.classList.add('tb-pay');
      if (move) {
        coin.classList.add('tb-move');
        coin.dataset.tip = label;
        coin.onclick = () => { if (!busy && state?.code === s.code && state.phase === 'robber' && state.players[state.turn]?.id === 'me' && i !== state.robber) TideDialogs.steal(i) };
      } else coin.dataset.inspectTile = String(i);
    });
    robberHandle=moving ? robberControls(s,layer,fragment,pin,coins) : null;
    for (const p of b.ports) {
      const [x,y,z] = portFrame(b,p).point(0,.22,.6);
      const owned = [p.a,p.b].some(v => s.sites[v]?.owner === 'me');
      const rate = p.kind < 0 ? '3:1' : '2:1';
      const tip = (owned?'Your port':'Port')+' · '+rate+' '+(p.kind < 0 ? 'any resource' : G[p.kind]);
      const tag = pin('tb-port'+(owned?' tb-owned':''),tip,x,z,y);
      if (p.kind >= 0) tag.append(resourceIcon(p.kind));
      tag.append(node('span',rate));
      tag.dataset.tip = tip;
      tag.onclick = () => inspectTile(b.tiles.findIndex(t => t.ids.includes(p.a) && t.ids.includes(p.b)));
    }
    for (const i of legal(s,type)) {
      const road = type === 'trail' ? b.edges[i] : null;
      const a = b.vertices[road ? road.a : i], d = road ? b.vertices[road.b] : a;
      const nearby = b.tiles.filter(t => t.ids.includes(road ? road.a : i) && (!road || t.ids.includes(road.b)));
      const description = nearby.map(t => t.kind+(t.number?' '+t.number:'')).join(' · ');
      const action = {camp:'Found settlement',haven:'Upgrade to city',trail:'Lay road'}[type];
      const el = pin('tb-pin tb-'+type,action+' '+(i+1)+', '+description,(a.x+d.x)/2,(a.y+d.y)/2,road ? .17 : .11,road);
      el.dataset.tip = action+' · '+description;
      el.append(preview(type));
      el.onclick = () => { if (!busy && state?.code === s.code && mode === type && legal(state,type).includes(i)) act(type,{at:i}) };
    }
    layer.replaceChildren(fragment);
    previous = s;
    previousMode = type;
  }

  function draw(b) {
    const layer = $('overlay');
    if (!anchors) installStyle();
    if(drag && !active(drag))release();
    if(!drag && (previous!==state || previousMode!==mode || !layer.firstChild))populate(b,layer);
    const width = layer.clientWidth, height = layer.clientHeight;
    const origin = project(0,0,0), east = project(1,0,0), south = project(0,1,0);
    const axis = k => Math.hypot(east[k]-origin[k],south[k]-origin[k]);
    const unit = Math.min(axis(0)*width,axis(1)*height)/100;
    // Even diameters keep half-width transforms on whole CSS pixels.
    const viewport = cam.viewport || {left:0,top:0,right:width,bottom:height};
    layer.style.setProperty('--coin',Math.min(40,Math.max(20,2*Math.round(unit*.28)))+'px');
    layer.style.setProperty('--hit',Math.min(48,Math.max(20,2*Math.round(unit*.4)))+'px');
    if(robberHandle){
      const horizontal=axis(0)*width/100;
      const vertical=Math.abs(project(0,0,.676)[1]-project(0,0,.087)[1])*height/100;
      robberHandle.style.width=Math.max(32,horizontal*.4+5)+'px';
      robberHandle.style.height=Math.max(36,unit*.31+vertical+5)+'px';
    }
    for (const {el,x,z,y,road} of anchors) {
      const [u,v] = project(x,z,y);
      el.style.left = u+'%';
      el.style.top = v+'%';
      const px = u*width/100, py = v*height/100;
      const inView = px >= viewport.left && px <= viewport.right && py >= viewport.top && py <= viewport.bottom;
      const tab = inView ? 0 : -1;
      if (el.tabIndex !== tab) el.tabIndex = tab;
      if (road) {
        const a = b.vertices[road.a], d = b.vertices[road.b];
        const [ax,ay] = project(a.x,a.y,y), [dx,dy] = project(d.x,d.y,y);
        const run = (dx-ax)*width/100, rise = (dy-ay)*height/100;
        el.style.setProperty('--bearing',Math.atan2(rise,run)+'rad');
        el.style.setProperty('--span',Math.hypot(run,rise)*.82+'px');
      }
    }
  }
  return {draw, dragPose:()=>drag, canPlace:type => legal(state,type).length > 0};
})();
function drawOverlay(board) { TidePlacement.draw(board) }
