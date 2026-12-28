// A short, projected overlay follows the same camera as the island. Only
// public payouts from the roll create flights. Nothing alters the game state.
window.TideHarvest = (() => {
  const colors={timber:'#da9c55',clay:'#f48e60',grain:'#ffd165',wool:'#eff7de',ore:'#adcedd'};
  const settle=1250, duration=1660, tau=2*Math.PI;
  const clamp=x=>Math.max(0,Math.min(1,x));
  const ease=x=>x*x*(3-2*x);
  let last, layer, frameId;
  function clear() {
    if(frameId!==undefined) cancelAnimationFrame(frameId);
    frameId=undefined;
    layer?.remove();
    layer=null;
  }
  function reset() { clear(); last=undefined; }

  function plan(s) {
    const total=s.dice[0]+s.dice[1], groups=[];
    if(total===7 || !Array.isArray(s.production)) return groups;
    s.board.tiles.forEach((tile,index)=>{
      if(tile.number!==total || index===s.robber || !Object.hasOwn(colors,tile.kind)) return;
      const flights=[];
      let occupied=false;
      for(const at of tile.ids) {
        const site=s.sites[at];
        if(!site) continue;
        occupied=true;
        const entry=s.production.find(p=>p.tile===index && p.at===at);
        if(!entry || ![1,2].includes(entry.count)) continue;
        const player=s.players.find(p=>p.id===site.owner);
        const color=/^#[0-9a-f]{6}$/i.test(player?.color)?player.color:'#ffe9aa';
        const to=s.board.vertices[at];
        const delay=flights.length*48;
        for(let i=0;i<entry.count;i++) flights.push({to,color,delay:delay+i*154,side:i?-1:1});
      }
      // Unclaimed resources can bloom, but never show a transfer. Occupied
      // tiles without a payout (for example a bank shortage) stay quiet.
      if(!occupied || flights.length) groups.push({tile,index,flights});
    });
    return groups;
  }

  // Vector miniatures in a local 32 by 32 coordinate system. Paint directly
  // so the first roll never has to wait for a network request or SVG decode.
  function icon(c,kind) {
    const shape=(color,...pts)=>{
      c.fillStyle=color;
      c.beginPath();c.moveTo(pts[0],pts[1]);
      for(let i=2;i<pts.length;i+=2)c.lineTo(pts[i],pts[i+1]);
      c.closePath();c.fill();
    };
    function oval(x,y,a,b,angle,color) {
      c.fillStyle=color;
      c.beginPath();c.ellipse(x,y,a,b,angle,0,tau);c.fill();
    }
    c.save();
    c.shadowBlur=6;c.shadowColor='#14211699';c.shadowOffsetY=2;
    oval(0,0,16,16,0,'#312d21');
    c.shadowBlur=0;c.shadowOffsetY=0;
    oval(0,0,15,15,0,'#dfb664');
    oval(0,0,13.65,13.65,0,'#26392e');
    if(kind==='grain') {
      c.rotate(.32);
      shape('#d09135',-1,-8,1,-8,.6,11,-.6,11);
      oval(0,-8,2.2,4,0,'#ffec91');
      for(let i=0;i<3;i++)for(const sign of [-1,1])
        oval(3.5*sign,4*i-4,1.9,4,.76*sign,i===2?'#dfa13e':'#ffcf4e');
    } else if(kind==='timber') {
      c.rotate(-.56);
      for(const y of [-4.4,3.8]){
        oval(7,y,3.6,4.4,0,'#a56135');
        shape('#b76a34',-7,y-4.4,7,y-4.4,7,y+4.4,-7,y+4.4);
        shape('#df9857',-7,y-4,7,y-4,9,y-2,-7,y-1);
        oval(-7,y,3.7,4.35,0,'#ffe1a2');
        oval(-7,y,2.3,2.7,0,'#c78343');
        oval(-7,y,1.25,1.7,0,'#ffe1a2');
      }
    } else if(kind==='clay') {
      for(const y of [-3.5,2.5]){
        shape('#ad472c',-10,y,-3,y+3,10,y-1,10,y+4,-3,y+8,-10,y+5);
        shape('#ed7540',-10,y,-3,y+3,-3,y+8,-10,y+5);
        shape('#ffb77a',-10,y,3,y-5,10,y-1,-3,y+3);
        shape('#7f3425',3,y+1,4,y+.65,4,y+6,3,y+6.25);
      }
    } else if(kind==='wool') {
      for(let i=0;i<7;i++){
        const a=i*tau/7;
        oval(Math.cos(a)*6,Math.sin(a)*5+1,5,5,0,'#a1bbb4');
      }
      for(let i=0;i<7;i++){
        const a=i*tau/7;
        oval(Math.cos(a)*6,Math.sin(a)*5-1,5,5,0,'#faf4d8');
      }
      oval(0,0,5,4.8,0,'#b1c4bd');
      oval(1,1,4.6,4,0,'#faf4d8');
      oval(1,0,2.1,1.9,0,'#b1c4bd');
    } else {
      shape('#708398',-11,4,-6,-7,2,-10,11,0,7,8,-4,10);
      shape('#c9d9d9',-6,-7,2,-10,5,-2,-3,0);
      shape('#9fb8c8',-6,-7,-3,0,-11,4);
      shape('#525f70',-3,0,5,-2,7,8,-4,10);
      shape('#f7df93',0,4,2,2,4,3,1,6);
      shape('#e6eeed',-6,-7,2,-10,-3,-6,-3,0);
    }
    c.restore();
  }

  function burst(c,x,y,t,color,size=1) {
    if(t<0 || t>=1) return;
    c.save();
    c.translate(x,y);c.scale(size,size);
    c.globalAlpha=.88*(1-t);
    c.strokeStyle=color;c.lineWidth=2.1-t;
    c.beginPath();c.ellipse(0,0,10+27*t,6+15*t,0,0,tau);c.stroke();
    // Fine husks follow the expanding ring and drift down at its edge.
    for(let i=0;i<9;i++){
      const a=tau*i/9+.3, radius=13+(i%3*6+18)*t;
      const dx=Math.cos(a)*radius, dy=Math.sin(a)*radius*.68-14*t*(1-t);
      c.fillStyle=i%2?color:'#ffeab3';
      c.beginPath();c.ellipse(dx,dy,3.3-1.8*t,1.3,a+t,0,tau);c.fill();
    }
    c.restore();
  }

  function paint(c,groups,age,w,h) {
    const size=Math.max(.76,Math.min(1.34,w/(2*cam.sx*90)));
    function project(pt,altitude) {
      const [u,v]=cam.project(pt.x,pt.y,altitude);
      return [u*w/100,v*h/100];
    }
    function badge(x,y,r,tilt,kind) {
      if(r<=0) return;
      c.save();c.translate(x,y);c.rotate(tilt);c.scale(r,r);icon(c,kind);c.restore();
    }
    for(const {tile,flights} of groups) {
      const [sx,sy]=project(tile,.23);
      const tint=colors[tile.kind];
      const headroom=sy-(cam.viewport?.top||0);
      burst(c,sx,sy,age/630,tint,size*1.18);
      if(!flights.length) {
        const u=clamp(age/960);
        const grow=ease(clamp(u*5))*(1-ease(clamp((u-.68)/.32)));
        badge(sx,sy+(headroom<62*size?1:-1)*size*(10+40*u),size*.79*grow,-.2*(1-u),tile.kind);
        continue;
      }
      for(const {to,delay,side,color} of flights) {
        const elapsed=age-delay;
        if(elapsed<0)continue;
        const top=typeof terrainHeight==='function'?terrainHeight(to.x,to.y):.37;
        const [tx,ty]=project(to,Math.max(.24,top)+.04);
        const t=clamp(elapsed/940);
        const dx=tx-sx,dy=ty-sy;
        const height=size*35+Math.min(30,.16*Math.hypot(dx,dy));
        // Curve toward the open part of the screen along the north coast.
        const loft=headroom+.5*dy<height+17*size ? -height : height;
        const bend=(dx<0?-1:1)*side*size*13;
        const arc=u=>{
          const travel=ease(u), rise=4*u*(1-u);
          return [sx+dx*travel+bend*rise,sy+dy*travel-loft*rise];
        };
        if(t>0 && t<1){
          const [x,y]=arc(t);
          c.save();
          c.lineCap='round';c.strokeStyle=tint;
          for(let j=0;j<8;j++){
            const a=t-j*.024,b=Math.max(0,a-.024);
            if(a<=0)break;
            c.globalAlpha=(1-j/8)*.83*Math.min(1,8*(1-t));
            c.lineWidth=(4-j*.39)*size;
            c.beginPath();c.moveTo(...arc(a));c.lineTo(...arc(b));c.stroke();
          }
          c.restore();
          const pop=ease(clamp(t*5))*(1-ease(clamp((t-.78)/.22)));
          badge(x,y,size*pop*(1+.12*Math.sin(t*Math.PI)),side*.27*Math.sin(t*tau),tile.kind);
        }
        burst(c,tx,ty,(elapsed-830)/405,color,size*.78);
      }
    }
  }

  function roll(old,s) {
    if(!old || old.code!==s.code || !s.dice || (old.dice&&old.round===s.round&&(old.primary??old.turn)===(s.primary??s.turn))) return;
    const key=[s.code,s.round,s.primary??s.turn].join('/');
    if(key===last)return;
    clear();
    last=key;
    if(document.hidden || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const groups=plan(s);
    if(!groups.length) return;
    const start=performance.now();
    function frame(stamp) {
      const age=stamp-start-settle;
      if(age>=duration || document.hidden || typeof cam==='undefined' || cam.roam) return clear();
      if(age>=0){
        const stage=document.getElementById('diceStage'), board=document.getElementById('board');
        if(!stage || !board || !board.clientWidth || !board.clientHeight)return clear();
        if(!layer) {
          layer=document.createElementNS('http://www.w3.org/1999/xhtml','canvas');
          layer.id='harvest';
          layer.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
          layer.dataset.roll=s.dice.join(',');
          layer.dataset.sources=groups.map(g=>g.index).join(',');
          layer.dataset.delivered=String(groups.reduce((n,g)=>n+g.flights.length,0));
          stage.append(layer);
        }
        const w=board.clientWidth,h=board.clientHeight;
        const pixel=Math.min(window.devicePixelRatio||1,1.75,3200/Math.max(w,h));
        const width=Math.round(w*pixel),height=Math.round(h*pixel);
        if(layer.width!==width || layer.height!==height) {
          layer.width=width;
          layer.height=height;
        }
        const c=layer.getContext('2d');
        if(!c)return clear();
        c.save();
        c.setTransform(pixel,0,0,pixel,0,0);
        c.clearRect(0,0,w,h);
        const box=cam.viewport;
        if(box) {
          c.beginPath();c.rect(box.left,box.top,box.right-box.left,box.bottom-box.top);c.clip();
        }
        paint(c,groups,age,w,h);
        c.restore();
      }
      frameId=requestAnimationFrame(frame);
    }
    frameId=requestAnimationFrame(frame);
  }
  return {roll,reset};
})();
