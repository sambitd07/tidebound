// Verify the same meshes and per-vertex wind envelopes used in Explore.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const read=name=>fs.readFileSync(__dirname+'/../src/tide-'+name+'.js','utf8');
const renderer=read('renderer');
const primitives=renderer.slice(renderer.indexOf('const tau='),renderer.indexOf('function building('));
const get=new Function('matchMedia',primitives+read('life')+read('scenery')+`
let groundHeight,terrainHeight;
return {
  base(t,variant) {
    verts=[];
    terrainModels(t,0,{variant,tiles:[t]});
    return verts;
  },
  extra(board,ground=()=>.1,surface=ground) {
    groundHeight=ground; terrainHeight=surface;
    const ranges=[];verts=[];
    foliageClusters(board,(...args)=>ranges.push(args));
    return {ranges,verts};
  }
}`)(()=>({matches:false}));

// A hex and its six neighbours. All six surroundings forbid vegetation.
const kinds=['ore','clay','desert'];
const vertices=[],tiles=[];
function hex(x,y,kind) {
  const ids=[];
  for(let i=0;i<6;i++) {
    const a=(i-.5)*Math.PI/3, u=x+Math.cos(a),v=y+Math.sin(a);
    let idx=vertices.findIndex(p=>Math.hypot(p.x-u,p.y-v)<1e-6);
    if(idx<0)idx=vertices.push({x:u,y:v})-1;
    ids.push(idx);
  }
  tiles.push({x,y,ids,kind});
}
hex(0,0,'ore');
for(let i=0;i<6;i++) hex(Math.sqrt(3)*Math.cos(i*Math.PI/3),Math.sqrt(3)*Math.sin(i*Math.PI/3),kinds[i%3]);
const board={vertices,tiles,ports:[],variant:1};
const tile=tiles[0];
for(const kind of kinds) {
  tile.kind=kind;
  const rock=get.base(tile,1);
  assert.ok(rock.length>0,'retain geological props');
  for(let i=7;i<rock.length;i+=10) assert.equal(rock[i],0,'bare land must have no moving foliage');
  assert.equal(get.extra(board).verts.length,0,'no grass or shore plants on bare biomes');
}

function verifyRoom(x,z,sway) {
  const X=Math.abs(x), Z=Math.abs(z), half=Math.sqrt(3)/2;
  const edge=half-Math.max(X,X*.5+Z*half);
  assert.ok(edge>=.088+sway-1e-6,'clear road even under wind');
  const corner=Math.min(Math.hypot(X,1-Z),Math.hypot(half-X,.5-Z));
  assert.ok(corner>=.294+sway-1e-6,'clear settlement platforms');
}
for(const kind of ['timber','wool','grain']){
  tile.kind=kind;
  for(let seed=1;seed<=12;seed++){
    const base=get.base(tile,seed);
    for(let k=0;k<base.length;k+=10){
      if(base[k+7]===-10||base[k+7]===-11) verifyRoom(base[k],base[k+2],1.67*base[k+9]);
    }
  }
  const soil=(x,z)=>.1+.008*Math.sin(12*x+7*z);
  const {verts,ranges}=get.extra(board,soil);
  assert.equal(ranges.length,6);
  let end=0;
  for(const [cx,cz,r,start,stop,ends] of ranges){
    assert.equal(start,end);
    assert.ok(ends.length>5,'dense patch');
    for(const next of ends){
      assert.ok(next>end&&next%30===0,'whole plants only at LOD boundaries');
      let root=false,tip=false;
      for(let k=end;k<next;k+=10){
        const [x,y,z]=[verts[k],verts[k+1],verts[k+2]];
        const sway=1.67*verts[k+9];
        verifyRoom(x,z,sway);
        assert.ok(Math.hypot(x-cx,z-cz)+sway<=r+.13);
        if(y<=soil(x,z))root=true;
        if(y>soil(x,z))tip=true;
      }
      assert.ok(root&&tip,'plants are rooted and visible');
      end=next;
    }
    assert.equal(end,stop);
  }
  assert.equal(end,verts.length);
  assert.equal(get.extra(board,()=>-.21).verts.length,0,'no underwater growth');
  assert.equal(get.extra(board,soil,()=>.42).verts.length,0,'keep clear of built-up ground');
}
// On a lone island, keep wet shelves, cliff faces and working piers clear.
const lone={...board,tiles:[tile]};
const bank=(x,z)=>Math.hypot(x,z)<.96?.1:-.115;
const beach=get.extra(lone,bank);
assert.ok(beach.ranges.some(([, ,r])=>r===.56),'upper shore has reed beds');
const allPorts=tile.ids.map((a,i)=>({a,b:tile.ids[(i+1)%6]}));
assert.equal(get.extra({...lone,ports:allPorts},bank).ranges.length,6,'clear every pier');
assert.equal(get.extra(lone,()=>-.21).verts.length,0,'clear submerged shelves');
assert.equal(get.extra(lone,(x,z)=>x*4-.1).ranges.filter(r=>r[2]===.56).length,0,'no reeds on cliffs');
for(let i=1;i<beach.verts.length;i+=10)assert.ok(beach.verts[i]>-.21,'root above sea level');
console.log('Passed barren biomes, wind margins, paths, buildings and rooted plant LOD checks.');
