/* Export service bridge: React owns the window; existing data collection and ZIP engine stay in place. */
(function(){
'use strict';const D=window.TracksideShapeData,S=window.TracksideShapefile,api=window.tracksideSupabase,State=window.TracksideShapeState;if(!D||!S||!api||!State)return;
const $=id=>document.getElementById(id),N=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;},admin=()=>typeof supabaseAdmin!=='undefined'&&!!supabaseAdmin&&!(typeof pendingInviteActivation!=='undefined'&&pendingInviteActivation);
const dialog=N('dialog','coord-dialog shape-dialog');dialog.id='shapeExportDialog';dialog.setAttribute('aria-labelledby','shapeExportTitle');const host=N('div','shape-react-root');dialog.append(host);document.body.append(dialog);
let busy=false,run=0,worker=null,abortBuild=null,focus=null,networkPromise=null,lastAdmin=admin(),view=null,viewRequest=0,rendererPromise=null;
let previewRun=0,previewTimer,previewKey='',previewCache=null,abortCount=null;
const shapefileWorker='trackside-shapefile.js?v=20261215-stages';
const descriptions=[
['development_projects','Development projects','All published projects and structured development fields.'],
['development_parcels','Project-linked parcels','Parcel polygons attached to all published developments.'],
['high_capacity_routes','BRT / ART / LRT projects','Published project alignments; existing streetcar service is a separate layer.'],
['existing_streetcar','Atlanta Streetcar — existing service','Saved full alignment and color; source mode retained, no construction dates assigned.'],
['rail_reference','MARTA rail line references','Published MARTA GTFS rail service alignments, including shared trunks.'],
['rail_stations','MARTA rail stations','All built-in station reference locations.'],
['planning_stops','ART / BRT planning stop references','Current mapped stop references used by Walking access; planning status retained.'],
['local_bus_routes','Local bus route alignments','Full active imported network; separate directions and patterns, with relationship CSV.'],
['local_bus_stops','Local bus stops','All stops related to local-bus directions, independent of map zoom.'],
['sr2t_stops','Safe Routes to Transit','All active published SR2T sites and linked stops; multi-stop site IDs retained.'],
['reach_zones','MARTA Reach zones','All 12 imported zone boundaries with import provenance.'],
['public_infrastructure','Public infrastructure','All currently loaded reconciled source records; loads the existing feeds if needed.'],
['loaded_parcels','Loaded tax parcels','Parcel records from the last loaded map area; not entire counties.'],
['city_limits','City limits','Published Census municipal polygons in the service area.'],
['service_area','Service-area boundaries','Currently loaded Atlanta, Fulton, DeKalb and Clayton boundary polygons.'],
['study_area','Current study area','Your completed polygon or custom buffer.'],
['station_buffer','Current station buffer','The selected station and its current radius.'],
['walking_paths','Current walking-access paths','Calculated reachable paths with walking-time bands and source information.'],
['bus_impacts','Current bus construction findings','Potential matches from the last route screening; no private review notes.']
];
function available(id){switch(id){case'reach_zones':return !!window.TRACKSIDE_REACH_DATA;case'loaded_parcels':return !!window.TracksideLand?.parcelFeatures?.length;case'service_area':return !!(typeof serviceAreaLayer!=='undefined'&&serviceAreaLayer.getLayers().length);case'study_area':return typeof studyAreaGeometry!=='undefined'&&!!studyAreaGeometry;case'station_buffer':return typeof stationBuffer!=='undefined'&&!!stationBuffer;case'walking_paths':return !!window.TracksideWalkingAccess?.result;case'bus_impacts':return !!window.TracksideLocalBus?.visibleFindings?.length;case'public_infrastructure':return !!window.TracksideLand;default:return true;}}

const analysisLayers=new Set(['public_infrastructure','study_area','station_buffer','walking_paths','bus_impacts']);
const publishedLayers=new Set(descriptions.map(([id])=>id).filter(id=>!analysisLayers.has(id)||id==='public_infrastructure'));
const enabled=id=>!!$(id)?.checked;
function viewLayer(id){
 switch(id){
  case'development_projects':return enabled('layerProjects');
  case'development_parcels':return !!selected&&map.hasLayer(projectParcelLayer)&&projectParcelLayer.getLayers().length>0;
  case'high_capacity_routes':return !!document.querySelector('#mapRouteOptions input[data-route-name]:checked,#mapLrtRouteOptions input[data-route-name]:checked');
  case'existing_streetcar':return !!document.querySelector('#mapExistingRouteOptions input[data-route-name]:checked');
  case'rail_reference':return enabled('layerRail');
  case'rail_stations':return enabled('layerStations');
  case'local_bus_routes':return enabled('layerLocalBus')&&!!window.TracksideLocalBus?.mainExport.directionIds.size;
  case'local_bus_stops':return enabled('layerLocalBus')&&enabled('layerLocalBusStops')&&!!window.TracksideLocalBus?.mainExport.stopIds.size;
  case'sr2t_stops':return enabled('layerSR2T')&&!!window.TracksideSR2T?.mapExportKeys.size;
  case'reach_zones':return enabled('layerReach');
  case'public_infrastructure':return enabled('layerInfrastructure')&&!!window.TracksideLand?.loadedAt;
  case'loaded_parcels':return enabled('layerParcels')&&map.getZoom()>=parcelMinimumZoom;
  case'city_limits':return !!window.TracksideCityLimits?.visible;
  case'service_area':return enabled('layerBoundaries');
  case'study_area':return !!studyAreaGeometry&&map.hasLayer(studyAreaLayer);
  case'station_buffer':return !!stationBuffer&&map.hasLayer(stationBuffer);
  default:return false;
 }
}
function listedInScope(id,scope){
 return scope==='view'?viewLayer(id):scope==='analysis'?analysisLayers.has(id):publishedLayers.has(id);
}
function availableInScope(id,scope){return available(id)&&listedInScope(id,scope);}
const model=State.create(descriptions,availableInScope,admin,id=>analysisLayers.has(id)?'analysis':'published',listedInScope,()=>{
 const bounds=map.getBounds();
 return contextProjects.some(project=>bounds.contains([project.lat,project.lng]));
});
function exportView(includeFadedProjects){
 const bounds=map.getBounds();
 const matching=new Set(lastVisibleProjects.map(project=>String(project.id)));
 const select=includeFadedProjects?new Set(projectsShownOnMap().map(project=>String(project.id))):matching;
 const routes=new Set([...document.querySelectorAll('#mapLayersPanel input[data-route-name]:checked')].map(input=>input.dataset.routeName));
 return {bounds:[bounds.getWest(),bounds.getSouth(),bounds.getEast(),bounds.getNorth()],projectId:selected,
  projects:select,matching,includeFadedProjects,routes,network:window.TracksideLocalBus?.network,bus:window.TracksideLocalBus?.mainExport,
  sr2t:window.TracksideSR2T?.mapExportKeys};
}
function message(text,error=false){model.message(text,error);}
function sync(){model.setBusy(busy);}
function cancel(){resetPreview();run++;worker?.terminate();worker=null;abortBuild?.(Error('Export canceled.'));abortBuild=null;busy=false;sync();}
function close(){viewRequest++;cancel();dialog.close();focus?.focus?.();}
function loading(failed=false){if(view)return;const box=N('div','shape-loading');box.append(N('h2','','Export map data'));box.querySelector('h2').id='shapeExportTitle';const note=N('p','',failed?'The export controls could not load. Retry or close this window.':'Opening export controls…');note.setAttribute('role',failed?'alert':'status');box.append(note);if(failed){const retry=N('button','land-button','Retry loading exports');retry.type='button';retry.addEventListener('click',()=>open(model.getSnapshot().toolLayer||undefined));box.append(retry);}const b=N('button','land-button','Close shapefile export');b.type='button';b.addEventListener('click',close);box.append(b);host.replaceChildren(box);}
function renderer(){if(window.TracksideShapeReact?.mount)return Promise.resolve(window.TracksideShapeReact);if(rendererPromise)return rendererPromise;rendererPromise=new Promise((resolve,reject)=>{const script=N('script');let finished=false;const finish=(err)=>{if(finished)return;finished=true;clearTimeout(timer);if(err){script.remove();reject(err);}else resolve(window.TracksideShapeReact);};const timer=setTimeout(()=>finish(Error('Export controls took too long to load.')),20000);script.src=new URL('react-ui/trackside-shape-react.js?v=a967e16d067d',document.baseURI).href;script.onload=()=>finish(window.TracksideShapeReact?.mount?null:Error('Export controls did not initialize.'));script.onerror=()=>finish(Error('Export controls could not load.'));document.head.append(script);}).finally(()=>{rendererPromise=null;});return rendererPromise;}
const changesPreview=change=>(...args)=>{change(...args);queuePreview();};
const actions=Object.freeze({toggleLayer:changesPreview(model.toggleLayer),selectAll:changesPreview(model.selectAll),clearSelection:changesPreview(model.clearSelection),refresh:changesPreview(()=>{previewKey='';model.refresh();}),setScope:changesPreview(model.setScope),setIncludeFadedProjects:changesPreview(model.setIncludeFadedProjects),setIncludeDrafts:model.setIncludeDrafts,download,close,help:()=>window.TracksideControlsGuide?.open('layers')});
async function open(only){cancel();if(!dialog.open)focus=document.activeElement;model.open(only);const request=++viewRequest;if(!dialog.open)dialog.showModal();queuePreview();if(view)return;loading();try{const ui=await renderer();if(request!==viewRequest||!dialog.open)return;view=ui.mount(host,{getSnapshot:model.getSnapshot,subscribe:model.subscribe,actions});}catch(error){if(request===viewRequest&&dialog.open){message(error.message,true);loading(true);}}}
dialog.addEventListener('cancel',e=>{e.preventDefault();e.stopPropagation();close();});dialog.addEventListener('keydown',e=>{if(e.key==='Escape')e.stopPropagation();});
async function network(){if(networkPromise)return networkPromise;networkPromise=(async()=>{const versions=await api.listLocalBusNetworks(),meta=versions.find(n=>n.is_active);if(!meta)throw Error('No active imported local-bus network is available.');const cached=window.TracksideLocalBus?.network;return cached?.fingerprint===meta.fingerprint?{...cached,...meta}:{...await api.getLocalBusNetwork(meta.fingerprint),...meta};})();try{return await networkPromise;}finally{networkPromise=null;}}
const fc=(id,title,features,scope,source='Metro Atlanta Transit & Development Tracker')=>({id,title,features,scope,source});
function routeGeometry(route){return{type:'MultiLineString',coordinates:routePointParts(route).map(line=>line.map(p=>[p[1],p[0]]))};}
function layerFeatures(layer){const value=layer?.toGeoJSON?.(false);return value?.features||value?.type==='Feature'?[...(value?.features||[value])]:[];}
async function collect(ids,scope,guard,view,progress=message){
 const includeDrafts=false;const layers=[],want=id=>ids.includes(id);let ps=null,net=null;if(want('development_projects')||want('development_parcels')){ps=await api.listPublishedProjects();guard();if(want('development_projects')){
  const layer=D.projects(ps);
  if(view)layer.metadata={...layer.metadata,include_faded_projects:view.includeFadedProjects};
  layers.push(layer);
 }if(want('development_parcels'))layers.push(fc('development_parcels','Project-linked parcel boundaries',ps.flatMap(p=>(p.parcels||[]).map(a=>D.feature(a.geometry||null,{project_id:p.id,project_name:p.name,parcel_id:String(a.id||''),jurisdiction:a.county||''}))),'All parcel links on published projects; one record per project/parcel membership.','Parcel references stored on published tracker projects'));}
if(view){
 for(const [id,title,existing] of [['high_capacity_routes','Published BRT / ART / LRT routes',false],['existing_streetcar','Atlanta Streetcar',true]])if(want(id))layers.push(fc(id,title,brtArtRoutes.filter(r=>view.routes.has(r.name)&&isExistingTransitRoute(r)===existing).map(r=>D.feature(routeGeometry(r),{id:r.remoteId||r.name,name:r.name,mode:transitDisplayMode(r),color:r.color})),''));
}
if(!view&&want('high_capacity_routes')){const [rows,schedules]=await Promise.all([api.listTransitRoutes(),api.listRouteSchedules()]);guard();const byRoute=new Map(schedules.map(s=>[String(s.route_id),s]));layers.push(fc('high_capacity_routes','Published BRT / ART / LRT routes',rows.filter(r=>r.is_published!==false&&!TracksideTransitCatalog.existing(r)).map(r=>D.feature(r.geometry,{id:String(r.id),slug:r.slug,name:r.name,mode:r.mode,color:r.color,dash_array:r.dash_array,miles:r.miles,source_filename:r.source_filename,updated_at:r.updated_at,construction_start:byRoute.get(String(r.id))?.construction_start||'',construction_finish:byRoute.get(String(r.id))?.construction_finish||'',start_label:byRoute.get(String(r.id))?.start_label||'',finish_label:byRoute.get(String(r.id))?.finish_label||'',construction_phase:byRoute.get(String(r.id))?.phase||'',schedule_source_url:byRoute.get(String(r.id))?.source_url||'',schedule_source_title:byRoute.get(String(r.id))?.source_title||'',schedule_checked_at:byRoute.get(String(r.id))?.checked_at||''})),'All published database routes; original saved geometry, independent of selected layers. No route construction dates invented.'));}
if(!view&&want('existing_streetcar')){const rows=await api.listTransitRoutes();guard();layers.push(fc('existing_streetcar','Atlanta Streetcar — existing transit service',rows.filter(r=>r.is_published!==false&&TracksideTransitCatalog.existing(r)).map(r=>D.feature(r.geometry,{id:String(r.id),slug:r.slug,name:r.name,mode:'Streetcar',source_mode:r.mode,service_status:'Existing service',color:r.color,miles:r.miles,source_filename:r.source_filename,updated_at:r.updated_at})),'Saved full streetcar alignment, independent of map visibility. No operating calendar or construction window inferred.'));}
if(want('rail_reference'))layers.push(fc('rail_reference','MARTA GTFS rail alignments',railLines.map(r=>D.feature(routeGeometry(r),{name:r.name,color:r.color,shared_colors:r.sharedColors||[],geometry_basis:'MARTA GTFS service shape, simplified to 2 meters',feed_date:window.TracksideRailGeometry?.source.effectiveDate})),'MARTA GTFS planning geometry, including shared trunks. Coordinates use the source alignment without map display offsets.'));
if(want('rail_stations'))layers.push(fc('rail_stations','MARTA station references',railStations.map(s=>D.feature(D.point([s[2],s[1]]),{name:s[0],lines:s[3],gtfs_stop_id:s[4],location_basis:'MARTA GTFS parent station',feed_date:window.TracksideRailGeometry?.source.effectiveDate})),'All MARTA GTFS heavy-rail parent station points.'));
if(want('planning_stops')){const legacy=[campbelltonBrt,southlakeBrt,bufordArt,northAveBrt,metropolitanArt,clevelandAveArt];const rows=window.TracksideWalkCore.origins([],brtArtRoutes,legacy);layers.push(fc('planning_stops','ART / BRT mapped planning stop references',rows.map(r=>D.feature(D.point(r.point),{id:r.id,name:r.label,route:r.route,reference_kind:r.kind,planning_reference:r.planningReference??true})),'Mapped current route-stop/planning references from the Walking access origin catalog. Not a confirmed operational stop inventory.'));}
if(want('local_bus_routes')||want('local_bus_stops')){progress('Loading the full local-bus network…');net=view?.network||await network();guard();layers.push(...D.localBus(net,window.TracksideBusCore.routes(net.data,window.TRACKSIDE_BUS_MODE_REFERENCE,net.mode_overrides||{})).filter(l=>want(l.id)));}
if(want('sr2t_stops')){const staff=includeDrafts&&admin(),rows=await api.listSR2TSites(staff,false),versions=net?[net]:await api.listLocalBusNetworks();guard();layers.push(D.sr2t(rows,versions.find(n=>n.is_active)||{},staff));}
if(want('reach_zones')){
 const data=window.TRACKSIDE_REACH_DATA;
 if(!data)throw Error('MARTA Reach boundaries could not load.');
 layers.push(fc('reach_zones','MARTA Reach zone boundaries',data.features.map(zone=>D.feature(zone.geometry,{
  zone_id:zone.id,name:zone.properties.name,boundary_revision:zone.properties.boundary_revision,
  import_date:data.source.imported_on,source_file:data.source.filename,source_crs:data.source.crs,official_service_url:window.TracksideReachService.source
 })),'Imported boundaries only. Service effective date was not supplied.','User-supplied GIS export'));
}
if(want('city_limits')){const city=window.TracksideCityLimits;await city.load();guard();layers.push(fc('city_limits','Census city limits',city.exportFeatures,'Published municipal boundaries.','U.S. Census Bureau'));}
if(want('public_infrastructure')){const a=window.TracksideLand;if(!a.loadedAt){message('Loading official infrastructure feeds…');await a.loadInfrastructure();guard();}if(!a.loadedAt)throw Error('Infrastructure sources did not load. Retry that layer.');await a.refreshPublished?.();guard();const records=(scope==='published'?a.infrastructureRows:a.screenedRows).filter(r=>!r.localDiscovery);
 const projects=D.infrastructure(records,a.sourceResults,a.loadedAt.toISOString(),scope!=='published');
 layers.push(projects);
 const included=new Set(projects.features.map(f=>f.properties.id));
 const segments=D.activityFeatures(records.filter(r=>included.has(r.id)));
 if(segments.length)layers.push(fc('construction_activity','Published construction activity',segments,'Reviewed work limits on matching public infrastructure projects. Scheduled starts are unconfirmed.'));
}
if(want('loaded_parcels'))layers.push(fc('loaded_parcels','Loaded tax-parcel records',structuredClone(window.TracksideLand.parcelFeatures),'Source records from the last loaded parcel map area, which may differ after panning with parcels disabled. No full-county extraction is implied.','Public municipal/county parcel GIS; source_url and jurisdiction on each record.'));
if(want('service_area'))layers.push(fc('service_area','Loaded service-area boundaries',layerFeatures(serviceAreaLayer),'Currently loaded service-area polygons.','US Census Bureau TIGERweb; boundary data © U.S. Census Bureau'));
if(want('study_area')){const a=studyAreaGeometry,g=a.type==='buffer'?D.circle(a.center,a.radiusMeters):{type:'Polygon',coordinates:[a.points.map(p=>[p.lng,p.lat])]};layers.push(fc('study_area','Current user-defined study area',[D.feature(g,{type:a.type,radius_m:a.radiusMeters||null,buffer_vertices:a.type==='buffer'?128:null})],'Completed current study area. Circular buffers are 128-segment geodesic polygon approximations.'));
}
if(want('station_buffer'))layers.push(fc('station_buffer','Current station radius',[D.feature(D.circle([stationBuffer.getLatLng().lat,stationBuffer.getLatLng().lng],stationBuffer.getRadius()),{station:typeof selectedStation==='function'?selectedStation()?.[0]||'':'',radius_m:stationBuffer.getRadius(),buffer_vertices:128})],'Current station buffer as a 128-segment geodesic polygon approximation.'));
if(want('walking_paths')){const a=window.TracksideWalkingAccess,b=a.network,value=window.TracksideWalkCore.bandedFeatureCollection(a.result,{speed:Number($('walkSpeed').value)});layers.push({...fc('walking_paths','Current mapped walking access',value.features,'Current reachable path segments, preserving time bands. Network estimates only; no accessibility or current-condition certification.',b.attribution||'© OpenStreetMap contributors / ODbL 1.0, https://www.openstreetmap.org/copyright'),metadata:{origin:a.currentOrigin?.label,start_basis:a.startBasis,time_minutes:Number($('walkMinutes').value),speed_m_s:Number($('walkSpeed').value),avoid_mapped_stairs:$('walkAvoidSteps').checked,source_url:b.source_url,retrieved_at:b.retrieved_at,license:b.license||'ODbL 1.0',license_url:b.license_url}});}
if(want('bus_impacts')){const rows=window.TracksideLocalBus.exportFindings;layers.push(fc('bus_impacts','Current potential bus construction findings',rows.map(f=>D.feature(f.geometry||null,{project_id:f.project_id,project_name:f.project_name,line_id:f.line_id,agency:f.agency,jurisdiction:f.jurisdiction,match_reason:f.reason,distance_m:f.distance_m,geometry_confidence:f.geometry_confidence,stop_ids:f.stop_ids,...(f.permit?{permit_no:f.permit.number,permit_start:f.windows[0]?.start,permit_end:f.windows[0]?.finish,permit_work:f.permitDetails}:{construction_windows:f.windows}),...(f.gdotSchedule?D.gdotProps(f):{}),potential_impact:true,review_label:'Potential impact - review needed'})),'Current filtered route-screening analysis, including direction and pattern filters. No closure, delay, approved detour or confirmed service interruption is implied. Private review information is excluded.'));}
if(!view)return layers.map(layer=>scope==='analysis'?{...layer,
 scope:layer.id==='public_infrastructure'?'Current filtered public infrastructure analysis. Only matching mapped source records.':layer.scope,
 metadata:{...layer.metadata,export_scope:scope}}:{...layer,metadata:{...layer.metadata,export_scope:scope}});
 return D.mapView(layers,view.bounds,window.TracksideLandCore.prepareIntersector,(id,p)=>{
  switch(id){
   case'development_projects':return view.projects.has(String(p.id));
   case'development_parcels':return p.project_id===view.projectId;
   case'local_bus_routes':return !!view.bus?.directionIds.has(p.dir_id);
   case'local_bus_stops':return !!view.bus?.stopIds.has(p.stop_id);
   case'sr2t_stops':return !!view.sr2t?.has(JSON.stringify([p.site_id,p.stop_id||p.stop_number]));
   default:return true;
  }
 });
}
function build(layers){return new Promise((resolve,reject)=>{abortBuild=reject;try{worker=new Worker(new URL(shapefileWorker,document.baseURI));worker.onmessage=e=>{worker?.terminate();worker=null;abortBuild=null;e.data.ok?resolve(e.data):reject(Error(e.data.error));};worker.onerror=()=>{worker?.terminate();worker=null;abortBuild=null;try{resolve(S.build(layers));}catch(error){reject(error);}};worker.postMessage({layers,options:{}});}catch{abortBuild=null;try{resolve(S.build(layers));}catch(error){reject(error);}}});}
function formatCounts(summary,layers,view){
 const count=(number,label,plural=label+'s')=>number.toLocaleString()+' '+(number===1?label:plural);
 const parts=[summary.projects==null?'':count(summary.projects,'project'),count(summary.gis_features,'GIS feature')].filter(Boolean);
 if(view?.includeFadedProjects){
  const pins=layers.find(layer=>layer.id==='development_projects')?.features||[];
  const surrounding=pins.filter(pin=>!view.matching.has(String(pin.properties.id))).length;
  if(surrounding)parts.push((pins.length-surrounding).toLocaleString()+' matching + '+surrounding.toLocaleString()+' surrounding');
 }
 if(summary.unmapped)parts.push(count(summary.unmapped,'unmapped record'));
 return parts.join(' · ');
}
function downloadSummary(result){
 const summary=result.summary||{projects:null,gis_features:result.manifest.reduce((n,m)=>n+(m.mapped??m.records-m.unmapped),0),unmapped:result.manifest.reduce((n,m)=>n+m.unmapped,0)};
 return 'Downloaded '+formatCounts(summary)+'.';
}
function resetPreview(){
 previewRun++;
 clearTimeout(previewTimer);
 abortCount?.();
 previewKey='';
 previewCache=null;
 model.setPreview('');
}
function readExportSelection(){
 const ids=model.selected(),{scope,includeFadedProjects}=model.getSnapshot();
 const view=ids.length&&scope==='view'?exportView(includeFadedProjects):null;
 const mapKey=view?[view.bounds,[...view.projects],[...view.matching],view.projectId,[...view.routes]]:null;
 return {ids,scope,view,key:JSON.stringify([ids,scope,includeFadedProjects,admin(),mapKey])};
}
function countLayers(layers){
 if(typeof Worker==='undefined')return Promise.resolve(S.summarize(layers));
 return new Promise((resolve,reject)=>{
  let counter;
  const closeCounter=()=>{counter?.terminate();abortCount=null;};
  const fallback=()=>{closeCounter();try{resolve(S.summarize(layers));}catch(error){reject(error);}};
  try{
   counter=new Worker(new URL(shapefileWorker,document.baseURI));
   abortCount=()=>{closeCounter();reject(Error('Preview replaced.'));};
   counter.onmessage=event=>{
    closeCounter();
    if(event.data.ok)resolve(event.data.summary);
    else reject(Error(event.data.error));
   };
   counter.onerror=fallback;
   counter.postMessage({layers,summaryOnly:true});
  }catch{fallback();}
 });
}
function infrastructureNotice(ids){
 if(!ids.includes('public_infrastructure')&&!ids.includes('bus_impacts'))return '';
 const warning=window.TracksideLand?.coverageWarning;
 return warning?'Limited coverage · '+warning:'';
}
function previewText(counts,ids){
 return [counts,infrastructureNotice(ids)].filter(Boolean).join('\n');
}
function queuePreview(){
 if(!dialog.open||busy||!S.summarize)return;
 const selection=readExportSelection();
 if(selection.key===previewKey)return;
 resetPreview();
 previewKey=selection.key;
 if(!selection.ids.length)return;
 model.setPreview(previewText('Counting features…',selection.ids));
 const request=previewRun;
 const guard=()=>{if(request!==previewRun||!dialog.open)throw Error('Preview replaced.');};
 previewTimer=setTimeout(async()=>{
  try{
   await window.tracksideAppReady;
   guard();
   const layers=await collect(selection.ids,selection.scope,guard,selection.view,()=>{});
   guard();
   const summary=await countLayers(layers);
   guard();
   previewCache={key:selection.key,layers,notice:infrastructureNotice(selection.ids)};
   model.setPreview(previewText(formatCounts(summary,layers,selection.view),selection.ids));
  }catch(error){if(request===previewRun&&dialog.open)model.setPreview(previewText('Count unavailable. '+error.message,selection.ids));}
 },110);
}

async function download(){if(busy)return;const {ids,scope,view,key}=readExportSelection();if(!ids.length)return;const cached=previewCache?.key===key&&previewCache.notice===infrastructureNotice(ids)?previewCache.layers:null;if(!cached)resetPreview();busy=true;const token=++run,isAdmin=admin(),guard=()=>{if(token!==run||!dialog.open||admin()!==isAdmin)throw Error('Export canceled because the session or selection changed.');};sync();message('Preparing current layer data…');try{await window.tracksideAppReady;guard();if(scope==='view'&&(map.getSize().x<1||map.getSize().y<1))throw Error('Open the map before exporting its current view.');const layers=cached||await collect(ids,scope,guard,view);guard();
 // The user can request a download before the first source check finishes.
 const notice=infrastructureNotice(ids);
 if(!cached&&notice){
  const summary=S.summarize?await countLayers(layers):null;
  guard();
  previewKey=key;
  previewCache={key,layers,notice};
  model.setPreview(previewText(summary?formatCounts(summary,layers,view):'',ids));
  message('Review the source coverage, then select Download again to use the available records.',true);
  return;
 }
 message('Building shapefiles…');const result=await build(layers);guard();const blob=new Blob([result.zip],{type:'application/zip'}),url=URL.createObjectURL(blob),link=N('a');link.href=url;link.download='trackside-'+(ids.length===1?ids[0]:'map-data')+'-'+new Date().toISOString().slice(0,10)+'.zip';link.click();setTimeout(()=>URL.revokeObjectURL(url),60000);message(downloadSummary(result));}catch(error){if(token===run)message(previewText('Export could not finish: '+error.message,ids),true);}finally{if(token===run){busy=false;sync();queuePreview();}}}

const section=N('section','map-layer-section'),button=N('button','land-button','Export map data (.shp)');button.type='button';button.id='shapeExportOpen';button.setAttribute('aria-haspopup','dialog');button.addEventListener('click',()=>open());section.append(N('div','map-layer-section-title','GIS export'),button,N('p','land-note','Published map layers and the current map view.'));$('mapLayersPanel')?.append(section);
const prior=updateAdminUi;updateAdminUi=function(...args){const value=prior(...args),next=admin();if(next!==lastAdmin){lastAdmin=next;cancel();model.authChanged();if(dialog.open)message('Session changed. Review the export selection and start again.');}model.refresh();queuePreview();return value;};
if(typeof map!=='undefined')map.on?.('moveend resize',queuePreview);
window.addEventListener?.('trackside:infrastructure-loaded',()=>{
 if(!dialog.open||busy||!previewCache)return;
 if(model.selected().some(id=>id==='public_infrastructure'||id==='bus_impacts')){
  resetPreview();
  queuePreview();
 }
});
const studyProfile=$('studyAreaDetail')?.querySelector('.detail-body');
if(studyProfile){
 const action=N('button','area-view-button','Export study boundary (.shp)');
 action.type='button';
 action.setAttribute('aria-haspopup','dialog');
 action.addEventListener('click',()=>open('study_area'));
 studyProfile.append(action);
}
window.TracksideShapeExport={open};
})();
