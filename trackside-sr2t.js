/* SR2T program sites, independent display layer and staff-reviewed stop links. */
(function(){
'use strict';
const C=window.TracksideSR2TCore,api=window.tracksideSupabase,E=window.TracksideEditorReact,V=window.TracksideSR2TState;if(!C||!api||typeof map==='undefined'||typeof L==='undefined')return;
const $=id=>document.getElementById(id),N=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;},B=(text,fn)=>{const b=N('button','land-button',text);b.type='button';b.addEventListener('click',fn);return b;},P=t=>N('p','land-note',t),admin=()=>typeof supabaseAdmin!=='undefined'&&supabaseAdmin&&!(typeof pendingInviteActivation!=='undefined'&&pendingInviteActivation);
function label(text,input,parent){const l=N('label','sr2t-label',text);l.append(input);parent.append(l);return input;}
function input(text,id,parent,choices){const e=N(choices?'select':'input');e.id=id;if(choices)for(const[v,t]of choices)e.add(new Option(t,v));return label(text,e,parent);}
function safeLink(title,url){const a=N('a','land-link',title);a.href=C.http(url);a.target='_blank';a.rel='noopener noreferrer';return a;}
const section=N('section','map-layer-section');section.innerHTML='<div class="map-layer-section-title">Pedestrian access improvements</div><label class="map-layer-option"><span class="map-layer-copy"><strong>Safe Routes to Transit · SR2T</strong><small id="sr2tLayerCount">Inventory not loaded</small></span><input id="layerSR2T" type="checkbox"></label><p class="sr2t-layer-note">Hover or select a stop to highlight its site. Border color shows status.</p>';
const openLayer=B('Open SR2T workspace',()=>open());openLayer.id='sr2tOpen';section.append(openLayer);$('mapRouteOptions').closest('.map-layer-section').before(section);
const coordOpen=B('Safe Routes to Transit',()=>open());coordOpen.id='sr2tCoordOpen';$('openCoordinationWatchlist')?.after(coordOpen);
const adminSection=N('section','admin-section');adminSection.id='adminSR2T';adminSection.hidden=!admin();adminSection.append(N('h3','','Safe Routes to Transit'),P('Manage SR2T sites, review stop links, and import a CSV/JSON inventory. Public plan links and site information are separate from staff notes.'),B('Manage SR2T sites',()=>{$('closeAuthModal').click();open(true);}));$('adminRouteManager').after(adminSection);
const dialog=N('dialog','coord-dialog sr2t-dialog');dialog.id='sr2tWorkspace';dialog.setAttribute('aria-labelledby','sr2tTitle');
dialog.innerHTML='<div class="sr2t-head"><div><h2 id="sr2tTitle">Safe Routes to Transit</h2></div><button type="button" class="land-button" id="sr2tClose" aria-label="Close SR2T workspace">×</button></div><div class="sr2t-scroll"><div id="sr2tStats" class="sr2t-stats"></div><div class="sr2t-toolbar" id="sr2tFilters"></div><div class="land-actions sr2t-exports"><button type="button" class="land-button" id="sr2tExport">Export inventory CSV</button></div><p id="sr2tMessage" class="sr2t-message" role="status"></p><div id="sr2tAdminActions" class="land-actions" hidden><button type="button" class="land-button" id="sr2tNew">Add a site</button><button type="button" class="land-button" id="sr2tImportOpen">Import / match inventory</button><button type="button" class="land-button" id="sr2tRemoved" aria-pressed="false">Removed sites</button></div><div id="sr2tImport" class="sr2t-panel" hidden></div><div id="sr2tEditor" class="sr2t-panel" hidden></div><div class="sr2t-grid" id="sr2tResults"><div id="sr2tListHost"></div><section id="sr2tDetail" class="sr2t-detail" aria-label="SR2T site profile"></section></div></div>';
document.body.append(dialog);
let sites=[],loaded=false,loading=false,failed='',selected='',requestedSite='',currentTab='overview',generation=0,roleGeneration=0,dirty=false,saving=false,lastFocus=null,networkMeta=null,idx=null,networkPromise=null,miniMap=null,matchMap=null,matchMarker=null,edit=null,imported=null,wasAdmin=admin();
let pendingPlans=[],planValidation=0,validatingPlans=0,showRemoved=false;
let filters={search:'',status:'',jurisdiction:''},workspaceReady=false,workspaceLoading=false;
const municipal=window.TracksideCityLimits,locationCache=new WeakMap();
let cityCatalog=null,geographyPending=null;
const mainLayer=L.featureGroup(),mainToggle=$('layerSR2T'),walkIcon='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="13" cy="4" r="2"/><path d="m9 21 2-7 3 3 1 4M5 12l4-5 4 1 3 4h4M11 8l-1 5"/></svg>';
function say(text,error=false){$('sr2tMessage').textContent=text;$('sr2tMessage').dataset.error=String(error);}
function mayLeave(){if(saving){say('Wait for the site save to finish.');return false;}return !dirty||confirm('Discard the unsaved SR2T site changes?');}
function discardEditor(){E.dispose($('sr2tEditor'));if(matchMap){matchMap.remove();matchMap=null;matchMarker=null;}edit=null;pendingPlans=[];planValidation++;dirty=false;$('sr2tEditor').replaceChildren();$('sr2tEditor').hidden=true;}
function close(){if(saving||!mayLeave())return;requestedSite='';discardEditor();dialog.close();const url=new URL(location.href);url.searchParams.delete('sr2t');history.replaceState(null,'',url);lastFocus?.focus?.();}
$('sr2tClose').addEventListener('click',close);dialog.addEventListener('cancel',e=>{e.preventDefault();close();});
function siteLocation(site){
 const fingerprint=networkMeta?.fingerprint;
 const cached=locationCache.get(site);
 if(cached?.catalog===cityCatalog&&cached.fingerprint===fingerprint)return cached.location;
 const location=municipal?.siteLocations(site,C.mappedStops(site,fingerprint),cityCatalog)
  ||{summary:'Jurisdiction unverified',stops:site.profile.stops.map(()=> 'Jurisdiction unverified')};
 locationCache.set(site,{catalog:cityCatalog,fingerprint,location});
 return location;
}
function loadGeography(){
 if(cityCatalog||!municipal)return Promise.resolve();
 if(geographyPending)return geographyPending;
 geographyPending=municipal.load().then(catalog=>{
  cityCatalog=catalog;
  if(dialog.open||mainToggle.checked)render();
 }).finally(()=>{geographyPending=null;});
 return geographyPending;
}
function scopedStops(site,key=networkMeta?.fingerprint,contains=window.TracksideCityView?.includesPoint){
 return C.mappedStops(site,key).filter(stop=>!contains||contains(stop.coordinates));
}
function filtered(){
 const rows=V.filter(sites,filters,admin(),showRemoved,site=>siteLocation(site).summary);
 return window.TracksideCityView?.active?rows.filter(site=>scopedStops(site).length):rows;
}
function visiblePositions(site){return C.positions({...site,profile:{...site.profile,stops:site.profile.stops.filter(s=>networkMeta&&s.network_fingerprint===networkMeta.fingerprint)}});}
async function load(force=false){
 if(loading&&!force)return;if(loaded&&!force){render();return;}const run=++generation,wasAdmin=admin();loading=true;failed='';say('Loading SR2T inventory…');render();
 try{
  const rows=await api.listSR2TSites(wasAdmin,wasAdmin);
  if(run!==generation||wasAdmin!==admin())return;
  const networks=rows.length?await api.listLocalBusNetworks():[];
  if(run!==generation||wasAdmin!==admin())return;
  sites=rows;networkMeta=networks.find(n=>n.is_active)||null;
  if(idx?.network.fingerprint!==networkMeta?.fingerprint)idx=null;
  loaded=true;
  say(rows.length?'Site inventory refreshed.':admin()?'SR2T inventory not loaded. Add a verified site or import the inventory when it is available.':'SR2T inventory not loaded. Verified sites will appear here when added by staff.');
 }
 catch(e){if(run===generation){failed=e.message;say('SR2T inventory unavailable: '+e.message,true);}}
 finally{if(run===generation){loading=false;render();}}
}
async function open(staff=false,id=''){
 if(!mayLeave())return;discardEditor();lastFocus=document.activeElement;if(!dialog.open)dialog.showModal();
 if(staff&&!admin()){say('Sign in with a tracker administrator account to edit sites.',true);return;}
 void loadGeography().catch(()=>{});
 requestedSite=id;if(id)currentTab='overview';await load();requestAnimationFrame(()=>miniMap?.invalidateSize());
 // Public stop profiles also need route associations, even before an editor has opened.
 if(!idx&&networkMeta&&dialog.open){
  const expected=networkMeta.fingerprint;
  api.getLocalBusNetwork(expected).then(network=>{
   if(!idx&&networkMeta?.fingerprint===expected&&dialog.open&&!edit){idx=C.index(network);render();}
  }).catch(()=>{if(dialog.open&&!edit)say('Route associations could not load. Reopen the site to retry.',true);});
 }
}
function render(){
 if(requestedSite&&loaded&&!loading){
  const requested=sites.find(site=>site.site_id===requestedSite&&(admin()||site.is_published&&!site.removed_at));
  if(requested){selected=requested.site_id;showRemoved=Boolean(admin()&&requested.removed_at);}
  else say('This SR2T site is unavailable.');
  requestedSite='';
 }
 const data=filtered(),stats=C.summary(sites.filter(s=>!s.removed_at&&s.is_published));
 selected=V.selection(sites,data,selected,admin(),showRemoved);
 if(['staff','field'].includes(currentTab)&&!admin())currentTab='overview';
 $('sr2tLayerCount').textContent=failed?'Inventory unavailable':loaded?stats.sites+' published sites · '+stats.stops+' linked stops':'Inventory not loaded';
 $('sr2tAdminActions').hidden=!admin();$('sr2tRemoved').textContent=showRemoved?'Back to active sites':'Removed sites ('+sites.filter(s=>s.removed_at).length+')';$('sr2tRemoved').setAttribute('aria-pressed',String(showRemoved));
 $('sr2tExport').disabled=!data.length||!!failed;jsonExport.disabled=!data.length||!!failed;shapeExport.disabled=!!failed||!sites.some(s=>!s.removed_at&&(s.is_published||admin()));
 if(!workspaceReady){if(!workspaceLoading){workspaceLoading=true;E.load().then(()=>{workspaceReady=true;render();}).catch(error=>{$('sr2tDetail').replaceChildren(P('SR2T controls unavailable: '+error.message),B('Retry SR2T controls',()=>{workspaceLoading=false;render();}));}).finally(()=>workspaceLoading=false);}drawMain();return;}
 const site=sites.find(s=>s.site_id===selected);
 const streetViews=new Map();
 if(site&&!site.removed_at)for(const stop of C.mappedStops(site,networkMeta?.fingerprint))streetViews.set(stop.number,C.streetViewUrl(stop));
 const view={filters,jurisdictions:V.jurisdictions(sites,filters.jurisdiction),data,site,streetViews,selected,tab:currentTab,admin:!!admin(),removed:showRemoved,loading,loaded,failed,busy:saving,hasSites:sites.some(s=>(admin()||s.is_published)&&(showRemoved?!!s.removed_at:!s.removed_at)),hiddenSelection:!!selected&&!data.some(s=>s.site_id===selected),stats:[[stats.sites,'published sites'],[stats.stops,'distinct linked stops'],[sites.filter(s=>!s.removed_at&&s.is_published&&s.profile.status==='Construction').length,'sites in construction'],[sites.filter(s=>!s.removed_at&&s.is_published&&!visiblePositions(s).length).length,'sites needing mapped links']],network:networkMeta,boundaryVintage:cityCatalog?.vintage,colors:C.colors,actions:workspaceActions};
 E.workspace($('sr2tFilters'),'filters',view);E.workspace($('sr2tStats'),'stats',view);E.workspace($('sr2tListHost'),'list',view);E.workspace($('sr2tDetail'),'profile',view);drawMain();
}
function tag(text,color){const t=N('span','sr2t-tag',text);if(color)t.style.borderLeft='4px solid '+color;return t;}
const workspaceActions={
 filter(key,value){if(saving)return;filters={...filters,[key]:value};render();},clear(){if(saving)return;filters={search:'',status:'',jurisdiction:''};render();},
 refresh(){if(saving||!mayLeave())return;discardEditor();void loadGeography().catch(()=>{});load(true);},
 select(id){if(!mayLeave())return;requestedSite='';discardEditor();selected=id;activeSite=id;currentTab='overview';render();},tab(key){if(saving)return;currentTab=key;render();},
 show(site){const pts=scopedStops(site).map(stop=>stop.latlng);if(!pts.length){say('Select a mapped stop in Edit site, then Save to add its location.',true);return;}if(!site.is_published){say('This site is a staff draft. Its map preview is below; use Edit site → Show this site on the public SR2T map when ready.');return;}mainToggle.checked=true;activeSite=site.site_id;drawMain();map.fitBounds(L.latLngBounds(pts).pad(.7),{maxZoom:17});close();},
 async copy(site){
  if(!site.is_published||site.removed_at){say('Publish this site before sharing its public link.',true);return;}
  const url=new URL(publicTrackerUrl);url.searchParams.set('sr2t',site.site_id);
  try{await copyText(url.href);$('sr2tCopyLink')?.remove();say('Public site link copied.');}
  catch{const field=N('input');field.value=url.href;field.readOnly=true;field.setAttribute('aria-label','Public SR2T site link');$('sr2tCopyLink')?.remove();field.id='sr2tCopyLink';$('sr2tMessage').after(field);field.select();say('Copy the public site link from the field.');}
 },
 edit:site=>startEdit(site),remove:site=>confirmRemoval(site,$('sr2tRemovalSlot')),restore:site=>changeRemoved(site,false),
 async plan(doc){const token=roleGeneration,url=await api.getSR2TPlanUrl(doc.storage_path);if(token!==roleGeneration)throw Error('Session changed. Reopen the site plan.');return url;},
 map(host,site){const points=visiblePositions(site);if(!points.length){host.classList.add('sr2t-map-empty');host.textContent=site.removed_at?'Stop links are retained. Restore this site as a draft before editing them.':'Select a stop from the current inventory in Edit site, then Save to show its mapped location here.';return()=>{host.replaceChildren();};}host.classList.remove('sr2t-map-empty');const local=L.map(host,{scrollWheelZoom:false});miniMap=local;miniEntries=[];L.tileLayer(cartoBasemapUrl,{maxZoom:20,attribution:'© OpenStreetMap contributors, © CARTO'}).addTo(local);for(const stop of C.mappedStops(site,networkMeta?.fingerprint)){const entry=stopMarker(site,stop,'mini');miniEntries.push(entry);entry.marker.addTo(local);}local.fitBounds(L.latLngBounds(points).pad(.6),{maxZoom:17});const frame=requestAnimationFrame(()=>{if(host.isConnected)local.invalidateSize();});return()=>{cancelAnimationFrame(frame);local.remove();if(miniMap===local){miniMap=null;miniEntries=[];}};},
 field(host,site){window.TracksideSR2TField?.mount(host,site);return()=>host.replaceChildren();},
 async staff(site){const token=roleGeneration;const [notes,history]=await Promise.all([api.getSR2TNotes(site.site_id),api.listSR2THistory(site.site_id)]);if(!admin()||token!==roleGeneration)throw Error('Staff session changed');return{notes,history};},
 location:siteLocation,routes(stop){return idx&&stop.match_status==='matched'&&stop.network_fingerprint===idx.network.fingerprint&&stop.stop_id?[...new Set([...(idx.routeByStop.get(stop.stop_id)||new Map()).values()].map(r=>r.name))]:[];},http:url=>C.http(url)
};
function confirmRemoval(site,box){if(!admin()||saving)return;box.querySelector('.sr2t-remove-confirm')?.remove();const panel=N('section','sr2t-remove-confirm');panel.setAttribute('aria-label','Confirm SR2T site removal');panel.append(N('h4','','Remove '+site.profile.name+' from SR2T?'),P('This removes the whole site from the active SR2T list and map. Stops '+(site.profile.stops.map(s=>s.number).join(', ')||'(none linked)')+' remain in the normal stop network. Plans, notes and history are kept; Removed sites lets you restore it as a staff draft.'));const status=P('');status.id='sr2tRemoveStatus';status.setAttribute('role','status');const remove=B('Remove site — keep local stops',()=>changeRemoved(site,true));remove.classList.add('sr2t-remove-button');panel.append(status,remove,B('Keep site',()=>panel.remove()));box.append(panel);panel.scrollIntoView({block:'nearest'});}
async function changeRemoved(site,removed){if(!admin()||saving||!mayLeave())return;discardEditor();saving=true;const token=roleGeneration,controls=[...dialog.querySelectorAll('button,input,select,textarea')].map(el=>[el,el.disabled]);controls.forEach(([el])=>el.disabled=true);const message=removed?'Removing SR2T designation…':'Restoring site as a staff draft…';say(message);if($('sr2tRemoveStatus'))$('sr2tRemoveStatus').textContent=message;
 try{const result=await api.setSR2TSiteRemoved(site.site_id,site.version,removed);if(!admin()||token!==roleGeneration)return;const saved=Array.isArray(result)?result[0]:result;if(saved?.site_id!==site.site_id)throw Error('The server did not return the updated site.');locationsCache=null;sites=sites.map(s=>s.site_id===saved.site_id?saved:s);if(imported)imported.sites=imported.sites.filter(s=>s.site_id!==saved.site_id);selected=removed?'':saved.site_id;if(!removed)showRemoved=false;currentTab='overview';render();say(removed?'Removed '+site.profile.name+' from SR2T. All local stops and routes remain unchanged. Use Removed sites to restore it.':'Restored '+saved.profile.name+' as a staff draft. Review it before showing it on the public map.');$('sr2tMessage').scrollIntoView({block:'nearest'});
 }catch(e){if(!admin()||token!==roleGeneration)return;say('Could not '+(removed?'remove':'restore')+' this site: '+e.message,true);if($('sr2tRemoveStatus'))$('sr2tRemoveStatus').textContent=e.message+' No local stops were changed.';}
 finally{saving=false;for(const[el,disabled]of controls)if(el.isConnected)el.disabled=disabled;render();}}
$('sr2tRemoved').addEventListener('click',()=>{if(!admin()||!mayLeave())return;discardEditor();showRemoved=!showRemoved;selected='';currentTab='overview';render();say(showRemoved?'Removed SR2T sites · administrators only. Restoring a site keeps it as a draft.':'Active SR2T sites.');});

const mainEntries=new Map();let miniEntries=[],hoveredSite='',focusedSite='',activeSite='',hoverTimer=null;
function markerEntries(){return [...mainEntries.values(),...miniEntries];}
function highlightSite(){const id=hoveredSite||focusedSite||activeSite;for(const entry of markerEntries()){const element=entry.marker.getElement();if(!element)continue;const linked=entry.site.site_id===id;element.classList.toggle('is-related',linked);element.setAttribute('aria-pressed',String(entry.site.site_id===activeSite));entry.marker.setZIndexOffset(linked?1200:0);}}
function hoverSite(id){clearTimeout(hoverTimer);hoveredSite=id;highlightSite();}
function leaveSite(id){clearTimeout(hoverTimer);hoverTimer=setTimeout(()=>{if(hoveredSite===id){hoveredSite='';highlightSite();}},70);}
function stopLabel(entry){return 'SR2T · '+entry.site.profile.name+' · Stop '+entry.stop.number;}
function stopTooltip(entry){const count=C.mappedStops(entry.site,networkMeta?.fingerprint).length;return N('span','',entry.site.profile.name+' · Stop '+entry.stop.number+(count>1?' · '+count+' stops in this site':''));}
function updateStopMarker(entry){const el=entry.marker.getElement();if(!el)return;el.style.setProperty('--sr2t-color',C.colors[entry.site.profile.status]||C.colors.Unknown);el.classList.toggle('is-compact',entry.view==='main'&&map.getZoom()<13);el.setAttribute('aria-label',stopLabel(entry));el.dataset.sr2tSite=entry.site.site_id;el.dataset.sr2tStop=entry.stop.stop_id||entry.stop.number;}
function stopPopup(entry){
 const box=N('div','sr2t-stop-popup');
 box.append(N('strong','',entry.site.profile.name),N('p','','Stop '+entry.stop.number+' · '+entry.stop.stop_name));
 const points=scopedStops(entry.site);
 if(points.length>1)box.append(P(points.length+' linked stops in this site'),B('Show all stops',()=>{activeSite=entry.site.site_id;highlightSite();map.fitBounds(L.latLngBounds(points.map(p=>p.latlng)).pad(.35),{maxZoom:17,padding:[35,35]});}));
 box.append(B('Open site profile',()=>{activeSite=entry.site.site_id;highlightSite();open(false,entry.site.site_id);}),safeLink('Open Street View',C.streetViewUrl(entry.stop)));
 L.DomEvent.disableClickPropagation(box);
 return box;
}
function stopMarker(site,stop,view){const body=N('span','sr2t-stop-icon');body.innerHTML=walkIcon;const marker=L.marker(stop.latlng,{keyboard:true,bubblingMouseEvents:false,icon:L.divIcon({className:'sr2t-stop-marker',html:body,iconSize:[44,44],iconAnchor:[22,22],popupAnchor:[0,-12],tooltipAnchor:[0,-16]})}),entry={site,stop,view,marker};
 marker.bindTooltip(()=>stopTooltip(entry),{direction:'top',className:'sr2t-stop-tooltip',opacity:1});
 marker.on('mouseover',()=>hoverSite(entry.site.site_id));marker.on('mouseout',()=>leaveSite(entry.site.site_id));
 marker.on('add',()=>{const element=marker.getElement();element.addEventListener('focus',()=>{focusedSite=entry.site.site_id;highlightSite();});element.addEventListener('blur',()=>{if(focusedSite===entry.site.site_id)focusedSite='';highlightSite();});element.addEventListener('keydown',e=>{if(e.key===' '){e.preventDefault();marker.fire('click');}if(e.key==='Escape'){activeSite='';focusedSite='';hoveredSite='';map.closePopup();highlightSite();}});updateStopMarker(entry);highlightSite();});
 if(view==='main')marker.bindPopup(()=>stopPopup(entry),{sr2tSiteId:site.site_id,maxWidth:270});
 marker.on('click',()=>{activeSite=entry.site.site_id;hoveredSite='';highlightSite();});return entry;
}
function notifyMapLayer(){window.dispatchEvent(new Event('trackside:city-layers-updated'));}
function drawMain(){window.TracksideMapLegend?.refresh();
 map.getContainer().classList.toggle('sr2t-compact-map',map.getZoom()<13);
 if(!mainToggle.checked){mainLayer.clearLayers();mainEntries.clear();if(map.hasLayer(mainLayer))map.removeLayer(mainLayer);highlightSite();notifyMapLayer();return;}
 if(!map.hasLayer(mainLayer))mainLayer.addTo(map);const wanted=new Set();for(const site of filtered().filter(s=>s.is_published&&!s.removed_at))for(const stop of scopedStops(site)){const key=JSON.stringify([site.site_id,stop.stop_id||stop.number]);wanted.add(key);let entry=mainEntries.get(key);if(!entry){entry=stopMarker(site,stop,'main');mainEntries.set(key,entry);entry.marker.addTo(mainLayer);}else{const changed=entry.site.version!==site.version||entry.stop.stop_name!==stop.stop_name||entry.stop.latlng[0]!==stop.latlng[0]||entry.stop.latlng[1]!==stop.latlng[1];entry.site=site;entry.stop=stop;entry.marker.setLatLng(stop.latlng);if(changed){entry.marker.setTooltipContent(()=>stopTooltip(entry));if(entry.marker.isPopupOpen())entry.marker.setPopupContent(stopPopup(entry));}updateStopMarker(entry);}}
 for(const[key,entry]of mainEntries)if(!wanted.has(key)){mainLayer.removeLayer(entry.marker);mainEntries.delete(key);}highlightSite();notifyMapLayer();
}
map.on('click',()=>{activeSite='';hoveredSite='';focusedSite='';highlightSite();});map.on('dragstart',()=>hoverSite(''));map.on('popupclose',e=>{if(e.popup.options.sr2tSiteId===activeSite){activeSite='';highlightSite();}});

let scheduled=false;const scheduleDraw=()=>{if(scheduled)return;scheduled=true;requestAnimationFrame(()=>{scheduled=false;drawMain();});};map.on('zoomend',scheduleDraw);
mainToggle.addEventListener('change',()=>{if(mainToggle.checked)load().then(drawMain);else drawMain();});
function download(name,content,type){const blob=new Blob([content],{type}),url=URL.createObjectURL(blob),a=N('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
$('sr2tExport').textContent='Export summary CSV';$('sr2tExport').addEventListener('click',()=>download('sr2t-inventory-summary.csv',C.exportCSV(filtered()),'text/csv;charset=utf-8'));
const jsonExport=B('Export full inventory JSON',()=>download('sr2t-inventory.json',JSON.stringify({sites:filtered()},null,2),'application/json'));$('sr2tExport').after(jsonExport);
const shapeExport=B('Export all SR2T (.shp)',()=>window.TracksideShapeExport?.open('sr2t_stops'));shapeExport.id='sr2tShapefileExport';shapeExport.setAttribute('aria-haspopup','dialog');shapeExport.title='All active published SR2T sites, regardless of filters. Choose staff drafts in the export window if needed.';jsonExport.after(shapeExport);
async function ensureNetwork(){if(networkPromise)return networkPromise;networkPromise=(async()=>{const catalog=await api.listLocalBusNetworks(),meta=catalog.find(n=>n.is_active);if(!meta)throw Error('No active local bus stop network is available.');networkMeta=meta;if(idx?.network.fingerprint===meta.fingerprint)return idx;const shared=window.TracksideLocalBus?.network,network=shared?.fingerprint===meta.fingerprint?shared:await api.getLocalBusNetwork(meta.fingerprint);idx=C.index(network);return idx;})();try{return await networkPromise;}finally{networkPromise=null;}}
async function startEdit(site=null){
 if(site?.removed_at){say('Restore this site as a draft before editing.',true);return;}if(!admin()){say('Administrator sign-in required.',true);return;}if(!mayLeave())return;if(showRemoved){showRemoved=false;render();}discardEditor();const token=roleGeneration;edit=site?structuredClone(site):{site_id:'SR2T-'+crypto.randomUUID(),profile:{name:'',status:'Unknown',stops:[],improvements:[],documents:[],date_certainty:'Unknown'},is_published:false,version:null};edit.staff={};
 const draft=edit;if(site)try{const notes=await api.getSR2TNotes(site.site_id);if(!admin()||token!==roleGeneration||edit!==draft)return;edit.staff=notes;}catch(e){if(edit!==draft)return;say('Staff notes could not load; editing is paused to protect them: '+e.message,true);discardEditor();return;}
 if(!admin()||token!==roleGeneration)return;renderEditor();$('sr2tEditor').scrollIntoView({block:'start',behavior:'smooth'});
}
async function renderEditor(){const pendingDraft=edit,role=roleGeneration;try{await E.load();}catch(error){if(edit===pendingDraft&&admin()){$('sr2tEditor').hidden=false;$('sr2tEditor').replaceChildren(P('Editor could not load: '+error.message),B('Retry editor',()=>renderEditor()),B('Cancel editing',()=>{if(mayLeave())discardEditor();}));}return;}if(edit!==pendingDraft||role!==roleGeneration||!admin())return;renderEditorReady();$('sr2tEditor').scrollIntoView({block:'start'});}
function renderEditorReady(){
 const host=$('sr2tEditor');host.hidden=false;E.dispose(host);host.replaceChildren();const form=N('form','sr2t-editor');form.id='sr2tForm';form.noValidate=true;form.append(N('h3','',edit.version?'Edit SR2T site':'Add an SR2T site'),P('Choose stops, add the site details and plans, then Save. Selected stops use their mapped inventory locations.'));const grid=N('div','sr2t-form-grid');form.append(grid);const p=edit.profile;
 const more=N('details','sr2t-more'),moreGrid=N('div','sr2t-form-grid');more.append(N('summary','','Dates, source information & site reference'),moreGrid);
 const fields=[['Site name','name',p.name],['Project status','status',p.status,Object.keys(C.colors).map(x=>[x,x])],['Jurisdiction','jurisdiction',p.jurisdiction,[['','Not supplied'],...['Atlanta','Fulton','DeKalb','Clayton'].map(x=>[x,x])]],['Street / site location','location',p.location],['Site reference','site_id',edit.site_id],['Detailed phase','phase',p.phase],['Construction start','start_date',p.start_date],['Construction finish','finish_date',p.finish_date],['Date certainty','date_certainty',p.date_certainty,['Unknown','Estimated','Confirmed'].map(x=>[x,x])],['Source last verified','verified_date',p.verified_date],['Source title / plan reference','source_title',p.source_title],['Public source URL','source_url',p.source_url]];
 for(const dest of [grid,moreGrid])E.fields(dest,fields.filter(([,key])=>['name','status','jurisdiction','location'].includes(key)===(dest===grid)).map(([title,key,value,choices])=>({label:title,id:'sr2tField_'+key,name:key,value:value||'',choices,required:key==='name',readOnly:key==='site_id'&&!!edit.version,maxLength:key==='site_id'?80:undefined,pattern:key==='site_id'?'[A-Za-z0-9][A-Za-z0-9_-]{0,79}':undefined,type:key==='source_url'?'url':'text',placeholder:key.endsWith('_date')?'YYYY, YYYY-MM or YYYY-MM-DD':undefined})));
 more.append(P('New sites receive a reference automatically. Dates and verification details are optional.'));addStopPicker(form);addPlanUploads(form);
 form.append(N('h4','','Improvements'));const improvementList=N('div');improvementList.id='sr2tImprovementRows';form.append(improvementList,B('Add improvement',()=>{p.improvements.push({type:C.types[0],state:'Planned',details:''});dirty=true;renderImprovementRows();}));
 const context=N('div');form.append(context);E.fields(context,[{label:'Additional site information (optional)',id:'sr2tPublicNotes',type:'textarea',value:p.public_notes||''}]);form.append(more);
 const advanced=N('details','sr2t-more');advanced.id='sr2tAdvancedStops';advanced.append(N('summary','','Resolve imported / unmatched stop numbers'));const stopNumbers=input('Imported plan stop numbers (optional)','sr2tField_stop_numbers',advanced);stopNumbers.value=p.stops.map(s=>s.number).join('; ');
 const reviewButton=B('Find imported stop matches',async()=>{captureForm();const draft=edit,token=roleGeneration;reviewButton.disabled=true;try{await ensureNetwork();if(!admin()||edit!==draft||token!==roleGeneration)return;const old=new Map(edit.profile.stops.map(s=>[s.number,s]));edit.profile.stops=C.numbers(stopNumbers.value).map(number=>{const prior=old.get(number);if(prior?.stop_id&&prior.network_fingerprint===idx.network.fingerprint)return prior;const found=C.match(number,idx);return {...found,source_stop_number:prior?.source_stop_number,match_reason:prior?.source_stop_number?prior.match_reason:found.match_reason,review_note:prior?.review_note||''};});dirty=true;renderSelectedStops();renderReviews();say('Imported numbers checked. You can also remove an unmatched entry and select its stop using the search above.');}catch(e){editorFeedback(e.message,true);}finally{reviewButton.disabled=false;}});const reviews=N('div');reviews.id='sr2tStopReviews';advanced.append(P('Use this only for unresolved inventory imports. Stops chosen from the search above need no separate confirmation.'),reviewButton,reviews);form.append(advanced);
 const staff=N('details','sr2t-private sr2t-more');staff.append(N('summary','','Staff details (optional)'));const staffFields=N('div');staff.append(staffFields);E.fields(staffFields,[['owner','MARTA coordination owner'],['next_action','Next action'],['notes','Internal notes']].map(([key,title])=>({label:title,id:'sr2tStaff_'+key,type:key==='notes'?'textarea':'text',value:edit.staff[key]||''})));form.append(staff);
 const published=N('input');published.type='checkbox';published.id='sr2tPublished';published.checked=edit.is_published;const check=N('label','land-check sr2t-publish');check.append(published,document.createTextNode(' Show this site on the public SR2T map'));form.append(check,P('Leave unchecked to save a staff draft. Uploaded plans have their own public-viewing option.'));
 const footer=N('div','sr2t-save-footer'),feedback=N('p','sr2t-save-feedback');feedback.id='sr2tSaveFeedback';feedback.setAttribute('role','status');feedback.setAttribute('aria-live','polite');const save=N('button','land-button','Save site');save.type='submit';save.id='sr2tSave';footer.append(feedback,save,B('Cancel editing',()=>{if(mayLeave())discardEditor();}));form.append(footer);host.append(form);
 form.addEventListener('input',()=>dirty=true);form.addEventListener('change',()=>dirty=true);form.addEventListener('submit',saveEditor);renderImprovementRows();renderSelectedStops();renderPlanRows();
 const draft=edit,token=roleGeneration;ensureNetwork().then(()=>{if(admin()&&edit===draft&&roleGeneration===token){renderSelectedStops();if((!edit.is_published&&edit.staff.import_provenance?.master_geocode_status)||edit.profile.stops.some(s=>s.match_status!=='matched'||!s.stop_id||s.network_fingerprint!==idx.network.fingerprint||!idx.byId.has(s.stop_id))){advanced.open=true;renderReviews();}}}).catch(e=>{if(edit===draft)editorFeedback('Stop inventory could not load: '+e.message+'. Save will retry.',true);});
}
function editorFeedback(text,error=false){const e=$('sr2tSaveFeedback');if(e){e.textContent=text;e.dataset.error=String(error);}say(text,error);}
function renderSelectedStops(){const root=$('sr2tSelectedStops');if(!root||!edit)return;root.replaceChildren();if(!edit.profile.stops.length){root.append(P('No stops selected yet. Search above and choose Add stop.'));return;}root.append(N('strong','',edit.profile.stops.length+' selected stop'+(edit.profile.stops.length===1?'':'s')));for(const link of edit.profile.stops){const s=idx&&link.network_fingerprint===idx.network.fingerprint?idx.byId.get(link.stop_id):null,row=N('div','sr2t-selected-stop');row.append(N('strong','',link.number+' · '+(s?.stop_name||link.stop_name||(idx?'Choose a mapped stop':'Loading stop details…'))),P(s?'Mapped location ready · '+s.geometry.coordinates[1].toFixed(5)+', '+s.geometry.coordinates[0].toFixed(5):!idx?'Loading current mapped stop location…':'Unresolved or older network reference. Remove this entry and select its stop above.'));const note=N('input');note.value=link.review_note||'';note.placeholder='Optional plan/reference note';note.maxLength=12000;label('Stop reference (optional)',note,row);note.addEventListener('input',()=>{link.review_note=note.value;dirty=true;});row.append(B('Remove stop '+link.number,()=>{if(saving)return;edit.profile.stops=edit.profile.stops.filter(p=>p!==link);$('sr2tField_stop_numbers').value=edit.profile.stops.map(s=>s.number).join('; ');dirty=true;renderSelectedStops();if($('sr2tAdvancedStops').open)renderReviews();$('sr2tStopSearch').dispatchEvent(new Event('input',{bubbles:true}));}));root.append(row);}}

function renderImprovementRows(){const host=$('sr2tImprovementRows');E.improvements(host,edit.profile.improvements,C.types,C.states,()=>{dirty=true;},item=>{edit.profile.improvements=edit.profile.improvements.filter(i=>i!==item);dirty=true;renderImprovementRows();});}
function planButton(d){const button=B('Open PDF · '+(d.title||d.filename),async()=>{const viewer=window.open('about:blank','_blank');if(viewer)viewer.opener=null;button.disabled=true;try{const url=await api.getSR2TPlanUrl(d.storage_path);if(viewer)viewer.location.replace(url);else button.after(safeLink('Open PDF ↗',url));}catch(e){viewer?.close();say('Could not open this plan: '+e.message,true);}finally{button.disabled=false;}});return button;}
function addStopPicker(form){const panel=N('section','sr2t-stop-picker');panel.append(N('h4','','Add an existing stop'));const search=N('input');search.id='sr2tStopSearch';search.type='search';search.placeholder='Start typing a stop ID, number or name';search.autocomplete='off';search.setAttribute('aria-controls','sr2tStopSuggestions');label('Find a current stop',search,panel);const status=P('Type at least one character. Select a result to add it to this site; you can add more than one.');status.id='sr2tStopSearchStatus';status.setAttribute('role','status');const list=N('div','sr2t-stop-suggestions');list.id='sr2tStopSuggestions';const selected=N('div');selected.id='sr2tSelectedStops';panel.append(status,list,selected);search.addEventListener('keydown',e=>{if(e.key==='Enter')e.preventDefault();});form.insertBefore(panel,form.querySelector('.sr2t-form-grid'));let run=0;
 search.addEventListener('input',async()=>{const id=++run,q=search.value.trim(),draft=edit,token=roleGeneration;list.replaceChildren();if(!q){status.textContent='Type a stop ID, number or name.';return;}status.textContent='Loading the current stop inventory…';try{await ensureNetwork();if(!admin()||token!==roleGeneration||draft!==edit||id!==run||!panel.isConnected)return;const hits=C.searchStops(idx,q);status.textContent=hits.length?'Showing '+hits.length+' matches. Exact IDs and stop numbers appear first.':'No matching stops. Check the ID or try a street name.';for(const s of hits){const row=N('div','sr2t-stop-option'),number=C.code(s.properties?.stop_code)||s.stop_id;row.append(N('strong','',number+' · '+s.stop_name),P('Imported ID: '+s.stop_id+' · '+[...new Set([...(idx.routeByStop.get(s.stop_id)||new Map()).values()].map(r=>r.name))].join(' / ')));const button=B('Add stop '+number,()=>{if(saving)return;if(edit.profile.stops.some(p=>p.stop_id===s.stop_id||p.number===number)){say('This stop is already linked to the draft. Review it below.');return;}if(edit.profile.stops.length>=50){say('A site can link up to 50 stops.',true);return;}edit.profile.stops.push(C.selectedStop(s,idx));$('sr2tField_stop_numbers').value=edit.profile.stops.map(p=>p.number).join('; ');dirty=true;button.disabled=true;button.textContent='Added';if(!edit.version&&!$('sr2tField_name').value.trim())$('sr2tField_name').value='SR2T · '+s.stop_name;if(!$('sr2tField_location').value.trim())$('sr2tField_location').value=s.stop_name;renderSelectedStops();say('Stop '+number+' added with its mapped location. Save site when ready.');});button.disabled=edit.profile.stops.some(p=>p.stop_id===s.stop_id||p.number===number);if(button.disabled)button.textContent='Already added';row.append(button);list.append(row);}}catch(e){if(id===run&&draft===edit)status.textContent='Stop search unavailable: '+e.message+' Try typing again.';}});
}
function addPlanUploads(form){const section=N('section','sr2t-plan-upload');section.append(N('h4','','Site plan PDFs'),P('Choose files or drop them below. Files upload when you Save site. PDF only, up to 20 MB each and 30 documents per site.'));const drop=N('div','sr2t-file');drop.id='sr2tPlanDrop';drop.append(N('strong','','Drop site plans here'));const picker=N('input');picker.type='file';picker.accept='.pdf,application/pdf';picker.multiple=true;picker.id='sr2tPlanFiles';label('Choose site plan PDFs',picker,drop);const feedback=P('No files selected.');feedback.id='sr2tPlanFileStatus';feedback.setAttribute('role','status');const rows=N('div');rows.id='sr2tPlanRows';section.append(drop,feedback,P('File access defaults to staff only. Select “Show plan on published site” only for plans approved for public viewing. Draft sites never expose their uploaded files.'),rows);form.append(section);
 const queue=async files=>{if(saving||!admin())return;validatingPlans++;try{const token=roleGeneration,draft=edit,run=planValidation;for(const file of files){try{await C.validatePlan(file);if(!admin()||token!==roleGeneration||draft!==edit||run!==planValidation)return;if(edit.profile.documents.length+pendingPlans.length>=30)throw Error('Up to 30 plans/documents per site.');if(pendingPlans.some(p=>p.file.name===file.name&&p.file.size===file.size&&p.file.lastModified===file.lastModified))continue;pendingPlans.push({file,title:file.name.slice(0,250),is_public:false,uploaded:null});dirty=true;feedback.textContent=pendingPlans.length+' PDF'+(pendingPlans.length===1?'':'s')+' ready. Save site to upload.';}catch(e){feedback.textContent=file.name+': '+e.message;say(feedback.textContent,true);}}renderPlanRows();}finally{validatingPlans--;}};picker.addEventListener('change',()=>{queue([...picker.files]);picker.value='';});drop.addEventListener('dragover',e=>{e.preventDefault();drop.classList.add('sr2t-dragover');});drop.addEventListener('dragleave',()=>drop.classList.remove('sr2t-dragover'));drop.addEventListener('drop',e=>{e.preventDefault();drop.classList.remove('sr2t-dragover');queue([...e.dataTransfer.files]);});renderPlanRows();}
function renderPlanRows(){const host=$('sr2tPlanRows');if(!host||!edit)return;host.replaceChildren();function row(item,pending){const card=N('div','sr2t-plan-row'),title=N('input');title.value=item.title||item.filename||'';title.maxLength=250;label('Plan / document title',title,card);title.addEventListener('input',()=>{item.title=title.value;dirty=true;});card.append(P(pending?item.file.name+' · '+(item.file.size/1048576).toFixed(1)+' MB · '+(item.uploaded?'Uploaded; site save pending':'Ready to upload'):item.filename||item.url));if(pending||item.storage_path){const check=N('input');check.type='checkbox';check.checked=item.is_public===true;const l=N('label','land-check');l.append(check,document.createTextNode(' Show plan on published site'));card.append(l);check.addEventListener('change',()=>{item.is_public=check.checked;dirty=true;});if(!pending)card.append(planButton(item));}else card.append(safeLink('Open existing link ↗',item.url));card.append(B(pending?'Remove file':'Remove from site',()=>{if(saving)return;if(pending)pendingPlans=pendingPlans.filter(p=>p!==item);else edit.profile.documents=edit.profile.documents.filter(d=>d!==item);dirty=true;renderPlanRows();}));host.append(card);}for(const d of edit.profile.documents||[])row(d,false);for(const d of pendingPlans)row(d,true);}
function captureForm(){if(!edit||!$('sr2tForm'))return;for(const e of $('sr2tForm').querySelectorAll('[name]'))if(e.name==='site_id')edit.site_id=e.value.trim();else edit.profile[e.name]=e.value.trim();edit.profile.public_notes=$('sr2tPublicNotes').value;edit.is_published=$('sr2tPublished').checked;for(const key of ['owner','next_action','notes'])edit.staff[key]=$('sr2tStaff_'+key).value;}
function renderReviews(){const host=$('sr2tStopReviews');if(!host||!edit)return;if(matchMap){matchMap.remove();matchMap=null;matchMarker=null;}host.replaceChildren();
 const provenance=edit.staff.import_provenance;
 const master=!edit.is_published&&provenance?.master_geocode_status?provenance:null;
 const masterPoint=master?.master_coordinates;
 const hasMasterPoint=Array.isArray(masterPoint)&&masterPoint.length===2&&masterPoint.every(Number.isFinite)&&Math.abs(masterPoint[0])<=180&&Math.abs(masterPoint[1])<=90;
 if(master){
  const source=N('section','sr2t-source-comparison');
  source.append(N('h4','','Master GIS and current stop inventory'),P('Master location: '+(master.source_location||'Not recorded')),P('Supplied stop IDs: '+((master.provided_stop_numbers||[]).join(', ')||'Not recorded')));
  source.append(P('Master map reference: '+([master.master_geocode_status,master.master_geocode_stop_id,master.master_geocode_stop_name].filter(Boolean).join(' · ')||'Not recorded')));
  if(master.source_title)source.append(P('Source: '+master.source_title));
  if(edit.staff.notes)source.append(P(edit.staff.notes));
  source.append(P('Compare the source point and proposed stop before confirming. A suggested substitute does not change the draft until you confirm and save.'));
  host.append(source);
 }
 if(!edit.profile.stops.length){host.append(P('No stops linked yet. Enter the plan’s stop numbers and choose Review stop links.'));return;}host.append(P(idx?'Reference: '+idx.network.map_name+' · '+idx.network.verification_status+'.':'Choose Review stop links to load the current network reference.'));
 let previewMap;if(idx){previewMap=N('div','sr2t-map');previewMap.id='sr2tMatchMap';previewMap.setAttribute('aria-label','Candidate stop location preview');host.append(previewMap);matchMap=L.map(previewMap,{scrollWheelZoom:false}).setView([33.75,-84.39],10);L.tileLayer(cartoBasemapUrl,{maxZoom:20,attribution:'© OpenStreetMap contributors, © CARTO'}).addTo(matchMap);if(hasMasterPoint){
   const center=[masterPoint[1],masterPoint[0]];
   L.circleMarker(center,{radius:8,color:'#174a83',weight:3,fillOpacity:.8}).addTo(matchMap).bindTooltip('Master GIS point');
   matchMap.setView(center,16);
  }
  requestAnimationFrame(()=>matchMap?.invalidateSize({animate:false,pan:false}));
 }
 if(master&&hasMasterPoint){const key=N('div','sr2t-compare-legend');key.append(N('span','','Master GIS point'),N('span','','Candidate stop'));host.append(key);}
 const unresolved=edit.profile.stops.filter(link=>link.match_status!=='matched');
 for(const link of edit.profile.stops){const row=N('div','sr2t-review'),badge=tag(link.match_status==='matched'&&link.network_fingerprint===idx?.network.fingerprint?'Linked to current stop':link.match_status==='unmatched'?'Unmatched':'Needs review');row.append(N('h4','','SR2T stop '+link.number),badge,P(link.match_reason||link.stop_name||''),B('Remove stop '+link.number,()=>{edit.profile.stops=edit.profile.stops.filter(s=>s!==link);$('sr2tField_stop_numbers').value=edit.profile.stops.map(s=>s.number).join('; ');dirty=true;renderReviews();}));if(!idx){row.append(P('Load the current stop reference before changing this link.'));host.append(row);continue;}
 const search=N('input');search.type='search';search.placeholder='Search imported ID or stop name';
 const choice=N('select');
 const masterCandidate=master&&unresolved.includes(link)&&(unresolved.length===1||link.number===master.master_geocode_stop_id)
  ?idx.byId.get(master.master_geocode_stop_id):null;
 const fill=()=>{
  const preferred=choice.value||link.stop_id||masterCandidate?.stop_id;
  const hits=new Map(C.searchStops(idx,search.value,30).map(item=>[item.stop_id,item]));
  for(const id of [link.stop_id,masterCandidate?.stop_id,preferred])if(idx.byId.has(id))hits.set(id,idx.byId.get(id));
  choice.replaceChildren(new Option('Choose an imported stop',''));
  for(const s of hits.values())choice.add(new Option(s.stop_id+' · '+s.stop_name+(s===masterCandidate&&!link.stop_id?' (master suggestion)':''),s.stop_id));
  if(hits.has(preferred))choice.value=preferred;
 };
 label('Search stop inventory',search,row);label('Candidate stop',choice,row);fill();search.addEventListener('input',fill);
  const candidate=P('');row.append(candidate);const describe=()=>{const s=idx.byId.get(choice.value);if(!s){candidate.textContent='Choose a candidate to inspect its name, location and route associations.';return;}const [lon,lat]=s.geometry.coordinates;const delta=hasMasterPoint?' · '+Math.round(L.latLng(lat,lon).distanceTo([masterPoint[1],masterPoint[0]])/.3048).toLocaleString()+' ft from the master point':'';candidate.textContent=s.stop_name+' · '+lat.toFixed(6)+', '+lon.toFixed(6)+delta+' · routes: '+[...new Set([...(idx.routeByStop.get(s.stop_id)||new Map()).values()].map(r=>r.name))].join(' / ');};describe();search.addEventListener('input',describe);
 const evidence=N('textarea');evidence.value=link.review_note||'';evidence.placeholder='Public plan sheet/reference, location and side of road checked…';label('Public match reference · no private notes',evidence,row);evidence.addEventListener('input',()=>{link.review_note=evidence.value;dirty=true;});choice.addEventListener('change',describe);
 const preview=B(hasMasterPoint?'Compare both points on map':'Preview candidate location',()=>{
  const s=idx.byId.get(choice.value);if(!s){say('Choose a candidate stop first.',true);return;}
  if(matchMarker)matchMap.removeLayer(matchMarker);
  const target=[s.geometry.coordinates[1],s.geometry.coordinates[0]];
  matchMarker=L.circleMarker(target,{radius:11,color:'#b84f2a',weight:4,fillOpacity:.22}).addTo(matchMap);
  matchMarker.bindTooltip(N('span','',s.stop_id+' · '+s.stop_name)).openTooltip();
  if(hasMasterPoint)matchMap.fitBounds(L.latLngBounds([target,[masterPoint[1],masterPoint[0]]]),{padding:[28,28],maxZoom:17,animate:false});else matchMap.setView(target,17,{animate:false});
  previewMap.scrollIntoView({block:'center'});matchMap.invalidateSize({animate:false,pan:false});
 });
 row.append(preview,B('Confirm this stop match',()=>{const s=idx.byId.get(choice.value);if(!s||evidence.value.trim().length<8){say('Choose the correct stop and record the plan/reference checked (at least 8 characters).',true);return;}if(edit.profile.stops.some(other=>other!==link&&other.match_status==='matched'&&other.stop_id===s.stop_id)){say('This current stop is already linked to the site.',true);return;}Object.assign(link,{stop_id:s.stop_id,stop_name:s.stop_name,coordinates:s.geometry.coordinates,network_fingerprint:idx.network.fingerprint,network_key:idx.network.network_key,review_note:evidence.value.trim(),match_status:'matched',match_reason:'Confirmed by staff against recorded evidence.'});dirty=true;renderSelectedStops();renderReviews();say('Stop '+link.number+' confirmed in this draft. Save site to retain the link.');}));host.append(row);}
}
async function saveEditor(event){
 event.preventDefault();if(saving)return;if(!admin()){editorFeedback('Administrator sign-in is required. Your draft is still open.',true);return;}if(validatingPlans){editorFeedback('Wait for the selected PDFs to finish validation.');return;}const form=$('sr2tForm');let controls=[];
 try{
  captureForm();if(!edit.site_id){edit.site_id='SR2T-'+crypto.randomUUID();$('sr2tField_site_id').value=edit.site_id;}
  const invalid=[...form.elements].find(el=>el.validity&&!el.validity.valid);if(invalid){const title=invalid.closest('label')?.childNodes[0]?.textContent?.trim()||'This field';editorFeedback(title+': '+invalid.validationMessage,true);invalid.closest('details')?.setAttribute('open','');invalid.focus();invalid.reportValidity();return;}
  const numbers=C.numbers($('sr2tField_stop_numbers').value);if(numbers.join('|')!==edit.profile.stops.map(s=>s.number).join('|'))throw Error('Imported stop numbers changed. Choose Find imported stop matches, or add stops using the search above.');
  if(edit.is_published&&!edit.profile.stops.length)throw Error('Choose at least one stop before showing this site on the public map.');
  if(edit.profile.documents.length+pendingPlans.length>30)throw Error('Up to 30 plans/documents per site.');
  saving=true;controls=[...form.elements].map(el=>[el,el.disabled]);controls.forEach(([el])=>el.disabled=true);$('sr2tSave').textContent='Saving…';editorFeedback('Checking selected stops…');const token=roleGeneration,draft=edit;
  if(edit.profile.stops.length)await ensureNetwork();if(!admin()||token!==roleGeneration||edit!==draft)throw Error('Administrator session changed. Sign in again before saving.');
  const stops=edit.profile.stops.map(link=>{const current=idx&&link.network_fingerprint===idx.network.fingerprint&&idx.byId.has(link.stop_id);if(current)return C.prepareStopLinks([link],idx)[0];if(edit.is_published)throw Error('Choose a current mapped stop for '+link.number+' using the search above.');const copy={...link,match_status:'needs_review'};delete copy.coordinates;return copy;});
  let clean=C.normalize({...edit,profile:{...edit.profile,stops}},edit);
  if(pendingPlans.some(p=>p.uploaded&&p.uploaded.storage_path.split('/')[1]!==clean.site_id))throw Error('Keep the original site reference after uploading plans, or remove and reselect those files.');const notes=structuredClone(edit.staff);
  for(let i=0;i<pendingPlans.length;i++){const plan=pendingPlans[i];if(!plan.uploaded){editorFeedback('Uploading PDF '+(i+1)+' of '+pendingPlans.length+'…');plan.uploaded=await api.uploadSR2TPlan(clean.site_id,plan.file);}if(!admin()||token!==roleGeneration||edit!==draft)throw Error('Administrator session changed. Sign in again before saving.');}
  clean=C.normalize({...clean,profile:{...clean.profile,documents:[...clean.profile.documents,...pendingPlans.map(p=>({...p.uploaded,title:p.title.trim()||p.file.name.slice(0,250),is_public:p.is_public}))]}},clean);
  editorFeedback('Saving site…');const result=await api.saveSR2TSite(clean,notes);if(!admin()||token!==roleGeneration)return;const saved=Array.isArray(result)?result[0]:result;if(!saved?.site_id)throw Error('The server did not return the saved site.');locationsCache=null;const i=sites.findIndex(s=>s.site_id===saved.site_id);if(i<0)sites.push(saved);else sites[i]=saved;selected=saved.site_id;if(imported)imported.sites=imported.sites.filter(s=>s.site_id!==saved.site_id);discardEditor();currentTab='overview';render();renderImport();say('Saved '+saved.profile.name+(saved.is_published?' · visible on the public SR2T map.':' · staff draft.'));$('sr2tMessage').scrollIntoView({block:'nearest'});
 }catch(e){editorFeedback(e.message+' Your draft and completed uploads are retained.',true);}finally{saving=false;render();if(form.isConnected){for(const[el,disabled]of controls)el.disabled=disabled;if($('sr2tSave'))$('sr2tSave').textContent='Save site';renderPlanRows();}}
}

$('sr2tNew').addEventListener('click',()=>startEdit());
function renderImport(){const host=$('sr2tImport');if(host.hidden||!admin())return;host.replaceChildren(N('h3','','Import & match SR2T inventory'),P('CSV or JSON, up to 500 rows / 3 MB. PDFs are indexed later. Repeated site IDs with different stop numbers are grouped; conflicting site fields require correction. Imports open as reviewable drafts and do not publish automatically.'));
 const area=N('div','sr2t-file');area.append(N('strong','','Drop a CSV/JSON inventory here, or choose a file'));const picker=N('input');picker.type='file';picker.accept='.csv,.json';picker.id='sr2tInventoryFile';picker.setAttribute('aria-label','Choose SR2T inventory CSV or JSON');area.append(picker);let importRun=0;const read=async file=>{if(!file)return;const run=++importRun,token=roleGeneration;try{if(!/\.(csv|json)$/i.test(file.name)||file.size>3000000)throw Error('Choose a CSV/JSON inventory under 3 MB.');const value=C.parseImport(await file.text(),file.name,sites);await ensureNetwork();if(!admin()||token!==roleGeneration||run!==importRun)return;for(const s of value.sites)s.profile.stops=s.profile.stops.map(link=>link.match_status==='matched'&&link.network_fingerprint===idx.network.fingerprint?link:{...C.match(link.number,idx),review_note:link.review_note||''});imported=value;renderImport();say(value.sites.length+' sites staged. Review and save each site; no records have been imported yet.');}catch(e){say(e.message,true);}};picker.addEventListener('change',()=>read(picker.files[0]));area.addEventListener('dragover',e=>e.preventDefault());area.addEventListener('drop',e=>{e.preventDefault();read(e.dataTransfer.files[0]);});host.append(area,B('Download blank CSV template',()=>download('sr2t-import-template.csv',C.exportCSV([]),'text/csv;charset=utf-8')),B('Close import review',()=>{host.hidden=true;}));
 if(imported){const counts={matched:0,needs_review:0,unmatched:0};for(const s of imported.sites)for(const link of s.profile.stops)counts[link.match_status]++;host.append(P(imported.source_rows+' source rows · '+imported.sites.length+' sites remaining · '+counts.matched+' matched stops · '+counts.needs_review+' need review · '+counts.unmatched+' unmatched'));for(const e of imported.errors)host.append(N('p','sr2t-notice','Row / site '+(e.row||e.site_id)+': '+e.error));for(const site of imported.sites){const row=N('div','sr2t-review');row.append(N('strong','',site.site_id+' · '+site.profile.name),P('Stops '+site.profile.stops.map(s=>s.number).join(', ')),B('Review site',()=>{if(!mayLeave())return;discardEditor();edit=structuredClone(site);edit.staff={};if(site.version){const draft=edit,token=roleGeneration;api.getSR2TNotes(site.site_id).then(notes=>{if(!admin()||edit!==draft||token!==roleGeneration)return;edit.staff=notes;renderEditor();dirty=true;}).catch(e=>{if(edit!==draft)return;discardEditor();say('Staff notes unavailable; staged edit paused: '+e.message,true);});}else{renderEditor();dirty=true;}$('sr2tEditor').scrollIntoView({block:'start'});}));host.append(row);}}
}
$('sr2tImportOpen').addEventListener('click',()=>{if(!admin())return;$('sr2tImport').hidden=!$('sr2tImport').hidden;renderImport();});
function syncRole(){const next=admin();adminSection.hidden=!next;$('sr2tAdminActions').hidden=!next;if(next===wasAdmin)return;wasAdmin=next;roleGeneration++;generation++;loading=false;if(!next){showRemoved=false;sites=sites.filter(s=>!s.removed_at&&s.is_published);discardEditor();imported=null;$('sr2tImport').replaceChildren();$('sr2tImport').hidden=true;if(['staff','field'].includes(currentTab))currentTab='overview';loaded=false;render();}if(dialog.open||mainToggle.checked)load(true);}
const priorAdmin=updateAdminUi;updateAdminUi=function(...args){const v=priorAdmin(...args);syncRole();return v;};window.addEventListener('trackside:session-expired',syncRole);
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
async function applyMapView(view){if(edit||window.TracksideSR2TField?.isEditing)throw Error('Close the SR2T editor or field visit before opening a shared view.');filters={search:view.search||'',status:view.status||'',jurisdiction:view.jurisdiction||''};mainToggle.checked=!!view.enabled;if(view.enabled||view.selected){await Promise.all([load(),view.search?loadGeography():null]);if(failed)throw Error('SR2T sites could not load: '+failed);}activeSite='';if(view.selected){const site=sites.find(s=>s.site_id===view.selected&&s.is_published&&!s.removed_at);if(!site)throw Error('The shared SR2T site is no longer publicly available.');if(!visiblePositions(site).length)throw Error('The shared SR2T site has no current matched stop geometry.');activeSite=site.site_id;}render();drawMain();highlightSite();}
let locationsCache=null,locationsPending=null;
async function publicLocations(force=false){
  if(locationsPending)return locationsPending;
  if(!force&&locationsCache&&Date.now()-locationsCache.loadedAt<60000)return locationsCache.sites;
  locationsPending=(async()=>{
    const [rows,networks]=await Promise.all([api.listSR2TSites(false,false),api.listLocalBusNetworks()]);
    const network=networks.find(network=>network.is_active);
    const key=network?.fingerprint;
    if(rows.length&&!key)throw Error('Active stop inventory is unavailable.');
    const sites=rows.filter(site=>site.is_published&&!site.removed_at).map(site=>({
      ...site,positions:C.mappedStops(site,key).map(stop=>({lat:stop.latlng[0],lng:stop.latlng[1]}))
    }));
    locationsCache={sites,network,loadedAt:Date.now()};
    return sites;
  })().finally(()=>{locationsPending=null;});
  return locationsPending;
}
async function sitesForStop(stopId,fingerprint){
 if(!stopId||!fingerprint)return[];
 const rows=await publicLocations();
 if(locationsCache?.network?.fingerprint!==fingerprint)return[];
 return C.publicSitesForStop(rows,stopId,fingerprint).map(site=>({id:site.site_id,name:site.profile.name}));
}
async function citySites(contains){
 const rows=await publicLocations();
 const network=locationsCache.network;
 const sites=rows.flatMap(site=>{
  const stops=scopedStops(site,network?.fingerprint,contains);
  return stops.length?[{...site,profile:{...site.profile,stops}}]:[];
 });
 return {sites,network};
}
function refreshCityView(){if(dialog.open)render();else if(mainToggle.checked)drawMain();}
window.TracksideSR2T={publicLocations,sitesForStop,citySites,refreshCityView,get mapLayerStatus(){return {loading,available:loaded&&!failed,count:mainEntries.size};},get legendState(){return {enabled:mainToggle.checked,statuses:[...new Set([...mainEntries.values()].map(e=>e.site.profile.status))],count:mainEntries.size};},open,applyMapView,get mapView(){return {search:filters.search,status:filters.status,jurisdiction:filters.jurisdiction,selected:filtered().some(s=>s.site_id===activeSite&&s.is_published&&!s.removed_at)?activeSite:''};},refresh:()=>load(true),get sites(){return sites.slice();},get mapExportKeys(){return new Set(mainEntries.keys());}};
const sharedId=new URL(location.href).searchParams.get('sr2t');if(sharedId)(window.tracksideAppReady||Promise.resolve()).then(()=>open(false,sharedId));
})();

