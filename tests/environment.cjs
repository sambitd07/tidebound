// Exercise automatic daylight and local weather without GPU or wall-clock timing.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = name => fs.readFileSync(path.join(__dirname,'../src',name),'utf8');

function scene(randomValue, reduced=false) {
  const page = vm.createContext({
    matchMedia:() => ({matches:reduced}),
    randomValue
  });
  page.window = page;
  vm.runInContext('Math.random = () => randomValue',page);
  vm.runInContext(read('tide-light.js'),page);
  vm.runInContext(read('tide-weather.js'),page);
  return vm.runInContext('({light:TideLight, sample:tideWeather, label:tideWeatherLabel})',page);
}

const {light,sample,label} = scene(.25);
const initial = light.at(0);
const fullDay = [];
for (let t=0;t<=720;t++) {
  const data = light.uniforms(t);
  assert.equal(data.length,12);
  assert.ok(data.every(Number.isFinite));
  assert.ok(Math.abs(Math.hypot(...data.slice(0,3))-1)<1e-6);
  assert.ok(data[1]>0 && data[3]>=0 && data[3]<=1);
  fullDay.push(light.current());
}
assert.ok(Math.abs(initial.phase-light.current().phase)<1e-6);
assert.ok(fullDay.some(frame=>frame.daylight>.9));
assert.ok(fullDay.some(frame=>frame.daylight<.1));
assert.ok(fullDay.some(frame=>frame.golden>.9 && frame.phase<.5));
assert.ok(fullDay.some(frame=>frame.golden>.9 && frame.phase>.5));

function dryFrame(frame) {
  assert.equal(frame.length,4);
  assert.ok(frame.every(value => value>=0 && value<=1));
  assert.equal(frame[0],0,'Weather channel 0 must remain unused');
  assert.equal(frame[3],0,'Weather channel 3 must remain unused');
  return [...frame];
}
const seen = new Set();
const history = [];
for (let t=0;t<14400;t++) {
  const frame = dryFrame(sample(t));
  if (t<20) assert.equal(label(t),'clear');
  seen.add(label(t));
  if (t%60===0) history.push(frame);
}
assert.deepEqual([...seen].sort(),['breezy','clear','cloudy','mist']);
const replay = history.map((_,i)=>dryFrame(sample(i*60)));
assert.deepEqual(replay,history,'Rewinding should replay the same weather');
const other = scene(.75);
assert.notDeepEqual(history.map((_,i)=>dryFrame(other.sample(i*60))),history,
  'Two local seeds should produce different weather');
const reduced = scene(.25,true);
for (let t=0;t<14400;t+=10) {
  assert.equal(reduced.label(t),'clear');
  dryFrame(reduced.sample(t));
}
console.log('Automatic day/night, randomized dry weather, replay and reduced motion passed.');
