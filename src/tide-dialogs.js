;const TideDialogs = (() => {
  const mine = () => state.players[state.turn]?.id === 'me';
  const canTrade = () => mine() && state.phase === 'build';
  const sum = xs => xs.reduce((a,b) => a+b, 0);
  const empty = () => G.map(() => 0);
  const choice = $('chooseDialog'), trade = $('tradeDialog');
  const confirm = $('confirmChoice'), quantities = $('quantities');
  const partner = $('partner'), giveMarket = $('giveMarket'), wantMarket = $('wantMarket');
  const offer = $('offer'), market = $('market'), grid = $('tradeInputs');
  let promptKey, panelKey, refresh, session = 0;

  function button(label, fn, cls) {
    const b = node('button', label, cls);
    b.type = 'button';
    b.onclick = fn;
    return b;
  }
  function good(i, text = G[i]) {
    const label = node('span', null, 'td-good');
    label.append(resourceIcon(i), node('span', text));
    return label;
  }
  function close() {
    session++;
    refresh = null;
    for (const dialog of [choice, trade]) if (dialog.open) dialog.close();
  }
  function error(message) {
    if (!trade.open && !choice.open) return false;
    $(trade.open ? 'tradeError' : 'choiceError').textContent = message;
    return true;
  }
  async function submit(type, data) {
    if (busy) return;
    error('');
    const before = session;
    const pending = act(type, data);
    refresh?.();
    const accepted = await pending;
    if (before !== session) return;
    if (accepted) close();
    else refresh?.();
  }
  function show(dialog, update) {
    refresh = update;
    update();
    dialog.showModal();
    dialog.scrollTop = 0;
  }
  // Keep the same buttons mounted through polling and rapid taps.
  function stepper(values, i, label, controls, update) {
    const box = node('div', null, 'td-step');
    const less = button('−', () => { values[i]--; update(); });
    const more = button('+', () => { values[i]++; update(); });
    less.setAttribute('aria-label', 'Decrease ' + label);
    more.setAttribute('aria-label', 'Increase ' + label);
    const amount = node('output');
    amount.setAttribute('aria-label', label);
    box.append(less, amount, more);
    controls.push(limit => {
      amount.textContent = values[i];
      less.disabled = busy || !values[i];
      more.disabled = busy || values[i] >= limit;
      box.classList.toggle('td-filled', values[i] > 0);
    });
    return box;
  }

  function exchange(index) {
    if (!canTrade()) return;
    close();
    $('tradeError').textContent = '';
    trade.setAttribute('aria-label','Trading post');
    const tabs = node('div',null,'td-tabs');
    const players = node('section'), bank = node('section');
    const switchTo = toBank => {
      players.hidden = toBank;
      bank.hidden = !toBank;
      playerTab.setAttribute('aria-pressed', String(!toBank));
      bankTab.setAttribute('aria-pressed', String(toBank));
      $('tradeError').textContent = '';
    };
    const playerTab = button('Players', () => switchTo(false));
    const bankTab = button('Bank & ports', () => switchTo(true));
    tabs.append(playerTab,bankTab);
    tabs.hidden = !!state.paired;
    switchTo(state.paired || Number.isInteger(index));
    const give = empty(), want = empty(), controls = [], held = [];
    partner.replaceChildren(...state.players.filter(p => p.id !== 'me').map(p => new Option(p.name,p.id)));
    const note = node('p',null,'td-help');
    players.append(partner, grid, note, offer);
    grid.replaceChildren(...['Goods','Give','Request'].map(x => node('h3',x)));
    G.forEach((name,i) => {
      const label = good(i);
      held.push(node('small'));
      label.append(held[i]);
      grid.append(label, stepper(give,i,'offer of '+name,controls,update),
        stepper(want,i,'request for '+name,controls,update));
    });
    offer.onclick = () => submit('offer',{to:partner.value, give, want});
    const rateLabel = node('p',null,'td-help');
    const preview = node('div',null,'td-preview');
    bank.append(node('h3','Give from your hand'),giveMarket,node('h3','Receive from the bank'),wantMarket,preview,rateLabel,market);
    $('tradeForm').replaceChildren(tabs,players,bank);
    if (state.paired) bank.prepend(node('p','Player 2 can trade with the bank and ports only.','td-help'));
    const best = state.hand.findIndex((n,i) => n >= state.rates[i]);
    const first = Number.isInteger(index) ? index : Math.max(0,best);
    let prices;
    function updateMarket() {
      const signature = JSON.stringify([state.rates,state.hand,state.stock]);
      if (prices !== signature) {
        const giveId = prices ? +giveMarket.value : first;
        const wantId = prices ? +wantMarket.value : first;
        giveMarket.replaceChildren(...G.map((g,i) => new Option(state.rates[i]+' '+g+' · '+state.hand[i]+' held',i)));
        wantMarket.replaceChildren(...G.map((g,i) => new Option('1 '+g+' · '+state.stock[i]+' left',i)));
        giveMarket.value = giveId;
        wantMarket.value = wantId;
        prices = signature;
      }
      const from = +giveMarket.value, cost = state.rates[from];
      for (const item of wantMarket.options) item.disabled = +item.value === from || !state.stock[+item.value];
      if (wantMarket.selectedIndex < 0 || wantMarket.options[wantMarket.selectedIndex].disabled)
        wantMarket.selectedIndex = state.stock.findIndex((n,i) => i !== from && n > 0);
      const to = wantMarket.selectedIndex;
      preview.replaceChildren(good(from,cost+' '+G[from]), node('small','for'), to < 0 ? node('span','Sold out') : good(to,'1 '+G[to]));
      rateLabel.textContent = to < 0 ? 'No other goods are available.' :
        state.hand[from] < cost ? 'You need '+(cost-state.hand[from])+' more '+G[from]+'.' :
        cost === 4 ? 'Standard bank rate' : 'Your best port rate applies.';
      market.disabled = busy || to < 0 || state.hand[from] < cost;
    }
    giveMarket.onchange = wantMarket.onchange = updateMarket;
    market.onclick = () => submit('market',{give:+giveMarket.value,want:+wantMarket.value});
    function update() {
      if (!canTrade()) return close();
      partner.disabled = giveMarket.disabled = wantMarket.disabled = busy;
      G.forEach((_,i) => {
        held[i].textContent = state.hand[i];
        controls[2*i](want[i] ? 0 : state.hand[i]);
        controls[2*i+1](give[i] ? 0 : state.expanded ? 24 : 19);
      });
      const problem = give.some((n,i) => n > state.hand[i]) ? 'Your hand changed. Reduce your offer.' :
        !sum(give) || !sum(want) ? 'Choose different goods to give and receive.' :
        state.offers.length >= 12 ? 'Withdraw an offer before sending another.' : '';
      note.textContent = problem || 'Offers expire at the end of your turn.';
      offer.disabled = busy || state.paired || !!problem || !partner.value;
      updateMarket();
    }
    show(trade,update);
  }

  function prepare(title,hint) {
    close();
    choice.setAttribute('aria-labelledby','chooseHeading');
    $('chooseHeading').textContent = title;
    $('chooseHint').textContent = hint;
    $('choiceError').textContent = '';
    quantities.hidden = false;
    quantities.replaceChildren();
    confirm.hidden = false;
    confirm.textContent = 'Confirm';
  }
  function steal(at) {
    if (busy || !mine() || state.phase !== 'robber' || at === state.robber) return;
    const targets = state.targets[at];
    if (!targets.length) return act('move',{at});
    if (targets.length === 1) return drawFrom(at,targets[0]);
    prepare('Move the robber','Choose whose hand to draw from.');
    confirm.hidden = true;
    const buttons = targets.map(id => {
      const p = state.players.find(player => player.id === id);
      const b = button(p.name, () => drawFrom(at,id), 'td-target');
      b.style.borderLeftColor = p.color;
      b.append(node('small',p.count+(p.count===1?' resource':' resources')));
      quantities.append(b);
      return b;
    });
    show(choice,() => {
      if (!mine() || state.phase !== 'robber' || targets.join() !== state.targets[at].join()) return close();
      buttons.forEach(b => b.disabled = busy);
    });
  }
  function drawFrom(at,target) {
    const victim=state.players.find(p=>p.id===target);
    if (busy || !victim || !victim.count || !mine() || state.phase!=='robber' || !state.targets[at].includes(target)) return;
    const total=victim.count, room=state.code, source=state.robber;
    prepare('Draw from '+victim.name, 'Take one face-down resource card.');
    confirm.hidden=true;
    const deck=node('div',null,'td-deck');
    const buttons=[];
    deck.setAttribute('role','group');
    deck.setAttribute('aria-label',victim.name+'\'s shuffled resources');
    // No resource identities are sent with these backs. Only the server
    // maps the selected slot to a resource, when it commits the move.
    const rows=Math.ceil(total/9), cols=Math.ceil(total/rows);
    for(let j=0;j<total;j+=cols){
      const row=node('div',null,'td-fan'), n=Math.min(cols,total-j);
      row.style.setProperty('--cards',n);
      for(let i=0;i<n;i++){
        const pick=j+i;
        const b=button(null,async()=>{
          if(busy||!choice.open||b.disabled||!deck.isConnected)return;
          const rect=b.getBoundingClientRect();
          b.classList.add('td-taken');
          try{
            await TideHand.take(rect,()=>submit('move',{at,target,pick}));
          }finally{b.classList.remove('td-taken')}
        },'td-back');
        b.setAttribute('aria-label','Draw card '+(pick+1)+' of '+total);
        b.innerHTML=TideHand.backArt;
        const x=(i-(n-1)/2)/Math.max(2,(n-1)/2);
        b.style.setProperty('--angle',(x*8)+'deg');
        b.style.setProperty('--dip',(x*x*14)+'px');
        b.style.setProperty('--wait',Math.min(10,pick)*33+'ms');
        buttons.push(b);row.append(b);
      }
      deck.append(row);
    }
    deck.onkeydown=e=>{
      const delta={ArrowRight:1,ArrowLeft:-1,ArrowDown:cols,ArrowUp:-cols}[e.key];
      if(!delta)return;
      e.preventDefault();e.stopPropagation();
      buttons[Math.max(0,Math.min(total-1,buttons.indexOf(e.target)+delta))].focus();
    };
    quantities.append(deck);
    if(state.targets[at].length>1)
      quantities.append(button('Choose another player',()=>steal(at),'td-change'));
    show(choice,()=>{
      if(state.code!==room||!mine()||state.phase!=='robber'||state.robber!==source||
         !state.targets[at]?.includes(target)||state.players.find(p=>p.id===target)?.count!==total)return close();
      for(const b of quantities.querySelectorAll('button'))b.disabled=busy;
    });
    buttons[Math.floor((Math.min(cols,total)-1)/2)].focus({preventScroll:true});
  }
  const hints = {
    Point:'Worth one victory point. Your score already includes it. Other players see it when the game ends.',
    Knight:'Move the robber and draw a face-down resource from an eligible neighbor. This knight counts toward the largest army.',
    'Road Building':'Place up to two roads for free on your network.',
    Monopoly:'Collect every good of one type from the other players.',
    Invention:'Take up to two goods from the bank. You can take two of the same type.'
  };
  // A card type may have both older and newly purchased copies. Only one
  // eligible copy can be used per turn, even when several are in the hand.
  function cardInfo(card) {
    const older = state?.cards.filter(c => c === card).length || 0;
    const fresh = state?.fresh.filter(c => c === card).length || 0;
    const count = older + fresh;
    const ready = card === 'Point' ? 0 : older;
    const hint = Object.hasOwn(hints,card) ? hints[card] : '';
    const reason = !count || !hint ? 'Card unavailable' :
      card === 'Point' ? 'Already counted in your score' :
      state.phase === 'finished' ? 'Game finished' :
      !ready ? 'Available next turn' :
      !mine() ? 'Wait for your turn' :
      state.played ? 'Already played a card this turn' :
      !['roll','build'].includes(state.phase) ? 'Finish the current action first' :
      card === 'Invention' && !state.stock.some(Boolean) ? 'Bank empty' : '';
    return {count,ready,fresh,playable:reason ? 0 : 1,hint,reason};
  }
  function openCard(card) {
    if (busy || !Object.hasOwn(hints,card) || !cardInfo(card).count) return;
    choose(card);
  }
  function choose(card) {
    const discard = card === 'discard', invention = card === 'Invention', monopoly = card === 'Monopoly';
    const count = discard ? state.discard : 2;
    const amounts = empty(), controls = [], labels = [], options = [];
    let selected = -1;
    prepare(discard ? 'Discard goods' : card === 'Point' ? 'Victory point' : card,discard ? 'A seven was rolled. Return '+count+' goods to the bank.' : hints[card]);
    if (discard || invention) G.forEach((g,i) => {
      const row = node('div',null,'td-pick');
      labels.push(node('small'));
      row.append(good(i),labels[i],stepper(amounts,i,g,controls,update));
      quantities.append(row);
    });
    if (monopoly) G.forEach((g,i) => {
      const b = button(null,() => {selected=i; update();},'td-target');
      b.append(good(i));
      options.push(b);
      quantities.append(b);
    });
    confirm.onclick = () => {
      if (discard) return submit('discard',{goods:amounts});
      if (!cardInfo(card).playable || confirm.disabled) return;
      const data = {card};
      if (invention) data.goods = amounts;
      if (monopoly) data.good = selected;
      return submit('play',data);
    };
    function update() {
      const info = discard ? null : cardInfo(card);
      if (discard ? state.discard !== count : !info.count) return close();
      quantities.hidden = !discard && !info.playable;
      const total = sum(amounts), stock = discard ? state.hand : state.stock;
      controls.forEach((fn,i) => {
        labels[i].textContent = stock[i]+(discard ? ' held' : ' left');
        fn(Math.min(stock[i],amounts[i]+count-total));
      });
      options.forEach((b,i) => {
        b.disabled = busy;
        b.setAttribute('aria-pressed',String(i === selected));
      });
      confirm.hidden = card === 'Point';
      confirm.textContent = discard ? 'Discard '+total+' of '+count : invention ? 'Take '+total+' of 2' : 'Play '+card;
      confirm.disabled = busy || (discard ? total !== count : !info.playable) ||
        (monopoly && selected < 0) || (invention && !total) || amounts.some((n,i) => n > stock[i]);
      if (info?.reason) confirm.textContent = info.reason;
    }
    show(choice,update);
  }
  // Keep the active request anchored to its ID. Polls may change the hand,
  // add more offers, or withdraw the current one while a player is reading.
  const game = $('game'), doc = game.ownerDocument;
  const popup = node('section',null,'td-popup');
  popup.id = 'tradePopup';
  popup.hidden = true;
  popup.setAttribute('aria-labelledby','tradePopupTitle');
  const announcement = node('div',null,'td-announce');
  announcement.setAttribute('role','status');
  announcement.setAttribute('aria-atomic','true');
  game.prepend(announcement,popup);
  const dismissed = new Set(), announced = new Set();
  let offerRoom, activeRequest;
  function eligible(request) {
    return request.want.every((n,i) => n <= state.hand[i]);
  }
  function dismissRequest(id) {
    if (activeRequest?.id !== id) return;
    dismissed.add(id);
    syncRequests();
  }
  popup.addEventListener('keydown',event => {
    if (event.key === 'Escape' && activeRequest) {
      event.preventDefault();
      event.stopPropagation();
      dismissRequest(activeRequest.id);
    }
  });
  async function answerRequest(id,type) {
    if (busy || state?.phase !== 'build' || activeRequest?.id !== id) return;
    const current = state.offers.find(o => o.id === id && o.to === 'me');
    if (!current || (type === 'accept' && !eligible(current))) return;
    const request = activeRequest;
    request.accept.disabled = request.decline.disabled = true;
    try { await act(type,{offer:id}); }
    finally { if (request === activeRequest) syncRequests(); }
  }
  function displayRequest(o) {
    const name = state.players.find(p => p.id === o.from)?.name || 'another player';
    const title = node('h2','Trade from '+name);
    title.id = 'tradePopupTitle';
    const count = node('span',null,'td-waiting');
    const dismiss = button(null,() => dismissRequest(o.id),'td-dismiss');
    dismiss.setAttribute('aria-label','Dismiss trade notification');
    dismiss.title = 'Keep this offer in the turn panel';
    dismiss.innerHTML = '<svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 5l10 10M5 15L15 5"/></svg>';
    const heading = node('div',null,'td-popup-heading');
    heading.append(title,count,dismiss);
    const terms = node('div',null,'td-terms');
    const summary = [title.textContent];
    for (const [label,values] of [['You get',o.give],['You give',o.want]]) {
      const side = node('div');
      side.append(node('strong',label));
      const items = [];
      values.forEach((n,i) => {
        if (!n) return;
        const item = n+' '+G[i];
        items.push(item);
        side.append(good(i,item));
      });
      terms.append(side);
      summary.push(label+' '+items.join(', '));
    }
    const shortage = node('small','You don’t have enough goods to accept.','td-shortage');
    const accept = button('Accept',() => answerRequest(o.id,'accept'),'primary');
    const decline = button('Decline',() => answerRequest(o.id,'decline'));
    const actions = node('div',null,'td-reply');
    actions.append(accept,decline);
    popup.replaceChildren(heading,terms,shortage,actions);
    popup.hidden = false;
    if (!announced.has(o.id)) {
      announced.add(o.id);
      announcement.textContent = summary.join('. ')+(eligible(o) ? '.' : '. '+shortage.textContent);
    }
    return {id:o.id,count,dismiss,shortage,accept,decline};
  }
  function syncRequests() {
    const offers = state?.offers || [];
    if (state?.code !== offerRoom || !state) {
      offerRoom = state?.code;
      dismissed.clear();
      announced.clear();
      activeRequest = null;
    }
    const incoming = offers.filter(o => o.to === 'me' && o.from !== 'me');
    for (const ids of [dismissed,announced]) {
      for (const id of ids) if (!incoming.some(o => o.id === id)) ids.delete(id);
    }
    const pending = state?.phase === 'build' ? incoming.filter(o => !dismissed.has(o.id)) : [];
    const current = pending.find(o => o.id === activeRequest?.id) || pending[0];
    const focused = popup.contains(doc.activeElement);
    if (!current) {
      if (!popup.hidden) {
        popup.hidden = true;
        popup.replaceChildren();
        announcement.textContent = '';
        activeRequest = null;
        if (focused) $('hudToggle')?.focus({preventScroll:true});
      }
      return;
    }
    if (current.id !== activeRequest?.id) {
      activeRequest = displayRequest(current);
      // Never leave keyboard focus on Accept as a different request arrives.
      if (focused) activeRequest.dismiss.focus({preventScroll:true});
    }
    const {count,shortage,accept,decline} = activeRequest;
    count.hidden = pending.length < 2;
    count.textContent = (pending.length-1)+' more';
    shortage.hidden = eligible(current);
    accept.disabled = busy || !shortage.hidden;
    decline.disabled = busy;
  }

  function offers() {
    $('offers').replaceChildren(...state.offers.map(o => {
      const sent = o.from === 'me';
      const name = state.players.find(p => p.id === (sent ? o.to : o.from))?.name;
      const box = node('div',null,'tradebox');
      box.append(node('strong',(sent ? 'Offer to ' : 'Offer from ')+name));
      const pay = sent ? o.give : o.want, receive = sent ? o.want : o.give;
      const sufficient = pay.every((n,i) => n <= state.hand[i]);
      for (const [label,values] of [['Give',pay],['Get',receive]]) {
        const line = node('div',null,'td-line');
        line.append(node('small',label));
        values.forEach((n,i) => { if (n) line.append(good(i,n+' '+G[i])); });
        box.append(line);
      }
      if (!sufficient) box.append(node('small','You no longer have enough goods.'));
      const actions = node('div',null,'row');
      for (const type of sent ? ['cancel'] : ['accept','decline']) {
        const b = button(type,() => act(type,{offer:o.id}),type === 'accept' ? 'primary' : '');
        b.disabled = busy || state.phase !== 'build' || (type === 'accept' && !sufficient);
        actions.append(b);
      }
      box.append(actions);
      return box;
    }));
  }
  function renderHand() {
    const area = $('cards');
    area.replaceChildren();
    if (state.discard) area.append(button('Discard '+state.discard+' goods',() => choose('discard'),'primary'));
    if (mine() && state.phase === 'free') area.append(button('Skip remaining roads',() => act('skip')));
    $('bank').replaceChildren(node('span','Bank','kicker'), ...state.stock.map((n,i) => {
      const token = good(i,String(n));
      token.dataset.tip = n+' '+G[i]+' in the bank. Exchange '+state.rates[i]+' '+G[i]+' for one other good.';
      token.setAttribute('aria-label',n+' '+G[i]);
      return token;
    }), node('span',state.remaining+' cards left'));
    offers();
  }
  function open(kind,index) {
    if (kind === 'trade') exchange(index);
    else if (kind === 'discard' && state.discard) choose(kind);
  }
  function sync() {
    syncRequests();
    if (!state) { close(); panelKey = promptKey = null; return; }
    $('tradeBtn').disabled = busy || !canTrade();
    const key = JSON.stringify([state.code,state.phase,state.players,state.turn,state.played,state.offers,
      state.stock,state.rates,state.hand,state.cards,state.fresh,state.discard,state.remaining,busy]);
    if (key !== panelKey) { renderHand(); panelKey = key; }
    if (trade.open || choice.open) refresh?.();
    const due = state.discard ? [state.code,state.round,state.turn,state.discard].join(':') : null;
    if (due && promptKey !== due) choose('discard');
    promptKey = due;
  }
  $('tradeBtn').onclick = () => exchange();
  return {open, openCard, cardInfo, close, error, sync, steal};
})();
