/* Workspace layout adapter. Moves existing controls; never replaces data/auth APIs. */
(function(){
'use strict';
const $=id=>document.getElementById(id),make=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;};
const shell=document.querySelector('.shell'),main=shell.querySelector('main'),header=shell.querySelector(':scope > header'),sidebar=$('projectSidebar'),mapArea=main.querySelector('.map-area'),detail=main.querySelector('.detail');
if(!shell||!main||!sidebar||typeof map==='undefined')return;
document.body.classList.add('workspace-preview');
let mode='explore',followingReturnMode='explore',currentDock=null,changing=false,resizing=false;
const panel=make('aside','ws-panel');panel.id='workspacePanel';panel.setAttribute('aria-label','Workspace tools');
const panelHead=make('div','ws-panel-head'),back=make('button','ws-back','Back to results'),clearAnalysis=make('button','ws-analysis-clear','Clear analysis'),collapse=make('button','ws-collapse','Hide panel');back.type=clearAnalysis.type=collapse.type='button';back.id='workspaceBack';back.hidden=clearAnalysis.hidden=true;collapse.setAttribute('aria-controls',panel.id);collapse.setAttribute('aria-expanded','true');panelHead.append(back,clearAnalysis,collapse);panel.append(panelHead);main.prepend(panel);
const rail=make('nav','ws-rail');rail.setAttribute('aria-label','Main workspace');shell.append(rail);
const railMain=make('div','ws-rail-main'),railExtras=make('div','ws-rail-extra'),railBottom=make('div','ws-rail-bottom');rail.append(railMain,railExtras,railBottom);
const icon=(name)=>{const img=make('img','ws-icon');img.src='./workspace-assets/'+name+'.svg?v=20261118-interface-palette';img.alt='';img.width=img.height=26;return img;};
const navButtons=new Map();for(const[key,label,image]of[['explore','Explore','map-trifold'],['layers','Layers','stack'],['analyze','Analyze','chart-bar'],['coordinate','Coordinate','path'],['following','Following','bookmark-simple']]){const b=make('button','ws-nav');b.type='button';b.dataset.workspace=key;b.append(icon(image),make('span','',label));if(key==='following'){b.id='workspaceFollowing';const badge=$('digestOpen')?.querySelector('.digest-badge');if(badge)b.append(badge);}b.addEventListener('click',e=>{e.stopPropagation();if(key==='following'){if(leaveDock())window.TracksideDigest?.open();}else activate(key);});railMain.append(b);navButtons.set(key,b);}
const originalNav=header.querySelector('nav');railExtras.append(originalNav);originalNav.querySelectorAll('button[data-page]').forEach(b=>{if(b.dataset.page==='news'||b.dataset.page==='explore'||b.dataset.page==='saved'&&window.TracksideDigest){b.hidden=true;return;}b.prepend(icon(b.dataset.page==='news'?'newspaper':'bookmark-simple'));b.addEventListener('click',()=>{if(!leaveDock()){setPage('explore');return;}mode=b.dataset.page;setCurrentNavigation();});});
const adminNav=make('button','ws-nav');adminNav.id='workspaceAdmin';adminNav.type='button';const adminLabel=make('span','','Login');adminNav.append(icon('gear-six'),adminLabel);adminNav.setAttribute('aria-haspopup','dialog');adminNav.setAttribute('aria-controls','authModal');adminNav.addEventListener('click',()=>$('adminButton').click());railBottom.append(adminNav);
const layerSection=make('section','ws-mode');layerSection.dataset.wsPanel='layers';layerSection.append(make('h1','','Map layers'),make('p','ws-help','Choose the information you want on the map.'));panel.append(layerSection);
const analyzeSection=make('section','ws-mode');analyzeSection.dataset.wsPanel='analyze';analyzeSection.append(make('h1','','Analyze an area'));panel.append(analyzeSection);
const coordinateSection=make('section','ws-mode');coordinateSection.dataset.wsPanel='coordinate';coordinateSection.append(make('h1','','Coordinate work'));panel.append(coordinateSection);
const moreSection=make('section','ws-mode ws-more');moreSection.dataset.wsPanel='more';moreSection.append(make('h1','','More tools'));panel.append(moreSection);const moreButton=make('button','ws-nav ws-more-nav');moreButton.type='button';moreButton.append(icon('bookmark-simple'),make('span','','More'));moreButton.addEventListener('click',e=>{e.stopPropagation();activate('more');});railMain.append(moreButton);navButtons.set('more',moreButton);moreButton.hidden=![...originalNav.querySelectorAll('button')].some(b=>!b.hidden);
const phoneQuery=matchMedia('(max-width:740px)');function moveExtraNav(){(phoneQuery.matches?moreSection:railExtras).append(originalNav);}phoneQuery.addEventListener('change',moveExtraNav);moveExtraNav();
sidebar.dataset.wsPanel='explore';panel.append(sidebar,detail);sidebar.querySelector('h1').textContent='Explore projects';sidebar.querySelector('.intro').textContent='Find development around stations and transit corridors.';
const toolbar=document.querySelector('.shell > .toolbar'),search=toolbar.querySelector('.search');header.insertBefore(search,header.querySelector('.header-right'));search.querySelector('input').placeholder='Search projects…';
const filters=make('details','ws-filters'),filterSummary=make('summary','','Filters'),filterCount=make('span','ws-filter-count');filterCount.hidden=true;filterSummary.append(filterCount);filters.id='workspaceFilters';
const filterContent=make('section','ws-filter-content'),filterHead=make('div','ws-filter-head'),filterTitle=make('h2','','Filters'),filterClose=make('button','','Close'),filterBody=make('div','ws-filter-body'),filterFoot=make('div','ws-filter-foot'),filterResults=make('span','ws-filter-results'),filterClear=make('button','','Clear all');filterClose.type=filterClear.type='button';filterClear.setAttribute('aria-label','Clear all filters');filterTitle.id='workspaceFilterTitle';filterContent.setAttribute('aria-labelledby',filterTitle.id);filterResults.setAttribute('aria-live','polite');
const addFilter=make('label','ws-filter-field','Add a filter'),filterPicker=make('select'),editors=new Map();
filterPicker.add(new Option('Choose a filter',''));
addFilter.append(filterPicker);
filterBody.append(addFilter);
filterHead.append(filterTitle,filterClose);filterFoot.append(filterResults,filterClear);filterContent.append(filterHead,filterBody,filterFoot);filters.append(filterSummary,filterContent);main.append(filters);
for(const [category,entries] of [
 ['Project details', [['projectStatusFilter','Project status'],['developmentTypeOptions','Development type'],['residentialUnitsFilter','Residential units'],['driOnlyFilter','DRI projects only']]],
 ['Transit access', [['station','Rail station'],['stationRadiusFilter','Station radius'],['corridorFilter','Transit corridor'],['localBusProjectFilter','Local bus route',['openBusFilterOverview']],['secondLocalBusProjectFilter','Compare with a second local route']]],
 ['Location', [['cityFilter','City'],['countyFilter','County']]],
 ['Dates and news', [['recentlyUpdated','Updated in past 30 days'],['verifiedDateFilter','Last verified'],['recentNewsFilter','Recent news',['recentNewsStatus','retryRecentNews']]]]
]){
 const group=make('optgroup');
 group.label=category;
 for(const [id,title,extra=[]] of entries){
  const control=$(id);
  if(!control)continue;
  const option=new Option(title,id),editor=make('div','ws-filter-editor');
  editor.hidden=true;
  editor.append(control.closest('label')||control);
  for(const extraId of extra)if($(extraId))editor.append($(extraId));
  editors.set(id,{editor,option});
  group.append(option);
  filterBody.append(editor);
 }
 filterPicker.append(group);
}
const filterControlIds={
 status:'projectStatusFilter',stationRadius:'stationRadiusFilter',projectType:'developmentTypeOptions',
 corridor:'corridorFilter',localBusRoute:'localBusProjectFilter',secondLocalBusRoute:'secondLocalBusProjectFilter',
 city:'cityFilter',county:'countyFilter',recent:'recentlyUpdated',news:'recentNewsFilter',
 residentialUnits:'residentialUnitsFilter',verifiedDate:'verifiedDateFilter',dri:'driOnlyFilter'
};
function filterEditor(key){
 const id=filterControlIds[key]||key;
 return editors.has(id)?id:null;
}
function showFilterEditor(id){
 filterPicker.value=editors.has(id)?id:'';
 for(const [key,{editor}] of editors)editor.hidden=key!==filterPicker.value;
}
function openFilterEditor(id,{focus=false}={}){
 showFilterEditor(id);
 if(id==='localBusProjectFilter')void window.TracksideBusProjectFilter?.load().catch(()=>{});
 const control=$(id);
 if(focus)(control?.querySelector('input[type="checkbox"]')||control||filterPicker).focus({preventScroll:true});
}
function resetFilterEditor(){
 showFilterEditor('');
 filterPicker.focus({preventScroll:true});
}
filterPicker.addEventListener('change',()=>openFilterEditor(filterPicker.value));
$('activeFilterChips').addEventListener('click',event=>{
 const editor=event.target.closest('[data-edit-filter]');
 if(!editor)return;
 filters.open=true;
 placeActiveFilters();
 openFilterEditor(editor.dataset.editFilter,{focus:true});
});
filterBody.addEventListener('change',event=>{
 const id=event.target.id;
 if(id&&id===filterPicker.value&&id!=='cityFilter'&&id!=='recentNewsFilter'){
  resetFilterEditor();
 }
});
$('recentlyUpdated')?.addEventListener('click',resetFilterEditor);
const secondBusField=$('secondLocalBusFilterField'),secondBusEditor=editors.get('secondLocalBusProjectFilter');
function syncSecondBusChoice(){
 if(!secondBusEditor)return;
 secondBusEditor.option.hidden=secondBusEditor.option.disabled=secondBusField.hidden;
 if(secondBusField.hidden&&filterPicker.value==='secondLocalBusProjectFilter')showFilterEditor('');
}
if(secondBusField)new MutationObserver(syncSecondBusChoice).observe(secondBusField,{attributes:true,attributeFilter:['hidden']});
syncSecondBusChoice();
function closeFilters(){filters.open=false;filterSummary.focus({preventScroll:true});}
filterClose.addEventListener('click',closeFilters);
filterClear.addEventListener('click',()=>{clearAllFilters();resetFilterEditor();});
function syncFilterCount(){const count=$('activeFilterChips').querySelectorAll('.active-filter-chip').length;filterCount.textContent=count;filterCount.hidden=!count;filterSummary.setAttribute('aria-label','Filters'+(count?', '+count+' active':''));filterClear.disabled=!count;}
new MutationObserver(syncFilterCount).observe($('activeFilterChips'),{childList:true,subtree:true,characterData:true});syncFilterCount();
const dismissFiltersOutside=e=>{if(filters.open&&!filters.contains(e.target)&&!e.target.closest?.('#controlsGuideDialog,[data-edit-filter]'))filters.open=false;};document.addEventListener('pointerdown',dismissFiltersOutside);document.addEventListener('click',dismissFiltersOutside,true);document.addEventListener('keydown',e=>{if(e.key==='Escape'&&filters.open&&!document.querySelector('dialog:modal,.modal.open')){closeFilters();e.preventDefault();e.stopPropagation();}},true);
const metrics=sidebar.querySelector('.metric-grid'),totals=make('details','ws-totals');totals.append(make('summary','','Entire tracker totals'),metrics);sidebar.querySelector('.section-head').before(totals);
sidebar.querySelector('.section-head h2').childNodes[0].textContent='';sidebar.querySelector('.eyebrow').hidden=true;
const resultCount=make('span','ws-result-count'),undo=make('button','','Undo last filter');
const projectList=$('projectList');
sidebar.querySelector('.section-head h2').prepend(resultCount);
undo.type='button';undo.hidden=true;
filterFoot.insertBefore(undo,filterClear);
let renderedFilters,pendingFilter,lastFilter,undoing=false;
function recordFilterChange(id){
 const navigation=window.TracksideAreaNavigation;
 if(!navigation||!renderedFilters||undoing||projectDataState==='loading')return;
 pendingFilter={id,before:renderedFilters,openArea:navigation.currentArea()?.open};
}
filterBody.addEventListener('change',event=>{
 const id=filterPicker.value;
 if(id&&$(id).contains(event.target))recordFilterChange(id);
},true);
$('recentlyUpdated').addEventListener('click',()=>recordFilterChange('recentlyUpdated'),true);
routeMatchOptions.addEventListener('click',event=>{
 const button=event.target.closest('[data-route-match]');
 if(button&&button.dataset.routeMatch!==routeMatchMode)recordFilterChange('routeMatch');
},true);
function updateResultCount(){
 const count=projectList.querySelectorAll('button.project').length;
 const loading=projectDataState==='loading'||$('recentNewsStatus')?.textContent.startsWith('Loading');
 const rendered=window.TracksideAreaNavigation?.captureFilters();
 const signature=JSON.stringify(rendered);
 if(pendingFilter&&rendered){
  if(signature!==JSON.stringify(pendingFilter.before)){
   lastFilter={...pendingFilter,after:signature};
   pendingFilter=null;
  }else if(pendingFilter.id!=='cityFilter'||$('cityFilter').value===rendered.city){
   pendingFilter=null;
  }
 }
 renderedFilters=rendered;
 resultCount.textContent=count+' project'+(count===1?'':'s');
 filterResults.textContent=loading?'Loading matches…':resultCount.textContent+(count===1?' matches':' match');
 if(lastFilter&&lastFilter.after!==signature)lastFilter=null;
 undo.hidden=loading||count>0||undoing||!lastFilter;
 const empty=projectList.querySelector('.ts-project-empty');
 if(empty&&!undo.hidden&&!empty.querySelector('.ws-empty-undo')){
  const button=make('button','land-button ws-empty-undo',undo.textContent);
  button.type='button';
  button.addEventListener('click',undoLastFilter);
  empty.firstElementChild.after(button);
 }else if(empty&&undo.hidden)empty.querySelector('.ws-empty-undo')?.remove();
}
async function undoLastFilter(){
 if(undo.hidden||!lastFilter)return;
 const previous=lastFilter;
 undoing=true;
 lastFilter=pendingFilter=null;
 updateResultCount();
 try{await window.TracksideAreaNavigation.undoFilters(previous.before,previous.openArea);}
 catch(error){console.warn('Could not undo the filter.',error);}
 finally{undoing=false;updateResultCount();(filters.open?filterPicker:filterSummary).focus({preventScroll:true});}
}
undo.addEventListener('click',undoLastFilter);
const resultObserver=new MutationObserver(updateResultCount);
resultObserver.observe(projectList,{childList:true});
if($('recentNewsStatus'))resultObserver.observe($('recentNewsStatus'),{childList:true});
updateResultCount();
const viewSwitch=toolbar.querySelector('.view-switch');sidebar.querySelector('.section-head').after(viewSwitch);toolbar.hidden=true;
const activeFilters=$('activeFiltersBar');
function placeActiveFilters(){
 const listView=shell.classList.contains('list-mode');
 if(listView&&filters.parentElement!==panelHead)collapse.before(filters);
 else if(!listView&&filters.parentElement!==main)main.append(filters);
 if(filters.open){if(activeFilters.parentElement!==filterContent)filterHead.after(activeFilters);}
 else if(listView){if(activeFilters.parentElement!==sidebar)resultToolbar.before(activeFilters);}
 else if(activeFilters.parentElement!==mapArea)mapArea.append(activeFilters);
}
L.DomEvent.disableClickPropagation(activeFilters);L.DomEvent.disableScrollPropagation(activeFilters);
filters.addEventListener('toggle',()=>{
 if(!filters.open)showFilterEditor('');
 placeActiveFilters();
});
new MutationObserver(placeActiveFilters).observe(shell,{attributes:true,attributeFilter:['class']});
const resultToolbar=make('div','ws-result-toolbar'),resultHeading=sidebar.querySelector('.section-head');resultHeading.before(resultToolbar);resultToolbar.append(resultHeading,viewSwitch);placeActiveFilters();
const layersControl=$('mapLayersControl');layerSection.append(layersControl);
for(const id of ['studyAreaControl','hereButton','walkingAccessButton'])if($(id))analyzeSection.append($(id));
for(const id of ['browseInfrastructure','openCoordinationWatchlist','sr2tCoordOpen','openLocalBusImpacts'])if($(id))coordinateSection.append($(id));
const helper=make('p','ws-help');helper.hidden=true;helper.setAttribute('role','status');coordinateSection.append(helper);
if(window.tracksideAppReady?.then){const launchers=[...coordinateSection.querySelectorAll('button')];launchers.forEach(b=>b.disabled=true);helper.hidden=false;helper.textContent='Loading routes…';window.tracksideAppReady.then(()=>{launchers.forEach(b=>b.disabled=false);helper.hidden=true;}).catch(()=>{helper.textContent='The route library could not load. Reload the tracker to try again.';});}
const showTools=make('button','ws-show-tools','Show tools');showTools.type='button';showTools.setAttribute('aria-controls',panel.id);showTools.setAttribute('aria-expanded','true');showTools.addEventListener('click',()=>{setCollapsed(false);collapse.focus({preventScroll:true});});mapArea.append(showTools);
const regionalView=L.control({position:'topleft'});
regionalView.onAdd=()=>{
  const control=make('div','leaflet-bar ws-regional-control'),button=make('button','ws-regional-view');
  button.type='button';
  button.title='Return to the regional map';
  button.setAttribute('aria-label',button.title);
  button.append(icon('map-trifold'));
  button.addEventListener('click',()=>{
    const boundaries=countyBoundaryFeatures.length===3
      ? L.geoJSON(countyBoundaryFeatures).getBounds()
      : L.latLngBounds(railStations.map(([,lat,lng])=>[lat,lng]));
    map.fitBounds(boundaries,{padding:[28,28],maxZoom:12,animate:false});
  });
  L.DomEvent.disableClickPropagation(control);
  control.append(button);
  return control;
};
regionalView.addTo(map);
const mapKey=make('details','ws-map-key');mapKey.append(make('summary','','Project status'),document.querySelector('.project-status-key').cloneNode(true));mapKey.open=!phoneQuery.matches;phoneQuery.addEventListener('change',e=>{if(e.matches)mapKey.open=false;});mapArea.append(mapKey);
const resizeHandle=make('div','ws-panel-resize');resizeHandle.tabIndex=0;resizeHandle.setAttribute('role','separator');resizeHandle.setAttribute('aria-label','Resize tools panel');resizeHandle.setAttribute('aria-orientation','vertical');main.append(resizeHandle);
function panelWidth(value){const width=Math.max(300,Math.min(540,Math.min(innerWidth-420,value)));document.documentElement.style.setProperty('--ws-panel-width',width+'px');resizeHandle.setAttribute('aria-valuenow',Math.round(width));}
resizeHandle.setAttribute('aria-valuemin','300');resizeHandle.setAttribute('aria-valuemax','540');
resizeHandle.addEventListener('pointerdown',e=>{resizing=true;resizeHandle.setPointerCapture(e.pointerId);e.preventDefault();});resizeHandle.addEventListener('pointermove',e=>{if(resizing)panelWidth(e.clientX-rail.getBoundingClientRect().width);});resizeHandle.addEventListener('pointerup',()=>resizing=false);resizeHandle.addEventListener('keydown',e=>{if(!['ArrowLeft','ArrowRight'].includes(e.key))return;e.preventDefault();panelWidth(panel.getBoundingClientRect().width+(e.key==='ArrowRight'?20:-20));});
const footer=make('footer','ws-footer');footer.append(make('span','','MARTA service area'),make('span','ws-preview-label','Connected to live data'));shell.append(footer);
const analysisLaunchers={study:'studyAreaButton',here:'hereButton',walking:'walkingAccessButton'};
const studyPanel=$('studyAreaPanel');
function visibleProfile(id){
 const profile=$(id);
 return profile&&!profile.hidden&&profile.style.display!=='none';
}
function viewingCoordinateInfrastructure(){
 return mode==='coordinate'&&shell.classList.contains('detail-open')&&visibleProfile('infrastructureProfile');
}
function currentAnalysis(){
 if(mode!=='analyze')return null;
 if(window.TracksideHere?.picking)return 'here';
 if(shell.classList.contains('detail-open')){
  if(visibleProfile('hereProfile'))return 'here';
  return visibleProfile('studyAreaDetail')&&studyAreaGeometry?'study':null;
 }
 return studyPanel&&!studyPanel.hidden?'study':null;
}
function syncAnalysisActions(){
 const tool=currentAnalysis(),hasDetail=shell.classList.contains('detail-open');
 back.hidden=!tool&&!hasDetail;
 back.textContent=tool?'Back to Analyze':viewingCoordinateInfrastructure()?'Back to Coordinate':(window.TracksideAreaNavigation?.backLabel()||'Back to results');
 const canClearStudy=mode==='analyze'&&(tool==='study'||(!tool&&!hasDetail))&&(studyAreaGeometry||studyAreaMode);
 clearAnalysis.hidden=tool!=='here'&&!canClearStudy;
 clearAnalysis.textContent=tool==='here'?'Clear location':'Clear study area';
}
function closeAnalysis(tool=currentAnalysis()){
 if(tool==='here')window.TracksideHere?.dismiss();
 if(tool==='study'){
  setStudyAreaPanelOpen(false);
  if(studyAreaMode)clearStudyArea({clearDetail:false});
 }
 if(tool)setDetailDrawerOpen(false);
}
function backToAnalyze(tool){
 closeAnalysis(tool);
 $(analysisLaunchers[tool])?.focus({preventScroll:true});
}
analyzeSection.addEventListener('click',event=>{
 const next=Object.keys(analysisLaunchers).find(key=>event.target.closest('#'+analysisLaunchers[key]));
 if(!next)return;
 const current=currentAnalysis();
 if(current&&current!==next)closeAnalysis(current);
},true);
$('studyAreaClose')?.addEventListener('click',()=>backToAnalyze('study'));
const analysisObserver=new MutationObserver(syncAnalysisActions);
for(const id of ['studyAreaPanel','studyAreaButton','studyAreaDetail','hereButton','hereProfile','infrastructureProfile']){
 const element=$(id);
 if(element)analysisObserver.observe(element,{attributes:true,attributeFilter:['hidden','class','style','aria-pressed']});
}
const originalDetail=setDetailDrawerOpen;
let listReturn=null;
const inProjectList=()=>mode==='explore'&&shell.classList.contains('list-mode');
setDetailDrawerOpen=function(open){
 if(open&&mode==='review')activate('explore');
 const wasOpen=shell.classList.contains('detail-open');
 if(open&&!wasOpen){
  listReturn=inProjectList()&&selected&&$('detail').style.display==='block'
   ?{id:selected,scrollTop:sidebar.scrollTop}:null;
 }
 const result=originalDetail(open);
 if(open)setCollapsed(false);
 else if(wasOpen&&listReturn){
  const state=listReturn;
  listReturn=null;
  // Browser history can rebuild the result cards after closing the project.
  requestAnimationFrame(()=>{
   if(!inProjectList()||shell.classList.contains('detail-open'))return;
   sidebar.querySelector('.project[data-id="'+CSS.escape(state.id)+'"]')?.focus({preventScroll:true});
   sidebar.scrollTop=state.scrollTop;
  });
 }
 syncAnalysisActions();
 return result;
};
back.addEventListener('click',()=>{
 if(window.TracksideInfrastructureReview?.profileOpen){window.TracksideInfrastructureReview.exitMap();return;}
 if(window.TracksideAreaNavigation?.back())return;
 const tool=currentAnalysis();
 if(tool)backToAnalyze(tool);
 else if(viewingCoordinateInfrastructure()){
  setDetailDrawerOpen(false);
  $('browseInfrastructure')?.focus({preventScroll:true});
 }
 else{
  const returningToList=inProjectList()&&listReturn;
  setDetailDrawerOpen(false);
  if(returningToList)syncSelectedProjectUrl(null,{replace:true});
 }
});
clearAnalysis.addEventListener('click',()=>{
 if(currentAnalysis()==='here')backToAnalyze('here');
 else{
  clearStudyArea();
  const focusTarget=studyPanel?.hidden?'studyAreaButton':'studyPolygonMode';
  $(focusTarget)?.focus({preventScroll:true});
 }
});
collapse.addEventListener('click',()=>{setCollapsed(true);showTools.focus({preventScroll:true});});
function setCollapsed(value){if(value&&shell.classList.contains('list-mode'))viewSwitch.querySelector('[data-view="map"]').click();shell.classList.toggle('ws-panel-collapsed',value);panel.hidden=value;collapse.setAttribute('aria-expanded',String(!value));showTools.setAttribute('aria-expanded',String(!value));setTimeout(()=>map.invalidateSize(),0);}
const originalLayers=setMapLayersMenuOpen;setMapLayersMenuOpen=function(open){return originalLayers(mode==='layers'&&!changing?true:open);};
function leaveDock(){if(!currentDock)return true;currentDock.close();return !currentDock?.open;}
function setCurrentNavigation(){const visibleMode=mode==='following'?followingReturnMode:mode;shell.dataset.workspace=visibleMode;for(const[key,b]of navButtons){const active=key===mode||mode==='review'&&key==='explore';b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));}for(const section of panel.querySelectorAll('[data-ws-panel]'))section.hidden=section.dataset.wsPanel!==visibleMode;syncAnalysisActions();}
function activate(next,{fromDock=false}={}){if(!fromDock&&!leaveDock())return false;if(mode==='analyze')closeAnalysis();if(next!=='review'&&(mode==='review'||mode==='following'&&followingReturnMode==='review'))window.TracksideDigestMapReview?.close();const switched=mode!==next;filters.open=false;changing=true;mode=next;setPage('explore');if(next!=='explore'&&shell.classList.contains('list-mode'))viewSwitch.querySelector('[data-view="map"]').click();setDetailDrawerOpen(false);setSidebarCollapsed(false,false);originalLayers(next==='layers');setCollapsed(false);setCurrentNavigation();if(switched){const view=panel.querySelector(`[data-ws-panel="${next}"]`);if(view)view.scrollTop=0;}changing=false;return true;}
const originalPage=setPage;setPage=function(page){if(page==='saved'&&window.TracksideDigest?.openSaved){window.TracksideDigest.openSaved();return;}const result=originalPage(page);if(page==='explore'&&(mode==='news'||mode==='saved')){mode='explore';setCurrentNavigation();}return result;};
const followingDialog=$('changeDigest');if(followingDialog)new MutationObserver(()=>{if(followingDialog.open){if(mode!=='following'){followingReturnMode=mode;mode='following';setCurrentNavigation();}}else if(mode==='following'){mode=followingReturnMode;setCurrentNavigation();}}).observe(followingDialog,{attributes:true,attributeFilter:['open']});
$('brandHome').addEventListener('click',()=>activate('explore'));
function resizeMaps(){map.invalidateSize();window.dispatchEvent(new Event('resize'));}
const resizeObserver=new ResizeObserver(()=>requestAnimationFrame(()=>map.invalidateSize()));resizeObserver.observe(mapArea);resizeObserver.observe(main);

