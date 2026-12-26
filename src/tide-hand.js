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
  let cards, room, game;
  function makeCard(name, i) {
    const button = node('button',null,'th-card');
    button.id = 'good'+i;
    button.type = 'button';
    const offset = i - 2;
    button.style.setProperty('--splay',offset * 4+'deg');
    button.style.setProperty('--drop',offset * offset * 3+'%');
    button.style.setProperty('--ink-card',inks[i]);
    // Only fixed artwork from the local art module is inserted as markup.
    button.innerHTML = `<span class="th-body" aria-hidden="true">
      <span class="th-deal">
        <span class="th-reverse">${backArt}</span>
        <span class="th-ply"></span>
        <span class="th-edge th-left"></span><span class="th-edge th-right"></span>
        <span class="th-edge th-top"></span><span class="th-edge th-bottom"></span>
        <span class="th-face">
          <span class="th-art">${tideCardArt(i)}</span>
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
    host.append(button);
    return {button, deal, count, delta};
  }
  function animate(el, frames, options) {
    if (!el.animate || reduced?.matches) return;
    el.getAnimations?.().forEach(a => a.cancel());
    el.animate(frames, {duration:420,easing:ease,...options});
  }
  function sync(next) {
    game = next;
    if (!game || game.phase === 'lobby') { room = null; return; }
    if (!cards) {
      host.setAttribute('role','group');
      host.setAttribute('aria-label','Your goods');
      cards = G.map(makeCard);
    }
    const build = game.phase === 'build' && game.players[game.turn]?.id === 'me';
    cards.forEach((card,i) => {
      const {button, count, deal, delta} = card;
      const value = game.hand[i], change = value - card.value;
      const hint = game.discard ? ' Choose goods to discard.' : build ? ' Select to trade.' : '';
      button.dataset.tip = 'Trade '+game.rates[i]+' '+G[i]+' for one other good.'+hint;
      button.setAttribute('aria-label',value+' '+G[i]+'.'+hint);
      if (room === game.code && value === card.value) return;
      count.textContent = value;
      button.classList.toggle('th-empty',!value);
      if (room !== game.code || card.value === undefined) {
        delta.textContent = '';
        animate(deal, [
          {transform:'translate3d('+(2-i)*90+'%,105%,-90px) rotateZ(-26deg) rotateY(-180deg)'},
          {transform:'translate3d(0,0,0) rotateZ(0deg) rotateY(0deg)'}
        ],{delay:60*i,duration:500,fill:'backwards',easing:'cubic-bezier(.26,.65,.28,1)'});
      } else if (change) {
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
      card.value = value;
    });
    room = game.code;
  }
  return {sync};
})();
