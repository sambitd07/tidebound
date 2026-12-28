// Run the projected controls against real worker actions without a browser.
const fs = require('node:fs'), assert = require('node:assert/strict');
const read = name => fs.readFileSync(__dirname+'/../src/'+name,'utf8');
const source = read('worker.template.js');
const {createGame,addPlayer,action,view} = new Function('crypto',
  source.slice(source.indexOf('const GOODS='),source.indexOf('function publicId'))+
  '\nreturn {createGame,addPlayer,action,view}') (globalThis.crypto);

function node(tag, text, cls='') {
  return Object.assign(new EventTarget(), {
    tag,text,cls,children:[],dataset:{},style:{setProperty(k,v){this[k]=v}},
    append(...children){this.children.push(...children)},
    setAttribute(k,v){this[k]=v},
    classList:{items:new Set(),add(k){this.items.add(k)},remove(k){this.items.delete(k)}},
    focus(){focused=this},
    replaceChildren(fragment){this.children=fragment.children;this.firstChild=this.children[0]}
  });
}
const layer = Object.assign(node('div'),{clientWidth:800,clientHeight:540});
let focused=null;const events = [],poses=[];
const frame = {x:50,z:50,scale:1};
const page = {
  cam:{viewport:{left:0,top:0,right:800,bottom:540}},
  window:new EventTarget(),
  setRobberDrag:(...p)=>poses.push(p),clearRobberDrag:at=>poses.push(['end',at]),
  unprojectBoard:(x,y)=>[x,y],
  document:Object.assign(new EventTarget(),{head:node('head'),createElement:node,createElementNS:(_,tag)=>node(tag),createDocumentFragment:()=>node('fragment')}),
  node,$:()=>layer,resourceIcon:()=>node('svg'),G:['timber','clay','grain','wool','ore'],
  project:(x,z,y)=>[frame.x+frame.scale*x*10,frame.z+frame.scale*(z*11-y*6)],portFrame:()=>({point:()=>[0,0,0]}),
  act:(type,{at})=>events.push([type,at]),TideDialogs:{steal:i=>events.push(['move',i])}
};
const paint = new Function(...Object.keys(page),'let state,mode,busy=false;\n'+read('tide-placement.js')+
  '\nreturn (s,type)=>{state=s;mode=type;drawOverlay(s.board);return TidePlacement.canPlace(type)}')(...Object.values(page));

const game = createGame('ABCDEF');
addPlayer(game,'Ada','a'); addPlayer(game,'Ben','b');
action(game,'a',{type:'start'});
function check(type, id=game.players[0].id) {
  const s = view(game,id);
  const available = paint(s,type);
  assert.equal(layer.children.filter(el=>el.cls.includes('tb-token')).length,19);
  assert.equal(layer.children.filter(el=>el.cls.includes('tb-port')).length,9);
  const buttons = layer.children.filter(el=>el.cls.includes('tb-pin'));
  for (const el of buttons) {
    assert.ok(Number.isFinite(parseFloat(el.style.left)) && Number.isFinite(parseFloat(el.style.top)));
    el.onclick();
  }
  const expected = [];
  const limit = type==='trail'?game.board.edges.length:game.board.vertices.length;
  for (let at=0;at<limit;at++) {
    try {action(structuredClone(game),id,{type,at})} catch {continue}
    expected.push([type,at]);
  }
  assert.equal(available,expected.length>0);
  assert.deepEqual(events.splice(0),expected);
  return expected;
}
assert.equal(check('camp',game.players[1].id).length,0);
{
  const state=view(game,game.players[0].id);
  paint(state,'camp');
  const pins=layer.children.filter(el=>el.cls.includes('tb-pin'));
  assert.equal(pins.length,54);
  // Keyboard traversal should skip markers covered by the sidebar, then
  // restore them in place when the player switches to a full-window board.
  page.cam.viewport.right=530;
  paint(state,'camp');
  const obscured=pins.filter(el=>parseFloat(el.style.left)>75);
  assert.ok(obscured.length);
  assert.ok(obscured.every(el=>el.tabIndex===-1));
  const first=pins[0];
  const oldPosition=first.style.left;
  page.cam.viewport.right=800;
  frame.x=51;frame.scale=.86;
  paint(state,'camp');
  assert.ok(layer.children.includes(first));
  assert.notEqual(first.style.left,oldPosition);
  assert.ok(pins.every(el=>el.tabIndex===0));
  frame.x=50;frame.scale=1;
}
for (let i=0;i<8;i++) {
  const id=game.players[game.turn].id;
  const type=game.phase==='found'?'camp':'trail';
  const [[,at]]=check(type,id);
  action(game,id,{type,at});
}
game.phase='build';
game.players[0].hand.fill(0);
for (const type of ['trail','camp','haven']) assert.equal(check(type).length,0);
game.players[0].hand.fill(6);
for (const type of ['trail','camp','haven']) check(type);
game.players[0].hand.fill(0);
game.phase='free';game.free=2;game.resume='build';
assert.ok(check('trail').length);
game.phase='robber';
const s=view(game,game.players[0].id);
paint(s,null);
const before=layer.children;
paint(s,null);
assert.equal(before,layer.children,'reprojection preserves focusable elements');
for (const el of layer.children.filter(el=>el.cls.includes('tb-token'))) el.onclick?.();
assert.deepEqual(events,s.board.tiles.flatMap((_,i)=>i===s.robber?[]:[['move',i]]));
console.log('Passed placement overlays, projection reuse, robber targeting and legal controls against worker actions.');