// Embed the existing walking calculation UI as an analysis workspace, without a modal backdrop.
const walking=$('walkingAccessDialog');if(walking){walking.classList.add('ws-walking');main.append(walking);const actions=walking.querySelector('.walk-actions');actions.classList.add('ws-walk-actions');
 const results=walking.querySelector('.walk-side'), walkBody=walking.querySelector('.walk-body');
 function placeWalkActions(){
   if(phoneQuery.matches)results.append(actions);
   else walkBody.after(actions);
 }
 placeWalkActions();
 phoneQuery.addEventListener('change',placeWalkActions);
 new ResizeObserver(()=>window.dispatchEvent(new Event('resize'))).observe($('walkMap'));walking.showModal=function(){if(!activate('analyze'))return;currentDock=walking;shell.classList.add('ws-walking-open');walking.setAttribute('open','');};walking.addEventListener('close',()=>{shell.classList.remove('ws-walking-open');if(currentDock===walking)currentDock=null;resizeMaps();if(mode==='analyze'&&(walking.contains(document.activeElement)||document.activeElement===document.body))$('walkingAccessButton')?.focus({preventScroll:true});});}
if(walking){const walkBack=$('walkClose');walkBack.classList.add('ws-back');walkBack.textContent='Back to Analyze';walkBack.setAttribute('aria-label',walkBack.textContent);}
if(walking&&$('walkLegend')){const key=make('details','ws-walk-map-key');key.append(make('summary','','Estimated walking time'),$('walkLegend'));key.open=!phoneQuery.matches;phoneQuery.addEventListener('change',e=>{if(e.matches)key.open=false;});$('walkMap').append(key);walking.querySelector('.walk-legend-title').hidden=true;}

