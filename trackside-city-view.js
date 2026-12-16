/* City selection shared by the map, project filters, SR2T and city briefs. */
(function(){
'use strict';
const $=id=>document.getElementById(id);
const city=$('cityFilter'),county=$('countyFilter'),feedback=$('cityFilterStatus');
const limits=window.TracksideCityLimits;
const highlight=L.geoJSON(null,{pane:'serviceAreaPane',interactive:false,
 style:{color:'#72558b',weight:2.5,fillColor:'#72558b',fillOpacity:.07}});
const create=(tag,label,classes)=>{
 const node=document.createElement(tag);
 if(label)node.textContent=label;
 if(classes)node.className=classes;
 return node;
};
const card=create('section','','city-view-card'),title=create('h2','City view'),caption=create('p','','land-note');
card.hidden=true;
card.setAttribute('aria-label','City view');
const heading=create('div','','city-view-heading');
const optionsButton=create('button','City options','land-button');
const optionsDialog=create('dialog','','area-view-dialog city-view-options');
const optionsPanel=create('div','','area-brief-page');
const optionsHeading=create('div','','area-view-head');
const optionsTitle=create('h2','City options');
const optionsClose=create('button','Close','land-button');
const optionsReport=create('p','','land-message');
optionsTitle.id='cityViewOptionsTitle';
optionsClose.type='button';
optionsClose.autofocus=true;
optionsClose.addEventListener('click',()=>optionsDialog.close());
optionsHeading.append(optionsTitle,optionsClose);
optionsReport.setAttribute('role','status');
optionsDialog.id='cityViewOptions';
optionsDialog.setAttribute('aria-labelledby',optionsTitle.id);
optionsDialog.append(optionsHeading,optionsPanel);
optionsButton.type='button';
optionsButton.setAttribute('aria-haspopup','dialog');
optionsButton.setAttribute('aria-controls',optionsDialog.id);
optionsButton.addEventListener('click',()=>optionsDialog.showModal());
optionsDialog.addEventListener('click',event=>{
 if(event.target===optionsDialog)optionsDialog.close();
});
optionsDialog.addEventListener('close',()=>{
 if(!card.hidden)optionsButton.focus({preventScroll:true});
});
heading.append(title,optionsButton);
const report=create('p','','land-message');
title.tabIndex=-1;
const overviewPicker=create('div','','land-field map-layer-picker city-overview-picker');
const overviewCity=create('select'),openCity=create('button','Open','land-button');
const overviewCityLabel=create('label','City overview');
overviewCity.id='cityOverviewPicker';
overviewCityLabel.htmlFor=overviewCity.id;
overviewCity.add(new Option('Choose a city overview',''));
openCity.type='button';
openCity.disabled=true;
overviewPicker.append(overviewCityLabel,overviewCity,openCity);
$('layerCityLimits').closest('label').after(overviewPicker);
caption.setAttribute('data-overview-subtitle','');
const layers=create('fieldset','','city-view-layers'),legend=create('legend','Layers in this view');
layers.append(legend);
report.setAttribute('role','status');
card.append(heading,caption,report,optionsDialog);
optionsPanel.append(layers,optionsReport);
const contextToggle=installProjectContextToggle(layers,checked=>{
 if(!scope)return;
 scope.showContext=checked;
 refreshOverview();
 render();
});
$('projectSidebar').querySelector('.intro').after(card);
let catalog,derived,derivedRequest,scope=null,revision=0,busy=false,originalLayers=null;
function say(message){feedback.textContent=message;feedback.hidden=!message;}
function button(key,label,action){
 const control=create('button',label);
 control.type='button';
 control.addEventListener('click',action);
 window.TracksideOverviewActions.add(card,key,control);
}
function setLayer(input,checked){
 if(input.checked===checked)return;
 input.checked=checked;
 input.dispatchEvent(new Event('change',{bubbles:true}));
}
const layerOptions=[
 ['layerInfrastructure','Public infrastructure',()=>window.TracksideLand.mapLayerStatus,'mapped project'],
 ['layerSR2T','Safe Routes to Transit',()=>window.TracksideSR2T.mapLayerStatus,'mapped stop marker']
].map(([id,label,state,unit])=>{
 const input=$(id),checkbox=create('input'),copy=create('span',label),status=create('small','','city-layer-status');
 checkbox.type='checkbox';
 status.id=id+'CityStatus';
 status.setAttribute('role','status');
 checkbox.setAttribute('aria-describedby',status.id);
 const wrapper=create('label','','city-layer-option');
 wrapper.append(checkbox,copy);
 layers.append(wrapper,status);
 checkbox.addEventListener('change',()=>setLayer(input,checkbox.checked));
 return {input,checkbox,status,state,unit};
});
function refreshLayerControls(){
 if(!scope)return;
 for(const {input,checkbox,status,state,unit} of layerOptions){
  checkbox.checked=input.checked;
  const {loading,available,count,partial}=state();
  let message='Off';
  if(input.checked){
   if(loading)message='Loading…';
   else if(!available)message='Data unavailable. Turn off and on to retry.';
   else if(!count)message='On · No records match'+(partial?' · Incomplete coverage':'');
   else message='On · '+count+' '+unit+(count===1?'':'s')+(partial?' · Incomplete coverage':'');
  }
  if(status.textContent!==message)status.textContent=message;
 }
}
window.addEventListener('trackside:city-layers-updated',refreshLayerControls);
button('brief','Open brief',()=>void run('Preparing the city brief…',brief));
button('share','Share city view',()=>window.TracksideMapView?.open());
button('fit-city','Fit city view',()=>{fit();optionsDialog.close();});
button('stops-csv','SR2T stops CSV',()=>void run('Preparing SR2T stop data…',current=>exportStops(current,'csv'),optionsReport));
button('stops-shapefile','SR2T stops shapefile',()=>void run('Preparing SR2T stop data…',current=>exportStops(current,'shp'),optionsReport));
const additionalActions=create('div','','overview-actions');
additionalActions.append(card.querySelector('.overview-actions-secondary'));
optionsPanel.prepend(caption,additionalActions);
function prepare(){
 if(catalog)return Promise.resolve(catalog);
 return limits.load().then(data=>{
  if(catalog)return catalog;
  catalog=data;
  for(const picker of [city,overviewCity]){
   for(const entry of data.cities)picker.add(new Option(entry.name,entry.id));
   picker.add(new Option('Unincorporated','unincorporated'));
  }
  say('');
  return catalog;
 }).catch(error=>{say('City limits unavailable. Reopen Filters to retry.');throw error;});
}
function loadDerived(){
 if(derived)return Promise.resolve(derived);
 if(derivedRequest)return derivedRequest;
 derivedRequest=new Promise((resolve,reject)=>{
  const script=create('script');
  let settled=false;
  const finish=data=>{
   if(settled)return;
   settled=true;
   clearTimeout(timer);
   script.remove();
   if(data?.version!==1||data.checkedOn!==catalog.checkedOn){
    reject(Error('City view boundaries are unavailable.'));
    return;
   }
   derived=data;
   resolve(data);
  };
  const timer=setTimeout(()=>finish(null),12000);
  script.src=new URL('trackside-city-view-scopes.js?v=20261130',document.baseURI).href;
  script.onload=()=>finish(window.TracksideCityViewScopes);
  script.onerror=()=>finish(null);
  document.head.append(script);
 }).finally(()=>{derivedRequest=null;});
 return derivedRequest;
}
function fit(){
 const bounds=highlight.getBounds();
 if(bounds.isValid())map.fitBounds(bounds,{padding:[32,32],maxZoom:15,animate:false});
}
function refreshOverview(){
 city.value=scope&&!scope.showContext?scope.key:'all';
 overviewCity.value=scope?.key||'';
 openCity.disabled=!overviewCity.value;
 card.hidden=!scope;
 if(!scope&&optionsDialog.open)optionsDialog.close();
 title.textContent=scope?.label||'City view';
 contextToggle.checked=!!scope?.showContext;
 caption.textContent=scope?.regions.length
  ?(scope.showContext?'Faded projects are outside the city boundary.':'Development pins, infrastructure and linked SR2T stops share this boundary.')
  :'This city has no mapped area in the selected county.';
}
function refresh(redraw){
 highlight.clearLayers();
 if(scope?.regions.length){
  highlight.addData(scope.regions.map(area=>({type:'Feature',geometry:area.geometry,properties:{}})));
  highlight.addTo(map);
 }else map.removeLayer(highlight);
 refreshOverview();
 report.textContent='';
 optionsReport.textContent='';
 if(redraw)render();
 window.TracksideLand?.refreshCityView();
 window.TracksideSR2T?.refreshCityView();
 refreshLayerControls();
}
function clear({redraw=true}={}){
 revision++;
 city.value='all';
 overviewCity.value='';
 openCity.disabled=true;
 const wasActive=!!scope;
 scope=null;
 if(originalLayers){
  for(const [index,{input}] of layerOptions.entries())setLayer(input,originalLayers[index]);
  originalLayers=null;
 }
 say('');
 if(wasActive)refresh(redraw);
}
function makeScope(key,countyName){
 const entry=catalog.cities.find(row=>row.id===key);
 const title=entry?.name||'Unincorporated';
 const label=title+(countyName==='all'?(entry?'':' · service area'):' · '+countyName);
 const regions=limits.scopeRegions(catalog,derived,key,countyName);
 const pointCache=new Map(),geometryCache=new WeakMap();
 let geometryTests=null;
 function includesPoint(point){
  const cacheKey=point.join(',');
  if(!pointCache.has(cacheKey)){
   const located=limits.locate(point,catalog);
   const found=(countyName==='all'||located.county===countyName)
     &&(key==='unincorporated'?located.unincorporated===true:located.cityId===key);
   pointCache.set(cacheKey,found);
  }
  return pointCache.get(cacheKey);
 }
 function intersects(geometry){
  if(!geometry)return false;
  if(geometry.type==='Point')return includesPoint(geometry.coordinates);
  if(!geometryCache.has(geometry)){
   geometryTests??=regions.map(window.TracksideLandCore.prepareIntersector);
   geometryCache.set(geometry,geometryTests.some(test=>test(geometry)));
  }
  return geometryCache.get(geometry);
 }
 return {key,label,regions,includesPoint,intersects};
}
async function select(value,{fitMap=true,showContext=false}={}){
 const request=++revision;
 if(!value||value==='all'){clear();return;}
 say('Loading city view…');
 try{
  await prepare();
  await loadDerived();
  if(request!==revision)return;
  if(![...city.options].some(option=>option.value===value))throw Error('The selected city is unavailable.');
  if(!scope)originalLayers=layerOptions.map(({input})=>input.checked);
  scope={...makeScope(value,county.value),showContext};
  if(fitMap&&window.TracksideWorkspacePreview?.mode!=='explore')window.TracksideWorkspacePreview?.activate('explore');
  refresh(true);
  if(fitMap)fit();
  say('');
 }catch(error){
  if(request!==revision)return;
  clear();
  say(error.message);
  throw error;
 }
}
async function run(message,work,status=report){
 if(!scope||busy)return;
 const current=scope;
 const controls=card.querySelectorAll('.overview-action');
 busy=true;
 for(const control of controls)control.disabled=true;
 status.textContent=message;
 try{await work(current);if(current===scope)status.textContent='';}
 catch(error){if(current===scope)status.textContent=error.message;}
 finally{busy=false;for(const control of controls)control.disabled=false;}
}
function requireCurrent(current){
 if(current!==scope)throw Error('The city selection changed. Start again with the current view.');
}
function download(bytes,extension,kind,current){
 const url=URL.createObjectURL(new Blob([bytes],{type:kind}));
 const link=create('a');
 link.href=url;
 link.download='sr2t-'+current.label.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/-$/,'')+'.'+extension;
 link.click();
 setTimeout(()=>URL.revokeObjectURL(url),60000);
}
async function exportStops(current,format){
 const {sites,network}=await window.TracksideSR2T.citySites(current.includesPoint);
 requireCurrent(current);
 if(!sites.length)throw Error('There are no published SR2T stops with current mapped locations in this view.');
 const layer=window.TracksideShapeData.sr2t(sites,network,false);
 layer.scope='Published sites and current linked stops within '+current.label+'. Each site retains its original site ID. Boundary source: U.S. Census Bureau TIGERweb, '+catalog.vintage+'.';
 for(const feature of layer.features){
  const place=limits.locate(feature.geometry.coordinates,catalog);
  Object.assign(feature.properties,{city:place.city||'',county:place.county,unincorporated:place.unincorporated===true});
 }
 const writer=window.TracksideShapefile;
 if(format==='csv'){
  const rows=layer.features.map(({properties,geometry})=>({...properties,longitude:geometry.coordinates[0],latitude:geometry.coordinates[1]}));
  return download(writer.csv(Object.keys(rows[0]),rows),'csv','text/csv;charset=utf-8',current);
 }
 download(writer.build([layer]).zip,'zip','application/zip',current);
}
async function brief(current){
 const land=window.TracksideLand,dates=window.TracksideInfrastructureDates;
 const coordination=window.TracksideCoordination;
 const [,sr2t]=await Promise.allSettled([
  land.loadInfrastructure(),
  window.TracksideSR2T.citySites(current.includesPoint),
  window.tracksideAppReady,
  coordination?.loadSchedules()
 ]);
 requireCurrent(current);
 const growth=projects.filter(project=>current.includesPoint([project.lng,project.lat]));
 const totals=window.TracksideAreaCore.summarize(growth.filter(project=>projectMatchesActiveFilters(project)),displayStatus);
 const visible=land.infrastructureRows.filter(row=>!row.possibleMatches?.length&&current.intersects(row.geometry));
 const today=dates.atlantaDay();
 const active=visible.filter(row=>dates.matchesFilter(row,'under-construction',today));
 const estimated=visible.filter(row=>dates.matchesFilter(row,'estimated-current',today));
 const next=visible.filter(row=>dates.matchesFilter(row,'starts-next-90',today));
 const count=(total,label)=>total+' '+label+(total===1?'':'s');
 const lines=(rows,empty)=>{
  if(!rows.length)return [empty];
  const examples=rows.slice(0,2).map(row=>{
   const start=dates.endpointLabel(row,'start');
   const finish=dates.endpointLabel(row,'finish');
   const schedule=start==='Not published'&&finish==='Not published'?'Dates unpublished':'Start '+start+' · Finish '+finish;
   return row.name+' · '+schedule;
  });
  const total=count(rows.length,'record');
  return [examples.length<rows.length?'Showing '+examples.length+' of '+total:total,...examples];
 };
 const sites=sr2t.status==='fulfilled'?sr2t.value.sites:null;
 const stopLinks=sites?.reduce((sum,site)=>sum+site.profile.stops.length,0);
 const unavailable=!land.loadedAt;
 const partial=land.sourceResults.some(source=>!source.ok||source.truncated);
 const routes=await Promise.all(brtArtRoutes.filter(route=>isHighCapacityProjectRoute(route)&&current.intersects({
  type:'MultiLineString',coordinates:routePointParts(route).map(line=>line.map(([lat,lng])=>[lng,lat]))
 })).sort((a,b)=>transitDisplayMode(a).localeCompare(transitDisplayMode(b))||a.name.localeCompare(b.name)).map(async route=>{
  const schedule=coordination?.scheduleFor(route);
  const source=TracksideAreaCore.http(schedule?.source_url);
  return {name:route.name,detail:transitDisplayMode(route)+' · '+(source&&schedule.phase?schedule.phase:'Phase not published'),
   profile:await window.TracksideMapView.corridorLink(route),source};
 }));
 requireCurrent(current);
 const context=[
  {title:'Infrastructure under construction',lines:unavailable?['Infrastructure feeds unavailable.']:lines(active,'No reported active construction in the available mapped records.')},
  {title:'Estimated work windows covering today',lines:unavailable?['Infrastructure feeds unavailable.']:lines(estimated,'No matching estimated dates in the available mapped records.')},
  {title:'Expected starts in the next 90 days',lines:unavailable?['Infrastructure feeds unavailable.']:lines(next,'No upcoming starts with a published date in the available mapped records.')},
  {title:'Safe Routes to Transit',lines:sites?[count(sites.length,'published site')+' · '+count(stopLinks,'mapped site–stop link')]:['SR2T locations could not be loaded.']},
 ];
 const url=await window.TracksideMapView.currentLink();
 requireCurrent(current);
 window.TracksideAreaViews.showBrief({
  nearby:growth.length,totals,
  scope:'Census city and county boundaries · '+catalog.vintage+'.',
  brief:{name:current.label,kind:'city',shareUrl:url,compact:true,filters:activeFilterDefinitions().map(filter=>filter.label),milestones:[],routes,context,
   routeSectionTitle:'High-capacity transit projects',emptyRoutes:'No published BRT, ART or LRT project alignments intersect this boundary.',
   note:'Development uses project pins. Infrastructure uses published geometry and may extend beyond the boundary. Unmapped work is excluded. '+(partial?'Connected infrastructure feeds were incomplete.':'Infrastructure totals cover connected feeds.')}
 },()=>null);
}
city.addEventListener('focus',()=>void prepare().catch(()=>{}));
city.addEventListener('change',()=>void select(city.value).catch(()=>{}));
overviewCity.addEventListener('focus',()=>void prepare().catch(()=>{}));
overviewCity.addEventListener('pointerenter',()=>void prepare().catch(()=>{}));
overviewCity.addEventListener('change',()=>{openCity.disabled=!overviewCity.value;});
openCity.addEventListener('click',()=>{
 const key=overviewCity.value;
 if(key)void select(key,{showContext:true}).then(()=>{
  if(scope?.key===key)title.focus({preventScroll:true});
 }).catch(()=>{});
});
county.addEventListener('change',()=>{
 const key=city.value==='all'?scope?.key:city.value;
 if(key)void select(key,{showContext:city.value==='all'&&!!scope?.showContext}).catch(()=>{});
});
const filters=$('workspaceFilters');
filters?.addEventListener('toggle',()=>{if(filters.open)void prepare().catch(()=>{});});
window.TracksideCityView=Object.freeze({prepare,select,clear,get active(){return !!scope;},
 get value(){return scope?.key||'all';},get label(){return scope?.label||'';},get showContext(){return !!scope?.showContext;},
 includesPoint:point=>!scope||scope.includesPoint(point),intersects:geometry=>!scope||scope.intersects(geometry)});
})();