events.length=0;
const old=s.robber, to=(old+1)%s.board.tiles.length;
const target=s.board.tiles[to], token=layer.children[to];
const handle=layer.children.find(el=>el.cls.includes('tb-robber-handle'));
assert.ok(handle);
handle.onclick({detail:0});
assert.ok(focused.cls.includes('tb-token'));
focused.onkeydown({key:'Escape',preventDefault(){}});
assert.equal(focused,handle);
function grab(){
  handle.onpointerdown({button:0,pointerId:3,isPrimary:true,clientX:-10,clientY:-10,preventDefault(){}});
  assert.ok(layer.classList.items.has('tb-dragging'));
  assert.equal(poses.at(-1)[2],.36);
}
function pointer(type,t,id=3){
  const ev=Object.assign(new Event(type),{pointerId:id,clientX:t.x,clientY:t.y});
  page.window.dispatchEvent(ev);
}
grab();
pointer('pointermove',target);
assert.ok(token.classList.items.has('tb-drop-target'));
assert.deepEqual(poses.at(-1),[target.x,target.y,.36]);
pointer('pointerup',target,7); // second pointer cannot drop the piece
assert.equal(events.length,0);
paint(structuredClone(s),null); // a poll cannot replace the captured handle
assert.ok(layer.children.includes(handle));
pointer('pointerup',target);
assert.deepEqual(events.splice(0),[['move',to]]);
assert.deepEqual(poses.at(-1),['end',to]);
assert.equal(s.robber,old);
assert.equal(layer.classList.items.has('tb-dragging'),false);
assert.equal(token.classList.items.has('tb-drop-target'),false);

paint(s,null);
const tryCancel=(type,t)=>{
  const h=layer.children.find(el=>el.cls.includes('tb-robber-handle'));
  h.onpointerdown({button:0,pointerId:3,clientX:-10,clientY:-10,preventDefault(){}});
  pointer('pointermove',target);
  if(type==='keydown')page.window.dispatchEvent(Object.assign(new Event(type),{key:'Escape'}));
  else if(type==='poll')paint({...s,phase:'build'},null);
  else pointer(type,t);
  pointer('pointerup',target);
  assert.deepEqual(poses.at(-1),['end',undefined]);
  assert.equal(layer.classList.items.has('tb-dragging'),false);
  assert.equal(events.length,0);
};
tryCancel('pointerup',s.board.tiles[old]);
tryCancel('pointerup',{x:9,y:9});
tryCancel('pointercancel',target);
tryCancel('keydown',target);
tryCancel('poll',target);
assert.ok(!layer.children.some(el=>el.cls.includes('tb-robber-handle')));
console.log('Passed robber drag, drop, highlighting, keyboard focus, cancellation and authoritative update checks.');
