/* Parcel profiles and public-source infrastructure coordination. */
(function() {
  'use strict';
  const C=window.TracksideLandCore,D=window.TracksideInfrastructureDates,api=window.tracksideSupabase;
  if(!C||typeof map==='undefined')return;
  const $=id=>document.getElementById(id);
  const aside=document.querySelector('aside.detail');
  const profiles=['placeholder','detail','stationDetail','corridorDetail','busRouteDetail','busStopDetail','studyAreaDetail','hereProfile','reachDetail'];
  const colors={'Traffic control permits':'#a34736','Utility work permits':'#80459c','Utilities':'#2670ad','Trails & paths':'#44803e','Sidewalks':'#c45b91','Bikeways':'#168e93','Streetscape':'#9162b4','Signals & safety':'#b77a14','Roads & bridges':'#b85d35','Transit':'#3853a4','Other':'#6a7570'};
  function node(tag,cls,content){const n=document.createElement(tag);if(cls)n.className=cls;if(content!==undefined)n.textContent=content;return n;}
  function button(label,action,cls='land-button'){const b=node('button',cls,label);b.type='button';b.addEventListener('click',action);return b;}
  function link(label,url){const a=node('a','land-link',label);a.href=C.http(url);a.target='_blank';a.rel='noopener noreferrer';return a;}
  function note(content){return node('p','land-note',content);}
  function money(value){return value===null?'Not published':Number(value).toLocaleString('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0});}
  function facts(rows){const dl=node('dl','land-facts');for(const [label,value] of rows){if(value===null||value===undefined||value==='')continue;const div=node('div');div.append(node('dt','',label),node('dd','',value));dl.append(div);}return dl;}
  function rawDetails(p,aliases={}){const d=node('details','land-raw');d.append(node('summary','','All published fields'));const rows=Object.entries(p).filter(([k,v])=>!/^_|shape|globalid|creator|editor|objectid/i.test(k)&&C.text(v)).map(([k,v])=>[aliases[k]||k,C.text(v)]);d.append(facts(rows));return d;}
  const parcelPanel=node('section','land-profile');parcelPanel.id='parcelProfile';parcelPanel.hidden=true;aside.append(parcelPanel);
  const infraPanel=node('section','land-profile');infraPanel.id='infrastructureProfile';infraPanel.hidden=true;aside.append(infraPanel);
  const parcelHighlight=L.geoJSON(null,{style:{color:'#0c6651',weight:4,fillColor:'#b6da69',fillOpacity:.22,interactive:false}}).addTo(map);
  const infraLayer=L.layerGroup();const infraHighlight=L.layerGroup().addTo(map);
  let parcelGeneration=0,profileGeneration=0,selectedInfrastructureId='';
  function dismissProfiles({keepReach=false}={}){window.TracksideAreaNavigation?.clearStopReturn();window.TracksideStopOverview?.dismiss();window.TracksideHere?.dismiss();if(keepReach)window.TracksideReach?.hideOverview();else window.TracksideReach?.dismiss();parcelPanel.hidden=true;infraPanel.hidden=true;parcelHighlight.clearLayers();infraHighlight.clearLayers();profileGeneration++;}
  function openProfile(panel){window.TracksideAreaNavigation?.clearStopReturn();if(panel.id!=='busStopDetail')window.TracksideStopOverview?.dismiss();if(panel.id!=='reachDetail')window.TracksideReach?.dismiss();if(panel.id!=='hereProfile')window.TracksideHere?.dismiss();profiles.forEach(id=>{if($(id))$(id).style.display=$(id)===panel?'':'none';});parcelPanel.hidden=panel!==parcelPanel;infraPanel.hidden=panel!==infraPanel;clearProjectSelection();setDetailDrawerOpen(true);if(typeof syncSelectedProjectUrl==='function')syncSelectedProjectUrl(null);}
  const oldShow=show;show=function(...args){dismissProfiles({keepReach:true});return oldShow(...args);};
  const oldStation=showStationOverview;showStationOverview=function(...args){dismissProfiles();return oldStation(...args);};
  const oldCorridor=showCorridorOverview;showCorridorOverview=function(...args){dismissProfiles();return oldCorridor(...args);};
  const oldStudy=showStudyAreaOverview;showStudyAreaOverview=function(...args){dismissProfiles();return oldStudy(...args);};
  const oldClear=clearDetailPanel;clearDetailPanel=function(...args){dismissProfiles();return oldClear(...args);};
  async function fetchJson(url,signal){const response=await fetch(url,{signal:signal||AbortSignal.timeout(25000)});if(!response.ok)throw new Error('HTTP '+response.status);const j=await response.json();if(j.error)throw new Error(j.error.message||'GIS service unavailable');return j;}
  async function queryFeatures(url,extra={},maximum=6000){
    const source=[...parcelConfig,atlantaParcels].find(s=>s.url===url.replace(/\/query$/,''));
    if(!source||!window.TracksideDataStatus)return queryFeaturesRaw(url,extra,maximum);
    const id='parcels:'+(source===atlantaParcels?'atlanta':source.name.split(' ')[0].toLowerCase());
    return window.TracksideDataStatus.observe(id,()=>queryFeaturesRaw(url,extra,maximum),r=>({count:r.features.length,partial:r.truncated}));
  }
  async function queryFeaturesRaw(url,extra={},maximum=6000){
    const all=[];let offset=0;
    while(all.length<maximum){
      const params=new URLSearchParams({f:'geojson',where:'1=1',outFields:'*',outSR:'4326',returnGeometry:'true',orderByFields:'OBJECTID ASC',resultRecordCount:String(Math.min(1000,maximum-all.length)),resultOffset:String(offset),...extra});
      const j=await fetchJson(url.replace(/\/query$/,'')+'/query?'+params);
      if(!Array.isArray(j.features))throw new Error('Source did not return GIS features');
      all.push(...j.features);offset+=j.features.length;
      if(!j.features.length||(!j.exceededTransferLimit&&j.features.length<1000))return {features:all,truncated:false};
      if(!j.exceededTransferLimit&&all.length<maximum)continue;
      if(all.length>=maximum)return {features:all,truncated:true};
    }
    return {features:all,truncated:true};
  }
  const parcelConfig=[
    {name:'Fulton County',url:'https://gismaps.fultoncountyga.gov/arcgispub2/rest/services/PropertyMapViewer/ParcelHighlighter/MapServer/1',viewer:'https://gis.fultoncountyga.gov/Apps/PropertyMapViewer/'},
    {name:'DeKalb County',url:'https://dcgis.dekalbcountyga.gov/mapping/rest/services/TaxParcels/FeatureServer/0',viewer:'https://experience.arcgis.com/experience/541b6d8e1f1249a0ab98f01c62fffce0'},
    {name:'Clayton County',url:'https://gis.claytoncountyga.gov/server/rest/services/TaxAssessor/Parcels/MapServer/0',viewer:'https://clayton-county-gis-data-portal-cccd-gis.hub.arcgis.com/apps/daff6d6be7a14000a1595a99bb67b1f8/explore'}
  ];
  const atlantaParcels={name:'City of Atlanta',url:'https://services5.arcgis.com/5RxyIIJ9boPdptdo/arcgis/rest/services/coa_tax_parcels/FeatureServer/0',viewer:'https://gis.atlantaga.gov/propinfo/'};
  // County polygons provide one tax boundary; Atlanta planning layers enrich clicks.
  parcelSources.splice(0,parcelSources.length,...parcelConfig.map(s=>({name:s.name,url:s.url+'/query'})));
  function parcelTooltip(row,count){const p=node('span','',row.address||row.id);if(count>1)p.append(node('small','',` · ${count} tax records`));return p;}
  let parcelExportFeatures=[];
  function installParcels(result,source,generation){
    if(generation!==parcelGeneration||!parcelsEnabled)return;
    parcelExportFeatures.push(...result.features.map(f=>({...f,properties:{...(f.properties||f.attributes||{}),source_jurisdiction:source.name,source_url:source.url}})));
    C.groupParcels(result.features).forEach(group=>{
      const first=group[0];const layer=L.geoJSON(first,{style:f=>parcelStyle(f,source.name)});
      const row=C.parcel(first,source);
      layer.bindTooltip(parcelTooltip(row,group.length),{sticky:true});
      layer.on('click',e=>{
        if(e.originalEvent)L.DomEvent.stopPropagation(e.originalEvent);
        if(parcelSelectionMode){const item={id:row.id,county:source.name,geometry:first.geometry};const i=draftParcels.findIndex(p=>parcelKey(p)===parcelKey(item));if(i<0)draftParcels.push(item);else draftParcels.splice(i,1);layer.setStyle(parcelStyle(first,source.name));updateParcelState();}
        else showParcel(group,source,e.latlng);
      });layer.addTo(parcelLayer);
    });
  }
  loadParcels=async function(){
    const generation=++parcelGeneration;if(!parcelsEnabled)return;
    if(map.getZoom()<parcelMinimumZoom){parcelExportFeatures=[];parcelLayer.clearLayers();setParcelLayerHelp('Zoom in to level '+parcelMinimumZoom+' to inspect parcels');return;}
    const b=map.getBounds();const geometry=[b.getWest(),b.getSouth(),b.getEast(),b.getNorth()].join(',');
    const extra={geometry,geometryType:'esriGeometryEnvelope',inSR:'4326',spatialRel:'esriSpatialRelIntersects'};
    setParcelLayerHelp('Loading parcel boundaries and property details…');
    const results=await Promise.allSettled(parcelConfig.map(s=>queryFeatures(s.url,extra,4000)));
    if(generation!==parcelGeneration||!parcelsEnabled)return;
    parcelExportFeatures=[];parcelLayer.clearLayers();let count=0;const failures=[];let truncated=false;
    results.forEach((r,i)=>{if(r.status==='fulfilled'){count+=r.value.features.length;truncated||=r.value.truncated;installParcels(r.value,parcelConfig[i],generation);}else failures.push(parcelConfig[i].name);});
    if(!count&&failures.length){try{const fallback=await queryFeatures(atlantaParcels.url,extra,3000);count+=fallback.features.length;installParcels(fallback,atlantaParcels,generation);}catch{}}
    if(generation!==parcelGeneration||!parcelsEnabled)return;
    setParcelLayerHelp(`${count.toLocaleString()} tax records · click a parcel for details${truncated?' · zoom in for full coverage':''}${failures.length?' · unavailable: '+failures.join(', '):''}`);
  };
  const metadataCache=new Map();
  function sourceMetadata(source){if(!metadataCache.has(source.url))metadataCache.set(source.url,fetchJson(source.url+'?f=json').catch(()=>({})));return metadataCache.get(source.url);}
  async function showParcel(group,source,latlng,index=0){
    const generation=++profileGeneration;const row=C.parcel(group[index],source);
    openProfile(parcelPanel);parcelHighlight.clearLayers();parcelHighlight.addData(group[index]);infraHighlight.clearLayers();parcelPanel.replaceChildren();
    parcelPanel.append(node('div','eyebrow','Parcel overview'),node('h2','',row.address||row.id),node('p','land-subtitle',source.name));
    if(group.length>1){const label=node('label','land-field','Tax record on this footprint');const select=node('select');group.forEach((f,i)=>select.add(new Option(C.parcel(f,source).id,String(i),false,i===index)));select.addEventListener('change',()=>showParcel(group,source,latlng,Number(select.value)));label.append(select);parcelPanel.append(label,note('Condominium or other tax records can share one boundary. Select a record to view its own values.'));}
    parcelPanel.append(facts([['Parcel ID',row.id],['Owner',row.owner||'Not published'],['Lot size',row.acres===null?'Not published':row.acres.toLocaleString('en-US',{maximumFractionDigits:3})+' acres'],['Existing land use',row.landUse||'Not published'],['Zoning',row.zoning||'Not published'],['Tax year',row.taxYear||'Not published'],['Appraised value',money(row.appraised)],['Assessed value',money(row.assessed)],['Building area',row.buildingArea===null?'':row.buildingArea.toLocaleString()+' sq ft'],['Year built',row.yearBuilt],['Existing tax-record units',row.existingUnits===null?'':row.existingUnits.toLocaleString()],['Last sale',row.saleDate],['Sale price',row.salePrice===null?'':money(row.salePrice)]]));
    parcelPanel.append(note('Tax-record values describe existing property and may lag redevelopment. Proposed residential units remain in the project overview.'));
    const planning=node('section','land-planning');planning.append(node('h3','','City planning context'),note('Checking Atlanta zoning and overlays…'));parcelPanel.append(planning);
    const links=node('div','land-actions');links.append(link('Official property viewer ↗',source.viewer));if(row.propertyCard)links.append(link('Property card ↗',row.propertyCard));if(row.taxCard)links.append(link('Tax card ↗',row.taxCard));
    if(source.name==='DeKalb County')links.append(link('Assessor property record ↗','https://propertyappraisal.dekalbcountyga.gov/datalets/datalet.aspx?mode=profileall&UseSearch=no&pin='+encodeURIComponent(row.id)+'&jur=000'));
    if(window.TracksideHere)links.append(button('What’s happening here?',()=>window.TracksideHere.open({center:latlng,label:row.address||row.id,parcelContext:{group,source,latlng}})));parcelPanel.append(links);const freshness=note('Retrieved '+new Date().toLocaleString()+'. Source update date not supplied.');parcelPanel.append(freshness);
    const raw=rawDetails(row.raw);parcelPanel.append(raw);
    sourceMetadata(source).then(meta=>{if(generation!==profileGeneration)return;raw.replaceWith(rawDetails(row.raw,Object.fromEntries((meta.fields||[]).map(f=>[f.name,f.alias]))));if(meta.editingInfo?.lastEditDate)freshness.textContent+=' Dataset updated '+C.dateLabel(meta.editingInfo.lastEditDate)+'.';});
    await enrichPlanning(planning,latlng,generation);
  }
  async function enrichPlanning(root,latlng,generation){
    if(!latlng){root.replaceChildren(note('Use the official property viewer for additional planning layers.'));return;}
    const extra={geometry:`${latlng.lng},${latlng.lat}`,geometryType:'esriGeometryPoint',inSR:'4326',returnGeometry:'false',spatialRel:'esriSpatialRelIntersects'};
    try{
      const city=await queryFeatures('https://gis.atlantaga.gov/dpcd/rest/services/AdministrativeArea/GeopoliticalArea/MapServer/0',extra,10);
      if(generation!==profileGeneration)return;
      if(!city.features.length){root.replaceChildren(note('Outside City of Atlanta. County zoning is shown above when published; use the official viewer for municipal overlays.'));return;}
      const layers=[['Zoning district',0],['Zoning overlay',1],['Historic district',6],['Future land use / development pattern',8]];
      const results=await Promise.allSettled(layers.map(([,id])=>queryFeatures('https://gis.atlantaga.gov/dpcd/rest/services/LandUsePlanning/LandUsePlanning/MapServer/'+id,extra,15)));
      if(generation!==profileGeneration)return;
      root.replaceChildren(node('h3','','City of Atlanta planning context'));
      results.forEach((r,i)=>{const title=layers[i][0];if(r.status==='rejected'){root.append(note(title+': source unavailable'));return;}const values=r.value.features.map(f=>C.text(C.pick(f.properties||{},['DP_NAME','ZONING','ZONECLASS','ZONE_CLASS','ZONINGCLASS','ZONING_DESC','ZONE','DESCRIPTION','NAME','LANDUSEDES','LANDUSE','LAND_USE','FLU','LU_DESC','DISTRICT','OVERLAY']))).filter(Boolean);root.append(facts([[title,values.length?[...new Set(values)].join('; '):r.value.features.length?'See published fields below':'No intersecting feature']]));r.value.features.forEach(f=>root.append(rawDetails(f.properties||{})));});
      root.append(link('Atlanta property and planning viewer ↗','https://gis.atlantaga.gov/propinfo/'),note('Planning layers are identified at the clicked location. A parcel can cross multiple districts.'));
    }catch{if(generation===profileGeneration)root.replaceChildren(note('Atlanta planning layers are temporarily unavailable. Parcel and county details remain available.'));}
  }
  const infrastructureSources=window.TracksideInfrastructureSources;
  let infrastructureRows=[],infrastructureLoad=null,loadedAt=null,lastScreened=[],lastUnlocated=[],lastPotential=[],sourceResults=[],reconciliation={matchedArcCount:0,possibleArcCount:0,newArcCount:0};
  const sourceSnapshots=new Map();
  const recovery=window.TracksideInfrastructureCache;
  let lastAttempt=0,refreshError='';
  function coverageWarning(){
    const sources=recovery?.warning(sourceResults)||(sourceResults.some(r=>!r.ok||r.truncated)?'Some infrastructure sources are incomplete.':'');
    return [refreshError,sources,manualDateError,publicationError,activityError,activityStale.length?"Some reviewed work limits need a new alignment check.":""].filter(Boolean).join(' ');
  }
  async function savedFulton(){
    const copy=await fetchJson('trackside-fulton-snapshot.json?v=20261218');
    return recovery.fultonCopy(copy,C.joinFulton);
  }
  let approvedSegments=[],previewSegments=null,impactRows=[],activityError='',activityStale=[],activityDay;
  let baseInfrastructureRows=[],manualDates=new Map(),manualDateError="",manualDateVersion=0;
  const distanceCache=new Map();let routeGeometrySignature='';
  const layerSection=node('section','map-layer-section');
  layerSection.innerHTML='<div class="map-layer-section-title">Infrastructure</div><label class="map-layer-option"><span class="map-layer-copy"><strong>Public infrastructure projects</strong><small id="infrastructureLayerHelp">Four-jurisdiction coverage · roads, paths, sidewalks and utilities</small></span><input id="layerInfrastructure" type="checkbox" /></label><button type="button" class="land-button land-wide" id="browseInfrastructure">Browse & coordinate</button>';
  $('mapLayersPanel').append(layerSection);
  const layerInput=$('layerInfrastructure'),layerHelp=$('infrastructureLayerHelp');
  layerInput.autocomplete='off';
  let infrastructureShownForTool=false;
  function setInfrastructureVisible(visible,{temporary=false}={}){
    infrastructureShownForTool=visible&&temporary;
    layerInput.checked=visible;permitOption.hidden=!visible;
    if(visible){
      if(!map.hasLayer(infraLayer))infraLayer.addTo(map);
      void loadInfrastructure();
      screenInfrastructure();
    }else{
      map.removeLayer(infraLayer);
      infraHighlight.clearLayers();
      renderInfrastructureMap();
    }
    updateMapLayersCount();
  }
  const shell=aside.closest('.shell');
  const permitToggle=node('input');
  permitToggle.type='checkbox';permitToggle.id='layerUtilityPermits';permitToggle.checked=true;
  const permitOption=node('label','map-layer-option');
  const permitCopy=node('span','map-layer-copy');
  permitCopy.append(node('strong','','Include Atlanta utility and traffic permits'),node('small','','Current and upcoming work windows'));
  permitOption.append(permitCopy,permitToggle);permitOption.hidden=true;
  layerInput.closest('label').after(permitOption);
  permitToggle.addEventListener('change',()=>{
    if(!permitToggle.checked){
      if(D.permitCategory($('infraCategory').value))$('infraCategory').value='';
      if(D.permitKinds[$('infraProgram').value])$('infraProgram').value='';
      if(scheduleFilter.value.startsWith('permit-'))scheduleFilter.value='';
    }
    applyInfrastructureFilters();
  });
  const infrastructureToolObserver=new MutationObserver(()=>{
    if(infrastructureShownForTool&&(infraPanel.hidden||!shell.classList.contains('detail-open'))){
      setInfrastructureVisible(false);
    }
  });
  infrastructureToolObserver.observe(shell,{attributes:true,attributeFilter:['class']});
  infrastructureToolObserver.observe(infraPanel,{attributes:true,attributeFilter:['hidden']});
  layerInput.addEventListener('change',()=>setInfrastructureVisible(layerInput.checked));
  $('browseInfrastructure').addEventListener('click',browseInfrastructure);
  function safeSourceLink(text,url){const safe=C.http(url),element=node(safe?'a':'span','land-link',safe?text:'Source link unavailable');if(safe){element.href=safe;element.target='_blank';element.rel='noopener noreferrer';}return element;}
  function browseInfrastructure(){
    setPage('explore');
    document.querySelector('[data-view="map"]')?.click();
    showInfrastructure();
    $('mapLayersPanel').hidden=true;
    $('mapLayersButton').setAttribute('aria-expanded','false');
  }
  const originalCount=updateMapLayersCount;updateMapLayersCount=function(){originalCount();if(layerInput.checked){const count=$('mapLayersCount');count.textContent=String((Number(count.textContent)||0)+1);}};
  infraPanel.innerHTML='<div class="eyebrow">Infrastructure coordination</div><h2 id="infraProfileHeading">Public infrastructure</h2><div id="infraSearchTools" class="infra-search-tools"></div><details class="infra-options" id="infraOptions"><summary id="infraOptionsSummary">Filters & comparison dates</summary><div class="land-controls"><label class="land-field">MARTA route / alignment<select id="infraRoute"><option value="">All loaded projects</option></select></label><label class="land-field">Distance from alignment<select id="infraDistance"><option value="30.48">100 feet</option><option value="76.2" selected>250 feet</option><option value="152.4">500 feet</option><option value="402.336">¼ mile</option><option value="804.672">½ mile</option></select></label><div class="land-control-row"><label class="land-field">Jurisdiction<select id="infraJurisdiction"><option value="">All four</option><option>Atlanta</option><option>DeKalb</option><option>Fulton</option><option>Clayton</option></select></label><label class="land-field">Project type<select id="infraCategory"><option value="">All types</option></select></label></div><label class="land-field">Municipality<select id="infraMunicipality"><option value="">All / not published</option></select></label><label class="land-field">Source / program<select id="infraProgram"><option value="">All connected sources</option></select></label><fieldset class="land-window"><legend>Your comparison window</legend><label class="land-field">Start<input type="date" id="infraStart" /></label><label class="land-field">Finish<input type="date" id="infraFinish" /></label><p>Enter the MARTA construction phase or study dates you want to compare. These dates are for this browser session.</p></fieldset><label class="land-check"><input id="infraIncludeComplete" type="checkbox" /> Include completed / closeout projects</label><label class="land-check"><input id="infraIncludeLongRange" type="checkbox" /> Include ARC long-range projects</label><label class="land-check"><input id="infraIncludePossible" type="checkbox" /> Include possible duplicates in map and totals</label><label class="land-check"><input id="infraOverlapOnly" type="checkbox" /> Overlaps + unknown schedules only</label></div></details><p class="land-message" id="infraMessage" role="status"></p><details class="infra-options" id="infraBreakdown"><summary>Schedule breakdown</summary><div class="land-stats" id="infraStats"></div><p class="land-note" id="infraRecordDetails"></p></details><div class="land-actions"><button type="button" class="land-button" id="infraRefresh" aria-label="Refresh sources" title="Refresh sources">Refresh</button><button type="button" class="land-button" id="infraExport" aria-label="Export comparison CSV" title="Export comparison CSV">Export CSV</button><button type="button" class="land-button" id="infraExportShapefile" aria-haspopup="dialog" disabled>Shapefile ZIP</button></div><div id="infrastructureList" class="land-project-list"></div><details class="land-raw" id="infraDuplicates"><summary id="infraDuplicatesSummary">Possible duplicate projects</summary><p class="land-note">Name/location similarities and ambiguous identifiers are not automatic merges. These candidates match your current filters but stay out of map totals unless explicitly included above. Compare both sources; related phases can be distinct projects.</p><button type="button" class="land-button" id="infraExportDuplicates">Export duplicate candidates</button><div id="infraDuplicatesList" class="land-project-list"></div></details><details class="land-raw" id="infraUnlocated"><summary id="infraUnlocatedSummary">Unmapped / area-wide records</summary><p class="land-note">Not plotted or counted in route proximity totals. These records may still need agency coordination. Jurisdiction, municipality, type and source filters apply; route and date-overlap filters do not.</p><button type="button" class="land-button" id="infraExportUnlocated">Export unmapped CSV</button><div id="infraUnlocatedList" class="land-project-list"></div></details><details class="land-raw"><summary>Sources & coverage</summary><p class="land-subtitle">Local, GDOT and ARC projects · MARTA’s four jurisdictions</p><div class="land-banner">ARC projects are limited to Atlanta, Fulton, DeKalb and Clayton, including cross-county projects touching them. Programmed does not mean under construction. Long-range plans, completed work and possible duplicates are optional. ART, BRT and LRT routes are shown only from route shapefiles uploaded to the tracker; imported rapid-transit alignments are excluded.</div><p class="land-note">Proximity and schedule matches identify potential coordination needs. Line geometry is not a construction footprint. Project dates and anticipated construction dates are labeled separately. ARC planning areas use dashed outlines.</p><div id="infraCoverage"></div></details>';
  const scheduleFilter=node('select');scheduleFilter.id='infraScheduleFilter';scheduleFilter.setAttribute('aria-label','Construction dates');
  for(const [value,label]of [['','All schedules'],...Object.entries(D.outlookLabels),...Object.entries(D.dateLabels),['missing','Any date missing'],['start','Missing start'],['finish','Missing finish'],['manual','Saved manual dates'],['changed','Agency dates changed']])scheduleFilter.add(new Option(label,value));
  const sourceNotice=node('div','infra-source-notice'),sourceCount=node('strong'),sourceInfo=node('span');
  const retrySources=button('Retry sources',()=>$('infraRefresh').click());
  sourceNotice.id='infraSourceNotice';
  sourceNotice.hidden=true;
  sourceNotice.setAttribute('role','status');
  sourceNotice.append(sourceCount,retrySources,sourceInfo);
  $('infraProfileHeading').after(sourceNotice);
  function updateSourceNotice(){
    const warning=coverageWarning();
    sourceNotice.hidden=!warning;
    sourceCount.textContent=loadedAt?lastScreened.length.toLocaleString()+' mapped · limited coverage':'Sources unavailable';
    sourceInfo.textContent=warning;
    retrySources.disabled=!!infrastructureLoad;
    retrySources.textContent=infrastructureLoad?'Retrying…':'Retry sources';
  }
  const scheduleField=node('label','land-field','Construction dates');
  scheduleField.append(scheduleFilter);
  const infrastructureSearch=node('input');
  infrastructureSearch.type='search';
  infrastructureSearch.maxLength=160;
  infrastructureSearch.id='infraProjectSearch';
  infrastructureSearch.placeholder='Project name, street, or project ID';
  const searchField=node('label','land-field','Find infrastructure');
  searchField.append(infrastructureSearch);
  const clearInfrastructureFiltersButton=button('Clear filters',()=>{
    resetInfrastructureFilters();
    infrastructureSearch.focus();
  });
  clearInfrastructureFiltersButton.id='infraClearFilters';
  $('infraSearchTools').append(searchField,clearInfrastructureFiltersButton,scheduleField);
  const infrastructureReview=$('adminInfrastructureReview');
  if(infrastructureReview){
    infrastructureReview.append(button('Find projects with missing construction dates',()=>{
      if(!supabaseAdmin||pendingInviteActivation)return;
      closeAuthModal();
      clearInfrastructureDetail();
      scheduleFilter.value='missing';
      browseInfrastructure();
      scheduleFilter.focus();
    }));
  }
  Object.keys(colors).forEach(cat=>$('infraCategory').add(new Option(cat,cat)));
  function refreshRouteChoices(){const select=$('infraRoute'),previous=select.value;select.replaceChildren(new Option('All loaded projects',''));for(const r of railLines)select.add(new Option(r.name+' · MARTA rail','rail:'+r.name));for(const r of brtArtRoutes)select.add(new Option(r.name+' · '+transitDisplayMode(r),'rapid:'+r.name));if([...select.options].some(o=>o.value===previous))select.value=previous;}
  function referenceGeometry(){const value=$('infraRoute').value;if(!value)return null;const rail=value.startsWith('rail:');const name=value.slice(rail?5:6);const route=(rail?railLines:brtArtRoutes).find(r=>r.name===name);if(!route)return null;const lines=routePointParts(route).map(line=>line.map(p=>[p[1],p[0]]));const signature=value+'|'+JSON.stringify(lines);if(signature!==routeGeometrySignature){routeGeometrySignature=signature;distanceCache.clear();}return {type:'MultiLineString',coordinates:lines};}
  function showInfrastructure({shared=false}={}){
    profileGeneration++;
    parcelHighlight.clearLayers();
    openProfile(infraPanel);
    // Shared views already restored their screening alignment.
    if(!shared){
      refreshRouteChoices();
      const c=selectedCorridor();
      if(c){
        const key=(c.kind==='rail'?'rail:':'rapid:')+c.name;
        if([...$('infraRoute').options].some(o=>o.value===key))$('infraRoute').value=key;
      }
    }
    // A restored checkbox can be checked without its Leaflet group. Only
    // preserve a layer on exit when it was actually on before this tool.
    const temporary=shared||infrastructureShownForTool||!map.hasLayer(infraLayer);
    setInfrastructureVisible(true,{temporary});
  }
  function bbox(geometry){let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;function walk(c){if(!Array.isArray(c))return;if(typeof c[0]==='number'){minX=Math.min(minX,c[0]);minY=Math.min(minY,c[1]);maxX=Math.max(maxX,c[0]);maxY=Math.max(maxY,c[1]);}else c.forEach(walk);}if(geometry?.type==='GeometryCollection')geometry.geometries.forEach(g=>{const b=bbox(g);minX=Math.min(minX,b[0]);minY=Math.min(minY,b[1]);maxX=Math.max(maxX,b[2]);maxY=Math.max(maxY,b[3]);});else walk(geometry?.coordinates);return [minX,minY,maxX,maxY];}
  function distanceToRoute(row,reference){const key=$('infraRoute').value+'|'+row.id;if(distanceCache.has(key))return distanceCache.get(key);const a=bbox(reference),b=bbox(row.geometry),margin=805/90000;if(a[0]-margin>b[2]||a[2]+margin<b[0]||a[1]-margin>b[3]||a[3]+margin<b[1])return Infinity;const value=C.geometryDistance(row.geometry,reference);distanceCache.set(key,value);return value;}
  function mergeInfrastructure(rows){const byId=new Map(),gdot=[],today=new Date(D.atlantaDay()).toISOString().slice(0,10);for(const row of rows){if(row.source.kind==='gdot'){gdot.push(C.applyGdotSchedule(row,window.TracksideGdotSchedules?.projects[row.sourceId],today));continue;}const key=row.source.group+':'+row.sourceId;const old=byId.get(key);if(!old){row.id=key;byId.set(key,row);}else if(row.geometry){if(row.source.kind==='sandy'){
        (old.relatedSources??=[]).push(row);
        if(D.segmentsDisagree(old,row))old.segmentConflict=true;
        if(row.geometry.type==='Point'&&old.source.id==='sandy-lines')continue;
      }if(D.segmentsDisagree(old,row))old.segmentConflict=true;const parts=old.geometry?.type==='GeometryCollection'?old.geometry.geometries:[old.geometry];old.geometry={type:'GeometryCollection',geometries:[...parts.filter(Boolean),row.geometry]};}}return [...byId.values(),...gdot];}
  async function querySocrata(url,maximum=6000){
    const records=[];let offset=0;
    while(records.length<maximum){
      const limit=Math.min(1000,maximum-records.length),u=new URL(url);
      u.search=new URLSearchParams({'$limit':String(limit),'$offset':String(offset),'$order':':id'});
      const rows=await fetchJson(u.href);if(!Array.isArray(rows))throw new Error('Source did not return a public project inventory');
      records.push(...rows);offset+=rows.length;if(rows.length<limit)return {records,truncated:false};
    }
    return {records,truncated:true};
  }
  async function readReviewedAtlanta(){
    if(!window.TracksideAtlantaReviewed)await new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src=new URL('trackside-atlanta-reviewed.js',document.baseURI).href;
      script.onload=()=>{script.remove();resolve();};
      script.onerror=()=>{script.remove();reject(new Error('Reviewed Atlanta snapshot could not load.'));};
      document.head.append(script);
    });
    const snapshot=window.TracksideAtlantaReviewed;
    if(!Array.isArray(snapshot?.features)||!snapshot.features.length)throw new Error('Reviewed Atlanta snapshot is unavailable.');
    const pages=window.TracksideAtlantaProjectSchedules;
    const pageNotes=pages?.checkedAt?['Atlanta DOT project pages checked '+new Date(pages.checkedAt).toLocaleDateString()+'. Matched pages supply construction dates and phase where published.']:[];
    return {features:snapshot.features,truncated:false,sourceUpdated:snapshot.sourceUpdated,notes:[
      'Reviewed GIS snapshot · '+new Date(snapshot.reviewedAt||snapshot.checkedAt).toLocaleDateString()+'. Incoming GIS changes are checked separately. Reload the tracker after applying a reviewed update.',...pageNotes
    ]};
  }
  async function readInfrastructureSource(source){
    if(source.kind==='atlanta')return readReviewedAtlanta();
    if(['utility-permit','traffic-permit'].includes(source.kind)){
      const result=await queryFeatures(source.url,{where:source.where,outFields:source.outFields});
      if(result.truncated)throw Error('Atlanta returned an incomplete permit inventory.');
      const {features,invalid,expired,conflicts}=C.permitInventory(result.features,source,D.atlantaDay());
      if(!features.length&&(invalid||conflicts))throw Error('No usable permit records. Verify Atlanta’s feed.');
      return {features,truncated:!!(invalid||conflicts),notes:[
        features.length+' permits from '+result.features.length+' segments. '+expired+' expired segments, '+invalid+' invalid segments and '+conflicts+' inconsistent permits excluded.',
        'Windows are permit dates. Check actual work and closures with the issuing agency.'
      ]};
    }
    if(source.kind!=='fulton'){
      const [result,meta]=await Promise.all([queryFeatures(source.url,{where:source.where||'1=1',outFields:source.outFields||'*'},6000),sourceMetadata(source)]);
      if(source.kind==='gdot'){
        if(result.truncated||!result.features.length)throw Error('GDOT returned an incomplete project inventory.');
        const features=result.features.filter(feature=>C.infrastructure(feature,source)?.geometry);
        if(!features.length)throw Error('No usable GDOT project alignments returned.');
        return {...result,features,sourceUpdated:features.reduce((latest,f)=>Math.max(latest,Number(f.properties.LOAD_DT)||0),0)};
      }
      const features=source.kind==='arc'?result.features.filter(f=>C.arcJurisdictions(f.properties||{}).length):result.features;
      return {...result,features,sourceUpdated:meta.editingInfo?.lastEditDate,notes:source.kind==='arc'?['Client-side jurisdiction validation applied. ARC year/status fields are not converted to construction dates.']:[]};
    }
    const [records,locations,metadata,locationMetadata]=await Promise.allSettled([
      querySocrata(source.url),querySocrata(source.locationsUrl),fetchJson(source.metadataUrl),fetchJson(source.locationMetadataUrl)
    ]);
    if(records.status==='rejected')throw records.reason;
    if(locations.status==='rejected')throw locations.reason;
    const locationRows=locations.value.records;
    const features=C.joinFulton(records.value.records,locationRows);
    const geometryDate=locationMetadata.status==='fulfilled'?locationMetadata.value.rowsUpdatedAt*1000:null;
    if(geometryDate)for(const feature of features)if(!feature.properties._location_updated_at)feature.properties._location_updated_at=new Date(geometryDate).toISOString();
    const notes=[];
    notes.push(features.filter(f=>!f.geometry).length+' records excluded from proximity totals (unmapped / area-wide).');
    return {features,truncated:records.value.truncated||(locations.status==='fulfilled'&&locations.value.truncated),sourceUpdated:metadata.status==='fulfilled'?metadata.value.rowsUpdatedAt*1000:null,geometryUpdated:geometryDate,notes};
  }
  function refreshInventoryChoices(){
    for(const [id,values,label]of [['infraMunicipality',[...new Set(infrastructureRows.flatMap(rowMunicipalities))].sort(),'All / not published'],['infraProgram',infrastructureSources.map(s=>s.id).concat(localProjects.length||publishedProjects.length||$('infraProgram').value==='discovered'?['discovered']:[]),'All connected sources']]){
      const select=$(id),previous=select.value;select.replaceChildren(new Option(label,''));
      for(const value of values)select.add(new Option(id==='infraProgram'?(infrastructureSources.find(s=>s.id===value)?.name||(localProjects.length&&!publishedProjects.length?'Reviewed discoveries · admin':'Published by Tracker admins')):value,value));
      if([...select.options].some(o=>o.value===previous))select.value=previous;
    }
  }
  async function loadInfrastructure(force=false){
    if(infrastructureLoad)return infrastructureLoad;
    const retryDue=!!coverageWarning()&&Date.now()-lastAttempt>300000;
    if(loadedAt&&!force&&!retryDue&&D.atlantaDay(lastAttempt)===D.atlantaDay())return refreshPublished();
    lastAttempt=Date.now();
    if(force)for(const source of infrastructureSources)metadataCache.delete(source.url);
    layerHelp.textContent='Loading official infrastructure sources…';$('infraMessage').textContent='Loading official infrastructure sources…';$('infraRefresh').disabled=true;
    const health=window.TracksideDataStatus,tickets=infrastructureSources.map(s=>health?.begin('infra:'+s.id));
    infrastructureLoad=(async()=>{
      const version=manualDateVersion;
      const [results,[dates]]=await Promise.all([
        // This feed only contains snapshots explicitly released by an administrator.
        Promise.allSettled(infrastructureSources.map(s=>recovery?recovery.retrieve(s,readInfrastructureSource):readInfrastructureSource(s))),
        Promise.allSettled([Promise.resolve().then(()=>api?.enabled?api.listInfrastructureDates():[])]),refreshPublished(true)
      ]),at=new Date().toISOString();
      if(version===manualDateVersion){
        if(dates.status==="fulfilled"){manualDates=new Map(dates.value.map(row=>[row.infrastructure_id,row]));manualDateError="";}
        else manualDateError="Saved construction dates could not refresh. "+(manualDates.size?"Showing previously loaded dates.":"Showing agency dates.");
      }
      if(recovery)await recovery.prepare(infrastructureSources,results,sourceSnapshots,at,savedFulton);
      const states=window.TracksideDataStatusCore.retainSources(infrastructureSources,results,sourceSnapshots,at);
      sourceResults=states.map((r,i)=>{const v=r.value;if(r.ok)health?.success(tickets[i],{count:v.features.length,partial:v.truncated,sourceUpdated:v.sourceUpdated,geometryUpdated:v.geometryUpdated});else health?.failure(tickets[i],{retained:r.cached,savedAt:r.lastSuccess});return{source:r.source,ok:r.ok,cached:r.cached,checkedAt:at,lastSuccess:r.lastSuccess,count:v?.features.length||0,truncated:!!v?.truncated,error:r.error||'',sourceUpdated:v?.sourceUpdated||null,geometryUpdated:v?.geometryUpdated||null,notes:v?.notes||[]};});
      const rows=[],today=D.atlantaDay();for(const result of states){if(!result.value)continue;const source=result.source;for(const feature of result.value.features){const agencyRow=C.infrastructure(feature,source);if(!agencyRow||agencyRow.permit&&C.dateRange(agencyRow.finish).last<today)continue;const row=source.kind==='atlanta'?C.applyAtlantaProjectPage(agencyRow,window.TracksideAtlantaProjectSchedules?.projects[agencyRow.sourceId]):agencyRow;if(!row.geometry&&source.kind!=='fulton')continue;if(source.kind==='splost'&&!/resurfac|transportation|beautification|patch|greenway|trail|sidewalk|bikeway|bridge|drainage|intersection|pedestrian|safety|streetscape|utilities/i.test(row.kind))continue;rows.push(row);}}
      reconciliation=C.reconcileInfrastructure(mergeInfrastructure(rows));baseInfrastructureRows=reconciliation.rows;applyManualDates();for(const result of sourceResults)result.excludedRapidTransitCount=reconciliation.excludedRapidTransitRows.filter(r=>r.source.id===result.source.id).length;
      const times=sourceResults.map(r=>Date.parse(r.lastSuccess)).filter(Number.isFinite);loadedAt=times.length?new Date(Math.max(...times)):null;
      refreshError='';
      distanceCache.clear();refreshInventoryChoices();renderCoverage();screenInfrastructure();notifyInfrastructureLoaded();
    })().catch(()=>{
      for(const ticket of tickets)if(ticket)health?.failure(ticket);
      refreshError='Infrastructure could not refresh. Previously displayed data may remain.';
      $('infraMessage').textContent=refreshError+' Retry the sources.';
      layerHelp.textContent='Sources unavailable · use Browse & coordinate to retry';
    }).finally(()=>{infrastructureLoad=null;$('infraRefresh').disabled=false;updateSourceNotice();notifyMapLayer();});
    updateSourceNotice();
    notifyMapLayer();
    return infrastructureLoad;
  }
  let localProjects=[],publishedProjects=[],publicationRequest=null,publicationTime=0,publicationGeneration=0,publicationError='';
  // Keep this feed separate from agency caches. A withdrawn snapshot must not be
  // restored by a fallback file or by an older request still in flight.
  function setPublished(projects,error='',initial=false){
    const rows=projects.map(window.TracksideActivity.publishedProject);
    ++publicationGeneration;
    publicationTime=Date.now();
    const changed=publicationError!==error||rows.length!==publishedProjects.length||
      rows.some((row,i)=>row.id!==publishedProjects[i].id||row.updated!==publishedProjects[i].updated);
    publishedProjects=rows;
    publicationError=error;
    if(!changed||initial||!loadedAt)return;
    if(selectedInfrastructureId?.startsWith('discovered:'))clearInfrastructureDetail();
    applyManualDates();refreshInventoryChoices();distanceCache.clear();screenInfrastructure();notifyInfrastructureLoaded();
  }
  let segmentGeneration=0;
  function setPublishedActivity(items,error='',initial=false){
    ++segmentGeneration;
    const changed=activityError!==error||JSON.stringify(items)!==JSON.stringify(approvedSegments);
    approvedSegments=items;
    activityError=error;
    if(!changed||initial||!loadedAt)return;
    const selected=infrastructureRows.find(r=>r.id===selectedInfrastructureId);
    if(selected?.activities||items.some(i=>i.infrastructure_id===selected?.id||i.infrastructure_id===selected?.gdotId))clearInfrastructureDetail();
    applyManualDates();screenInfrastructure();notifyInfrastructureLoaded();
  }
  function refreshPublished(initial=false){
    if(!api?.publishedInfrastructure||!window.TracksideActivity?.publishedProject)return;
    if(publicationRequest)return publicationRequest;
    if(!initial&&Date.now()-publicationTime<60000)return;
    const generation=publicationGeneration,segment=segmentGeneration;
    publicationRequest=Promise.allSettled([api.publishedInfrastructure(),api.publishedActivity()]).then(([projects,work])=>{
      if(generation===publicationGeneration)setPublished(projects.value||[],
        projects.status==='fulfilled'?'':'Admin-published projects unavailable. Refresh to retry.',initial);
      if(segment===segmentGeneration)setPublishedActivity(work.value||[],
        work.status==='fulfilled'?'':'Published segments unavailable. Showing project records only.',initial);
    }).finally(()=>{publicationRequest=null;});
    return publicationRequest;
  }
  function setDiscoveries(items){
    if(!localProjects.length&&!items.length)return;
    if(selectedInfrastructureId?.startsWith('discovered:'))clearInfrastructureDetail();
    localProjects=items.filter(i=>i.state==='approved'&&!i.stale&&i.review?.geometry).map(item=>{
      const d=item.review,id='discovered:'+item.id;
      const source={id:'discovered',name:'Reviewed discoveries · admin',kind:'discovered',viewer:d.url,url:d.url};
      return {localDiscovery:true,id,source,sourceId:item.id.slice(0,12),raw:{},geometry:d.geometry,
        geometryBasis:d.geometry.type==='Point'?'Reviewed location':'Reviewed alignment',
        locationNote:'Admin review · recheck by '+d.recheck,name:item.name,agency:item.agency,jurisdiction:item.jurisdiction,
        municipality:item.feed==='walk'||item.feed==='projects'||item.feed==='brook'?'Brookhaven':item.jurisdiction==='Atlanta'?'Atlanta':'',
        program:'Infrastructure discovery',category:d.category,kind:d.category,complete:false,sourceStatus:'Review confirmed location only',
        description:item.basis,limits:d.limits,start:d.start||null,finish:d.finish||null,updated:d.reviewed,
        scheduleType:'Estimated work window',date_certainty:'estimated',recheck:d.recheck};
    });
    if(loadedAt){applyManualDates();refreshInventoryChoices();distanceCache.clear();screenInfrastructure();notifyInfrastructureLoaded();}
  }
  function applyManualDates(){
    const rows=baseInfrastructureRows.map(row=>D.apply(row,manualDates.get(row.id)||manualDates.get(row.gdotId)));
    activityDay=D.atlantaDay();
    rows.push(...publishedProjects);
    for(const r of localProjects)if(!publishedProjects.some(p=>p.id===r.id)&&r.recheck>new Date(activityDay).toISOString().slice(0,10))rows.push(r);
    const result=window.TracksideActivity?.attach(rows,previewSegments??approvedSegments);
    infrastructureRows=result?.mapped||rows;
    impactRows=result?.impacts||rows;
    activityStale=result?.stale||[];
  }
  function setActivityPreview(items){
    if(items===null&&previewSegments===null)return;
    if(!items&&selectedInfrastructureId&&infrastructureRows.some(r=>r.id===selectedInfrastructureId&&r.activities))clearInfrastructureDetail();
    previewSegments=items;
    if(!loadedAt)return;
    applyManualDates();
    screenInfrastructure();
    notifyInfrastructureLoaded();
  }
  function expireSegments(){
    if(!document.hidden&&loadedAt&&(approvedSegments.length||previewSegments?.length)&&activityDay!==D.atlantaDay()){
      clearInfrastructureDetail();applyManualDates();screenInfrastructure();notifyInfrastructureLoaded();
    }
  }
  if(window.TracksideActivity){
    document.addEventListener('visibilitychange',()=>{
      if(!document.hidden&&loadedAt&&!infrastructureLoad)void refreshPublished();
      expireSegments();
    });
    window.setInterval?.(expireSegments,60000);
  }
  function notifyInfrastructureLoaded(){
    window.dispatchEvent(new CustomEvent('trackside:infrastructure-loaded'));
  }
  function refreshAfterDateEdit(row,reviewPanel){
    applyManualDates();
    screenInfrastructure();
    if(selectedInfrastructureId===row.id&&!infraPanel.hidden){
      const updated=infrastructureRows.find(project=>project.id===row.id);
      if(updated)focusInfrastructure(updated,{fit:false,reviewPanel});
    }
    notifyInfrastructureLoaded();
  }
  async function infrastructureDateContext(id){
    const [,saved]=await Promise.all([loadInfrastructure(),api.getInfrastructureDates(id)]);
    const project=baseInfrastructureRows.find(p=>p.id===id||p.gdotId===id);
    if(!project||!D.eligible(project))throw Error('The matching project profile is unavailable.');
    // Review evidence is keyed by source. Keep one saved schedule per linked project.
    const otherKey=project.id===id?project.gdotId:project.id;
    if(otherKey&&manualDates.has(otherKey))throw Error('This project already has a linked review. Edit its schedule in Public infrastructure to avoid conflicting changes.');
    const agency=project.id===id?project:{...project,id};
    return {agency,profile:D.apply(agency,saved)};
  }
  function syncInfrastructureDates(stored,reviewPanel){
    manualDates.set(stored.infrastructure_id,stored);
    manualDateVersion++;
    const project=baseInfrastructureRows.find(p=>p.gdotId===stored.infrastructure_id);
    refreshAfterDateEdit(project||{id:stored.infrastructure_id},reviewPanel?.isConnected ? reviewPanel : null);
  }
  function renderDateHistory(editor,row){
    const history=node('details','land-raw'),summary=node('summary','','Reviewed phase and date history');
    const content=node('div'),status=note(''),list=node('div','land-project-list');
    status.setAttribute('role','status');
    const more=button('Load older entries',()=>void load());
    more.hidden=true;
    content.append(status,list,more);history.append(summary,content);editor.append(history);
    let offset=0,loading=false,loaded=false;
    history.addEventListener('toggle',()=>{if(history.open&&!loaded)void load();});
    async function load(){
      if(loading||!supabaseAdmin||pendingInviteActivation)return;
      loading=more.disabled=true;status.textContent='Loading date history…';
      try{
        const entries=await api.listInfrastructureDateHistory(row.reviewedInfrastructure?.infrastructure_id||row.id,offset);
        if(!supabaseAdmin||pendingInviteActivation||!history.isConnected)return;
        for(const entry of entries){
          const titles={baseline:'Recorded baseline',added:'Review added',changed:'Review changed',removed:'Review removed'};
          const card=node('article','land-project');
          card.append(node('strong','',titles[entry.action]||'Date change'),note(new Date(entry.recorded_at).toLocaleString()));
          for(const [label,record] of [['Before',entry.before_record],['After',entry.after_record]]){
            if(!record)continue;
            const values=['start','finish'].map(endpoint=>{
              const value=record['construction_'+endpoint],certainty=D.certainty[record[endpoint+'_certainty']];
              return value?C.dateLabel(value)+(certainty?' ('+certainty.toLowerCase()+')':''):'Agency date if available';
            });
            card.append(note(label+' · '+values.join(' → ')));
            if(record.reviewed_phase)card.append(note(label+' phase · '+record.reviewed_phase));
            if(C.http(record.phase_source_url))card.append(link(label+' phase source ↗',record.phase_source_url));
            if((record.construction_start||record.construction_finish)&&C.http(record.source_url))card.append(link(label+' schedule source ↗',record.source_url));
          }
          list.append(card);
        }
        offset+=entries.length;loaded=true;more.hidden=entries.length<20;
        status.textContent=offset?'':'No reviewed phase or date history for this project.';
      }catch(error){status.textContent='Could not load date history. '+error.message;}
      finally{loading=more.disabled=false;}
    }
  }
  function renderManualDates(detail,row){
    if(row.manualSchedule){
      const block=node('section','land-arc-reference');
      block.append(node('h3','','Agency schedule'),facts([
        ['Schedule basis',row.agencySchedule.label],
        ['Agency start',C.dateLabel(row.agencySchedule.start)],
        ['Agency finish',C.dateLabel(row.agencySchedule.finish)]
      ]));
      if(D.agencyChanged(row))block.append(note('Agency dates changed since the manual entry was saved. Recheck both sources.'));
      detail.append(block);
    }
    if(!api?.enabled||!D.eligible(row))return;
    const editor=node('details','land-raw');
    editor.className+=' infrastructure-date-editor';
    editor.hidden=!supabaseAdmin||pendingInviteActivation;
    editor.append(node('summary','','Edit construction dates'));
    detail.append(editor);
    const form=node('form','land-controls');
    form.append(note('Enter YYYY, YYYY-MM, or YYYY-MM-DD. A blank field uses the agency date when the feed identifies it as construction. Saved dates and their source appear on the map and coordination tools.'));
    const saved=row.manualSchedule,baseline=row.reviewedInfrastructure;
    for(const [key,label] of [['start','Construction start'],['finish','Construction finish']]){
      const group=node('div','land-control-row');
      const dateField=node('label','land-field',label),date=node('input');
      date.type='text';date.placeholder='YYYY, YYYY-MM, or YYYY-MM-DD';
      date.name='construction_'+key;date.maxLength=10;date.value=saved?.[date.name]||'';
      dateField.append(date);
      const certaintyField=node('label','land-field',key==='start'?'Start certainty':'Finish certainty'),select=node('select');
      select.name=key+'_certainty';
      for(const [value,text] of Object.entries(D.certainty))select.add(new Option(text,value));
      select.value=saved?.[select.name]||'estimated';certaintyField.append(select);
      group.append(dateField,certaintyField);form.append(group);
    }
    const sourceField=node('label','land-field','Direct supporting source URL'),source=node('input');
    source.type='url';source.required=true;source.maxLength=2000;source.name='source_url';source.value=saved?.source_url||'';
    sourceField.append(source);form.append(sourceField);
    const status=node('p','land-message',manualDateError);status.setAttribute('role','status');
    const save=node('button','land-button','Save construction dates');save.type='submit';
    const actions=node('div','land-actions');
    const remove=button('Remove manual dates',()=>{
      if(window.confirm('Remove the manual dates for '+row.name+' and use the agency schedule again?'))void submit(true);
    });
    actions.append(save);if(saved)actions.append(remove);
    form.append(actions,status);
    editor.append(form);
    renderDateHistory(editor,row);
    let saving=false;
    form.addEventListener('submit',event=>{event.preventDefault();void submit(false);});
    async function submit(removing){
      if(saving||!supabaseAdmin||pendingInviteActivation||manualDateError)return;
      saving=save.disabled=remove.disabled=true;
      status.textContent='Saving construction dates…';
      try{
        if(removing){
          const key=baseline?.infrastructure_id||row.id;
          const remaining=await api.removeInfrastructureDates(key,baseline);
          if(remaining)manualDates.set(key,remaining);
          else manualDates.delete(key);
        }else{
          const currentAgency=baseInfrastructureRows.find(project=>project.id===row.id);
          if(!currentAgency)throw Error('The source project is unavailable. Refresh sources before saving.');
          const record=D.validate(Object.fromEntries(new FormData(form)),{...currentAgency,id:baseline?.infrastructure_id||row.id});
          const stored=await api.saveInfrastructureDates(record,baseline);
          syncInfrastructureDates(stored);
        }
        if(removing){manualDateVersion++;refreshAfterDateEdit(row);}
        if(selectedInfrastructureId===row.id&&!infraPanel.hidden){
          const updatedEditor=detail.querySelector('.infrastructure-date-editor');
          if(updatedEditor&&!updatedEditor.hidden){
            updatedEditor.open=true;
            updatedEditor.querySelector('[role=status]').textContent=removing?'Manual dates removed. Screening uses the agency schedule.':'Dates saved and screening updated.';
          }
        }
      }catch(error){status.textContent='Could not save construction dates. '+error.message;}
      finally{saving=false;save.disabled=remove.disabled=Boolean(manualDateError);}
    }
    save.disabled=remove.disabled=Boolean(manualDateError);
  }
  new MutationObserver(()=>{
    const editor=$('infraSelectedProject')?.querySelector('.infrastructure-date-editor');
    if(!editor)return;
    if(!supabaseAdmin||pendingInviteActivation){
      editor.hidden=true;
      editor.querySelectorAll('details').forEach(history=>history.remove());
    }else{
      editor.hidden=false;
      const row=infrastructureRows.find(project=>project.id===selectedInfrastructureId);
      if(row&&!editor.querySelector('details'))renderDateHistory(editor,row);
    }
  }).observe($('adminButton'),{attributeFilter:['class']});

  function renderCoverage(){
    const root=$('infraCoverage');root.replaceChildren();
    for(const r of sourceResults){
      const item=node('div','land-source');item.append(link(r.source.name+' ↗',r.source.viewer),note(r.ok?String(r.count.toLocaleString())+' source records retrieved'+(r.truncated?' · capped; coverage incomplete':''):r.cached?'Refresh unsuccessful · showing previously retrieved records':'Source unavailable on latest attempt'));
      if(r.lastSuccess)item.append(note('Last successful source retrieval '+new Date(r.lastSuccess).toLocaleString()+'.'));if(r.source.coverage)item.append(note(r.source.coverage));
      if(r.excludedRapidTransitCount)item.append(note(r.excludedRapidTransitCount+' imported ART/BRT/LRT alignment records excluded. These routes are shown only from route shapefiles uploaded to the tracker.'));
      if(r.sourceUpdated)item.append(note('Dataset updated '+C.dateLabel(r.sourceUpdated)+'. This does not verify every project.'));
      if(r.geometryUpdated)item.append(note('Location dataset updated '+C.dateLabel(r.geometryUpdated)+'. Project details and locations can have different vintages.'));
      if(r.source.kind==='fulton')item.append(link('Fulton County location data · CC BY 4.0 ↗','https://creativecommons.org/licenses/by/4.0/'),note('Official IDs are normalized to join project details with published locations; area-wide and unmatched records are kept off the map.'));
      if(r.source.kind==='gdot'&&reconciliation.gdot&&r.count){
        const stats=reconciliation.gdot,snapshot=window.TracksideGdotSchedules;
        if(snapshot)item.append(note('Schedule check '+C.dateLabel(snapshot.checkedAt)+' · '+snapshot.failed+' unavailable pages. Prior schedules retained when available.'));
        else item.append(note('GDOT schedule snapshot unavailable. Showing agency phases only.'));
        item.append(note(stats.projects+' GDOT projects · '+stats.added+' additional · '+stats.linked+' linked to existing records · '+stats.held+' possible duplicates excluded by default.'));
      }
      if(r.source.kind==='arc')item.append(note(reconciliation.matchedArcCount+' ARC records linked to existing projects by unambiguous official IDs; '+reconciliation.possibleArcCount+' potential duplicates held for comparison; '+reconciliation.newArcCount+' additional ARC records (all statuses).'));
      for(const message of r.notes||[])item.append(note(message));
      root.append(item);
    }
    if(manualDateError)root.append(note(manualDateError));
    root.append(note('Connected programs are not a complete inventory of every jurisdiction. Fulton and Clayton utility capital-project feeds are not connected. Plans and phases may have changed; confirm with the publishing agency.'),note(loadedAt?'Latest successful feed retrieval '+loadedAt.toLocaleString()+'. Individual feeds can be older; retrieval is not source verification.':'No infrastructure feed has loaded successfully in this session.'));
  }
  function recordUrl(row){
    if(row.source.kind==='discovered')return row.source.url;
    if(row.permit)return row.source.url+'/query?'+new URLSearchParams({f:'html',where:"PERMIT_NUMBER='"+row.sourceId+"'",outFields:row.source.outFields,returnGeometry:'false'});
    if(row.source.kind==='sandy')return row.source.url+'/query?'+new URLSearchParams({f:'html',objectIds:String(row.raw.OBJECTID),outFields:row.source.outFields,returnGeometry:'false'});
    if(row.source.kind==='gdot')return row.projectUrl;
    if(row.source.kind==='fulton'){const url=new URL(row.source.url);const where=C.text(row.raw.project_id)?"project_id='"+C.text(row.raw.project_id).replaceAll("'","''")+"'":/^\d+$/.test(String(row.raw.id))?'id='+row.raw.id:'1=0';url.search=new URLSearchParams({'$where':where});return url.href;}
    return row.source.url+'/query?'+new URLSearchParams({f:'pjson',objectIds:String(C.pick(row.raw,['OBJECTID','ObjectId'])),outFields:'*',returnGeometry:'false'});
  }
  function warnings(row){
    const messages=[];
    if(row.locationNote)messages.push(row.locationNote);
    if(row.source.kind==='arc')messages.push(row.longRange?'Long-range planning context, not a committed construction schedule.':'ARC programming status is not construction status; construction dates are not supplied by this map.');
    if(row.possibleMatches?.length)messages.push('Possible duplicate — excluded from totals unless you explicitly include possible duplicates.');
    if(row.arcReferences?.length&&row.arcReferences.some(a=>a.complete!==row.complete))messages.push('The published phases differ. Verify the current status with both agencies.');
    const geometryDate=C.dateRange(row.geometryUpdated);
    if(row.geometry&&geometryDate&&geometryDate.last<Date.now()-365*86400000)messages.push('Published location data is over one year old; verify the alignment with the agency.');
    const update=C.dateRange(row.updated);
    if(update&&update.last<Date.now()-365*86400000)messages.push('Project record was last updated over one year ago.');
    return messages;
  }
  const labels={overlap:'Possible schedule overlap',outside:'Outside your dates',unknown:'Schedule unknown',invalid:'Source dates need review','reference-needed':'Add comparison dates','invalid-reference':'Check your date range'};
  function rowMunicipalities(row){return [...new Set(sourceRecords(row).flatMap(r=>C.text(r.municipality).split(/[,;/|]+/).map(v=>C.text(v)).filter(Boolean)))];}
  function sourceRecords(row){return [row,...(row.relatedSources||[]),...(row.arcReferences||[]),row.localReference,row.gdotReference].filter(Boolean);}
  function rowSourceIds(row){return sourceRecords(row).map(r=>r.source.id);}
  function rowJurisdictions(row){return row.jurisdictions||[row.jurisdiction];}
  function renderScheduleStats({reference,start,finish,today,coverageState,permitOnly}){
    const root=$('infraStats');
    $('infraBreakdown').hidden=!loadedAt||['idle','loading','failed','outside'].includes(coverageState);
    const focused=root.contains(document.activeElement)?document.activeElement.dataset.schedule:null;
    root.replaceChildren();
    if($('infraBreakdown').hidden)return;
    const rows=lastScreened;
    const {dates,overdue,overlaps,permits,issues}=D.scheduleCounts(rows,today);
    const hasComparison=start&&finish&&start<=finish;
    const comparison=hasComparison?'possible overlaps':start&&finish?'Check date order':'Choose dates to compare';
    const useFilter=key=>{
      scheduleFilter.value=scheduleFilter.value===key?'':key;
      applyInfrastructureFilters();
    };
    function metric(value,label,key){
      const el=key?button('',()=>useFilter(key),'land-stat-action'):node('div');
      if(key){
        el.dataset.schedule=key;
        el.setAttribute('aria-pressed',String(scheduleFilter.value===key));
      }
      el.append(node('strong','',String(value)),node('span','',label));
      root.append(el);
    }
    metric(rows.length,reference?'near alignment':permits?'mapped records':'mapped projects');
    metric(hasComparison?overlaps:'—',comparison);
    if(permitOnly||permits===rows.length&&permits){
      metric(permits,'permit windows');
      return;
    }
    metric(overdue.length,'overdue finishes',overdue.length||scheduleFilter.value==='overdue'?'overdue':'');
    const breakdown=node('div','land-date-counts');
    breakdown.append(node('b','',permits?'Construction dates · '+(rows.length-permits)+' projects':'Construction dates'));
    for(const [key,label]of Object.entries(D.dateLabels)){
      const count=dates[key],selected=key===scheduleFilter.value;
      if(key==='invalid'&&!count&&!selected)continue;
      const choice=button('',()=>useFilter(key),'land-date-option');
      choice.append(node('span','',label),node('b','',String(count)));
      choice.disabled=!count&&!selected;
      choice.dataset.schedule=key;
      choice.setAttribute('aria-pressed',String(selected));
      breakdown.append(choice);
    }
    if(permits)breakdown.append(note(permits+' permit windows counted separately.'));
    if(overdue.length)breakdown.append(note('Overdue finishes are included above. Verify completion with the agency.'));
    if(issues.length&&typeof supabaseAdmin!=='undefined'&&supabaseAdmin&&!pendingInviteActivation){
      breakdown.append(button('Review timing issues ('+issues.length+')',()=>{
        if(!supabaseAdmin||pendingInviteActivation)return;
        openAuthModal();
        document.querySelector('[data-ws-admin="adminInfrastructureReview"]')?.click();
        window.TracksideInfrastructureReview?.showScheduleChecks(issues);
      }));
    }
    root.append(breakdown);
    if(focused)root.querySelector('[data-schedule="'+focused+'"]')?.focus({preventScroll:true});
  }
  function screenInfrastructure(){
    const reference=referenceGeometry(),threshold=Number($('infraDistance').value),jurisdiction=$('infraJurisdiction').value,cat=$('infraCategory').value;
    const start=$('infraStart').value,finish=$('infraFinish').value,municipality=$('infraMunicipality').value,program=$('infraProgram').value;
    $('infraDistance').disabled=!reference;$('infraOverlapOnly').disabled=!start||!finish;
    const permitsOnly=D.permitCategory(cat)||D.permitKinds[program];
    for(const option of scheduleFilter.options){
      option.hidden=option.disabled=!D.timingAllowed(option.value,cat,program);
    }
    if(!D.timingAllowed(scheduleFilter.value,cat,program))scheduleFilter.value='';
    if(permitsOnly||scheduleFilter.value.startsWith('permit-'))permitToggle.checked=true;
    const base=infrastructureRows.filter(r=>(!r.permit||permitToggle.checked)&&($('infraIncludeComplete').checked||['completed','inactive'].includes(scheduleFilter.value)||!r.complete)&&($('infraIncludeLongRange').checked||!r.longRange)&&(!jurisdiction||rowJurisdictions(r).includes(jurisdiction))&&(!cat||r.category===cat)&&(!municipality||rowMunicipalities(r).includes(municipality))&&(!program||rowSourceIds(r).includes(program)));
    const query=infrastructureSearch.value.trim();
    const schedule=scheduleFilter.value;
    const outlook=Object.hasOwn(D.outlookLabels,schedule),today=D.atlantaDay();
    const advanced=infrastructureFilterValues.filter((id,index)=>$(id).value!==initialFilterValues[index]&&(id!=='infraDistance'||reference)).length
      +infrastructureFilterChecks.filter(id=>$(id).checked).length;
    $('infraOptionsSummary').textContent='Filters & comparison dates'+(advanced?' · '+advanced+' active':'');
    const cityView=window.TracksideCityView;
    const scheduled=base.map(row=>{
      if(!row.activities||!outlook||!['current','under-construction','estimated-current','starts-next-90'].includes(schedule))return row;
      const activities=row.activities.filter(a=>D.matchesFilter({...row,reviewedActivity:a},schedule,today));
      return activities.length?{...row,activities}:null;
    }).filter(row=>row&&(row.activities&&['current','under-construction','estimated-current','starts-next-90'].includes(schedule)||D.matchesFilter(row,schedule,today))&&D.matchesSearch(row,query)
      &&(!cityView?.active||cityView.intersects(row.geometry)));
    lastUnlocated=scheduled.filter(r=>!r.geometry).map(r=>({...r,distance:null,screen:'not-located'}));
    const visible=scheduled.filter(r=>r.geometry).map(r=>{
      const coverage=D.coverage(r);
      const work=C.constructionDates(r);
      let screen=C.schedule(work.start,work.finish,start,finish);
      if(screen!=='invalid-reference'&&coverage.invalid)screen='invalid';
      else if(screen==='reference-needed'&&(coverage.missingStart||coverage.missingFinish))screen='unknown';
      return {...r,distance:reference?distanceToRoute(r,reference):null,screen,coverage};
    }).filter(r=>!reference||r.distance<=threshold);
    const dateMatches=r=>!$('infraOverlapOnly').checked||!start||!finish||r.screen!=='outside';
    lastPotential=visible.filter(r=>r.possibleMatches?.length&&dateMatches(r));
    const counted=visible.filter(r=>!r.possibleMatches?.length||$('infraIncludePossible').checked);
    lastScreened=counted.filter(dateMatches);
    lastScreened.sort((a,b)=>(a.distance??0)-(b.distance??0)||a.name.localeCompare(b.name));
    const boundaryRows=typeof countyBoundaryFeatures==='undefined'?[]:countyBoundaryFeatures;
    const outside=!!reference&&boundaryRows.length>=3&&boundaryRows.every(f=>C.geometryDistance(reference,f.geometry)>threshold);
    const coverageState=C.coverageState(sourceResults,{outside,loading:!!infrastructureLoad&&!sourceResults.length});
    const coverageText={
      outside:'Outside coverage. This alignment and buffer are outside the loaded service-area boundaries.',
      failed:'Public infrastructure sources could not load. Retry before drawing conclusions about work here.',
      loading:'Loading published infrastructure sources…',
      partial:'Source coverage is partial. Unavailable or capped feeds may omit matches.',
      covered:'No mapped projects match these filters in the connected sources.',
      idle:'Enable the layer to load public sources.'
    };
    $('infraRecordDetails').textContent=loadedAt?lastUnlocated.length.toLocaleString()+' unmapped or area-wide · '+lastPotential.length.toLocaleString()+' possible duplicates · Latest successful feed '+loadedAt.toLocaleTimeString():'';
    let message=lastScreened.length.toLocaleString()+' mapped';
    if(coverageState!=='covered')message=coverageText[coverageState]+(lastScreened.length?' '+lastScreened.length+' available matches shown.':'');
    else if(!lastScreened.length)message=coverageText.covered+(lastUnlocated.length?' '+lastUnlocated.length+' source records have no usable location.':'');
    const permits=lastScreened.filter(r=>r.permit).length;
    const permitOnly=schedule.startsWith('permit-')||D.permitCategory(cat)||D.permitKinds[program];
    renderScheduleStats({reference,start,finish,today,coverageState,permitOnly});
    if(permitOnly&&loadedAt&&!permits)message=D.permitCoverage(sourceResults,0,cat,program)||message;
    if(permits)message+=' · '+permits.toLocaleString()+' permit'+(permits===1?'':'s')+' included. '+D.permitCoverage(sourceResults,permits,cat,program);
    updateSourceNotice();
    $('infraMessage').dataset.coverage=coverageState;
    if((start&&!finish)||(!start&&finish))message+=' · Set both comparison dates.';
    if(start&&finish&&C.schedule(null,null,start,finish)==='invalid-reference')message='Finish must be on or after start. No overlap results are available.';
    $('infraMessage').textContent=message;$('infraExport').disabled=!loadedAt||!lastScreened.length;
    if(schedule==='current')$('infraMessage').textContent+=' · Estimated dates help with planning. Verify field activity with the agency.';
    if(cityView?.active)$('infraMessage').textContent+=' · '+cityView.label+' boundary. Unmapped records are outside this view.';
    if(publicationError)$('infraMessage').textContent+=' · '+publicationError;
    if(activityError||activityStale.length)$('infraMessage').textContent+=' · '+(activityError||'Some reviewed work limits need rechecking.');
    if(previewSegments?.length)$('infraMessage').textContent+=' · Admin activity preview';
    if(manualDateError)$('infraMessage').textContent+=' · '+manualDateError;
    layerHelp.textContent=['failed','outside','loading'].includes(coverageState)?coverageText[coverageState]:loadedAt?String(lastScreened.length)+' mapped shown'+(coverageState==='partial'?' · partial source coverage':''):'Four-jurisdiction infrastructure';
    if(!sourceNotice.hidden)layerHelp.textContent+=' · '+sourceInfo.textContent;
    $('infraExportShapefile').disabled=!lastScreened.length;
    renderInfrastructureMap();
    renderInfrastructureCards($('infrastructureList'),lastScreened,40,permits?'Mapped records':'Mapped projects',row=>{
      const card=node('article','land-project'),head=button(row.name,()=>focusInfrastructure(row),'land-project-name'),badge=node('span','land-badge '+row.screen,row.screen==='unknown'&&row.coverage.missingStart!==row.coverage.missingFinish?'Timing incomplete':labels[row.screen]);
      const subhead=row.permit?[row.agency,row.sourceStatus]:[row.jurisdiction,row.municipality,row.kind||row.category,row.sourceStatus||'Phase not published'];
      card.append(head,note(subhead.filter(Boolean).join(' · ')),badge,note(D.scheduleSummary(row)));
      const status=D.constructionOutlook(row,today);
      card.append(node('strong','land-note',status.label));
      if(outlook){if(!row.permit)card.append(note(row.agency));card.append(note(status.reason),safeSourceLink(row.permit?'Permit record ↗':'Project source ↗',recordUrl(row)||row.source.viewer));for(const source of D.projectDateSources(row,recordUrl(row)))card.append(safeSourceLink(source.label+' ↗',source.url));}
      if(row.geometryBasis.startsWith('Representative'))card.append(node('span','land-badge','Representative point · not an alignment'));
      if(row.source.kind==='arc')card.append(node('span','land-badge',row.longRange?'ARC · Long Range':row.complete?'ARC · Completed':'ARC · Programmed'));
      if(row.gdotId)card.append(node('span','land-badge','GDOT-linked · counted once'));
      else if(row.source.kind==='gdot')card.append(node('span','land-badge','GDOT · '+row.sourceId));
      if(!row.gdotId&&row.arcReferences?.length)card.append(node('span','land-badge','ARC-linked · counted once'));
      if(reference)card.append(note(Math.round(row.distance/0.3048).toLocaleString()+' ft from alignment'+(row.geometryBasis.startsWith('Representative')?' to source point':'')));
      const stale=warnings(row).filter(v=>!v.startsWith('Representative'));if(stale.length)card.append(note(stale.join(' ')));
      return card;
    });
    $('infraUnlocatedSummary').textContent='Unmapped / area-wide records ('+lastUnlocated.length+')';
    $('infraExportUnlocated').disabled=!lastUnlocated.length;
    renderInfrastructureCards($('infraUnlocatedList'),lastUnlocated,30,'Unmapped projects',row=>{
      const card=node('article','land-project');card.append(button(row.name,()=>focusInfrastructure(row),'land-project-name'),note([row.jurisdiction,row.municipality,row.sourceStatus].filter(Boolean).join(' · ')),note(row.locationNote||'Published location unavailable'),node('span','land-badge','Not spatially screened'),node('strong','land-note',D.constructionOutlook(row,today).label));if(outlook)card.append(note(row.agency),note(D.endpointLabel(row,'start')+' → '+D.endpointLabel(row,'finish')),safeSourceLink(row.permit?'Permit record ↗':'Project source ↗',recordUrl(row)||row.source.viewer));return card;
    });
    $('infraDuplicatesSummary').textContent='Possible duplicate projects ('+lastPotential.length+')';$('infraExportDuplicates').disabled=!lastPotential.length;
    renderInfrastructureCards($('infraDuplicatesList'),lastPotential,30,'Possible duplicate projects',row=>{
      const card=node('article','land-project');card.append(button(row.name,()=>focusInfrastructure(row),'land-project-name'),note(row.sourceStatus+' · '+row.jurisdiction),note('May match: '+row.possibleMatches.map(r=>r.name).join('; ')),node('span','land-badge',$('infraIncludePossible').checked?'Included by your selection — counts may overlap':'Excluded from map totals'));return card;
    });
  }
  function renderInfrastructureCards(root,rows,pageSize,label,createCard){
    const pages=Math.ceil(rows.length/pageSize);
    if(pages<=1){root.replaceChildren(...rows.map(createCard));return;}
    let page=0;
    const cards=node('div','land-project-list'),pager=node('nav','land-actions'),count=node('span','land-note');
    pager.setAttribute('aria-label',label+' pages');
    count.setAttribute('role','status');
    const previous=button('Previous page',()=>{page--;renderPage();if(previous.disabled)next.focus();});
    const next=button('Next page',()=>{page++;renderPage();if(next.disabled)previous.focus();});
    function renderPage(){
      const start=page*pageSize,end=Math.min(start+pageSize,rows.length);
      cards.replaceChildren(...rows.slice(start,end).map(createCard));
      previous.disabled=page===0;
      next.disabled=page+1>=pages;
      count.textContent=(start+1)+'–'+end+' of '+rows.length;
    }
    pager.append(previous,count,next);root.replaceChildren(pager,cards);
    renderPage();
  }
  function notifyMapLayer(){window.dispatchEvent(new Event('trackside:city-layers-updated'));}
  function renderInfrastructureMap(){window.TracksideMapLegend?.refresh();notifyMapLayer();
    infraLayer.clearLayers();if(!map.hasLayer(infraLayer))return;
    const today=D.atlantaDay();
    for(const row of lastScreened){
      const timing=D.constructionOutlook(row,today),active=timing.group==='under-construction',estimated=timing.group==='estimated-current';
      const color=colors[row.category]||colors.Other,planning=row.source.kind==='arc'||row.geometryBasis.startsWith('ARC');
      const layer=L.geoJSON({type:'Feature',geometry:row.geometry,properties:{}},{style:{color,weight:row.permit?3:planning?3:4,dashArray:row.permit?'3 4':row.longRange?'2 7':active?null:estimated?'9 3':'4 5',opacity:row.activities?.length ? .24 : planning ? .7 : .85,fillOpacity:planning?.06:.12},pointToLayer:(_,p)=>L.circleMarker(p,{radius:6,color:estimated?color:'#fff',weight:2,fillColor:estimated?'#fff':color,fillOpacity:.95})});
      layer.bindTooltip(node('span','',row.name+' · '+(row.activities?'Project alignment · check marked work limits':timing.label)+(row.source.kind==='arc'?' · ARC '+row.sourceStatus:'')));
      layer.on('click',e=>{if(e.originalEvent)L.DomEvent.stopPropagation(e.originalEvent);focusInfrastructure(row);});layer.addTo(infraLayer);
      for(const a of row.activities||[]){
        const active=a.status==='active';
        const segment=L.geoJSON(a.geometry,{style:{color:active?'#006b63':'#ad5100',weight:6,opacity:.98,dashArray:active?null:'9 5'}});
        segment.bindTooltip(node('span','',(active?'Active · ':'Scheduled · ')+a.limits+' · '+a.start+' – '+a.finish));
        segment.on('click',()=>focusInfrastructure(row)).addTo(infraLayer);
      }
    }
  }
  function appendArcDetails(detail,row){
    for(const ref of [row.gdotReference,row.localReference].filter(Boolean)){
      const block=node('section','land-arc-reference');
      block.append(node('h3','',ref.source.name),note(ref.name),facts([['Source ID',ref.sourceId],['Published phase',ref.sourceStatus]]),
        note('Matched by GDOT project number. Counted once.'),link('Source details ↗',recordUrl(ref)));
      if(ref.source.kind==='gdot')block.append(facts([['Funding source',ref.fundingSource||'Not provided'],...D.gdotDetails(ref)]));
      if(ref.sourceStatus!==row.sourceStatus)block.append(note('Phases differ. Verify the work status with the agencies.'));
      detail.append(block);
    }
    const records=[...(row.source.kind==='arc'?[row]:[]),...(row.arcReferences||[])];
    for(const arc of records){
      const block=node('section','land-arc-reference');block.append(node('h3','','ARC planning information'),facts([['ARC ID',arc.raw.ARCID],['GDOT PI',arc.raw.GDOTPI],['ARC status',arc.sourceStatus],['Sponsor',arc.agency],['County coverage',arc.raw.COUNTY],['Project limits',arc.limits],['ARC record updated',C.dateLabel(arc.updated)]]),note('Programmed and Long Range are planning/programming labels, not verified construction phases. No construction start or finish is inferred from them.'),link('ARC source record ↗',recordUrl(arc)));
      if(arc.projectUrl)block.append(link('ARC-published fact sheet ↗',arc.projectUrl));
      if(row.source.kind!=='arc')block.append(note('Matched by official project identifier. Counted once.'),rawDetails(arc.raw));
      detail.append(block);
    }
    if(row.possibleMatches?.length){
      const block=node('section','land-arc-reference');block.append(node('h3','','Compare possible matches'),note('These have not been merged. A shared corridor or similar name can describe different phases or scopes.'));
      for(const match of row.possibleMatches){const target=infrastructureRows.find(r=>r.id===match.id);if(target)block.append(button(target.name,()=>focusInfrastructure(target)),note(match.reason));}
      detail.append(block);
    }
  }
  function focusInfrastructure(row,{fit=true,reviewPanel}={}){selectedInfrastructureId=row.id;
    openProfile(infraPanel);infraHighlight.clearLayers();
    if(row.geometry){
      const layer=L.geoJSON({type:'Feature',geometry:row.geometry,properties:{}},{style:{color:'#172e26',weight:7,opacity:row.activities ? .18 : .65,interactive:false},pointToLayer:(_,p)=>L.circleMarker(p,{radius:10,color:'#172e26',interactive:false})}).addTo(infraHighlight);
      for(const a of row.activities||[])L.geoJSON(a.geometry,{interactive:false,style:{color:a.status==='active'?'#006b63':'#ad5100',weight:6,dashArray:a.status==='active'?null:'9 5'}}).addTo(infraHighlight);
      const bounds=layer.getBounds();if(fit&&bounds.isValid())map.fitBounds(bounds,{padding:[45,45],maxZoom:16});
    }
    let detail=$('infraSelectedProject');if(!detail){detail=node('section','land-selected');detail.id='infraSelectedProject';$('infrastructureList').before(detail);}
    const cost=C.numeric(row.cost);
    detail.replaceChildren(node('h3','',row.name),note(row.agency),facts([[row.permit?'Permit number':'Source project / inventory ID',row.sourceId],['Municipality',row.municipality],[row.permit?'Permit status':row.reviewedInfrastructure?.reviewed_phase?'Reviewed phase':'Published phase',row.sourceStatus||'Not published'],['Published status',row.raw.Status&&row.raw.Status!==row.sourceStatus?row.raw.Status:null],['Type',row.kind],['Program',row.program],['Funding source',row.source.kind==='gdot'?row.fundingSource||'Not provided':row.fundingSource],['Data source',row.dataSource||row.source.name],['Geometry basis',row.geometry?row.geometryBasis:'Unmapped / not spatially screened'],['Anticipated duration',row.duration],['Published activity',row.activity],['Location / limits',row.limits||row.municipality],['Contractor',row.contractor],['Published cost / budget',cost===null?C.text(row.cost):money(cost)],['Project record updated',C.dateLabel(row.updated)],['Location record / dataset updated',row.geometryUpdated?C.dateLabel(row.geometryUpdated):'']]));
    const sourceState=sourceResults.find(r=>r.source.id===row.source.id);
    if(sourceState?.cached)detail.children[1].after(note(recovery?.warning([sourceState])||'Previously downloaded inventory.'));
    if(reviewPanel)detail.children[1].after(reviewPanel);
    if(C.http(row.reviewedInfrastructure?.phase_source_url))detail.append(link('Reviewed phase source ↗',row.reviewedInfrastructure.phase_source_url));
    const timing=D.constructionOutlook(row);
    detail.append(node('strong','land-note',timing.label),note(timing.reason));
    if(row.gdotSchedule){
      detail.append(node('h4','','GDOT schedule'),facts(D.gdotDetails(row)));
      if(row.gdotSchedule.notice)detail.append(note('The notice to proceed authorizes work. Verify the first day of field work separately.'));
    }
    if(!row.gdotSchedule||row.manualSchedule)detail.append(node('h4','','Dates used in screening'),facts([
      ['Schedule basis',row.scheduleType],
      [row.permit?'Permit start':'Start',row.permit?C.dateLabel(row.start):D.endpointLabel(row,'start')],
      [row.permit?'Permit end':'Finish',row.permit?C.dateLabel(row.finish):D.endpointLabel(row,'finish')]
    ]));
    if(!row.gdotSchedule||row.manualSchedule)for(const source of D.projectDateSources(row,recordUrl(row)))detail.append(link(source.label+' ↗',source.url));
    const project=C.projectDates(row);
    const overall=[['Project start',project.start],['Project finish',project.finish]]
      .filter(([,date])=>C.dateRange(date)).map(([label,date])=>[label,C.dateLabel(date)]);
    if(overall.length)detail.append(node('h4','','Overall project dates'),facts(overall),note('These dates are for context. Only construction dates are used for screening.'));
    if(row.source.kind!=='discovered'&&!row.permit)renderManualDates(detail,row);
    if(row.permit)detail.append(facts([['Lane restriction',row.permit.lanes],['Sidewalk closure',row.permit.sidewalk?'Listed on permit':'None indicated'],['Hours',row.permit.hours],['Side of street',row.raw.SIDE_OF_STREET]]));
    else if(row.description)detail.append(note(row.description));
    for(const a of row.activities||[]){
      detail.append(node('h4','',(previewSegments?'Admin preview · ':'')+(a.status==='active'?'Active work':'Scheduled work · start unconfirmed')),
        note(a.limits+' · '+a.start+' – '+a.finish+(a.validThrough?' · Display through '+a.validThrough:' · Recheck by '+a.recheck)),link('Source · '+a.published+' ↗',a.url));
    }
    appendArcDetails(detail,row);
    if(window.TracksideHere&&row.geometry)detail.append(button('What’s happening here?',()=>window.TracksideHere.openInfrastructure(row)));
    for(const message of warnings(row))detail.append(node('p','land-banner',message));
    if(row.source.kind==='discovered'){
      detail.append(link('Project source ↗',recordUrl(row)),button('Close project detail',clearInfrastructureDetail));
      detail.scrollIntoView({block:'nearest',behavior:'smooth'});return;
    }
    detail.append(link(row.permit?'Atlanta Peach Portal ↗':'Official project map / inventory ↗',row.source.viewer),link(row.permit?'Permit record ↗':'Published source record ↗',recordUrl(row)));
    if(row.projectUrl&&!['arc','gdot'].includes(row.source.kind))detail.append(link('Agency project website ↗',row.projectUrl));
    detail.append(rawDetails(row.raw),button('Close project detail',clearInfrastructureDetail));detail.scrollIntoView({block:reviewPanel?'start':'nearest',behavior:'smooth'});
  }
  function exportInfrastructure(mode='mapped'){
    const unmapped=mode==='unmapped',duplicates=mode==='duplicates';
    const fields=['Project','Jurisdiction','Municipality','Agency','Project / inventory ID','Type','Program','Data source','GDOT funding source','Notice to proceed','Scheduled completion','Work completion','Progress (%)','Construction program years','Published phase','ARC IDs','GDOT PIs','ARC statuses','ARC fact sheets','Linked source records','Possible duplicate','Possible matches','Schedule basis','Start used in screening','Finish used in screening','Overall project start','Overall project finish','Agency start','Agency finish','Trackside date source','Comparison route','Screening distance feet','Comparison start','Comparison finish','Result','Distance feet','Geometry basis','Location note','Project updated','Geometry updated','Published activity','Reviewed construction segments','Source record URL','Source URL','Retrieved at'];
    const quote=v=>'"'+String(v??'').replaceAll('"','""')+'"';
    const rows=(unmapped?lastUnlocated:duplicates?lastPotential:lastScreened).map(r=>{
      const arcs=[...(r.source.kind==='arc'?[r]:[]),...(r.arcReferences||[])],ids=r.identifiers||C.officialIdentifiers(r);
      const arcIds=[...new Set([...ids.arcIds,...arcs.flatMap(a=>a.identifiers?.arcIds||[])])],pis=[...new Set([...ids.gdotPis,...arcs.flatMap(a=>a.identifiers?.gdotPis||[])])];
      const project=C.projectDates(r);
      const result=unmapped?'Not spatially screened; route and overlap filters not applied':duplicates?'Possible duplicate; not an automatic merge':labels[r.screen];
      return [r.name,rowJurisdictions(r).join(' / '),r.municipality,r.agency,r.sourceId,r.kind,r.program,r.dataSource||r.source.name,...C.gdotExportValues(r),r.sourceStatus,arcIds.join('; '),pis.join('; '),arcs.map(a=>a.sourceStatus).join('; '),arcs.map(a=>a.projectUrl).filter(Boolean).join('; '),sourceRecords(r).slice(1).map(recordUrl).join('; '),r.possibleMatches?.length?'Yes — may overlap with existing totals':'',r.possibleMatches?.map(m=>m.name+' ['+m.id+']').join('; '),r.scheduleType,D.endpointLabel(r,'start'),D.endpointLabel(r,'finish'),C.dateLabel(project.start),C.dateLabel(project.finish),C.dateLabel(r.agencySchedule?r.agencySchedule.start:r.start),C.dateLabel(r.agencySchedule?r.agencySchedule.finish:r.finish),r.manualSchedule?.source_url||'',$('infraRoute').value||'All loaded projects',$('infraRoute').value?Math.round(Number($('infraDistance').value)/0.3048):'',$('infraStart').value,$('infraFinish').value,result,r.distance===null?'':Math.round(r.distance/0.3048),r.geometry?r.geometryBasis:'Unmapped',r.locationNote,C.dateLabel(r.updated),r.geometryUpdated?C.dateLabel(r.geometryUpdated):'',r.activity,(r.activities||[]).filter(a=>a.validThrough).map(a=>[a.limits,a.status,a.start,a.finish,a.url].join(' · ')).join(' | '),recordUrl(r),r.source.url,sourceResults.find(s=>s.source.id===r.source.id)?.lastSuccess||''];
    });
    const csv=[fields,...rows].map(row=>row.map(v=>quote(/^[=+@\-\t\r]/.test(String(v??''))?'\''+v:v)).join(',')).join('\r\n');
    const url=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'}));const a=node('a');a.href=url;a.download='trackside-infrastructure-'+(unmapped?'unmapped':duplicates?'duplicate-candidates':'comparison')+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  function clearInfrastructureDetail(){selectedInfrastructureId='';$('infraSelectedProject')?.remove();infraHighlight.clearLayers();}
  function closeInfrastructureReview(reviewPanel){
    if(!$('infraSelectedProject')?.contains(reviewPanel))return;
    clearInfrastructureDetail();
    if(infraPanel.hidden)return;
    infraPanel.hidden=true;
    setDetailDrawerOpen(false);
  }
  const infrastructureFilterValues=['infraRoute','infraDistance','infraJurisdiction','infraCategory','infraMunicipality','infraProgram','infraStart','infraFinish'];
  const infrastructureFilterChecks=['infraIncludeComplete','infraIncludeLongRange','infraIncludePossible','infraOverlapOnly'];
  const initialFilterValues=infrastructureFilterValues.map(id=>$(id).value);
  const filterKey=id=>id[5].toLowerCase()+id.slice(6);
  function publicFilters(){
    const filters={search:infrastructureSearch.value.trim(),dates:scheduleFilter.value,permits:permitToggle.checked};
    for(const id of infrastructureFilterValues.slice(1))filters[filterKey(id)]=$(id).value;
    for(const id of infrastructureFilterChecks)filters[filterKey(id)]=$(id).checked;
    const value=$('infraRoute').value;
    if(value){
      const kind=value.startsWith('rail:')?'rail':'rapid',name=value.slice(kind.length+1);
      const route=(kind==='rail'?railLines:brtArtRoutes).find(r=>r.name===name);
      filters.alignment={kind,route:route?.remoteId?{id:String(route.remoteId),name}:{name}};
    }
    return filters;
  }
  async function applyMapView({enabled,load,filters={},findRoute,guard}){
    clearTimeout(searchTimer);
    setInfrastructureVisible(false);
    if(enabled||load)await loadInfrastructure();
    guard?.();
    refreshRouteChoices();
    refreshInventoryChoices();
    const selected={...filters};
    if(filters.alignment){
      const {route,kind}=filters.alignment;
      const match=findRoute(route,kind);
      if(!match)throw Error('Shared infrastructure alignment unavailable. The layer was left off.');
      selected.route=kind+':'+match.name;
    }
    const values=infrastructureFilterValues.map((id,index)=>selected[filterKey(id)]||initialFilterValues[index]);
    // A missing option must never silently open a broader inventory.
    for(const [index,id] of infrastructureFilterValues.entries()){
      const el=$(id);
      if(el.options&&![...el.options].some(o=>o.value===values[index])){
        throw Error('Infrastructure filter unavailable: '+values[index]+'. The layer was left off.');
      }
    }
    if(!D.timingAllowed(filters.dates||'',filters.category||'',filters.program||'')){
      throw Error('These shared infrastructure filters cannot be combined. The layer was left off.');
    }
    infrastructureFilterValues.forEach((id,index)=>{$(id).value=values[index];});
    infrastructureFilterChecks.forEach(id=>{$(id).checked=!!filters[filterKey(id)];});
    infrastructureSearch.value=filters.search||'';
    scheduleFilter.value=filters.dates||'';
    permitToggle.checked=filters.permits!==false;
    if(!enabled&&!load)return;
    if(enabled)setInfrastructureVisible(true);
    else screenInfrastructure();
    if(!loadedAt||!sourceResults.some(r=>r.ok||r.cached))throw Error('Public infrastructure feeds could not load.');
    if(sourceResults.some(r=>!r.ok||r.truncated))throw Error(recovery?.warning(sourceResults)||'Public infrastructure coverage is partial.');
  }
  function showSharedInfrastructure(){
    showInfrastructure({shared:true});
  }
  // Keep the most recent selection when switching between the permit feed and construction.
  $('infraProgram').addEventListener('change',()=>{
    const program=$('infraProgram').value,category=$('infraCategory');
    if(program&&category.value&&(D.permitKinds[program]||'')!==(D.permitCategory(category.value)?category.value:''))category.value='';
  });
  $('infraCategory').addEventListener('change',()=>{
    const category=$('infraCategory').value,program=$('infraProgram');
    if(category&&program.value&&(D.permitKinds[program.value]||'')!==(D.permitCategory(category)?category:''))program.value='';
  });
  [...infrastructureFilterValues,...infrastructureFilterChecks].forEach(id=>$(id).addEventListener('change',()=>{clearInfrastructureDetail();screenInfrastructure();if(id==='infraRoute'){const geometry=referenceGeometry();if(geometry){const bounds=L.geoJSON(geometry).getBounds();if(bounds.isValid())map.fitBounds(bounds,{padding:[35,35],maxZoom:15});}}}));
  let searchTimer;
  function resetInfrastructureFilters(){
    infrastructureFilterValues.forEach((id,index)=>{$(id).value=initialFilterValues[index];});
    infrastructureFilterChecks.forEach(id=>{$(id).checked=false;});
    infrastructureSearch.value='';
    scheduleFilter.value='';
    applyInfrastructureFilters();
  }
  function applyInfrastructureFilters(){
    clearTimeout(searchTimer);
    clearInfrastructureDetail();
    screenInfrastructure();
  }
  scheduleFilter.addEventListener('change',applyInfrastructureFilters);
  infrastructureSearch.addEventListener('input',()=>{
    clearTimeout(searchTimer);
    searchTimer=setTimeout(applyInfrastructureFilters,180);
  });
  $('infraRefresh').addEventListener('click',()=>{clearInfrastructureDetail();loadInfrastructure(true);});
  $('infraExport').addEventListener('click',()=>exportInfrastructure('mapped'));
  $('infraExportShapefile').addEventListener('click',()=>window.TracksideShapeExport?.open('public_infrastructure'));
  $('infraExportUnlocated').addEventListener('click',()=>exportInfrastructure('unmapped'));
  $('infraExportDuplicates').addEventListener('click',()=>exportInfrastructure('duplicates'));
  function refreshCityView(){if(loadedAt){clearInfrastructureDetail();screenInfrastructure();}}
  // Public diagnostics support end-to-end verification without changing source records.
  window.TracksideLand={setDiscoveries,setPublished,setPublishedActivity,refreshPublished,refreshCityView,infrastructureDateContext,syncInfrastructureDates,closeInfrastructureReview,get mapLayerStatus(){return {loading:!!infrastructureLoad,available:!!loadedAt,count:lastScreened.length,partial:!!coverageWarning()};},get coverageWarning(){return coverageWarning();},get manualDateError(){return manualDateError;},get shareFilters(){return publicFilters();},showSharedInfrastructure,get legendState(){return {enabled:layerInput.checked,activity:[...new Set(lastScreened.flatMap(r=>(r.activities||[]).map(a=>a.status)))],categories:[...new Set(lastScreened.map(r=>r.category))]};},applyMapView,get selectedInfrastructureId(){return selectedInfrastructureId;},version:'20261024-here',recordUrl,openContextProfile(panel){profileGeneration++;parcelHighlight.clearLayers();infraHighlight.clearLayers();openProfile(panel);},focusInfrastructure,get parcelFeatures(){return parcelExportFeatures;},get loadedAt(){return loadedAt;},showInfrastructure,showParcel,parcelConfig,atlantaParcels,infrastructureSources,queryFeatures,readInfrastructureSource,loadInfrastructure,setActivityPreview,get activityPreview(){return previewSegments!==null;},get impactRows(){if(loadedAt&&activityDay!==D.atlantaDay())applyManualDates();return impactRows;},get infrastructureRows(){return infrastructureRows;},get sourceResults(){return sourceResults;},get screenedRows(){return lastScreened;},get unlocatedRows(){return lastUnlocated;},get possibleRows(){return lastPotential;},get excludedRapidTransitRows(){return reconciliation.excludedRapidTransitRows||[];},get reconciliation(){return {gdot:reconciliation.gdot,matchedArcCount:reconciliation.matchedArcCount,possibleArcCount:reconciliation.possibleArcCount,newArcCount:reconciliation.newArcCount};}};
  if(parcelsEnabled)loadParcels();
})();
