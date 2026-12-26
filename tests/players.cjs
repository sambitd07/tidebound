const assert=require('node:assert/strict');
const fs=require('node:fs');
const source=fs.readFileSync(__dirname+'/../src/tide-players.js','utf8');
const rgb=hex=>hex.slice(1).match(/../g).map(x=>parseInt(x,16)/255);
const floor=(x,z)=>.1+.07*x-.065*z;
const calm={matches:false};
const {mesh,shadows}=new Function('walkSurface','terrainHeight','rgb','calm',
  source+'\nreturn {mesh:tidePlayerMesh,shadows:tidePlayerShadows}')(floor,floor,rgb,calm);
const cam={roam:{eye:[0,.1825,0]},roamSpawn:()=>({x:0,z:0,heading:0}),canStand:()=>true};
const players=['#ed9c58','#56cabb','#c5a4ef','#ef7186'].map((color,i)=>({color,id:i?String(i):'me'}));
const state={players,code:'TEST',board:{variant:1,vertices:[],edges:[]},sites:{},trails:{},robber:2};
assert.equal(mesh(0,state,{}),null);
assert.equal(mesh(0,{...state,players:players.slice(0,1)},cam),null);

let prev,wave=false,moved=false;
for(let frame=0;frame<200;frame++){
  if(frame===65)cam.roam.eye=[1,.1825,2];
  const data=mesh(frame/30,state,cam);
  const actors=shadows();
  assert.equal(actors.length,3,'only the other seats have world models');
  assert.equal(data.length%90,0);
  assert.ok(data.length/90<2000);
  for(const [n,[x,y,z,r]] of actors.entries()){
    assert.ok(Math.abs(y-floor(x,z))<1e-7);
    assert.ok(Math.abs(r-.0285)<1e-7,'shadow follows half-scale rig');
    if(prev){
      const travel=Math.hypot(x-prev[n][0],z-prev[n][2]);
      assert.ok(travel<.003,'continuous motion at 30 fps');
      if(n===0&&travel>.001)moved=true;
    }
  }
  prev=actors.slice();
  if(frame%5)continue;
  assert.ok(data.every(Number.isFinite));
  const length=data.length/actors.length;
  for(const [n,[x,y,z]] of actors.entries()){
    const colors=new Set();
    let top=-Infinity,sole=Infinity;
    for(let i=n*length;i<(n+1)*length;i+=10){
      const h=data[i+1]-y;
      top=Math.max(top,h);
      sole=Math.min(sole,data[i+1]-floor(data[i],data[i+2]));
      const radius=Math.hypot(data[i]-x,data[i+2]-z);
      if(!n&&frame<65&&radius>.02&&h>.082)wave=true;
      assert.ok(radius<.06,'limb reach scales with the body');
      colors.add('#'+[3,4,5].map(k=>Math.round(data[i+k]*255).toString(16).padStart(2,'0')).join(''));
    }
    assert.ok(top>.082 && top<.112,'standing height near .095 world units');
    assert.ok(Math.abs(sole)<.00015,'planted foot follows sloping ground');
    assert.deepEqual(colors,new Set([players[n+1].color,'#fffdf4','#172024']));
  }
}
assert.ok(wave&&moved,'the greeter waves and resumes walking');
calm.matches=true;
const still=mesh(8,state,cam).slice();
assert.deepEqual(mesh(9,state,cam),still);
assert.equal(mesh(10,state,{}),null);
assert.equal(shadows().length,0);
console.log('Half-size visitors, foot contact, shadows, identity, greeting and walking passed.');
