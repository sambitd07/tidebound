const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(process.argv[2] || path.join(__dirname,'../src/worker.template.js'),'utf8');
const engine = source.slice(source.indexOf('const GOODS='),source.indexOf('function publicId'));
let seed = 41;
const {island,freshIsland,boardScores} = new Function('crypto', engine + '\nreturn {island,freshIsland,boardScores}')({
  getRandomValues(buf) {
    for(let i=0;i<buf.length;i++) buf[i] = seed = seed * 16807 % 2147483647;
    return buf;
  }
});
for(const expanded of [false,true]){
  const layouts = new Set(), deserts = new Set(), coasts = new Set(), grades = [];
  const [land,points,roads,docks]=expanded?[30,80,109,11]:[19,54,72,9];
  const spiral=[2,1,0,3,7,12,18,23,27,28,29,26,22,17,11,6,5,4,8,13,19,24,25,21,16,10,9,14,20,15];
  const tokens=[2,5,4,6,3,9,8,11,11,10,6,3,8,4,8,10,11,12,10,5,4,9,5,9,12,3,2,6];
  const randomLayouts = new Set();
  for(let i=0;i<24;i++){
    const board=freshIsland(expanded);
    randomLayouts.add(JSON.stringify(board.tiles.map(t=>[t.kind,t.number])));
  }
  assert.ok(randomLayouts.size>=20);
  const initialSeed=seed;
  const previous=freshIsland(expanded);
  seed=initialSeed; // Force the next draw to hit the previous map.
  const next=freshIsland(expanded,previous);
  assert.notEqual(next.variant,previous.variant);
  assert.notDeepEqual(next.tiles.map(t=>t.kind),previous.tiles.map(t=>t.kind));
  assert.deepEqual(island(next.variant,expanded),next);
  for(let round=0;round<500;round++){
    const board = island(round+1,expanded);
    const {tiles,vertices,edges,ports,scores} = board;
    assert.deepEqual([tiles.length,vertices.length,edges.length,ports.length],[land,points,roads,docks]);
    if(expanded){
      const path=spiral.map(i=>tiles[i].number).filter(Boolean);
      const rotated=spiral.map(i=>tiles[29-i].number).filter(Boolean);
      assert.ok([path,rotated].some(order=>order.join()===tokens.join()));
    }else assert.deepEqual(tiles.map(t=>t.number).filter(Boolean).sort((a,b)=>a-b),
      [2,3,3,4,4,5,5,6,6,8,8,9,9,10,10,11,11,12]);
    assert.deepEqual(['timber','clay','grain','wool','ore','desert'].map(kind=>tiles.filter(t=>t.kind===kind).length),expanded?[6,5,6,6,5,2]:[4,3,4,4,3,1]);
    assert.ok(tiles.every(t=>t.kind==='desert'?t.number===null:t.number>0));
    for(const t of tiles)for(const u of tiles){
      if(t===u||!t.ids.some(i=>u.ids.includes(i)))continue;
      // The extension spiral includes consecutive 11s.
      if(!expanded)assert.notEqual(t.number,u.number);
      assert.ok(!([6,8].includes(t.number)&&[6,8].includes(u.number)));
    }
    assert.equal(new Set(ports.flatMap(p=>[p.a,p.b])).size,docks*2);
    assert.deepEqual(ports.map(p=>p.kind).sort(),expanded?[-1,-1,-1,-1,-1,0,1,2,3,3,4]:[-1,-1,-1,-1,0,1,2,3,4]);
    for(const p of ports)assert.equal(tiles.filter(t=>t.ids.includes(p.a)&&t.ids.includes(p.b)).length,1);
    assert.deepEqual(boardScores(board),scores);
    assert.ok(Object.values(scores).every(n=>Number.isInteger(n)&&n>=0&&n<=100));
    layouts.add(JSON.stringify(tiles.map(t=>[t.kind,t.number])));
    tiles.forEach((t,i)=>{if(!t.number)deserts.add(i)});
    coasts.add(ports[0].a+','+ports[0].b);
    grades.push(scores.overall);
  }
  assert.equal(layouts.size,500);
  assert.equal(deserts.size,land);
  assert.equal(coasts.size,expanded?38:30);
  const mean = grades.reduce((a,b)=>a+b)/grades.length;
  assert.ok(mean>80);
  console.log('500 unique',expanded?'expanded':'standard','boards passed. Overall score min/mean/max:',Math.min(...grades),mean,Math.max(...grades));
}
