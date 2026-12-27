// Run after installing snapshots. Only --write updates the picker metadata.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const C=require('../trackside-walk-core.js');
const loader=require('../trackside-walk-data.js').create({core:C});
const root=path.resolve(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const catalog=JSON.parse(read('walk-data/catalog.json'));
const context={window:{}};
for(const file of ['trackside-planned-stops.js','trackside-rapid-a-stops.js'])
 vm.runInNewContext(read(file),context);
const rapid=context.window.TracksideRapidAStops;
const html=read('index.html');
const stations=vm.runInNewContext(html.match(/const railStations=(\[[\s\S]*?\n\]);/)[1]);
const northAve=vm.runInNewContext('('+html.match(/const northAveBrt=(\{[\s\S]*?\n\});/)[1]+')');
const points=[];
for(const plan of [...context.window.TracksidePlannedStops,rapid]){
 for(const stop of plan.stops)points.push({
  route:plan===rapid?'MARTA Rapid A-Line (Summerhill)':plan.routeNames.find(n=>n.includes('C-Line'))||plan.routeNames[0],name:stop.name,
  point:[stop.lng,stop.lat],plannedStop:plan!==rapid
 });
}
// The estimator still offers North Ave's planning references near the alignment.
// Use its legacy-stop distance check rather than treating them as built stops.
for(const stop of C.origins([],[{name:northAve.name,points:northAve.points}],[northAve])){
 points.push({route:stop.route,name:stop.label.split(' · ')[1],point:stop.point});
}
for(const [name,lat,lng] of stations)points.push({route:'Rail stations',name,stationName:name+' Station',point:[lng,lat],rail:true});
const snapshots=new Map(),rows=[];
for(const area of catalog.snapshots)delete area.stop_reach;
for(const stop of points){
 const area=loader.matchingSnapshot(catalog,stop.point,stop);
 if(!area){
  rows.push({route:stop.route,name:stop.name,source:'no snapshot',reach:null,avoid:null});
  continue;
 }
 if(!snapshots.has(area))snapshots.set(area,[]);
 snapshots.get(area).push(stop);
}
// At most two graphs for one area are in memory at a time. The longest
// selectable walk is 1,080 m. A shorter budget can only truncate these paths.
function inspect(graph,stop){
 const entrance=stop.rail&&C.entranceCandidates(graph,stop.point)[0];
 const hit=C.nearest(graph,stop.point,100);
 const start=entrance?{node_id:entrance.id}:hit?{point:hit.point,edge_id:hit.edge.id}:null;
 if(!start)return {reach:null,closest:C.nearest(graph,stop.point)?.distance??null};
 const result=C.reach(graph,start,1080);
 const reach=C.maxWalkDistance(C.bandedFeatureCollection(result,{speed:1.2}));
 const ways=new Set(result.segments.map(s=>s.edge.way_id));
 const crossing=result.segments.some(s=>s.edge.tags.footway==='crossing');
 return {reach,otherPaths:!stop.rail&&C.limitedCoverage(reach,720)&&C.otherPaths(graph,stop.point,result).length>0,offset:C.distance(stop.point,result.startPoint),ways:ways.size,crossing,
  origin:entrance?'entrance':stop.rail?'manual proxy candidate':'nearest path'};
}
for(const [area,stops] of snapshots){
 const data=JSON.parse(read(area.file)).data;
 const graph=C.build(data),stairs=graph.edges.some(e=>e.tags.highway==='steps');
 const withoutSteps=stairs?C.build(data,{avoidSteps:true}):graph;
 for(const stop of stops){
  const report=inspect(graph,stop);
  const avoid=stairs?inspect(withoutSteps,stop):report;
  rows.push({route:stop.route,name:stop.name,source:area.provider||'osm',...report,avoid:avoid.reach,avoidOrigin:avoid.origin});
  // A rail path proxy is only a candidate until the user chooses it.
  const automatic=r=>stop.rail&&r.origin!=='entrance'?null:r.reach;
  (area.stop_reach??={})[stop.point.join(',')]=[automatic(report),automatic(avoid)];
 }
}
const short=r=>C.limitedCoverage(r.reach,720);
if(process.argv.includes('--json'))console.log(JSON.stringify(rows));
else{
 for(const route of new Set(rows.map(r=>r.route))){
  const group=rows.filter(r=>r.route===route);
  console.log(route,group.length,'checked,',group.filter(short).length,'limited,',group.filter(r=>r.reach===null).length,'no start');
  for(const r of group.filter(r=>short(r)||r.reach===null))
   console.log('  ',r.name,r.source,r.reach===null?'no start':Math.ceil(r.reach)+' m, '+r.ways+' ways, '+Math.round(r.offset)+' m to start'+(r.crossing?', mapped crossing':''));
 }
}
if(process.argv.includes('--write')){
 if(rows.some(row=>row.source==='no snapshot'))throw Error('Missing walking snapshots. The catalog was not changed.');
 fs.writeFileSync(path.join(root,'walk-data/catalog.json'),JSON.stringify(catalog,null,2)+'\n');
}
