// The two render paths share a motion model. The static scene retains bind
// positions so weather changes never require a geometry or shadow-atlas rebuild.
// fx.y = -10 for a blade, -11 for a canopy, -12 for a sail. For plants fx.z
// is a spatial gust phase and fx.w is compliance at this height. For sails the
// same pair carries the original horizontal offset and the mill orientation.
const tideVegetationWGSL = `
fn vegetationMotion(point:vec3f, fx:vec4f, time:f32) -> vec3f {
  let wind = clamp(cam.weather.z,0.,1.);
  let phase = fx.z;
  if (fx.y == -12.) {
    let t = .83*time + .22*sin(.72*time) + wind*.16*sin(time);
    let dy = point.y-.315;
    let du = phase*(cos(t)-1.) - dy*sin(t);
    return vec3f(point.x+du*cos(fx.w),.315+phase*sin(t)+dy*cos(t),point.z+du*sin(fx.w));
  }
  let small = fx.y == -10.;
  let wave = sin(phase-2.65*time) + .47*sin(phase*1.87-3.94*time);
  let flutter = sin(phase*select(3.1,6.9,small)-6.15*time);
  let amount = fx.w*(.23+.77*wind);
  let bend = .38+.6*wave+.15*flutter;
  let crosswind = .31*bend + .21*sin(phase*.61+1.86*time);
  return point + vec3f(amount*bend,-amount*bend*bend*select(.046,.148,small),amount*crosswind);
}
`;
function vegetationMotion(x,y,z,tag,u,v,time,wind=.65) {
  const {sin,cos} = Math;
  if(tag===-12) {
    const t=.83*time+.22*sin(.72*time)+wind*.16*sin(time);
    const dy=y-.315, du=u*(cos(t)-1)-dy*sin(t);
    return [x+du*cos(v),.315+u*sin(t)+dy*cos(t),z+du*sin(v)];
  }
  const small=tag===-10;
  const wave=sin(u-2.65*time)+.47*sin(u*1.87-3.94*time);
  const flutter=sin(u*(small?6.9:3.1)-6.15*time);
  const amount=v*(.23+.77*wind);
  const bend=.38+.6*wave+.15*flutter;
  const crosswind=.31*bend+.21*sin(u*.61+1.86*time);
  return [x+amount*bend,y-amount*bend*bend*(small?.148:.046),z+amount*crosswind];
}

// Distance to the nearest reserved path, building platform or courier base.
// Taking the minimum in tile space protects all future construction sites,
// even before the game places a road or a settlement.
function plantingRoom(t,x,z) {
  const side=Math.sqrt(3)*.5;
  const dx=Math.abs(x-t.x),dz=Math.abs(z-t.y);
  const edge=side-Math.max(dx,.5*dx+side*dz);
  const corner=Math.min(Math.hypot(dx,1-dz),Math.hypot(side-dx,.5-dz));
  return Math.min(edge-.089,corner-.296,Math.hypot(x-t.x-.3,dz)-.190);
}

