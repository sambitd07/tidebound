const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(process.argv[2] || path.join(__dirname,'../src/worker.template.js'),'utf8');
const engine = source.slice(source.indexOf('const GOODS='),source.indexOf('function publicId'));
let seed = 41;
const {island, boardScores} = new Function('crypto', engine + '\nreturn {island,boardScores}')({
  getRandomValues(buf) {
    for(let i=0;i<buf.length;i++) buf[i] = seed = seed * 16807 % 2147483647;
    return buf;
  }
});
const layouts = new Set(), deserts = new Set(), coasts = new Set(), grades = [];
for(let round=0;round<500;round++){
  const board = island();
  const {tiles,vertices,edges,ports,scores} = board;
  assert.deepEqual([tiles.length,vertices.length,edges.length,ports.length],[19,54,72,9]);
  assert.deepEqual(tiles.map(t=>t.number).filter(Boolean).sort((a,b)=>a-b),
    [2,3,3,4,4,5,5,6,6,8,8,9,9,10,10,11,11,12]);
  assert.deepEqual(['timber','clay','grain','wool','ore','desert'].map(kind=>tiles.filter(t=>t.kind===kind).length),[4,3,4,4,3,1]);
  assert.equal(tiles.find(t=>t.kind==='desert').number,null);
  for(const t of tiles)for(const u of tiles){
    if(t===u||!t.ids.some(i=>u.ids.includes(i)))continue;
    assert.notEqual(t.number,u.number);
    assert.ok(!([6,8].includes(t.number)&&[6,8].includes(u.number)));
  }
  assert.equal(new Set(ports.flatMap(p=>[p.a,p.b])).size,18);
  assert.deepEqual(ports.map(p=>p.kind).sort(),[-1,-1,-1,-1,0,1,2,3,4]);
  for(const p of ports)assert.equal(tiles.filter(t=>t.ids.includes(p.a)&&t.ids.includes(p.b)).length,1);
  assert.deepEqual(boardScores(board),scores);
  assert.ok(Object.values(scores).every(n=>Number.isInteger(n)&&n>=0&&n<=100));
  layouts.add(JSON.stringify(tiles.map(t=>[t.kind,t.number])));
  deserts.add(tiles.findIndex(t=>!t.number));
  coasts.add(ports[0].a+','+ports[0].b);
  grades.push(scores.overall);
}
assert.equal(layouts.size,500);
assert.equal(deserts.size,19);
assert.equal(coasts.size,30);
const mean = grades.reduce((a,b)=>a+b)/grades.length;
assert.ok(mean>80);
console.log('500 unique boards passed. Overall score min/mean/max:',Math.min(...grades),mean,Math.max(...grades));
