const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const view=require('../trackside-map-view-core');
const capital=require('../trackside-coordination-views-core');
const D=require('../trackside-infrastructure-dates');
const L=require('../trackside-land-core');
const sources=require('../trackside-infrastructure-sources');
const C=require('../trackside-walk-core');
const loader=require('../trackside-walk-data').create({core:C});
const catalog=require('../walk-data/catalog.json');
const root=path.resolve(__dirname,'..');

test('Share view keeps public infrastructure scope and omits staff data',()=>{
 const base={v:1,map:[33.76,-84.39,12],layers:{infrastructure:true}};
 for(const kind of ['rail','rapid']){
  const infra={search:'Mill',dates:'finish-only',program:'fulton-tsplost',category:'Sidewalks',
   jurisdiction:'Fulton',municipality:'East Point',alignment:{kind,route:{id:'104',name:'Transit corridor'}},
   start:'2026-01-02',finish:'2027-08-01',distance:'804.672',includeComplete:true,includeLongRange:true,
   includePossible:true,overlapOnly:true,permits:false,panel:true};
  assert.deepEqual(view.decode(view.encode({...base,infrastructure:{...infra,staffNotes:'private'}})).infrastructure,infra);
 }
 const old={search:'sidewalk',dates:'missing'};
 assert.deepEqual(view.decode(view.encode({...base,infrastructure:old})).infrastructure,old);
 for(const invalid of [{start:'2026-02-29'},{dates:'unlisted'},{alignment:{kind:'rail',route:{}}},{distance:'0'}]){
  assert.throws(()=>view.normalize({...base,infrastructure:invalid}));
 }
});

test('Every infrastructure source uses the same date buckets and distinct timing flags',()=>{
 const today=Date.UTC(2026,11,19);
 const cases=[['both-known','2026-01-01','2027-01-01'],['start-only','2026-01-01',null],
  ['finish-only',null,'2026-12-01'],['both',null,null],['invalid','2026-12-01','2026-01-01']];
 for(const [key] of cases){
  assert.equal(capital.normalize({v:1,route:'rapid:example',screen:key}).screen,key);
  assert(D.impactFilters.some(([name])=>name===key));
  assert(!D.timingAllowed(key,'Utility work permits'));
 }
 for(const source of sources){
  if(source.kind==='utility-permit')continue;
  const rows=cases.map(([key,start,finish])=>({source,id:key,start,finish,
    manualSchedule:{construction_start:start,construction_finish:finish}}));
  for(const r of rows){
   assert.equal(D.dateKind(r),r.id,source.id);
   assert.deepEqual(Object.keys(D.dateLabels).filter(k=>D.matchesFilter(r,k,today)),[r.id]);
  }
  const breakdown=D.scheduleCounts([...rows,{id:'permit',permit:true,start:'2026-12-01',finish:'2026-12-10'}],today);
  assert.deepEqual(Object.values(breakdown.dates),[1,1,1,1,1]);
  assert.equal(breakdown.permits,1);
  assert.deepEqual(breakdown.overdue,['finish-only']);
  assert.deepEqual(breakdown.issues,['finish-only','invalid']);
  assert.match(D.scheduleSummary(rows[1]),/^Start only/);
  assert.match(D.scheduleSummary(rows[2]),/^Finish only/);
 }
});

test('Raw dates respect program semantics, including the Fulton recovery data',()=>{
 const f=require('../trackside-fulton-snapshot.json'),src=sources.find(s=>s.kind==='fulton');
 const rows=L.joinFulton(f.projects,f.points).map(z=>L.infrastructure(z,src)).filter(r=>r.geometry&&!r.complete);
 const stats=D.scheduleCounts(rows,Date.UTC(2026,11,19));
 assert(stats.dates['finish-only']>0);
 assert.equal(stats.dates.both+stats.dates['finish-only'],rows.length);
 assert(stats.overdue.length>0&&stats.overdue.length<=stats.dates['finish-only']);
 for(const source of sources){
  const row={source,start:'2027-01-01',finish:'2028-01-01'};
  if(source.kind==='utility-permit'){row.permit=true;assert.equal(D.dateKind(row),'permit');continue;}
  if(['watershed','splost'].includes(source.kind))row.raw={CONSTRUCTION_START_DATE:row.start};
  const expected=['fulton','clayton'].includes(source.kind)?'finish-only':
   ['arc','clayton-resurfacing'].includes(source.kind)?'both':
   ['watershed','splost'].includes(source.kind)?'start-only':'both-known';
  assert.equal(D.dateKind(row),expected,source.id);
 }
});