// Seeded miniature scenery. Work in tile-local X/Z and keep the centre and
// east access lane free so the number and robber remain legible at any yaw.
function terrainModels(t, index, board) {
  const rand = randomStream([board.variant, index, t.kind].join('/'));
  const {sin, cos, PI} = Math;
  const pick = palette => palette[Math.floor(rand() * palette.length)];
  const at = (a, r) => [t.x + r*cos(a), t.y + r*sin(a)];
  const earth = '#815332', pine = ['#245c46','#297153','#377f50','#1d5445'];
  const basalt = ['#606777','#848896','#aba99d'];
  const clay = ['#b95334','#d67b47','#f1aa66'];
  const mortar = '#f0e1bc';

  // A loft connects matching points on successive contours. Vertical cuts,
  // slanted ridges and uneven snowlines all use the same contour topology.
  function loft(rings, colors, tip) {
    const n = rings[0].length;
    for (let i=0; i<n; i++) {
      const j = (i+1)%n, light = .9+.11*rand();
      for (let k=1; k<rings.length; k++) {
        const a = rings[k-1], b = rings[k];
        quad(a[i], a[j], b[j], b[i], colors[k-1], light);
      }
      const top = rings[rings.length-1];
      tri(top[i], top[j], tip, colors[colors.length-1], light);
    }
  }
  function stone(x,z,r,h,c,y=.077) {
    const phase = rand()*6, ring = (s,b) => Array.from({length:5}, (_,i)=>{
      const a = phase+i*2*PI/5, w = r*s*(.79+rand()*.21);
      return [x+w*cos(a),y+h*(b+rand()*.1),z+w*sin(a)];
    });
    loft([ring(1,0),ring(.7,.7)], [c,c], [x+r*.2,y+h,z]);
  }
  function sway(start,x,z,short=false) {
    // Each stem samples the gust at the root. The upper sections bend
    // further, while the base remains planted in its furrow.
    const wave = x*6.1+z*3.8+.6*sin(z*8.7-x*3.2);
    for(let i=start;i<verts.length;i+=10){
      const h=Math.max(0,verts[i+1]-.103);
      verts[i+7]=short?-10:-11;
      verts[i+8]=wave;
      const room=plantingRoom(t,verts[i],verts[i+2]);
      verts[i+9]=Math.max(0,Math.min(room/1.67,short?Math.min(.033,h*h*3.4):h*h*.195));
    }
  }
  function tuft(x,z,s) {
    const first=verts.length;
    for(let i=0;i<5;i++){
      const b=i*2.4, h=(.028+.043*rand())*s;
      const point = (r,w,y) => [x+r*cos(b)-w*sin(b),y,z+r*sin(b)+w*cos(b)];
      const c=pick(['#97ae42','#588345','#87a547','#b5bd4c']);
      const a=point(h*.2,-.004,.081), m=point(h*.37,.004,.101+h*.63);
      const n=point(h*.37,-.004,.101+h*.63);
      quad(a,point(h*.2,.004,.081),m,n,c,.8);
      tri(m,n,point(h*.73,0,.101+h),c,1.14);
    }
    sway(first,x,z,true);
  }
  function fir(x,z,s) {
    prism(x,z,.024*s,.07,.225*s,'#64432b',4,.012*s);
    // The trunk is rooted. Only the raised crown bends above a walker.
    const first=verts.length;
    const color = pick(pine);
    for (let j=0;j<4;j++) {
      const b=.093+s*(.075+.066*j), r=(.12-.019*j)*s;
      const twist=j*.63+rand()*.28;
      const ring = Array.from({length:8},(_,i)=>{
        const a=i*PI/4+twist, w=r*(i%2?.62:.89+rand()*.11);
        return [x+w*cos(a),b+(i%2)*s*.032,z+w*sin(a)];
      });
      // Dark undersides keep the tiers solid when viewed from the ground.
      for(let i=0;i<8;i++) tri(ring[i],ring[(i+1)%8],[x,b+.019*s,z],color,.60);
      loft([ring], [j===3?'#679955':color], [x-.015*s,b+.166*s,z+.01*s]);
    }
    sway(first,x,z);
  }
  function crag(x,z,r,h,snow) {
    const angle = rand()*6, n = 11;
    const sides = Array.from({length:n},(_,i)=>{
      const a = angle+i*2*PI/n, w=r*(.71+rand()*.29);
      return [w*cos(a),w*sin(a),rand()];
    });
    const ring = (s,y,rough=0) => sides.map(([u,v,f])=>
      [x+u*s-r*y*.17,.064+h*(y+rough*f),z+v*s+r*y*.09]);
    if (snow) {
      loft([ring(1,0),ring(.69,.31,.21),ring(.36,.56,.28)],
           [basalt[0],pick(basalt),'#f4fafc'], [x-r*.19,.064+h,z+r*.12]);
    } else {
      loft([ring(1,0),ring(.89,.34,.065),ring(.7,.42,.06),ring(.66,.69,.05),
            ring(.51,.78,.05),ring(.47,.95,.04)],
           [clay[0],clay[2],clay[1],clay[2],clay[0],'#ef9953'], [x,.064+h,z]);
    }
  }
  function sheep(x,z,a) {
    grazingSheep(x,z,.101,a,.90+rand()*.1,rand()*100);
  }
  function mill(x,z,a) {
    const roof='#a4402d', slate='#54382b', chalk='#fff1cc';
    const local=(u,y,v)=>[x+u*cos(a)-v*sin(a),y,z+u*sin(a)+v*cos(a)];
    prism(x,z,.097,.078,.051,'#8f7d63',12,.094);
    prism(x,z,.091,.124,.224,mortar,12,.060);
    prism(x,z,.091,.125,.011,slate,12);
    prism(x,z,.076,.258,.013,earth,12);
    prism(x,z,.082,.341,.016,slate,12);
    prism(x,z,.087,.357,.048,roof,12,.043);
    prism(x,z,.047,.405,.041,'#c35336',12,.009);
    prism(x,z,.012,.445,.019,'#eeb64b',6,.003);
    // Recessed timber door and lintels, and four warm ladder windows.
    for(let j=0;j<4;j++){
      const b=a+j*PI/2;
      const pane=(u,y,r)=>[x+u*cos(b)-r*sin(b),y,z+u*sin(b)+r*cos(b)];
      const panel=(u,y,Y,c,offset)=>{
        const r=h=>.092-(h-.124)*.138+offset;
        quad(pane(-u,y,r(y)),pane(u,y,r(y)),pane(u,Y,r(Y)),pane(-u,Y,r(Y)),c);
      };
      if(!j){
        panel(.027,.108,.208,slate,.003);
        panel(.019,.112,.201,earth,.005);
        panel(.002,.112,.201,slate,.006);
        panel(.03,.201,.211,earth,.007);
      } else {
        panel(.018,.171,.225,slate,0);
        panel(.012,.18,.218,'#f1ae4a',.002);
        panel(.002,.18,.218,slate,.003);
        panel(.014,.198,.203,slate,.004);
      }
      if(j) {
        panel(.013,.28,.312,slate,0);
        panel(.008,.284,.307,'#ffc561',.002);
      }
    }
    const offset=rand()*PI/2;
    const hub=local(0,.315,.099);
    for(let i=0;i<4;i++){
      const b=offset+i*PI/2;
      const p=(r,v,depth=0)=>local(r*cos(b)-v*sin(b),.315+r*sin(b)+v*cos(b),.099+depth);
      const first=verts.length;
      // Boxed spars and a cambered sail face. Each lattice spar turns with
      // the same local rotor coordinates, including when the tower is yawed.
      for(const side of [-1,1]){
        quad(p(0,-.006,side*.005),p(.176,-.006,side*.005),
             p(.176,.006,side*.005),p(0,.006,side*.005),earth);
        quad(p(0,side*.006,-.005),p(.176,side*.006,-.005),
             p(.176,side*.006,.005),p(0,side*.006,.005),slate);
      }
      quad(p(.176,-.006,-.005),p(.176,.006,-.005),p(.176,.006,.005),p(.176,-.006,.005),slate);
      quad(p(.047,.006),p(.174,.006),p(.174,.025,.009),p(.047,.018,.006),chalk);
      quad(p(.047,.018,.006),p(.174,.025,.009),p(.174,.046),p(.047,.029),'#ebd9ac');
      quad(p(.047,.028),p(.174,.045),p(.174,.048),p(.047,.031),earth);
      for(let j=0;j<5;j++){
        const r=.048+j*.031;
        quad(p(r,.006,.010),p(r+.0025,.006,.010),
             p(r+.0025,.030+j*.004,.001),p(r,.030+j*.004,.001),'#ad7745');
      }
      for(let k=first;k<verts.length;k+=10) {
        verts[k+7]=-12;
        verts[k+8]=(verts[k]-hub[0])*cos(a)+(verts[k+2]-hub[2])*sin(a);
        verts[k+9]=a;
      }
    }
    const wheel=(r,d,i)=>local(r*cos(i*PI/6),.315+r*sin(i*PI/6),d);
    for(let j=0;j<12;j++){
      quad(wheel(.018,.052,j),wheel(.018,.052,j+1),wheel(.018,.115,j+1),wheel(.018,.115,j),slate);
      tri(wheel(.018,.115,j),wheel(.018,.115,j+1),local(0,.315,.121),'#d6a254');
    }
  }

  function field(a,x,z,w,d) {
    const point=(u,y,v)=>[x+u*cos(a)-v*sin(a),y,z+u*sin(a)+v*cos(a)];
    const straw=pick(['#dfa739','#d59530','#d8aa45','#c99234']);
    const rows=Math.round(w*54), count=Math.round(d*57);
    for(let i=0;i<rows;i++) {
      const v=(i*2/rows-1)*w, r=w/rows;
      // Furrows are walkable soil. A negative start tag keeps their
      // ridges out of the solid grid without applying wind animation.
      const soilStart=verts.length;
      quad(point(-d,.094,v),point(d,.094,v),point(d,.123,v+r),point(-d,.123,v+r),straw,.78);
      quad(point(-d,.123,v+r),point(d,.123,v+r),point(d,.094,v+2*r),point(-d,.094,v+2*r),straw);
      for(let k=soilStart;k<verts.length;k+=10)verts[k+7]=-1;
      for(let j=0;j<count;j++) {
        const u=((j+.25+.5*rand())*2/count-1)*d;
        const [X,,Z]=point(u,0,v+r*(.57+.86*rand()));
        const first=verts.length;
        const theta=rand()*PI*2, h=.071+rand()*.03;
        const dir=cos(theta), side=sin(theta), lean=.011*rand();
        const p=(f,width,depth=0)=>{
          const offset=lean*f*f+depth;
          return [X+dir*width-side*offset,.097+f*h,Z+side*width+dir*offset];
        };
        // Ribbon stems, pointed leaves and crossed, tapered seed heads
        // stay readable in profile as the camera passes between the rows.
        const ear=pick(['#ffe286','#f1b43d','#ffdc65','#ffe69b']);
        quad(p(0,-.004),p(0,.004),p(.42,.002),p(.42,-.002),straw,.78);
        quad(p(.42,-.002),p(.42,.002),p(.76,.002),p(.76,-.002),straw);
        tri(p(.21,0),p(.49,.005,-.009),p(.74,-.004,-.022),straw,.87);
        tri(p(.33,0),p(.53,-.009,.006),p(.78,-.021,.011),'#e8c053');
        const base=p(.64,0), tip=p(1.08,0);
        for(let axis=0;axis<2;axis++){
          const left=axis?p(.84,0,-.006):p(.84,-.007);
          const right=axis?p(.84,0,.006):p(.84,.007);
          tri(base,left,right,ear,.94);
          tri(left,right,tip,ear,1.07);
        }
        sway(first,X,Z,true);
      }
    }
  }
  const phase = (rand()-.5)*.2;
  const gap = 1+Math.floor(rand()*5);
  switch(t.kind) {
    case 'timber':
      // Staggered clusters of saplings and tall conifers.
      if(gap!==1) {
        const a = phase*4;
        fir(...at(a,.617),.85);
        fir(...at(a-.269,.596),.56);
        fir(...at(a+.219,.607),.47);
      }
      for(let i=0;i<8;i++){
        if(i===gap) continue;
        const a = .962+phase+i*.617+.1*rand();
        fir(...at(a,.446+.105*rand()),.81+.35*rand());
        fir(...at(a-.17,.569+.047*rand()),.54+.27*rand());
        if(rand()>.3) fir(...at(a+.237,.496+.096*rand()),.61+.28*rand());
      }
      break;
    case 'ore':
    case 'clay': {
      const alpine = t.kind==='ore', start = Math.floor(rand()*7);
      if(gap!==3){
        const a = phase*4;
        crag(...at(a,.623),.132,alpine?.301:.163,alpine);
        crag(...at(a+.22,.602),.089,.118,alpine);
      }
      for(let i=0;i<7;i++){
        if(i===gap || (i!==start&&rand()<.16)) continue;
        const a = 1.108+i*.662+phase+.2*(rand()-.5), s = .64+.36*cos((i-start)*.96);
        const r = .086+.137*s, h=(.09+.47*s)*(alpine?1:.63);
        crag(...at(a,.524+(.5-rand())*(.47-2*r)), r, h, alpine);
        crag(...at(a+.205,.449+.17*rand()),r*.62,h*(.37+.44*rand()),alpine);
      }
      break;
    }
    case 'grain': {
      // Group neighbouring parcels into a patchwork, leaving a cart track
      // between the rows and room on the western side for a windmill.
      const a = phase*3;
      for(const sign of [-1,1]) {
        for(let i=-1;i<=1;i++) {
          const u=i*.258, v=sign*(i===0?.510:.409);
          const axis=rand()>.5, w=.119+rand()*.015, d=i===0?.19:.147;
          field(a+(axis?PI/2:0), t.x+u*cos(a)-v*sin(a), t.y+u*sin(a)+v*cos(a),
                axis?d:w, axis?w:d);
        }
      }
      mill(...at(PI+a,.51),a);
      field(a,...at(a,.601),.138,.059);
      break;
    }
    case 'wool':
      if(gap!==4) sheep(...at(phase*3,.62),PI/2+phase);
      for(let i=0;i<6;i++){
        const a = .93+phase+i*.865+.155*rand();
        if(i===gap || i===(gap+3)%6){
          const [x,z]=at(a,.509);
          prism(x,z,.024,.074,.16,earth,5);
          const first=verts.length;
          stone(x,z,.146,.172,'#49773b',.173);
          stone(x+.049,z+.036,.102,.151,'#75a446',.19);
          stone(x-.031,z,.107,.14,'#87b34b',.247);
          sway(first,x,z);
        } else sheep(...at(a,.48+rand()*.09),a+PI/2+(rand()>.5?PI:0));
        for(let j=0;j<4;j++) {
          const b=a+(i===5?-.43:.32)+rand()*.17;
          stone(...at(b,.45+rand()*.185),.025,.043,pick(['#ffefab','#fff7ec','#e8ac31']),.081);
        }
      }
      break;
    case 'desert':
      for(let i=0;i<6;i++){
        const a=1.04+i*.825+phase;
        const [x,z]=at(a,.53);
        const p=(u,h,v)=>[x+u*cos(a)-v*sin(a),h,z+u*sin(a)+v*cos(a)];
        const ridge=p(.065,.172+.082*rand(),0), l=p(-.16,.072,0), r=p(.18,.072,0);
        for(const v of [-.23,.23]){
          const tip=p(-.052,.082,v);
          tri(l,ridge,tip,'#f6d48c'); tri(ridge,r,tip,'#d49a51');
        }
      }
      break;
  }
  if(t.kind==='wool'||t.kind==='timber'){
    const count=t.kind==='wool'?52:12;
    for(let i=0;i<count;i++){
      const a=rand()*2*PI;
      tuft(...at(a,(cos(a)>.70?.566:.38)+rand()*(cos(a)>.70?.061:.232)),.68+rand()*.54);
    }
  }
  if(t.kind!=='grain' && t.kind!=='lagoon') {
    const pebbles=t.kind==='clay'?clay:t.kind==='desert'?['#bb854d','#f2c579']:basalt;
    for(let i=0;i<(t.kind==='timber'?4:8);i++) {
      const a = .82+rand()*4.48, r = .416+rand()*.26;
      for(let j=0;j<3;j++)
        stone(...at(a+j*.074,r),.035+rand()*.045,.062+rand()*.054,pick(pebbles));
    }
  }
}

