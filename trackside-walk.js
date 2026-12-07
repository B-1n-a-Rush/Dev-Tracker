/* Station / mapped ART-BRT stop walking-access pilot. Public data only. */
(function(){
'use strict';const C=window.TracksideWalkCore,D=window.TracksideWalkData;if(!C||!D||typeof map==='undefined')return;
const $=id=>document.getElementById(id),E=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;};
const dialog=E('dialog','walk-dialog');dialog.id='walkingAccessDialog';dialog.setAttribute('aria-labelledby','walkTitle');document.body.append(dialog);
dialog.innerHTML=`<header class="walk-head"><div><h2 id="walkTitle">Walking access</h2></div><button type="button" id="walkClose" aria-label="Close walking access">×</button></header><div class="walk-controls"><label class="walk-field">Station or mapped ART/BRT stop<select id="walkOrigin"></select></label><label class="walk-field">Walking time<select id="walkMinutes"><option value="5">5 minutes</option><option value="10" selected>10 minutes</option><option value="15">15 minutes</option></select></label><label class="walk-field">Walking speed<select id="walkSpeed"><option value="1.2" selected>1.2 m/s · about 2.7 mph</option><option value="0.8">0.8 m/s · about 1.8 mph</option></select></label><label class="walk-field walk-start">Walking start / mapped entrance<select id="walkStart"><option value="">Choose a connected start</option></select></label></div><p class="walk-status" id="walkStatus" role="status" aria-live="polite">Choose a station or stop.</p><div class="walk-actions"><button type="button" id="walkPick" class="walk-button">Choose walking start on map</button><button type="button" id="walkRefresh" class="walk-button">Reload walking data</button><button type="button" id="walkExport" class="walk-button" disabled>Export reachable paths</button><button type="button" id="walkExportShapefile" class="walk-button" aria-haspopup="dialog" disabled>Shapefile ZIP</button><label class="walk-check"><input type="checkbox" id="walkAvoidSteps">Avoid mapped stairs</label><label class="walk-check"><input type="checkbox" id="walkInventory">Show DeKalb sidewalk inventory</label></div><div class="walk-body"><div class="walk-map" id="walkMap" aria-label="Pedestrian access map"></div><section class="walk-side"><div id="walkOriginNote"></div><div id="walkMetrics" class="walk-metrics"></div><div class="walk-legend-title">Estimated walking time</div><div class="walk-legend" id="walkLegend" aria-label="Walking time legend"></div><p class="walk-note">Planning estimate based on mapped paths. Check crossings, entrances and accessibility on site.</p><div id="walkProjects"></div><details><summary>Sources & method</summary><div id="walkSources" class="walk-source"></div><p class="walk-source">The dashed circle shows straight-line distance. Colored paths show walking time along mapped connections at the selected speed. Estimates omit slope and signal waits. Streets alone do not establish a pedestrian connection. Private, restricted and construction links are excluded. Avoiding mapped stairs does not verify step-free access.</p><p class="walk-source">Published project pins within 30 meters of a reachable path are shown regardless of Explore filters. The last connection and building entrance still need review.</p><p class="walk-source">ART/BRT results use mapped stops. Verify stop approval, boarding access and service separately.</p></details><p class="walk-source" id="walkInventoryStatus"></p></section></div><footer class="walk-foot">© OpenStreetMap contributors · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">ODbL</a>. DeKalb County sidewalk inventory: CC BY 4.0.</footer>`;
for(const[id,label]of Object.entries({walkOrigin:'Station or mapped ART/BRT stop',walkMinutes:'Walking time',walkSpeed:'Walking speed',walkStart:'Walking start / mapped entrance'}))$(id).setAttribute('aria-label',label);
const loader=D.create(),catalog=$('walkOrigin'),startChoice=$('walkStart');let origins=[],origin=null,bundle=null,graph=null,result=null,anchor=null,token=0,picking=false,lastFocus=null,inventoryToken=0,accessRows=[],pathStarts=new Map();
let walkMap=null,layers=null,inventoryLayer=null,circle=null;
const button=(text,fn,cls='walk-button')=>{const b=E('button',cls,text);b.type='button';b.addEventListener('click',fn);return b;};
const clearWalkResults=button('Clear results',()=>{
 anchor=null;
 startChoice.value='';
 clearResults();
 if(graph&&origin)displayBase();
 if($('walkInventory').checked)void inventory();
 message('Walking results cleared. Choose a walking start to calculate again.');
});
clearWalkResults.id='walkClearResults';
clearWalkResults.disabled=true;
$('walkExport').before(clearWalkResults);
function message(text,error=false){$('walkStatus').textContent=text;$('walkStatus').classList.toggle('error',error);}
function sourceLink(root,label,url){if(!/^https:\/\//.test(url||''))return;const a=E('a','',label);a.href=url;a.target='_blank';a.rel='noopener noreferrer';root.append(a);}
function buildOrigins(){const legacy=[typeof campbelltonBrt==='undefined'?null:campbelltonBrt,typeof southlakeBrt==='undefined'?null:southlakeBrt,typeof bufordArt==='undefined'?null:bufordArt,typeof northAveBrt==='undefined'?null:northAveBrt,typeof metropolitanArt==='undefined'?null:metropolitanArt,typeof clevelandAveArt==='undefined'?null:clevelandAveArt].filter(Boolean);origins=C.origins(typeof railStations==='undefined'?[]:railStations,typeof brtArtRoutes==='undefined'?[]:brtArtRoutes,legacy);catalog.replaceChildren();const placeholder=E('option','','Choose a station or mapped stop');placeholder.value='';catalog.append(placeholder);for(const item of origins){const o=E('option','',item.label);o.value=item.id;catalog.append(o);}}
function initMap(){if(walkMap)return;walkMap=L.map('walkMap',{preferCanvas:true}).setView([33.7719,-84.3871],15);if(typeof cartoBasemapUrl==='string')L.tileLayer(cartoBasemapUrl,{maxZoom:20,attribution:'© OpenStreetMap contributors, © CARTO'}).addTo(walkMap);layers=L.layerGroup().addTo(walkMap);inventoryLayer=L.layerGroup().addTo(walkMap);walkMap.on('click',event=>{if(!picking||!graph)return;const p=[event.latlng.lng,event.latlng.lat],hit=C.nearest(graph,p,25);if(!hit){message('Click within 25 meters of a gray or green mapped path.',true);return;}anchor={point:hit.point,edge_id:hit.edge.id,manual:true};picking=false;$('walkMap').classList.remove('pick');$('walkPick').setAttribute('aria-pressed','false');startChoice.value='manual';draw();});}
function clearResults(){picking=false;$('walkMap').classList.remove('pick');$('walkPick').setAttribute('aria-pressed','false');result=null;accessRows=[];$('walkMetrics').replaceChildren();$('walkProjects').replaceChildren();$('walkExport').disabled=$('walkExportShapefile').disabled=clearWalkResults.disabled=true;layers?.clearLayers();inventoryLayer?.clearLayers();if(circle){walkMap.removeLayer(circle);circle=null;}legend();}
function originNotes(){const root=$('walkOriginNote');root.replaceChildren();root.append(E('h3','',origin.label),E('p','',origin.kind));if(origin.route)root.append(E('p','walk-screenonly','Results are for this stop.'));}
function sources(){const root=$('walkSources');root.replaceChildren();if(!bundle)return;const date=new Date(bundle.retrieved_at);root.append(E('p','',`Pedestrian snapshot retrieved ${Number.isNaN(+date)?'date unavailable':date.toLocaleString()}. Retrieval is not field verification. ${(graph?.edges.length||0).toLocaleString()} permitted path segments; ${(graph?.excludedWays||0).toLocaleString()} source ways excluded.`));if(bundle.data.osm3s?.timestamp_osm_base)root.append(E('p','','OSM database timestamp: '+bundle.data.osm3s.timestamp_osm_base));sourceLink(root,'OpenStreetMap data and license','https://www.openstreetmap.org/copyright');root.append(E('p','','Reload checks the published sidewalk snapshot. The DeKalb inventory overlay is a separate reference layer.'));if(bundle.source_file_sha256)sourceLink(root,'Georgia extract source · Geofabrik','https://download.geofabrik.de/north-america/us/georgia.html');sourceLink(root,'DeKalb County Sidewalk Line Network','https://www.arcgis.com/home/item.html?id=2bb7001523734166962db77d5da37347');}
function starts(){startChoice.replaceChildren();const blank=E('option','','Choose a connected entrance, or click a path');blank.value='';startChoice.append(blank);const candidates=C.entranceCandidates(graph,origin.point);for(const n of candidates){const o=E('option','',`Mapped entrance · ${Math.round(C.distance(n.point,origin.point))} m from station reference`);o.value=String(n.id);startChoice.append(o);}pathStarts=new Map();const nearby=graph.edges.map(edge=>({...C.project(origin.point,graph.nodes.get(edge.a).point,graph.nodes.get(edge.b).point),edge})).filter(h=>h.distance<=100).sort((a,b)=>a.distance-b.distance);const used=new Set();for(const hit of nearby){if(used.has(hit.edge.way_id))continue;used.add(hit.edge.way_id);const key='path:'+hit.edge.id;pathStarts.set(key,{point:hit.point,edge_id:hit.edge.id,manual:true});const option=E('option','',Math.round(hit.distance)+' m to '+(hit.edge.tags.name||hit.edge.tags.footway||hit.edge.tags.highway)+' · station/boarding connection unverified');option.value=key;startChoice.append(option);if(pathStarts.size===5)break;}const custom=E('option','','User-selected path start · entrance/boarding connection unverified');custom.value='manual';startChoice.append(custom);if(candidates.length&&origin.id.startsWith('rail:')){anchor={node_id:candidates[0].id};startChoice.value=String(candidates[0].id);}else{anchor=null;startChoice.value='';}}
async function load(refresh=false){const current=++token;inventoryToken++;bundle=null;graph=null;anchor=null;clearResults();origin=origins.find(o=>o.id===catalog.value);if(!origin)return;originNotes();startChoice.replaceChildren();$('walkSources').replaceChildren();$('walkInventoryStatus').textContent='';message('Loading saved pedestrian paths for this station or stop…');$('walkPick').disabled=true;initMap();walkMap.setView([origin.point[1],origin.point[0]],15);try{const data=await loader.load(origin.point,{refresh});if(current!==token||!dialog.open)return;bundle=data;if(!data.data.elements.length){sources();message('Saved data loaded, but no pedestrian paths are mapped in this area. Coverage is insufficient; no walkshed has been calculated.',true);return;}graph=C.build(data.data,{avoidSteps:$('walkAvoidSteps').checked});if(!graph.edges.length){sources();message('Saved data loaded, but no usable pedestrian connections remain under these settings. No walkshed has been calculated.',true);return;}starts();sources();$('walkPick').disabled=false;draw();if($('walkInventory').checked)inventory();}catch(error){if(current!==token||!dialog.open)return;clearResults();message('Pedestrian coverage unavailable: '+error.message+' No walkshed or zero-access conclusion has been generated.',true);}}
function budget(){return Number($('walkMinutes').value)*60*Number($('walkSpeed').value);}
function legend(){window.TracksideMapLegend?.refresh();const root=$('walkLegend');root.replaceChildren();for(const band of C.timeBands)if(band.min_minutes<Number($('walkMinutes').value)){const item=E('span','',band.label);item.style.setProperty('--walk-color',band.color);root.append(item);}const other=E('span','','Other mapped paths');other.style.setProperty('--walk-color','#a8b4ac');root.append(other);if($('walkInventory').checked){const county=E('span','','County sidewalk inventory');county.style.setProperty('--walk-color','#a270ba');root.append(county);}}
function pathTooltip(feature,layer){const p=feature.properties,root=E('div','walk-path-info');root.append(E('strong','',p.name||'Mapped pedestrian path'),E('div','',p.walking_band+' walking band'),E('div','',p.walking_minutes_min.toFixed(1)+'–'+p.walking_minutes_max.toFixed(1)+' min from walking start'),E('div','',Math.round(p.walking_distance_m_min).toLocaleString()+'–'+Math.round(p.walking_distance_m_max).toLocaleString()+' m along mapped paths'));layer.bindTooltip(root,{sticky:true,direction:'top',className:'walk-path-tooltip'});layer.on('click',()=>{if(!picking)layer.openTooltip();});}
function displayBase(){layers.clearLayers();L.geoJSON({type:'FeatureCollection',features:graph.edges.map(e=>({type:'Feature',properties:{},geometry:{type:'LineString',coordinates:[graph.nodes.get(e.a).point,graph.nodes.get(e.b).point]}}))},{style:{color:'#a8b4ac',weight:2,opacity:.65},interactive:false}).addTo(layers);L.circleMarker([origin.point[1],origin.point[0]],{radius:7,color:'#fffefa',weight:2,fillColor:'#6b4fb3',fillOpacity:1}).bindTooltip(origin.label).addTo(layers);if(circle)walkMap.removeLayer(circle);circle=L.circle([origin.point[1],origin.point[0]],{radius:budget(),color:'#809383',dashArray:'6 6',weight:1,fill:false,interactive:false}).addTo(walkMap);}
function metric(label,value){const e=E('div','walk-metric');e.append(E('strong','',Number(value).toLocaleString()),E('span','',label));return e;}
function draw(){legend();if(!graph||!origin)return;displayBase();$('walkMetrics').replaceChildren();$('walkProjects').replaceChildren();$('walkExport').disabled=$('walkExportShapefile').disabled=clearWalkResults.disabled=true;result=null;if(!anchor){message('Choose a mapped entrance or select a walking start on the map.');return;}try{result=C.reach(graph,anchor,budget());}catch(e){message(e.message,true);return;}L.geoJSON(C.bandedFeatureCollection(result,{speed:Number($('walkSpeed').value)}),{style:feature=>({color:feature.properties.band_color,weight:5,opacity:1}),onEachFeature:pathTooltip}).addTo(layers);L.circleMarker([result.startPoint[1],result.startPoint[0]],{radius:6,color:'#fff',weight:2,fillColor:'#174a83',fillOpacity:1}).bindTooltip(anchor.manual?'Selected pedestrian path start':'Mapped entrance used for analysis').addTo(layers);
 // Center the comparison circle on the actual walking start, not the station centroid.
 circle.setLatLng([result.startPoint[1],result.startPoint[0]]);
 const all=typeof projects==='undefined'?[]:projects;accessRows=C.projectAccess(result,all,{speed:Number($('walkSpeed').value)});const matches=accessRows.filter(r=>r.kind==='near_reachable_path').sort((a,b)=>a.minutes-b.minutes),radial=all.filter(p=>C.distance(result.startPoint,[p.lng,p.lat])<=budget()),units=matches.reduce((n,r)=>n+(typeof residentialUnitsFor==='function'?residentialUnitsFor(r.project):Number(r.project.residentialUnits)||0),0),unresolved=radial.length-matches.filter(r=>C.distance(result.startPoint,[r.project.lng,r.project.lat])<=budget()).length;
 $('walkMetrics').append(metric('project pins near reachable paths · entrance review needed',matches.length),metric('residential units in those candidates',units),metric('project pins within straight-line comparison circle',radial.length),metric('circle candidates with access unresolved',Math.max(0,unresolved)));
 const root=$('walkProjects');root.append(E('h3','','Projects to review'));if(!matches.length)root.append(E('p','','No tracked projects matched the mapped paths.'));for(const r of matches){const row=E('div','walk-project');row.append(button(r.project.name,()=>{dialog.close();if(typeof show==='function')show(r.project.id);},''),E('small','',`About ${r.minutes.toFixed(1)} min on mapped paths + ${Math.round(r.connector_m)} m unverified final connection`));root.append(row);L.circleMarker([r.project.lat,r.project.lng],{radius:5,color:'#fff',weight:1,fillColor:typeof projectStatusColors==='object'?(projectStatusColors[r.project.status]||'#657365'):(r.project.color||'#657365'),fillOpacity:1}).bindTooltip(r.project.name+' · entrance review needed').addTo(layers);}
 const edgeWarning=C.distance(bundle.center,result.startPoint)+budget()+30>bundle.radius_m?' Snapshot coverage may truncate this walkshed; shorten the time or move the start closer to the pilot center.':'';message(`${$('walkMinutes').value}-minute mapped-path walkshed. ${anchor.manual?'Start is on a path. The station or stop connection needs review.':'From the selected mapped entrance.'}${edgeWarning}`);$('walkExport').disabled=$('walkExportShapefile').disabled=clearWalkResults.disabled=false;window.TracksideMapLegend?.refresh();}
async function inventory(){legend();const current=++inventoryToken;inventoryLayer?.clearLayers();if(!$('walkInventory').checked||!origin){$('walkInventoryStatus').textContent='';return;}const p=[...origin.point];$('walkInventoryStatus').textContent='Loading official DeKalb sidewalk inventory…';try{const data=await loader.sidewalks(p);if(current!==inventoryToken||!dialog.open)return;if(data.outside){$('walkInventoryStatus').textContent='The sidewalk inventory overlay covers DeKalb County only.';return;}L.geoJSON({type:'FeatureCollection',features:data.features},{style:{color:'#a270ba',weight:2,opacity:.55},interactive:false}).addTo(inventoryLayer);$('walkInventoryStatus').textContent=`DeKalb County: ${data.features.length.toLocaleString()} sidewalk features loaded${data.truncated?' · capped at 5,000; overlay is incomplete':''}. Inventory is reference only; survey vintage and crossing connectivity are not established.`;}catch(e){if(current===inventoryToken)$('walkInventoryStatus').textContent='County sidewalk overlay unavailable: '+e.message+'. The pedestrian routing source is separate.';}}
async function open(options={}){lastFocus=document.activeElement;if(!dialog.open)dialog.showModal();initMap();walkMap.invalidateSize();message('Preparing current station, route and project data…');try{await window.tracksideAppReady;}catch(error){clearResults();message('Tracker data is unavailable: '+error.message,true);return;}if(!dialog.open)return;buildOrigins();const preferred=options.station?'rail:'+options.station[0]:options.route?origins.find(o=>o.route===options.route.name)?.id:null;catalog.value=preferred||origins.find(o=>o.id==='rail:North Avenue')?.id||origins[0]?.id||'';if(options.route&&!preferred){catalog.value='';$('walkPick').disabled=true;startChoice.replaceChildren();$('walkSources').replaceChildren();origin=null;graph=null;bundle=null;clearResults();message('This route has no mapped stops.',true);$('walkOriginNote').replaceChildren(E('h3','',options.route.name),E('p','','Choose another station or mapped stop.'));return;}if(typeof setMapLayersMenuOpen==='function')setMapLayersMenuOpen(false);return load();}
function exportPaths(){if(!result)return;const fc=C.bandedFeatureCollection(result,{speed:Number($('walkSpeed').value)});fc.metadata={origin:origin.label,walking_start:result.startPoint,time_minutes:Number($('walkMinutes').value),speed_m_s:Number($('walkSpeed').value),walking_time_bands:C.timeBands,avoid_mapped_stairs:$('walkAvoidSteps').checked,source_retrieved_at:bundle.retrieved_at,source_url:bundle.source_url,license:'ODbL 1.0',attribution:'© OpenStreetMap contributors',limitations:'Connected mapped paths only; no confirmed building access, operational transit service, current conditions, or ADA assessment.'};const url=URL.createObjectURL(new Blob([JSON.stringify(fc)],{type:'application/geo+json'})),a=E('a');a.href=url;a.download='trackside-walking-access.geojson';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
catalog.addEventListener('change',()=>load());startChoice.addEventListener('change',()=>{if(pathStarts.has(startChoice.value)){anchor=pathStarts.get(startChoice.value);}else if(startChoice.value==='manual'){anchor=null;message('Choose walking start on map, then click a mapped path.');}else anchor=startChoice.value?{node_id:Number(startChoice.value)}:null;draw();});for(const id of ['walkMinutes','walkSpeed'])$(id).addEventListener('change',draw);
$('walkAvoidSteps').addEventListener('change',()=>{if(!bundle?.data.elements.length)return;graph=C.build(bundle.data,{avoidSteps:$('walkAvoidSteps').checked});if(anchor?.node_id&&!graph.adj.get(anchor.node_id)?.length)anchor=null;sources();draw();});$('walkInventory').addEventListener('change',inventory);$('walkExport').addEventListener('click',exportPaths);$('walkExportShapefile').addEventListener('click',()=>window.TracksideShapeExport?.open('walking_paths'));$('walkRefresh').addEventListener('click',()=>load(true));$('walkPick').addEventListener('click',()=>{if(!graph)return;picking=!picking;$('walkMap').classList.toggle('pick',picking);$('walkPick').setAttribute('aria-pressed',String(picking));message(picking?'Click a mapped path to choose the walking start. This does not verify its connection to the station or stop.':'Start selection canceled.');});$('walkClose').addEventListener('click',()=>dialog.close());dialog.addEventListener('close',()=>{token++;inventoryToken++;picking=false;$('walkMap').classList.remove('pick');lastFocus?.focus?.();});let backdropPress=false;dialog.addEventListener('pointerdown',e=>{backdropPress=e.target===dialog;});dialog.addEventListener('click',e=>{if(backdropPress&&e.target===dialog)dialog.close();backdropPress=false;});
const toolbar=document.querySelector('.map-toolbar');if(toolbar){const b=button('Walking access',()=>open(),'map-layers-button');b.id='walkingAccessButton';b.setAttribute('aria-controls','walkingAccessDialog');b.setAttribute('aria-haspopup','dialog');toolbar.append(b);L.DomEvent.disableClickPropagation(b);}
const stationBody=$('stationDetail')?.querySelector('.detail-body');if(stationBody)stationBody.append(button('Explore station walking access',()=>{const s=typeof selectedStation==='function'?selectedStation():null;if(s)open({station:s});},'walk-button walk-entry'));
const corridorBody=$('corridorDetail')?.querySelector('.detail-body');if(corridorBody)corridorBody.append(button('Explore mapped stop walking access',()=>{const c=typeof selectedCorridor==='function'?selectedCorridor():null;if(c)open({route:c.route});},'walk-button walk-entry'));

const projectEntranceGraphs=new WeakMap();
const projectSidewalkGraphs=new WeakMap();
const frontageStartsByGraph=new WeakMap();
let frontageLookup;
function mappedFrontageStarts(graph,geometry){
 let byGeometry=frontageStartsByGraph.get(graph);
 if(!byGeometry)frontageStartsByGraph.set(graph,byGeometry=new WeakMap());
 if(!byGeometry.has(geometry))byGeometry.set(geometry,window.TracksideWalkFrontage.starts(graph,geometry));
 return byGeometry.get(geometry);
}
async function estimateRailEntrance(projectPoint,stationPoint){
 const snapshot=await loader.load(stationPoint);
 if(C.distance(projectPoint,snapshot.center)>snapshot.radius_m)return null;
 let graph=projectEntranceGraphs.get(snapshot);
 if(!graph){graph=C.build(snapshot.data);projectEntranceGraphs.set(snapshot,graph);}
 return C.railEntranceAccess(graph,projectPoint,stationPoint);
}
function nearbyRailStations(projectPoint){
 return railStations.map(([name,lat,lng,lines])=>{
  const point=[lng,lat];
  return {name:name+' Station',point,lines,meters:C.distance(projectPoint,point)};
 }).sort((a,b)=>a.meters-b.meters);
}
let busStops=null,busStopsPending=null;
async function activeBusStops(){
 if(busStops&&Date.now()-busStops.checkedAt<60000)return busStops;
 if(!busStopsPending){
  busStopsPending=(async()=>{
   const api=window.tracksideSupabase,Bus=window.TracksideBusCore;
   if(!api||!Bus)throw Error('Bus stop inventory is unavailable.');
   const active=(await api.listLocalBusNetworks()).find(network=>network.is_active);
   if(!active)throw Error('No active local bus stop inventory is available.');
   const key=active.fingerprint+':'+active.updated_at;
   let stops=busStops?.key===key?busStops.stops:null;
   if(!stops){
    const shared=window.TracksideLocalBus?.network;
    const network=shared?.fingerprint===active.fingerprint?shared:await api.getLocalBusNetwork(active.fingerprint);
    const routes=Bus.routes(network.data,window.TRACKSIDE_BUS_MODE_REFERENCE,active.mode_overrides);
    stops=C.localBusStops(network.data,routes);
   }
   busStops={key,stops,name:active.map_name,verified:active.verification_status==='confirmed',checkedAt:Date.now()};
   return busStops;
  })().finally(()=>{busStopsPending=null;});
 }
 return busStopsPending;
}
async function nearbyBusStops(projectPoint){
 const {stops,name,verified}=await activeBusStops();
 return {name,verified,stops:stops.map(stop=>({...stop,meters:C.distance(projectPoint,stop.point)}))
  .filter(stop=>stop.meters<=804.672).sort((a,b)=>a.meters-b.meters).slice(0,5)};
}
async function estimateBusStop(projectPoint,stopPoint,project){
 let catalog;
 try{catalog=await loader.list();}catch{return {state:'unavailable',mapPoint:stopPoint};}
 // Keep the endpoints and their allowed snap offsets inside the saved area.
 const entries=catalog.snapshots.map(entry=>({entry,distance:Math.max(C.distance(projectPoint,entry.center),C.distance(stopPoint,entry.center))}))
  .filter(({entry,distance})=>entry.radius_m-distance>=30).sort((a,b)=>a.distance-b.distance);
 if(!entries.length)return {state:'outside',mapPoint:stopPoint};
 const priority={'disconnected':4,'stop-gap':3,'project-gap':2,'no-sidewalks':1};
 let best=null;
 const checked=[];
 for(const {entry} of entries.slice(0,3)){
  try{
   const snapshot=await loader.load(entry.center);
   if(Math.max(C.distance(projectPoint,snapshot.center),C.distance(stopPoint,snapshot.center))>snapshot.radius_m-30)continue;
   let sidewalkGraph=projectSidewalkGraphs.get(snapshot);
   if(!sidewalkGraph&&snapshot.data.elements.length){
    sidewalkGraph=C.build(snapshot.data,{sidewalksOnly:true});
    projectSidewalkGraphs.set(snapshot,sidewalkGraph);
   }
   const result=sidewalkGraph?C.busStopAssessment(sidewalkGraph,projectPoint,stopPoint):{state:'no-sidewalks',mapPoint:stopPoint};
   result.sourceDate=snapshot.source_timestamp||snapshot.data.osm3s?.timestamp_osm_base||'';
   if(result.state==='found')return result;
   if(result.state==='project-gap'&&result.stopGapMeters!==null&&result.stopGapMeters<=20){
    checked.push({sidewalkGraph,snapshot,sourceDate:result.sourceDate});
   }
   if(!best||priority[result.state]>priority[best.state])best=result;
  }catch{ /* An overlapping saved snapshot may still cover this pair. */ }
 }
 if(best?.state==='project-gap'&&checked.length&&project&&window.TracksideWalkFrontage){
  frontageLookup||=window.TracksideWalkFrontage.create();
  const geometry=await frontageLookup.forProject(project,projectPoint);
  if(geometry){
   let frontage;
   for(const {sidewalkGraph,snapshot,sourceDate} of checked){
    const starts=mappedFrontageStarts(sidewalkGraph,geometry)
     .filter(({hit})=>C.distance(hit.point,snapshot.center)<=snapshot.radius_m-1);
    if(!starts.length)continue;
    const {trace}=C.busStopAssessment(sidewalkGraph,projectPoint,stopPoint,{frontageStarts:starts});
    if(trace&&(!frontage||trace.meters<frontage.trace.meters)){
     frontage={state:'found',trace:{...trace,origin:'parcel-frontage'},sourceDate};
    }
   }
   if(frontage)return frontage;
  }
 }
 return best||{state:'unavailable',mapPoint:stopPoint};
}
window.TracksideWalkingAccess={estimateRailEntrance,nearbyRailStations,nearbyBusStops,estimateBusStop,get legendState(){return {base:!!graph&&!!origin,result:!!result,bands:result?C.timeBands.filter(b=>b.min_minutes<Number($("walkMinutes").value)):[],inventory:!!inventoryLayer?.getLayers().length};},open,get result(){return result;},get currentOrigin(){return origin;},get network(){return bundle;}};
})();
