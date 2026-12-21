/* Local service network, route-wide construction screening and the existing admin coordination workflow. */
(function(){
'use strict';
const C=window.TracksideBusCore,D=window.TracksideLandCore,T=window.TracksideCoordinationCore,A=window.TracksideLand,api=window.tracksideSupabase,reference=window.TRACKSIDE_BUS_MODE_REFERENCE;if(!C||!A||!api||typeof map==='undefined'||typeof L==='undefined')return;
const $=id=>document.getElementById(id),N=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;},P=t=>N('p','land-note',t),B=(t,fn)=>{const e=N('button','land-button',t);e.type='button';e.addEventListener('click',fn);return e;},admin=()=>typeof supabaseAdmin!=='undefined'&&supabaseAdmin&&!(typeof pendingInviteActivation!=='undefined'&&pendingInviteActivation);
function link(t,url){const a=N('a','land-link',t);a.href=D.http(url);a.target='_blank';a.rel='noopener noreferrer';return a;}
function field(label,id,choices,parent){const l=N('label','land-field',label),e=N(choices?'select':'input');e.id=id;if(choices)for(const[v,t]of choices)e.add(new Option(t,v));else e.className='bus-input';l.append(e);parent.append(l);return e;}
const ui=window.TracksideBusViewState.create();
const networkControls=N('div');
networkControls.innerHTML='<label class="map-layer-option"><span class="map-layer-copy"><strong>Local Bus Routes</strong><small id="localBusLayerHelp">Load an imported service network</small></span><input type="checkbox" id="layerLocalBus"></label><label class="land-field">Find a local bus route<input type="search" class="bus-input" id="localBusMapSearch" placeholder="Route number or name" aria-describedby="localBusMapSearchStatus"></label><label class="land-field">Show on map<select id="localBusMapRoute"><option value="">All local bus routes</option></select></label><p class="bus-layer-note" id="localBusMapSearchStatus" role="status" hidden></p><label class="land-check"><input type="checkbox" id="layerLocalBusStops"> Local bus stops</label><p class="bus-layer-note" id="localBusStopHelp">Zoom in to see stops.</p>';
const launch=B('Routes & construction impacts',()=>open());launch.id='openLocalBusImpacts';launch.classList.add('land-wide');networkControls.append(launch);
$('mapExistingRouteOptions').after(networkControls);
const adminEntry=B('Manage local bus network & impacts',()=>{$('closeAuthModal').click();open(true);});adminEntry.id='adminLocalBusNetwork';adminEntry.hidden=!admin();$('adminRouteManager').before(adminEntry);
const dialog=N('dialog','coord-dialog bus-dialog');dialog.id='localBusWorkspace';dialog.setAttribute('aria-labelledby','localBusTitle');
dialog.innerHTML='<div class="coord-head"><div><h2 id="localBusTitle">Local bus construction impacts</h2></div><button type="button" class="land-button" id="closeLocalBusWorkspace" aria-label="Close local bus workspace">×</button></div><div class="coord-scroll"><p id="busMessage" class="land-message" role="status"></p><div id="busControls" class="bus-controls"></div><div id="busRouteSummary" class="bus-route-header"></div><div class="land-actions bus-workspace-actions"><button type="button" class="land-button" id="busRefresh">Refresh sources</button><button type="button" class="land-button" id="busFit">Fit route</button></div><div id="busStats" class="bus-summary-grid"></div><details id="busWindowsSection"><summary id="busWindowsSummary">Route-wide combined construction windows</summary><div id="busCombinedWindows" class="bus-windows" aria-label="Route-wide simultaneous construction windows"></div></details><div class="bus-grid" id="busResultsGrid"><section><div id="busImpactMap" class="bus-map" aria-label="Selected local bus route, potentially affected segments, stops and projects"></div><p id="busMapMessage" class="bus-stop-message"></p><label class="land-check"><input type="checkbox" id="busShowStops"> Show route stops (zoom 14+)</label><p class="land-note">Dashed segments and outlined stops show potential impacts.</p><div id="busFindingDetail" class="bus-detail"></div></section><section><h3 id="busResultsTitle">Potentially affected construction</h3><div class="land-actions bus-export-actions" role="group" aria-label="Export findings"><span>Export findings</span><button type="button" class="land-button" id="busExport" disabled>CSV</button><button type="button" class="land-button" id="busExportShapefile" aria-haspopup="dialog" disabled>Shapefile ZIP</button></div><div id="busFindingList" class="bus-list"></div><div id="busPagination" class="land-actions bus-pagination"></div><details id="busSavedNotes" hidden><summary>Saved follow-ups outside the current screening</summary><div id="busSavedNotesList"></div></details></section></div><section id="busTimeline" class="bus-timeline" aria-label="Construction projects affecting the selected route"></section><details class="bus-coverage"><summary>Sources & method</summary><div id="busRouteSource"></div><div id="busNetworkMeta" class="bus-meta"></div><div id="busCoverage"></div><p class="land-note">Screening uses the full route and stop data, including stops hidden at this zoom. Distance defaults to 250 feet. Work limits take priority over corridors and approximate project points. Nearby work, crossings and access conditions require review.</p><p class="land-note">Combined windows require overlapping construction dates on the same route. Dates may be estimated. Service hours are outside this analysis.</p></details><details id="busNetworkManagement" class="bus-management" hidden><summary>Administrator: import & manage network versions</summary><div id="busImportArea"></div><div id="busVersionEditor"></div></details></div>';
document.body.append(dialog);
$('busMessage').remove();const summaryHost=N('div');summaryHost.id='busReactSummary';$('busRouteSummary').before(summaryHost);for(const id of ['busRouteSummary','busStats','busWindowsSection'])$(id).remove();const resultsHost=N('div');resultsHost.id='busReactResults';$('busFindingList').before(resultsHost);$('busFindingList').remove();$('busPagination').remove();
$('busControls').classList.remove('bus-controls');
const secondaryHost=N('div');secondaryHost.id='busSecondaryControls';
const advancedHost=N('div'),activeHost=N('div');
secondaryHost.append(advancedHost,activeHost);
summaryHost.before(secondaryHost);
const routeActions=$('busFit').parentElement;
const narrowBus=typeof matchMedia==='function'?matchMedia('(max-width: 780px)'):null;
function placeSecondaryFilters(){
 if(narrowBus?.matches){
  $('busResultsGrid').after(advancedHost);
  $('busImpactMap').before(routeActions);
 }else if(advancedHost.parentElement!==secondaryHost){
  activeHost.before(advancedHost);
  $('busResultsGrid').before(routeActions);
 }
}
placeSecondaryFilters();narrowBus?.addEventListener('change',placeSecondaryFilters);
const reactHosts={source:$('busRouteSource'),advanced:advancedHost,active:activeHost,controls:$('busControls'),summary:summaryHost,results:resultsHost,timeline:$('busTimeline')};let viewMounted=false,viewLoading=null;
async function ensureView(){if(viewMounted)return true;if(viewLoading)return viewLoading;viewLoading=window.TracksideEditorReact.load().then(()=>{window.TracksideEditorReact.bus(reactHosts,{getSnapshot:ui.getSnapshot,subscribe:ui.subscribe,input:ui.input,focus:ui.focus,select:id=>selectFinding(id),page:value=>{page=Math.max(0,Math.min(value,Math.ceil(visible.length/20)-1));renderList();},window:w=>{if(!canLeave())return;dirty=false;selected=w.ids[0];dateStart.value=w.start;dateFinish.value=w.finish;page=0;render();},clear:()=>{if(!canLeave())return;dirty=false;clearFilters();},http:D.http});viewMounted=true;return true;}).catch(error=>{const root=reactHosts.controls;root.replaceChildren(P('Bus controls could not load: '+error.message),B('Retry bus controls',ensureView));return false;}).finally(()=>viewLoading=null);return viewLoading;}

const networkChoice=ui.control('Network version','busNetworkVersion',[]),routeChoice=ui.control('Local bus route','busRoute',[]),directionChoice=ui.control('Direction','busDirection',[['','All directions']]),patternChoice=ui.control('Pattern','busPattern',[['','All patterns']]),distanceChoice=ui.control('Screening distance','busDistance',[['30.48','100 feet'],['76.2','250 feet'],['152.4','500 feet'],['402.336','¼ mile'],['804.672','½ mile'],['1609.344','1 mile']]),scheduleChoice=ui.control('Timing','busSchedule',[['','All timing'],...window.TracksideInfrastructureDates.impactFilters]),categoryChoice=ui.control('Project type','busProjectType',[['','All types']]),dateStart=ui.control('Construction range: from','busDateStart',null),dateFinish=ui.control('Construction range: through','busDateFinish',null),agencyChoice=ui.control('Responsible agency','busAgency',[['','All agencies']]),jurisdictionChoice=ui.control('Jurisdiction','busJurisdiction',[['','All four']]),statusChoice=ui.control('Coordination status (staff)','busReviewStatus',[['','All statuses'],...Object.entries(C.statuses)]),decisionChoice=ui.control('Impact review (staff)','busDecisionFilter',[['','All findings'],['potential','Potential / review needed'],['confirmed','Staff-confirmed potential impact'],['dismissed','Dismissed by staff']]);
distanceChoice.value='76.2';dateStart.placeholder=dateFinish.placeholder='YYYY, YYYY-MM or YYYY-MM-DD';patternChoice.parentElement.hidden=true;
const mainRoutes=L.featureGroup(),mainStops=L.featureGroup(),mainRenderer=L.canvas({pane:'transitContextPane',padding:.5}),mainSearch=$('localBusMapSearch'),mainRouteChoice=$('localBusMapRoute'),mainSearchStatus=$('localBusMapSearchStatus'),mainToggle=$('layerLocalBus'),mainStopToggle=$('layerLocalBusStops');
const mainStopRenderer=stopRenderer(map);
let detailStopRenderer;
function stopRenderer(targetMap){
  const pane='localBusStopsPane';
  targetMap.createPane(pane).style.zIndex='450';
  return L.svg({pane});
}
let networks=[],network=null,routeRows=[],baseFindings=[],visible=[],reviews=new Map(),selected=null,page=0,worker=null,localIndex=null,request=0,scanGeneration=0,networkPromise=null,screening=false,loadingSources=false,dirty=false,lastFocus=null,busMap=null,mapRoutes=null,mapStops=null,mapImpacts=null,mapProjects=null,renderer=null,pendingBundle=null,reviewReady=false,reviewError='',lastScope='',lastScanAt=0;
let mainRouteId='',sharedBusSearch='';
const sharedSearchOption='__shared_bus_search__';
const pending=new Map();

const networkCache=new Map(),mainRouteLayers=new Map(),mainActiveDirections=new Set(),detailLayers=new Map(),timelineRows=new Map();
const FOCUS_CHECK_INTERVAL=60000,SCREEN_REUSE_INTERVAL=300000;
const screenCache=new Map();let combinedCache=null;
let indexSignature='',networkCheckedAt=0,networkCatalogKey='',displayData=null,stopsById=new Map(),stopIdsByDirection=new Map(),routeIdsByStop=new Map(),directionStopCache=new Map();
const mainStopMarkers=new Map(),detailStopMarkers=new Map();
let mainGeometryKey='',mainStopsKey='',detailRouteKey='',detailImpactKey='',detailFindings=null,detailMapSelection=null,detailStopsKey='',mapWorkArea=null;
function networkSignature(){return network?network.fingerprint+'|'+JSON.stringify(network.mode_overrides||{}):'';}
function boundsKey(bounds){return typeof bounds.toBBoxString==='function'?bounds.toBBoxString():'';}
function prepareDisplayIndex(){
  if(displayData===network.data)return;
  displayData=network.data;
  stopsById=new Map(displayData.stops.map(s=>[s.stop_id,s]));
  stopIdsByDirection=new Map();
  routeIdsByStop=new Map();
  directionStopCache=new Map();
  const routeByDirection=new Map(displayData.directions.map(direction=>[direction.dir_id,direction.line_id]));
  for(const {dir_id,stop_id} of displayData.relationships){
    if(!stopIdsByDirection.has(dir_id))stopIdsByDirection.set(dir_id,new Set());
    stopIdsByDirection.get(dir_id).add(stop_id);
    const lineId=routeByDirection.get(dir_id);
    if(!lineId)continue;
    if(!routeIdsByStop.has(stop_id))routeIdsByStop.set(stop_id,new Set());
    routeIdsByStop.get(stop_id).add(lineId);
  }
}
function stopsForDirections(directions){
  const key=directions.map(d=>d.dir_id).sort().join('|');
  if(directionStopCache.has(key))return directionStopCache.get(key);
  const ids=new Set();for(const d of directions)for(const id of stopIdsByDirection.get(d.dir_id)||[])ids.add(id);
  const stops=[...ids].map(id=>stopsById.get(id)).filter(Boolean);directionStopCache.set(key,stops);if(directionStopCache.size>64)directionStopCache.delete(directionStopCache.keys().next().value);return stops;
}
function oncePerFrame(fn){let scheduled=false;return()=>{if(scheduled)return;scheduled=true;const schedule=typeof requestAnimationFrame==='function'?requestAnimationFrame:fn=>setTimeout(fn,0);schedule(()=>{scheduled=false;fn();});};}
function updateTimelineSelection(){ui.select(selected,page);}

function message(s){ui.set({message:s});}
function canLeave(){return !dirty||window.confirm('Discard the unsaved bus coordination changes?');}
let detailViewport=null;
function close(){if(!canLeave())return;dirty=false;if(busMap?.getCenter)detailViewport={center:busMap.getCenter(),zoom:busMap.getZoom()};dialog.close();lastFocus?.focus?.();}
$('closeLocalBusWorkspace').addEventListener('click',close);dialog.addEventListener('cancel',e=>{e.preventDefault();close();});dialog.addEventListener('click',e=>{if(e.target===dialog)close();});
function workerCall(type,data){return new Promise((resolve,reject)=>{const id=++request;pending.set(id,{resolve,reject});worker.postMessage({id,type,...data});});}
async function prepareIndex(){
  const signature=networkSignature();
  if(indexSignature===signature&&(worker||localIndex))return;
  worker?.terminate();worker=null;indexSignature='';
  for(const job of pending.values())job.reject(Error('Network changed.'));
  pending.clear();localIndex=null;
  if(location.protocol!=='file:'&&typeof Worker==='function'){
    try{
      worker=new Worker(new URL('./trackside-bus-worker.js?v=20261221-discovery',document.currentScript?.src||location.href));
      worker.onmessage=e=>{const job=pending.get(e.data.id);if(!job)return;pending.delete(e.data.id);e.data.error?job.reject(Error(e.data.error)):job.resolve(e.data.result);};
      worker.onerror=()=>{worker?.terminate();worker=null;indexSignature='';for(const job of pending.values())job.reject(Error('Background screening failed. Refresh the network to retry.'));pending.clear();};
      await workerCall('index',{data:network.data,reference,overrides:network.mode_overrides});
      indexSignature=signature;return;
    }catch(e){worker?.terminate();worker=null;}
  }
  localIndex=C.buildIndex(network.data,reference,network.mode_overrides);indexSignature=signature;
}
async function calculate(rows,options){if(worker)return workerCall('screen',{rows,options});const result={findings:[],coverage:{unmapped:0,invalidGeometry:0,excluded:0}};for(let i=0;i<rows.length;i+=12){const part=C.screen(localIndex,rows.slice(i,i+12),options);result.findings.push(...part.findings);for(const key of Object.keys(result.coverage))result.coverage[key]+=part.coverage[key];await new Promise(resolve=>setTimeout(resolve,0));}return result;}
async function loadNetwork(force=false,preferred='',background=false){
  if(networkPromise){const ready=await networkPromise;if(preferred&&preferred!==network?.fingerprint)return loadNetwork(force,preferred,background);return ready;}
  if(network&&!force&&(!preferred||preferred===network.fingerprint))return true;
  networkPromise=(async()=>{
    if(!background)message('Loading imported service network…');
    const catalog=await api.listLocalBusNetworks(),prior=preferred||network?.fingerprint;
    const chosen=catalog.find(n=>n.fingerprint===prior&&(preferred||!force||!network?.is_active||n.is_active))||catalog.find(n=>n.is_active)||catalog[0];
    if(background&&(dirty||screening||metadataDraft()||(!dialog.open&&!mainToggle.checked)))return false;
    if(!chosen){network=null;routeRows=[];routeChoice.replaceChildren();baseFindings=[];lastScope='';ui.set({busy:false});renderNetworkDetails();renderManagement();renderMainRoutePicker();paintMain();render();message(admin()?'No network imported yet. Import a ZIP under network management.':'Local bus route data is unavailable.');return false;}
    const previous=network,priorSignature=networkSignature();
    let stored=networkCache.get(chosen.fingerprint);
    if(!stored){stored=await api.getLocalBusNetwork(chosen.fingerprint);}
    if(background&&(dirty||screening||metadataDraft()||(!dialog.open&&!mainToggle.checked)))return false;
    // Source geometry is immutable within a fingerprint. Refresh only the small metadata catalog.
    network={...stored,...chosen,data:stored.data,mode_overrides:chosen.mode_overrides??stored.mode_overrides??{}};
    networkCache.delete(network.fingerprint);networkCache.set(network.fingerprint,network);
    if(networkCache.size>2)networkCache.delete(networkCache.keys().next().value);
    networks=catalog;networkCheckedAt=Date.now();
    const signature=networkSignature(),changed=!previous||previous.updated_at!==network.updated_at||priorSignature!==signature;
    const catalogKey=networks.map(n=>n.fingerprint+':'+n.updated_at+':'+n.is_active).join('|');
    if(catalogKey!==networkCatalogKey){networkChoice.replaceChildren();for(const n of networks)networkChoice.add(new Option((n.is_active?'Active network':'Previous version')+' · '+n.imported_at.slice(0,10)+' · '+n.fingerprint.slice(0,8),n.fingerprint));networkCatalogKey=catalogKey;}
    networkChoice.value=network.fingerprint;
    if(priorSignature!==signature){routeRows=C.routes(network.data,reference,network.mode_overrides);prepareDisplayIndex();populateRoutes(routeChoice.value);renderMainRoutePicker();}
    renderNetworkDetails();if(changed)renderManagement();
    await prepareIndex();
    if(priorSignature!==signature)paintMain();
    if(!background)message('Local bus routes loaded.');
    return true;
  })().catch(e=>{message('Could not load the shared bus network: '+e.message);return false;}).finally(()=>{networkPromise=null;});
  return networkPromise;
}
function renderNetworkDetails(){
  const meta=$('busNetworkMeta'),help=$('localBusLayerHelp');
  meta.replaceChildren();
  if(!network){help.textContent='Local bus route data unavailable';return;}
  const localCount=routeRows.filter(route=>route.mode==='local_bus').length;
  help.textContent=localCount+' local bus route'+(localCount===1?'':'s');
  const verification=network.verification_status==='confirmed'?'Confirmed':'Unverified';
  const provenance=[
    'Source network: '+network.map_name,
    'Version '+network.fingerprint.slice(0,12),
    'Imported '+new Date(network.imported_at).toLocaleString(),
    'Service effective date: '+(network.effective_date||'Not provided'),
    'Network last checked: '+(networkCheckedAt?new Date(networkCheckedAt).toLocaleString():'Not checked'),
    'Preserved services: '+network.counts.routes+' total / '+localCount+' local bus',
    'Operational verification: '+verification
  ];
  for(const text of provenance)meta.append(N('span','bus-badge',text));
}
function localRoutes(){return routeRows.filter(route=>route.mode==='local_bus');}
function orderedLocalRoutes(){return localRoutes().sort((a,b)=>a.line_name.localeCompare(b.line_name,undefined,{numeric:true}));}
function populateRoutes(preferred){const prior=preferred||routeChoice.value,bus=orderedLocalRoutes();routeChoice.replaceChildren();for(const r of bus)routeChoice.add(new Option(r.line_name,r.line_id));routeChoice.value=bus.some(r=>r.line_id===prior)?prior:bus.find(r=>/^14\s/.test(r.line_name))?.line_id||bus[0]?.line_id||'';populatePatterns();}
function mainMapRoutes(){
 return localRoutes().filter(route=>mainRouteId?route.line_id===mainRouteId:route.line_name.toLowerCase().includes(sharedBusSearch.toLowerCase()));
}
const normalizeRouteNumber=value=>value.replace(/^0+(?=\d)/,'');
function localRouteQuery(){return mainSearch.value.trim().toLowerCase().replace(/^route\s+(?=\d)/,'');}
function matchingLocalRoutes(query){
 const routes=orderedLocalRoutes();
 if(!query)return routes;
 if(/^\d+$/.test(query)){
  const number=normalizeRouteNumber(query),matches=routes.filter(route=>normalizeRouteNumber(route.number).startsWith(number));
  return [...matches.filter(route=>normalizeRouteNumber(route.number)===number),
    ...matches.filter(route=>normalizeRouteNumber(route.number)!==number)];
 }
 return routes.filter(route=>route.line_name.toLowerCase().includes(query));
}
function renderMainRoutePicker(){
 const query=localRouteQuery(),matches=matchingLocalRoutes(query);
 mainRouteChoice.replaceChildren(new Option('All local bus routes',''));
 if(sharedBusSearch)mainRouteChoice.add(new Option('Routes from shared view',sharedSearchOption));
 if(mainRouteId&&!matches.some(route=>route.line_id===mainRouteId)){
  const current=localRoutes().find(route=>route.line_id===mainRouteId);
  mainRouteChoice.add(new Option(current?current.line_name:'Selected route unavailable',mainRouteId));
 }
 for(const route of matches)mainRouteChoice.add(new Option(route.line_name,route.line_id));
 mainRouteChoice.value=mainRouteId||(sharedBusSearch?sharedSearchOption:'');
 mainSearchStatus.textContent=!query?'':!network?'Local bus routes are unavailable.':matches.length
  ?matches.length+' match'+(matches.length===1?'':'es')+' · choose a route to show'
  :'No local bus routes match.';
 mainSearchStatus.hidden=!query;
}
async function loadMainRoutePicker(){
 if(network)return;
 await loadNetwork();
 renderMainRoutePicker();
}
mainSearch.addEventListener('focus',()=>void loadMainRoutePicker());
mainRouteChoice.addEventListener('focus',()=>void loadMainRoutePicker());
mainSearch.addEventListener('input',()=>{
 if(network)renderMainRoutePicker();
 else void loadMainRoutePicker();
});
mainSearch.addEventListener('keydown',event=>{
 if(event.key!=='Enter'||event.isComposing)return;
 const query=localRouteQuery();
 if(!query)return;
 event.preventDefault();
 const matches=matchingLocalRoutes(query);
 const exact=matches.filter(route=>route.line_name.toLowerCase()===query
  ||(/^\d+$/.test(query)&&normalizeRouteNumber(route.number)===normalizeRouteNumber(query)));
 const route=exact.length===1?exact[0]:matches.length===1?matches[0]:null;
 if(route){
  mainRouteChoice.value=route.line_id;
  mainRouteChoice.dispatchEvent(new Event('change',{bubbles:true}));
 }else if(matches.length)mainRouteChoice.focus();
});
mainRouteChoice.addEventListener('change',()=>{
 if(mainRouteChoice.value===sharedSearchOption)return;
 mainRouteId=mainRouteChoice.value;
 sharedBusSearch='';
 mainSearch.value='';
 renderMainRoutePicker();
 mainToggle.checked=true;
 paintMain();
 updateMapLayersCount();
 if(!network)void loadNetwork().then(paintMain);
});
const patternOption=pattern=>'pattern:'+(pattern??'');
function populatePatterns(){
  const dir=directionChoice.value,pattern=patternChoice.value;
  const list=network?.data.directions.filter(d=>d.line_id===routeChoice.value)||[];
  directionChoice.replaceChildren(new Option('All directions',''));
  for(const value of [...new Set(list.map(d=>d.dir_name))].sort())directionChoice.add(new Option(value,value));
  if(directionChoice.options.some(option=>option.value===dir))directionChoice.value=dir;
  const variants=[...new Set(list.filter(d=>!directionChoice.value||d.dir_name===directionChoice.value).map(d=>d.pattern??''))].sort();
  patternChoice.replaceChildren(new Option('All patterns',''));
  patternChoice.parentElement.hidden=variants.length<2;
  if(patternChoice.parentElement.hidden)return;
  for(const value of variants)patternChoice.add(new Option(value||'Unspecified pattern',patternOption(value)));
  if(patternChoice.options.some(option=>option.value===pattern))patternChoice.value=pattern;
}
function matchesAlignment(direction){
  return (!directionChoice.value||direction.dir_name===directionChoice.value)
    &&(!patternChoice.value||patternOption(direction.pattern)===patternChoice.value);
}
function relevantDirections(){return network?.data.directions.filter(d=>d.line_id===routeChoice.value&&matchesAlignment(d))||[];}
function selectedRoute(){return routeRows.find(r=>r.line_id===routeChoice.value);}
function initMap(){if(busMap)return;busMap=L.map('busImpactMap',{preferCanvas:true}).setView([33.76,-84.39],10);renderer=L.canvas({padding:.5});detailStopRenderer=stopRenderer(busMap);L.tileLayer(cartoBasemapUrl,{maxZoom:20,attribution:'&copy; OpenStreetMap contributors &copy; CARTO'}).on('tileerror',()=>{$('busMapMessage').textContent='Some basemap tiles could not load; route and project geometry remain available.';}).addTo(busMap);mapRoutes=L.featureGroup().addTo(busMap);mapStops=L.featureGroup().addTo(busMap);mapImpacts=L.featureGroup().addTo(busMap);mapProjects=L.featureGroup().addTo(busMap);mapWorkArea=L.featureGroup().addTo(busMap);busMap.on('moveend zoomend',oncePerFrame(paintDetailStops));}
function fitRoute(){initMap();const dirs=relevantDirections();if(!dirs.length)return;const group=L.geoJSON({type:'FeatureCollection',features:dirs.map(d=>({type:'Feature',properties:{},geometry:d.geometry}))}),bounds=group.getBounds();if(bounds.isValid())busMap.fitBounds(bounds,{padding:[22,22],maxZoom:14});}
function paintMain(){window.TracksideMapLegend?.refresh();
  const signature=networkSignature();
  if(signature!==mainGeometryKey){mainRoutes.clearLayers();mainRouteLayers.clear();mainActiveDirections.clear();mainGeometryKey=signature;mainStopsKey='';}
  if(!network||!mainToggle.checked){map.removeLayer(mainRoutes);mainStops.clearLayers();mainStopMarkers.clear();mainStopsKey='';map.removeLayer(mainStops);return;}
  if(!map.hasLayer(mainRoutes))mainRoutes.addTo(map);
  const lookup=new Map(mainMapRoutes().map(route=>[route.line_id,route]));
  const directions=network.data.directions.filter(d=>lookup.has(d.line_id)),wanted=new Set(directions.map(d=>d.dir_id));
  for(const id of mainActiveDirections)if(!wanted.has(id)){mainRoutes.removeLayer(mainRouteLayers.get(id));mainActiveDirections.delete(id);}
  for(const d of directions){
    if(mainActiveDirections.has(d.dir_id))continue;
    let layer=mainRouteLayers.get(d.dir_id);
    if(!layer){const r=lookup.get(d.line_id);layer=L.geoJSON(d.geometry,{style:{color:r.line_color,weight:2.25,opacity:.8,renderer:mainRenderer},onEachFeature:(_f,line)=>{line.bindTooltip(N('span','',r.line_name+' · '+d.dir_name+' · '+d.pattern));line.on('click',async()=>{const profile=window.TracksideBusProjectFilter;if(profile&&await profile.openOverview(d.line_id).catch(()=>false))return;open(false,d.line_id,d.dir_name,d.pattern);});}});mainRouteLayers.set(d.dir_id,layer);}
    mainRoutes.addLayer(layer);mainActiveDirections.add(d.dir_id);
  }
  paintMainStops();
}
function stopIdsFor(directions){return new Set(stopsForDirections(directions).map(s=>s.stop_id));}
function addCopyStopAction(card,details,refit){
  const footer=N('div','bus-stop-footer');
  const status=N('span','bus-stop-copy-status');
  status.setAttribute('role','status');
  status.hidden=true;
  const manual=N('textarea','bus-stop-copy-field');
  manual.value=details;
  manual.readOnly=true;
  manual.hidden=true;
  manual.rows=4;
  manual.setAttribute('aria-label','Stop details to copy');
  const copy=B('Copy',async()=>{
    status.hidden=false;
    try{
      await copyText(details);
      manual.hidden=true;
      status.textContent='Stop details copied.';
      const focused=document.activeElement===copy;
      refit();
      if(focused)copy.focus({preventScroll:true});
    }catch{
      status.textContent='Use the text below to copy the stop details.';
      manual.hidden=false;
      refit();
      manual.focus({preventScroll:true});
      manual.select();
    }
  });
  copy.classList.add('bus-stop-copy-button');
  copy.setAttribute('aria-label','Copy stop details');
  footer.append(copy,status,manual);
  card.append(footer);
  return footer;
}
async function addStopSites(footer,stopId,fingerprint,refit){
  const sr2t=window.TracksideSR2T;
  if(!sr2t?.sitesForStop||!fingerprint)return;
  let sites;
  try{sites=await sr2t.sitesForStop(stopId,fingerprint);}catch{return;}
  if(!footer.isConnected||network?.fingerprint!==fingerprint)return;
  for(const site of sites){
    footer.before(B('SR2T site · '+site.name,()=>sr2t.open(false,site.id)));
  }
  if(sites.length)refit();
}
function stopPopup(stop,hit,refit,onMainMap){
  const card=N('div','bus-stop-popup');
  const name=stop.stop_name||'Local bus stop',stopId='Stop ID '+stop.stop_id;
  const details=[name,stopId];
  card.append(N('strong','',name),N('span','',stopId));
  const routeIds=routeIdsByStop.get(stop.stop_id);
  const routes=[...new Set(routeRows.filter(route=>route.mode==='local_bus'&&routeIds?.has(route.line_id))
    .map(route=>route.number))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
  if(routes.length){
    const label=routes.length===1?'Route served: ':'Routes served: ';
    const served=label+routes.join(', ');
    card.append(N('span','',served));
    details.push(served);
  }
  if(hit)card.append(N('span','bus-stop-impact','Potential construction impact'));
  const overview=B('Stop overview',async()=>{
    overview.disabled=true;
    try {
      const bus=window.TracksideBusProjectFilter;
      await bus.load();
      const preferred=onMainMap ? mainRouteId||bus.route?.id : selectedRoute()?.line_id;
      const served=bus.routesAtStop(stop.stop_id);
      const match=served.find(entry=>entry.route.id===preferred)||served[0];
      if(!match)throw Error('Stop is unavailable in the active network.');
      if(!onMainMap){close();if(dialog.open)return;}
      window.TracksideStopOverview.open(match.stop,match.route.id);
    }catch{
      overview.textContent='Retry stop overview';
      refit();
    }finally{overview.disabled=false;}
  });
  card.append(overview);
  const [lng,lat]=stop.geometry.coordinates;
  if(Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180){
    const coordinates=lat+','+lng;
    const streetView=new URL('https://www.google.com/maps/@');
    streetView.search=new URLSearchParams({api:'1',map_action:'pano',viewpoint:coordinates}).toString();
    const stopMap=new URL('https://www.google.com/maps/search/');
    stopMap.search=new URLSearchParams({api:'1',query:coordinates}).toString();
    card.append(link('Open Street View',streetView.href),link('Open stop in Google Maps',stopMap.href));
    details.push('Map: '+stopMap.href);
  }
  const footer=addCopyStopAction(card,details.join('\n'),refit);
  void addStopSites(footer,stop.stop_id,network?.fingerprint,refit);
  return card;
}
function updateStopMarkers(layer,markers,stops,bounds,appearance,stopMap=map){
  const kept=new Set();
  for(const stop of stops){
    const [lng,lat]=stop.geometry.coordinates,latLng=[lat,lng];
    if(!bounds.contains(latLng))continue;
    const style=appearance(stop);
    if(!style)continue;
    kept.add(stop.stop_id);
    const entry=markers.get(stop.stop_id);
    const {hit,...options}=style;
    if(entry?.stop===stop&&entry.hit===hit){
      if(entry.radius!==options.radius||entry.weight!==options.weight){
        entry.dot.setStyle(options);
        entry.radius=options.radius;
        entry.weight=options.weight;
      }
      continue;
    }
    if(entry)layer.removeLayer(entry.dot);
    const dot=L.circleMarker(latLng,{...options,bubblingMouseEvents:false});
    dot.bindTooltip(N('span','',(stop.stop_name||'Local bus stop')+' · '+stop.stop_id+(hit?' · Potential impact—review needed':'')));
    let card;
    const refit=()=>{
      const popup=dot.getPopup?.();
      if(card?.isConnected&&popup?.isOpen())popup.update();
    };
    dot.bindPopup(()=>card??=stopPopup(stop,hit,refit,stopMap===map),{
      className:'bus-stop-card',maxWidth:300,
      maxHeight:Math.max(100,Math.min(300,(stopMap.getSize?.().y??420)-118)),
      autoPanPaddingTopLeft:[12,70],autoPanPaddingBottomRight:[12,12]
    });
    dot.on('popupclose',()=>{card=null;});
    layer.addLayer(dot);
    markers.set(stop.stop_id,{stop,hit,dot,radius:options.radius,weight:options.weight});
  }
  // Keep markers that are still visible so the popup can pan without closing.
  for(const [id,{dot}] of markers){
    if(kept.has(id))continue;
    layer.removeLayer(dot);
    markers.delete(id);
  }
  return kept.size;
}
function paintMainStops(){
  if(!network||!mainToggle.checked||!mainStopToggle.checked||map.getZoom()<14){if(mainStopsKey!=='hidden'){mainStops.clearLayers();mainStopMarkers.clear();map.removeLayer(mainStops);mainStopsKey='hidden';}$('localBusStopHelp').textContent='Zoom in to see stops.';return;}
  const ids=new Set(mainMapRoutes().map(route=>route.line_id)),directions=network.data.directions.filter(d=>ids.has(d.line_id)),bounds=map.getBounds().pad(.1);
  const key=networkSignature()+'|'+directions.map(d=>d.dir_id).join(',')+'|'+map.getZoom()+'|'+boundsKey(bounds);
  if(key===mainStopsKey)return;mainStopsKey=key;
  if(!map.hasLayer(mainStops))mainStops.addTo(map);
  const count=updateStopMarkers(mainStops,mainStopMarkers,stopsForDirections(directions),bounds,()=>({
    hit:false,radius:4,weight:1,color:'#305b4a',fillColor:'#fffdf7',fillOpacity:.95,renderer:mainStopRenderer
  }));
  $('localBusStopHelp').textContent=count+' stops in this view. Select a stop for details.';
}
function scopedAlignments(f){return f.alignments.filter(matchesAlignment);}
function paintDetail(){window.TracksideMapLegend?.refresh();
  initMap();
  const r=selectedRoute();if(!r)return;
  const routeKey=networkSignature()+'|'+routeChoice.value+'|'+directionChoice.value+'|'+patternChoice.value;
  const routeChanged=detailRouteKey!==routeKey;
  if(routeChanged){mapRoutes.clearLayers();for(const d of relevantDirections())L.geoJSON(d.geometry,{style:{color:r.line_color,weight:4,opacity:.8,renderer}}).addTo(mapRoutes);detailRouteKey=routeKey;}
  const impactKey=routeKey+'|'+visible.map(f=>f.project_id).join(',');
  const rebuilt=detailFindings!==baseFindings||detailImpactKey!==impactKey;
  if(rebuilt){
    if(routeChanged||detailFindings!==baseFindings){
      mapImpacts.clearLayers();
      mapProjects.clearLayers();
      detailLayers.clear();
    }
    const visibleIds=new Set(visible.map(f=>f.project_id));
    for(const [id,entry] of detailLayers){
      if(!entry.visible||visibleIds.has(id))continue;
      if(entry.outline)mapImpacts.removeLayer(entry.outline);
      if(entry.line)mapImpacts.removeLayer(entry.line);
      if(entry.marker)mapProjects.removeLayer(entry.marker);
      entry.visible=false;
    }
    for(const f of visible){
      let entry=detailLayers.get(f.project_id);
      if(!entry){
        entry={outline:null,line:null,marker:null,visible:false};
        // Keep full-resolution impact paths for the current route and screening result.
        const coordinates=scopedAlignments(f).flatMap(d=>d.segments.map(s=>s.coordinates));
        if(coordinates.length){
          const geometry={type:'MultiLineString',coordinates};
          entry.outline=L.geoJSON(geometry,{style:{color:'#fffdf7',weight:8,opacity:1,renderer,interactive:false}});
          entry.line=L.geoJSON(geometry,{style:{color:r.line_color,weight:5,opacity:1,dashArray:'7 5',renderer},onEachFeature:(_f,line)=>line.on('click',()=>selectFinding(f.project_id))});
        }
        if(f.anchor)entry.marker=L.circleMarker([f.anchor[1],f.anchor[0]],{radius:6,color:'#fff',weight:2,fillColor:markerColors[markerKind(f)],fillOpacity:1,renderer}).bindTooltip(N('span','',f.project_name+' · '+findingTiming(f).label+' · '+f.geometry_confidence+' location confidence')).on('click',()=>selectFinding(f.project_id));
        detailLayers.set(f.project_id,entry);
      }
      if(entry.visible)continue;
      entry.outline?.addTo(mapImpacts);
      entry.line?.addTo(mapImpacts);
      entry.marker?.addTo(mapProjects);
      entry.visible=true;
    }
    detailFindings=baseFindings;detailImpactKey=impactKey;detailStopsKey='';
  }
  if(rebuilt||detailMapSelection!==selected){
    for(const id of new Set([detailMapSelection,selected])){const entry=detailLayers.get(id);if(!entry)continue;const active=id===selected;entry.outline?.setStyle({weight:active?11:8});entry.line?.setStyle({weight:active?7:5});entry.marker?.setStyle({radius:active?9:6});}
    mapWorkArea.clearLayers();const f=visible.find(f=>f.project_id===selected);
    if(f){const color=markerColors[markerKind(f)];
     L.geoJSON(f.geometry,{style:{color,weight:3,dashArray:f.permit?'3 4':markerKind(f)==='estimated-current'?'6 4':null,fillOpacity:.1,renderer,interactive:false},pointToLayer:(_f,latlng)=>L.circleMarker(latlng,{radius:10,color,renderer,interactive:false})}).addTo(mapWorkArea);
    }
    detailMapSelection=selected;
  }
  paintDetailStops();
}
function paintDetailStops(){window.TracksideMapLegend?.refresh();
  if(!busMap||!network||!dialog.open)return;
  const bounds=busMap.getBounds().pad(.1),showAll=$('busShowStops').checked&&busMap.getZoom()>=14;
  const key=detailImpactKey+'|'+busMap.getZoom()+'|'+showAll+'|'+boundsKey(bounds);
  if(key===detailStopsKey)return;detailStopsKey=key;
  const affected=new Set(visible.flatMap(f=>scopedAlignments(f).flatMap(d=>d.stops.map(s=>s.stop_id))));
  const zoom=busMap.getZoom();
  const count=updateStopMarkers(mapStops,detailStopMarkers,stopsForDirections(relevantDirections()),bounds,stop=>{
    const hit=affected.has(stop.stop_id);
    if(!hit&&!showAll)return null;
    return {hit,radius:hit?Math.max(3,Math.min(5,zoom-10)):4,color:hit?'#bd6b2f':'#526c5a',
      weight:hit&&zoom>=14?2:1,fillColor:'#fffdf7',fillOpacity:1,renderer:detailStopRenderer};
  },busMap);
  $('busMapMessage').textContent=count+' visible route stops. '+(showAll?'':'All-stop display starts at zoom 14. ')+'Full-resolution screening is unchanged by zoom.';
}
async function loadReviews(){reviews.clear();reviewReady=false;reviewError='';if(!admin()||!network||!routeChoice.value)return;const line=routeChoice.value,version=network.fingerprint;try{const rows=await api.listCoordinationReviews(C.routeKey(network.network_key,line));if(!admin()||routeChoice.value!==line||network.fingerprint!==version)return;for(const r of rows)reviews.set(r.infrastructure_id+'|'+line,r);reviewReady=true;}catch(e){if(admin()&&routeChoice.value===line&&network.fingerprint===version)reviewError=e.message;}}
function clearDetailOverlays(){
 mapImpacts?.clearLayers();mapProjects?.clearLayers();mapStops?.clearLayers();mapWorkArea?.clearLayers();
 detailStopMarkers.clear();detailLayers.clear();
 detailImpactKey=detailStopsKey='';detailFindings=null;detailMapSelection=null;
}
function screeningKey(line){return networkSignature()+'|'+line+'|'+distanceChoice.value;}
function canReuseScreen(line){
 const cached=screenCache.get(screeningKey(line));
 return !screening&&lastScope===line&&!!cached&&cached.rows===(A.impactRows||A.infrastructureRows)
   &&cached.result.findings===baseFindings&&Date.now()-lastScanAt<SCREEN_REUSE_INTERVAL
   &&(!admin()||!network.is_active||cached.synchronized);
}
function updateExportButtons(){
 $('busExport').disabled=$('busExportShapefile').disabled=screening||!lastScope||!visible.length;
}
async function scan(force=false,preparedSources=null){if(dirty){message('Finish or discard your unsaved coordination changes before refreshing.');return;}if(!network||!routeChoice.value){baseFindings=[];visible=[];selected=null;lastScope='';ui.set({busy:false,error:''});render();return;}const token=++scanGeneration,line=routeChoice.value;const restore=lastScope===line?{selected,page}:null;screening=true;baseFindings=[];visible=[];selected=null;page=0;lastScope='';ui.set({busy:true,rows:[],timeline:null,stats:[],selected:null,completed:false,error:''});clearDetailOverlays();renderDetail();updateExportButtons();message('Loading construction sources and screening full alignments and related stops…');$('busRefresh').disabled=true;try{loadingSources=true;if(preparedSources){const error=await preparedSources;if(error)throw error;}else await A.loadInfrastructure(force);loadingSources=false;if(token!==scanGeneration)return;if(!A.sourceResults.some(s=>s.ok||s.cached))throw Error('Infrastructure sources are unavailable. No zero-impact conclusion can be drawn. '+(A.coverageWarning||''));const rows=A.impactRows||A.infrastructureRows,cacheKey=screeningKey(line),cached=screenCache.get(cacheKey);let result;if(!force&&cached?.rows===rows){result=cached.result;}else{message('Screening full route alignments and related stops against construction locations…');result=await calculate(rows,{route:line,distanceMeters:Number(distanceChoice.value)});screenCache.set(cacheKey,{rows,result});while(screenCache.size>8)screenCache.delete(screenCache.keys().next().value);}if(token!==scanGeneration)return;baseFindings=result.findings;selected=restore?.selected||null;page=restore?.page||0;lastScanAt=Date.now();lastScope=line;message('Loading coordination decisions…');await loadReviews();if(token!==scanGeneration)return;if(admin()&&!A.activityPreview&&!rows.some(r=>r.localDiscovery)&&network.is_active&&!screenCache.get(cacheKey)?.synchronized){try{const segments=new Set(rows.filter(row=>row.reviewedActivity).map(row=>row.id));await api.syncLocalBusFindings(network.fingerprint,line,window.TracksideInfrastructureCache.currentFindings(result.findings.filter(f=>!segments.has(f.project_id)),rows,A.sourceResults),!segments.size&&A.sourceResults.every(s=>s.ok&&!s.truncated));const entry=screenCache.get(cacheKey);if(entry?.result===result)entry.synchronized=true;}catch(e){reviewReady=false;reviewError='Screening could not be synchronized: '+e.message;}}if(token!==scanGeneration)return;message(screeningMessage(result.coverage));renderCoverage(result.coverage);screening=false;render();}catch(e){if(token===scanGeneration){baseFindings=[];visible=[];lastScope='';message('Screening unavailable: '+e.message);ui.set({error:'Screening unavailable. Results cannot establish that the route is unaffected.'});render();}}finally{loadingSources=false;if(token===scanGeneration){screening=false;ui.set({busy:false});$('busRefresh').disabled=false;updateExportButtons();if(!dirty)renderDetail();}}}
function screeningMessage(coverage){
 const notes=['Potential impacts require review.'];
 if(A.coverageWarning)notes.push(A.coverageWarning);
 if(coverage.unmapped||coverage.invalidGeometry)notes.push('Some records lack usable locations. See Sources & method.');
 if(reviewError)notes.push('Staff saves unavailable: '+reviewError);
 return notes.join(' ');
}
function renderCoverage(coverage){
 const root=$('busCoverage');
 root.replaceChildren(P('Screened '+new Date().toLocaleString()+'. '+A.infrastructureRows.length+' records across all sources.'),
  P(coverage.unmapped+' unmapped and '+coverage.invalidGeometry+' unsupported locations could not be screened for proximity to any route.'),
  P(coverage.excluded+' completed, long-range, duplicate or high-capacity alignment records were excluded.'));
 for(const s of A.sourceResults)root.append(P(!s.ok&&window.TracksideInfrastructureCache?window.TracksideInfrastructureCache.warning([s]):s.source.name+': '+(s.ok?s.count+' records'+(s.truncated?' · capped / incomplete':''):'Unavailable: '+s.error)));
 root.append(link('MARTA GTFS route reference · checked '+reference.checked_at,reference.source_url),P('GTFS reference service effective date: '+(reference.effective_date||'Not provided')));
}
function setChoices(select,values,label){const previous=select.value;select.replaceChildren(new Option(label,''));for(const v of [...new Set(values.filter(Boolean))].sort())select.add(new Option(v,v));if([...select.options].some(o=>o.value===previous))select.value=previous;}
function syncTimingChoices(){
 const dates=window.TracksideInfrastructureDates,category=categoryChoice.value;
 const previous=scheduleChoice.value;
 const options=dates.impactFilters.filter(([value])=>dates.timingAllowed(value,category));
 const label=window.TracksideInfrastructureDates.permitCategory(category)?'All permit windows':'All timing';
 scheduleChoice.replaceChildren(new Option(label,''),...options.map(([value,text])=>new Option(text,value)));
 if(options.some(([value])=>value===previous))scheduleChoice.value=previous;
}
let currentWindows=[],listViewSource=null,listViewStaff=null,listViewRows=[];
function routeView(r){return r?{name:r.line_name,color:r.line_color,evidence:r.evidence,directions:relevantDirections().length,attributes:relevantDirections().map(d=>({name:d.full_name||d.properties.full_name||d.dir_name+' / '+d.pattern,fields:Object.entries(d.properties).map(([k,v])=>[k,v===null?'Not supplied':String(v)]),url:D.http(d.properties.url)}))}:null;}
const timingByFinding=new WeakMap();
function render(){const r=selectedRoute();ui.set({staff:!!admin()});if(!r){visible=[];selected=null;currentWindows=[];updateExportButtons();message(network?'No local bus routes are available in this network.':'No imported local bus network is available.');ui.set({route:null,rows:[],selected:null,page:0,stats:[],windows:[],timeline:null,completed:false});$('busFindingDetail').replaceChildren();mapRoutes?.clearLayers();detailRouteKey='';clearDetailOverlays();return;}
 const types=baseFindings.map(f=>f.category);
 if(window.TracksideInfrastructureDates.permitCategory(categoryChoice.value))types.push(categoryChoice.value);
 setChoices(categoryChoice,types,'All types');
 syncTimingChoices();
 setChoices(agencyChoice,baseFindings.map(f=>f.agency),'All agencies');
 setChoices(jurisdictionChoice,baseFindings.flatMap(f=>f.jurisdictions),'All four');
 let filterError='';
 try{
   const start=dateStart.value.trim(),finish=dateFinish.value.trim();
   C.dateMatches({windows:[]},start,finish);
   const findings=C.filter(baseFindings,{route:routeChoice.value,category:categoryChoice.value,agency:agencyChoice.value,jurisdiction:jurisdictionChoice.value,start,finish,status:admin()?statusChoice.value:'',decision:admin()?decisionChoice.value:''},reviews);
   const schedule=scheduleChoice.value;
   const dateTools=window.TracksideInfrastructureDates,today=dateTools.atlantaDay();
   const rows=new Map((A.impactRows||A.infrastructureRows).map(row=>[row.id,row]));
   visible=findings.filter(f=>{
    if(!scopedAlignments(f).length)return false;
    const row=rows.get(f.project_id)||{sourceStatus:f.source_status};
    const timing=dateTools.constructionOutlook(row,today);
    timingByFinding.set(f,timing);
    if(Object.hasOwn(dateTools.dateLabels,schedule))return dateTools.dateKind(row)===schedule;
    return !schedule||dateTools.matchesOutlook(timing,schedule);
   }).map(f=>({f,priority:findingPriority(f,today)}))
    .sort((a,b)=>a.priority.group-b.priority.group||a.priority.start-b.priority.start)
    .map(entry=>entry.f);
 }catch(error){visible=[];filterError=error.message;message(error.message);}
 if(!visible.some(f=>f.project_id===selected))selected=visible[0]?.project_id||null;page=Math.min(page,Math.max(0,Math.ceil(visible.length/20)-1));currentWindows=filterError?[]:combinedWindows();
 const permitCount=visible.filter(f=>f.permit).length;
 const permitOnly=scheduleChoice.value.startsWith('permit-')||window.TracksideInfrastructureDates.permitCategory(categoryChoice.value);
 $('busResultsTitle').textContent=permitOnly?'Nearby permits':permitCount?'Construction and permits':'Potentially affected construction';
 const emptyPermit=lastScope&&permitOnly&&!visible.length?window.TracksideInfrastructureDates.permitCoverage(A.sourceResults,0,categoryChoice.value):'';
 const stats=[[visible.length,permitOnly||permitCount&&permitCount===visible.length?'nearby permits':permitCount?'nearby findings · '+permitCount+' permit'+(permitCount===1?'':'s'):'nearby construction projects'],[new Set(visible.flatMap(f=>scopedAlignments(f).flatMap(d=>d.stops.map(s=>s.stop_id)))).size,'related stops near work'],[currentWindows.length,'route-wide combined windows'],[visible.filter(f=>!f.windows.some(w=>w.kind==='complete'&&w.timing_scope!=='project-context')).length,'timing unknown / incomplete']];
 ui.set({route:routeView(r),stats,completed:!!lastScope,error:filterError||emptyPermit||(!lastScope?ui.getSnapshot().error:''),windows:currentWindows.map((w,i)=>({key:i+'|'+w.first,start:new Date(w.first).toISOString().slice(0,10),finish:new Date(w.last).toISOString().slice(0,10),ids:w.project_ids,count:w.project_ids.length,certainty:w.certainty,physical:w.physical}))});
 renderList();renderDetail();renderTimeline(currentWindows);paintDetail();renderSaved();statusChoice.parentElement.hidden=decisionChoice.parentElement.hidden=!admin();updateExportButtons();
}

function combinedWindows(){const findings=visible.filter(f=>C.reviewState(f,reviews.get(f.project_id+'|'+f.line_id)).decision!=='dismissed'),options={start:dateStart.value.trim(),finish:dateFinish.value.trim()},key=JSON.stringify([options,findings.map(f=>[f.project_id,f.line_id])]);if(combinedCache?.base===baseFindings&&combinedCache.key===key)return combinedCache.result;const result=C.simultaneous(findings,options);combinedCache={base:baseFindings,key,result};return result;}
function findingTiming(f){return timingByFinding.get(f);}
function markerKind(f){
 if(f.permit)return f.category==='Traffic control permits'?'traffic':'permit';
 const group=findingTiming(f).group;
 return group==='under-construction'||group==='estimated-current'?group:f.point_fallback?'fallback':'other';
}
const markerColors={traffic:'#a34736',permit:'#80459c','under-construction':'#126652','estimated-current':'#ae6300',fallback:'#8063a1',other:'#c56b2d'};
function findingPriority(f,today){
 const outlook=findingTiming(f);
 if(outlook?.group==='under-construction')return {group:0,start:0};
 if(['timing-review','inactive','completed'].includes(outlook?.group))return {group:5,start:0};
 const phases=f.windows.filter(w=>w.timing_scope!=='project-context'&&w.kind!=='invalid');
 const active=phases.filter(w=>w.kind==='complete'&&w.first<=today&&w.last>=today);
 if(active.length)return {group:1,start:Math.min(...active.map(w=>w.first))};
 const start=Math.min(...phases.filter(w=>w.first!==null&&w.first>=today).map(w=>w.first));
 if(start<=today+90*86400000||outlook?.group==='starts-next-90')return {group:2,start};
 if(Number.isFinite(start))return {group:3,start};
 return {group:phases.some(w=>w.kind==='complete')?5:4,start:0};
}
function findingEvidence(f,manual=manualDates(f)){
 const feet=Math.round(f.distance_m/.3048);
 const proximity=f.distance_m===0?'Published location intersects the route alignment or a related stop.':
  'Published location is '+feet+' ft from the route alignment or a related stop.';
 if(f.permit)return [proximity,findingTiming(f).reason,f.permitDetails].filter(Boolean);
 const dates=f.windows.filter(w=>w.timing_scope==='construction');
 const confidence=[...new Set(dates.flatMap(w=>['start','finish'].map(endpoint=>windowConfidence(w,endpoint,manual)).filter(Boolean)))];
 const timing=f.gdotSchedule?.notice&&!manual?'Notice to proceed authorizes work. Verify the first day on site and the latest completion estimate.':confidence.length?'Date confidence: '+confidence.join(', ')+'.':'Date confidence: construction timing is unknown.';
 const review=f.point_fallback?'Verify the approximate project location, work limits and stop access.':'Verify work limits, crossings and stop access with the responsible agency.';
 return [proximity,findingTiming(f).reason,timing,review,'Proximity alone does not confirm a closure, delay or detour.'];
}
function renderList(){if(listViewSource!==visible||listViewStaff!==!!admin()){listViewSource=visible;listViewStaff=!!admin();const overlapping=new Set(currentWindows.flatMap(w=>w.project_ids));listViewRows=visible.map(f=>{const stored=admin()?reviews.get(f.project_id+'|'+f.line_id):null,review=C.reviewState(f,stored),alignments=scopedAlignments(f),stops=new Set(alignments.flatMap(a=>a.stops.map(s=>s.stop_id))),manual=manualDates(f);return{id:f.project_id,name:f.project_name,agency:f.agency,jurisdiction:f.jurisdiction,category:f.category,evidence:findingEvidence(f,manual),location:T.proximityLabel(f.distance_m)+' · '+f.geometry_basis+' · '+f.geometry_confidence+' confidence',low:!!f.point_fallback,stops:stops.size,outlook:findingTiming(f),timing:f.windows.map(w=>windowText(w,manual,f)).join(' | '),unknown:!f.windows.some(w=>w.kind==='complete'&&w.timing_scope!=='project-context'),review:review.needsRecheck?'Changed finding—renewed review required':review.decision==='potential'?C.label:review.decision==='dismissed'?'Dismissed by staff':'Staff-confirmed potential impact',workflow:admin()?(C.statuses[review.status]||review.status):'',owner:stored?.assigned_to||'',combined:overlapping.has(f.project_id)};});}ui.set({rows:listViewRows,selected,page,completed:!!lastScope});}

function selectFinding(id,pan=true){
  const previous=selected;
  if(id!==selected){if(!canLeave())return;dirty=false;selected=id;const index=visible.findIndex(f=>f.project_id===id);if(index>=0)page=Math.floor(index/20);renderList();renderDetail();updateTimelineSelection(previous);paintDetail();}
  const index=visible.findIndex(f=>f.project_id===id),targetPage=index>=0?Math.floor(index/20):page;if(targetPage!==page){page=targetPage;renderList();}const f=visible.find(f=>f.project_id===id);if(pan&&f?.anchor)busMap.setView([f.anchor[1],f.anchor[0]],Math.max(busMap.getZoom(),14),{animate:false});
}
function phaseTiming(w){if(w.kind==='start-only'||w.kind==='finish-only')return window.TracksideInfrastructureDates.dateLabels[w.kind];if(w.kind==='invalid')return 'Dates need review';return 'Timing unknown';}
function manualDates(f){
 const row=(A.impactRows||A.infrastructureRows).find(row=>row.id===f.project_id);
 return row?.constructionPhases?.length||row?.phases?.length?null:row?.manualSchedule;
}
function windowConfidence(w,endpoint,manual){
 if(w.timing_scope!=='construction'||!D.dateRange(w[endpoint]))return '';
 const specific=manual?.['construction_'+endpoint]===w[endpoint]?manual[endpoint+'_certainty']:null;
 return (specific||w.certainty)==='confirmed'?'Confirmed':'Estimated';
}
function windowText(w,manual,f){
 if(w.timing_scope==='permit')return w.name+' · '+D.dateLabel(w.start)+' – '+D.dateLabel(w.finish);
 if(f?.gdotSchedule&&!manual)return window.TracksideInfrastructureDates.gdotSummary(f.gdotSchedule);
 const endpointLabel=endpoint=>{
  const value=w[endpoint];
  if(!value)return endpoint+' unknown';
  const confidence=windowConfidence(w,endpoint,manual);
  return D.dateLabel(value)+(confidence?' ('+confidence+')':'');
 };
 const timing=w.timing_scope==='project-context'?'Project schedule context; construction timing unknown':w.kind==='complete'?'':phaseTiming(w);
 return [w.name+': '+endpointLabel('start')+' → '+endpointLabel('finish'),timing,w.scheduleType].filter(Boolean).join(' · ');
}
function openFindingBrief(f){
 const route=selectedRoute(),geometry={type:'MultiLineString',coordinates:relevantDirections().flatMap(d=>d.geometry.coordinates)};
 const segments={type:'MultiLineString',coordinates:scopedAlignments(f).flatMap(d=>d.segments.map(s=>s.coordinates))};
 const briefing=window.TracksideBriefingMap.create({route:{name:route.line_name,kind:'service',color:route.line_color,geometry},
  rows:[{row:{geometry:f.geometry},legendLabel:'Published work location',state:'overlap',strokeWidth:5},
   {row:{geometry:segments},legendLabel:'Screened route segment',state:'outside',strokeWidth:2,dashArray:'6 4'}],
  frameGeometries:[f.geometry,segments],tileUrl:cartoBasemapUrl});
 const report=N('article','coord-print-report'),manual=manualDates(f);
 report.append(N('h2','',f.project_name),P(route.line_name+' · '+(f.category||'Infrastructure')),briefing.element,
  N('h3','','Why flagged?'),...findingEvidence(f,manual).map(P),...f.windows.map(w=>P(windowText(w,manual,f))));
 window.TracksideCoordinationBriefing.open(report,briefing);
}
function renderDetail(){const root=$('busFindingDetail');root.replaceChildren();const f=visible.find(f=>f.project_id===selected);if(!f){root.append(P('Select a project to see the evidence.'));return;}const review=reviews.get(f.project_id+'|'+f.line_id),state=C.reviewState(f,review);root.append(N('h3','',f.project_name),N('span','bus-badge '+(f.geometry_confidence==='low'?'low':''),C.label),P('Responsible agency: '+f.agency+' · Jurisdiction: '+f.jurisdiction),P(f.reason+' · '+Math.round(f.distance_m/.3048)+' ft'),P(f.geometry_basis+' · '+f.geometry_confidence+' location confidence'));root.append(B('Map brief',()=>openFindingBrief(f)));const timing=findingTiming(f);root.append(N('strong','',timing.label),P(timing.reason));if(f.source_status&&!(A.impactRows||[]).some(r=>r.id===f.project_id&&r.reviewedActivity))root.append(P(f.permit?f.source_status:'Published phase: '+f.source_status));if(f.permitDetails)root.append(P(f.permitDetails));const manual=manualDates(f);for(const w of f.windows)root.append(P(windowText(w,manual,f)));const alignments=N('details');alignments.append(N('summary','','Route directions and patterns'));for(const a of f.alignments)alignments.append(P(a.dir_name+' · pattern '+(a.pattern||'(blank)')+' · direction ID '+a.dir_id+' · '+a.segments.length+' screening segments · '+a.stops.length+' nearby stops'));root.append(alignments);const stops=N('details');stops.append(N('summary','',f.stop_ids.length+' potentially affected stops'));for(const id of f.stop_ids){const s=stopsById.get(id);stops.append(P((s?.stop_name||'Unnamed stop')+' · '+id));}root.append(stops);for(const warning of f.warnings)root.append(P(warning));const row=(A.impactRows||A.infrastructureRows).find(r=>r.id===f.project_id);if(row?.gdotSchedule){const info=N('details');info.append(N('summary','','GDOT schedule and funding'),P('Funding source · '+(row.fundingSource||'Not provided')),...window.TracksideInfrastructureDates.gdotDetails(row).map(([label,value])=>P(label+' · '+value)));root.append(info);}if(row&&window.TracksideInfrastructureDates){const dates=window.TracksideInfrastructureDates;const source=window.TracksideCoordination?.sourceRecord(row)||f.source_url;for(const evidence of dates.projectDateSources(row,source))root.append(link(evidence.label,evidence.url));}if(row)root.append(link(f.permit?'Atlanta Peach Portal':'Published project source',f.source_url||window.TracksideCoordination?.sourceRecord(row)),B('View original infrastructure profile',()=>{if(!canLeave())return;dirty=false;dialog.close();A.focusInfrastructure(row.projectId?A.infrastructureRows.find(p=>p.id===row.projectId):row);}));
if(row?.localDiscovery){root.append(P('Local preview. Edit this record in Admin → New infrastructure.'));return;}
if(row?.reviewedActivity){root.append(P('Review these work limits in Admin → Construction activity.'),link('Activity source · '+row.reviewedActivity.published,row.reviewedActivity.url));return;}
if(directionChoice.value||patternChoice.value)root.append(P('Map and counts use your filters. The review covers all directions and patterns for this project and route.'));if(!admin()){root.append(B('Admin sign in to review',()=>{dialog.close();openAuthModal();}));return;}if(reviewError)root.append(P('Private coordination service unavailable: '+reviewError));if(state.needsRecheck)root.append(N('p','bus-banner bus-recheck','Geometry, stops, screening distance, or construction dates changed since review. Previous decision: '+review.bus_decision+'. Notes are preserved; review the current match before relying on that decision.'));const form=N('form','bus-review');form.id='busReviewForm';const decision=field('Impact finding decision','busReviewDecision',[['potential','Potential impact—review needed'],['confirmed','Confirm potential impact (staff review)'],['dismissed','Dismiss potential impact']],form);decision.value=state.decision;const status=field('Coordination status','busWorkflowStatus',Object.entries(C.statuses),form);status.value=review?.status||'unreviewed';const owner=field('MARTA coordination owner','busCoordinationOwner',null,form);owner.value=review?.assigned_to||'';const contact=field('Agency contact','busAgencyContact',null,form);contact.value=review?.contact||'';const concerns=N('fieldset','bus-concerns');concerns.append(N('legend','','Potential operational concerns (staff assessment)'));for(const[value,text]of [['detour','Detour'],['stop-relocation','Stop relocation'],['delays','Delays'],['passenger-access','Passenger access'],['other','Other']]){const l=N('label'),c=N('input');c.type='checkbox';c.value=value;c.name='concern';c.checked=review?.bus_concerns?.includes(value)||false;l.append(c,document.createTextNode(text));concerns.append(l);}form.append(concerns);function area(label,id,value){const l=N('label','land-field',label),input=N('textarea');input.id=id;input.value=value||'';l.append(input);form.append(l);return input;}const notes=area('Private staff notes','busCoordinationNotes',review?.notes),next=field('Next action','busNextAction',null,form);next.value=review?.next_action||'';const due=field('Follow-up due date','busDueDate',null,form);due.type='date';due.value=review?.due_date||'';const resolution=area('Decision reason / resolution','busResolution',review?.bus_resolution);const checkLabel=N('label','land-check bus-checkpoint'),check=N('input');check.id='busReviewCheckpoint';check.type='checkbox';checkLabel.append(check,document.createTextNode('I reviewed the current geometry, related stops and construction dates.'));form.append(checkLabel,P('This review covers all matched directions and patterns. A confirmed finding still requires separate approval for any service change.'));const save=N('button','land-button','Save coordination review');save.type='submit';save.id='saveBusReview';save.disabled=!reviewReady||screening||!network.is_active;const feedback=P('');feedback.id='busReviewSaveStatus';feedback.setAttribute('role','status');form.append(save,feedback);form.addEventListener('input',()=>{dirty=true;feedback.textContent='Unsaved changes';});form.addEventListener('submit',async e=>{e.preventDefault();if(!check.checked){feedback.textContent='Review the current evidence and check the confirmation before saving.';return;}if((decision.value!=='potential'||['coordinated','no-action'].includes(status.value))&&!resolution.value.trim()){feedback.textContent='Record a decision reason / resolution.';return;}save.disabled=true;try{const record={route_key:C.routeKey(network.network_key,f.line_id),route_id:null,infrastructure_id:f.project_id,project_name:f.project_name,source_url:f.source_url,status:status.value,assigned_to:owner.value.trim(),contact:contact.value.trim(),next_action:next.value.trim(),due_date:due.value||null,notes:notes.value.trim(),bus_decision:decision.value,bus_concerns:[...concerns.querySelectorAll('input:checked')].map(c=>c.value),bus_resolution:resolution.value.trim(),reviewed_match_fingerprint:f.match_fingerprint,reviewed_network_fingerprint:network.fingerprint,bus_match_snapshot:f};const saved=await api.saveCoordinationReview(record,review);reviews.set(f.project_id+'|'+f.line_id,saved);dirty=false;render();$('busReviewSaveStatus').textContent='Coordination review saved.';}catch(error){feedback.textContent='Could not save: '+error.message+' Your text is still here.';}finally{save.disabled=false;}});root.append(form);}
function renderSaved(){const outside=[...reviews.values()].filter(r=>!baseFindings.some(f=>f.project_id===r.infrastructure_id));$('busSavedNotes').hidden=!admin()||!outside.length;const list=$('busSavedNotesList');list.replaceChildren();for(const r of outside){const section=N('section','bus-detail');section.append(N('strong','',r.project_name),P('Not in the current screening. Saved decision / notes remain available; this does not confirm the issue is resolved.'),P(C.statuses[r.status]+' · '+r.bus_decision),P(r.notes||'No notes'),P(r.next_action||''),P(r.bus_resolution||''));list.append(section);}}
function renderTimeline(windows){if(!visible.length){ui.set({timeline:null});return;}const phases=visible.flatMap(f=>f.windows.map(w=>({f,w}))),entries=phases.map(({f,w})=>({row:{...f,id:f.project_id,start:w.start,finish:w.finish}})),domain=T.timelineModel({rows:entries,fit:'all'}),axis=T.timelineTicks(domain,'quarters');const rows=phases.map(({f,w},i)=>{const plot=domain.items[i].window,mark=T.timelineMark(plot,domain);return{id:f.project_id,key:f.project_id+'|'+w.id+'|'+i,name:f.project_name,agency:f.agency+' · '+f.jurisdiction,phase:f.gdotSchedule||f.permit?windowText(w,manualDates(f),f):w.name,outlook:findingTiming(f),timing:f.permit?'Verify activity':plot.programOnly?'Year only':f.gdotSchedule&&w.kind==='unknown'?'Work dates unavailable':w.timing_scope==='project-context'?'Project dates only':w.kind==='complete'?(w.certainty==='confirmed'?'Confirmed dates':'Estimated dates'):phaseTiming(w),label:f.project_name+'. '+findingTiming(f).label+'. '+windowText(w,manualDates(f),f),kind:mark.kind,left:mark.left||0,width:mark.width||0,confirmed:w.certainty==='confirmed',bands:windows.filter(window=>window.project_ids.includes(f.project_id)).map(window=>({left:(window.first-domain.first)/(domain.end-domain.first)*100,width:(window.last+1-window.first)/(domain.end-domain.first)*100}))};});const today=window.TracksideInfrastructureDates.atlantaDay();
 ui.set({timeline:{today:today>=domain.first&&today<domain.end?100*(today-domain.first)/(domain.end-domain.first):null,width:230+Math.max(550,axis.ticks.length*76),ticks:axis.ticks,rows}});}

function renderManagement(){const management=$('busNetworkManagement');management.hidden=!admin();adminEntry.hidden=!admin();if(!admin()){$('busVersionEditor').replaceChildren();return;}const target=$('busVersionEditor');target.replaceChildren();if(!network)return;const form=N('form');form.append(N('h3','','Network metadata'),P('Imported data and source identifiers are immutable. Importing a changed export creates a new version; staff reviews are retained by source map, route ID and project ID.'));const effective=field('Effective date (optional; leave blank if not supplied)','busNetworkEffectiveDate',null,form);effective.type='date';effective.value=network.effective_date||'';const verify=field('Intended operational use','busNetworkVerification',[['unverified','Unverified / test or planning version'],['confirmed','Operational use confirmed by staff']],form);verify.value=network.verification_status;const l=N('label','land-field','Verification evidence / intended use'),note=N('textarea');note.id='busNetworkVerificationNote';note.value=network.verification_note||'';l.append(note);form.append(l);const save=N('button','land-button','Save version metadata');save.type='submit';const msg=P('');msg.setAttribute('role','status');form.append(save,msg);form.addEventListener('submit',async e=>{e.preventDefault();save.disabled=true;try{network=await api.updateLocalBusNetwork({fingerprint:network.fingerprint,effective_date:effective.value||null,verification_status:verify.value,verification_note:note.value.trim()},network);renderNetworkDetails();msg.textContent='Network metadata saved.';}catch(error){msg.textContent=error.message;}finally{save.disabled=false;}});target.append(form);const modes=N('details');modes.append(N('summary','','Service-mode audit: '+routeRows.length+' preserved routes'));const list=N('div','bus-mode-list');for(const r of routeRows){const line=N('div');line.append(N('strong','',r.line_name+' · '+r.mode),P(r.evidence));list.append(line);}modes.append(list);target.append(modes);const editor=N('form');editor.append(N('h3','','Confirm a route’s service mode'),P('Use explicit evidence. Vehicle size, route color and the test map title do not establish mode.'));const choice=field('Route in imported version','busModeRoute',routeRows.map(r=>[r.line_id,r.line_name+' · '+r.mode]),editor),modeChoice=field('Confirmed mode','busModeValue',[['local_bus','Local bus'],['rapid_bus','Rapid bus (excluded from local layer)'],['rail','Rail'],['streetcar','Streetcar'],['unknown','Unresolved / exclude']],editor),evidence=field('Mode evidence / reason','busModeEvidence',null,editor),source=field('Evidence source URL','busModeSource',null,editor);source.type='url';const apply=N('button','land-button','Save mode confirmation');apply.type='submit';const result=P('');editor.append(apply,result);editor.addEventListener('submit',async e=>{e.preventDefault();if(!evidence.value.trim()){result.textContent='Provide evidence for this mode mapping.';return;}apply.disabled=true;try{network=await api.updateLocalBusNetwork({fingerprint:network.fingerprint,mode_overrides:{...(network.mode_overrides||{}),[choice.value]:{mode:modeChoice.value,evidence:evidence.value.trim(),source_url:D.http(source.value),checked_at:new Date().toISOString().slice(0,10)}}},network);routeRows=C.routes(network.data,reference,network.mode_overrides);populateRoutes();await prepareIndex();paintMain();renderNetworkDetails();await scan();result.textContent='Mode confirmation saved.';}catch(error){result.textContent=error.message;}finally{apply.disabled=false;}});target.append(editor);}
function setupImport(){const root=$('busImportArea');root.innerHTML='<h3>Import a service network ZIP</h3><label class="bus-drop" id="busNetworkDrop">Drop a route geometry ZIP here, or choose a file<input id="busNetworkFile" type="file" accept=".zip,application/zip"></label><p class="land-note">Requires directions.shp/shx/dbf/prj, stops.shp/shx/dbf/prj, and direction_stops.dbf. WGS84 only. All original fields and repeated stop visits are preserved.</p><p id="busImportSummary" role="status"></p><button type="button" class="land-button" id="busImportConfirm" disabled>Import as unverified network</button>';
async function inspect(file){if(!file)return;pendingBundle=null;$('busImportConfirm').disabled=true;$('busImportSummary').textContent='Validating ZIP checksums, projection, geometry and relationships…';try{const bundle=await window.TracksideBusImport.parseZip(await file.arrayBuffer(),file.name);pendingBundle=bundle;const modes=C.routes(bundle.data,reference).reduce((a,r)=>(a[r.mode]=(a[r.mode]||0)+1,a),{});$('busImportSummary').textContent=bundle.map_name+' · '+bundle.counts.routes+' routes / '+bundle.counts.directions+' alignments / '+bundle.counts.stops+' stops / '+bundle.counts.relationships+' relationship records ('+bundle.counts.repeatVisits+' repeated visits preserved). Modes: '+Object.entries(modes).map(([m,n])=>n+' '+m).join(', ')+'. Version '+bundle.fingerprint.slice(0,12)+'. Effective date not supplied.';$('busImportConfirm').disabled=!admin();}catch(e){$('busImportSummary').textContent='Cannot import: '+e.message;}}
$('busNetworkFile').addEventListener('change',e=>inspect(e.target.files[0]));const drop=$('busNetworkDrop');drop.addEventListener('dragover',e=>{e.preventDefault();drop.classList.add('dragover');});drop.addEventListener('dragleave',()=>drop.classList.remove('dragover'));drop.addEventListener('drop',e=>{e.preventDefault();drop.classList.remove('dragover');inspect(e.dataTransfer.files[0]);});$('busImportConfirm').addEventListener('click',async()=>{if(!pendingBundle||!admin())return;const bundle=pendingBundle;$('busImportConfirm').disabled=true;try{const result=await api.importLocalBusNetwork(bundle,(done,total)=>{$('busImportSummary').textContent='Uploading validated network… '+Math.round(done/total*100)+'%';});$('busImportSummary').textContent=result.reused?'This identical network already exists; reused it without duplicating records or resetting metadata.':'Imported a new unverified version. Previous versions and staff reviews are preserved.';await loadNetwork(true,bundle.fingerprint);await scan();pendingBundle=null;}catch(e){$('busImportSummary').textContent='Could not import: '+e.message;$('busImportConfirm').disabled=false;}});}
async function open(manage=false,lineId='',direction='',pattern='',focusFinding=''){if(!canLeave())return;dirty=false;lastFocus=document.activeElement;if(!dialog.open)dialog.showModal();setMapLayersMenuOpen(false);if(!await ensureView())return;initMap();await window.tracksideAppReady;ui.set({busy:true});
 const preparedSources=!network&&!A.loadedAt
   ? Promise.resolve().then(()=>A.loadInfrastructure()).then(()=>null,error=>error)
   : null;
 const ok=await loadNetwork(false);
 ui.set({busy:false});if(manage&&admin()){$('busNetworkManagement').open=true;$('busNetworkManagement').scrollIntoView({block:'start'});}if(!ok)return;if(lineId){populateRoutes(lineId);directionChoice.value=direction;populatePatterns();const value=patternOption(pattern);if(pattern&&patternChoice.options.some(option=>option.value===value))patternChoice.value=value;}const reopeningSameRoute=!lineId&&lastScope===routeChoice.value;
 if(reopeningSameRoute&&canReuseScreen(routeChoice.value)){
   busMap.invalidateSize({pan:false});
   if(detailViewport)busMap.setView(detailViewport.center,detailViewport.zoom,{animate:false});
   paintDetail();
   return;
 }
 await scan(false,preparedSources);
 busMap.invalidateSize({pan:false});
 if(reopeningSameRoute&&detailViewport){busMap.setView(detailViewport.center,detailViewport.zoom,{animate:false});paintDetailStops();}
 else if(!reopeningSameRoute)fitRoute();
 if(focusFinding&&visible.some(f=>f.project_id===focusFinding))selectFinding(focusFinding,false);
}
function clearFilters(){scheduleChoice.value=categoryChoice.value=dateStart.value=dateFinish.value=agencyChoice.value=jurisdictionChoice.value=statusChoice.value=decisionChoice.value=directionChoice.value=patternChoice.value='';populatePatterns();page=0;render();}
function exportCsv(){if(screening||!lastScope||!visible.length)return;const rows=[['Network version','Network verification','Effective date','Route ID','Route name','Infrastructure ID','Project','Agency','Jurisdiction','Potential impact','Geometry basis','Location confidence','Distance feet','Directions and patterns','Stop IDs','Work windows','Simultaneous windows','Source','Trackside construction date source','GDOT funding source','Notice to proceed','Scheduled completion','Work completion','Progress (%)','Construction program years']];const windows=combinedWindows(),dateSources=new Map(A.infrastructureRows.filter(row=>row.manualSchedule).map(row=>[row.id,row.manualSchedule.source_url]));for(const f of visible)rows.push([network.fingerprint,network.verification_status,network.effective_date||'Not supplied',f.line_id,selectedRoute().line_name,f.project_id,f.project_name,f.agency,f.jurisdiction,C.label,f.geometry_basis,f.geometry_confidence,Math.round(f.distance_m/.3048),scopedAlignments(f).map(a=>a.dir_name+' / '+a.pattern+' / '+a.dir_id).join(' | '),[...new Set(scopedAlignments(f).flatMap(a=>a.stops.map(s=>s.stop_id)))].join(' | '),f.windows.map(w=>windowText(w,manualDates(f),f)).join(' | '),windows.filter(w=>w.project_ids.includes(f.project_id)).map(w=>new Date(w.first).toISOString().slice(0,10)+' → '+new Date(w.last).toISOString().slice(0,10)+' '+w.certainty+' '+w.physical).join(' | '),f.source_url,dateSources.get(f.project_id)||'',...D.gdotExportValues(f)]);const url=URL.createObjectURL(new Blob([T.csv(rows)],{type:'text/csv;charset=utf-8'})),a=N('a');a.href=url;a.download='trackside-local-bus-impacts.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
const developmentOverview=B('Development overview',()=>{const route=selectedRoute();if(!route||!window.TracksideBusProjectFilter)return;close();if(!dialog.open)window.TracksideBusProjectFilter.openOverview(route.line_id).catch(error=>{message('Could not open the development overview: '+error.message);if(!dialog.open)dialog.showModal();});});
$('busFit').after(developmentOverview);
$('busExportShapefile').addEventListener('click',()=>window.TracksideShapeExport?.open('bus_impacts'));
statusChoice.parentElement.hidden=decisionChoice.parentElement.hidden=!admin();setupImport();$('busRefresh').addEventListener('click',async()=>{if(!canLeave())return;dirty=false;if(await loadNetwork(true)){await scan(true);fitRoute();}});$('busFit').addEventListener('click',fitRoute);$('busExport').addEventListener('click',exportCsv);$('busShowStops').addEventListener('change',paintDetailStops);
networkChoice.addEventListener('change',async()=>{if(!canLeave()){networkChoice.value=network.fingerprint;return;}dirty=false;if(!await loadNetwork(false,networkChoice.value)){if(network)networkChoice.value=network.fingerprint;return;}await scan();fitRoute();});routeChoice.addEventListener('change',async()=>{if(!canLeave()){routeChoice.value=lastScope;return;}dirty=false;selected=null;directionChoice.value=patternChoice.value='';populatePatterns();await scan();fitRoute();});distanceChoice.dataset.previous=distanceChoice.value;distanceChoice.addEventListener('change',()=>{if(!canLeave()){distanceChoice.value=distanceChoice.dataset.previous;return;}distanceChoice.dataset.previous=distanceChoice.value;dirty=false;scan();});
for(const input of [directionChoice,patternChoice,categoryChoice,agencyChoice,jurisdictionChoice,statusChoice,decisionChoice,scheduleChoice,dateStart,dateFinish]){input.addEventListener('focus',()=>input.dataset.previous=input.value);input.addEventListener('change',()=>{if(!canLeave()){input.value=input.dataset.previous||'';return;}dirty=false;page=0;if(input===directionChoice)populatePatterns();render();input.dataset.previous=input.value;});}
const priorLayerCount=updateMapLayersCount;updateMapLayersCount=function(){priorLayerCount();const badge=$('mapLayersCount'),button=$('mapLayersButton');if(badge&&button){const count=Number(badge.textContent)+(mainToggle.checked?1:0)+(mainToggle.checked&&mainStopToggle.checked?1:0);badge.textContent=String(count);button.setAttribute('aria-label','Map layers, '+count+' visible');}};
mainToggle.addEventListener('change',async()=>{if(mainToggle.checked)await loadNetwork();paintMain();updateMapLayersCount();});mainStopToggle.addEventListener('change',()=>{updateMapLayersCount();if(mainStopToggle.checked&&!mainToggle.checked){mainToggle.checked=true;updateMapLayersCount();loadNetwork().then(paintMain);}else paintMainStops();});map.on('moveend zoomend',oncePerFrame(paintMainStops));
window.addEventListener('trackside:infrastructure-loaded',()=>{if(dialog.open&&!loadingSources&&!dirty&&network)scan(false);});function metadataDraft(){return admin()&&network&&(($('busNetworkEffectiveDate')?.value||'')!==(network.effective_date||'')||($('busNetworkVerification')?.value||'unverified')!==network.verification_status||($('busNetworkVerificationNote')?.value||'')!==(network.verification_note||'')||$('busModeEvidence')?.value||$('busModeSource')?.value);}
window.addEventListener('focus',async()=>{
  if((!dialog.open&&!mainToggle.checked)||dirty||screening||metadataDraft()||Date.now()-networkCheckedAt<FOCUS_CHECK_INTERVAL)return;
  const old=networkSignature();
  if(!await loadNetwork(true,'',true))return;
  if(dialog.open&&!dirty&&!screening&&!metadataDraft()&&(old!==networkSignature()||Date.now()-lastScanAt>=SCREEN_REUSE_INTERVAL))await scan(false);
});
const priorAdmin=updateAdminUi;updateAdminUi=function(...args){const value=priorAdmin(...args);ui.set({staff:!!admin()});adminEntry.hidden=!admin();$('busNetworkManagement').hidden=!admin();if(!admin()){reviews.clear();reviewReady=false;dirty=false;statusChoice.value=decisionChoice.value='';renderDetail();renderSaved();}renderManagement();if(dialog.open){if(admin())loadReviews().then(render);else render();}return value;};
async function applyMapView(view){
 mainRouteId=view.routeId||'';
 sharedBusSearch=mainRouteId?'':(view.search||'').trim();
 mainSearch.value='';
 mainToggle.checked=!!view.enabled||!!view.stops;
 mainStopToggle.checked=!!view.stops;
 const loaded=!mainToggle.checked||await loadNetwork();
 renderMainRoutePicker();
 paintMain();
 updateMapLayersCount();
 if(!loaded)throw Error('Local-bus routes could not load.');
 if(mainToggle.checked&&mainRouteId&&!mainMapRoutes().length)throw Error('The selected local bus route is unavailable.');
}
const demo=new URL(location.href).searchParams.get('demo');
if(demo==='route-78')Promise.resolve(window.tracksideAppReady).then(()=>{
 if(!document.querySelector('dialog[open],.modal.open')){
  window.TracksideWorkspacePreview?.activate('coordinate');
  return open(false,'33453c0b-48fb-417e-b08e-c92e4da5280f','','','atl-capital:4091');
 }
});
window.TracksideLocalBus={get legendState(){const routes=mainMapRoutes().map(r=>({line_name:r.line_name,line_color:r.line_color}));return {main:{enabled:mainToggle.checked,loaded:!!network,verified:network?.verification_status==="confirmed",routes,stops:mainStopToggle.checked,zoom:map.getZoom()},detail:{loaded:!!network,verified:network?.verification_status==="confirmed",route:selectedRoute()?{line_name:selectedRoute().line_name,line_color:selectedRoute().line_color}:null,potential:visible.length>0,markerKinds:[...new Set(visible.filter(f=>f.anchor).map(markerKind))],stops:!!busMap&&$("busShowStops").checked&&busMap.getZoom()>=14}};},open,applyMapView,refresh:()=>scan(true),get network(){return network;},get mapSelection(){return {routeId:mainRouteId,search:sharedBusSearch};},get findings(){return baseFindings;},get visibleFindings(){return visible;},get exportFindings(){return visible.map(f=>({...f,stop_ids:[...new Set(scopedAlignments(f).flatMap(a=>a.stops.map(s=>s.stop_id)))]}));},get mainExport(){return {directionIds:new Set(map.hasLayer(mainRoutes)?mainActiveDirections:[]),stopIds:new Set(map.hasLayer(mainStops)?mainStopMarkers.keys():[])};}};
})();