// Label and pier share the outward normal of the actual coastal edge.
function portFrame(board,port) {
  const a=board.vertices[port.a], b=board.vertices[port.b];
  const x=(a.x+b.x)*.5, z=(a.y+b.y)*.5;
  const tile=board.tiles.find(t=>t.ids.includes(port.a)&&t.ids.includes(port.b));
  const d=Math.hypot(x-tile.x,z-tile.y), nx=(x-tile.x)/d, nz=(z-tile.y)/d;
  return {point:(u,y,v)=>[x+v*nx-u*nz,y,z+v*nz+u*nx]};
}
// The gangway descends to a level landing. Both collision and geometry
// use the same grade so the narrow joints between planks never snag feet.
const piers=[];
function pierHeight(v){return .11-.36*Math.max(0,Math.min(.384,v-.04))}
function pierSurface(x,z){
  for(const {cx,cz,nx,nz} of piers){
    const dx=x-cx,dz=z-cz;
    if(Math.abs(dx)>.41||Math.abs(dz)>.41)continue;
    const v=.392+nx*dx+nz*dz;
    if(v>=.04&&v<=.744&&Math.abs(nx*dz-nz*dx)<=.128)return pierHeight(v);
  }
  return -Infinity;
}
function portModels(board) {
  piers.length=0;
  const oak='#78462e',trim='#e5ba80',deck=pierHeight;
  const timber=['#d7a067','#cb8f55','#e0aa70','#cf965d','#dda165'];
  for (const port of board.ports) {
    const {point:p}=portFrame(board,port);
    const [cx,,cz]=p(0,0,.392),[x1,,z1]=p(0,0,1.392);
    piers.push({cx,cz,nx:x1-cx,nz:z1-cz});
    // Closed solids with a small chamfer to catch light along each edge.
    function beam(left,right,start,end,offset,depth,color,bevel=0){
      const ring=(dy,inset)=>[[left+inset,start+inset],[right-inset,start+inset],
        [right-inset,end-inset],[left+inset,end-inset]].map(([u,v])=>p(u,deck(v)+offset+dy,v));
      const low=ring(-depth,0),edge=ring(-bevel,0),top=bevel?ring(0,bevel):edge;
      quad(...top,color);
      quad(low[3],low[2],low[1],low[0],oak,.58);
      for(let i=0;i<4;i++){
        const j=(i+1)%4;
        quad(low[i],low[j],edge[j],edge[i],color,i%2?.62:.75);
        if(bevel)quad(edge[i],edge[j],top[j],top[i],color,i%2?.85:1.09);
      }
    }
    for(const sign of [-1,1]){
      const rail=sign*.085;
      for(const [a,b] of [[.04,.424],[.424,.744]])
        beam(rail-.014,rail+.014,a,b,-.023,.042,oak);
      for(const v of [.145,.424,.69]){
        const [x,,z]=p(sign*.12,0,v),h=deck(v);
        prism(x,z,.022,-.276,h+.332,oak,8);
        prism(x,z,.025,h+.035,.012,'#56382a',8);
        prism(x,z,.024,h+.056,.008,trim,8,.019);
      }
    }
    for(const v of [.145,.424,.69])beam(-.132,.132,v-.016,v+.016,-.065,.029,'#925935');
    for(let i=0;i<11;i++){
      const v=.04+i*.064;
      beam(-.128,.128,v,v+.062,0,.023,timber[i%timber.length],.003);
    }

    rockingBoat(board,port);
  }
}

