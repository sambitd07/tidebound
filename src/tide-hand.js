;const TideHand = (() => {
  const host = $('hand');
  const sounds = ['resource_wood','resource_brick','resource_grain','resource_wool','resource_ore'];
  const inks = ['#254734','#733f2e','#694715','#445338','#39433e'];
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const ease = 'cubic-bezier(.18,.78,.28,1)';
  const backArt = `<svg viewBox="0 0 100 150" fill="none" stroke="currentColor" stroke-width="1" aria-hidden="true">
    <rect x="5" y="5" width="90" height="140" rx="13"/>
    <rect x="8" y="8" width="84" height="134" rx="10" opacity=".6"/>
    <path d="M50 14Q28 30 15 44Q29 34 50 31Q71 34 85 44Q72 30 50 14Z
             M50 136Q28 120 15 106Q29 116 50 119Q71 116 85 106Q72 120 50 136Z"/>
    <circle cx="50" cy="75" r="32"/><circle cx="50" cy="75" r="28" stroke-dasharray="1 2"/>
    <path d="M50 25L56 68L83 75L56 82L50 125L44 82L17 75L44 68Z" fill="currentColor"/>
    <path d="M50 25L56 68L50 75L83 75L56 82L50 75V125L44 82L50 75H17L44 68L50 75Z" fill="#263f32"/>
    <circle cx="50" cy="75" r="5" fill="#263f32" stroke-width="2"/>
  </svg>`;
  const types = [...G,'Knight','Road Building','Invention','Monopoly','Point'];
  const cards = new Map();
  const stage = $('game');
  let room, game, incoming, picked;
  async function take(rect,commit) {
    if(picked)return;
    picked=rect;
    try{await commit()}finally{picked=null}
  }
  host.setAttribute('role','group');
  host.setAttribute('aria-label','Your resources and development cards');
  function makeCard(name,i) {
    const dev = i >= G.length;
    const button = node('button',null,'th-card');
    button.id = dev ? 'dev'+i : 'good'+i;
    button.dataset.card = name;
    button.classList.toggle('th-dev',dev);
    button.type = 'button';
    button.style.setProperty('--ink-card',inks[i] || '#352844');
    // Only fixed artwork from the local art module is inserted as markup.
    button.innerHTML = `<span class="th-body" aria-hidden="true">
      <span class="th-stack"></span>
      <span class="th-deal">
        <span class="th-reverse">${backArt}</span>
        <span class="th-ply"></span>
        <span class="th-edge th-left"></span><span class="th-edge th-right"></span>
        <span class="th-edge th-top"></span><span class="th-edge th-bottom"></span>
        <span class="th-face">
          <span class="th-art">${tideCardArt(dev ? name : i)}</span>
          <span class="th-caption"></span>
          <span class="th-gloss"></span>
          <strong class="th-count"></strong>
        </span>
      </span>
    </span><span class="th-delta" aria-hidden="true"></span>`;
    const body = button.querySelector('.th-body');
    const deal = button.querySelector('.th-deal');
    const count = button.querySelector('.th-count');
    const delta = button.querySelector('.th-delta');
    button.querySelector('.th-caption').textContent = name;
    button.addEventListener('click', () => {
      if (!game || busy) return;
      if (dev) { TideDialogs.openCard(name); return; }
      effect(sounds[i]);
      if (game.phase === 'build' && game.players[game.turn]?.id === 'me')
        TideDialogs.open('trade',i);
      else if (game.discard) TideDialogs.open('discard');
    });
    // Measure the fixed hit target, independent of the tilt and lift of its child.
    button.addEventListener('pointermove', e => {
      if (e.pointerType === 'touch' || reduced?.matches) return;
      const r = button.getBoundingClientRect();
      const x = Math.min(1,Math.max(0,(e.clientX-r.left)/r.width));
      const y = Math.min(1,Math.max(0,(e.clientY-r.top)/r.height));
      body.style.setProperty('--tilt-y',(x-.5)*28+'deg');
      body.style.setProperty('--tilt-x',(.5-y)*21+'deg');
      body.style.setProperty('--shine',(120-140*x)+'%');
    });
    const reset = () => {
      for (const key of ['--tilt-x','--tilt-y','--shine']) body.style.removeProperty(key);
    };
    button.addEventListener('pointerleave',reset);
    button.addEventListener('pointercancel',reset);
    return {button, deal, count, delta, name, dev, stack:button.querySelector('.th-stack')};
  }
  function animate(el, frames, options) {
    if (!el.animate || reduced?.matches) return;
    el.getAnimations?.().forEach(a => a.cancel());
    return el.animate(frames, {duration:420,easing:ease,...options});
  }
  // The front face is one card. Each extra copy adds an individually edged leaf.
  function stackCards(card, value) {
    const {button,stack,count} = card;
    count.textContent = value;
    const n = value - 1;
    const step = Math.min(5,27 / Math.max(1,n));
    while (stack.childElementCount > n) stack.lastChild.remove();
    while (stack.childElementCount < n) stack.prepend(node('span',null,'th-layer'));
    button.style.setProperty('--rise',Math.min(23,n*step*.85)+'px');
    for (let j=0;j<n;j++) {
      const depth = n-j;
      stack.children[j].style.transform =
        'translate3d('+(-depth*step*.45)+'px,'+(depth*step)+'px,'+(-2*depth)+'px)';
    }
  }
  function pulse(card,change) {
    const {count,delta,deal} = card;
    const gain = change > 0;
    delta.textContent = gain ? '+'+change : String(change);
    delta.classList.toggle('th-spent',!gain);
    animate(delta, [
      {opacity:0,transform:'translate(-50%,70%)'},
      {opacity:1,transform:'translate(-50%,0)',offset:.28},
      {opacity:1,transform:'translate(-50%,-5%)',offset:.78},
      {opacity:0,transform:'translate(-50%,-75%)'}
    ],{duration:1150,easing:'ease-in-out'});
    animate(count,[{transform:'scale(1)'},{transform:'scale(1.23)'},{transform:'scale(1)'}]);
    animate(deal,[
      {transform:'none'},
      {transform:gain ? 'translate3d(0,-12%,25px) rotateY(11deg)' : 'translate3d(0,4%,-20px) rotateX(14deg)'},
      {transform:'none'}
    ],{easing:'ease-in-out'});
  }
  function finishReveal(land=true) {
    if (!incoming) return;
    const {card,overlay,change,animation,timer} = incoming;
    incoming = null;
    clearTimeout(timer);
    if (animation) {
      animation.onfinish = animation.oncancel = null;
      animation.cancel();
    }
    overlay.remove();
    card.button.classList.remove('th-incoming');
    if (land) {
      stackCards(card,card.value);
      pulse(card,change);
    }
  }
  function reveal(card,change,origin) {
    finishReveal();
    const overlay = node('div',null,'th-reveal');
    overlay.setAttribute('role','status');
    overlay.setAttribute('aria-label','You drew '+card.name);
    const face = card.deal.cloneNode(true);
    // Artwork uses per-instance SVG IDs. A fresh plate keeps gradients local.
    face.querySelector('.th-art').innerHTML = tideCardArt(card.dev?card.name:G.indexOf(card.name));
    if(origin)overlay.style.setProperty('--ink-card',inks[G.indexOf(card.name)]);
    face.querySelector('.th-count').remove();
    overlay.append(face);
    const panel = host.getBoundingClientRect();
    if (panel.width) overlay.style.left = panel.left+panel.width/2+'px';
    stage.append(overlay);
    if (card.value === change) card.button.classList.add('th-incoming');
    const item = incoming = {card,overlay,change};
    const done = () => { if (incoming === item) finishReveal(); };
    if (reduced?.matches || !face.animate) {
      item.timer = setTimeout(done,1000);
      return;
    }
    const dest = card.deal.getBoundingClientRect();
    const from = overlay.getBoundingClientRect();
    const x = dest.left+dest.width/2-from.left-from.width/2;
    const y = dest.top+dest.height/2-from.top-from.height/2;
    const scale = dest.width/(from.width || 1);
    const flight = item.animation = animate(face,[
      origin ? {opacity:1,transform:'translate3d('+(origin.left+origin.width/2-from.left-from.width/2)+'px,'+
        (origin.top+origin.height/2-from.top-from.height/2)+'px,0) rotateY(-180deg) scale('+(origin.width/(from.width||1))+')'} :
        {opacity:0,transform:'translate3d(12%,26%,-140px) rotateZ(15deg) rotateY(-180deg) scale(.52)'},
      {offset:.12,opacity:1,easing:'ease-in-out',transform:'translate3d(4%,3%,0) rotateZ(6deg) rotateY(-180deg) scale(.93)'},
      {offset:.34,transform:'translate3d(0,-2%,0) rotateZ(-3deg) rotateY(8deg) scale(1.04)'},
      {offset:.48,transform:'translate3d(0,0,0) rotateZ(0deg) rotateY(0deg) scale(1)'},
      {offset:.69,easing:'cubic-bezier(.54,.02,.22,1)',transform:'translate3d(0,-2%,0) rotateZ(0deg) rotateY(0deg) scale(1)'},
      {offset:1,transform:'translate3d('+x+'px,'+y+'px,0) rotateZ('+card.button.style.getPropertyValue('--splay')+') rotateY(0deg) scale('+scale+')'}
    ],{duration:1650,easing:'linear',fill:'forwards'});
    if (flight) flight.onfinish = flight.oncancel = done;
    item.timer = setTimeout(done,1750);
  }
  function sync(next) {
    game = next;
    if (!game || game.phase === 'lobby' || room !== game.code) {
      finishReveal(false);
      cards.clear();
      host.replaceChildren();
      room = null;
      if (!game || game.phase === 'lobby') return;
    }
    const build = game.phase === 'build' && game.players[game.turn]?.id === 'me';
    const totals = [...game.hand];
    for (const name of types.slice(G.length))
      totals.push([...game.cards,...game.fresh].filter(c=>c===name).length);
    const slots = totals.filter(Boolean).length;
    host.style.setProperty('--slots',Math.max(1,slots));
    let pos = 0, draw;
    types.forEach((name,i) => {
      let card = cards.get(name);
      const value = totals[i];
      if (card && incoming?.card === card && value !== card.value) finishReveal(false);
      if (!value) {
        if (card) {card.button.remove();cards.delete(name);}
        return;
      }
      if (!card) {
        card = makeCard(name,i);
        cards.set(name,card);
        host.insertBefore(card.button,host.children[pos] || null);
      }
      const {button,deal,dev} = card;
      const offset = (pos-(slots-1)/2) / Math.max(1,(slots-1)/4);
      button.style.setProperty('--splay',offset*3+'deg');
      button.style.setProperty('--drop',offset*offset*1.9+'%');
      pos++;
      if (dev) {
        const {hint,reason,playable,fresh} = TideDialogs.cardInfo(name);
        button.dataset.tip = [hint,reason || 'Select to play.',fresh ? fresh+' new.' : ''].filter(Boolean).join(' ');
        button.setAttribute('aria-label',value+' '+name+'. '+button.dataset.tip);
        button.classList.toggle('th-ready',!!playable);
      } else {
        const hint = game.discard ? ' Choose goods to discard.' : build ? ' Select to trade.' : '';
        button.dataset.tip = 'Trade '+game.rates[i]+' '+name+' for one other good.'+hint;
        button.setAttribute('aria-label',value+' '+name+'.'+hint);
      }
      if (value === card.value) return;
      const change = value - (card.value || 0);
      card.value = value;
      if (room && (dev||picked) && change>0 && !document.hidden && !stage.classList.contains('roaming')) {
        if (change===value) stackCards(card,value);
        if (draw) stackCards(draw.card,draw.card.value);
        draw = {card,change};
      } else {
        stackCards(card,value);
        if (!room) {
          animate(deal, [
            {transform:'translate3d('+(-offset)*90+'%,105%,-90px) rotateZ(-26deg) rotateY(-180deg)'},
            {transform:'translate3d(0,0,0) rotateZ(0deg) rotateY(0deg)'}
          ],{delay:40*pos,duration:500,fill:'backwards',easing:'cubic-bezier(.26,.65,.28,1)'});
        } else pulse(card,change);
      }
    });
    room = game.code;
    if (draw) reveal(draw.card,draw.change,picked);
  }
  return {sync,backArt,take};
})();
