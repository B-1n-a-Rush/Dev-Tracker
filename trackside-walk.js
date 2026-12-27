/* Station / mapped ART-BRT stop walking-access pilot. Public data only. */
(function(){
'use strict';const C=window.TracksideWalkCore,D=window.TracksideWalkData;if(!C||!D||typeof map==='undefined')return;
const $=id=>document.getElementById(id),E=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;};
const dialog=E('dialog','walk-dialog');dialog.id='walkingAccessDialog';dialog.setAttribute('aria-labelledby','walkTitle');document.body.append(dialog);
dialog.innerHTML=`<header class="walk-head"><div><h2 id="walkTitle">Walking access</h2></div><button type="button" id="walkClose" aria-label="Close walking access">×</button></header><div class="walk-controls"><label class="walk-field">Station or route<select id="walkOrigin"></select></label><label class="walk-field">Walking time<select id="walkMinutes"><option value="5">5 minutes</option><option value="10" selected>10 minutes</option><option value="15">15 minutes</option></select></label><label class="walk-field">Walking speed<select id="walkSpeed"><option value="1.2" selected>1.2 m/s · about 2.7 mph</option><option value="0.8">0.8 m/s · about 1.8 mph</option></select></label><label class="walk-field walk-start" id="walkStartField">Walking start / mapped entrance<select id="walkStart"><option value="">Choose a connected start</option></select></label><div class="walk-field walk-start" id="walkProxyField" hidden><span>Walking start</span><span id="walkProxy" class="walk-proxy-status">Checking mapped paths…</span></div></div><p class="walk-status" id="walkStatus" role="status" aria-live="polite">Choose a station or route.</p><div class="walk-actions"><button type="button" id="walkPick" class="walk-button">Choose walking start on map</button><button type="button" id="walkRefresh" class="walk-button">Reload walking data</button><button type="button" id="walkExport" class="walk-button" disabled>Export reachable paths</button><button type="button" id="walkExportShapefile" class="walk-button" aria-haspopup="dialog" disabled>Shapefile ZIP</button><label class="walk-check"><input type="checkbox" id="walkAvoidSteps">Avoid mapped stairs</label><label class="walk-check"><input type="checkbox" id="walkInventory">Show DeKalb sidewalk inventory</label></div><div class="walk-body"><div class="walk-map" id="walkMap" aria-label="Pedestrian access map"></div><section class="walk-side"><div class="walk-origin-summary"><div id="walkOriginNote"></div><details id="walkStopPicker" class="walk-stop-picker" hidden><summary class="walk-button">Change stop</summary><select id="walkStopSelect" aria-label="Change stop"></select></details></div><div id="walkMetrics" class="walk-metrics"></div><div class="walk-legend-title">Estimated walking time</div><div class="walk-legend" id="walkLegend" aria-label="Walking time legend"></div><p class="walk-note">Planning estimate based on mapped paths. Check crossings, entrances and accessibility on site.</p><div id="walkProjects"></div><details><summary>Sources & method</summary><div id="walkSources" class="walk-source"></div><p class="walk-source">The dashed circle shows straight-line distance. Colored paths show walking time along mapped connections at the selected speed. Estimates omit slope and signal waits. Streets alone do not establish a pedestrian connection. Private, restricted and construction links are excluded. Avoiding mapped stairs does not verify step-free access.</p><p class="walk-source">Published project pins within 30 meters of a reachable path are shown regardless of Explore filters. The last connection and building entrance still need review.</p><p class="walk-source">Limited coverage means the longest connected walk in the saved data reaches less than a quarter of the requested distance. A short path can reflect a missing connection in the data. ART/BRT maps show published station areas or mapped stops. The default start is the nearest mapped path within 100 meters of the stop area. Where coverage is limited, you can check a nearby path separately. The estimate excludes the gap from the stop. Access between the two needs verification.</p></details><p class="walk-source" id="walkInventoryStatus"></p></section></div><footer class="walk-foot">© OpenStreetMap contributors · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">ODbL</a>. <span id="walkInventoryCredit">DeKalb sidewalks · CC BY 4.0</span></footer>`;
for(const[id,label]of Object.entries({walkOrigin:'Station or route',walkMinutes:'Walking time',walkSpeed:'Walking speed',walkStart:'Walking start / mapped entrance'}))$(id).setAttribute('aria-label',label);
const loader=D.create(),catalog=$('walkOrigin'),startChoice=$('walkStart');let origins=[],origin=null,bundle=null,graph=null,result=null,anchor=null,token=0,picking=false,lastFocus=null,inventoryToken=0,accessRows=[],pathStarts=new Map();
const stopPicker=$('walkStopPicker'),stopChoice=$('walkStopSelect'),proxyStatus=$('walkProxy');
let proxyStart=null,defaultProxyText='',nearbyPaths=[];
let catalogIndex=null,routeStops=new Map(),stopPickerOptions;
const selectionKey=item=>item?.route?'route:'+item.route:item?.id||'';
const stopName=item=>item.route?item.label.slice(item.route.length+3).replace(/ · planning reference$/, ''):item.label;
const transitColor='#35577f',proxyDistanceLimit=100;
let walkMap=null,layers=null,inventoryLayer=null,circle=null;
let transitLines,transitStops,transitView,transitCoverageGaps=0,limitedStops=0;
const button=(text,fn,cls='walk-button')=>{const b=E('button',cls,text);b.type='button';b.addEventListener('click',fn);return b;};
const clearWalkResults=button('Clear results',()=>{
 anchor=null;
 startChoice.value='';
 clearResults();
 if(graph&&origin)displayBase();
 if($('walkInventory').checked)void inventory();
 message(origin?.route?'Walking results cleared. Select a stop or change the walking settings to calculate again.':'Walking results cleared. Choose a walking start to calculate again.');
});
clearWalkResults.id='walkClearResults';
clearWalkResults.disabled=true;
$('walkExport').before(clearWalkResults);
const explorePaths=button('Check nearby paths',()=>{
 if(!origin?.route||!result)return;
 if(anchor?.selectedProxy||picking){anchor=proxyStart;draw();return;}
 picking=true;
 explorePaths.textContent='Cancel path selection';
 $('walkMap').classList.add('pick');
 const [x,y]=origin.point;
 walkMap.setView([y,x],17,{animate:false});
 const boundary=L.circle([y,x],{radius:proxyDistanceLimit,weight:1,color:'#a04e00',fill:false,interactive:false}).addTo(layers);
 walkMap.fitBounds(boundary.getBounds(),{padding:[15,15],maxZoom:18,animate:false});
 message('Select an orange path inside the ring to estimate from that path only. Verify the side of the street and access from the stop.');
 for(const edge of nearbyPaths){
  const points=[edge.a,edge.b].map(id=>graph.nodes.get(id).point.slice().reverse());
  const line=L.polyline(points,{color:'#b8580a',weight:6,bubblingMouseEvents:false}).addTo(layers);
  line.on('click',event=>{
   const hit=C.pickProxy(graph,origin.point,edge,[event.latlng.lng,event.latlng.lat],proxyDistanceLimit);
   if(!hit){message('Select the part of an orange path inside the 100 m ring.');return;}
   anchor=hit;
   draw();
  });
 }
});
explorePaths.id='walkOtherPaths';
explorePaths.hidden=true;
$('walkPick').after(explorePaths);
function message(text,error=false){$('walkStatus').textContent=text;$('walkStatus').classList.toggle('error',error);}
function sourceLink(root,label,url){if(!/^https:\/\//.test(url||''))return;const a=E('a','',label);a.href=url;a.target='_blank';a.rel='noopener noreferrer';root.append(a);}
function walkingOrigins(routes,stations=[]){
 const legacy=[typeof campbelltonBrt==='undefined'?null:campbelltonBrt,typeof southlakeBrt==='undefined'?null:southlakeBrt,typeof bufordArt==='undefined'?null:bufordArt,typeof northAveBrt==='undefined'?null:northAveBrt,typeof metropolitanArt==='undefined'?null:metropolitanArt,typeof clevelandAveArt==='undefined'?null:clevelandAveArt].filter(Boolean);
 const rapidA=window.TracksideRapidAStops;
 const configuredRoutes=routes.map(route=>rapidA&&(route.slug===rapidA.routeSlug||TracksideTransitCatalog.matchesName(route,'Summerhill BRT'))
  ?{...route,stops:rapidA.stops,walkingStopSource:rapidA}
  :route);
 const plans=window.TracksidePlannedStops||[];
 const matchesPlan=(route,plan)=>plan.routeNames.some(name=>TracksideTransitCatalog.matchesName(route,name));
 for(const plan of plans){
  const index=configuredRoutes.findIndex(route=>matchesPlan(route,plan));
  const existing=configuredRoutes[index];
  if(!existing)continue;
  configuredRoutes[index]={...existing,stops:plan.stops,walkingStopPlan:plan};
 }
 return C.origins(stations,configuredRoutes,legacy);
}
function originOptions(item){
 return {plannedStop:Boolean(item.stopPlan),stationName:item.route?undefined:item.label};
}
function snapshotForOrigin(item,index=catalogIndex){
 return index&&loader.matchingSnapshot(index,item.point,originOptions(item));
}
function defaultReach(item){
 const values=snapshotForOrigin(item)?.stop_reach?.[item.point.join(',')];
 return values?.[$('walkAvoidSteps').checked?1:0];
}
function reachLabel(meters){
 return C.limitedCoverage(meters,budget())?' · Limited coverage (≤'+Math.ceil(meters)+' m)':'';
}
function hasCoverage(item){return Boolean(snapshotForOrigin(item));}
function coverageGap(item){
 if(!catalogIndex)return '';
 const snapshot=snapshotForOrigin(item);
 if(!snapshot)return 'No saved path data';
 if(!item.route)return '';
 if(defaultReach(item)===null)return 'No mapped path within '+proxyDistanceLimit+' m';
 const scoped=snapshot.origins?.find(known=>C.distance(known.point,item.point)<1);
 const nearest=scoped?scoped.nearby_proxy_m:C.distance(snapshot.center,item.point)<1?snapshot.nearby_proxy_m:undefined;
 if(nearest!==undefined&&(nearest===null||nearest>proxyDistanceLimit)){
  return 'No mapped path within '+proxyDistanceLimit+' m';
 }
 return '';
}
function coverageLabel(item){
 if(item.route&&!catalogIndex)return ' · Coverage not checked';
 const gap=coverageGap(item);
 if(gap)return ' · '+gap;
 const reach=defaultReach(item);
 return !item.route&&reach===null?' · Choose start':reachLabel(reach);
}
function renderCatalog(){
 routeStops=new Map();
 const stations=E('optgroup');
 stations.label='Rail stations';
 for(const item of origins){
  if(!item.route){
   stations.append(new Option(item.label+coverageLabel(item),item.id));
   continue;
  }
  const key=selectionKey(item);
  if(!routeStops.has(key))routeStops.set(key,[]);
  routeStops.get(key).push(item);
 }
 const routes=E('optgroup');
 routes.label='ART and BRT routes';
 const names=[...routeStops.values()].map(stops=>stops[0]).sort((a,b)=>a.route.localeCompare(b.route));
 for(const item of names)routes.append(new Option(item.route,selectionKey(item)));
 const placeholder=new Option('Choose a station or route','');
 placeholder.disabled=true;
 catalog.replaceChildren(placeholder);
 if(names.length)catalog.append(routes);
 catalog.append(stations);
 catalog.value=selectionKey(origin);
}
function syncStopPicker(refresh=false){
 const options=routeStops.get(selectionKey(origin));
 stopPicker.hidden=!options||options.length<2;
 const changed=stopPickerOptions!==options;
 if(changed||refresh){
  stopPickerOptions=options;
  if(changed&&!refresh)stopPicker.open=false;
  stopChoice.replaceChildren(...(options||[]).map(item=>new Option(stopName(item)+coverageLabel(item),item.id)));
 }
 stopChoice.value=origin?.id||'';
}
function initMap(){
 if(walkMap)return;
 walkMap=L.map('walkMap',{preferCanvas:true}).setView([33.7719,-84.3871],15);
 if(typeof cartoBasemapUrl==='string')L.tileLayer(cartoBasemapUrl,{maxZoom:20,attribution:'© OpenStreetMap contributors, © CARTO'}).addTo(walkMap);
 const routePane=walkMap.createPane('walkTransitRoute');
 routePane.style.zIndex='390';
 routePane.style.pointerEvents='none';
 transitLines=L.featureGroup().addTo(walkMap);
 transitStops=L.layerGroup().addTo(walkMap);
 layers=L.layerGroup().addTo(walkMap);
 inventoryLayer=L.layerGroup().addTo(walkMap);
 walkMap.on('click',event=>{
  if(!picking||!graph||origin?.route)return;
  const hit=C.nearest(graph,[event.latlng.lng,event.latlng.lat],25);
  if(!hit){message('Click within 25 meters of a mapped path.',true);return;}
  anchor={point:hit.point,edge_id:hit.edge.id,manual:true};
  picking=false;
  $('walkMap').classList.remove('pick');
  $('walkPick').setAttribute('aria-pressed','false');
  startChoice.value='manual';
  draw();
 });
}
function transitForOrigin(selected){
 if(selected.route){
  const route=brtArtRoutes.find(item=>item.name===selected.route);
  const planningAlignment=selected.stopPlan?.alignment;
  const sourceAlignment=selected.stopSource?.alignment||planningAlignment;
  return {key:'route:'+selected.route,lines:sourceAlignment?routeLinesFromGeometry(sourceAlignment):route&&!selected.stopPlan?.hideTrackerAlignment?routePointParts(route):[],
   planningAlignment:Boolean(planningAlignment),
   stops:origins.filter(item=>item.route===selected.route)};
 }
 const station=railStations.find(item=>'rail:'+item[0]===selected.id);
 const colors=String(station?.[3]||'').split('/').map(name=>name.trim()).filter(Boolean);
 const sharesLine=names=>names.split('/').some(name=>colors.includes(name.trim()));
 const lines=railLines.filter(route=>sharesLine(route.name.replace(/ Lines?$/,''))).flatMap(routePointParts);
 const stationIds=new Set(railStations.filter(item=>sharesLine(item[3])).map(item=>'rail:'+item[0]));
 return {key:'rail:'+colors.join('/'),lines,stops:origins.filter(item=>stationIds.has(item.id))};
}
function showTransitView(fromMap){
 const next=fromMap&&transitView?transitView:transitForOrigin(origin);
 const changed=transitView?.key!==next.key;
 transitView=next;
 if(changed){
  transitLines.clearLayers();
  for(const part of next.lines)L.polyline(part,{
   pane:'walkTransitRoute',color:transitColor,dashArray:'6 5',weight:3,opacity:.72,interactive:false
  }).addTo(transitLines);
 }
 const bounds=transitLines.getBounds();
 if(origin.route)for(const item of next.stops)bounds.extend([item.point[1],item.point[0]]);
 if(changed&&origin.route&&bounds.isValid())walkMap.fitBounds(bounds,{padding:[26,26],maxZoom:15,animate:false});
 else {
  const point=[origin.point[1],origin.point[0]];
  if(!fromMap)walkMap.setView(point,15,{animate:false});
  else if(!walkMap.getBounds().contains(point))walkMap.panTo(point,{animate:false});
 }
}
function selectTransitStop(stop){
 if(origin?.id===stop.id){
  if(!result&&proxyStart)draw();
  return;
 }
 void load(stop,{fromMap:true});
}
function openTransitStop(stop,marker,choices){
 if(picking)return;
 const screenPoint=walkMap.latLngToLayerPoint(marker.getLatLng());
 const nearby=choices.filter(item=>
  walkMap.latLngToLayerPoint([item.point[1],item.point[0]]).distanceTo(screenPoint)<22);
 if(nearby.length<2){
  selectTransitStop(stop);
  return;
 }
 const menu=E('div','walk-stop-options');
 menu.append(E('strong','','Choose a stop'));
 for(const item of nearby){
  const option=button(stopName(item)+coverageLabel(item),()=>selectTransitStop(item));
  option.disabled=item.id===origin.id;
  if(option.disabled)option.setAttribute('aria-current','true');
  menu.append(option);
 }
 L.DomEvent.disableClickPropagation(menu);
 L.popup().setLatLng(marker.getLatLng()).setContent(menu).openOn(walkMap);
 menu.querySelector('button:not(:disabled)')?.focus({preventScroll:true});
}
function showTransitStops(){
 const focusedId=document.activeElement?.dataset.walkOrigin;
 transitStops.clearLayers();
 const choices=transitView.stops.filter(item=>item.route||hasCoverage(item)||item.id===origin.id);
 if(!choices.some(item=>item.id===origin.id))choices.push(origin);
 transitCoverageGaps=0;
 limitedStops=0;
 for(const item of choices){
  const selected=item.id===origin.id;
  const gap=Boolean(coverageGap(item));
  const limited=!gap&&!selected&&C.limitedCoverage(defaultReach(item),budget());
  if(limited)limitedStops++;
  if(gap&&!selected)transitCoverageGaps++;
  const description=item.label+coverageLabel(item);
  const label=description+(selected?' · current walking origin':'');
  const marker=L.marker([item.point[1],item.point[0]],{
   icon:L.divIcon({className:'walk-transit-stop'+(gap?' coverage-gap':limited?' coverage-limited':'')+(selected?' selected':''),iconSize:[22,22],iconAnchor:[11,11]}),
   title:label,alt:label,autoPanOnFocus:false,zIndexOffset:selected?500:0
  }).bindTooltip(E('span','',description),{direction:'top'});
  marker.on('click',()=>openTransitStop(item,marker,choices));
  marker.addTo(transitStops);
  const element=marker.getElement();
  element.dataset.walkOrigin=item.id;
  element.setAttribute('aria-label',label);
  element.addEventListener('keydown',event=>{
   if(event.key!=='Enter'&&event.key!==' ')return;
   L.DomEvent.stop(event);
   openTransitStop(item,marker,choices);
  });
  if(selected)element.setAttribute('aria-current','true');
  if(focusedId===item.id)element.focus({preventScroll:true});
 }
 legend();
}
function clearResults(){explorePaths.hidden=true;nearbyPaths=[];picking=false;$('walkMap').classList.remove('pick');$('walkPick').setAttribute('aria-pressed','false');result=null;accessRows=[];$('walkMetrics').replaceChildren();$('walkProjects').replaceChildren();$('walkExport').disabled=$('walkExportShapefile').disabled=clearWalkResults.disabled=true;layers?.clearLayers();inventoryLayer?.clearLayers();if(circle){walkMap.removeLayer(circle);circle=null;}legend();}
function originNotes(){
 const root=$('walkOriginNote');
 root.replaceChildren();
 root.append(E('h3','',stopName(origin)),E('p','',origin.kind));
 if(origin.stopSource){
  const {feedUrl,serviceUrl}=origin.stopSource;
  const source=E('p','walk-screenonly');
  sourceLink(source,'MARTA stop data',feedUrl);
  source.append(document.createTextNode(' · '));
  sourceLink(source,'Rapid A-Line service information',serviceUrl);
  root.append(source);
 }else if(origin.stopPlan){
  const source=E('p','walk-screenonly');
  sourceLink(source,origin.stopPlan.sourceTitle,origin.stopPlan.sourceUrl);
  root.append(source);
  if(origin.stopPlan.alignmentBasis)root.append(E('p','',origin.stopPlan.alignmentBasis));
  else if(origin.stopPlan.hideTrackerAlignment)root.append(E('p','','The published stop map differs from the Tracker alignment. Station areas are shown on their own.'));
 }
}
function sources(){const root=$('walkSources');root.replaceChildren();if(!bundle)return;const credit=$('walkInventoryCredit');
 if(bundle.provider==='atlanta')credit.textContent='City of Atlanta · Sidewalks Inventory 2021';
 if(bundle.provider==='clayton')credit.textContent='Clayton County · SidewalksTND 2022';
 const date=new Date(bundle.retrieved_at);root.append(E('p','',`Pedestrian snapshot retrieved ${Number.isNaN(+date)?'date unavailable':date.toLocaleString()}. Retrieval is not field verification. ${(graph?.edges.length||0).toLocaleString()} permitted path segments; ${(graph?.excludedWays||0).toLocaleString()} source ways excluded.`));if(['dekalb','atlanta','clayton'].includes(bundle.provider)){
 root.append(E('p','',bundle.attribution));
 sourceLink(root,'Sidewalk inventory',bundle.source_url);
 if(bundle.license_url)sourceLink(root,bundle.license,bundle.license_url);
 root.append(E('p','','Only matching sidewalk endpoints connect. Verify crossings and gaps on site.'));
 return;
}
if(bundle.data.osm3s?.timestamp_osm_base)root.append(E('p','','OSM database timestamp: '+bundle.data.osm3s.timestamp_osm_base));sourceLink(root,'OpenStreetMap data and license','https://www.openstreetmap.org/copyright');root.append(E('p','','Reload checks the published sidewalk snapshot. The DeKalb inventory overlay is a separate reference layer.'));if(bundle.source_file_sha256)sourceLink(root,'Georgia extract source · Geofabrik','https://download.geofabrik.de/north-america/us/georgia.html');sourceLink(root,'DeKalb County Sidewalk Line Network','https://www.arcgis.com/home/item.html?id=2bb7001523734166962db77d5da37347');}
function addRailStart(label,key,start){
 // At most a quarter of the longest walk can trigger a coverage warning.
 const check=C.reach(graph,start,270);
 const reach=C.maxWalkDistance(C.bandedFeatureCollection(check,{speed:1.2}));
 const option=new Option(label+reachLabel(reach),key);
 option.dataset.reach=String(reach);
 option.dataset.label=label;
 startChoice.add(option);
}
function starts(){
 if(origin.route){
  const hit=C.nearest(graph,origin.point,proxyDistanceLimit);
  proxyStart=hit?{point:hit.point,edge_id:hit.edge.id,manual:true}:null;
  const pathLabel=({dekalb:'DeKalb sidewalk',atlanta:'Atlanta sidewalk',clayton:'Clayton sidewalk'})[bundle.provider]||'Mapped path';
  defaultProxyText=proxyStatus.textContent=hit?pathLabel+' '+(hit.distance<1?'at the stop reference':Math.round(hit.distance)+' m from the stop'):'No nearby mapped path';
  return;
 }
 startChoice.replaceChildren(new Option('Choose a connected entrance, or click a path',''));
 const candidates=C.entranceCandidates(graph,origin.point);
 for(const node of candidates){
  const distance=Math.round(C.distance(node.point,origin.point));
  addRailStart('Mapped entrance · '+distance+' m from station reference',String(node.id),{node_id:node.id});
 }
 pathStarts=new Map();
 const nearby=graph.edges.map(edge=>({...C.project(origin.point,graph.nodes.get(edge.a).point,graph.nodes.get(edge.b).point),edge}))
  .filter(hit=>hit.distance<=proxyDistanceLimit).sort((a,b)=>a.distance-b.distance);
 const used=new Set();
 for(const hit of nearby){
  if(used.has(hit.edge.way_id))continue;
  used.add(hit.edge.way_id);
  const key='path:'+hit.edge.id,tags=hit.edge.tags;
  pathStarts.set(key,{point:hit.point,edge_id:hit.edge.id,manual:true});
  const name=tags.name||tags.footway||tags.highway;
  addRailStart(name+' · path proxy '+Math.round(hit.distance)+' m away',key,pathStarts.get(key));
  if(pathStarts.size===5)break;
 }
 startChoice.add(new Option('User-selected path start · entrance/boarding connection unverified','manual'));
 if(candidates.length&&origin.id.startsWith('rail:')){
  anchor={node_id:candidates[0].id};
  startChoice.value=String(candidates[0].id);
 }
}
async function load(selected,{refresh=false,fromMap=false}={}){
 const current=++token;
 inventoryToken++;
 bundle=null;graph=null;anchor=null;
 walkMap?.closePopup();
 dialog.querySelector(".walk-side").scrollTop=0;
 clearResults();
 origin=selected||null;
 proxyStart=null;
 proxyStatus.textContent='Checking mapped paths…';
 $('walkInventoryCredit').textContent='DeKalb sidewalks · CC BY 4.0';
 $('walkProxyField').hidden=!origin?.route;
 $('walkStartField').hidden=Boolean(origin?.route);
 $('walkPick').hidden=Boolean(origin?.route);
 catalog.value=selectionKey(origin);
 syncStopPicker();
 if(!origin){
  $('walkOriginNote').replaceChildren();
  $('walkPick').disabled=true;
  startChoice.replaceChildren();
  $('walkSources').replaceChildren();
  $('walkInventoryStatus').textContent='';
  transitView=null;
  transitLines?.clearLayers();
  transitStops?.clearLayers();
  transitCoverageGaps=0;
  limitedStops=0;
  legend();
  return;
 }
 originNotes();
 startChoice.replaceChildren();
 $('walkSources').replaceChildren();
 $('walkInventoryStatus').textContent='';
 message('Loading saved pedestrian paths for this station or stop…');
 $('walkPick').disabled=true;
 initMap();
 showTransitView(fromMap);
 showTransitStops();
 try{
  const index=await loader.list(refresh);
  if(current!==token||!dialog.open)return;
  if(index!==catalogIndex){
   catalogIndex=index;
   renderCatalog();
   syncStopPicker(true);
   showTransitStops();
  }
  if(origin.route&&!hasCoverage(origin)){
   proxyStatus.textContent='No saved path data';
   message('No pedestrian path data has been loaded for this stop area. Sidewalks may still be present.',true);
   return;
  }
  const data=await loader.load(origin.point,{refresh,index,...originOptions(origin)});
  if(current!==token||!dialog.open)return;
  bundle=data;
  if(!data.data.elements.length){
   proxyStatus.textContent='No mapped paths';
   sources();
   message('Saved data loaded, but no pedestrian paths are mapped in this area. Coverage is insufficient; no walkshed has been calculated.',true);
   return;
  }
  graph=C.build(data.data,{avoidSteps:$('walkAvoidSteps').checked});
  if(!graph.edges.length){
   proxyStatus.textContent='No eligible mapped paths';
   sources();
   message('Saved data loaded, but no usable pedestrian connections remain under these settings. No walkshed has been calculated.',true);
   return;
  }
  starts();
  sources();
  $('walkPick').disabled=false;
  draw();
  if($('walkInventory').checked)inventory();
 }catch(error){
  if(current!==token||!dialog.open)return;
  clearResults();
  proxyStatus.textContent='Path data unavailable';
  message('Pedestrian coverage unavailable: '+error.message+' No walkshed or zero-access conclusion has been generated.',true);
 }
}
function budget(){return Number($('walkMinutes').value)*60*Number($('walkSpeed').value);}
function legend(){window.TracksideMapLegend?.refresh();const root=$('walkLegend');root.replaceChildren();for(const band of C.timeBands)if(band.min_minutes<Number($('walkMinutes').value)){const item=E('span','',band.label);item.style.setProperty('--walk-color',band.color);root.append(item);}const other=E('span','','Other mapped paths');other.style.setProperty('--walk-color','#a8b4ac');root.append(other);if($('walkInventory').checked){const county=E('span','','County sidewalk inventory');county.style.setProperty('--walk-color','#a270ba');root.append(county);}}
function pathTooltip(feature,layer){const p=feature.properties,root=E('div','walk-path-info');root.append(E('strong','',p.name||'Mapped pedestrian path'),E('div','',p.walking_band+' walking band'),E('div','',p.walking_minutes_min.toFixed(1)+'–'+p.walking_minutes_max.toFixed(1)+' min from walking start'),E('div','',Math.round(p.walking_distance_m_min).toLocaleString()+'–'+Math.round(p.walking_distance_m_max).toLocaleString()+' m along mapped paths'));layer.bindTooltip(root,{sticky:true,direction:'top',className:'walk-path-tooltip'});layer.on('click',()=>{if(!picking)layer.openTooltip();});}
function displayBase(){layers.clearLayers();L.geoJSON({type:'FeatureCollection',features:graph.edges.map(e=>({type:'Feature',properties:{},geometry:{type:'LineString',coordinates:[graph.nodes.get(e.a).point,graph.nodes.get(e.b).point]}}))},{style:{color:'#a8b4ac',weight:2,opacity:.32},interactive:false}).addTo(layers);if(circle){walkMap.removeLayer(circle);circle=null;}if(origin.route&&!anchor)return;circle=L.circle([origin.point[1],origin.point[0]],{radius:budget(),color:'#809383',dashArray:'6 6',weight:1,opacity:.45,fill:false,interactive:false}).addTo(walkMap);}
function metric(label,value){const e=E('div','walk-metric');e.append(E('strong','',value===null?'—':Number(value).toLocaleString()),E('span','',label));return e;}
function addProjectEstimate(list,match,speed){
 const {project,meters,connector_m:connector}=match;
 const mappedMeters=Math.max(0,meters-connector);
 const mappedMinutes=mappedMeters/(speed*60);
 const estimate='About '+mappedMinutes.toFixed(1)+' min · '+Math.round(mappedMeters).toLocaleString()+' m on mapped paths';
 const gap=Math.round(connector);
 const entrance=gap>0?'Project entrance unverified · '+gap+' m from path to project pin':'Project entrance unverified';

 const row=E('div','walk-project');
 row.append(button(project.name,()=>{dialog.close();if(typeof show==='function')show(project.id);},''),
  E('small','',estimate),E('small','',entrance));
 list.append(row);

 const info=E('div','walk-path-info');
 info.append(E('strong','',project.name),E('div','',estimate),E('div','',entrance));
 const fillColor=typeof projectStatusColors==='object'
  ?projectStatusColors[project.status]||'#657365':project.color||'#657365';
 const marker=L.circleMarker([project.lat,project.lng],{
  radius:5,color:'#fff',weight:1,fillColor,fillOpacity:1
 }).bindTooltip(info,{direction:'top',className:'walk-path-tooltip'})
   .bindPopup(info.cloneNode(true)).addTo(layers);
 marker.on('popupopen',()=>marker.closeTooltip());
}
function draw(){legend();if(!graph||!origin)return;if(origin.route){
  picking=false;
  $('walkMap').classList.remove('pick');
  if(!anchor?.selectedProxy)anchor=proxyStart;
  explorePaths.hidden=true;
  proxyStatus.textContent=anchor?.selectedProxy?'Selected proxy · '+Math.round(C.distance(anchor.point,origin.point))+' m from stop':defaultProxyText;
 }
 displayBase();$('walkMetrics').replaceChildren();$('walkProjects').replaceChildren();$('walkExport').disabled=$('walkExportShapefile').disabled=clearWalkResults.disabled=true;result=null;if(!anchor){
 if(origin.route){
  const closest=C.nearest(graph,origin.point);
  message('No mapped start within '+proxyDistanceLimit+' m.'+(closest?' Closest path in this map is '+Math.ceil(closest.distance)+' m away.':'')+' Verify local sidewalks and crossings.');
  return;
 }
 message('Choose a mapped entrance or select a walking start on the map.');return;}try{result=C.reach(graph,anchor,budget());}catch(e){message(e.message,true);return;}const bands=C.bandedFeatureCollection(result,{speed:Number($('walkSpeed').value)});
 const maxReach=C.maxWalkDistance(bands);
 const limited=C.limitedCoverage(maxReach,budget());
 if(origin.route){
  nearbyPaths=limited&&!anchor.selectedProxy?C.otherPaths(graph,origin.point,result,proxyDistanceLimit):[];
  explorePaths.hidden=!anchor.selectedProxy&&!nearbyPaths.length;
  explorePaths.textContent=anchor.selectedProxy?'Use nearest path':'Check nearby paths';
 }
 L.geoJSON(bands,{style:feature=>({color:feature.properties.band_color,weight:4,opacity:.62}),onEachFeature:pathTooltip}).addTo(layers);L.circleMarker([result.startPoint[1],result.startPoint[0]],{radius:6,color:'#fff',weight:2,fillColor:'#174a83',fillOpacity:1}).bindTooltip(anchor.selectedProxy?'User-selected path proxy':origin.route?'Nearest mapped path used for the estimate':anchor.manual?'Selected pedestrian path start':'Mapped entrance used for analysis').addTo(layers);
 // Center the comparison circle on the actual walking start, not the station centroid.
 circle.setLatLng([result.startPoint[1],result.startPoint[0]]);
 const all=typeof projects==='undefined'?[]:projects,speed=Number($('walkSpeed').value);accessRows=C.projectAccess(result,all,{speed});const matches=accessRows.filter(r=>r.kind==='near_reachable_path').sort((a,b)=>a.minutes-b.minutes),radial=all.filter(p=>C.distance(result.startPoint,[p.lng,p.lat])<=budget()),housing=TracksideAreaCore.walkHousing(matches.map(r=>r.project)),unresolved=radial.length-matches.filter(r=>C.distance(result.startPoint,[r.project.lng,r.project.lat])<=budget()).length;
 $('walkMetrics').append(metric('project pins near reachable paths · entrance review needed',matches.length),metric('known homes in individual projects and phases',housing.units),metric('project pins within straight-line comparison circle',radial.length),metric('circle candidates with access unresolved',Math.max(0,unresolved)));
 const root=$('walkProjects');
 root.append(E('h3','','Projects to review'));
 for(const text of housing.notes)root.append(E('p','',text));
 if(!matches.length)root.append(E('p','',limited?'No projects matched this short path segment. Nearby connections need verification.':'No tracked projects matched the mapped paths.'));
 for(const match of matches)addProjectEstimate(root,match,speed);
 const edgeWarning=C.distance(bundle.center,result.startPoint)+budget()+30>bundle.radius_m?' Snapshot coverage may truncate this walkshed; shorten the time or move the start closer to the pilot center.':'';
 const title=limited?'Limited coverage · connected paths reach only '+Math.ceil(maxReach)+' m. Other sidewalks may exist.':$('walkMinutes').value+'-minute mapped-path walkshed.';
 message(`${title} ${anchor.selectedProxy?'Selected path proxy. The gap to the stop is excluded. Check crossings.':origin.route?'Starts on the nearest mapped path. Access from the stop needs verification.':anchor.manual?'From a user-selected path proxy. The connection to the station is unverified.':'From the selected mapped entrance.'}${edgeWarning}`);$('walkExport').disabled=$('walkExportShapefile').disabled=clearWalkResults.disabled=false;window.TracksideMapLegend?.refresh();}
async function inventory(){legend();const current=++inventoryToken;inventoryLayer?.clearLayers();if(!$('walkInventory').checked||!origin){$('walkInventoryStatus').textContent='';return;}const p=[...origin.point];$('walkInventoryStatus').textContent='Loading official DeKalb sidewalk inventory…';try{const data=await loader.sidewalks(p);if(current!==inventoryToken||!dialog.open)return;if(data.outside){$('walkInventoryStatus').textContent='The sidewalk inventory overlay covers DeKalb County only.';return;}L.geoJSON({type:'FeatureCollection',features:data.features},{style:{color:'#a270ba',weight:2,opacity:.42},interactive:false}).addTo(inventoryLayer);$('walkInventoryStatus').textContent=`DeKalb County: ${data.features.length.toLocaleString()} sidewalk features loaded${data.truncated?' · capped at 5,000; overlay is incomplete':''}. Inventory is reference only; survey vintage and crossing connectivity are not established.`;}catch(e){if(current===inventoryToken)$('walkInventoryStatus').textContent='County sidewalk overlay unavailable: '+e.message+'. The pedestrian routing source is separate.';}}
async function open({station,stop}={}){
 const opening=++token;
 if(!dialog.open){
  lastFocus=document.activeElement;
  transitView=null;
  stopPicker.open=false;
  dialog.showModal();
 }
 initMap();
 walkMap.invalidateSize();
 message('Preparing current station, route and project data…');
 try{await window.tracksideAppReady;}catch(error){
  if(opening===token&&dialog.open){clearResults();message('Tracker data is unavailable: '+error.message,true);}
  return;
 }
 if(opening!==token||!dialog.open)return;
 origins=walkingOrigins(brtArtRoutes,railStations);
 renderCatalog();
 const preferred=station?'rail:'+station[0]:stop?.id;
 const selected=origins.find(item=>item.id===preferred);
 if(stop&&!selected){
  void load(null);
  message('This stop is no longer available. Choose another station or route.',true);
  return;
 }
 if(typeof setMapLayersMenuOpen==='function')setMapLayersMenuOpen(false);
 return load(selected||origins.find(item=>item.id==='rail:North Avenue')||origins[0]);
}
function walkingStartBasis(){return anchor?.selectedProxy?'user-selected pedestrian path proxy':origin?.route?'nearest mapped pedestrian path proxy':anchor?.manual?'user-selected pedestrian path proxy':'mapped rail entrance';}
function exportPaths(){if(!result)return;const fc=C.bandedFeatureCollection(result,{speed:Number($('walkSpeed').value)});fc.metadata={origin:origin.label,start_basis:walkingStartBasis(),walking_start:result.startPoint,time_minutes:Number($('walkMinutes').value),speed_m_s:Number($('walkSpeed').value),walking_time_bands:C.timeBands,avoid_mapped_stairs:$('walkAvoidSteps').checked,source_retrieved_at:bundle.retrieved_at,source_url:bundle.source_url,license:bundle.license||'ODbL 1.0',license_url:bundle.license_url,attribution:bundle.attribution||'© OpenStreetMap contributors',limitations:'Connected mapped paths only; no confirmed building access, operational transit service, current conditions, or ADA assessment.'};const url=URL.createObjectURL(new Blob([JSON.stringify(fc)],{type:'application/geo+json'})),a=E('a');a.href=url;a.download='trackside-walking-access.geojson';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
catalog.addEventListener('change',()=>{
 const stops=routeStops.get(catalog.value);
 const selected=stops?(stops.find(hasCoverage)||stops[0]):origins.find(item=>item.id===catalog.value);
 void load(selected);
});
stopChoice.addEventListener('change',()=>{
 const stop=routeStops.get(catalog.value)?.find(item=>item.id===stopChoice.value);
 if(stop)selectTransitStop(stop);
});
startChoice.addEventListener('change',()=>{if(pathStarts.has(startChoice.value)){anchor=pathStarts.get(startChoice.value);}else if(startChoice.value==='manual'){anchor=null;draw();if(!picking)$('walkPick').click();return;}else anchor=startChoice.value?{node_id:Number(startChoice.value)}:null;draw();});
function refreshCoverageLabels(){
 if(!origin)return;
 renderCatalog();
 syncStopPicker(true);
 if(transitView)showTransitStops();
 for(const option of startChoice.options){
  if(option.dataset.reach)option.textContent=option.dataset.label+reachLabel(Number(option.dataset.reach));
 }
}
for(const id of ['walkMinutes','walkSpeed'])$(id).addEventListener('change',()=>{refreshCoverageLabels();draw();});
$('walkAvoidSteps').addEventListener('change',()=>{
 if(bundle?.data.elements.length){
  graph=C.build(bundle.data,{avoidSteps:$('walkAvoidSteps').checked});
  const prior=anchor;
  anchor=null;
  starts();
  if(origin?.route&&prior?.selectedProxy&&graph.edges.some(e=>e.id===prior.edge_id))anchor=prior;
  if(!origin?.route&&prior){
   if(prior.node_id&&graph.adj.get(prior.node_id)?.length){
    anchor=prior;
    startChoice.value=String(prior.node_id);
   }else if(prior.edge_id&&graph.edges.some(e=>e.id===prior.edge_id)){
    anchor=prior;
    startChoice.value=pathStarts.has('path:'+prior.edge_id)?'path:'+prior.edge_id:'manual';
   }else{
    anchor=null;
    startChoice.value='';
   }
  }
  sources();
 }
 refreshCoverageLabels();
 draw();
});
$('walkInventory').addEventListener('change',inventory);$('walkExport').addEventListener('click',exportPaths);$('walkExportShapefile').addEventListener('click',()=>window.TracksideShapeExport?.open('walking_paths'));$('walkRefresh').addEventListener('click',()=>load(origin,{refresh:true}));$('walkPick').addEventListener('click',()=>{if(!graph||origin?.route)return;picking=!picking;$('walkMap').classList.toggle('pick',picking);$('walkPick').setAttribute('aria-pressed',String(picking));message(picking?'Click a mapped path to choose the walking start. This does not verify its connection to the station or stop.':'Start selection canceled.');});$('walkClose').addEventListener('click',()=>dialog.close());dialog.addEventListener('close',()=>{token++;inventoryToken++;picking=false;$('walkMap').classList.remove('pick');lastFocus?.focus?.();});let backdropPress=false;dialog.addEventListener('pointerdown',e=>{backdropPress=e.target===dialog;});dialog.addEventListener('click',e=>{if(backdropPress&&e.target===dialog)dialog.close();backdropPress=false;});
const toolbar=document.querySelector('.map-toolbar');if(toolbar){const b=button('Walking access',()=>open(),'map-layers-button');b.id='walkingAccessButton';b.setAttribute('aria-controls','walkingAccessDialog');b.setAttribute('aria-haspopup','dialog');toolbar.append(b);L.DomEvent.disableClickPropagation(b);}
const stationProfile=$('stationDetail');if(stationProfile)window.TracksideOverviewActions.add(stationProfile,'walking',button('Explore station walking access',()=>{const s=typeof selectedStation==='function'?selectedStation():null;if(s)open({station:s});}));
const corridorProfile=$('corridorDetail');
let walkingCorridor,corridorStop,corridorCheck=0;
const corridorWalking=button('Explore mapped stop walking access',()=>{
 if(corridorStop)open({stop:corridorStop});
});
corridorWalking.hidden=true;
if(corridorProfile)window.TracksideOverviewActions.add(corridorProfile,'walking',corridorWalking);
async function updateCorridorAction(route){
 const published=brtArtRoutes.find(item=>item.name===route?.name);
 if(published===walkingCorridor)return;
 walkingCorridor=published;
 const check=++corridorCheck;
 corridorStop=null;
 corridorWalking.hidden=true;
 if(!published)return;
 const candidates=walkingOrigins([published]);
 if(!candidates.length)return;
 try{
  const index=await loader.list();
  if(check!==corridorCheck)return;
  corridorStop=candidates.find(stop=>snapshotForOrigin(stop,index))||candidates.find(stop=>stop.stopPlan);
  corridorWalking.hidden=!corridorStop;
  corridorWalking.textContent=corridorStop?.stopPlan?'Explore planned stop areas':'Explore mapped stop walking access';
 }catch(error){
  if(check===corridorCheck){walkingCorridor=undefined;corridorStop=candidates.find(stop=>stop.stopPlan);corridorWalking.hidden=!corridorStop;corridorWalking.textContent='Explore planned stop areas';}
 }
}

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
 const station=railStations.find(([,lat,lng])=>C.distance(stationPoint,[lng,lat])<1);
 const snapshot=await loader.load(stationPoint,{stationName:station&&station[0]+' Station'});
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
 const entries=loader.comparisonEntries(catalog,projectPoint,stopPoint);
 if(!entries.length)return {state:'outside',mapPoint:stopPoint};
 const priority={'disconnected':4,'stop-gap':3,'project-gap':2,'no-sidewalks':1};
 let best=null;
 const checked=[];
 for(const {entry} of entries){
  if(entry.origins&&best?.state==='disconnected')break;
  try{
   const snapshot=await loader.loadEntry(entry);
   if(Math.max(C.distance(projectPoint,snapshot.center),C.distance(stopPoint,snapshot.center))>snapshot.radius_m-30)continue;
   let sidewalkGraph=projectSidewalkGraphs.get(snapshot);
   if(!sidewalkGraph&&snapshot.data.elements.length){
    sidewalkGraph=C.build(snapshot.data,{sidewalksOnly:true});
    projectSidewalkGraphs.set(snapshot,sidewalkGraph);
   }
   const result=sidewalkGraph?C.busStopAssessment(sidewalkGraph,projectPoint,stopPoint):{state:'no-sidewalks',mapPoint:stopPoint};
   const source={sourceDate:snapshot.source_timestamp||snapshot.data.osm3s?.timestamp_osm_base||snapshot.retrieved_at||''};
   if(snapshot.provider&&snapshot.provider!=='osm'){
    source.sourceLabel=snapshot.attribution;
    source.sourceUrl=snapshot.source_url;
   }
   Object.assign(result,source);
   if(result.state==='found')return result;
   if(result.state==='project-gap'&&result.stopGapMeters!==null&&result.stopGapMeters<=20){
    checked.push({sidewalkGraph,snapshot,source});
   }
   if(!best||priority[result.state]>priority[best.state])best=result;
  }catch{ /* An overlapping saved snapshot may still cover this pair. */ }
 }
 if(best?.state==='project-gap'&&checked.length&&project&&window.TracksideWalkFrontage){
  frontageLookup||=window.TracksideWalkFrontage.create();
  const geometry=await frontageLookup.forProject(project,projectPoint);
  if(geometry){
   let frontage;
   for(const {sidewalkGraph,snapshot,source} of checked){
    const starts=mappedFrontageStarts(sidewalkGraph,geometry)
     .filter(({hit})=>C.distance(hit.point,snapshot.center)<=snapshot.radius_m-1);
    if(!starts.length)continue;
    const {trace}=C.busStopAssessment(sidewalkGraph,projectPoint,stopPoint,{frontageStarts:starts});
    if(trace&&(!frontage||trace.meters<frontage.trace.meters)){
     frontage={state:'found',trace:{...trace,origin:'parcel-frontage'},...source};
    }
   }
   if(frontage)return frontage;
  }
 }
 return best||{state:'unavailable',mapPoint:stopPoint};
}
window.TracksideWalkingAccess={updateCorridorAction,estimateRailEntrance,nearbyRailStations,nearbyBusStops,estimateBusStop,get legendState(){return {base:!!graph&&!!origin,result:!!result,bands:result?C.timeBands.filter(b=>b.min_minutes<Number($("walkMinutes").value)):[],inventory:!!inventoryLayer?.getLayers().length,transitAlignment:transitLines?.getLayers().length>0,planningAlignment:!!transitView?.planningAlignment,transitStops:transitStops?.getLayers().length||0,transitCoverageGaps,limitedStops,straightLine:!!circle};},open,get result(){return result;},get currentOrigin(){return origin;},get startBasis(){return result?walkingStartBasis():null;},get network(){return bundle;}};
})();