// Ground cover is a separate, non-colliding layer. Each hex wedge is one
// contiguous range. Distribute each prefix over the entire
// area so distance thinning changes density without making holes.
function foliageClusters(board,emit) {
  const {sin,cos,sqrt,PI,hypot,max,min}=Math;
  const tau=2*PI;
  const palettes={
    timber:{green:['#35643c','#55813c','#568949','#709f47','#7fa841'],flowers:['#9c91ed','#f8dfa0','#b68dd8'],size:.064,count:90},
    wool:{green:['#86ac38','#6a9839','#b6c948','#5c963b','#9cba39'],flowers:['#fff4c1','#ffc834','#f890a4','#fef6da'],size:.068,count:131},
    grain:{green:['#95ac42','#b7b139','#78963a','#c0a542'],flowers:['#fb5131','#e74528','#87b8ed','#f4d36a'],size:.054,count:90},
    shore:{green:['#748e44','#adb356','#77985b','#c2bf69'],size:.076,count:30}
  };
  let rand;
  const pick=choices=>choices[Math.floor(rand()*choices.length)];
  // Anchor animation at the actual root height, including below the beach
  // lip. Leaves sharing a stem sample the same travelling gust.
  function bend(first,x,y,z,elasticity) {
    const phase=x*6.1+z*3.8+.6*sin(z*8.7-x*3.2);
    for(let k=first;k<verts.length;k+=10){
      const h=max(0,verts[k+1]-y);
      verts[k+7]=-10;
      verts[k+8]=phase;
      verts[k+9]=min(.029,h*h*elasticity);
    }
  }
  function grass(x,y,z,h,colors,count){
    const first=verts.length, a=rand()*tau;
    for(let i=0;i<count;i++){
      const angle=a+i*2.4,dx=cos(angle),dz=sin(angle),c=pick(colors);
      const len=h*(.6+.56*rand()),w=.0017+len*.063;
      const s=.003+rand()*.023, lean=len*(.24+rand()*.61);
      const X=x+s*dx,Z=z+s*dz,soil=groundHeight(X,Z);
      if(!Number.isFinite(soil)||Math.abs(soil-y)>.035) continue;
      const root=[X,soil-.009,Z];
      const m=s+lean*.17, sy=soil+len*.34;
      const l=[x+m*dx-w*dz,sy,z+m*dz+w*dx],r=[x+m*dx+w*dz,sy,z+m*dz-w*dx];
      tri(root,l,r,c,.86);
      tri(l,r,[x+(s+lean)*dx,soil+len,z+(s+lean)*dz],c,1.14);
    }
    bend(first,x,y,z,4.9);
  }
  function blossom(x,y,z,h,tint) {
    const first=verts.length, a=rand()*tau;
    const dx=.009*cos(a),dz=.009*sin(a);
    const tip=[x+dx,y+h,z+dz], leaf='#547f37';
    tri([x-.002,y-.008,z],[x+.002,y-.008,z],tip,leaf);
    tri([x,y-.008,z-.002],[x,y-.008,z+.002],tip,leaf);
    for(const sign of [-1,1]){
      tri([x+dx*.23,y+h*.23,z+dz*.23],[x+sign*.011,y+h*.5,z+.006],
          [x+sign*.023,y+h*.69,z-.004],'#8ead49');
    }
    const size=.009+rand()*.008;
    for(let i=0;i<5;i++){
      const b=a+i*tau/5,c=cos(b),s=sin(b);
      const petal=(u,v,q)=>[tip[0]+size*(c*u-s*v),tip[1]+size*(q+.45*u*c),tip[2]+size*(s*u+c*v)];
      const left=petal(.7,-.37,.31),right=petal(.7,.37,.31);
      tri(tip,left,right,tint,.94);
      tri(left,petal(1,0,.65),right,tint,1.09);
      tri(petal(.26,-.2,.18),[tip[0],tip[1]+size*.41,tip[2]],petal(.26,.2,.18),'#ffad27');
    }
    bend(first,x,y,z,2.36);
  }
  function fern(x,y,z,h,c) {
    const first=verts.length, initial=rand()*tau;
    for(let i=0;i<5;i++){
      const a=initial+2.4*i,dx=cos(a),dz=sin(a),size=h*(.66+.39*rand());
      const p=(r,w)=>[x+size*(dx*r-dz*w),y+size*(1.64*r-r*r)-.009,z+size*(dz*r+dx*w)];
      const top=p(1,0);
      quad(p(0,-.029),p(0,.029),p(.61,.018),p(.61,-.018),c,.77);
      tri(p(.61,-.018),p(.61,.018),top,c,1.17);
      for(let j=0;j<4;j++) {
        const r=.21+.17*j;
        for(const side of [-1,1]) tri(p(r,0),p(r+.14,0),p(r+.17,side*(.23-.036*j)),c,.84+.12*j);
      }
    }
    bend(first,x,y,z,2.25);
  }
  // Broad-leaved thickets on open soil.
  function shrub(x,y,z,h,colors){
    const first=verts.length, a=rand()*tau;
    for(let i=0;i<14;i++){
      const b=a+2.4*i,dx=cos(b),dz=sin(b),c=pick(colors);
      const r=h*(.33+.71*i/14), rise=h*(1-.64*i/14), w=h*.18;
      const tip=[x+dx*r,y+rise,z+dz*r];
      const mid=[x+dx*r*.64,y+rise*.78,z+dz*r*.64];
      for(const s of [-1,1]){
        const edge=[mid[0]-s*dz*w,mid[1]-.25*w,mid[2]+s*dx*w];
        tri([x,y-.009,z],mid,edge,c,.72);
        tri(mid,edge,tip,c,s===1?1.16:.97);
      }
    }
    bend(first,x,y,z,1.08);
  }
  function mushroom(x,y,z,r){
    const cap=pick(['#dd5d31','#ce4827','#e0843a']), h=r*1.26;
    prism(x,z,r*.35,y-.009,h+.009,'#ead7ac',5,r*.22);
    const point=(a,w,t)=>[x+cos(a)*r*w,y+h+r*t,z+sin(a)*r*w];
    for(let i=0;i<7;i++){
      const a=tau*i/7,b=tau*(i+1)/7;
      tri(point(a,1,0),point(b,1,0),[x,y+h+r*.79,z],cap,.87+.2*rand());
      tri(point(a,1,0),point(b,1,0),[x,y+h,z],'#f6d2a3');
      if(i%2===0)tri(point(a,.55,.37),point(b,.55,.37),point((a+b)*.5,.25,.60),'#fff4cf');
    }
  }
  function reeds(x,y,z,colors){
    const h=.063+.043*rand(),first=verts.length;
    grass(x,y,z,h,colors,7);
    for(let i=0;i<3;i++){
      const a=rand()*tau,dx=.022*cos(a),dz=.022*sin(a);
      const tip=[x+dx,y+h*(1.1+rand()*.24),z+dz];
      tri([x-.002,y-.021,z],[x+.002,y-.021,z],tip,'#849a47');
      tri([x,y-.021,z-.002],[x,y-.021,z+.002],tip,'#819945');
      prism(tip[0],tip[2],.0037,tip[1]-.02,.026,'#b07538',4,.0025);
    }
    bend(first,x,y,z,2.1);
  }
  for(const [i,t] of board.tiles.entries()){
    const kind=t.kind, bio=palettes[kind];
    if(!bio) continue;
    for(let k=0;k<6;k++){
      const a=t.ids[k],b=t.ids[(k+1)%6],v=board.vertices[a],w=board.vertices[b];
      const dx=w.x-v.x,dz=w.y-v.y;
      const mx=(v.x+w.x)*.5,mz=(v.y+w.y)*.5;
      const cx=t.x+(mx-t.x)*.60,cz=t.y+(mz-t.y)*.60;
      const coast=!board.tiles.some(o=>o!==t&&o.ids.includes(a)&&o.ids.includes(b));
      const dock=coast&&board.ports.some(p=>(p.a===a&&p.b===b)||(p.a===b&&p.b===a));
      rand=randomStream('cover/'+[board.variant,i,k,kind].join('/'));
      const first=verts.length;
      let ends=[];
      // End offsets let the renderer thin whole tufts. Slicing a draw call
      // midway through a blossom or stem creates detached floating geometry.
      function complete() {
        if(verts.length>(ends.at(-1)??first)) ends.push(verts.length);
      }
      const n=bio.count, flower=pick(bio.flowers);
      for(let j=0;j<n;j++) {
        const r=sqrt(rand())*.886, u=rand();
        const x=t.x+(v.x+dx*u-t.x)*r,z=t.y+(v.y+dz*u-t.y)*r;
        const room=plantingRoom(t,x,z);
        if(room<.037) continue;
        const y=groundHeight(x,z);
        if(!Number.isFinite(y)||y<.056||terrainHeight(x,z)>y+.045) continue;
        const patch=.54+.24*sin(x*18+sin(z*9)*3)+.22*sin(z*23+x*4.6);
        // Account for the full swept envelope, including tips blown across
        // an edge by the largest possible gust (1.67 x compliance).
        const h=min(bio.size*(.38+patch*.84), (room-.027)*.42);
        if(h<.012) continue;
        grass(x,y,z,h,bio.green,4+Math.floor(3*rand()));
        complete();
        if(room<.108||patch<.35) continue;
        const choice=rand();
        if(kind==='timber'&&choice<.024){
          mushroom(x,y,z,.022);
          mushroom(x+.028,groundHeight(x+.028,z),z,.013);
        } else if(choice<(kind==='timber'?.125:.034)){
          fern(x,y,z,min(room*.76,.058+.038*rand()),pick(bio.green));
        } else if(choice<(kind==='timber'?.19:.091)){
          shrub(x,y,z,min(room*.76,.044+.042*rand()),bio.green);
        } else if(choice<(kind==='wool'?.33:.19)){
          for(let f=0;f<3;f++){
            const X=x+.036*rand()-.018,Z=z+.036*rand()-.018;
            blossom(X,groundHeight(X,Z),Z,.04+.046*rand(),rand()<.8?flower:pick(bio.flowers));
          }
        }
        complete();
      }
      if(verts.length>first)emit(cx,cz,.61,first,verts.length,ends);
      if(!coast||dock) continue;
      const beach=verts.length;
      ends=[];
      for(let j=0;j<palettes.shore.count;j++){
        // Restrict reeds to stable upper banks away from paths, sea level,
        // adjacent headlands and the full width of the dock.
        const u=.30+rand()*.40;
        const d=.205+rand()*.085;
        const x=v.x+u*dx+dz*d,z=v.y+u*dz-dx*d,y=groundHeight(x,z);
        if(y<-.155||y>.092||!Number.isFinite(y)) continue;
        if(hypot(d,min(u,1-u))<.434) continue;
        let stable=true;
        for(let f=0;f<6;f++){
          const h=groundHeight(x+.028*cos(f*tau/6),z+.028*sin(f*tau/6));
          if(!Number.isFinite(h)||Math.abs(h-y)>.035){stable=false;break}
        }
        if(!stable)continue;
        if(y<-.08&&d>.238&&rand()<.54) reeds(x,y,z,palettes.shore.green);
        else grass(x,y,z,.039+rand()*.019,palettes.shore.green,6);
        complete();
      }
      if(verts.length>beach)emit(mx+dz*.15,mz-dx*.15,.56,beach,verts.length,ends);
    }
  }
}
