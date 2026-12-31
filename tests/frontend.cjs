// Optional integration test, Node 24+. Build the worker with python scripts/build.py first.
// npm install --no-save --no-package-lock jsdom@31.3.0 @napi-rs/canvas@1.2.1 webgpu@0.6.2
// node tests/frontend.cjs               # Skia 2D fallback + controls
// node tests/frontend.cjs --gpu map.png # Dawn offscreen WebGPU + optional PNG
// No browser, external resources, database or live network requests.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {JSDOM} = require('jsdom');
const {createCanvas, ImageData} = require('@napi-rs/canvas');
const gpuMode = process.argv.includes('--gpu');
const imagePath = process.argv.slice(2).find(arg => !arg.startsWith('--'));
const worker = fs.readFileSync(path.join(__dirname, '../dist/_worker.js'), 'utf8');
const html = JSON.parse(worker.match(/^const GAME_HTML = (.+);$/m)[1]);
const dice = [];
const rules = worker.slice(worker.indexOf('const GOODS='), worker.indexOf('function publicId'));
const {createGame, addPlayer, action, view, goodSite} = new Function('crypto', rules +
  '\nreturn {createGame,addPlayer,action,view,goodSite}')({
  randomUUID: () => crypto.randomUUID(),
  getRandomValues(a) {
    if (!dice.length) return crypto.getRandomValues(a);
    a[0] = dice.shift();
    return a;
  },
});
let game, seat = 'host', offlineMask=null;
const calls = [];
const errors = [];
async function api(url, options = {}) {
  try {
    if (options.method === 'POST') {
      assert.equal(url, '/catan/api');
      const a = JSON.parse(options.body);
      if (a.type === 'online') return Response.json({online:3});
      if (a.type === 'presence') return Response.json({peers:[]});
      calls.push(a);
      if (a.type === 'create') {
        game = createGame('ABC123', a.expanded);
        addPlayer(game, a.name, 'host');
      } else {
        assert.equal(a.room, game.code);
        if (a.type !== 'join') action(game, seat, a);
      }
    } else assert(['/catan/api?room='+game.code,'/catan/api?room='+game.code+'&presence=1'].includes(url));
    if(offlineMask!==null)return new Response(null,{status:304,headers:{'X-Tide-Offline':String(offlineMask)}});
    return Response.json(view(game, seat));
  } catch (error) {
    errors.push(error);
    return Response.json({error: error.message}, {status: 400});
  }
}

// A power preference is a hint. Some platforms return an integrated adapter
// even when a discrete device is installed. Verify the request and actual label.
async function checkAdapters(w) {
  const device = {adapterInfo:{vendor:'integrated',architecture:'example'}};
  const adapter = {requestDevice:async()=>device, info:{vendor:'other'}};
  for (const failure of ['none','absent','rejected','device']) {
    const requested = [];
    const result = await w.requestTerrainDevice({
      async requestAdapter(options) {
        requested.push(options?.powerPreference);
        if (!options) return adapter;
        if (failure==='absent') return null;
        if (failure==='rejected') throw Error('Preference unsupported');
        if (failure==='device') return {requestDevice:async()=>{throw Error('Device unavailable');}};
        return adapter;
      },
    });
    assert.equal(result.device, device);
    assert.equal(result.adapter, adapter);
    assert.deepEqual(requested, failure==='none' ? ['high-performance'] : ['high-performance', undefined]);
  }
  assert.match(w.terrainAdapterLabel(device, adapter), /integrated.*example/);
  assert.match(w.terrainAdapterLabel({}, adapter), /other/);
  assert.equal(w.terrainAdapterLabel({}, {}), 'WebGPU');
  await assert.rejects(w.requestTerrainDevice({requestAdapter:async()=>null}), /adapter/i);
  console.log('Passed high-performance preference, adapter fallback and device identification.');
}

