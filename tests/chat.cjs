// Node 24. Run against the built Worker, or pass a template path for source-only checks.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {DatabaseSync} = require('node:sqlite');
const source = fs.readFileSync(process.argv[2] || path.join(__dirname,'../dist/_worker.js'),'utf8')
  .replace(/__(?:GAME_HTML|GAME_LOGIN)__/g,'""')
  .replace('export default {async fetch','return {async fetch');
let now = Date.now();
const worker = new Function('Date',source)({now:()=>now});
const db = new DatabaseSync(':memory:');
const env = {
  SESSION_SIGNING_KEY:crypto.randomUUID(),
  TIDEBOUND_PASSWORD:crypto.randomUUID(),
  GAME_DB:{
    prepare(query){
      const stmt = db.prepare(query);
      let args=[];
      return {
        bind(...values){args=values;return this},
        first(){return stmt.get(...args)??null},
        run(){return {meta:stmt.run(...args)}},
      };
    }
  }
};
const origin='https://example.test';
const request=(path,options)=>worker.fetch(new Request(origin+'/catan'+path,options),env);
async function login(){
  const res=await request('',{method:'POST',headers:{Origin:origin},
    body:new URLSearchParams({password:env.TIDEBOUND_PASSWORD})});
  assert.equal(res.status,303);
  return res.headers.get('Set-Cookie').split(';')[0];
}
async function send(cookie,data,status=200,from=origin){
  const res=await request('/api',{method:'POST',headers:{
    Cookie:cookie,Origin:from,'Content-Type':'application/json'
  },body:JSON.stringify(data)});
  const payload=await res.json();
  assert.equal(res.status,status,payload.error||'Unexpected success');
  assert.match(res.headers.get('Cache-Control'),/no-store/);
  return payload;
}

async function test(){
  const [a,b,c]=await Promise.all([login(),login(),login()]);
  const {code:room,chat}=await send(a,{type:'create',name:'Ada'});
  assert.deepEqual(chat,[]);
  const joined=await send(b,{type:'join',name:'Ben',room});
  const ada=joined.players[0].id;
  const say=(who,text,status=200,extra={})=>send(who,{type:'chat',text,room,...extra},status);
  const poll=(cookie,tag)=>request('/api?room='+room,{headers:{Cookie:cookie,...(tag?{'If-None-Match':tag}:{})}});
  const initial=await poll(a);
  const tag=initial.headers.get('ETag');
  const before=await initial.json();
  await say('', 'anonymous',401);
  await say(c,'outsider',400);
  for(const bad of [null,{},42,'','   ','x'.repeat(241),'a\0b'])await say(a,bad,400);
  assert.equal((await poll(a,tag)).status,304);

  const sent=await say(a,'   Hello \u{1F30A}   ',200,{from:before.players[1].id,id:'client-selected'});
  const id=sent.chat[0].id;
  assert.ok(id && id!=='client-selected');
  assert.deepEqual(sent.chat,[{id,from:'me',text:'Hello \u{1F30A}'}]);
  assert.deepEqual({...sent,chat:[]},before,'Only chat may change in the public game view');
  const other=await poll(b);
  assert.deepEqual((await other.json()).chat,[{id,from:ada,text:'Hello \u{1F30A}'}]);
  const refreshed=await poll(a,tag);
  assert.equal(refreshed.status,200);
  assert.notEqual(refreshed.headers.get('ETag'),tag);
  assert.equal((await poll(c)).status,403);
  const otherRoom=await send(c,{type:'create',name:'Cal'});
  assert.deepEqual(otherRoom.chat,[]);
  const reply=await say(b,'x'.repeat(240));
  assert.equal(reply.chat[1].from,'me');
  assert.equal(reply.chat.length,2);
  now+=749;
  await say(a,'too soon',400);
  now++;
  const started=await send(a,{type:'start',room});
  assert.equal(started.chat.length,2);
  const waiting=await say(b,'Waiting for my turn.');
  assert.equal(waiting.phase,'found');
  assert.equal(waiting.turn,0);
  const concurrent=await Promise.all(['first','second'].map(text=>request('/api',{
    method:'POST',headers:{Origin:origin,Cookie:a,'Content-Type':'application/json'},
    body:JSON.stringify({type:'chat',room,text})
  })));
  assert.deepEqual(concurrent.map(r=>r.status).sort(),[200,400]);
  let latest;
  for(let i=0;i<41;i++){
    now+=750;
    latest=await say(a,'Message '+i);
  }
  assert.deepEqual(latest.chat.map(m=>m.text),Array.from({length:40},(_,i)=>'Message '+(i+1)));
  assert.equal(new Set(latest.chat.map(m=>m.id)).size,40);
  const rejoined=await send(b,{type:'join',room});
  assert.deepEqual(rejoined.chat,latest.chat.map(m=>({...m,from:ada})));

  // Simulate a completed room saved by an older release with no chat field.
  const saved=JSON.parse(db.prepare('SELECT data FROM tidebound_v2_rooms WHERE code=?').get(room).data);
  delete saved.chat;
  saved.phase='finished';
  saved.winner=ada;
  db.prepare('UPDATE tidebound_v2_rooms SET data=? WHERE code=?').run(JSON.stringify(saved),room);
  const restored=await (await poll(b)).json();
  assert.deepEqual(restored.chat,[]);
  const gg=await say(b,'Good game!');
  assert.deepEqual({...gg,chat:[]},restored);
  assert.equal(gg.chat[0].text,'Good game!');
  console.log('Chat passed membership, identity, polling, concurrency, cooldown, retention, reconnect and finished rooms.');
}
test().finally(()=>db.close()).catch(e=>{console.error(e);process.exitCode=1});
