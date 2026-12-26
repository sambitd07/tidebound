// Optional Node 24+ integration test. Uses the same jsdom as frontend.cjs.
// npm install --no-save --no-package-lock jsdom@31.3.0
// node tests/chat-ui.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {JSDOM} = require('jsdom');
const read = file => fs.readFileSync(__dirname + '/../src/' + file, 'utf8');
const worker = read('worker.template.js');
const rules = worker.slice(worker.indexOf('const GOODS='), worker.indexOf('function publicId'));
let now = 10000;
const {createGame, addPlayer, view, action} = new Function('crypto', 'Date', rules +
  '\nreturn {createGame,addPlayer,view,action}')(globalThis.crypto, {now:()=>now});

function room(code) {
  const game = createGame(code);
  addPlayer(game, 'Local', 'host');
  addPlayer(game, '<b>Peer</b>', 'peer');
  return game;
}

async function test() {
  const dom = new JSDOM('<main id="game"><button id="outside">Board</button></main>', {
    url:'https://example.invalid/catan', runScripts:'outside-only', pretendToBeVisual:true
  });
  const w = dom.window;
  const doc = w.document;
  const $ = id => doc.getElementById(id);
  const rows = () => [...doc.querySelectorAll('#chatLog .tc-message')];
  const errors = [];
  w.addEventListener('error', e => errors.push(e.error));
  const tick = () => new Promise(resolve => setImmediate(resolve));
  const key = (node, name, extra={}) => node.dispatchEvent(new w.KeyboardEvent(
    'keydown', {key:name, bubbles:true, cancelable:true, ...extra}));
  const type = text => {
    $('chatInput').value = text;
    $('chatInput').dispatchEvent(new w.Event('input', {bubbles:true}));
  };
  const calls = [];
  let chat;
  let game = room('ABC123'), reject = false;
  const poll = () => chat.sync(view(game, 'host'));
  function say(text, sender='peer') {
    now+=1000;
    action(game,sender,{type:'chat',text});
  }
  // Render the worker response before resolving, just like send() in the page.
  w.act = async (type,extra) => {
    calls.push({type,...extra});
    if(reject) return false;
    now+=1000;
    action(game,'host',{type,...extra});
    poll();
    return true;
  };
  w.busy = false;
  try {
    chat = w.eval(read('tide-chat.js')+'\n;TideChat');
    say('Older history');
    poll();
    const toggle=$('chatToggle'), panel=$('chatPanel'), input=$('chatInput');
    const unread=$('chatUnread'), send=$('chatSend');
    assert.ok($('game').contains($('roomChat')));
    assert.ok(panel.hidden && unread.hidden,'joining with existing history is quiet');
    assert.equal(toggle.getAttribute('aria-expanded'),'false');
    toggle.click();
    await tick();
    assert.ok(!panel.hidden);
    assert.equal(toggle.getAttribute('aria-expanded'),'true');
    assert.equal(rows().length,1);
    assert.equal(doc.activeElement,input);
    assert.ok(rows()[0].textContent.includes('Older history'));
    key(input,'Escape');
    assert.ok(panel.hidden,'Escape closes chat');
    assert.equal(doc.activeElement,toggle);

    // Repeated polls and outgoing messages must never increment unread.
    say('I sent this','host');
    poll();
    assert.ok(unread.hidden);
    const markup='<img src=x onerror="window.injected=true"> & <em>hello</em>';
    say(markup);
    say('Next turn?');
    poll(); poll();
    assert.ok(!unread.hidden);
    assert.equal(unread.textContent.trim(),'2');
    toggle.click();
    assert.ok(unread.hidden);
    assert.equal(rows().length,4);
    assert.equal(rows()[1].querySelector('bdi').textContent,'You');
    assert.deepEqual(rows().map(row=>row.classList.contains('tc-mine')),[false,true,false,false]);
    assert.ok(rows().some(row=>row.textContent.includes(markup)),'literal message text');
    assert.ok(rows().some(row=>row.textContent.includes('<b>Peer</b>')),'literal sender name');
    assert.equal($('chatLog').querySelector('img,em,b'),null);
    assert.equal(w.injected,undefined);

    type('draft');
    say('Hold on');
    poll(); poll();
    assert.equal(input.value,'draft','poll preserves a local draft');
    assert.ok(unread.hidden,'a visible conversation stays read');
    assert.equal(rows().length,5);
    // jsdom has no layout. Supply a scrolled history viewport and verify
    // that a new poll offers a jump without moving the reader.
    const log=$('chatLog');
    Object.defineProperties(log,{clientHeight:{value:100},scrollHeight:{value:600}});
    log.scrollTop=40;
    say('Another message');
    poll();
    assert.equal(log.scrollTop,40);
    assert.ok(!$('chatLatest').hidden);
    $('chatLatest').click();
    assert.ok($('chatLatest').hidden && log.scrollTop>=500);
    assert.equal(input.value,'draft');
    type('  ');
    key(input,'Enter');
    await tick();
    assert.equal(calls.length,0);
    type('x'.repeat(241));
    key(input,'Enter');
    assert.equal(calls.length,0);
    type('Keep this draft');
    key(input,'Enter',{isComposing:true});
    key(input,'Enter',{repeat:true});
    w.busy=true;
    key(input,'Enter');
    w.busy=false;
    assert.equal(calls.length,0);
    reject=true;
    send.click();
    await tick();
    assert.equal(input.value,'Keep this draft','failed send does not lose text');
    assert.equal(calls.length,1);
    reject=false;
    type('  Ready to trade  ');
    key(input,'Enter');
    await tick();
    assert.deepEqual(calls.at(-1),{type:'chat',text:'Ready to trade'});
    assert.equal(input.value,'');
    assert.equal(rows().filter(row=>row.textContent.includes('Ready to trade')).length,1);
    assert.equal(view(game,'host').chat.at(-1).from,'me');
    assert.ok(rows().at(-1).classList.contains('tc-mine'));
    type('instant resend');
    key(input,'Enter');
    assert.equal(calls.length,2,'cooldown suppresses a second send');
    assert.ok(unread.hidden);
    toggle.click();
    assert.ok(panel.hidden,'toggle dismisses the popup');

    // Exercise the 40-message server window. A poll can replace the oldest
    // entry without changing the array length. Compare IDs rather than text.
    for(let i=0;i<40;i++) say('history-'+i);
    poll();
    toggle.click();
    assert.equal(rows().length,40);
    assert.ok(rows()[0].textContent.includes('history-0'));
    toggle.click();
    say('history-39');
    poll(); poll();
    assert.equal(unread.textContent.trim(),'1');
    toggle.click();
    assert.equal(rows().length,40);
    assert.ok(rows()[0].textContent.includes('history-1'));
    assert.equal(rows().filter(row=>row.textContent.includes('history-39')).length,2);

    type('private draft');
    game=room('XYZ789');
    say('Welcome to room two');
    poll();
    assert.ok(panel.hidden && unread.hidden,'room changes close the old conversation');
    assert.equal(input.value,'');
    toggle.click();
    assert.equal(rows().length,1);
    assert.ok(rows()[0].textContent.includes('Welcome to room two'));
    $('chatClose').click();
    assert.ok(panel.hidden);
    toggle.click();
    let acknowledge;
    w.act=()=>new Promise(resolve=>{acknowledge=resolve});
    type('late reply');
    send.click();
    assert.equal(typeof acknowledge,'function','room switches clear the cooldown');
    game=room('RIVER1');
    poll();
    toggle.click();
    type('late reply');
    acknowledge(true);
    await tick();
    assert.equal(input.value,'late reply','old response cannot clear the next room draft');
    assert.ok(!send.disabled);
    chat.sync(null);
    assert.ok(panel.hidden && unread.hidden);
    assert.ok(!$('chatLog').textContent.includes('Welcome to room two'));
    assert.equal(doc.querySelectorAll('#roomChat').length,1);
    assert.deepEqual(errors,[]);
  } finally {
    w.close();
  }
}
test().then(()=>console.log('Passed room chat popup, unread state, send, polling, room isolation and literal text.'))
  .catch(error=>{console.error(error);process.exitCode=1;});
