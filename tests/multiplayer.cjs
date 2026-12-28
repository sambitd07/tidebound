// Run with Node 22.13+ against the source template or an explicit built Worker path.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const template = fs.readFileSync(process.argv[2] || path.join(__dirname, '../src/worker.template.js'), 'utf8');
const source = template.replace(/__(?:GAME_HTML|GAME_LOGIN)__/g, '""')
  .replace('export default {async fetch', 'return {async fetch');
// Only the board shuffle and dice are deterministic. Authentication uses real Web Crypto.
let seed = 5;
const dice = [];
const worker = new Function('crypto', source)({
  subtle: crypto.subtle,
  randomUUID: () => crypto.randomUUID(),
  getRandomValues(buf) {
    if (!(buf instanceof Uint32Array)) return crypto.getRandomValues(buf);
    for (let i = 0; i < buf.length; i++) buf[i] = dice.length ? dice.shift() : (seed = seed * 16807 % 2147483647);
    return buf;
  }
});

const sql = new DatabaseSync(':memory:');
let conflict = false;
const env = {
  TIDEBOUND_PASSWORD: 'local-only', SESSION_SIGNING_KEY: 'test-only',
  GAME_DB: {
    prepare(query) {
      const stmt = sql.prepare(query);
      let args = [];
      return {
        bind(...values) { args = values; return this; },
        async first() { return stmt.get(...args); },
        async run() {
          if (conflict && query.startsWith('UPDATE')) {
            conflict = false;
            return {meta: {changes: 0}};
          }
          return {meta: stmt.run(...args)};
        }
      };
    }
  }
};
const origin = 'https://game.example';
const request = (url, options) => worker.fetch(new Request(origin + '/catan' + url, options), env);
async function login() {
  const r = await request('', {method: 'POST', headers: {Origin: origin},
    body: new URLSearchParams({password: env.TIDEBOUND_PASSWORD})});
  assert.equal(r.status, 303);
  return r.headers.get('Set-Cookie').split(';')[0];
}
let room;
async function post(cookie, type, data = {}, status = 200) {
  const r = await request('/api', {method: 'POST',
    headers: {Origin: origin, Cookie: cookie, 'Content-Type': 'application/json'},
    body: JSON.stringify({room, type, ...data})});
  const state = await r.json();
  assert.equal(r.status, status, type + ': ' + (state.error || 'unexpected success'));
  return state;
}
async function poll(cookie) {
  const r = await request('/api?room=' + room, {headers: {Cookie: cookie}});
  assert.equal(r.status, 200);
  return r.json();
}
async function roll(cookie, sum) {
  dice.push(Math.floor(sum / 2) - 1, Math.ceil(sum / 2) - 1);
  const s = await post(cookie, 'roll');
  assert.equal(s.dice[0] + s.dice[1], sum);
  return s;
}

