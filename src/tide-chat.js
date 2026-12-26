;const TideChat = (() => {
  const game = document.getElementById('game');
  const chat = document.createElement('section');
  chat.id = 'roomChat';
  chat.setAttribute('aria-label','Room chat');
  // Static controls only. All names and messages below use textContent.
  chat.innerHTML = `
    <button type="button" id="chatToggle" aria-expanded="false" aria-controls="chatPanel">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 12c0 4.4-4 8-9 8a10 10 0 0 1-4.3-1L3 20.5l1.3-4A7.5 7.5 0 0 1 2.5 12c0-4.5 4-8 9-8s9 3.5 9 8Z"/><path d="M7.5 10.5h8M7.5 14h5"/></svg>
      Chat<span id="chatUnread" hidden></span>
    </button>
    <div id="chatPanel" hidden>
      <div class="tc-heading">
        <h2>Room chat</h2>
        <button type="button" id="chatClose" aria-label="Close chat" aria-keyshortcuts="Escape">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6"/></svg>
        </button>
      </div>
      <div id="chatLog" role="log" aria-label="Room messages" aria-relevant="additions" tabindex="0"></div>
      <button type="button" id="chatLatest" hidden>Jump to latest</button>
      <form id="chatForm">
        <input id="chatInput" type="text" aria-label="Message the room" placeholder="Message the room"
          maxlength="240" autocomplete="off" enterkeyhint="send">
        <button type="submit" id="chatSend" aria-label="Send message" disabled>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 4 18 8-18 8 2-8-2-8ZM5 12h15"/></svg>
        </button>
      </form>
      <p id="chatStatus" role="status"></p>
    </div>`;
  game.append(chat);
  const get = id => chat.querySelector('#chat'+id);
  const toggle = get('Toggle'), panel = get('Panel'), log = get('Log');
  const badge = get('Unread'), latest = get('Latest'), status = get('Status');
  const input = get('Input'), send = get('Send');
  const rows = new Map(), unread = new Set();
  let room = null, generation = 0, sending = false, cooldown = null;

  function visible() {
    return !panel.hidden && !document.hidden && !game.classList.contains('roaming');
  }
  function atBottom() {
    return log.scrollHeight - log.clientHeight - log.scrollTop <= 12;
  }
  function indicators() {
    const count = unread.size;
    badge.hidden = !count || !panel.hidden;
    badge.textContent = count ? String(count) : '';
    toggle.setAttribute('aria-label',count ? 'Room chat, '+count+' unread' : 'Room chat');
    latest.hidden = panel.hidden || !count;
    latest.textContent = count+' new '+(count === 1 ? 'message' : 'messages');
  }
  function readLatest() {
    log.scrollTop = log.scrollHeight;
    if (visible()) unread.clear();
    indicators();
  }
  function expand(open) {
    panel.hidden = !open;
    toggle.setAttribute('aria-expanded',String(open));
    if (open) {
      readLatest();
      input.focus({preventScroll:true});
    } else {
      indicators();
      toggle.focus({preventScroll:true});
    }
  }
  toggle.onclick = () => expand(panel.hidden);
  get('Close').onclick = () => expand(false);
  latest.onclick = () => {
    readLatest();
    input.focus({preventScroll:true});
  };
  log.addEventListener('scroll',() => {
    if (visible() && unread.size && atBottom()) {
      unread.clear();
      indicators();
    }
  });
  document.addEventListener('visibilitychange',() => {
    if (visible() && atBottom()) readLatest();
  });
  chat.addEventListener('keydown',e => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Escape' && !panel.hidden) {
      e.preventDefault();
      e.stopPropagation();
      expand(false);
    }
  });
  function updateSend() {
    send.disabled = sending || cooldown !== null || !input.value.trim() || input.value.length > 240;
  }
  input.oninput = () => {
    status.textContent = '';
    updateSend();
  };
  async function submit() {
    const draft = input.value, text = draft.trim();
    if (!room || !text || draft.length > 240 || sending || cooldown !== null) return;
    if (busy) {
      status.textContent = 'Wait for the current action to finish.';
      return;
    }
    const request = generation;
    status.textContent = '';
    if (document.activeElement === send) input.focus({preventScroll:true});
    sending = true;
    updateSend();
    let sent = false;
    try {
      sent = await act('chat',{text});
    } catch {
      // Keep the draft available for retry after a connection error.
    }
    if (request !== generation) return;
    sending = false;
    if (sent) {
      if (input.value === draft) input.value = '';
      cooldown = setTimeout(() => {cooldown = null; updateSend();},750);
    } else status.textContent = 'Message not sent. Try again.';
    updateSend();
  }
  get('Form').onsubmit = e => {e.preventDefault(); submit();};
  input.onkeydown = e => {
    if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      if (!e.repeat) submit();
    }
  };

  function reset(code) {
    room = code;
    generation++;
    sending = false;
    clearTimeout(cooldown);
    cooldown = null;
    input.value = status.textContent = '';
    rows.clear();
    unread.clear();
    log.replaceChildren();
    panel.hidden = true;
    toggle.setAttribute('aria-expanded','false');
    indicators();
    updateSend();
  }
  function appendMessage(message,players) {
    const row = document.createElement('div');
    const mine = message.from === 'me';
    row.className = mine ? 'tc-message tc-mine' : 'tc-message';
    const name = document.createElement('bdi');
    const player = players.find(p => p.id === message.from);
    name.textContent = mine ? 'You' : player?.name || 'Player';
    if (/^#[0-9a-f]{6}$/i.test(player?.color)) name.style.setProperty('--tc-color',player.color);
    const text = document.createElement('span');
    text.dir = 'auto';
    text.textContent = message.text;
    row.append(name,text);
    rows.set(message.id,row);
    log.append(row);
  }
  function sync(state) {
    if (!state) { reset(null); return; }
    const entering = state.code !== room;
    if (entering) reset(state.code);
    const messages = (state.chat || []).slice(-40);
    const ids = new Set(messages.map(m => m.id));
    if (ids.size === rows.size && messages.every(m => rows.has(m.id))) return;
    // Keep the visible line in place even as the oldest messages expire.
    const follow = visible() && atBottom();
    let offset = log.scrollTop;
    for (const [id,row] of rows) {
      if (ids.has(id)) continue;
      offset -= row.offsetHeight;
      row.remove();
      rows.delete(id);
      unread.delete(id);
    }
    for (const m of messages) {
      if (rows.has(m.id)) continue;
      appendMessage(m,state.players);
      if (!entering && !follow && m.from !== 'me') unread.add(m.id);
    }
    if (follow) readLatest();
    else {
      log.scrollTop = Math.max(0,offset);
      indicators();
    }
  }
  return {sync};
})();