// The coordination watchlist keeps its original standalone modal, timeline and close guards.

// Keep the existing administrator tools organized inside the control center.
const auth=$('authModal');
const adminGroups=[
  ['Review',[
    ['adminProposals','Suggested changes','chart-bar',true],
    ['adminInfrastructureReview','Infrastructure Review','path',true],
    ['adminDiscovery','New infrastructure','path'],
    ['adminConstructionActivity','Construction activity','map-trifold',true],
    ['adminReports','Public reports','bookmark-simple',true],
    ['adminNewsReview','News review','newspaper',true]
  ]],
  ['Data & map',[
    ['adminSourceHealth','Source health','chart-bar'],
    ['qualityWorkspace','Data quality','chart-bar'],
    ['adminRouteManager','Route files','path'],
    ['adminSR2T','SR2T sites','map-trifold']
  ]],
  ['Administration',[
    ['adminHistory','History','bookmark-simple'],
    ['adminExports','Exports','stack'],
    ['adminTeamAccess','Team access','gear-six'],
    ['adminOwnerTools','Owner Tools','gear-six']
  ]]
];
const adminLayout=make('div','ws-admin-layout');
const adminTabs=make('nav','ws-admin-sidebar');
adminTabs.id='workspaceAdminTools';
adminTabs.setAttribute('aria-label','Administrator tools');
const adminContent=make('div','ws-admin-content');
const adminToggle=make('button','ws-admin-toggle','Admin tools');
adminToggle.type='button';
adminToggle.setAttribute('aria-controls',adminTabs.id);
const adminButtons=new Map();
const reviewBadges=new Map();
const countRequests=new Map();
let activeAdminModule='adminProposals',adminOpen=false,adminMenuOpen=false,lastCountRefresh=0;
adminLayout.hidden=true;
adminLayout.append(adminToggle,adminTabs,adminContent);
$('authForm').after(adminLayout);