test('Every ART/BRT stop loads a real network. Start and gap markers match the 100 m rule',()=>{
 const stops={window:{}};
 for(const file of ['trackside-planned-stops.js','trackside-rapid-a-stops.js']){
  require('node:vm').runInNewContext(fs.readFileSync(path.join(root,file),'utf8'),stops);
 }
 const plans=stops.window.TracksidePlannedStops;
 const rapid=stops.window.TracksideRapidAStops;
 const graphs=new Map(),gaps=[];
 let total=0,limited=0;
 const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
 const northAve=require('node:vm').runInNewContext('('+html.match(/const northAveBrt=(\{[\s\S]*?\n\});/)[1]+')');
 const legacy={stops:northAve.stops.map(([name,lat,lng])=>({name,lat,lng}))};
 for(const plan of [...plans,rapid,legacy]){
  for(const stop of plan.stops){
   total++;
   const point=[stop.lng,stop.lat];
   const plannedStop=plan!==rapid&&plan!==legacy;
   const area=loader.matchingSnapshot(catalog,point,{plannedStop});
   assert(area,stop.name);
   if(!graphs.has(area.file)){
    const bytes=fs.readFileSync(path.join(root,area.file));
    if(area.origins)assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),area.sha256,area.file);
    graphs.set(area.file,C.build(JSON.parse(bytes).data));
   }
   const graph=graphs.get(area.file),hit=C.nearest(graph,point,100);
   if(plannedStop){
    const origin=area.origins.find(o=>C.distance(o.point,point)<1);
    assert.equal(origin.nearby_proxy_m,hit?.distance??null,stop.name);
   }
   const saved=area.stop_reach[point.join(',')];
   if(!hit){assert.equal(saved[0],null);gaps.push(stop.name);continue;}
   const result=C.reach(graph,{point:hit.point,edge_id:hit.edge.id,manual:true},720);
   const max=C.maxWalkDistance(C.bandedFeatureCollection(result,{speed:1.2}));
   assert.equal(C.limitedCoverage(saved[0],720),C.limitedCoverage(max,720),stop.name);
   if(C.limitedCoverage(max,720))limited++;
   assert(result.segments.length>0,stop.name);
   assert(C.distance(result.startPoint,point)<=100);
   if(area.provider&&area.provider!=='osm'){
    for(const fc of [C.featureCollection(result),C.bandedFeatureCollection(result,{speed:1.2})]){
     assert(fc.features.every(f=>f.properties.sidewalk_id!=null&&!('osm_way_id' in f.properties)));
    }
   }
  }
 }
 assert.equal(total,168);
 assert.equal(limited,26);
 assert.deepEqual(gaps,['Greenbriar Transit Hub','Harris Street · 1','Harris Street · 2']);
});

test('Rail path snapshots cover every station and only accept a distant match by station name',()=>{
 const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
 const stations=require('node:vm').runInNewContext(html.match(/const railStations=(\[[\s\S]*?\n\]);/)[1]);
 assert.equal(stations.length,38);
 for(const [name,lat,lng] of stations){
  const point=[lng,lat],stationName=name+' Station';
  const area=loader.matchingSnapshot(catalog,point,{stationName});
  assert(area,stationName);
  assert.equal(area.stop_reach[point.join(',')].length,2);
  if(name==='Lenox'){
   assert.equal(area.name,stationName);
   assert.equal(loader.matchingSnapshot(catalog,point),undefined);
   assert.equal(loader.matchingSnapshot({snapshots:[{...area,radius_m:300}]},point,{stationName}),undefined);
  }
 }
 assert.equal(C.limitedCoverage(null,720),false);
 assert.equal(C.limitedCoverage(179,720),true);
 assert.equal(C.limitedCoverage(180,720),false);
 assert.equal(C.limitedCoverage(179,360),false);
});