function offscreen(w) {
  const {create, globals} = require('webgpu');
  Object.assign(w, globals);
  const gpu = create([]);
  Object.defineProperty(w.navigator, 'gpu', {value: gpu});
  let device, texture, format;
  return {
    configure(config) {
      ({device, format} = config);
      device.addEventListener('uncapturederror', e => errors.push(e.error));
    },
    getCurrentTexture() {
      const {width, height} = this.canvas;
      if (texture && texture.width === width && texture.height === height) return texture;
      texture?.destroy();
      texture = device.createTexture({size: [width, height], format,
        usage: w.GPUTextureUsage.RENDER_ATTACHMENT | w.GPUTextureUsage.COPY_SRC});
      return texture;
    },
    async read() {
      assert(texture, 'WebGPU did not draw a frame');
      const {width, height} = texture;
      const bytesPerRow = Math.ceil(width / 64) * 256;
      const buffer = device.createBuffer({size: bytesPerRow * height,
        usage: w.GPUBufferUsage.COPY_DST | w.GPUBufferUsage.MAP_READ});
      const encoder = device.createCommandEncoder();
      encoder.copyTextureToBuffer({texture}, {buffer, bytesPerRow}, [width, height]);
      device.queue.submit([encoder.finish()]);
      await buffer.mapAsync(w.GPUMapMode.READ);
      const src = new Uint8Array(buffer.getMappedRange());
      const data = new Uint8ClampedArray(width * height * 4);
      for (let y = 0; y < height; y++) {
        data.set(src.subarray(y * bytesPerRow, y * bytesPerRow + width * 4), y * width * 4);
      }
      buffer.unmap();
      buffer.destroy();
      if (format.startsWith('bgra')) {
        for (let i = 0; i < data.length; i += 4) [data[i], data[i+2]] = [data[i+2], data[i]];
      }
      const out = createCanvas(width, height);
      out.getContext('2d').putImageData(new ImageData(data, width, height), 0, 0);
      return out;
    },
    close() { texture?.destroy(); device?.destroy(); },
  };
}

// jsdom has no audio output. Observe the actual media gains and advance music fades.
function audioProbe(w) {
  const playing = new Set(), timers = new Set();
  w.HTMLMediaElement.prototype.play = async function() { playing.add(this); };
  w.HTMLMediaElement.prototype.pause = function() { playing.delete(this); };
  w.HTMLMediaElement.prototype.load = () => {};
  w.setInterval = fn => { timers.add(fn); return fn; };
  w.clearInterval = fn => timers.delete(fn);
  return {
    gains(music, effects) {
      for (let i = 0; i < 20; i++) for (const tick of timers) tick();
      const level = loop => Math.max(0, ...[...playing].filter(s => s.loop === loop).map(s => s.volume));
      assert(Math.abs(level(true) - music) < 1e-9, 'Music gain '+level(true)+' expected '+music);
      assert(Math.abs(level(false) - effects) < 1e-9, 'Effect gain '+level(false)+' expected '+effects);
    },
    slide(id, value) {
      const slider = w.document.getElementById(id);
      assert.equal(slider.type, 'range');
      slider.value = value;
      slider.dispatchEvent(new w.Event('input', {bubbles:true}));
    },
  };
}