for(const [group,items] of adminGroups){
  const navGroup=make('section','ws-admin-group');
  navGroup.append(make('h3','ws-admin-group-heading',group));
  for(const [id,label,image,hasCount] of items){
    const section=$(id);
    if(!section)continue;
    section.dataset.wsAdminSection=id;
    adminContent.append(section);
    const button=make('button','ws-admin-tool');
    button.type='button';
    button.dataset.wsAdmin=id;
    button.setAttribute('aria-controls',id);
    button.append(icon(image),make('span','ws-admin-tool-label',label));
    if(hasCount){
      const badge=make('span','ws-admin-count');
      badge.hidden=true;
      badge.setAttribute('aria-hidden','true');
      button.append(badge);
      reviewBadges.set(id,{button,badge,label});
    }
    button.addEventListener('click',()=>selectAdminModule(id));
    navGroup.append(button);
    adminButtons.set(id,button);
  }
  adminTabs.append(navGroup);
}

function setAdminCount(id,count){
  const {button,badge,label}=reviewBadges.get(id);
  badge.hidden=!Number.isSafeInteger(count)||count<=0;
  badge.textContent=badge.hidden?'':count.toLocaleString();
  if(badge.hidden)button.removeAttribute('aria-label');
  else button.setAttribute('aria-label',label+', '+count+' pending');
}
async function refreshAdminCount(id){
  if(!adminOpen||!reviewBadges.has(id)||!window.tracksideSupabase?.countAdminReviewQueue)return;
  const request=Symbol();
  countRequests.set(id,request);
  let count=null;
  try{
    count=id==='adminConstructionActivity'
      ?await window.TracksideInfrastructureQueue?.countActivity()
      :await window.tracksideSupabase.countAdminReviewQueue(id);
  }
  catch{/* An unavailable count must not look like an empty queue. */}
  if(adminOpen&&countRequests.get(id)===request)setAdminCount(id,count);
}
function refreshAdminCounts(){
  lastCountRefresh=Date.now();
  for(const id of reviewBadges.keys())void refreshAdminCount(id);
}
function syncAdminMenu(){
  adminTabs.hidden=phoneQuery.matches&&!adminMenuOpen;
  const current=adminButtons.get(activeAdminModule)?.querySelector('.ws-admin-tool-label')?.textContent;
  adminToggle.textContent=current?'Tools · '+current:'Admin tools';
  adminToggle.setAttribute('aria-label',current?'Admin tools · '+current:'Admin tools');
  adminToggle.setAttribute('aria-expanded',String(adminMenuOpen));
}
adminToggle.addEventListener('click',()=>{
  adminMenuOpen=!adminMenuOpen;
  syncAdminMenu();
  if(adminMenuOpen)adminButtons.get(activeAdminModule)?.focus({preventScroll:true});
});
adminTabs.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&phoneQuery.matches&&adminMenuOpen){
    event.preventDefault();
    event.stopPropagation();
    adminMenuOpen=false;
    syncAdminMenu();
    adminToggle.focus();
  }
});
phoneQuery.addEventListener('change',()=>{
  adminMenuOpen=false;
  syncAdminMenu();
});
function selectAdminModule(id){
  if(!adminButtons.has(id)||$(id).hidden)return;
  activeAdminModule=id;
  adminMenuOpen=false;
  syncAdmin();
  auth.querySelector('.auth-card').scrollTop=0;
  if(phoneQuery.matches)adminToggle.focus({preventScroll:true});
}
$('adminOwnerTools')?.addEventListener('click',event=>{
  const id=event.target.closest('[data-owner-admin-section]')?.dataset.ownerAdminSection;
  if(!id)return;
  selectAdminModule(id);
  if(id==='qualityWorkspace')setQualityTab('monitoring');
  if(!phoneQuery.matches)adminButtons.get(id)?.focus();
});
adminContent.addEventListener('click',event=>{
  const section=event.target.closest('[data-ws-admin-section]');
  if(section&&(event.target.closest('.history-refresh')?.textContent.trim()==='Refresh'
    ||event.target.closest('#refreshAdminProposals,#refreshAdminReports,#refreshAdminNewsReview'))){
    void refreshAdminCount(section.id);
  }
});
window.addEventListener('trackside:admin-review-changed',event=>void refreshAdminCount(event.detail?.section));
window.addEventListener('focus',()=>{
  if(adminOpen&&Date.now()-lastCountRefresh>=30000)refreshAdminCounts();
});
function syncAdmin(){
  const source=$('adminButton');
  const active=source.classList.contains('is-authenticated');
  const open=active&&auth.classList.contains('open');
  adminLabel.textContent=active?'Admin':source.textContent.trim()||'Login';
  adminNav.title=active?'Admin control center':adminLabel.textContent;
  adminNav.setAttribute('aria-label',adminNav.title);
  adminLayout.hidden=!active;
  if($(activeAdminModule)?.hidden)activeAdminModule=[...adminButtons.keys()].find(id=>!$(id).hidden)||'adminProposals';

  for(const [id,button] of adminButtons){
    const section=$(id);
    const selected=id===activeAdminModule;
    button.hidden=section.hidden;
    button.classList.toggle('active',selected);
    section.classList.toggle('ws-admin-inactive',!selected);
    if(selected)button.setAttribute('aria-current','true');
    else button.removeAttribute('aria-current');
  }
  if(active)auth.dataset.workspaceAdmin=activeAdminModule;
  else auth.removeAttribute('data-workspace-admin');

  if(adminOpen!==open){
    adminOpen=open;
    adminMenuOpen=false;
    if(open)refreshAdminCounts();
    else countRequests.clear();
  }
  if(!active)for(const id of reviewBadges.keys())setAdminCount(id,null);
  syncAdminMenu();
  window.TracksideSourceAdmin?.select(open?activeAdminModule:'');
  window.TracksideInfrastructureReview?.select(open&&activeAdminModule==='adminInfrastructureReview',open&&activeAdminModule==='adminConstructionActivity');
  window.TracksideOwnerTools?.select(open&&activeAdminModule==='adminOwnerTools');
}
const adminObserver=new MutationObserver(syncAdmin);
adminObserver.observe(auth,{attributes:true,attributeFilter:['class']});
adminObserver.observe($('adminButton'),{attributes:true,childList:true,subtree:true});
for(const id of adminButtons.keys())adminObserver.observe($(id),{attributes:true,attributeFilter:['hidden']});
window.TracksideAdminNavigation={select:selectAdminModule};
syncAdmin();
document.addEventListener('keydown',e=>{if(e.key!=='Escape'||document.querySelector('.modal.open,dialog[open]:modal'))return;if(mode==='review'){e.preventDefault();activate('explore');navButtons.get('explore')?.focus({preventScroll:true});return;}if(!currentDock)return;e.preventDefault();currentDock.close();});
if($('routeUploadFile')){$('routeUploadFile').style.display='block';$('routeUploadFile').style.position='static';$('routeUploadFile').style.opacity='1';$('routeUploadFile').style.width='100%';$('routeUploadFile').style.height='auto';}
setSidebarCollapsed(false,false);setCurrentNavigation();
window.TracksideWorkspacePreview={activate,filterEditor,get mode(){return mode;},get dock(){return currentDock?.id||null;}};
updateActiveFilterChips();
})();
