// Shared orthographic projection for the island mesh and interactive DOM layers.
window.TideCamera = (() => {
  const active = new WeakMap();
  const clamp = (v,min,max) => Math.max(min, Math.min(max,v));
  function create(board,onChange) {
    active.get(board)?.dispose();
    const controller = new AbortController(), touches = new Map();
    const listen = (target,type,fn,opts) =>
      target?.addEventListener?.(type,fn,{signal:controller.signal,...opts});
    const cam = {
      reset,resize,project,dispose,roam:null,enterRoam,exitRoam,jump,roamSpawn,avoidSpawnOverlap,canStand,worldChanged,combatChanged,
      get moving() {return !!frame;}
    };
    active.set(board,cam);
    const initial = {cursor:board.style.cursor,touchAction:board.style.touchAction,userSelect:board.style.userSelect};
    const tabIndex = board.getAttribute('tabindex');
    board.tabIndex = 0;
    Object.assign(board.style,{cursor:'grab',touchAction:'none',userSelect:'none'});
    let W = 1, H = 1, radius = 5.15, frame = 0, dragged = false;
    // World-space focus keeps the inspected site stationary during orbit and resize.
    let focusX, focusZ;
    const doc = board.ownerDocument, game = doc?.getElementById('game');
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    let automaticPitch = true, target, tween;
    const edges = ['left','top','right','bottom'];
    // Roaming has its own pose. Strategy focus, zoom and rotation stay untouched.
    const held = new Set();
    let heading, elevation, previousTick, locked = false, touchEntry = false, lockSerial = 0;
    const eyeHeight = .0825, walkSpeed = .17, runSpeed = .88;
    const body = {x:0,z:0,ground:0,height:0,vertical:0,phase:0};
    // Match the rendered height atlas. Cache the solid columns lazily:
    // most moves revisit the same texels, even at sprint speed.
    const clearanceRadius=.034, stepHeight=.032;
    const stature=slide=>eyeHeight+.013-.0365*slide;
    const roofs=new Map(), candidate={ceiling:Infinity};
    const footRing = Array.from({length:8},(_,i)=>[
      clearanceRadius*Math.cos(i*Math.PI/4),clearanceRadius*Math.sin(i*Math.PI/4)
    ]);
    let resolution=512, halfSpan=6, cellSize=2*halfSpan/resolution, solids;
    function surface(x,z) {
      return typeof walkSurface==='function' ? walkSurface(x,z) : groundHeight(x,z);
    }
    function column(i,j) {
      const index=j*resolution+i;
      let top=solids[index];
      if (!Number.isNaN(top)) return top;
      const x=(i+.5)*cellSize-halfSpan, z=(j+.5)*cellSize-halfSpan;
      if (typeof collisionHeight==='function') {
        // Dedicated solid geometry excludes grass, grain and raised road decks.
        top=collisionHeight(x,z);
        if (top<groundHeight(x,z)+.012) top=-Infinity;
      } else {
        top=terrainHeight(x,z);
        if (top<groundHeight(x,z)+.078 || top<surface(x,z)+.065) top=-Infinity;
      }
      const roof=typeof overheadAt==='function' ? overheadAt(x,z) : null;
      if (roof) roofs.set(index,roof);
      solids[index]=top;
      return top;
    }
    function support(x,z,clearance,slide=0,feet=-Infinity,probe=null) {
      const floor=surface(x,z);
      if (floor<=-.18) return -Infinity;
      const limit=clearance??floor+stepHeight;
      let ceiling=Infinity;
      for (let i=0;i<footRing.length;i++) {
        const deck=surface(x+footRing[i][0],z+footRing[i][1]);
        if (deck<=-.18 || Math.abs(deck-floor)>=.11) return -Infinity;
      }
      if (!solids) solids=new Float32Array(resolution*resolution).fill(NaN);
      // Test each relief cell touching the player's disk, including thin posts
      // which can pass between the radial probes used for steep ground.
      const r=clearanceRadius, size=cellSize;
      const left=Math.max(0,Math.floor((x+halfSpan-r)/size));
      const right=Math.min(resolution-1,Math.floor((x+halfSpan+r)/size));
      const first=Math.max(0,Math.floor((z+halfSpan-r)/size));
      const last=Math.min(resolution-1,Math.floor((z+halfSpan+r)/size));
      let top=floor;
      for (let j=first;j<=last;j++) {
        const dz=Math.max(0,Math.abs((j+.5)*size-halfSpan-z)-size*.5);
        for (let i=left;i<=right;i++) {
          const dx=Math.max(0,Math.abs((i+.5)*size-halfSpan-x)-size*.5);
          if (dx*dx+dz*dz>r*r) continue;
          const obstacle=column(i,j);
          if (obstacle>limit) return -Infinity;
          const roof=roofs.get(j*resolution+i);
          if (roof) {
            if (roof.top<=limit) top=Math.max(top,roof.top);
            else ceiling=Math.min(ceiling,roof.low);
          }
          if (obstacle>top) top=obstacle;
        }
      }
      if (Math.max(top,feet)+stature(slide)>ceiling+1e-7) return -Infinity;
      if (probe) probe.ceiling=ceiling;
      return top;
    }
    function spaceForPlayer(x,z,people,allowExit=false) {
      for (let i=0;i<people.length;i++) {
        const p=people[i];
        if (p.fall>.62) continue;
        const dist2=(p[0]-x)**2+(p[2]-z)**2;
        if (dist2>=(p[3]+.04)**2) continue;
        // A route can change while standing still. Allow a step out of an
        // overlap, without allowing movement through the other player.
        if (!allowExit || dist2<=(p[0]-body.x)**2+(p[2]-body.z)**2) return false;
      }
      return true;
    }
    function landingSurface(x,z,people,objects,priorFeet) {
      // Only the grounded foot may step onto a shallow lip. An airborne
      // player can land on objects crossed during this physics substep.
      const limit=body.grounded ? body.feet+stepHeight : Math.max(body.feet,priorFeet);
      let floor=support(x,z,limit,body.slide,body.feet,candidate);
      if (floor===-Infinity) return floor;
      let riding=false;
      for (let i=0;i<people.length+objects.length;i++) {
        const person=i<people.length;
        const p=person ? people[i] : objects[i-people.length];
        if (person && p.fall>.62) continue;
        const px=person?p[0]:p.x, pz=person?p[2]:p.z;
        const r=(person?p[3]:p.r)+.04;
        const d=(px-x)**2+(pz-z)**2;
        if (d>=r*r) continue;
        const low=person?p[1]:p.low, top=person?low+.10:p.top;
        if (low>=Math.max(floor,body.feet)+stature(body.slide)) {
          candidate.ceiling=Math.min(candidate.ceiling,low);
          continue;
        }
        if (limit>=top) {
          if (top>floor) {floor=top;riding=true;}
        } else if (d<=(px-body.x)**2+(pz-body.z)**2) return -Infinity;
      }
      if (Math.max(floor,body.feet)+stature(body.slide)>candidate.ceiling+1e-7) return -Infinity;
      body.ceiling=candidate.ceiling;
      body.riding=riding;
      return floor;
    }
    function worldChanged(size=512,halfExtent=6) {
      roofs.clear();
      if (size!==resolution||halfExtent!==halfSpan) {
        resolution=size;
        halfSpan=halfExtent;
        cellSize=2*halfSpan/size;
        solids=null;
      } else solids?.fill(NaN);
      if (!cam.roam) return;
      const people=nearbyPeople();
      const floor=support(body.x,body.z,body.feet+stepHeight,body.slide,body.feet,body);
      if (floor!==-Infinity && spaceForPlayer(body.x,body.z,people)) {
        body.ground=floor;
        if (body.grounded || body.feet<floor) body.height=body.feet=floor;
        pose();
        return;
      }
      // A live build or robber move can occupy the player's current position.
      // Find the nearest clear patch while preserving the direction of view.
      for (let distance=.025;distance<1;distance+=.025) {
        const count=Math.ceil(2*Math.PI*distance/.035);
        for (let n=0;n<count;n++) {
          const angle=heading+2*Math.PI*n/count;
          const x=body.x-Math.sin(angle)*distance,z=body.z+Math.cos(angle)*distance;
          if (!canStand(x,z) || !spaceForPlayer(x,z,people)) continue;
          const y=support(x,z,undefined,0,-Infinity,body);
          Object.assign(body,{x,z,feet:y,ground:y,height:y,lift:0,grounded:true,landing:0});
          stopWalking();
          return;
        }
      }
      exitRoam();
    }
    function canStand(x,z,slide=0) {return support(x,z,undefined,slide)>-Infinity;}
    const peerClear=(x,z,peers)=>!peers.some(p=>Math.hypot(p.x-x,p.z-z)<.14);
    let awaitingPeers=false;
    function roamSpawn(peers=window.TidePresence?.peers?.() ?? []) {
      // Preserve the server's seat order. Pick adjacent approaches at the
      // first clear trail so simultaneous arrivals start near one another.
      let skip=typeof state==='undefined'?0:Math.max(0,state?.players?.findIndex(p=>p.id==='me')??0);
      const spots=[];
      let first;
      function consider(x,z,heading) {
        if (spots.some(p=>Math.hypot(p.x-x,p.z-z)<.14)) return;
        const point={x,z,heading};
        spots.push(point);
        const chosen=skip--<=0;
        if (!peerClear(x,z,peers)) return;
        first??=point;
        if (chosen) return point;
      }
      const trail=[0,.075,.15,.22,.28];
      const offsets=[[0,0],[-.205,0],[.205,0],[0,.195],[-.205,.195],[.205,.195]];
      for (const radius of [1.36,1.08,1.8,.65,2.3]) {
        for (let i=0;i<44;i++) {
          const a = (i%2 ? -1 : 1)*.15*Math.ceil(i/2);
          const s=Math.sin(a), c=Math.cos(a);
          for (const [side,back] of offsets) {
            const x=-s*(radius+back)+c*side,z=c*(radius+back)+s*side;
            const heading=a-Math.atan2(side,radius+back);
            const dx=Math.sin(heading),dz=-Math.cos(heading);
            if (!trail.every(t=>canStand(x+dx*t,z+dz*t))) {
              if (!side && !back) break;
              continue;
            }
            const spot=consider(x,z,heading);
            if (spot) return spot;
          }
        }
      }
      // Include all seats in the wider search on crowded islands.
      for (let radius=0;radius<4;radius+=.14) {
        const count=Math.max(1,Math.ceil(2*Math.PI*radius/.14));
        for (let i=0;i<count;i++) {
          const a=2*Math.PI*i/count, x=-Math.sin(a)*radius, z=Math.cos(a)*radius;
          if (!canStand(x,z)) continue;
          const spot=consider(x,z,a);
          if (spot) return spot;
        }
      }
      return first??null;
    }
    function avoidSpawnOverlap(peers) {
      // The first network reply may arrive after entry. Reposition at most
      // once and only while the local player has not started moving.
      if (!cam.roam || !awaitingPeers || !peers?.length) return;
      awaitingPeers=false;
      if (peerClear(body.x,body.z,peers)) return;
      const spot=roamSpawn(peers);
      if (!spot) return;
      const floor=support(spot.x,spot.z,undefined,0,-Infinity,body);
      Object.assign(body,{x:spot.x,z:spot.z,ground:floor,height:floor,feet:floor});
      pose();
      requestDraw();
    }
    function nearbyPeople() {
      return typeof tidePlayerShadows==='function' ? tidePlayerShadows() : [];
    }
    function stopWalking() {
      Object.assign(body,{vx:0,vz:0,gait:0,sprint:0,vertical:0,moveForward:0,moveRight:0,slideAge:0,sliding:false,riding:false});
      body.tucked=!!cam.roam && body.feet+stature(0)>body.ceiling;
      body.slide=body.slideProgress=body.tucked?1:0;
      if (cam.roam) pose();
    }
    let fight={};
    function combatChanged() {
      if (cam.roam) requestDraw();
    }
    function punch() {
      if (!cam.roam || fight.fall>0 || textEntry(doc?.activeElement) || doc?.querySelector('dialog[open]')) return;
      window.TideCombat?.punch?.();
      combatChanged();
    }
    let solverActive=false, tiltTime;
    function resetSolver() {
      if (!solverActive) return;
      solverActive=false;
      tiltTime=undefined;
      window.TidePlayers?.localRagdoll?.(null,performance.now()/1000);
    }
    function pose() {
      const {x,z,ground,height,phase,gait,sprint,moveForward,moveRight}=body;
      const {punch=0,fall=0,hitX=0,hitZ=0}=fight;
      const s=Math.sin(heading), c=Math.cos(heading);
      const normalHeight=eyeHeight-.0365*body.slide;
      const motion=reduceMotion?.matches || fall>0 ? 0 : .5*gait*(1-body.slide);
      // Right heel lands at pi/2, left at 3pi/2. The head dips as each foot
      // plants and shifts sideways toward that leg during the stance.
      const sway=-Math.cos(phase)*motion*(.0035+.0007*sprint);
      const bob=(Math.cos(2*phase)-.16*Math.cos(4*phase))*motion*(.0029+.0011*sprint);
      const fov=Math.PI/5+(reduceMotion?.matches?0:sprint*.026);
      const p={
        base:[x,body.feet,z],grounded:body.grounded,jumpHeight:Math.max(0,body.feet-ground),
        verticalSpeed:body.lift,landing:body.landing,eye:[x+c*sway,height+normalHeight+bob,z+s*sway],
        punch,fall,hitX,hitZ,lookPitch:elevation,roll:0,ragdoll:null,
        tanHalfFov:Math.tan(fov),aspect:W/H,heading,pitch:elevation,
        slide:body.slide,sliding:body.sliding,crouching:!body.sliding && body.slide>0 && body.grounded,eyeHeight:normalHeight,
        gait,sprint,stridePhase:phase,moveForward,moveRight
      };
      if (fall>0 && window.TidePlayers?.localRagdoll) {
        solverActive=true;
        p.ragdoll=window.TidePlayers.localRagdoll(p,performance.now()/1000);
      } else resetSolver();
      if (p.ragdoll && !reduceMotion?.matches) {
        // The camera and visible limbs use the same solved joints. Combine
        // spine and neck directions to soften skull motion without a timer.
        const {head,chest,pelvis}=p.ragdoll;
        p.eye=head.slice();
        p.eyeHeight=head[1]-body.feet;
        const dx=head[0]-chest[0]+.55*(chest[0]-pelvis[0]);
        const dy=head[1]-chest[1]+.55*(chest[1]-pelvis[1]);
        const dz=head[2]-chest[2]+.55*(chest[2]-pelvis[2]);
        const side=c*dx+s*dz, back=c*dz-s*dx;
        // Keep a stable horizon even when a collision inverts the spine.
        const up=Math.max(.002,dy);
        p.pitch=clamp(elevation+.78*Math.atan2(back,Math.hypot(side,up)),-1.42,1.42);
        p.roll=clamp(.75*Math.atan2(side,up),-1.08,1.08);
        // Keep the eyes on the head but damp rapid flips of the horizon.
        const time=performance.now();
        if(tiltTime!==undefined && cam.roam?.ragdoll){
          const retain=Math.exp(-Math.max(0,time-tiltTime)/48);
          p.roll+=(cam.roam.roll-p.roll)*retain;
          p.pitch+=(cam.roam.pitch-p.pitch)*retain;
        }
        tiltTime=time;
      } else if (fall>0) {
        const reaction=reduceMotion?.matches?0:fall;
        p.pitch=elevation+(.18-elevation)*reaction;
        p.roll=.42*reaction*clamp(hitX*c+hitZ*s,-1,1);
        p.eyeHeight=normalHeight+(.023-normalHeight)*fall;
        p.eye[1]=height+p.eyeHeight;
      }
      const v=Math.sin(p.pitch), h=Math.cos(p.pitch), a=Math.cos(p.roll), b=Math.sin(p.roll);
      p.right=[c*a+s*v*b,-h*b,s*a-c*v*b];
      p.up=[-s*v*a+c*b,h*a,c*v*a+s*b];
      p.forward=[s*h,v,-c*h];
      cam.roam=p;
    }
    function look(dx,dy) {
      if (fight.fall>0) return;
      heading = (heading+dx)%(2*Math.PI);
      elevation = clamp(elevation+dy,-1.42,1.42);
      // Accumulate high-rate mouse input. Build one pose at display cadence.
      requestDraw();
    }
    const runButton=doc?.getElementById?.('touchRun');
    const stick=doc?.getElementById?.('stickBase')?.firstElementChild;
    function stickAt(x=0,y=0){
      if(!stick)return;
      const scale=27/Math.max(46,Math.hypot(x,y));
      stick.style.transform='translate('+x*scale+'px,'+y*scale+'px)';
    }
    function clearInput() {
      stickAt();
      runButton?.setAttribute('aria-pressed','false');
      held.clear();
      stopWalking();
      previousTick = null;
      for (const id of touches.keys()) {
        if (board.hasPointerCapture(id)) board.releasePointerCapture(id);
      }
      touches.clear();
      board.style.cursor = cam.roam ? 'crosshair' : 'grab';
    }
    function notifyRoam() {
      game?.classList.toggle('roaming',!!cam.roam);
      game?.dispatchEvent(new Event('roamchange'));
      requestDraw();
    }
    function lockFailed() {
      if (!cam.roam || touchEntry || locked) return;
      exitRoam();
      game?.dispatchEvent(new Event('roamlockerror'));
    }
    function jump() {
      if (!cam.roam || !body.grounded || fight.fall>0 || body.feet+stature(0)+.003>body.ceiling) return;
      awaitingPeers=false;
      body.grounded=false;
      body.sliding=false;
      body.lift=1.17;
      body.landing=0;
      pose();
      requestDraw();
    }
    function enterRoam(input) {
      if (cam.roam) return;
      fight={};
      touchEntry=input==='touch';
      const peers=window.TidePresence?.peers?.() ?? [];
      const spawn=roamSpawn(peers);
      awaitingPeers=!peers.length;
      if (!spawn) return;
      heading = spawn.heading;
      elevation = -.115;
      const floor = support(spawn.x,spawn.z,undefined,0,-Infinity,body);
      Object.assign(body,{x:spawn.x,z:spawn.z,ground:floor,height:floor,phase:0,
        feet:floor,lift:0,grounded:true,landing:0});
      clearInput();
      pose();
      board.style.cursor = 'crosshair';
      tween = null;
      notifyRoam();
      board.focus({preventScroll:true});
      if (!touchEntry) {
        const current=++lockSerial;
        try {
          board.requestPointerLock()?.catch(()=>{if (lockSerial===current) lockFailed();});
        } catch {lockFailed();}
      }
    }
    function exitRoam() {
      if (!cam.roam) return;
      awaitingPeers=false;
      resetSolver();
      lockSerial++;
      cam.roam = null;
      locked = false;
      if (doc?.pointerLockElement===board) doc.exitPointerLock();
      clearInput();
      notifyRoam();
      target = cam.viewport = measure();
      update(false);
    }
    function startSlide() {
      if (!body.grounded || body.sliding || body.slide>.05) return;
      const speed=Math.hypot(body.vx,body.vz);
      if (!(held.has('ShiftLeft')||held.has('ShiftRight')) || speed<=walkSpeed) return;
      body.sliding=true;
      body.slideAge=0;
      // Push off in the current travel direction. Turning the camera alone
      // never redirects the slide, and repeated taps cannot compound speed.
      const push=Math.min(1.04,speed*1.1+.115)/speed;
      body.vx*=push;
      body.vz*=push;
      requestDraw();
    }
    // Capture each thumb separately, without moving keyboard focus off the board.
    const lowButton=doc?.getElementById?.('touchLow');
    for(const [button,fn] of [
      [runButton,()=>{
        if(held.has('ShiftLeft'))held.delete('ShiftLeft');else held.add('ShiftLeft');
        runButton.setAttribute('aria-pressed',String(held.has('ShiftLeft')));
      }],
      [lowButton,()=>{startSlide();held.add('KeyC')}],
      [doc?.getElementById?.('touchJump'),jump],
      [doc?.getElementById?.('touchHit'),punch]
    ]){
      listen(button,'pointerdown',e=>{
        if(!touchEntry||!cam.roam)return;
        e.preventDefault();
        button.setPointerCapture(e.pointerId);
        fn();requestDraw();
      });
    }
    for(const event of ['pointerup','pointercancel','lostpointercapture']){
      listen(lowButton,event,()=>{if(held.delete('KeyC'))requestDraw()});
    }
    function advanceSlide(dt) {
      if (body.sliding) {
        body.slideAge+=dt;
        if (!body.grounded || body.slideAge>=.76 || Math.hypot(body.vx,body.vz)<.045 ||
          !held.has('KeyC')) body.sliding=false;
      }
      // The existing network posture blends from standing to crouching
      // (.6 progress, .648 after easing) and finally to a heel-led slide.
      const target=body.sliding?1:held.has('KeyC') && body.grounded && !fight.fall ? .6 : 0;
      const advance=clamp(target-body.slideProgress,-dt/(body.grounded?.21:.15),dt/(body.sliding?.16:.27));
      const t=clamp(body.slideProgress+advance,0,1), blend=t*t*(3-2*t);
      // Stay tucked after releasing C until the head and shoulders fit.
      body.tucked=advance<0 && body.feet+stature(blend)>body.ceiling;
      if (!body.tucked) {body.slideProgress=t;body.slide=blend;}
    }
    function steerSlide(dt,goalX,goalZ) {
      // Steer gently without cancelling the incoming momentum.
      const x=body.vx,z=body.vz;
      const turn=goalX||goalZ ? clamp(Math.atan2(x*goalZ-z*goalX,x*goalX+z*goalZ),-dt*1.65,dt*1.65) : 0;
      const drag=Math.exp(-1.5*dt);
      body.vx=(x*Math.cos(turn)-z*Math.sin(turn))*drag;
      body.vz=(x*Math.sin(turn)+z*Math.cos(turn))*drag;
    }
    const activeKeys = /^(Key[WASD]|ShiftLeft|ShiftRight|Arrow(Left|Right|Up|Down))$/;
    function keyCode(e) {
      if (e.code) return e.code;
      if (e.key===' ') return 'Space';
      if (e.key==='Shift') return 'ShiftLeft';
      return /^[wasdcf]$/i.test(e.key) ? 'Key'+e.key.toUpperCase() : e.key;
    }
    const textEntry=element=>element?.closest?.('input,select,textarea,[contenteditable],[role="textbox"],#roomChat');
    function roamKey(e) {
      if (!cam.roam || e.altKey || e.ctrlKey || e.metaKey ||
          e.defaultPrevented || e.isComposing || textEntry(e.target) || textEntry(doc?.activeElement) ||
          doc?.querySelector('dialog[open]')) return;
      const code = keyCode(e);
      if (code==='Escape') exitRoam();
      else if (fight.fall>0) {
        if (/^Key[WASD]$/.test(code)) held.add(code);
        if (!activeKeys.test(code) && !['KeyC','KeyF','Space'].includes(code)) return;
      } else if (code==='KeyF') {
        if (!e.repeat) punch();
      } else if (code==='KeyC') {
        if (!held.has(code) && !e.repeat) startSlide();
        held.add(code);
        requestDraw();
      } else if (code==='Space' && !e.target?.closest?.('button,summary')) {
        if (!e.repeat && !held.has(code)) jump();
        held.add(code);
      } else if (activeKeys.test(code) && !e.target?.closest?.('summary')) {
        held.add(code);
        requestDraw();
      } else return;
      e.preventDefault();
      e.stopPropagation();
    }
    function walkTick(now) {
      const wasDown=fight.fall>0;
      fight=window.TideCombat?.local?.()??{};
      const down=fight.fall>0;
      if (!wasDown && down) {
        // The normal swept footprint carries the whole skeleton. Preserve
        // held steering keys and a little incoming momentum through impact.
        awaitingPeers=false;
        body.sliding=false;
        body.gait=body.sprint=0;
        body.vx=body.vx*.18+fight.hitX*.55;
        body.vz=body.vz*.18+fight.hitZ*.55;
        body.lift=Math.max(.73,body.lift*.65);
        body.grounded=false;
      }
      if (fight.active) requestDraw();
      const dt = previousTick===null ? 1/60 : clamp((now-previousTick)*.001,0,.075);
      previousTick = now;
      const axis = (a,b)=>Number(held.has(a))-Number(held.has(b));
      const yaw = axis('ArrowRight','ArrowLeft'), pitch = axis('ArrowUp','ArrowDown');
      if (yaw || pitch) look(2*dt*yaw,1.6*dt*pitch);
      let forward = axis('KeyW','KeyS'), side = axis('KeyD','KeyA');
      for (const p of touches.values()) if (p.moveStick) {
        forward += (p.originY-p.y)/46;
        side += (p.x-p.originX)/46;
      }
      if (forward || side) awaitingPeers=false;
      advanceSlide(dt);
      if (!down && !forward && !side && (!body.slide || body.tucked) && !body.sliding && !body.riding && !body.vx && !body.vz && !body.gait && !body.sprint &&
          body.grounded && !body.landing && Math.abs(body.height-body.ground)<=.00004 &&
          Math.abs(body.vertical)<=.001) {
        if (!yaw && !pitch) previousTick=null;
        pose();
        return;
      }
      const sprint = held.has('ShiftLeft') || held.has('ShiftRight');
      const crouching=held.has('KeyC') && body.grounded && !body.sliding;
      const speed = (crouching ? walkSpeed*.58 : body.tucked ? (sprint ? .34 : walkSpeed*.8) : sprint ? runSpeed : walkSpeed)/Math.max(1,Math.hypot(forward,side));
      const s=Math.sin(heading), c=Math.cos(heading);
      const people = nearbyPeople();
      const objects=typeof movingObstacles==='function' ? movingObstacles() : [];
      // World-space velocity preserves momentum through a turn in midair.
      const goalX=(s*forward+c*side)*speed, goalZ=(s*side-c*forward)*speed;
      function ease(value,goal,rate) {
        const next=goal+(value-goal)*Math.exp(-rate*dt);
        return Math.abs(next-goal)<.001 ? goal : next;
      }
      function drive(value,goal) {
        return ease(value,goal,value*goal<=0 && value!==0 ? 36 : 16);
      }
      const ox=body.x, oz=body.z;
      const steps=Math.max(1,Math.ceil(dt*120-1e-7)), h=dt/steps;
      body.landing=Math.max(0,body.landing-dt/.17);
      const priorX=body.vx, priorZ=body.vz;
      if (down) {
        const norm=Math.max(1,Math.hypot(forward,side));
        body.moveForward=forward/norm;
        body.moveRight=side/norm;
        // Air control curves the flight. On ground the same effort becomes
        // a short scoot, with enough friction to settle when released.
        const drag=body.grounded?11:1.15, decay=Math.exp(-drag*dt);
        const gain=(1-decay)*(body.grounded?.105:.62);
        body.vx=priorX*decay+gain*(s*body.moveForward+c*body.moveRight);
        body.vz=priorZ*decay+gain*(s*body.moveRight-c*body.moveForward);
      } else if (body.sliding) steerSlide(dt,goalX,goalZ);
      else if (body.grounded) {
        body.vx=drive(priorX,goalX);
        body.vz=drive(priorZ,goalZ);
      } else if (forward || side) {
        // Air steering is bounded, so a turn cannot erase the takeoff impulse.
        const ax=goalX-priorX, az=goalZ-priorZ;
        const steering=Math.min(1,dt*1.45/Math.max(.001,Math.hypot(ax,az)));
        body.vx+=ax*steering;
        body.vz+=az*steering;
      }
      const dx=h*(priorX+body.vx)/2,dz=h*(priorZ+body.vz)/2;
      // Resolve the footprint in short segments, sliding along tall obstacles
      // and allowing a vault only when the soles clear the entire obstacle.
      for (let i=0;i<steps;i++) {
        const priorFeet=body.feet;
        if (!body.grounded) {
          body.feet+=h*(body.lift-1.8*h);
          body.lift-=3.6*h;
          // Stop ascent at the underside rather than snapping onto its roof.
          if (body.feet+stature(body.slide)>body.ceiling) {
            body.feet=body.ceiling-stature(body.slide);
            body.lift=Math.min(0,body.lift);
          }
        }
        // The accepted footprint already includes the ground height.
        // Reuse it for landing instead of traversing all nine samples twice.
        if (dx || dz) {
          const x=body.x+dx,z=body.z+dz;
          let floor=landingSurface(x,z,people,objects,priorFeet);
          if (floor!==-Infinity) {body.x=x;body.z=z;}
          else if (dx && dz) {
            floor=landingSurface(x,body.z,people,objects,priorFeet);
            if (floor!==-Infinity) {body.x=x;body.vz=0;}
            else {
              floor=landingSurface(body.x,z,people,objects,priorFeet);
              if (floor!==-Infinity) {body.z=z;body.vx=0;}
            }
          }
          if (floor!==-Infinity) body.ground=floor;
          else body.vx=body.vz=0;
        } else if (!body.grounded || body.riding) {
          const floor=landingSurface(body.x,body.z,people,objects,priorFeet);
          if (floor!==-Infinity) body.ground=floor;
        }
        if (body.grounded && body.feet>body.ground+stepHeight) body.grounded=false;
        if (body.grounded || (body.lift<=0 && body.feet<=body.ground+1e-7)) {
          if (!body.grounded) {
            body.landing=clamp(-body.lift/1.17,0,1);
            body.vertical=reduceMotion?.matches ? 0 : -.29*body.landing;
            body.height=body.ground;
          }
          body.feet=body.ground;
          body.lift=0;
          body.grounded=true;
        }
      }
      const mx=body.x-ox,mz=body.z-oz,distance=Math.hypot(mx,mz);
      const actual=dt ? distance/dt : 0;
      const runFraction=clamp((actual-walkSpeed)/(runSpeed-walkSpeed),0,1);
      if (!body.grounded || actual<.01) body.sliding=false;
      body.gait=ease(body.gait,!down && body.grounded && !body.sliding?clamp(actual/walkSpeed,0,1):0,20);
      body.sprint=ease(body.sprint,down?0:runFraction,11);
      if (!down && distance>1e-7) {
        body.moveForward=(s*mx-c*mz)/distance;
        body.moveRight=(c*mx+s*mz)/distance;
        if (body.grounded) body.phase=(body.phase+distance*2*Math.PI/(.172+.308*runFraction))%(2*Math.PI);
      } else if (!down && !body.gait) body.moveForward=body.moveRight=0;
      if (!body.grounded) {
        body.height=body.feet;
        body.vertical=0;
      } else {
        // Critically damp the eye on uneven ground and compress briefly on impact.
        const lag=body.height-body.ground, omega=36, decay=Math.exp(-omega*dt);
        const impulse=body.vertical+omega*lag;
        // Smooth the camera independently from the soles on small steps.
        body.height=Math.min(body.ceiling-stature(body.slide),
          body.ground+clamp((lag+impulse*dt)*decay,-stepHeight,stepHeight));
        body.vertical=(body.vertical-omega*impulse*dt)*decay;
      }
      pose();
      if (forward || side || body.sliding || (body.slide && !body.tucked && !(crouching && body.slideProgress===.6)) || body.riding || body.gait || body.sprint || body.vx || body.vz ||
          !body.grounded || body.landing || Math.abs(body.height-body.ground)>.00004 ||
          Math.abs(body.vertical)>.001) requestDraw();
      else if (!yaw && !pitch) previousTick=null;
    }
    function moveRoam(e,p,next) {
      const dx = next.x-p.x, dy = next.y-p.y;
      if (!dragged && Math.hypot(dx,dy)<3) return;
      dragged = true;
      if (!p.moveStick) {
        const gain = .006;
        look(dx*gain,-dy*gain);
      } else {stickAt(next.x-p.originX,next.y-p.originY);requestDraw()}
      Object.assign(p,next);
    }
    listen(window,'keydown',roamKey,{capture:true});
    listen(window,'keyup',e=>{
      const code=keyCode(e);
      if (held.delete(code) && code==='KeyC' && cam.roam) requestDraw();
    },{capture:true});
    listen(doc,'focusin',e=>{
      if (cam.roam && e.target!==board) clearInput();
    });
    listen(doc,'visibilitychange',()=>{if (doc.hidden) clearInput();});
    listen(doc,'pointerlockerror',lockFailed);
    listen(doc,'pointerlockchange',()=>{
      if (doc.pointerLockElement===board) {
        if (!cam.roam || touchEntry) doc.exitPointerLock();
        else locked = true;
      } else if (locked) exitRoam();
    });
    listen(doc,'mousedown',e=>{
      if (locked && cam.roam && e.button===0 && doc.pointerLockElement===board) {
        punch();
        e.preventDefault();
      }
    },{capture:true});
    listen(doc,'mousemove',e=>{
      if (locked && cam.roam) look(e.movementX*.0023,-e.movementY*.0023);
    });

    function measure() {
      const area = {left:0,top:0,right:W,bottom:H};
      if (!game) return area;
      const bounds = board.getBoundingClientRect();
      const x = bounds.left+board.clientLeft, y = bounds.top+board.clientTop;
      const header = doc.querySelector('header')?.getBoundingClientRect();
      const rail = game.classList.contains('hud-hidden') ? null : doc.querySelector('#game .side')?.getBoundingClientRect();
      const dock = game.classList.contains('dock-collapsed') ? null : doc.querySelector('#buildDock')?.getBoundingClientRect();
      const hand = doc.querySelector('#game .handPanel')?.getBoundingClientRect();
      if (header?.height && header.bottom>y) area.top = header.bottom-y+6;
      const bar=doc.getElementById?.('phoneBar')?.getBoundingClientRect?.();
      if(bar?.height){
        area.bottom=bar.top-y-6;
        if(hand?.height&&hand.height<=100&&!game.classList.contains('show-hand')&&doc.querySelector('#hand .th-card')){
          area.bottom=Math.min(area.bottom,hand.top-y);
        }
        return area;
      }
      if (rail?.width && rail.left<x+W) area.right = rail.left-x-6;
      if (dock?.width && area.right-(dock.right-x)>300) area.left=dock.right-x+6;
      if (hand?.height && hand.top<y+H) {
        // The artwork rises 16% above each untransformed hit box. Ignore hover/deal motion.
        const card = doc.querySelector('#hand .th-card')?.getBoundingClientRect();
        area.bottom = (card?.height ? card.top-card.height*.16 : hand.top)-y-6;
      }
      // Tiny devices may open a temporary panel over most of the board.
      // Keep the island usable behind it instead of fitting to an empty region.
      if (area.right<180) area.right = W;
      if (area.bottom-area.top<150) {area.top=0; area.bottom=H;}
      return area;
    }
    function requestDraw() {
      if (!frame) frame = requestAnimationFrame(redraw);
    }
    function redraw(now) {
      frame = 0;
      if (cam.roam) {walkTick(now);window.TideExploreAudio?.step(cam.roam)}
      if (tween) {
        const t = clamp((now-tween.start)/240,0,1);
        const eased = t*t*(3-2*t);
        const next = {};
        for (const edge of edges) next[edge] = tween.from[edge]+(target[edge]-tween.from[edge])*eased;
        cam.viewport = next;
        if (t<1) requestDraw();
        else tween = null;
        update(false);
      }
      onChange(now);
    }
    function reset(redraw = true) {
      exitRoam();
      automaticPitch = true;
      Object.assign(cam,{yaw:0,pitch:.87,zoom:1});
      focusX = focusZ = 0;
      update(redraw);
    }
    function resize(w,h,data) {
      if (!(w>0 && h>0)) return;
      const resized = w!==W || h!==H;
      W = w; H = h;
      if (cam.roam) {
        if (resized) cam.roam.aspect=W/H;
        return;
      }
      if (data?.vertices?.length) radius = .78 + Math.max(...data.vertices.map(v=>Math.hypot(v.x,v.y)));
      const next = measure();
      if (!target || resized || reduceMotion?.matches) {
        target = cam.viewport = next;
        tween = null;
      } else if (edges.some(edge=>Math.abs(target[edge]-next[edge])>.5)) {
        target = next;
        tween = {from:cam.viewport,start:performance.now()};
        requestDraw();
      }
      update(false);
    }
    function update(redraw = true) {
      const view = cam.viewport ?? {left:0,top:0,right:W,bottom:H};
      const width = Math.max(1,view.right-view.left-48);
      const height = Math.max(1,view.bottom-view.top-28);
      // Shallow the initial view on wide windows, preserving manual tilt across HUD changes.
      if (automaticPitch) cam.pitch = Math.asin(clamp(height/width,.63,doc?.body?.classList?.contains('compact-game') && H>W ? .94 : .81));
      const c = Math.cos(cam.yaw), s = Math.sin(cam.yaw), tilt = Math.sin(cam.pitch);
      const scale = cam.zoom*Math.min(width,height/tilt)/(2*radius);
      cam.sx = W / (2*scale);
      cam.sy = H / (2*scale);
      cam.panX = -(c*focusX+s*focusZ) + (view.left+view.right-W)/(2*scale);
      cam.panY = (c*focusZ-s*focusX)*tilt - (view.top+view.bottom-H)/(2*scale);
      if (redraw) requestDraw();
    }
    function project(x,z,y = 0) {
      const c = Math.cos(cam.yaw), s = Math.sin(cam.yaw);
      return [
        50+50*(c*x+s*z+cam.panX)/cam.sx,
        50-50*(y*Math.cos(cam.pitch)-(c*z-s*x)*Math.sin(cam.pitch)+cam.panY)/cam.sy
      ];
    }
    function ground(x,y) {
      const c = Math.cos(cam.yaw), s = Math.sin(cam.yaw);
      const a = (2*x/W-1)*cam.sx-cam.panX;
      const b = ((2*y/H-1)*cam.sy+cam.panY)/Math.sin(cam.pitch);
      return [a*c-b*s,a*s+b*c];
    }
    function orbit(yaw,pitch = 0) {
      if (pitch) automaticPitch = false;
      cam.yaw = (cam.yaw+yaw)%(2*Math.PI);
      cam.pitch = clamp(cam.pitch+pitch,.52,1.49);
      update();
    }
    function zoom(ratio) {
      cam.zoom = clamp(cam.zoom*ratio,.72,3.75);
      update();
    }
    // Hold the same ground point underneath the cursor or moving pinch midpoint.
    function transform(x,y,dx,dy,ratio = 1,angle = 0) {
      const [ax,az] = ground(x,y);
      zoom(ratio);
      orbit(angle);
      const [bx,bz] = ground(x+dx,y+dy);
      focusX += ax-bx; focusZ += az-bz;
      const limit = Math.max(1,Math.hypot(focusX,focusZ)/radius);
      focusX /= limit; focusZ /= limit;
      update();
    }
    const draggingRobber = () => typeof TidePlacement!=='undefined' && TidePlacement.dragPose?.();
    const excluded = e => draggingRobber() || e.target.closest('.tb-robber-handle,.boardTop,#ti-panel,#roomChat,input,select,textarea,a,[contenteditable]');
    function point(e) {
      const rect = board.getBoundingClientRect();
      return {x:e.clientX-rect.left-board.clientLeft,y:e.clientY-rect.top-board.clientTop};
    }
    function down(e) {
      if (excluded(e) || e.button>2) return;
      if (!touches.size) dragged = false;
      if (cam.roam) {
        if (fight.fall>0 || !touchEntry || e.pointerType!=='touch' || e.button!==0) return;
        const {x,y}=point(e);
        const moveStick = e.pointerType==='touch' && x<W/2;
        touches.set(e.pointerId,{x,y,originX:x,originY:y,moveStick});
        try { board.setPointerCapture(e.pointerId); } catch { /* window listeners remain active */ }
        board.focus({preventScroll:true});
        return;
      }
      touches.set(e.pointerId,{...point(e),pan:e.button!==0 || e.shiftKey});
      if (touches.size>1) dragged = true;
      if (!e.target.closest('button')) board.focus({preventScroll:true});
      if (e.button!==0) e.preventDefault();
    }
    function up(e) {
      if(cam.roam&&touches.get(e.pointerId)?.moveStick)stickAt();
      if (cam.roam && e.type==='pointercancel' && touches.get(e.pointerId)?.moveStick) stopWalking();
      if (touches.delete(e.pointerId) && !touches.size && !cam.roam) board.style.cursor = 'grab';
    }
    function move(e) {
      const p = touches.get(e.pointerId);
      if (!p || draggingRobber()) return;
      if (!e.buttons && e.pointerType==='mouse') return up(e);
      const next = point(e), dx = next.x-p.x, dy = next.y-p.y;
      if (cam.roam) return moveRoam(e,p,next);
      if (!dragged && Math.hypot(dx,dy)<(e.pointerType==='touch'?7:4)) return;
      dragged = true;
      board.style.cursor = 'grabbing';
      // Preserve native marker clicks by deferring pointer capture until a drag begins.
      if (board.isConnected && !board.hasPointerCapture(e.pointerId)) {
        try { board.setPointerCapture(e.pointerId); } catch { /* pointer already released */ }
      }
      if (touches.size===2) {
        const q = [...touches.values()].find(other=>other!==p);
        const x = p.x-q.x, y = p.y-q.y;
        const before = Math.hypot(x,y), after = Math.hypot(x+dx,y+dy);
        const stable = Math.min(before,after)>14;
        const angle = Math.atan2(y*dx-x*dy,x*(x+dx)+y*(y+dy));
        transform((p.x+q.x)/2,(p.y+q.y)/2,dx/2,dy/2,stable?after/before:1,stable?angle:0);
      } else if (touches.size===1) {
        if (p.pan || e.shiftKey) transform(p.x,p.y,dx,dy);
        else orbit(dx*Math.PI/Math.max(W,360),dy*1.65/Math.max(H,300));
      }
      Object.assign(p,next);
    }
    const turn = Math.PI/6;
    const controls = {
      rotateL:()=>orbit(-turn),rotateR:()=>orbit(turn),
      zoomIn:()=>zoom(1.24),zoomOut:()=>zoom(1/1.24),resetView:()=>reset()
    };
    for (const [id,fn] of Object.entries(controls)) listen(doc?.getElementById(id) ?? board.querySelector('#'+id),'click',fn);
    listen(board,'keydown',e=>{
      if (cam.roam || e.ctrlKey || e.metaKey || e.altKey || e.target!==board ||
          e.defaultPrevented || e.isComposing || textEntry(doc?.activeElement)) return;
      const arrow = {ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,1],ArrowDown:[0,-1]}[e.key];
      if (arrow) {
        const [x,y] = arrow;
        if (e.shiftKey) transform(W/2,H/2,x*36,-y*36);
        else orbit(x*turn/3,y*.08);
      } else if (e.key==='Home' || e.key==='0') reset();
      else if (e.key==='+' || e.key==='=') controls.zoomIn();
      else if (e.key==='-' || e.key==='_') controls.zoomOut();
      else return;
      e.preventDefault();
    });
    listen(board,'wheel',e=>{
      if (excluded(e) || !e.deltaY) return;
      e.preventDefault();
      if (cam.roam) return;
      const p = point(e), unit = e.deltaMode===1?16:e.deltaMode===2?H:1;
      transform(p.x,p.y,0,0,Math.exp(clamp(-e.deltaY*unit*.0017,-.5,.5)));
    },{passive:false});
    listen(board,'pointerdown',down,{capture:true});
    listen(window,'pointermove',move,{capture:true});
    listen(window,'pointerup',up,{capture:true});
    listen(window,'pointercancel',up,{capture:true});
    listen(window,'blur',()=>{
      if (cam.roam) return clearInput();
      if (touches.size) dragged = true;
      touches.clear();
      board.style.cursor = 'grab';
    });
    listen(board,'contextmenu',e=>{ if (!excluded(e)) e.preventDefault(); });
    listen(board,'click',e=>{
      if (cam.roam || (dragged && e.detail && !excluded(e))) {
        e.stopImmediatePropagation();
        e.preventDefault();
      }
    },{capture:true});
    function dispose() {
      exitRoam();
      controller.abort();
      touches.clear();
      if (frame) cancelAnimationFrame(frame);
      frame=0;
      Object.assign(board.style,initial);
      if (tabIndex===null) board.removeAttribute('tabindex');
      else board.setAttribute('tabindex',tabIndex);
      active.delete(board);
    }
    reset(false);
    resize(board.clientWidth,board.clientHeight);
    return cam;
  }
  return {create};
})();
