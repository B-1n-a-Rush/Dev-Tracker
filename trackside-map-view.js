/* Account-free map-view links. Applies display settings; never writes public records. */
(function(){
'use strict';const C=window.TracksideMapViewCore;if(!C||typeof map==='undefined')return;
const $=id=>document.getElementById(id),N=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;},api=window.tracksideSupabase;
const button=N('button','map-share-button');button.id='shareMapView';button.type='button';button.setAttribute('aria-label','Share this map view');button.setAttribute('aria-haspopup','dialog');button.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 12a4 4 0 0 1 4-4h3a4 4 0 0 1 0 8h-2M15 12a4 4 0 0 1-4 4H8a4 4 0 0 1 0-8h2"/></svg><span class="map-share-word">Share view</span>';
button.title='Share this map view';
const panelHead=document.querySelector('.ws-panel-head');panelHead.insertBefore(button,panelHead.querySelector('.ws-collapse'));
const dialog=N('dialog','map-share-dialog');dialog.id='mapShareDialog';dialog.setAttribute('aria-labelledby','mapShareTitle');dialog.innerHTML='<div class="map-share-head"><div><div class="eyebrow">A view you can pass along</div><h2 id="mapShareTitle">Share this map view</h2><p>Give a coworker the same map position, layers and project filters. No account needed.</p></div><button type="button" class="map-share-close" id="mapShareClose" aria-label="Close map sharing">×</button></div><div class="map-share-body"><div id="mapShareSummary" class="map-share-summary"></div><label class="map-share-label" for="mapShareUrl">Share link</label><textarea class="map-share-url" id="mapShareUrl" readonly spellcheck="false"></textarea><div class="map-share-actions"><button type="button" class="map-share-copy" id="mapShareCopy" disabled>Copy link</button><a id="mapSharePreview" class="map-share-preview" target="_blank" rel="noopener noreferrer" hidden>Preview locally ↗</a></div><p id="mapShareMessage" class="map-share-message" role="status" aria-live="polite"></p><p class="map-share-notice">The link opens current public data, rather than a frozen snapshot. It contains map settings and public item references. Private notes, saved watches, sign-in details and edits are excluded.</p><p id="mapShareLocalNote" class="map-share-notice" hidden>This is a local preview. Public links need this version published to GitHub; use Preview locally to test here.</p></div>';
document.body.append(dialog);
const banner=N('div','map-view-banner');banner.id='mapViewBanner';banner.hidden=true;banner.setAttribute('role','status');const bannerText=N('p'),dismiss=N('button','','Dismiss');dismiss.type='button';dismiss.addEventListener('click',()=>{banner.hidden=true;});banner.append(bannerText,dismiss);document.querySelector('.map-area').append(banner);
let applying=false,restoration=0,build=0,focus=null,pendingState=null;
const local=location.protocol==='file:'||['localhost','127.0.0.1','[::1]'].includes(location.hostname);
const publicBase=local?publicTrackerUrl:location.origin+location.pathname;
const visible=e=>!!e&&!e.hidden&&getComputedStyle(e).display!=='none'&&!!e.getClientRects().length;
const checked=id=>!!$(id)?.checked,value=id=>$(id)?.value||'';
const countLabel=(n,label)=>n+' '+label+(n===1?'':'s');
const routeRef=r=>r.remoteId?{id:String(r.remoteId),name:r.name}:{name:r.name};
function findRoute(ref,kind){const list=kind==='rail'?railLines:brtArtRoutes;return ref.id?list.find(r=>String(r.remoteId)===ref.id):list.find(r=>kind==='rail'?r.name===ref.name:TracksideTransitCatalog.matchesName(r,ref.name));}
function routeSetting(c){return c?{kind:c.kind,route:routeRef(c.route)}:null;}
function notice(text){bannerText.textContent=text;banner.hidden=false;}
function cleanViewParameter(){if(applying)return;const u=new URL(location.href);if(!u.searchParams.has(C.parameter))return;u.searchParams.delete(C.parameter);history.replaceState(history.state,'',u.pathname+u.search+u.hash);}
const originalSync=syncSelectedProjectUrl;syncSelectedProjectUrl=function(...args){cleanViewParameter();return originalSync(...args);};
// User changes leave the received snapshot URL, so reload never silently reverts later edits.
map.on('dragstart zoomstart',cleanViewParameter);
document.addEventListener('trackside:place-selected',cleanViewParameter);
document.addEventListener('trackside:place-cleared',cleanViewParameter);
document.addEventListener('change',event=>{
 if(event.target.id==='stopRoutePreview')cleanViewParameter();
 if(['hereRadius','hereCompleted','hereLongRange'].includes(event.target.id)&&window.TracksidePlaceSearch?.shareSettings?.()?.nearby)cleanViewParameter();
},true);
document.addEventListener('click',event=>{
 if(event.target.closest?.('#closeDetailDrawer,#herePick')&&window.TracksidePlaceSearch?.shareSettings?.()?.nearby)cleanViewParameter();
},true);
document.addEventListener('click',event=>{if(event.target.closest?.('#activeFiltersBar button,#workspaceFilters .ws-filter-foot button,.city-overview-picker button'))cleanViewParameter();},true);document.addEventListener('change',e=>{if(e.target.closest?.('#workspaceFilters,#mapLayersControl,.city-view-card')||(e.target.matches?.('.overview-context-option input')||['driOnlyFilter','infraScheduleFilter'].includes(e.target.id)))cleanViewParameter();});document.addEventListener('input',e=>{if(['search','localBusMapSearch','sr2tSearch','infraProjectSearch'].includes(e.target.id))cleanViewParameter();});
async function publicProject(id){if(!api?.listDigestProjects)return false;const rows=await api.listDigestProjects();return rows.some(r=>r.id===id);}
async function capture(){
 if((typeof TracksideDiscoveryReview!=='undefined'&&TracksideDiscoveryReview.privateMapOpen)||window.TracksideInfrastructureReview?.mapOpen)throw Error('Exit the admin review or project preview before sharing a public map view.');
 const center=map.getCenter(),corridor=selectedCorridor(),detail=document.querySelector('.shell').classList.contains('detail-open'),place=window.TracksidePlaceSearch?.shareSettings?.();let selection=null,omitted='';
 if(detail&&visible($('detail'))&&selected){if(await publicProject(selected))selection={type:'project',id:selected};else omitted='The selected project is not publicly available; the link shares the map settings only.';}
 else if(detail&&visible($('stationDetail'))&&selectedStation())selection={type:'station',id:selectedStation()[0]};
 else if(detail&&visible($('corridorDetail'))&&corridor)selection={type:'route',...routeSetting(corridor)};
 else if(detail&&visible($('busStopDetail'))&&window.TracksideStopOverview?.selection)selection=window.TracksideStopOverview.selection;
 else if(detail&&visible($('busRouteDetail'))&&window.TracksideBusProjectFilter?.route)selection={type:'local-bus',id:window.TracksideBusProjectFilter.route.id};
 else if(detail&&visible($('studyAreaDetail'))&&studyAreaGeometry)selection={type:'study'};
 else if(detail&&visible($('infraSelectedProject'))&&window.TracksideLand?.selectedInfrastructureId)selection={type:'infrastructure',id:window.TracksideLand.selectedInfrastructureId};
 const reach=window.TracksideReach;
 if(!selection&&detail&&visible($('reachDetail'))&&reach?.selected)selection={type:'reach',id:String(reach.selected)};
 const site=window.TracksideSR2T?.mapView?.selected;if(!selection&&!place?.nearby&&site&&checked('layerSR2T'))selection={type:'sr2t',id:site};
 const sr=window.TracksideSR2T?.mapView||{},bus=window.TracksideLocalBus?.network;
 const routes=[...document.querySelectorAll('#mapRouteOptions input[data-route-name]:checked,#mapLrtRouteOptions input[data-route-name]:checked,#mapExistingRouteOptions input[data-route-name]:checked')].map(e=>brtArtRoutes.find(r=>r.name===e.dataset.routeName)).filter(Boolean).map(routeRef);
 const state=C.normalize({v:1,map:[center.lat,center.lng,map.getZoom()],workspace:selection&&selection.type!=='sr2t'?'explore':window.TracksideWorkspacePreview?.mode||'explore',cluster:projectClusteringEnabled,filters:{q:value('search'),status:value('status'),station:value('station'),stationFocus:focusedStationName,type:value('projectTypeFilter'),corridor:routeSetting(corridor),localBusRoute:window.TracksideBusProjectFilter?.route?.id,secondLocalBusRoute:window.TracksideBusProjectFilter?.secondRoute?.id,routeMatchMode,routeContext:showRouteContext,studyContext:showStudyContext,reach:reach?.selected?String(reach.selected):undefined,reachContext:reach?.showContext,radius:value('stationRadiusFilter'),units:value('residentialUnitsFilter'),verified:value('verifiedDateFilter'),county:value('countyFilter'),city:window.TracksideCityView?.showContext?'all':window.TracksideCityView?.value,cityFocus:window.TracksideCityView?.showContext?window.TracksideCityView.value:undefined,news:value('recentNewsFilter'),recent:recentlyUpdatedOnly,dri:checked('driOnlyFilter')},layers:{projects:checked('layerProjects'),boundaries:checked('layerBoundaries'),cities:checked('layerCityLimits'),parcels:checked('layerParcels'),rail:checked('layerRail'),stations:checked('layerStations'),infrastructure:checked('layerInfrastructure'),bus:checked('layerLocalBus'),stops:checked('layerLocalBusStops'),sr2t:checked('layerSR2T'),routes},bus:{...window.TracksideLocalBus?.mapSelection,network:bus?.fingerprint||''},sr2t:{search:sr.search||'',status:sr.status||'',jurisdiction:sr.jurisdiction||''},infrastructure:checked('layerInfrastructure')?{...window.TracksideLand?.shareFilters,panel:!selection&&detail&&visible($('infrastructureProfile'))}:undefined,study:studyAreaGeometry?structuredClone(studyAreaGeometry):null,selection,place});
 return{state,omitted};
}
function close(){build++;dialog.close();focus?.focus?.();}
function summarizePlace(place){
 if(!place)return;
 $('mapShareSummary').append(N('span','','Search pin: '+place.title));
 if(place.nearby)$('mapShareSummary').append(N('span','','What’s here? · '+Number((place.nearby.radiusMeters/1609.344).toFixed(2))+' mi'));
}
$('mapShareClose').addEventListener('click',close);dialog.addEventListener('cancel',e=>{e.preventDefault();close();});dialog.addEventListener('keydown',e=>{if(e.key==='Escape')e.stopPropagation();});dialog.addEventListener('click',e=>{if(e.target===dialog)close();});
async function open(profile){focus=document.activeElement;if(!dialog.open)dialog.showModal();const token=++build;$('mapShareCopy').disabled=true;$('mapShareUrl').value='';$('mapSharePreview').hidden=true;$('mapSharePreview').removeAttribute('href');$('mapShareMessage').textContent='Preparing the current map view…';$('mapShareSummary').replaceChildren();try{await window.tracksideAppReady;if(token!==build||!dialog.open)return;const {state,omitted}=profile?.selection?{state:C.normalize(profile),omitted:''}:await capture();if(token!==build||!dialog.open)return;const url=await C.buildUrl(publicBase,state);if(token!==build||!dialog.open)return;$('mapShareUrl').value=url;$('mapShareCopy').disabled=false;$('mapShareLocalNote').hidden=!local;if(local){const preview=new URL(location.href);preview.search=new URL(url).search;preview.hash='';$('mapSharePreview').href=preview.href;$('mapSharePreview').hidden=false;}const title=N('strong','',profile?.selection?'Public profile link':'Your current map'),description=N('span','',profile?.selection?'Opens the selected profile with a standard map view.':countLabel(state.layers.routes.length,'individual transit alignment')+' · '+countLabel(activeFilterDefinitions().length,'active project filter'));$('mapShareSummary').append(title,description);const names=[['projects','Development'],['rail','Rail lines'],['stations','Rail stations'],['infrastructure','Infrastructure'],['bus','Local bus'],['stops','Bus stops'],['sr2t','SR2T'],['boundaries','Boundaries'],['cities','City limits'],['parcels','Parcels']].filter(([key])=>state.layers[key]).map(([,name])=>name);if(names.length)$('mapShareSummary').append(N('span','','Layers: '+names.join(' · ')));if(state.selection){const selectedName=state.selection.type==='bus-stop'?'Stop '+state.selection.id+' · '+$('stopOverviewName').textContent:state.selection.type==='project'?projects.find(p=>p.id===state.selection.id)?.name:state.selection.type==='route'?state.selection.route.name:state.selection.id||'Custom study area';$('mapShareSummary').append(N('span','','Selected: '+selectedName));}summarizePlace(state.place);if(state.study)$('mapShareSummary').append(N('span','','Drawn study area included.'));$('mapShareMessage').textContent=omitted||'Ready to copy.';}catch(e){if(token===build)$('mapShareMessage').textContent='Could not create the link: '+e.message;}}
button.addEventListener('click',open);$('mapShareUrl').addEventListener('focus',()=> $('mapShareUrl').select());$('mapShareCopy').addEventListener('click',async()=>{try{await copyText($('mapShareUrl').value);$('mapShareMessage').textContent='Link copied. Your coworker can open it without signing in.';}catch{$('mapShareMessage').textContent='Select the link above and copy it manually.';}});
function choose(id,wanted,fallback,warnings){const e=$(id);if(!e)return;if([...e.options].some(o=>o.value===wanted)){e.value=wanted;return;}e.value=fallback;warnings.push('A saved '+(e.getAttribute('aria-label')||id)+' option is no longer available.');}
function toggle(id,on){const e=$(id);if(e)e.checked=on;}
function applyBaseLayers(state,warnings){const l=state.layers;for(const[id,layer,key]of[['layerProjects',projectLayer,'projects'],['layerBoundaries',serviceAreaLayer,'boundaries'],['layerRail',railLayer,'rail'],['layerStations',stationLayer,'stations']]){toggle(id,l[key]);setMapLayerVisible(layer,l[key]);}toggle('layerParcels',l.parcels);toggleParcels(l.parcels,false);const selectedRoutes=new Set();for(const ref of l.routes){const route=findRoute(ref,'rapid');if(route)selectedRoutes.add(route.name);else warnings.push('A shared transit alignment is no longer published.');}document.querySelectorAll('#mapRouteOptions input[data-route-name],#mapLrtRouteOptions input[data-route-name],#mapExistingRouteOptions input[data-route-name]').forEach(e=>{e.checked=selectedRoutes.has(e.dataset.routeName);setBrtRouteVisible(e.dataset.routeName,e.checked);});updateBrtMasterToggle();updateMapLayersCount();}
async function apply(state){
 const token=++restoration,warnings=[];applying=true;button.disabled=true;notice('Opening the shared map view…');const guard=()=>{if(token!==restoration)throw Error('Opening stopped.');};
 try{await window.tracksideAppReady;guard();if(window.TracksideWorkspacePreview?.activate(state.workspace)===false)throw Error('Close your current tool before opening the shared map.');
  projectUrlSyncPaused=true;window.TracksidePlaceSearch?.clear();window.TracksideHere?.dismiss();clearAllFilters();clearStudyArea({renderAfter:false,clearDetail:false});clearDetailPanel();
  const f=state.filters;
  $('search').value=f.q;
  $('status').value=f.status;
  const availableTypes=[...$('developmentTypeOptions').querySelectorAll('input[type="checkbox"]')].map(input=>input.value);
  if(f.type==='all'||f.type.split(',').every(type=>availableTypes.includes(type)))$('projectTypeFilter').value=f.type;
  else warnings.push('A saved Development type option is no longer available.');
  for(const[id,wanted,fallback]of[['station',f.station,'all'],['stationRadiusFilter',f.radius,'0.5'],['residentialUnitsFilter',f.units,'all'],['verifiedDateFilter',f.verified,'all'],['countyFilter',f.county,'all'],['recentNewsFilter',f.news,'all']])choose(id,wanted,fallback,warnings);
  if(f.cityFocus||f.city!=='all')try{await window.TracksideCityView.select(f.cityFocus||f.city,{fitMap:false,showContext:!!f.cityFocus});guard();}catch(error){warnings.push(error.message);}
  recentlyUpdatedOnly=f.recent;driOnlyFilter.checked=f.dri;updateStationBufferRadius();if(f.corridor){const route=findRoute(f.corridor.route,f.corridor.kind);if(route)corridorSelect.value=(f.corridor.kind==='rail'?'rail:':isExistingTransitRoute(route)?'service:':'rapid:')+route.name;else warnings.push('The selected corridor is no longer available.');}
  if(f.stationFocus){
   if(railStations.some(([name])=>name===f.stationFocus))focusedStationName=f.stationFocus;
   else warnings.push('The selected station is no longer available.');
  }
  if(selectedStation())handleStationSelection();else if(selectedCorridor())handleCorridorSelection();projectClusteringEnabled=state.cluster;updateProjectClusteringControl();
  if(state.study){studyAreaGeometry=structuredClone(state.study);showStudyContext=!!f.studyContext;if(state.study.type==='buffer')$('studyBufferMiles').value=String(state.study.radiusMeters/1609.344);drawStudyAreaGeometry();updateStudyAreaControls();}
  applyBaseLayers(state,warnings);map.invalidateSize();map.setView(state.map.slice(0,2),state.map[2],{animate:false});
  const tasks=[];if(f.localBusRoute&&window.TracksideBusProjectFilter)tasks.push(window.TracksideBusProjectFilter.restore(f.localBusRoute,f.secondLocalBusRoute));if(window.TracksideCityLimits)tasks.push(window.TracksideCityLimits.setVisible(state.layers.cities));if(f.news!=='all'&&window.TracksideNews)tasks.push(window.TracksideNews.load());if(window.TracksideLocalBus?.applyMapView)tasks.push(window.TracksideLocalBus.applyMapView({enabled:state.layers.bus,stops:state.layers.stops,search:state.bus.search,routeId:state.bus.routeId}).then(()=>{const current=window.TracksideLocalBus.network?.fingerprint;if(state.bus.network&&current&&current!==state.bus.network)warnings.push('The local-bus network has changed since this view was shared.');}));
  if(window.TracksideSR2T?.applyMapView)tasks.push(window.TracksideSR2T.applyMapView({...state.sr2t,enabled:state.layers.sr2t,selected:state.selection?.type==='sr2t'?state.selection.id:''}));
  if(window.TracksideLand?.applyMapView)tasks.push(window.TracksideLand.applyMapView({enabled:state.layers.infrastructure,load:state.selection?.type==='infrastructure',filters:state.infrastructure,findRoute,guard}));
  for(const result of await Promise.allSettled(tasks))if(result.status==='rejected')warnings.push(result.reason?.message||'A requested map layer did not load.');guard();
  routeMatchMode=comparingRoutes() ? f.routeMatchMode : 'either';
  showRouteContext=!!f.routeContext;
  clearDetailPanel();const s=state.selection;
  if(!s&&state.infrastructure?.panel&&checked('layerInfrastructure'))window.TracksideLand?.showSharedInfrastructure();
  if(s?.type==='bus-stop'){
   try{
    await window.TracksideBusProjectFilter.load();
    guard();
    if(!window.TracksideStopOverview.restoreSharedStop(s))warnings.push('Stop '+s.id+' is no longer listed on the shared route. Check the current network.');
   }catch(error){guard();warnings.push('Could not load the bus network for stop '+s.id+'.');}
  }
  if(f.reach){
   if(window.TracksideReach?.get(f.reach)){
    window.TracksideReach.open(f.reach,{fit:false,showContext:f.reachContext,activate:false});
    if(s?.type!=='reach'){window.TracksideReach.hideOverview();setDetailDrawerOpen(false);}
   }else warnings.push('The selected Reach zone is unavailable.');
  }
  if(s){if(s.type==='project'){const isPublic=await publicProject(s.id);guard();if(isPublic&&projects.some(p=>p.id===s.id))show(s.id);else warnings.push('The shared project is no longer publicly available.');}else if(s.type==='station'){const station=railStations.find(r=>r[0]===s.id);if(station)showStationOverview(station);else warnings.push('The shared station is unavailable.');}else if(s.type==='route'){const r=findRoute(s.route,s.kind);if(r)showCorridorOverview({kind:s.kind==='rail'?'rail':isExistingTransitRoute(r)?'service':'rapid',name:r.name,mode:s.kind==='rail'?'MARTA rail':transitDisplayMode(r),route:r});else warnings.push('The shared route overview is unavailable.');}else if(s.type==='local-bus'){if(!window.TracksideBusProjectFilter?.showOverview({focus:false}))warnings.push('The shared local bus overview is unavailable.');}else if(s.type==='study'&&studyAreaGeometry)showStudyAreaOverview();else if(s.type==='infrastructure'){const r=window.TracksideLand?.infrastructureRows.find(r=>r.id===s.id);if(r)window.TracksideLand.focusInfrastructure(r);else warnings.push('The selected infrastructure record is not available in the loaded feeds.');}}
  if(state.place){
   try{
    if(!window.TracksidePlaceSearch?.restoreSharedPlace)throw Error('Address search is unavailable.');
    const warning=await window.TracksidePlaceSearch.restoreSharedPlace(state.place);guard();
    if(warning)warnings.push(warning);
   }catch(error){warnings.push('The shared search location could not fully open. '+error.message);}
  }
  render();updateDiscoveryControls();updateMapLayersCount();await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));guard();map.invalidateSize();map.setView(state.map.slice(0,2),state.map[2],{animate:false});notice(warnings.length?'Shared view opened with limits: '+[...new Set(warnings)].join(' '):s?.type==='bus-stop'?'Shared stop '+s.id+' opened.':'Shared map view opened · showing current public data.');
 }catch(e){if(token===restoration)notice('Could not fully open this map view: '+e.message);}finally{if(token===restoration){projectUrlSyncPaused=false;applying=false;button.disabled=false;}}
}
function requestApply(state){if(applying){pendingState=state;return;}return apply(state).finally(()=>{if(pendingState){const next=pendingState;pendingState=null;requestApply(next);}});}
async function restore(){
 const url=location.href;
 let state;
 try{state=await C.readUrl(url);}catch(error){if(location.href===url)notice(error.message);return;}
 if(!state||location.href!==url)return;
 if(document.querySelector('dialog[open],.modal.open')){notice('Close your current tool, then reload to open this shared map view.');return;}
 return requestApply(state);
}
function profileButton(profileId,label,id,openProfile){
  const profile=$(profileId);
  if(!profile)return;
  const control=N('button','',label);
  control.id=id;control.type='button';control.addEventListener('click',openProfile);
  window.TracksideOverviewActions.add(profile,'share',control);
}
let openedStation,openedCorridor;
const previousStation=showStationOverview;
showStationOverview=function (station,...args){openedStation=station;return previousStation.call(this,station,...args);};
const previousCorridor=showCorridorOverview;
showCorridorOverview=function (corridor,...args){openedCorridor=corridor;return previousCorridor.call(this,corridor,...args);};
profileButton('stationDetail','Share station','shareStationProfile',()=>{
  if(!openedStation)return;
  const [id,lat,lng]=openedStation;
  open({v:1,map:[lat,lng,15],filters:focusedStationName===id?{stationFocus:id}:{station:id},selection:{type:'station',id}});
});
function corridorProfileState(corridor){
  const settings=routeSetting(corridor),bounds=L.latLngBounds(routePointParts(corridor.route).flat());
  if(!bounds.isValid())return null;
  const center=bounds.getCenter(),zoom=Math.max(9,Math.min(15,map.getBoundsZoom(bounds.pad(.12))));
  return {v:1,map:[center.lat,center.lng,zoom],filters:{corridor:settings,routeContext:showRouteContext},
    layers:{routes:settings.kind==='rail'?[]:[settings.route]},selection:{type:'route',...settings}};
}
profileButton('corridorDetail','Share corridor','shareCorridorProfile',()=>{
  if(!openedCorridor)return;
  const state=corridorProfileState(openedCorridor);
  if(state)open(state);
  else notice('This corridor has no available alignment.');
});
window.addEventListener('popstate',restore);
const restored=document.readyState==='loading'
 ?new Promise(resolve=>document.addEventListener('DOMContentLoaded',()=>resolve(restore()),{once:true}))
 :Promise.resolve(restore());
window.TracksideMapView={open,restored,async currentLink(){const {state}=await capture();return C.buildUrl(publicBase,state);},
 async corridorLink(route){const state=corridorProfileState({kind:'rapid',route});return state?C.buildUrl(publicBase,state):null;}};
})();
