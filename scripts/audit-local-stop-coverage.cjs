// Check every served stop in a prepared local bus network against the same
// sidewalk rules as Compare walking access. This does not establish a trip.
'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const C=require('../trackside-walk-core'),B=require('../trackside-bus-core');
const loader=require('../trackside-walk-data').create({core:C});
const catalog=require('../walk-data/catalog.json');
function audit(network){
 const ctx={window:{}};
 vm.runInNewContext(fs.readFileSync(path.join(root,'trackside-bus-mode-reference.js'),'utf8'),ctx);
 const routes=B.routes(network.data,ctx.window.TRACKSIDE_BUS_MODE_REFERENCE,network.mode_overrides);
 const stops=C.localBusStops(network.data,routes),areas=new Map();
 const groups=new Map(routes.filter(r=>r.mode==='local_bus').map(r=>[r.number,[]]));
 for(const stop of stops){
  stop.routes.forEach(r=>groups.get(r).push(stop));
  for(const {entry} of loader.comparisonEntries(catalog,stop.point,stop.point)){
   if(!areas.has(entry))areas.set(entry,[]);
   areas.get(entry).push(stop);
  }
 }
 for(const [area,points] of areas){
  const data=require('../trackside-walk-data').unpack(JSON.parse(fs.readFileSync(path.join(root,area.file),'utf8'))).data;
  if(!data.elements.length)continue;
  const graph=C.build(data,{sidewalksOnly:true});
  graph.edges=graph.edges.filter(e=>e.tags.footway==='sidewalk');
  for(const s of points){
   s.covered=true;
   if(!C.nearest(graph,s.point,20))continue;
   s.sidewalk=true;
   if(!area.origins)s.original=true;
  }
 }
 function stats(stops){
  return {stops:stops.length,withSidewalk:stops.filter(s=>s.sidewalk).length,
   additional:stops.filter(s=>s.sidewalk&&!s.original).length,
   noNearbySidewalk:stops.filter(s=>s.covered&&!s.sidewalk).length,outside:stops.filter(s=>!s.covered).length};
 }
 return {network:network.map_name,summary:stats(stops),routes:[...groups].map(([route,s])=>({route,...stats(s)}))};
}
if(require.main===module){
 const file=process.argv[2]||path.join(root,'work/local-bus-preview/network.json');
 const report=audit(JSON.parse(fs.readFileSync(file,'utf8')));
 console.log(JSON.stringify(report,null,2));
}
module.exports={audit};
