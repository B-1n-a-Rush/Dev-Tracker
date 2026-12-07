/* Map location finder. Project input, filters and published data retain their existing owners. */
(function(){
'use strict';
if(window.TracksidePlaceSearch||!window.TracksidePlaceSearchCore||typeof map==='undefined'||typeof L==='undefined')return;
const projectInput=document.getElementById('search'),original=projectInput?.closest('.search');if(!original)return;
const make=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
const sidebar=document.getElementById('projectSidebar'),mapArea=document.querySelector('.map-area');if(!sidebar||!mapArea)return;
original.classList.add('ts-project-search');
const projectSearch=make('div','ts-project-search-row');
const clearProject=make('button','ts-project-clear','×');
clearProject.type='button';
clearProject.setAttribute('aria-label','Clear project search');
clearProject.title='Clear project search';
clearProject.addEventListener('click',()=>{projectInput.focus();removeActiveFilter('search');});
sidebar.querySelector('.intro').after(projectSearch);
projectSearch.append(original,clearProject);
function syncProjectSearch(){clearProject.hidden=!projectInput.value;}
syncProjectSearch();
projectInput.placeholder='Search projects…';projectInput.setAttribute('aria-label','Search projects');
const root=make('div','ts-place-search'),row=make('div','ts-place-search-row'),field=make('label','search ts-map-search');root.id='tracksidePlaceSearch';root.setAttribute('role','search');root.setAttribute('aria-label','Find an address or place');mapArea.append(root);root.append(row);row.append(field);
const icon=original.querySelector('svg')?.cloneNode(true);if(icon){icon.setAttribute('aria-hidden','true');field.append(icon);}
const placeInput=make('input');placeInput.id='placeSearchQuery';placeInput.type='search';placeInput.placeholder='Projects, routes, work or addresses…';placeInput.setAttribute('aria-label','Search tracker and addresses');placeInput.setAttribute('aria-describedby','placeSearchHelp');placeInput.autocomplete='off';placeInput.spellcheck=false;placeInput.maxLength=160;placeInput.enterKeyHint='search';field.append(placeInput);
const submit=make('button','ts-place-submit','Find');submit.type='button';submit.id='placeSearchSubmit';row.append(submit);
L.DomEvent.disableClickPropagation(root);L.DomEvent.disableScrollPropagation(root);
const panel=make('section','ts-place-panel');panel.id='placeSearchPanel';panel.hidden=true;panel.setAttribute('aria-label','Address and place search');
const head=make('div','ts-place-head'),heading=make('strong','','Find a location'),close=make('button','ts-place-close','×');close.type='button';close.setAttribute('aria-label','Close address search results');head.append(heading,close);
const help=make('p','ts-place-help','Search development projects, transit routes, public infrastructure or a street address.');help.id='placeSearchHelp';
const status=make('p','ts-place-status','Enter an address or place, then press Find or Enter.');status.id='placeSearchStatus';status.setAttribute('role','status');status.setAttribute('aria-live','polite');
const list=make('ul','ts-place-results');list.id='placeSearchResults';list.setAttribute('aria-label','Matching places');
const foot=make('div','ts-place-foot'),credit=make('span'),osm=make('a','','OpenStreetMap'),photon=make('a','','Photon');osm.href='https://www.openstreetmap.org/copyright';photon.href='https://photon.komoot.io/';for(const a of[osm,photon]){a.target='_blank';a.rel='noopener noreferrer';}credit.append('Addresses: county parcel GIS · Place names: ',osm,' / ',photon);
const clear=make('button','ts-place-clear','Remove search pin');clear.type='button';clear.hidden=true;clear.id='placeSearchClear';foot.append(credit,clear);panel.append(head,help,status,list,foot);root.append(panel);
const nearby=make('button','ts-place-nearby','What’s near this address?');nearby.type='button';nearby.hidden=true;nearby.id='placeSearchNearby';root.append(nearby);
const parcelClient=window.TracksideParcelSearchCore.createClient(),placeClient=window.TracksidePlaceSearchCore.createClient({endpoint:window.TracksidePlaceSearchConfig?.endpoint||undefined});
let boundaryCache=null,boundaryPending=null;
async function serviceBoundaries({signal}={}){
 if(typeof countyBoundaryFeatures!=='undefined'&&countyBoundaryFeatures.length===3)return countyBoundaryFeatures;
 if(boundaryCache)return boundaryCache;
 // Boundary requests have their own timeout: canceling one search cannot poison
 // a later search that shares the same small boundary request.
 if(!boundaryPending)boundaryPending=(async()=>{const url='https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/State_County/MapServer/19/query?'+new URLSearchParams({where:"STATE='13' AND COUNTY IN ('063','089','121')",outFields:'NAME,COUNTY',returnGeometry:'true',outSR:'4326',f:'geojson'}),response=await fetch(url,{signal:AbortSignal.timeout(10000),credentials:'omit'});if(!response.ok)throw Error('Service-area boundary unavailable');const data=await response.json();if(data.error||data.features?.length!==3)throw Error('Service-area boundary unavailable');boundaryCache=data.features;return boundaryCache;})().finally(()=>{boundaryPending=null;});
 const result=await boundaryPending;if(signal?.aborted){const error=Error('Canceled');error.name='AbortError';throw error;}return result;
}
const client=window.TracksideParcelSearchCore.createSearch({parcels:parcelClient,places:placeClient,boundaries:serviceBoundaries});
let controller=null,generation=0,marker=null,parcelOutline=null,selectedPlace=null,busy=false;
function openPanel(){panel.hidden=false;}
function closePanel(focus=false){if(focus)placeInput.focus({preventScroll:true});panel.hidden=true;}
function message(text,error=false){status.textContent=text;status.classList.toggle('error',error);}
function cancel(){generation++;controller?.abort();controller=null;busy=false;submit.disabled=false;list.removeAttribute('aria-busy');}
function openNearby({settings,fitMap=true}={}){
 const place=selectedPlace;
 if(!place||!window.TracksideHere?.open)return;
 closePanel();marker?.closePopup();
 const parcelContext=place.feature?{group:[place.feature],source:place.source}:null;
 return window.TracksideHere.open({center:L.latLng(place.lat,place.lon),label:place.title,parcelContext,searchPin:marker,settings,fitMap});
}
nearby.addEventListener('click',()=>openNearby());
function removePinLayers(){
 if(marker){window.TracksideHere?.dismissSearchPin?.(marker);map.removeLayer(marker);marker=null;}
 if(parcelOutline){map.removeLayer(parcelOutline);parcelOutline=null;}
}
function clearPin(){
 cancel();
 const hadPin=!!marker;
 removePinLayers();selectedPlace=null;nearby.hidden=true;clear.hidden=true;
 if(hadPin){
  message('Search pin removed. Enter another address or place.');
  document.dispatchEvent(new Event('trackside:place-cleared'));
 }
}
async function selectPlace(place){
 if(place.open){cancel();closePanel();return place.open();}
 cancel();const token=generation;controller=new AbortController();busy=true;submit.disabled=true;
 try{
 if(place.kind==='parcel'){openPanel();message('Loading the selected parcel footprint…');place=await client.resolve(place,{signal:controller.signal});if(token!==generation)return;if(window.TracksideDataStatus){const checked=window.TracksideDataStatus.begin('parcels:'+place.sourceId);window.TracksideDataStatus.success(checked,{count:1,partial:false});}}
 else if(!Number.isFinite(place.lat)||!Number.isFinite(place.lon))throw Error('This location is unavailable. Search again.');
 if(window.TracksideWorkspacePreview?.activate('explore')===false){message('Finish or discard your current edit before opening a location.',true);return;}
 drawPlace(place);
 }catch(e){if(token===generation&&e.name!=='AbortError'){openPanel();message(e.message||'The selected location could not load. Search again.',true);}}finally{if(token===generation){busy=false;controller=null;submit.disabled=false;}}
}
function drawPlace(place,{fitMap=true,showPopup=true}={}){
 const mapButton=document.querySelector('.view-switch [data-view="map"]');if(document.querySelector('.shell')?.classList.contains('list-mode'))mapButton?.click();
 removePinLayers();
 const nearbyLabel=place.kind==='parcel'||place.savedParcel?'What’s near this address?':'What’s near this place?';
 const popup=make('div','ts-place-popup'),title=make('strong','',place.title);popup.append(title);if(place.detail)popup.append(make('p','',place.detail));popup.append(make('small','',place.note||(place.kind==='parcel'?'County parcel footprint · marker is inside the parcel, not a surveyed entrance.':'Supplemental place result · approximate location')));
 if(window.TracksideHere?.open){const here=make('button','',nearbyLabel);here.type='button';here.addEventListener('click',()=>openNearby());popup.append(here);}
 if(place.kind==='parcel'&&window.TracksideLand?.showParcel){const details=make('button','','View parcel overview');details.type='button';details.addEventListener('click',()=>{marker?.closePopup();window.TracksideLand.showParcel([place.feature],place.source,L.latLng(place.lat,place.lon));});popup.append(details);}
 if(place.source?.viewer){const source=make('a','','Official parcel viewer ↗');source.href=place.source.viewer;source.target='_blank';source.rel='noopener noreferrer';popup.append(source);}
 const remove=make('button','','Remove search pin');remove.type='button';remove.addEventListener('click',clearPin);popup.append(remove);
 marker=L.marker([place.lat,place.lon],{title:place.title,alt:'Search location: '+place.title,zIndexOffset:900,bubblingMouseEvents:false,icon:L.divIcon({className:'ts-place-marker',html:'<span aria-hidden="true"></span>',iconSize:[26,34],iconAnchor:[13,34],popupAnchor:[0,-32]})}).addTo(map).bindPopup(popup,{maxWidth:290,autoPan:fitMap});
 selectedPlace=place;nearby.hidden=!window.TracksideHere?.open;nearby.textContent=nearbyLabel;clear.hidden=false;closePanel();map.invalidateSize();
 if(place.feature)parcelOutline=L.geoJSON(place.feature,{style:{color:'#174a83',weight:3,fillColor:'#174a83',fillOpacity:.15},interactive:false}).addTo(map);
 if(fitMap){
  if(parcelOutline)map.fitBounds(parcelOutline.getBounds(),{padding:[45,45],maxZoom:18});
  else map.setView([place.lat,place.lon],17);
 }
 if(showPopup)marker.openPopup();
 document.dispatchEvent(new CustomEvent('trackside:place-selected',{detail:{title:place.title,lat:place.lat,lon:place.lon,kind:place.kind,sourceId:place.sourceId}}));
}
function shareSettings(){
 const p=selectedPlace;
 if(!p)return null;
 const parcel=p.kind==='parcel'&&p.parcelId?{sourceId:p.sourceId,objectId:p.objectId,parcelId:p.parcelId}:p.savedParcel;
 const nearby=window.TracksideHere?.settingsForSearchPin?.(marker);
 return {title:p.title,center:[p.lat,p.lon],parcel,nearby};
}
async function restoreSharedPlace(saved){
 cancel();
 const token=generation;
 let place={kind:'place',title:saved.title,lat:saved.center[0],lon:saved.center[1],note:'Shared search location · saved map pin'};
 let warning='';
 if(saved.parcel){
  controller=new AbortController();busy=true;submit.disabled=true;
  try{
   const resolved=await client.resolve({...saved.parcel,kind:'parcel',title:saved.title},{signal:controller.signal});
   const properties=resolved.feature.properties||resolved.feature.attributes;
   const parcelId=String(properties?.[resolved.source.parcel]??'').trim().replace(/\s+/g,' ');
   if(parcelId!==saved.parcel.parcelId)throw Error('Parcel ID changed.');
   const address=String(properties?.[resolved.source.address]??'').trim();
   place={...resolved,title:address||saved.title,detail:resolved.source.name+' parcel · '+parcelId};
  }catch(error){
   if(token!==generation)return 'Opening the shared address was canceled.';
   warning='The county parcel footprint could not be verified. Showing the saved address pin.';
   place.savedParcel=saved.parcel;
   place.note=warning;
  }finally{
   if(token===generation){controller=null;busy=false;submit.disabled=false;}
  }
 }
 if(token!==generation)return 'Opening the shared address was canceled.';
 placeInput.value=place.title;renderRows([]);
 message('Shared location opened. Search for another address or place.');
 const reopenNearby=!!saved.nearby&&!!window.TracksideHere?.open;
 drawPlace(place,{fitMap:false,showPopup:!reopenNearby});
 if(reopenNearby)await openNearby({settings:saved.nearby,fitMap:false});
 else if(saved.nearby)warning=[warning,'The nearby analysis tool is unavailable.'].filter(Boolean).join(' ');
 return warning;
}
const resultType={project:'Project',route:'Transit route',infrastructure:'Infrastructure',parcel:'Parcel address',place:'Place'};
function renderRows(rows){
 list.replaceChildren();
 for(const place of rows){
  const li=make('li'),button=make('button','ts-place-result');
  button.type='button';
  button.append(make('span','ts-result-kind',resultType[place.kind]||'Place'),make('strong','',place.title));
  if(place.detail)button.append(make('span','',place.detail));
  button.addEventListener('click',()=>Promise.resolve(selectPlace(place)).catch(error=>{openPanel();message(error.message,true);}));
  li.append(button);list.append(li);
 }
}
async function trackerSearch(query){
 await window.tracksideAppReady;
 const local=window.TracksideBusProjectFilter,infra=window.TracksideLand;
 const status=await Promise.allSettled([local?.load(),infra?.loadInfrastructure()]);
 const prepare=()=>{
  if(window.TracksideWorkspacePreview?.activate('explore')===false)throw Error('Finish your current edit before opening a result.');
  document.querySelector('.shell.list-mode .view-switch [data-view="map"]')?.click();
 };
 const rows=[
  ...projects.map(p=>({kind:'project',id:p.id,title:p.name,detail:p.location?.trim()||p.area,keywords:p.dri,open(){prepare();show(p.id,true);}})),
  ...[...railLines.map(r=>({r,key:'rail:'+r.name})),...brtArtRoutes.map(r=>({r,key:'rapid:'+r.name}))].map(({r,key})=>({
   kind:'route',id:key,title:r.name,detail:key.startsWith('rail:')?'MARTA rail':transitDisplayMode(r),open(){
    prepare();corridorSelect.value=key;handleCorridorSelection();
   }})),
  ...(local?.searchRoutes||[]).map(r=>({kind:'route',id:'bus:'+r.id,title:r.name,detail:'MARTA local bus',keywords:'route',open(){return local.openOverview(r.id);}})),
  ...(infra?.infrastructureRows||[]).map(r=>({kind:'infrastructure',id:r.id,title:r.name,detail:[r.category,r.jurisdiction].filter(Boolean).join(' · '),keywords:[r.sourceId,r.municipality,r.kind,r.street].join(' '),open(){prepare();infra.focusInfrastructure(r);}}))
 ];
 const partial=status.some(result=>result.status==='rejected')||infra?.sourceResults.some(source=>!source.ok||source.truncated);
 return {rows:window.TracksidePlaceSearchCore.trackerMatches(query,rows),partial};
}
async function search(){
 if(busy)return;
 const value=placeInput.value.trim(),routeNumber=/^\d{1,3}$/.test(value);
 try{if(!routeNumber)window.TracksidePlaceSearchCore.query(value);}catch(error){openPanel();message(error.message,true);return;}
 cancel();const token=generation;controller=new AbortController();busy=true;submit.disabled=true;list.setAttribute('aria-busy','true');
 renderRows([]);openPanel();message('Searching tracker records…');
 try{
  const address=routeNumber?null:window.TracksideParcelSearchCore.parse(value);
  const placeTask=address?client.search(value,{signal:controller.signal}).catch(()=>null):null;
  const tracker=await trackerSearch(value);
  if(token!==generation)return;
  let places=placeTask?await placeTask:null;
  if(!routeNumber&&!address&&!tracker.rows.length)places=await client.search(value,{signal:controller.signal});
  if(token!==generation)return;
  const matches=[...tracker.rows,...(places?.rows||[])];
  renderRows(matches);
  const incomplete=tracker.partial||places?.failures?.length||places?.scopeUnavailable||places?.placeUnavailable||!!address&&!places;
  const text=matches.length?matches.length+' result'+(matches.length===1?'':'s')+'.':incomplete?'No matches from the sources that responded.':'No matches in the connected records.';
  message(text+(incomplete?' Some search sources are unavailable or incomplete.':''),!!incomplete&&!matches.length);
 }catch(error){if(token===generation&&error.name!=='AbortError')message(error.message||'Search is unavailable. Please try again.',true);}
 finally{if(token===generation){busy=false;submit.disabled=false;list.removeAttribute('aria-busy');}}
}
submit.addEventListener('click',search);close.addEventListener('click',()=>closePanel(true));clear.addEventListener('click',clearPin);
placeInput.addEventListener('input',()=>{cancel();renderRows([]);message('Press Find or Enter to search.');openPanel();});
placeInput.addEventListener('focus',openPanel);placeInput.addEventListener('keydown',e=>{if(e.isComposing)return;if(e.key==='Enter'){e.preventDefault();search();}else if(e.key==='ArrowDown'){e.preventDefault();openPanel();list.querySelector('button')?.focus();}});
root.addEventListener('keydown',e=>{if(e.key==='Escape'&&!panel.hidden){e.preventDefault();e.stopPropagation();cancel();closePanel(true);}else if((e.key==='ArrowDown'||e.key==='ArrowUp')&&e.target.closest('.ts-place-result')){e.preventDefault();const buttons=[...list.querySelectorAll('button')],i=buttons.indexOf(e.target.closest('button')),next=i+(e.key==='ArrowDown'?1:-1);if(next<0)placeInput.focus();else buttons[Math.min(next,buttons.length-1)]?.focus();}});
document.addEventListener('pointerdown',e=>{if(!root.contains(e.target))closePanel();});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!root.contains(e.target))closePanel();});
function find(query){
 const mapButton=document.querySelector('.view-switch [data-view="map"]');
 if(document.querySelector('.shell')?.classList.contains('list-mode'))mapButton?.click();
 cancel();
 placeInput.value=query;
 placeInput.focus({preventScroll:true});
 return search();
}
window.TracksidePlaceSearch={clear:clearPin,find,syncProjectSearch,shareSettings,restoreSharedPlace,get selection(){return selectedPlace?{...selectedPlace}:null;},get mode(){return 'places';}};
})();
