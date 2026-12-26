import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {Script} from 'node:vm';
import {pathToFileURL} from 'node:url';
const {default:worker}=await import(pathToFileURL(process.argv[2]).href);
const rows=new Map();
const db={prepare(sql){
  let args=[];
  return {
    bind(...a){args=a;return this},
    async first(column){
      const row=rows.get(args[0])||null;
      return column ? row?.[column]??null : row;
    },
    async run(){
      if(sql.startsWith('CREATE'))return {meta:{changes:0}};
      if(sql.startsWith('INSERT')){
        if(rows.has(args[0]))return {meta:{changes:0}};
        rows.set(args[0],{revision:1,data:args[1]});
        return {meta:{changes:1}};
      }
      if(sql.startsWith('UPDATE')){
        const old=rows.get(args[1]);
        if(old.revision!==args[2])return {meta:{changes:0}};
        rows.set(args[1],{revision:old.revision+1,data:args[0]});
        return {meta:{changes:1}};
      }
      throw Error(sql);
    }
  };
}};
const env={TIDEBOUND_PASSWORD:'test-only',SESSION_SIGNING_KEY:'stub-key',GAME_DB:db};
const origin='https://game.example';
const request=(path,options)=>worker.fetch(new Request(origin+path,options),env);
async function login(){
  const r=await request('/catan',{method:'POST',headers:{Origin:origin,'Content-Type':'application/x-www-form-urlencoded'},body:'password=test-only'});
  assert.equal(r.status,303);
  return r.headers.get('Set-Cookie').split(';')[0];
}
async function post(cookie,action){
  const r=await request('/catan/api',{method:'POST',headers:{Origin:origin,Cookie:cookie,'Content-Type':'application/json'},body:JSON.stringify(action)});
  const state=await r.json();
  assert.equal(r.status,200,state.error);
  return state;
}
const a=await login(),b=await login(),c=await login();
// Exercise the delivered page as an authenticated response, including the
// Workers route manifest needed to protect the static audio directory.
const dist=dirname(process.argv[2]);
const routes=JSON.parse(readFileSync(join(dist,'_routes.json'),'utf8'));
assert.deepEqual(routes.include,['/','/catan','/catan/*']);
const home=await request('/');
assert.equal(home.status,302);
assert.equal(home.headers.get('Location'),'/catan');
assert.equal((await request('/unknown')).status,404);
assert.deepEqual(routes.exclude,[]);
const loginPage=await request('/catan');
assert.equal(loginPage.status,200);
assert.match(loginPage.headers.get('Cache-Control'),/no-store/);
const locked=await loginPage.text();
assert.match(locked,/<form action="\/catan" method="post">/);
assert.match(locked,/name="password" type="password"/);
assert.doesNotMatch(locked,/<script\b|__ERROR__/i);
const rejection=await request('/catan',{
  method:'POST',
  headers:{Origin:origin,'Content-Type':'application/x-www-form-urlencoded'},
  body:'password=incorrect'
});
assert.equal(rejection.status,401);
assert.equal(rejection.headers.get('Set-Cookie'),null);
assert.match(await rejection.text(),/Incorrect password/);
const gamePage=await request('/catan/',{headers:{Cookie:a}});
assert.equal(gamePage.status,200);
assert.match(gamePage.headers.get('Cache-Control'),/no-store/);
const html=await gamePage.text();
assert.doesNotMatch(html,/<!--\s*include\b|__GAME_HTML__/);
const modules=readdirSync(new URL('../src/',import.meta.url)).filter(name=>/^tide-.*\.(js|css)$/.test(name));
for(const name of modules){
  const source=readFileSync(new URL('../src/'+name,import.meta.url),'utf8').replace(/\r\n/g,'\n').trim();
  assert.ok(source && html.includes(source),'Missing or stale game asset: '+name);
  assert.ok(!locked.includes(source),'Game asset available without authentication: '+name);
}
const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/gi)].map(m=>m[1]);
assert.ok(scripts.length>0);
for(const [i,code] of scripts.entries())new Script(code,{filename:'game-script-'+i+'.js'});
// Classic script tags share global lexical bindings.
new Script(scripts.join('\n;\n'),{filename:'game-combined.js'});
const directory=join(dist,'catan','audio');
const tracks=readdirSync(directory).filter(name=>name.endsWith('.mp3'));
// Check names individually so adding score tracks cannot mask a missing effect.
const requiredClips = [
  'build_city','build_road','build_settlement','calm_turns','card_deal','card_draw',
  'card_flip','cards_discard','city_place','defeat_v2','dice_roll','final_points',
  'hex_tiles_shuffle','invalid_move','island_setup','knight_play','largest_army_award',
  'longest_route_award','main_theme','piece_pickup','piece_return','pieces_pour',
  'resource_brick','resource_grain','resource_ore','resource_wood','resource_wool',
  'road_place','robber_move','robber_ominous','robber_steal','settlement_place',
  'trade_accept','trading_market','victory_fanfare_v2','your_turn'
];
for(const clip of requiredClips)assert.ok(tracks.includes(clip+'.mp3'),'Missing audio: '+clip);
// The optional tracks can ship individually. The delivered manifest must match
// what the authenticated route can serve, before the music controller starts.
const music=scripts.find(code=>code.includes('window.TideMusic'));
const list=music?.match(/^\s*window\.TideTracks\s*=\s*(\[.*?\]);/);
assert.ok(list,'Missing music availability list before controller');
const optional=['meadow','harbor','grove'];
const available=optional.filter(name=>tracks.includes(name+'.mp3'));
assert.deepEqual(JSON.parse(list[1]).sort(),available.sort());
env.ASSETS={async fetch(req){
  const name=new URL(req.url).pathname.split('/').pop();
  return new Response(readFileSync(join(directory,name)),{headers:{'Content-Type':'audio/mpeg'}});
}};
for(const name of tracks){
  const url='/catan/audio/'+name;
  assert.equal((await request(url)).status,401);
  const playable=await request(url,{headers:{Cookie:a}});
  assert.equal(playable.status,200);
  assert.match(playable.headers.get('Cache-Control'),/private/);
  assert.match(playable.headers.get('Content-Type'),/^audio\/mpeg/);
  const bytes=Buffer.from(await playable.arrayBuffer());
  assert.ok(bytes.length>100 && (bytes.toString('ascii',0,3)==='ID3' ||
    (bytes[0]===0xff && (bytes[1]&0xe0)===0xe0)), 'Invalid MP3 header: '+name);
  assert.ok(bytes.equals(readFileSync(join(directory,name))),'Audio response mismatch: '+name);
}
console.log('Private login, '+scripts.length+' inline scripts and '+tracks.length+' authenticated audio tracks passed.');
const room=(await post(a,{type:'create',name:'Alice'})).code;
const poll=(cookie,tag)=>request('/catan/api?room='+room,{headers:{Cookie:cookie,...(tag?{'If-None-Match':tag}:{})}});
async function readTag(cookie,old,name){
  const r=await poll(cookie,old);
  assert.equal(r.status,200);
  const tag=r.headers.get('ETag');
  assert.ok(tag,'Missing ETag');
  assert.notEqual(tag,old);
  assert.equal((await r.json()).players.find(p=>p.id==='me').name,name);
  const fresh=await poll(cookie,tag);
  assert.equal(fresh.status,304);
  assert.equal(await fresh.text(),'');
  return tag;
}
const before=await readTag(a,null,'Alice');
await post(b,{type:'join',room,name:'Bob'});
const tagA=await readTag(a,before,'Alice');
const tagB=await readTag(b,tagA,'Bob');
assert.equal(await readTag(a,tagB,'Alice'),tagA);
assert.equal((await poll(c,tagA)).status,403);
assert.equal((await poll('',tagA)).status,401);
const now=Date.now;
try{
  Date.now=()=>now()+7*86400000;
  assert.equal((await poll(a,tagA)).status,401);
}finally{Date.now=now}
console.log('Conditional polling passed. Tags are private, revision-sensitive and require current authorization.');
