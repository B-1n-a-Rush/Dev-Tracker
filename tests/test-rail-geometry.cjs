const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const runtime=fs.existsSync(path.resolve(__dirname,'../outputs/index.html'))
  ?path.resolve(__dirname,'../outputs'):path.resolve(__dirname,'..');
const html=fs.readFileSync(path.join(runtime,'index.html'),'utf8');
const context=vm.createContext({window:{}});
vm.runInContext(fs.readFileSync(path.join(runtime,'trackside-rail-geometry.js'),'utf8'),context);
const routeSetup=html.slice(html.indexOf('const railGeometry='),html.indexOf('const sharedRailPairs='));
const stationSetup=html.slice(html.indexOf('const railStations='),html.indexOf("document.getElementById('stationDetail').insertAdjacentHTML"));
const {lines,stations,source}=JSON.parse(vm.runInContext(routeSetup+stationSetup+
  'JSON.stringify({lines:railLines,stations:railStations,source:railGeometry.source})',context));
const xy=([lat,lng])=>[lng*111320*Math.cos(33.8*Math.PI/180),lat*111132];
function distance(point,from,to){
  const [x,y]=xy(point),[ax,ay]=xy(from),[bx,by]=xy(to),dx=bx-ax,dy=by-ay;
  const t=dx||dy?Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy))):0;
  return Math.hypot(x-ax-dx*t,y-ay-dy*t);
}
test('Operating rail references use the bundled curves and keep their shared service names',()=>{
  assert.equal(source.effectiveDate,'2026-08-22');
  assert.deepEqual(lines.map(r=>r.name),['Red Line','Gold Line','Red / Gold Lines','Blue Line','Green Line','Blue / Green Lines']);
  assert.equal(lines.filter(r=>r.sharedColors?.length===2).length,2);
  assert(lines.every(r=>r.lines.every(part=>part.length>=25)));
  assert.deepEqual(lines[3].lines[0].at(-1),lines[5].lines[0][0]);
  assert.deepEqual(lines[4].lines[0].at(-1),lines[5].lines[0][0]);
  assert.deepEqual(lines[3].lines[1][0],lines[5].lines[0].at(-1));
});
test('Official station points are close to the service alignments, including Lenox',()=>{
  assert.equal(stations.length,38);
  assert.equal(new Set(stations.map(s=>s[4])).size,38);
  assert.deepEqual(stations.find(s=>s[0]==='Lenox').slice(1),[33.8454,-84.35811,'Gold','510023']);
  for(const [name,lat,lng] of stations){
    const closest=Math.min(...lines.flatMap(r=>r.lines.flatMap(p=>p.slice(1).map((b,i)=>distance([lat,lng],p[i],b)))));
    assert(closest<20,name+' is '+closest.toFixed(1)+' m from the nearest rail alignment');
  }
});
test('Rail geometry loads before map setup and the bus source link uses the title column',()=>{
  assert(html.indexOf('<script src="./trackside-rail-geometry.js?')>=0);
  assert(html.indexOf('<script src="./trackside-rail-geometry.js?')<html.indexOf('const railGeometry='));
  const dataStatus=fs.readFileSync(path.join(runtime,'trackside-data-status-ui.js'),'utf8');
  assert(dataStatus.includes("querySelector('.coord-head > div'),'bus','Network version and source coverage'"));
});
