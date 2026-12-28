// Animate each server roll once. A reconnect displays the settled dice.
window.TideDice = (() => {
  const byId = id => document.getElementById(id);
  const pips = [[], [5], [1,9], [1,5,9], [1,3,7,9], [1,3,5,7,9], [1,3,4,6,7,9]];
  const phases = {lobby:'Lobby', found:'Settlement', foundTrail:'Road', roll:'Roll',
    build:'Build & trade', discard:'Discard', robber:'Robber', free:'Free roads', finished:'Final'};
  let room, turn, roll;

  function die(value) {
    const shell = document.createElement('span');
    shell.className = 'tb-die';
    const cube = document.createElement('span');
    cube.className = 'tb-cube';
    // Keep opposite faces paired with the selected face pointing forward.
    const [front,right,top] = [[1,2,3],[2,3,1],[3,1,2],[4,2,1],[5,1,3],[6,3,2]][value-1];
    for (const n of [front,right,top,7-front,7-right,7-top]) {
      const face = document.createElement('span');
      for (const spot of pips[n]) {
        const dot = document.createElement('i');
        dot.style.gridArea = (1+Math.floor((spot-1)/3)) + ' / ' + (1+(spot-1)%3);
        face.append(dot);
      }
      cube.append(face);
    }
    shell.append(cube);
    return shell;
  }

  function showRoll(pair) {
    const el = byId('dice');
    el.hidden = !pair;
    if (!pair) {
      el.replaceChildren();
      el.removeAttribute('aria-label');
      el.removeAttribute('title');
      return;
    }
    const [a,b] = pair;
    const sum = document.createElement('strong');
    sum.textContent = a+b;
    el.title = a + ' + ' + b + ' = ' + (a+b);
    el.setAttribute('aria-label', 'Rolled ' + a + ' and ' + b + ', total ' + (a+b));
    el.replaceChildren(die(a), die(b), sum);
  }

  function logEntries(el, lines, restart, live) {
    // Preserve reading position and avoid repeated live announcements on polling.
    const count = el.children.length;
    const append = !restart && count <= lines.length &&
      Array.from(el.children).every((row,i) => row.textContent === lines[i]);
    if (append && count === lines.length) return;
    const follow = restart || el.scrollHeight - el.clientHeight - el.scrollTop < 12;
    if (!append) el.replaceChildren();
    for (let i = append ? count : 0; i < lines.length; i++) {
      const row = document.createElement('div');
      row.textContent = lines[i];
      el.append(row);
    }
    if (live && follow) el.scrollTop = el.scrollHeight;
    if (!live && restart) el.scrollTop = 0;
  }

  // Rounded carved dice. Local +Y is the upward face, +X the right, +Z the near face.
  // Build once per result and material. The renderer accepts ten floats per vertex.
  const models = new Map();
  function model(value, index) {
    const key = 10*index+value;
    if (models.has(key)) return models.get(key);
    const data = [], bevel = .18, end = 1-bevel;
    const glaze = index ? [.61,.76,.55] : [.96,.87,.70];
    const rim = glaze.map(c=>c*.62), ink = [.12,.15,.10];
    function tri(a,b,c,color=glaze) {
      for (const p of [a,b,c]) data.push(...p,...color,1.36,0,0,0);
    }
    function quad(a,b,c,d,color) {
      tri(a,b,c,color);
      tri(a,c,d,color);
    }
    const [,right,near] = [[1,2,3],[2,3,1],[3,1,2],[4,2,1],[5,1,3],[6,3,2]][value-1];
    const faces = [right,value,near];
    for (let axis=0;axis<3;axis++) {
      const point = (u,v,h) => axis===0 ? [h,v,u] : axis===1 ? [u,h,v] : [u,v,h];
      for (const sign of [-1,1]) {
        quad(point(-end,-end,sign),point(-end,end,sign),point(end,end,sign),point(end,-end,sign));
        for (const spot of pips[sign>0 ? faces[axis] : 7-faces[axis]]) {
          const u = ((spot-1)%3-1)*.51, v = (Math.floor((spot-1)/3)-1)*.51;
          const center = point(u,v,sign*1.005);
          for (let k=0;k<12;k++) {
            const edge = (i,r,h) => point(u+r*Math.cos(i*Math.PI/6),v+r*Math.sin(i*Math.PI/6),h*sign);
            const a = edge(k,.146,1.005), b = edge(k+1,.146,1.005);
            tri(center,a,b,ink);
            quad(a,b,edge(k+1,.17,1.001),edge(k,.17,1.001),rim);
          }
        }
      }
      // Each quarter cylinder meets the three neighbouring faces at a spherical corner.
      for (const su of [-1,1]) for (const sv of [-1,1]) {
        const section = (k,sh) => point(su*(end+bevel*Math.cos(k*Math.PI/8)),
          sv*(end+bevel*Math.sin(k*Math.PI/8)),sh*end);
        const m = end+bevel/Math.sqrt(3);
        for (let k=0;k<4;k++) {
          quad(section(k,-1),section(k+1,-1),section(k+1,1),section(k,1));
          for (const sh of [-1,1]) tri(section(k,sh),section(k+1,sh),point(su*m,sv*m,sh*m));
        }
      }
    }
    const result = new Float32Array(data);
    models.set(key,result);
    return result;
  }

  let flight, bodies = [], pending;
  const clamp = (n,a,b) => Math.max(a,Math.min(n,b));
  function stage(phase) {
    const el = byId('diceStage');
    if (!el?.dataset) return;
    if (phase) {
      el.dataset.phase = phase;
      el.dataset.roll = flight.pair.join(',');
    } else {
      delete el.dataset.phase;
      delete el.dataset.roll;
    }
  }

  function cancelFlight() {
    if (flight) {
      clearTimeout(flight.impact);
      clearTimeout(flight.reveal);
      flight.resolve();
    }
    pending = flight = null;
    bodies = [];
    stage(null);
  }

  function launch(pair,state,starting) {
    const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (motion || document.hidden) {
      if (typeof effect==='function') effect('dice_roll');
      return;
    }
    const models = pair.map(model);
    const vertices = new Float32Array(models[0].length+models[1].length);
    vertices.set(models[0]);
    vertices.set(models[1],models[0].length);
    flight = {pair,models,vertices,latest:state,start:performance.now()/1000};
    stage('falling');
    pending = new Promise(resolve=>{
      flight.resolve = resolve;
      flight.impact = setTimeout(()=>{
        if (typeof effect==='function') effect('dice_roll');
      },420);
      flight.reveal = setTimeout(()=>{
        showRoll(pair);
        journal(flight.latest,starting);
        pending = null;
        resolve();
      },pair[0]+pair[1]===7 ? 1800 : 1400);
    });
  }

  // Aim at an open patch near the visible map centre. Freeze the path in world
  // coordinates on the first frame so that an orbit never drags the dice.
  function plan() {
    const {sx,sy,pitch,yaw,panX,panY,viewport:v} = cam;
    const board = byId('board'), w = board?.clientWidth, h = board?.clientHeight;
    const dx = v && w ? ((v.right+v.left)/w-1)*sx : 0;
    const dz = v && h ? ((v.top+v.bottom)/h-1)*sy : 0;
    const scale = v && w && h ? Math.min((v.right-v.left)*sx/w,(v.bottom-v.top)*sy/h) : Math.min(sx,sy);
    const r = clamp(.123*scale,.19,.59);
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const ax = dx-panX, az = (dz+panY+(.22+r)*Math.cos(pitch))/Math.sin(pitch);
    const x0 = ax*c-az*s, z0 = ax*s+az*c;
    // Stay on the island even when the camera is focused on a port.
    const limit = Math.min(1,Math.max(1,3.65-1.95*r)/(Math.hypot(x0,z0)||1));
    function surface(x,z) {
      let bottom = Infinity, floor = -.1;
      for (let u=-2;u<=2;u++) for (let v=-2;v<=2;v++) {
        const y = terrainHeight(x+r*u*.48,z+r*v*.48);
        floor = Math.max(floor,y);
        bottom = Math.min(bottom,y);
      }
      return {floor,rough:floor-bottom};
    }
    return flight.pair.map((value,i)=>{
      const side = i ? 1 : -1;
      let best = Infinity, target;
      for (const offset of [0,.25,.5]) for (const depth of [0,.4,-.4,.8,-.8,1.2,-1.2]) {
        const across = side*r*(1.84+offset), along = r*(side*.3+depth);
        const x = x0*limit+c*across-s*along, z = z0*limit+s*across+c*along;
        const {floor,rough} = surface(x,z);
        const score = rough+.12*(Math.abs(depth)+offset)+(floor<.045 ? 2 : 0);
        if (score<best) {
          best = score;
          target = {x,z,floor:Math.max(.02,floor)};
        }
      }
      const path = [];
      for (let k=0;k<=12;k++) {
        const d = k/12;
        const x = target.x+r*d*(c*side*1.6-s*4.7);
        const z = target.z+r*d*(s*side*1.6+c*4.7);
        const floor = k ? Math.max(.02,surface(x,z).floor) : target.floor;
        path.push({x,z,floor});
      }
      // Spawn just beyond the upper edge of the orthographic frustum.
      // At near-vertical pitch a literal overhead drop would need to start
      // above the depth range, so give it a down-screen component as well.
      const p = path[12], sn = Math.sin(pitch), cs = Math.cos(pitch);
      const rise = sy-panY+(c*p.z-s*p.x)*sn+1.9*r-(p.floor+r)*cs;
      const drop = Math.min(32,rise/cs);
      const depth = Math.max(0,(rise-drop*cs)/sn);
      return {path,r,yaw,side,value,drop,depth};
    });
  }

  // Vertical flight under constant gravity. Every impact retains a fraction
  // of vertical speed, and sliding friction brakes the remaining travel.
  function pose({path,r,yaw,side,value,drop,depth},elapsed,i,src,dest,offset) {
    const t = Math.max(0,elapsed-i*.061);
    const gravity = 89*r;
    const impact = .42, restitution = .425;
    let height = .5*gravity*(impact*impact-t*t);
    const falling = Math.max(0,1-t/impact);
    height += falling*Math.max(0,drop-.5*gravity*impact*impact);
    if (t>=impact) {
      let dt = t-impact, velocity = gravity*impact*restitution;
      while (velocity>.025 && dt>2*velocity/gravity) {
        dt -= 2*velocity/gravity;
        velocity *= restitution;
      }
      height = Math.max(0,dt*(velocity-.5*gravity*dt));
    }
    const remaining = Math.max(0,1-t/1.12);
    const travel = 12*remaining*remaining;
    const a = Math.min(11,Math.floor(travel)), f = travel-a;
    const mix = key => path[a][key]+(path[a+1][key]-path[a][key])*f;
    const x = mix('x')+depth*falling*Math.sin(yaw), z = mix('z')-depth*falling*Math.cos(yaw);
    const shrink = clamp((elapsed-2.2)/.3,0,1);
    r *= 1-shrink*shrink*(3-2*shrink);
    // Initial orientation is chosen backwards from the authoritative top face.
    const spin = (i ? 9.8 : 11.6)*remaining**1.7;
    const tilt = side*(i ? 6.6 : 4.8)*remaining**2;
    const heading = -yaw+side*(.19+value*.023+3.6*remaining**2);
    const ca=Math.cos(spin),sa=Math.sin(spin),cb=Math.cos(tilt),sb=Math.sin(tilt);
    const cc=Math.cos(heading),sc=Math.sin(heading);
    const xx=cc*cb+sc*sa*sb, xy=sc*sa*cb-cc*sb, xz=sc*ca;
    const yx=ca*sb, yy=ca*cb, yz=-sa;
    const zx=cc*sa*sb-sc*cb, zy=cc*sa*cb+sc*sb, zz=cc*ca;
    // The actual lowest transformed vertex is the contact point as a die rolls
    // from corner to edge to face. This also keeps the pips above the ground.
    let low = Infinity;
    for (let k=0;k<src.length;k+=10) {
      const u=src[k]*r, v=src[k+1]*r, w=src[k+2]*r, j=offset+k;
      dest[j] = x+xx*u+xy*v+xz*w;
      dest[j+1] = yx*u+yy*v+yz*w;
      dest[j+2] = z+zx*u+zy*v+zz*w;
      low = Math.min(low,dest[j+1]);
    }
    const y = mix('floor')+height-low;
    for (let k=offset+1;k<offset+src.length;k+=10) dest[k] += y;
    return {x,y,z,r,value};
  }

  function mesh(time) {
    if (!flight) return null;
    const t = Math.max(0,time-flight.start);
    if (t>=2.5-1e-6) {
      bodies = [];
      stage(null);
      if (!pending) flight = null;
      return null;
    }
    if (t>=1.181 && !flight.settled) {
      flight.settled = true;
      stage('settled');
    }
    flight.paths ??= plan();
    const {models,vertices} = flight;
    bodies = flight.paths.map((p,i)=>pose(p,t,i,models[i],vertices,i ? models[0].length : 0));
    return vertices;
  }

  function update(state) {
    const key = [state.round, state.primary ?? state.turn].join('/');
    const sameRoom = room === state.code && room !== undefined;
    const starting = !sameRoom || key !== turn;
    const pair = state.dice;
    const result = pair ? pair.join('/') : '';
    // A HUD repaint can still refer to the pre-roll state while the caller
    // awaits the throw. Only an actual turn or room change may interrupt it.
    if (pending && !starting) {
      if (result === roll) flight.latest = state;
      return pending;
    }
    if (starting || result !== roll) {
      const animate = !!pair && sameRoom && (starting || !roll);
      cancelFlight();
      room = state.code;
      turn = key;
      roll = result;
      if (animate) launch(pair,state,starting);
      if (pending) showRoll(null);
      else showRoll(pair);
    }
    if (pending) return pending;
    journal(state,starting);
    return null;
  }

  function journal(state,starting=false) {
    const setup = state.phase === 'found' || state.phase === 'foundTrail';
    const current = byId('transcript'), previous = byId('previousTurn'), details = byId('lastTurn');
    const history = state.previousTurn || [];
    byId('turnLabel').textContent = state.phase === 'lobby' ? 'Room activity' : setup ? 'Founding' : 'This turn';
    byId('turnPhase').textContent = phases[state.phase] || '';
    current.setAttribute('aria-labelledby','turnLabel');
    previous.setAttribute('aria-label','Previous turn');
    current.tabIndex = previous.tabIndex = 0;
    details.hidden = !history.length;
    if (starting) details.open = false;
    const events = state.transcript?.length ? state.transcript : ['Waiting for the next action.'];
    logEntries(current, events, starting, true);
    logEntries(previous, history, starting, false);
  }

  function reset() {
    room = turn = roll = undefined;
    cancelFlight();
    showRoll(null);
    byId('transcript').replaceChildren();
    byId('previousTurn').replaceChildren();
    byId('lastTurn').open = false;
    byId('lastTurn').hidden = true;
  }
  return {update, reset, mesh, active:()=>!!flight, bodies:()=>bodies};
})();