async function match() {
  const page = await request('');
  assert.equal(page.headers.get('Referrer-Policy'), 'same-origin');
  assert.equal((await request('', {method:'POST',headers:{Origin:'https://other.example'}})).status,403);
  assert.equal((await request('/audio/roll.mp3')).status,401);
  assert.equal((await request('/api?room=ABC123')).status,401);
  const [a, b, c] = await Promise.all([login(), login(), login()]);
  const logout = await request('/logout',{method:'POST',headers:{Origin:origin,Cookie:await login()}});
  assert.equal(logout.status,303);
  assert.match(logout.headers.get('Set-Cookie'),/Max-Age=0; Secure; HttpOnly; SameSite=Strict/);
  env.ASSETS = {fetch: async req => req.url.endsWith('/roll.mp3')
    ? new Response('fixture', {headers:{'Content-Type':'audio/mpeg'}})
    : new Response('<html>', {headers:{'Content-Type':'text/html'}})};
  const sound = await request('/audio/roll.mp3', {headers:{Cookie:a}});
  assert.equal(sound.status,200);
  assert.match(sound.headers.get('Cache-Control'), /private/);
  assert.equal((await request('/audio/missing.mp3', {headers:{Cookie:a}})).status,404);
  room = 'ABC123';
  const missing = await request('/api?room=' + room, {headers: {Cookie: a}});
  assert.equal(missing.status, 404);
  assert.deepEqual(await missing.json(), {error: 'Room not found'});
  sql.exec('DROP TABLE tidebound_v2_rooms');
  assert.deepEqual(await post(b, 'join', {name: 'Ben'}, 400), {error: 'Room not found'});
  sql.exec('ALTER TABLE tidebound_v2_rooms RENAME COLUMN data TO unavailable');
  assert.deepEqual(await post(b, 'join', {name: 'Ben'}, 503), {error: 'Game unavailable'});
  sql.exec('DROP TABLE tidebound_v2_rooms');
  const old = await post(a, 'create', {name: 'Ada'});
  assert.ok(Number.isSafeInteger(old.board.variant) && old.board.variant > 0);
  assert.equal(old.robber, old.board.tiles.findIndex(t=>t.kind==='desert'));
  room = old.code;
  await post(b, 'join', {name: 'Ben'});
  await post(b, 'reroll', {}, 400);
  const changed = await post(a, 'reroll');
  assert.notEqual(changed.board.variant, old.board.variant);
  assert.equal(changed.robber, changed.board.tiles.findIndex(t=>t.kind==='desert'));
  assert.deepEqual(changed.players.map(p=>p.name), ['Ada','Ben']);
  assert.notDeepEqual(changed.board.tiles, old.board.tiles);
  assert.deepEqual((await poll(b)).board, changed.board);
  const saved = JSON.parse(sql.prepare('SELECT data FROM tidebound_v2_rooms WHERE code=?').get(room).data);
  delete saved.board.variant;
  delete saved.board.scores;
  delete saved.transcript;
  delete saved.previousTurn;
  sql.prepare('UPDATE tidebound_v2_rooms SET data=? WHERE code=?').run(JSON.stringify(saved),room);
  const restored = await poll(a);
  assert.deepEqual(restored.board.tiles, changed.board.tiles);
  assert.deepEqual(restored.board.scores, changed.board.scores);
  assert.deepEqual(restored.transcript, []);
  seed = 5;
  dice.push(0); // Pin the economy scenario to standard layout 1.
  room = (await post(a, 'create', {name: 'Ada'})).code;
  await post(b, 'join', {name: 'ada'}, 400);
  conflict = true;
  await post(b, 'join', {name: 'Ben'});
  assert.equal(conflict, false);
  await post(b, 'start', {}, 400);
  dice.push(1); // Keep Ada first for this economy fixture.
  let s = await post(a, 'start');
  await post(c, 'join', {name: 'Cal'}, 400);
  await post(a, 'reroll', {}, 400);
  await post(b, 'camp', {at: 30}, 400);
  // Layout 1 gives Ada grain, ore and wool on 8 and 3, Ben starting clay.
  for (const [who, at] of [[a,1], [b,25], [b,27], [a,41]]) {
    s = await post(who, 'camp', {at});
    const edge = s.board.edges.findIndex(e => e.a === at || e.b === at);
    s = await post(who, 'trail', {at: edge});
  }
  assert.equal(s.phase, 'roll');
  await post(b, 'roll', {}, 400);
  s = await roll(a, 8);
  const trade = {to: s.players[1].id, give: [0,0,0,1,0], want: [0,1,0,0,0]};
  assert.equal(s.transcript[1], 'Ada rolled 4 + 4 = 8.');
  assert.ok(s.transcript.some(line => line.includes('collected')));
  assert.deepEqual((await poll(b)).transcript, s.transcript);
  await post(a, 'offer', {...trade, want:[0,20,0,0,0]}, 400);
  const before = (await poll(b)).hand;
  s = await post(a, 'offer', trade);
  const offer = s.offers[0].id;
  assert.equal((await poll(b)).offers[0].to, 'me');
  await post(a, 'accept', {offer}, 400);
  const accepted = await post(b, 'accept', {offer});
  assert.equal(accepted.hand[1], before[1] - 1);
  assert.equal(accepted.hand[3], before[3] + 1);
  await post(b, 'accept', {offer}, 400);
  const next = await post(a, 'end');
  assert.ok(next.previousTurn.some(line => line.includes('traded with')));
  assert.ok(next.previousTurn.some(line => line.includes('rolled')));
  assert.deepEqual(next.transcript, ['Ben begins round 1.']);
  await roll(b, 3);
  await post(b, 'end');
  for (let turn = 0; turn < 40; turn++) {
    s = await poll(a);
    assert.equal(s.turn, 0);
    if (s.cards.includes('Knight') && s.players[0].army < 3) {
      s = await post(a, 'play', {card: 'Knight'});
      if (s.phase === 'finished') break;
      const at=s.robber===8?7:8, target=s.targets[at][0];
      s = await post(a, 'move', target ? {at,target,pick:0} : {at});
      assert.equal(s.phase, 'roll');
    }
    s = await roll(a, 8);
    for (const at of [1, 41]) {
      if (s.sites[at].level === 1 && s.hand[2] >= 2 && s.hand[4] >= 3)
        s = await post(a, 'haven', {at});
    }
    while (s.phase === 'build' && s.remaining && s.hand.slice(2).every(n => n > 0))
      s = await post(a, 'dev');
    if (s.phase === 'finished') break;
    const other = await poll(b);
    assert.equal(other.players[0].cards, undefined);
    assert.equal(other.players[0].hand, undefined);
    assert.equal(other.deck, undefined);
    assert.deepEqual(other.cards, []);
    assert.deepEqual(other.fresh, []);
    assert.deepEqual(other.stock, s.hand.map((n, i) => 19 - n - other.hand[i]));
    await post(a, 'end');
    await roll(b, 3);
    await post(b, 'end');
  }
  assert.equal(s.phase, 'finished');
  assert.equal(s.winner, 'me');
  const other = await post(b, 'join', {name: 'Ben'});
  assert.equal(other.winner, other.players[0].id);
  assert.equal(other.players[0].points, s.players[0].points);
  assert.ok(other.players[0].points >= 10);
  await post(a, 'end', {}, 400);
  assert.deepEqual(await poll(a), s);
  // A separate table of four uses a saved roll-phase fixture to exercise edge cases.
  const d=await login();
  room=(await post(a,'create',{name:'Ada'})).code;
  await post(b,'join',{name:'Ben'});
  await post(c,'join',{name:'Cal'});
  await post(d,'join',{name:'Dee'});
  await post(await login(),'join',{name:'Eve'},400);
  const fixture=JSON.parse(sql.prepare('SELECT data FROM tidebound_v2_rooms WHERE code=?').get(room).data);
  const [ada,ben,cal,dee]=fixture.players;
  const tile=fixture.board.tiles.find(t=>t.number===2);
  const kind=['timber','clay','grain','wool','ore'].indexOf(tile.kind);
  fixture.phase='roll';
  fixture.sites[tile.ids[0]]={owner:ada.id,level:2};
  cal.hand[kind]=18;
  function restore(){
    sql.prepare('UPDATE tidebound_v2_rooms SET revision=revision+1,data=? WHERE code=?').run(JSON.stringify(fixture),room);
  }
  restore();
  s=await roll(a,2);
  assert.equal(s.hand[kind],1);
  assert.equal(s.stock[kind],0);
  assert.ok(s.transcript.some(line=>line.startsWith('Ada collected 1 ')));
  assert.ok(s.transcript.at(-1).startsWith('Bank shortage'));
  fixture.sites[tile.ids[3]]={owner:ben.id,level:1};
  restore();
  s=await roll(a,2);
  assert.equal(s.hand[kind],0);
  assert.equal((await poll(b)).hand[kind],0);
  assert.equal(s.stock[kind],1);
  assert.ok(!s.transcript.some(line=>line.includes('collected')));
  assert.deepEqual((await poll(d)).transcript,s.transcript);
  cal.hand[kind]=9;
  dee.hand[(kind+1)%5]=8;
  restore();
  s=await roll(a,7);
  assert.equal(s.phase,'discard');
  assert.equal(s.discard,0);
  assert.equal((await poll(c)).discard,4);
  assert.equal((await poll(d)).discard,4);
  assert.ok(!('due' in s));
  const discard=(who,i)=>post(who,'discard',{goods:[0,1,2,3,4].map(j=>i===j?4:0)});
  assert.equal((await discard(c,kind)).phase,'discard');
  assert.equal((await discard(d,(kind+1)%5)).phase,'robber');
  s=await post(a,'move',{at:fixture.board.tiles.indexOf(tile)});
  assert.equal(s.phase,'build');
  assert.ok(s.transcript.includes('Dee discarded 4 goods.'));
  assert.ok(!s.transcript.some(line=>line.includes('collected')));
  const rejoined=await post(c,'join',{name:'Cal'});
  assert.deepEqual(rejoined.transcript,s.transcript);
  assert.deepEqual(rejoined.dice,[3,4]);
  // Repeat the seven with one eligible neighbor and race two identical picks.
  ben.hand[kind]=2;
  cal.hand[kind]=0;
  dee.hand[(kind+1)%5]=0;
  restore();
  s=await roll(a,7);
  const at=fixture.board.tiles.indexOf(tile), target=s.players[1].id;
  assert.deepEqual(s.targets[at],[target]);
  await post(a,'move',{at,target},400);
  await post(a,'move',{at,target:s.players[2].id,pick:0},400);
  await post(a,'move',{at,target,pick:2},400);
  assert.deepEqual(await poll(a),s);
  const pick=()=>request('/api',{method:'POST',
    headers:{Origin:origin,Cookie:a,'Content-Type':'application/json'},
    body:JSON.stringify({type:'move',room,at,target,pick:1})});
  const raced=await Promise.all([pick(),pick()]);
  assert.deepEqual(raced.map(r=>r.status).sort(),[200,400]);
  assert.equal((await poll(a)).hand[kind],1);
  assert.equal((await poll(b)).hand[kind],1);
  const observer=await poll(c);
  assert.equal(observer.players[1].hand,undefined);
  assert.equal(observer.pick,undefined);
  assert.equal(observer.phase,'build');
  // Six simultaneous sessions contend on a single revision, then converge.
  const seats=await Promise.all(Array.from({length:6},login));
  room=(await post(seats[0],'create',{name:'Seat0',expanded:true})).code;
  await Promise.all(seats.slice(1).map((cookie,i)=>post(cookie,'join',{name:'Seat'+(i+1)})));
  await post(a,'join',{name:'Seventh'},400);
  const watch=(cookie,tag)=>request('/api?room='+room+'&presence=1',{
    headers:{Cookie:cookie,'X-Tide-Poll':'compact',...(tag?{'If-None-Match':tag}:{})}});
  const tags=await Promise.all(seats.map(async cookie=>(await watch(cookie)).headers.get('ETag')));
  const nextMap=await post(seats[0],'reroll');
  await Promise.all(seats.map((cookie,i)=>post(cookie,'chat',{text:'Ready '+i})));
  await Promise.all(seats.map(async(cookie,i)=>{
    const res=await watch(cookie,tags[i]);
    const snapshot=await res.json();
    assert.deepEqual(snapshot.board,nextMap.board);
    assert.equal(snapshot.players.length,6);
    assert.equal(snapshot.chat.length,6);
    assert.equal(snapshot.players.filter(p=>p.id==='me').length,1);
    for(const p of snapshot.players){assert.equal(p.hand,undefined);assert.equal(p.cards,undefined)}
    assert.equal((await watch(cookie,res.headers.get('ETag'))).status,304);
  }));
  console.log('Passed simultaneous joins, chat, board changes and private conditional polls for six seats.');
  console.log('Passed four-player shortages, partial production, seven, discard, reconnect and duplicate picks.');
  console.log('Passed two-session match through victory, trade, reconnect, revision retry and private views.');
}
match().finally(() => sql.close()).catch(e => { console.error(e); process.exitCode = 1; });