async function test(saved) {
  const dom = new JSDOM(html, {
    runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://game.example/catan',
  });
  const w = dom.window;
  const get = id => w.document.getElementById(id);
  const all = selector => [...w.document.querySelectorAll(selector)];
  const gpu = saved && gpuMode ? offscreen(w) : null;
  if (saved) Object.assign(w.localStorage, saved);
  const flat = createCanvas(960, 640);
  const raster = new WeakMap([[get('flat'), flat]]);
  w.HTMLCanvasElement.prototype.getContext = function(type) {
    if (type === 'webgpu' && gpu) { gpu.canvas = this; return gpu; }
    if (type !== '2d') return null;
    if (!raster.has(this)) raster.set(this, createCanvas(this.width, this.height));
    const target = raster.get(this);
    if (target.width !== this.width) target.width = this.width;
    if (target.height !== this.height) target.height = this.height;
    return target.getContext(type);
  };
  // Draw intermediate fallback layers into real Skia surfaces.
  const create = w.document.createElement.bind(w.document);
  w.document.createElement = (name, ...args) =>
    name === 'canvas' ? createCanvas(300, 150) : create(name, ...args);
  const size = {width: 960, height: 640};
  for (const el of all('#board, #overlay, #canvas, #flat')) {
    Object.defineProperties(el, {
      clientWidth: {get: () => size.width}, clientHeight: {get: () => size.height},
    });
    el.getBoundingClientRect = () => new w.DOMRect(0, 0, size.width, size.height);
  }
  // jsdom has no layout. Give the optics pass a known CSS-space rectangle.
  const rail = get('controlRail');
  let railMounted = true;
  rail.style.borderRadius = '28px';
  rail.getBoundingClientRect = () => !railMounted || get('game').matches('.roaming,.hud-hidden')
    ? new w.DOMRect() : new w.DOMRect(662,54,280,568);
  const frames = new Map();
  let frameId = 0;
  const landscape = {matches:false,addEventListener(type,fn){this.change=fn}};
  const compact = {matches:false,addEventListener(type,fn){this.change=fn}};
  const transparency = {matches: false, addEventListener() {}};
  Object.assign(w, {
    fetch: api,
    matchMedia: query => query.includes('prefers-reduced-transparency')
      ? transparency : query.includes('orientation: landscape') ? landscape : query.includes('max-width: 700px') ? compact : {matches: false, addEventListener() {}},
    ResizeObserver: class {observe() {} disconnect() {}},
    requestAnimationFrame(fn) {frames.set(++frameId, fn); return frameId;},
    cancelAnimationFrame(id) {frames.delete(id);},
  });
  const warn = w.console.warn;
  w.console.warn = (msg, reason) => {
    if (msg === 'Using Canvas terrain' && (reason === 'device was destroyed' ||
        (!gpu && reason?.message === 'WebGPU unavailable'))) return;
    warn(msg, reason);
  };
  w.addEventListener('error', e => errors.push(e.error));
  // jsdom has no OS display or mouse. Exercise the browser event paths.
  const doc = w.document;
  doc.pointerLockElement = doc.fullscreenElement = null;
  doc.exitPointerLock = () => {
    doc.pointerLockElement = null;
    doc.dispatchEvent(new w.Event('pointerlockchange'));
  };
  get('board').requestPointerLock = async function() {
    doc.pointerLockElement = this;
    doc.dispatchEvent(new w.Event('pointerlockchange'));
  };
  doc.exitFullscreen = async () => {
    doc.fullscreenElement = null;
    doc.dispatchEvent(new w.Event('fullscreenchange'));
  };
  get('game').requestFullscreen = async function() {
    doc.fullscreenElement = this;
    doc.dispatchEvent(new w.Event('fullscreenchange'));
  };
  let blocked=false;
  doc.documentElement.requestFullscreen=async function(){
    if(blocked)throw Error('User activation required');
    doc.fullscreenElement=this;
    doc.dispatchEvent(new w.Event('fullscreenchange'));
  };
  const audio = audioProbe(w);
  w.HTMLDialogElement.prototype.showModal = function() {this.open = true;};
  w.HTMLDialogElement.prototype.close = function() {this.open = false; this.dispatchEvent(new w.Event('close'));};
  const frame = () => {
    const batch = [...frames.values()];
    frames.clear();
    for (const fn of batch) fn(w.performance.now());
  };
  const settle = async () => {
    await new Promise(resolve => setImmediate(resolve));
    frame();
    if (errors.length) throw errors[0];
    for (const el of all('#entryError, #gameError')) assert.equal(el.textContent, '', el.id + ': ' + el.textContent);
  };
  const click = async (el, expected) => {
    if (typeof el === 'string') el = get(el);
    assert(el, 'Missing control for ' + expected);
    assert(!el.disabled, 'Disabled control ' + el.outerHTML.slice(0, 100));
    const n = calls.length;
    el.click();
    await settle();
    if (expected) assert.deepEqual(calls.slice(n).map(a => a.type), [expected]);
    if (expected === 'roll') {
      const stage = get('diceStage');
      assert.equal(stage.dataset.roll, game.dice.join(','));
      assert.equal(stage.dataset.phase, 'falling');
      const deadline = Date.now() + 6000;
      let settled = false;
      while (stage.dataset.phase && Date.now() < deadline) {
        if (stage.dataset.phase === 'settled') settled = true;
        if (!settled) assert(!get('chooseDialog').open, 'dice must land before discard');
        await new Promise(resolve => setTimeout(resolve, 30));
        await settle();
      }
      assert(settled, 'dice must have a settled phase');
      assert.equal(stage.dataset.phase, undefined, 'dice should leave the board');
    }
  };
  try {
    for (const script of w.document.scripts) {
      require('node:vm').runInContext(script.textContent, dom.getInternalVMContext());
    }
    if (!saved) {
      await checkAdapters(w);
      await click(all('#soundMenu summary')[0]);
      w.effect('piece_pickup');
      audio.gains(.0225, .24);
      w.effect('victory_fanfare_v2', .62);
      audio.gains(.0225, .31);
      audio.slide('musicVolume', 80);
      audio.gains(.036, .31);
      audio.slide('fxVolume', 25);
      audio.gains(.036, .155);
      await click('musicToggle');
      audio.gains(0, .155);
      audio.slide('musicVolume', 20);
      audio.gains(0, .155);
      await click('fxToggle');
      w.effect('dice_roll');
      audio.gains(0, 0);
      return {...w.localStorage};
    }
    if (gpuMode) {
      const deadline = Date.now() + 45000;
      while (!get('flat').hidden && Date.now() < deadline) await new Promise(r => setTimeout(r, 40));
      assert(get('flat').hidden, 'WebGPU pipeline startup failed');
    }
    await settle();
    assert.equal(get('rendererStatus').title, get('roamFPS').title);
    assert.match(get('roamFPS').title, gpuMode ? /^WebGPU/ : /^Canvas/);
    await click(all('#soundMenu summary')[0]);
    assert.equal(get('musicVolume').value, '20');
    assert.equal(get('fxVolume').value, '25');
    w.effect('dice_roll');
    audio.gains(0, 0);
    await click('musicToggle');
    audio.gains(.009, 0);
    await click('fxToggle');
    audio.gains(.009, .12);
    audio.slide('fxVolume', 0);
    audio.gains(.009, 0);
    audio.slide('musicVolume', 0);
    audio.gains(0, 0);
    await click(all('#soundMenu summary')[0]);
    console.log('Passed independent audio gains, defaults, live levels, mute and reload.');
    get('name').value = 'Avery';
    await click('create', 'create');
    assert.equal(w.localStorage.getItem('tideRoom'), game.code);
    assert.equal(all('#scores .ti-score').length,5);
    assert.equal(+all('#scores .ti-balance b')[0].textContent,game.board.scores.overall);
    assert.deepEqual(all('#buildDock button').map(b=>b.querySelectorAll('.resourceIcon').length),[2,4,2,3]);
    assert(get('railBody'), 'controls have an independent scroller');
    const glassActive = () => get('game').classList.contains('gpu-glass');
    assert.equal(glassActive(), gpuMode, 'optical pass must match renderer');
    if (gpuMode) {
      // Compare two frames with identical scene time and camera. Hide the rail
      // before the camera starts recentering so only the optical pass changes.
      const sample = async () => {
        w.renderFrame(45);
        const c = await gpu.read();
        return c.getContext('2d').getImageData(0,0,c.width,c.height);
      };
      transparency.matches = true;
      w.drawBoard(true);
      assert(!glassActive(), 'respect reduced transparency preference');
      transparency.matches = false;
      w.drawBoard(true);
      assert(glassActive(), 'preference restored');
      const glass = await sample();
      get('hudToggle').click();
      const plain = await sample();
      assert(!glassActive(), 'no optical pass over a hidden rail');
      let inside = 0, outside = 0;
      for (let y=0; y<plain.height; y+=3) for (let x=0; x<plain.width; x+=3) {
        const k = (y*plain.width+x)*4;
        let delta = 0;
        for (let i=k; i<k+3; i++) delta += Math.abs(glass.data[i]-plain.data[i]);
        if (delta > 8) {
          if (x > .71*plain.width && x < .97*plain.width) inside++;
          if (x < .6*plain.width) outside++;
        }
      }
      assert(inside > 1000, 'rail shader should alter the sampled scene');
      assert(outside < 10, 'refraction should not alter the uncovered map');
      if (imagePath) {
        const c = createCanvas(glass.width,glass.height);
        c.getContext('2d').putImageData(glass,0,0);
        fs.writeFileSync(imagePath.replace(/[.]png$/i,'')+'-glass.png', c.toBuffer('image/png'));
      }
      console.log('Glass pixels changed inside/outside', inside, outside);
    } else await click('hudToggle');
    assert(get('game').classList.contains('hud-hidden'));
    w.document.dispatchEvent(new w.KeyboardEvent('keydown', {key:'h',bubbles:true}));
    assert(!get('game').classList.contains('hud-hidden'));
    assert.equal(glassActive(), gpuMode, 'restored controls restore the shader');
    assert.equal(all('.tb-token').length, 19);
    assert.equal(all('.tb-port').length, 9);
    assert.equal(all('.tb-pin').length, 0);
    await click(all('.tb-token')[0]);
    assert(!get('ti-panel').hidden);
    await click(all('#ti-panel button')[0]);
    assert(get('ti-panel').hidden);
    assert.equal(get('seats').textContent, '1 / 4');
    const originalMap = game.board;
    await click('reroll', 'reroll');
    assert.notEqual(game.board.variant, originalMap.variant);
    assert.notDeepEqual(game.board.tiles, originalMap.tiles);
    await click('sizeSwitch', 'reroll');
    assert(game.expanded);
    assert.equal(all('.tb-token').length, 30);
    assert.equal(all('.tb-port').length, 11);
    await click('sizeSwitch', 'reroll');
    assert(!game.expanded);
    assert.equal(all('.tb-token').length, 19);
    assert.equal(all('.tb-port').length, 9);
    assert.equal(+all('#scores .ti-balance b')[0].textContent,game.board.scores.overall);
    await click('leave');
    railMounted = false;
    assert.equal(w.localStorage.getItem('tideRoom'), null);
    get('name').value = 'Avery';
    get('room').value = game.code;
    addPlayer(game, 'Bea', 'guest');
    await click('join', 'join');
    dice.push(1); // Preserve this fixture's seat order.
    await click('start', 'start');
    assert.equal(game.phase, 'found');
    assert.equal(get('scores').childElementCount,0,'clear map ratings when setup starts');
    assert.equal(all('.tb-camp').length, 54);
    const nearest = list => list.sort((a,b) => score(a)-score(b))[0];
    const score = el => Math.hypot(parseFloat(el.style.left)-50,parseFloat(el.style.top)-50);
    await click(nearest(all('.tb-camp')), 'camp');
    await click(all('.tb-trail')[0], 'trail');
    assert.equal(all('.tb-pin').length, 0, 'no targets during other turn');
    for (let i = 0; i < 2; i++) {
      const radius = ({x,y}) => Math.hypot(x,y);
      const at = game.board.vertices.map((_,j) => j).filter(j => goodSite(game,j))
        .sort((a,b) => radius(game.board.vertices[a])-radius(game.board.vertices[b]))[0];
      action(game, 'guest', {type: 'camp', at});
      const edge = game.board.edges.findIndex(e => e.a === at || e.b === at);
      action(game, 'guest', {type: 'trail', at: edge});
    }
    await w.refresh();
    await settle();
    await click(nearest(all('.tb-camp')), 'camp');
    await click(all('.tb-trail')[0], 'trail');
    assert.equal(game.phase, 'roll');

    // Render two points in the same automatic cycle with the normal renderer.
    const posted = calls.length;
    const scene = code => require('node:vm').runInContext(code, dom.getInternalVMContext());
    const luminance = async seconds => {
      scene('renderFrame(worldStart+'+seconds+')');
      const canvas = gpuMode ? await gpu.read() : flat;
      const rgba = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      let energy = 0;
      for (let k=0; k<rgba.length; k+=4) energy += rgba[k]+rgba[k+1]+rgba[k+2];
      return energy/(rgba.length*.75);
    };
    assert.equal(all('#skyMenu,#skyTime,#skyWeather,#pauseSky').length, 0);
    const day = await luminance(5);
    const night = await luminance(500);
    assert(night < day*.93, 'Night should be darker than day, saw '+night+' vs '+day);
    w.drawBoard(true);
    await click('exploreBtn');
    assert(get('game').classList.contains('roaming'));
    assert.equal(doc.fullscreenElement, get('game'));
    assert.equal(doc.pointerLockElement, get('board'));
    const heading = scene('cam.roam.heading');
    const look = new w.MouseEvent('mousemove', {buttons:0, bubbles:true});
    Object.defineProperties(look, {movementX:{value:35}, movementY:{value:0}});
    doc.dispatchEvent(look);
    await settle();
    assert.notEqual(scene('cam.roam.heading'), heading, 'mouse look without dragging');
    const eyes = () => scene('Array.from(cam.roam.base)');
    const from = eyes();
    const key = (type, code='KeyW', key='w') => get('board').dispatchEvent(
      new w.KeyboardEvent(type, {key, code, bubbles:true, cancelable:true}));
    key('keydown','ShiftLeft','Shift');
    key('keydown');
    for (let i=0; i<4; i++) {
      await new Promise(resolve => setTimeout(resolve, 24));
      await settle();
    }
    assert(scene('cam.roam.gait > 0 && cam.roam.stridePhase > 0'), 'walking advances gait');
    const standing = scene('cam.roam.eyeHeight');
    key('keydown','KeyC','c');
    await new Promise(resolve => setTimeout(resolve, 30));
    await settle();
    assert(scene('cam.roam.slide > 0 && cam.roam.sliding'), 'C starts a running slide');
    assert(scene('cam.roam.eyeHeight') < standing, 'camera lowers into slide');
    key('keydown','Space',' ');
    key('keyup','Space',' ');
    await new Promise(resolve => setTimeout(resolve, 30));
    await settle();
    assert(scene('!cam.roam.grounded && cam.roam.jumpHeight > 0 && cam.roam.sprint > 0'), 'jump while running');
    assert(!scene('cam.roam.sliding'), 'jump ends the slide');
    key('keyup','KeyC','c');
    key('keyup','ShiftLeft','Shift');
    key('keyup');
    const to = eyes();
    assert(to.every(Number.isFinite) && (to[0] !== from[0] || to[2] !== from[2]), 'walk across island');
    assert(scene('bodyMesh?.length > 0'), 'first-person body geometry');
    assert(!scene('playerMesh?.length'), 'no stand-ins when other players are outside Explore');
    if (imagePath) {
      const capture = async label => {
        w.drawBoard(true);
        const canvas = gpuMode ? await gpu.read() : flat;
        fs.writeFileSync(imagePath.replace(/[.]png$/i, '')+'-'+label+'.png', canvas.toBuffer('image/png'));
      };
      await capture('jump');
      const pitch = type => get('board').dispatchEvent(new w.KeyboardEvent(type,
        {key:'ArrowDown', code:'ArrowDown', bubbles:true}));
      pitch('keydown');
      for (let step=0; step<24 && scene('cam.roam.pitch') > -1.35; step++) {
        await new Promise(resolve => setTimeout(resolve, 60));
        await settle();
      }
      pitch('keyup');
      assert(scene('cam.roam.pitch < -1.3'), 'look down at boots');
      await capture('boots');
    }
    key('keydown','Escape','Escape');
    await settle();
    assert.equal(doc.pointerLockElement, null);
    assert.equal(doc.fullscreenElement, null);
    assert(!get('game').classList.contains('roaming'));
    assert.equal(calls.length, posted, 'camera and sky changes should stay local');
    console.log('Passed automatic sky, fullscreen, pointer lock and mouse look, sprint, slide, jump, player models and Escape.');
    dice.push(1, 3);
    await click('roll', 'roll');
    assert.equal(game.phase, 'build');
    assert.equal(get('scores').childElementCount,0,'keep map ratings out of play');
    assert.deepEqual(game.dice, [2, 4]);
    assert.deepEqual(all('.tb-cube').map(c => c.firstElementChild.children.length), game.dice);
    assert.equal(get('diceStage').dataset.phase, undefined);
    const die = all('.tb-cube')[0];
    await w.refresh();
    assert.equal(all('.tb-cube')[0], die, 'polling must not restart dice animation');
    assert.match(get('transcript').textContent, /rolled/);

    const out = gpuMode ? await gpu.read() : flat;

    const pixels = out.getContext('2d').getImageData(0, 0, out.width, out.height).data;
    const distinct = new Set(new Uint32Array(pixels.buffer)).size;
    assert(distinct > 80, 'empty frame, only ' + distinct + ' colors');
    console.log(gpuMode ? 'Dawn' : 'Canvas', out.width, out.height, distinct, 'unique colors');
    const positions = () => all('.tb-token').map(el => [parseFloat(el.style.left), parseFloat(el.style.top)]);
    const initial = positions();
    assert(initial.flat().every(n => n > 0 && n < 100));
    await click('rotateR');
    assert.notDeepEqual(positions(), initial);
    await click('resetView');
    assert.deepEqual(positions(), initial);
    await click('zoomIn');
    assert.notDeepEqual(positions(), initial);
    await click('resetView');
    size.width = 360;
    size.height = 370;
    w.drawBoard(true);
    assert(positions().flat().every(n => n > 0 && n < 100));
    size.width = 960;
    size.height = 640;
    w.drawBoard(true);
    assert.equal(get('buildDock').parentElement, get('game'));
    game.players[0].hand = [1,1,0,0,0];
    await w.refresh();
    assert.deepEqual(all('#hand .th-card').map(el=>el.id), ['good0','good1']);
    assert.deepEqual(Array.from(all('#buildDock button'), b=>b.disabled), [false,true,true,true]);
    assert.match(all('[data-mode="haven"]')[0].dataset.tip, /Need 2 grain, 3 ore/);
    game.players[0].hand = [5,5,5,5,5];
    await w.refresh();
    assert.equal(all('#hand .th-body').length, 5);
    assert.equal(all('#good2 .th-layer').length, 4);
    await click('good2');
    assert(get('tradeDialog').open);
    await click(all('#tradeDialog [data-close]')[0]);
    await click('tradeBtn');
    assert(get('tradeDialog').open);
    await click(all('#tradeDialog [data-close]')[0]);
    assert(!get('tradeDialog').open);
    await click(all('[data-mode="haven"]')[0]);
    assert.equal(all('.tb-haven').length, 2);
    await click(all('.tb-haven')[0], 'haven');
    assert.equal(game.sites[calls.at(-1).at].level, 2);
    await click('end', 'end');
    assert.equal(game.turn, 1);
    assert(get('roll').disabled);
    assert.match(get('previousTurn').textContent, /rolled/);
    dice.push(0, 0);
    action(game, 'guest', {type:'roll'});
    game.players[1].hand = [0,0,2,0,3];
    action(game, 'guest', {type:'offer', to:'host', give:[0,0,1,0,0], want:[1,0,0,0,0]});
    await w.refresh();
    assert(!get('tradePopup').hidden);
    assert.match(get('tradePopup').textContent,/Trade from Bea/);
    await click(all('#tradePopup .td-dismiss')[0]);
    await w.refresh();
    assert(get('tradePopup').hidden && get('offers').children.length===1);
    action(game, 'guest', {type:'offer', to:'host', give:[0,0,1,0,0], want:[0,1,0,0,0]});
    await w.refresh();
    await click(all('#tradePopup .td-reply button')[1], 'decline');
    assert(get('tradePopup').hidden);
    const guestSite = Object.keys(game.sites).find(k => game.sites[k].owner === 'guest');
    action(game, 'guest', {type:'haven', at:Number(guestSite)});
    action(game, 'guest', {type:'end'});
    game.players[1].hand = [0,2,0,1,2];
    game.players[0].hand = [8,0,0,0,0];
    await w.refresh();
    dice.push(2, 3);
    await click('roll', 'roll');
    assert.equal(game.phase, 'discard');
    assert(get('chooseDialog').open);
    for (let i = 0; i < 4; i++) await click(all('#quantities [aria-label="Increase timber"]')[0]);
    await click('confirmChoice', 'discard');
    assert.equal(game.phase, 'robber');
    audio.slide('musicVolume', 50);
    await settle();
    audio.gains(.0225, 0);
    assert.equal(w.TideMusic.status().target, 'robber_ominous');
    const moves = all('.tb-token[aria-label^="Move"]');
    assert.equal(moves.length, 18);
    const handle = all('.tb-robber-handle')[0];
    const pointer = (type,el) => handle.dispatchEvent(new w.PointerEvent(type, {
      bubbles:true, pointerId:1, isPrimary:true, pointerType:'mouse', button:0,
      buttons:type==='pointerup'?0:1,
      clientX:el ? parseFloat(el.style.left)*size.width/100 : 1,
      clientY:el ? parseFloat(el.style.top)*size.height/100 : 1,
    }));
    const beforeDrag = calls.length;
    pointer('pointerdown',handle);
    assert(get('overlay').classList.contains('tb-dragging'));
    pointer('pointermove',null);
    pointer('pointerup',null);
    await settle();
    assert.equal(calls.length,beforeDrag,'off-board drop must not post');
    assert(!get('overlay').classList.contains('tb-dragging'));
    const index=game.board.tiles.findIndex((tile,i)=>i!==game.robber&&tile.ids.some(v=>game.sites[v]?.owner==='guest'));
    const destination=all('.tb-token')[index];
    pointer('pointerdown',handle);
    pointer('pointermove',destination);
    assert(destination.classList.contains('tb-drop-target'));
    pointer('pointerup',destination);
    await settle();
    assert.equal(calls.length,beforeDrag,'drag awaits a hidden card');
    const back=all('#quantities .td-back');
    assert.equal(back.length,5);
    assert(back.every(b=>b.innerHTML===back[0].innerHTML&&!b.dataset.card));
    await w.refresh();
    assert.equal(all('#quantities .td-back')[2],back[2],'polling preserves a pending draw');
    await click(back[2],'move');
    assert.equal(calls.at(-1).pick,2);
    assert.equal(calls.at(-1).target,'guest');
    assert.equal(game.players[1].hand.reduce((a,b)=>a+b),4);
    assert(!get('chooseDialog').open);
    assert.equal(all('.th-reveal').length,1,'only selected card flips');
    assert.equal(game.phase, 'build');
    assert.equal(get('scores').childElementCount,0,'keep map ratings out of play');
    await settle();
    const crossfade = w.TideMusic.status();
    assert.notEqual(crossfade.target, 'robber_ominous');
    assert(crossfade.channels.some(c => c.name === crossfade.target), 'next cue starts after the move');
    assert(crossfade.channels.some(c => c.name === 'robber_ominous'), 'previous cue retained during fade');
    audio.slide('musicVolume', 0);
    audio.gains(0, 0);
    if (imagePath) {
      // Let the last piece settle and draw both views with the actual game camera.
      await new Promise(resolve => setTimeout(resolve, 750));
      size.width = 1520;
      size.height = 1040;
      w.drawBoard(true);
      const save = async file => {
        const image = gpuMode ? await gpu.read() : flat;
        fs.writeFileSync(file, image.toBuffer('image/png'));
        console.log(file, image.width, image.height);
      };
      await save(imagePath);
      for (let i = 0; i < 5; i++) await click('zoomIn');
      for (let i = 0; i < 3; i++) get('board').dispatchEvent(new w.KeyboardEvent('keydown', {key:'ArrowDown'}));
      await settle();
      await save(imagePath.replace(/[.]png$/i,'')+'-detail.png');
      await settle();
    }
    await click('leave');
    railMounted = false;
    compact.matches=true;
    compact.change();
    await click('expanded');
    await click('create','create');
    assert(game.expanded);
    assert(w.document.body.classList.contains('compact-game'));
    assert.equal(get('phoneCode').textContent,game.code);
    const rotate=value=>{landscape.matches=value;landscape.change()};
    rotate(true);
    assert.equal(doc.fullscreenElement,doc.documentElement);
    rotate(false);
    assert.equal(doc.fullscreenElement,null);
    blocked=true;
    rotate(true);
    await settle();
    assert(!get('phoneScreen').hidden);
    blocked=false;
    await click('phoneScreen');
    assert.equal(doc.fullscreenElement,doc.documentElement);
    await click('phoneScreen');
    assert.equal(doc.fullscreenElement,null);
    await w.refresh();
    assert.equal(doc.fullscreenElement,null,'respect manual exit');
    rotate(false);
    rotate(true);
    assert.equal(doc.fullscreenElement,doc.documentElement);
    console.log('Passed mobile rotation, activation fallback and manual exit.');
    assert.equal(get('phoneAction').disabled,true);
    await click('phoneDetails');
    assert(!get('game').classList.contains('hud-hidden'));
    await click('phoneDismiss');
    assert(get('game').classList.contains('hud-hidden'));
    const expandedMap = game.board;
    await click('phoneTrade','reroll');
    assert.notEqual(game.board.variant, expandedMap.variant);
    assert.equal(game.board.tiles.length,30);
    assert.equal(all('.tb-token').length,30);
    assert.equal(all('.tb-port').length,11);
    for (const width of [360,960]) {
      size.width = width;
      size.height = width === 360 ? 370 : 640;
      w.drawBoard(true);
      assert(positions().flat().every(n => n > 0 && n < 100), 'expanded map fits the viewport');
    }
    for (let i=1;i<6;i++) {
      addPlayer(game, 'Player '+i, 'guest'+i);
      await w.refresh();
      assert.equal(get('start').disabled,i<4);
      assert.equal(get('sizeSwitch').hidden,i>=4);
    }
    assert.equal(get('seats').textContent,'6 / 6');
    assert.equal(all('#players .player').length,6);
    const rows=all('#players .player');
    offlineMask=34;
    await w.refresh();
    assert.equal(all('#players .offline').length,2);
    assert.equal(rows[5].querySelector('.offlineLabel').textContent,'Offline');
    assert.equal(rows[0].querySelector('.offlineLabel'),null);
    offlineMask=0;
    await w.refresh();
    assert.equal(all('#players .offlineLabel').length,0);
    assert.equal(all('#players .player')[5],rows[5],'connection change only updates affected rows');
    offlineMask=null;
    dice.push(5,4,3,2,1, 5,5,...Array(10).fill(0));
    await click('phoneAction','start');
    assert.equal(game.turn,0);
    assert.equal(all('.tb-camp').length, game.board.vertices.length);
    for (let i=0;i<12;i++) {
      const id = game.players[game.turn].id;
      const at = game.board.vertices.findIndex((_,v)=>goodSite(game,v));
      action(game,id,{type:'camp',at});
      const edge = game.board.edges.findIndex(e => e.a===at || e.b===at);
      action(game,id,{type:'trail',at:edge});
    }
    await w.refresh();
    assert.equal(all('.pairRole').length,2);
    assert.match(get('round').textContent,/Player 1/);
    assert.equal(get('end').textContent,'Pass to P2');
    dice.push(1,3);
    await click('phoneAction','roll');
    await click('phoneBuild');
    assert(!get('game').classList.contains('dock-collapsed'));
    await click('phoneDetails');
    assert(get('game').classList.contains('dock-collapsed'));
    assert(!get('game').classList.contains('hud-hidden'));
    const committedDie = all('.tb-cube')[0];
    await click('phoneAction','end');
    assert.equal(game.turn,3);
    assert.equal(all('.tb-cube')[0],committedDie,'no second dice animation on paired handoff');
    assert(get('tradeBtn').disabled);
    seat = 'guest3';
    game.players[3].hand = [5,0,0,0,0];
    await w.refresh();
    assert.match(get('round').textContent,/Player 2/);
    assert(get('roll').hidden);
    await click('phoneTrade');
    assert(get('tradeDialog').open && get('offer').disabled);
    assert(get('tradeDialog').querySelector('.td-tabs').hidden);
    assert(get('partner').closest('section').hidden);
    await click('market','market');
    await click('end','end');
    assert.equal(game.turn,1);
    assert(!get('roll').hidden);
    assert.equal(doc.fullscreenElement,doc.documentElement);
    compact.matches=false;
    compact.change();
    assert(!w.document.body.classList.contains('compact-game'));
    assert.equal(doc.fullscreenElement,null);
    console.log('Passed expanded lobby, mobile layout, setup, paired handoff and bank trading.');
    console.log('Passed room creation, reroll, leave/rejoin, settlement setup, polling, dice, camera, mobile projection, inspection, trade, upgrade, turn history, discard, invalid and valid robber drops.');
  } finally {
    if (gpu) {
      get('leave')?.click();
      gpu.close();
      await new Promise(resolve => setImmediate(resolve));
    }
    w.close();
  }
}
test().then(test).catch(error => {console.error(error); process.exitCode = 1;});
