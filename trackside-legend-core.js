/* Shared, geometry-free descriptions for on-screen and printed map keys. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.TracksideLegendCore=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
const statusColors={Planning:'#7b61c7',Construction:'#f4a261',Complete:'#3d9bd1',Postponed:'#a77515',Canceled:'#687481',Unknown:'#737c79'};
const infraColors={'Traffic control permits':'#a34736','Utility work permits':'#80459c','Utilities':'#2670ad','Trails & paths':'#44803e','Sidewalks':'#c45b91','Bikeways':'#168e93','Streetscape':'#9162b4','Signals & safety':'#b77a14','Roads & bridges':'#b85d35','Transit':'#3853a4','Other':'#6a7570'};
const color=(v,fallback='#136647')=>/^#[0-9a-f]{6}$/i.test(String(v||''))?v:fallback;
const row=(label,kind,paint,note='',extra={})=>({label:String(label||''),kind,color:color(paint),note,...extra});
const keySymbols={
 development:row('Development','status-palette',statusColors.Construction,'',{colors:[statusColors.Planning,statusColors.Construction,statusColors.Complete]}),
 cluster:row('Project cluster','cluster','#cfe3ff'),
 station:row('Rail station','ring','#14251e'),
 service:row('Existing transit','line','#174a83'),
 bus:row('Local bus','line','#486b91'),
 corridor:row('Planned transit corridor','dash','#174a83')
};
const surroundingProjects=row('Surrounding projects','dot',statusColors.Planning,'',{faded:true});
const unique=items=>[...new Set(items||[])];
const routes=items=>(items||[]).map(r=>row(r.name||r.line_name,r.dashed?'dash':'line',r.color||r.line_color,r.mode||'',{
 ...(r.sharedColors?{colors:r.sharedColors.map(c=>color(c))}:{}),
 ...(r.dashed&&r.dashArray?{dashArray:r.dashArray}:{})
}));
const group=(id,title,rows,note='',fold=false)=>({id,title,rows,note,fold});
function main(s={}){
 const groups=[];
 const contextAreas=[s.cityContext&&'the city boundary',s.stationContext&&'the selected station buffer',s.routeContext&&'the selected route area',s.reachContext&&'the selected Reach zone',s.studyContext&&'the study boundary'].filter(Boolean);
 const contextBoundary=contextAreas.length>1?'one or more selected areas':contextAreas[0];
 if(s.projects){const rows=unique(s.projectStatuses||['Construction','Planning','Complete']).filter(k=>statusColors[k]).map(k=>row(k,'dot',statusColors[k]));if(s.clustered&&!s.projectEmpty)rows.push({...keySymbols.cluster,label:'Grouped projects',note:'Number shows project count. Darker blue means more projects.'});if(contextBoundary)rows.push(surroundingProjects);
 groups.push(group('projects','Development',rows,s.projectEmpty?'Enabled; no filtered project pins are currently shown.':
  contextBoundary?'Solid pins match this view. Surrounding projects are faded outside '+contextBoundary+'.':''));}
 if(s.rail)groups.push(group('rail','MARTA rail lines',routes(s.railRoutes),'Paired colors identify shared rail segments.',true));
 if(s.stations)groups.push(group('stations','Rail stations',[keySymbols.station]));
 if(s.reach?.enabled){
  const marks=[row('Mapped zone boundary','area','#51429a')];
  if(s.reach.transfers)marks.push(row('GTFS transfer reference','dot','#a4510f'));
  if(s.reach.nearby)marks.push(row('Nearby project','ring','#a4510f','Up to ¼ mile outside the mapped zone'));
  groups.push(group('reach','MARTA Reach',marks));
 }
 const service=(s.routes||[]).filter(r=>r.existing),rapid=(s.routes||[]).filter(r=>!r.existing);
 if(service.length)groups.push(group('service','Existing streetcar',routes(service)));
 if(rapid.length)groups.push(group('rapid','Planned transit corridors · BRT / ART / LRT',routes(rapid),'Dashed alignment = high-capacity transit project; the line does not indicate a construction date.',true));
 if(s.bus?.enabled){groups.push(group('bus','Local bus routes',routes(s.bus.routes),s.bus.loaded?'':'Enabled; waiting for route data.',true));if(s.bus.stops)groups.push(group('busStops','Local bus stops',[row('Stop location','ring','#305b4a')],s.bus.zoom<14?'Stops appear at zoom 14 or closer.':'Stops follow the route filter and map view.'));}
 if(s.sr2t?.enabled)groups.push(group('sr2t','Safe Routes to Transit',unique(s.sr2t.statuses).map(k=>row(k,'walk',statusColors[k]||statusColors.Unknown)),s.sr2t.count?'One walking figure at each linked stop. Hover or select to highlight its site group.':'Enabled; no linked published stop markers are shown.'));
 if(s.infrastructure?.enabled){const cats=unique(s.infrastructure.categories);const rows=cats.map(k=>row(k,/ permits$/.test(k)?'dash':'line',infraColors[k]||infraColors.Other));if(s.infrastructure.activity?.includes('active'))rows.push(row('Reviewed active segment','line','#006b63'));if(s.infrastructure.activity?.includes('scheduled'))rows.push(row('Reviewed scheduled segment','dash','#ad5100'));if(s.infrastructure.activity?.length)rows.push(row('Remaining project alignment','line','#b5b9bb','Work here is unverified.'));if(cats.some(k=>!/ permits$/.test(k)))rows.push(row('Under construction now','line','#6a7570'),row('Estimated current window','dash','#6a7570','Long dashes or hollow points.'),row('Other phases','dash','#6a7570','Short dashes.'),row('Long-range plan','dots','#6a7570'),row('Point or area geometry','area','#6a7570','Published location; may not be a work footprint.'));groups.push(group('infrastructure','Public infrastructure',rows,cats.length?'Color = project type. Solid / dashed styling applies to lines and polygon outlines.':'Enabled; no mapped projects loaded for the current filters.',true));}
 if(s.parcels)groups.push(group('parcels','Tax parcels',[row('Parcel boundary','area','#49665a')],s.zoom<16?'Parcel display starts at zoom 16.':'Tax boundaries are not surveyed work limits.'));
 if(s.boundaries)groups.push(group('boundaries','Service-area boundaries',[row('County','dash','#136647'),row('City of Atlanta','dash','#365d8d')]));
 if(s.cities)groups.push(group('cities','Municipal boundaries',[row('City limits','dash','#66517d')]));
 if(s.stationBuffer)groups.push(group('stationBuffer','Station distance',[row('Straight-line radius','area','#174a83')],'Proximity does not establish walking access.'));
 if(s.study)groups.push(group('study','Study area',[row('Selected study area','area','#174a83')]));
 if(s.search)groups.push(group('search','Search selection',[row('Search pin','pin','#174a83'),...(s.searchParcel?[row('Selected parcel','area','#174a83')]:[])],'A parcel pin is a representative interior point, not a surveyed entrance.'));
 return {title:'Map key',context:'Enabled layers · some symbols appear only when zoomed in.',groups};
}
function bus(s={}){
 const groups=[group('busRoute','Selected local bus route',routes(s.route?[s.route]:[]),s.loaded?'':'Choose a loaded route.')];
 const markers={
  traffic:row('Traffic control permit','dot','#a34736','Check restrictions and actual work with the issuing agency.'),
  permit:row('Permitted utility work','dot','#80459c','Verify dates and any closures with the issuing agency.'),
  'under-construction':row('Under construction now','dot','#126652'),
  'estimated-current':row('Estimated current window','dot','#ae6300','Dashed work area. Verify activity with the agency.'),
  other:row('Other project location','dot','#c56b2d'),
  fallback:row('Point fallback','dot','#8063a1','Lower-confidence project location.')
 };
 if(s.potential)groups.push(group('impacts','Potential impact — review needed',[row('Screened route segment','impact',s.route?.color||s.route?.line_color),row('Nearby / intersecting stop','ring','#bd6b2f'),...(s.markerKinds||['other','fallback']).map(k=>markers[k]).filter(Boolean)],'Proximity may reflect a crossing, bridge or unrelated work; it does not establish a closure, delay or detour.'));
 if(s.stops)groups.push(group('stops','Other route stops',[row('Stop location','ring','#526c5a')],'All-stop display starts at zoom 14.'));
 return {title:'Map key',context:'Selected route, directions, patterns and project filters.',groups};
}
function walking(s={}){
 const rows=(s.bands||[]).map(b=>row(b.label,'line',b.color));if(s.base)rows.push(row('Other mapped paths','line','#a8b4ac'));
 if(s.straightLine??s.base)rows.push(row('Straight-line comparison','dash','#809383'));
 if(s.result)rows.push(row('Walking start','dot','#174a83'),...['Planning','Construction','Complete'].map(k=>row(k+' project candidate','dot',statusColors[k])));
 if(s.inventory)rows.push(row('County sidewalk inventory','line','#a270ba'));
 const transit=[];
 if(s.transitAlignment)transit.push(row(s.planningAlignment?'MARTA planning alignment (approximate)':'Transit alignment','dash','#35577f'));
 if(s.transitStops>1+(s.transitCoverageGaps||0)+(s.limitedStops||0))transit.push(row('Choose a station or stop','ring','#174a83'));
 if(s.limitedStops)transit.push(row('Limited connected paths','gap-ring','#a65309'));
 if(s.transitCoverageGaps)transit.push(row('Stop with a pedestrian data gap','gap-ring','#68768a'));
 if(s.transitStops)transit.push(row('Selected station or stop','dot','#6b4fb3'));
 return {title:'Walking map key',context:'Walking time along connected mapped paths, not distance bands.',groups:[
  group('walking','Estimated walking time',rows,'Missing paths, crossings and entrances remain uncertain. Estimates do not certify safe or ADA-accessible access.'),
  group('transit','Transit route',transit)
 ]};
}
function hotspots(s={}){
 const groups=[group('routes','Shown route alignments',routes((s.routes||[]).map(r=>({...r,dashed:true}))),'',true)];
 const rows=[];if(s.overlap)rows.push(row('Potential schedule overlap','dot','#b85d35'));if(s.unknown)rows.push(row('Timing unknown','ring','#697386'));if(s.outside)rows.push(row('Outside comparison window','dot','#667d9b'));if(s.geometry)rows.push(row('Selected published geometry','area','#172e26'));
 groups.push(group('screening','Screening locations',rows,'Markers are calculated screening locations, not confirmed work sites. Unknown timing does not establish an overlap; proximity does not establish a service disruption.'));
 return {title:'Map key',context:'The current hotspot filters.',groups};
}
function briefing(s={}){
 const route=s.route||{},rows=s.rows||[],types=unique(rows.map(x=>x.state));return{title:'Map key',context:'Only the selected route and infrastructure in this briefing.',groups:[group('route','Selected route',routes([{...route,dashed:route.kind==='rapid'}])),group('screening','Infrastructure screening',[...(types.includes('overlap')?[row('Potential schedule overlap','line','#b85d35')]:[]),...(types.includes('outside')?[row('Outside comparison window','line','#667d9b')]:[]),...(types.some(x=>x!=='overlap'&&x!=='outside')?[row('Other nearby infrastructure','line','#718d76')]:[])],'Schedule overlap and proximity require review. Neither confirms a closure, detour or service interruption. Published geometry may be a planning area or representative point.')]};
}
return {color,row,routes,main,bus,walking,hotspots,briefing,keySymbols,statusColors,infraColors};
});
