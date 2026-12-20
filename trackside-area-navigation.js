
/* Restore the view that was open before drilling into a project. */
(function(){
'use strict';
const $=id=>document.getElementById(id);
const detail=document.querySelector('aside.detail'),results=$('projectSidebar'),backButton=$('workspaceBack');
if(!detail||!results||!backButton)return;
const shell=detail.closest('.shell'),list=$('projectList');
const filterIds=['search','status','station','corridorFilter','stationRadiusFilter','projectTypeFilter',
 'residentialUnitsFilter','verifiedDateFilter','countyFilter','recentNewsFilter','studyBufferMiles'];
const readControls=()=>Object.fromEntries(filterIds.map(id=>[id,$(id)?.value??'']));
const drawerOpen=()=>shell.classList.contains('detail-open');
const shown=panel=>!!panel?.getClientRects().length;
const profileVisible=id=>drawerOpen()&&shown($(id));
let stationProfile,corridorProfile,trail=null,revision=0;
let stopReturn=null;
function openStopWork(record){
 const stop=window.TracksideStopOverview.area();
 const center=map.getCenter(),zoom=map.getZoom(),scroll=detail.scrollTop;
 window.TracksideLand.focusInfrastructure(record);
 stopReturn={stop,center,zoom,scroll,id:record.id};
 paintBack();
}
function returningToStop(){
 return stopReturn&&profileVisible('infrastructureProfile')&&window.TracksideLand.selectedInfrastructureId===stopReturn.id;
}

const openStation=showStationOverview,openCorridor=showCorridorOverview,openProject=show;
showStationOverview=function(station,...args){
 stationProfile=station;
 return openStation.call(this,station,...args);
};
showCorridorOverview=function(corridor,...args){
 corridorProfile=corridor;
 return openCorridor.call(this,corridor,...args);
};

function currentArea(){
 if(profileVisible('busStopDetail'))return window.TracksideStopOverview.area();
 if(profileVisible('stationDetail')&&stationProfile){
  const station=stationProfile;
  return {panel:$('stationDetail'),label:$('stationDetailName').textContent,open:()=>showStationOverview(station)};
 }
 if(profileVisible('corridorDetail')&&corridorProfile){
  const corridor=corridorProfile;
  return {panel:$('corridorDetail'),label:corridor.name,open:()=>showCorridorOverview(corridor)};
 }
 const bus=window.TracksideBusProjectFilter;
 if(profileVisible('busRouteDetail')&&bus?.route){
  return {panel:$('busRouteDetail'),label:bus.route.name,open:()=>bus.showOverview({focus:false})};
 }
 const reach=window.TracksideReach,zone=reach?.get(reach.selected);
 if(profileVisible('reachDetail')&&zone){
  const showNearby=reach.legendState.nearby,showContext=reach.showContext;
  return {panel:$('reachDetail'),label:zone.properties.name+' Reach zone',
   open:()=>reach.open(zone.id,{fit:false,activate:false,showNearby,showContext})};
 }
 if(profileVisible('studyAreaDetail')&&studyAreaGeometry){
  return {panel:$('studyAreaDetail'),label:'study area',open:()=>showStudyAreaOverview()};
 }
 if(!drawerOpen()&&shown(results)){
  const city=document.querySelector('.city-view-card');
  return shown(city)?{panel:city,label:window.TracksideCityView.label,open:()=>clearDetailPanel()}:
   {panel:results,label:'results',open:()=>clearDetailPanel()};
 }
 return null;
}

function captureFilters(){
 const city=window.TracksideCityView,bus=window.TracksideBusProjectFilter,reach=window.TracksideReach;
 return {controls:readControls(),reach:reach?.selected,reachContext:reach?.showContext,stationFocus:focusedStationName,recent:recentlyUpdatedOnly,dri:driOnlyFilter.checked,
  study:structuredClone(studyAreaGeometry),studyContext:showStudyContext,
  city:city?.value||'all',cityContext:!!city?.showContext,
  primaryBus:bus?.route?.id,secondBus:bus?.secondRoute?.id,routeMode:routeMatchMode,routeContext:showRouteContext};
}
function capture(area,id){
 const {lat,lng}=map.getCenter(),filters=captureFilters();
 return {...filters,...area,id,center:[lat,lng],zoom:map.getZoom(),detailScroll:detail.scrollTop,listScroll:list.scrollTop,
  resultScroll:results.scrollTop,listMode:shell.classList.contains('list-mode'),
  sections:[...area.panel.querySelectorAll('details[data-reach-relation][open]')].map(item=>item.dataset.reachRelation),
  controls:{...filters.controls,projectListSort:$('projectListSort').value}};
}

function backLabel(){
 if(profileVisible('busStopDetail'))return window.TracksideStopOverview.backLabel();
 if(returningToStop())return 'Back to '+stopReturn.stop.label;
 return trail&&profileVisible('detail')?'Back to '+trail.label:'Back to results';
}
function paintBack(){
 backButton.textContent=backLabel();
}
show=function(id,...args){
 if(!projects.some(project=>project.id===id))return;
 revision++;
 const area=projectUrlSyncPaused?null:currentArea();
 if(area)trail=capture(area,id);
 else if(projectUrlSyncPaused||!profileVisible('detail'))trail=null;
 const result=openProject.call(this,id,...args);
 paintBack();
 return result;
};

async function restoreFilters(state,isCurrent){
 const before=readControls(),beforeStationFocus=focusedStationName;
 for(const [id,value] of Object.entries(state.controls)){
  const control=$(id);
  if(control&&(control.tagName!=='SELECT'||[...control.options].some(option=>option.value===value)))control.value=value;
 }
 focusedStationName=state.stationFocus;
 showStudyContext=state.studyContext;
 recentlyUpdatedOnly=state.recent;
 driOnlyFilter.checked=state.dri;
 if(JSON.stringify(studyAreaGeometry)!==JSON.stringify(state.study)){
  studyAreaGeometry=state.study;
  drawStudyAreaGeometry();
  updateStudyAreaControls();
 }
 if(beforeStationFocus!==focusedStationName||before.station!==stationSelect.value||before.corridorFilter!==corridorSelect.value||before.stationRadiusFilter!==stationRadiusFilter.value){
  updateStationBufferRadius();
  // Keep the project drawer open until the complete saved view has been restored.
  if(selectedStation()||!selectedCorridor())handleStationSelection({fit:false,keepProject:true});
  else handleCorridorSelection({fit:false,keepProject:true});
  if(!selectedCorridor())corridorHighlightLayer.clearLayers();
 }
 if(before.recentNewsFilter!==$('recentNewsFilter')?.value)$('recentNewsFilter')?.dispatchEvent(new Event('change',{bubbles:true}));
 const bus=window.TracksideBusProjectFilter,city=window.TracksideCityView;
 const tasks=[];
 if(bus&&(bus.route?.id!==state.primaryBus||bus.secondRoute?.id!==state.secondBus)){
  if(state.primaryBus)tasks.push(bus.restore(state.primaryBus,state.secondBus));
  else bus.clear();
 }
 if(city&&(city.value!==state.city||city.showContext!==state.cityContext||city.active&&before.countyFilter!==state.controls.countyFilter)){
  if(state.city!=='all')tasks.push(city.select(state.city,{fitMap:false,showContext:state.cityContext}));
  else city.clear({redraw:false});
 }
 if(tasks.length){
  const outcomes=await Promise.allSettled(tasks);
  for(const result of outcomes)if(result.status==='rejected')console.warn('Could not restore part of the overview.',result.reason);
 }
 if(!isCurrent())return;
 routeMatchMode=state.routeMode;
 showRouteContext=state.routeContext;
}

async function restore(state,token){
 const isCurrent=()=>revision===token&&profileVisible('detail');
 await restoreFilters(state,isCurrent);
 if(!isCurrent())return;
 if(state.listMode!==shell.classList.contains('list-mode')){
  document.querySelector(state.listMode?'.view-switch [data-view="list"]':'.view-switch [data-view="map"]')?.click();
 }
 const paused=projectUrlSyncPaused;
 projectUrlSyncPaused=true;
 try{state.open();}finally{projectUrlSyncPaused=paused;}
 if(!paused)syncSelectedProjectUrl(null,{replace:true});
 render();
 for(const item of state.panel.querySelectorAll('details[data-reach-relation]'))item.open=state.sections.includes(item.dataset.reachRelation);
 const focus=state.panel===results
  ? list.querySelector('.project[data-id="'+CSS.escape(state.id)+'"]')
  : state.panel.querySelector('h2');
 if(focus){if(focus.tagName==='H2')focus.tabIndex=-1;focus.focus({preventScroll:true});}
 const placeView=()=>{
  if(revision!==token||!shown(state.panel)||profileVisible('detail'))return;
  if(!state.listMode){map.stop();map.invalidateSize({pan:false});map.setView(state.center,state.zoom,{animate:false,reset:true});}
  detail.scrollTop=state.detailScroll;
  results.scrollTop=state.resultScroll;
  list.scrollTop=state.listScroll;
 };
 placeView();
 requestAnimationFrame(()=>requestAnimationFrame(placeView));
}
function back(){
 if(profileVisible('busStopDetail'))return window.TracksideStopOverview.back();
 if(returningToStop()){
  const {stop,center,zoom,scroll}=stopReturn;
  stopReturn=null;
  stop.open();
  map.stop().setView(center,zoom,{animate:false});
  detail.scrollTop=scroll;
  return true;
 }
 if(!trail||!profileVisible('detail'))return false;
 const state=trail,token=++revision;
 trail=null;
 backButton.disabled=true;
 void restore(state,token).catch(error=>{
  console.warn('Could not return to the overview.',error);
  if(revision===token&&profileVisible('detail'))trail=state;
 }).finally(()=>{
  backButton.disabled=false;
  paintBack();
 });
 return true;
}

async function undoFilters(state,restoreArea){
 const before=captureFilters();
 const geographyChanged=['station','corridorFilter'].some(id=>before.controls[id]!==state.controls[id])
  ||before.primaryBus!==state.primaryBus||before.stationFocus!==state.stationFocus;
 await restoreFilters(state,()=>true);
 if(geographyChanged){
  if(restoreArea)restoreArea();
  else if(['stationDetail','corridorDetail','busRouteDetail'].some(profileVisible))clearDetailPanel();
 }
 render();
}
window.TracksideAreaNavigation={back,backLabel,captureFilters,undoFilters,currentArea,openStopWork,clearStopReturn(){stopReturn=null;}};
})();
