/* A development filter based on stops served by the selected local bus route. */
(function () {
  'use strict';
  const proximity = window.TracksideBusProximity, api = window.tracksideSupabase;
  const select = document.getElementById('localBusProjectFilter');
  const status = document.getElementById('localBusProjectFilterStatus');
  const secondField = document.getElementById('secondLocalBusFilterField');
  const secondSelect = document.getElementById('secondLocalBusProjectFilter');
  if (!proximity || !api || !select || !status || !secondField || !secondSelect) return;

  const defaultNote = '¼ mile from a served stop, measured in a straight line.';
  const overlay = L.featureGroup().addTo(map);
  overlay.on('layeradd layerremove', updateTransitContextOpacity);
  const profile = document.createElement('section');
  profile.id = 'busRouteDetail';
  profile.className = 'corridor-detail';
  profile.style.display = 'none';
  profile.setAttribute('aria-labelledby', 'busRouteDetailName');
  profile.innerHTML = `<div class="detail-hero corridor-detail-hero">
      <span class="tag">LOCAL BUS ROUTE</span><div class="corridor-route-mark" aria-hidden="true"></div>
    </div><div class="detail-body">
      <h2 id="busRouteDetailName" tabindex="-1"></h2>
      <div class="corridor-buffer-note" data-overview-subtitle><i aria-hidden="true"></i><strong>Development within ¼ mile of route stops</strong></div>
      <div class="station-stat-grid">
        <div class="station-stat"><strong id="busRouteProjectCount">0</strong><span>nearby projects</span></div>
        <div class="station-stat matching"><strong id="busRouteMatchingCount">0</strong><span>match active filters</span></div>
        <div class="station-stat"><strong id="busRouteResidentialUnits">—</strong><span>known homes in matches</span></div>
      </div>
      <section class="station-section"><h3>Project status</h3><div class="station-status-grid">
        <div class="station-status planning"><strong id="busRoutePlanningCount">0</strong><span>Planning</span></div>
        <div class="station-status construction"><strong id="busRouteConstructionCount">0</strong><span>Construction</span></div>
        <div class="station-status complete"><strong id="busRouteCompleteCount">0</strong><span>Complete</span></div>
      </div></section>
      <section class="station-section"><h3>Development mix</h3><div class="station-type-mix" id="busRouteTypeMix"></div></section>
      <section class="station-section"><p class="station-summary" id="busRouteDetailSummary"></p></section>
    </div>`;
  const actions = window.TracksideOverviewActions;
  const followButton = document.createElement('button');
  followButton.type = 'button';
  followButton.id = 'busRouteFollow';
  followButton.textContent = 'Follow this route';
  actions.add(profile, 'follow', followButton);

  const impactsButton = document.createElement('button');
  impactsButton.type = 'button';
  impactsButton.id = 'busRouteConstructionImpacts';
  impactsButton.textContent = 'Construction impacts';
  actions.add(profile, 'construction', impactsButton);
  const picker = document.createElement('details');
  picker.className = 'bus-stop-picker';
  const title = document.createElement('summary');
  title.textContent = 'Explore stops';
  const stopChoice = document.createElement('select');
  stopChoice.setAttribute('aria-label','Stop served by this route');
  stopChoice.addEventListener('change',()=>{
    const stop = [...selectedRoute.stops].find(item=>String(item.id)===stopChoice.value);
    if (stop) window.TracksideStopOverview.open(stop,selectedRoute.id);
    stopChoice.value = '';
  });
  picker.append(title,stopChoice);
  profile.querySelector('.station-stat-grid').before(picker);
  let pickerRoute;
  installRouteContextToggle(profile);
  document.getElementById('corridorDetail').after(profile);
  const viewButton = document.createElement('button');
  viewButton.id = 'openBusFilterOverview';
  viewButton.type = 'button';
  viewButton.className = 'area-view-button';
  viewButton.textContent = 'Open route overview';
  viewButton.hidden = true;
  select.parentElement.after(viewButton);

  let networkKey = '', networkDetail = '', checkedAt = 0, loading, selectedRoute, secondRoute;
  let routes = new Map();

  function hideOverview() {
    profile.style.display = 'none';
  }

  function clear() {
    const wasOpen = profile.style.display === 'block';
    useRoutes(null,null);
    if (wasOpen) clearDetailPanel();
  }

  function removePrimaryRoute() {
    if (secondRoute) useRoutes(secondRoute,null);
    else clear();
  }

  function clearSecondRoute() {
    if (secondRoute) useRoutes(selectedRoute,null);
  }

  const routeColor = route => /^#?[0-9a-f]{6}$/i.test(route.color)
    ? '#' + route.color.replace(/^#/, '') : '#174a83';
  const routeGeometry = route => ({ type: 'GeometryCollection', geometries: route.alignments });

  function updateComparisonVisibility() {
    secondField.hidden = !selectedRoute || Boolean(selectedCorridor());
    secondSelect.disabled = secondField.hidden;
  }

  function useRoutes(primary, other, fit=false) {
    selectedRoute = primary;
    secondRoute = primary && other && primary.id!==other.id && !selectedCorridor() ? other : null;
    select.value = selectedRoute?.id || '';
    secondSelect.value = secondRoute?.id || '';
    for (const option of secondSelect.options) option.disabled = option.value===selectedRoute?.id;
    updateComparisonVisibility();
    viewButton.hidden = !selectedRoute;
    overlay.clearLayers();
    for (const route of [selectedRoute,secondRoute]) {
      if (!route) continue;
      const color = routeColor(route), geometry = routeGeometry(route);
      L.geoJSON(geometry, { interactive: false, style: { color: '#fffefa', weight: 7, opacity: .97 } }).addTo(overlay);
      L.geoJSON(geometry, { interactive: false, style: { color, weight: 4, opacity: .96 } }).addTo(overlay);
    }
    const bounds = overlay.getBounds();
    if (fit && bounds.isValid() && !fitComparedRoutes()) map.fitBounds(bounds.pad(.08), { padding: [24, 24], maxZoom: 15 });
  }

  function choosePrimary(route,fit=false) {
    useRoutes(route,route.id===secondRoute?.id ? selectedRoute : secondRoute,fit);
  }

  function load() {
    if (loading) return loading;
    if (Date.now() - checkedAt < 300000) return Promise.resolve();
    status.textContent = 'Loading local bus routes…';
    loading = (async () => {
      const active = (await api.listLocalBusNetworks()).find(version => version.is_active);
      if (!active) throw Error('No active local bus network.');
      const key = active.fingerprint + ':' + active.updated_at;
      if (key !== networkKey) {
        const shared = window.TracksideLocalBus?.network;
        const source = shared?.fingerprint === active.fingerprint ? shared : await api.getLocalBusNetwork(active.fingerprint);
        const result = proximity.fromImportedNetwork({ ...source, ...active }, window.TRACKSIDE_BUS_MODE_REFERENCE);
        if (!result.length) throw Error('No local bus routes with usable stop locations.');
        routes = new Map(result.map(route => [route.id, route]));
        const previous = selectedRoute?.id;
        const primary = routes.get(previous);
        const other = routes.get(secondRoute?.id);
        select.replaceChildren(new Option('Any local bus route', ''));
        secondSelect.replaceChildren(new Option('No second local route', ''));
        for (const route of routes.values()) {
          select.add(new Option(route.name, route.id));
          secondSelect.add(new Option(route.name, route.id));
        }
        if (previous && !primary && !other) clear();
        else useRoutes(primary || other,primary ? other : null);
        networkKey = key;
        networkDetail = [active.local_preview ? 'Local preview' : 'Local bus', active.map_name,
          'Service effective date: ' + (active.effective_date || 'Not provided')].filter(Boolean).join(' · ');
        if (previous) render();
      }
      select.disabled = false;
      status.textContent = defaultNote;
      checkedAt = Date.now();
    })().catch(error => {
      status.textContent = routes.size
        ? 'Showing previously loaded bus routes. Reopen Filters to retry the refresh.'
        : 'Local bus routes could not load. Reopen Filters to retry.';
      throw error;
    }).finally(() => { loading = null; });
    return loading;
  }

  function distanceFor(project,route,limit) {
    if(!route)return Infinity;
    const point = proximity.projectPoint(project.lng, project.lat);
    return proximity.nearestStop(point, route.stops, limit)?.distanceMeters ?? Infinity;
  }

  function distance(project,limit) { return distanceFor(project,selectedRoute,limit); }
  function secondDistance(project,limit) { return distanceFor(project,secondRoute,limit); }

  function nearbyProjects() {
    return selectedRoute ? projects.filter(project => distance(project) <= proximity.radiusMeters) : [];
  }

  function paintFollow(){
    const following=!!selectedRoute&&!!window.TracksideDigest?.hasBusWatch(selectedRoute.id);
    followButton.textContent=following?'Following':'Follow this route';
    followButton.setAttribute('aria-pressed',String(following));
  }
  followButton.addEventListener('click',async()=>{
    if(!selectedRoute||!window.TracksideDigest)return;
    followButton.disabled=true;
    try{await window.TracksideDigest.followBusRoute(selectedRoute.id,selectedRoute.name);}
    finally{followButton.disabled=false;paintFollow();}
  });
  window.addEventListener('trackside:watches-updated',paintFollow);
  function updateOverview(matching) {
    if (profile.style.display !== 'block' || !selectedRoute) return;
    paintFollow();
    const nearby = nearbyProjects();
    const visibleIds = matching ? new Set(matching.map(project=>project.id)) : null;
    const filtered = nearby.filter(project=>visibleIds ? visibleIds.has(project.id) : projectMatchesActiveFilters(project));
    const color = routeColor(selectedRoute);
    if (pickerRoute !== selectedRoute) {
      pickerRoute = selectedRoute;
      picker.open = false;
      stopChoice.replaceChildren(new Option('Choose a stop…',''));
      const stops = [...selectedRoute.stops].sort((a,b)=>String(a.name).localeCompare(String(b.name),'en',{numeric:true}));
      for (const stop of stops) stopChoice.add(new Option(proximity.stopLabel(stop)+' · '+stop.id,stop.id));
    }
    document.getElementById('busRouteDetailName').textContent = selectedRoute.name;
    for (const node of profile.querySelectorAll('.corridor-route-mark,.corridor-buffer-note')) node.style.setProperty('--corridor-color', color);
    renderAreaOverview('busRoute', 'busRouteDetailSummary', nearby, filtered, defaultNote, {
      kind: 'bus route', name: selectedRoute.name, localBus: { color, geometry: routeGeometry(selectedRoute), networkDetail, stops:selectedRoute.stops, routeId:selectedRoute.id },
      note: 'Distances are measured from project pins to mapped stops served by this route.'
    });
  }

  function selectRoute(id) {
    const route = routes.get(id);
    if (!route) return false;
    choosePrimary(route);
    return true;
  }

  function showOverview({ focus = true } = {}) {
    if (!selectedRoute) return false;
    window.TracksideLand.openContextProfile(profile);
    profile.style.display = 'block';
    updateProjectDetailActions();
    updateOverview();
    if (focus) {
      profile.closest('aside').scrollTop = 0;
      document.getElementById('busRouteDetailName').focus({ preventScroll: true });
    }
    return true;
  }

  async function openOverview(id) {
    await load();
    const route = routes.get(id);
    if (!route || window.TracksideWorkspacePreview?.activate('explore') === false) return false;
    document.querySelector('.shell.list-mode .view-switch [data-view="map"]')?.click();
    if(![selectedRoute?.id,secondRoute?.id].includes(route.id))showRouteContext=true;
    choosePrimary(route,true);
    setDiscoveryPanel(false);
    showOverview();
    render();
    return true;
  }

  select.addEventListener('change', () => {
    const route = routes.get(select.value);
    if (route) {
      showRouteContext=false;
      choosePrimary(route,true);
      setDiscoveryPanel(false);
      showOverview();
    } else removePrimaryRoute();
    render();
  });
  secondSelect.addEventListener('change',()=>{
    useRoutes(selectedRoute,routes.get(secondSelect.value),true);
    render();
  });
  viewButton.addEventListener('click', () => {
    setDiscoveryPanel(false);
    showOverview();
  });
  impactsButton.addEventListener('click', () => {
    if (selectedRoute) window.TracksideLocalBus.open(false, selectedRoute.id);
  });

  window.TracksideBusProjectFilter = {
    load, clear, removePrimaryRoute, clearSecondRoute, hideOverview, showOverview, openOverview, updateOverview, updateComparisonVisibility, distance, secondDistance, nearbyProjects, selectRoute,
    get route() { return selectedRoute; },
    routesAtStop(id) {
      const served = [];
      for (const route of routes.values()) {
        const stop = [...route.stops].find(s=>String(s.id)===String(id));
        if (stop) served.push({route,stop});
      }
      return served;
    },
    get secondRoute() { return secondRoute; },
    get bounds() { return overlay.getBounds(); },
    get hasRouteHighlight() { return overlay.getLayers().length > 0; },
    get searchRoutes() { return [...routes.values()].map(route=>({id:route.id,name:route.name})); },
    matches(project) {
      return !selectedRoute || distance(project) <= proximity.radiusMeters;
    },
    matchesSecond(project) {
      return secondDistance(project) <= proximity.radiusMeters;
    },
    async restore(id,otherId) {
      await load();
      const route = routes.get(id), other = routes.get(otherId);
      useRoutes(route || other,route ? other : null);
      if (!route || (otherId&&!other)) throw Error('A shared local bus route is unavailable.');
    }
  };
})();

/* Stop-specific context. This layer belongs to the open profile only. */
(function(){
'use strict';
const bus=window.TracksideBusProjectFilter,P=window.TracksideBusProximity;
const land=window.TracksideLand,G=window.TracksideLandCore,D=window.TracksideInfrastructureDates;
if(!bus||!land||!P||typeof map==='undefined')return;
const panel=node('section',null,'stop-overview');
panel.id='busStopDetail';
panel.style.display='none';
panel.setAttribute('aria-labelledby','stopOverviewName');
document.querySelector('aside.detail').append(panel);
const layers=L.layerGroup();
let current=null;
function node(tag,text,cls){
 const el=document.createElement(tag);
 if(text!=null)el.textContent=text;
 if(cls)el.className=cls;
 return el;
}
function button(label,action,cls='area-view-button'){
 const el=node('button',label,cls);
 el.type='button';
 el.addEventListener('click',action);
 return el;
}
function note(label){return node('p',label,'stop-note');}
function section(title){
 const el=node('section',null,'stop-group');
 el.append(node('h3',title));
 return el;
}
function link(text,url,cls='area-view-button'){
 const el=node('a',text,cls);
 el.href=url;el.target='_blank';el.rel='noopener noreferrer';
 return el;
}
function row(title,description,action,color){
 const el=node('div',null,'stop-entry');
 const label=button(title,action,'stop-record');
 if(color){
  const dot=node('i',null,'bus-development-dot');
  dot.style.backgroundColor=color;
  label.prepend(dot);
 }
 el.append(label,note(description));
 return el;
}
function dismiss(){
 if(!current)return;
 current=null;
 panel.style.display='none';
 layers.clearLayers();
 layers.remove();
 window.TracksideMapLegend?.refresh();
}
function backLabel(){
 const parent=current?.parent;
 if(!parent)return 'Back to results';
 return parent.number?'Back to Route '+parent.number:'Back to route';
}
function back(){
 const parent=current?.parent;
 if(parent&&bus.route?.id===parent.id){
  bus.showOverview();
  if(bus.bounds.isValid())map.fitBounds(bus.bounds.pad(.08),{padding:[24,24],maxZoom:15});
 }else clearDetailPanel();
 return true;
}
function area(){
 const {stop,route,parent}=current;
 return {panel,label:'stop '+stop.id,open:()=>open(stop,route.id,{fit:false,parent})};
}
function summaryRows(group,entries,build){
 const extra=node('details');
 if(entries.length>4)extra.append(node('summary','Show '+(entries.length-4)+' more'));
 entries.forEach((entry,i)=>(i<4?group:extra).append(build(entry)));
 if(entries.length>4)group.append(extra);
}
function showDevelopments(state){
 // Use the route filter's identical projected distance and housing rules, independent of Explore filters.
 const nearby=projects.filter(p=>p.isPublished!==false&&p.published!==false&&P.nearestStop(P.projectPoint(p.lng,p.lat),[state.stop]));
 const totals=TracksideAreaCore.summarize(nearby,displayStatus);
 const rows=P.routeDevelopments(totals.rows,[state.stop]);
 const group=section('Within ¼ mile');
 group.append(node('p',rows.length+' development'+(rows.length===1?'':'s')+(totals.known?' · '+totals.units.toLocaleString('en-US')+' known homes':'')));
 summaryRows(group,rows,({project:p,units,kind,status,distanceMeters})=>{
  const homes=kind==='master-plan'?'District total excluded':TracksideAreaCore.inactive(status)?'Excluded from total':units==null?'':units.toLocaleString('en-US')+' homes';
  const view=()=>show(p.id,true);
  const marker=L.circleMarker([p.lat,p.lng],{radius:7,color:'#fff',weight:2,fillColor:p.color,fillOpacity:1,bubblingMouseEvents:false});
  const label=rows.length<=3&&map.getSize().x>=690&&distanceMeters>100;
  marker.bindTooltip(node('span',p.name),{permanent:label,className:'stop-overview-label',
   direction:p.lng<state.center.lng?'left':'right',offset:[p.lng<state.center.lng?-8:8,0]}).on('click',view).addTo(layers);
  return row(p.name,[status,homes,P.feetLabel(distanceMeters)].filter(Boolean).join(' · '),view,p.color);
 });
 group.append(note('Straight-line distance from the stop. Includes nearby projects regardless of Explore filters.'));
 return group;
}
function showInfrastructure(state){
 const group=state.works,summary=state.summary;
 const results=land.sourceResults;
 if(!land.loadedAt||!results.some(s=>s.ok||s.cached))throw Error('No inventory available');
 const today=D.atlantaDay();
 const nearby=TracksideHereCore.analyze({center:state.center,radiusMeters:P.radiusMeters,infrastructure:land.infrastructureRows});
 const work=nearby.infrastructure.map(item=>{
  const r=item.record,timing=D.constructionOutlook(r,today);
  const soon=timing.group==='starts-next-90'||(timing.group==='permit-upcoming'&&G.dateRange(r.start)?.last<today+91*86400000);
  const active=['under-construction','estimated-current','permit-current'].includes(timing.group);
  return {...item,timing,soon,active};
 }).filter(x=>!['completed','inactive'].includes(x.timing.group)).sort((a,b)=>Number(b.active)-Number(a.active)||Number(b.soon)-Number(a.soon)||a.distance-b.distance);
 group.replaceChildren(node('h3','Infrastructure & utilities'));
 const partial=land.mapLayerStatus.partial||land.manualDateError;
 const key=work.filter(w=>w.soon||w.active);
 const permits=key.filter(x=>x.record.permit).length,starts=key.filter(x=>x.soon&&!x.record.permit).length;
 const estimated=key.filter(x=>x.timing.group==='estimated-current').length,now=key.length-permits-starts-estimated;
 const counts=[now&&now+' reported under construction',estimated&&estimated+' estimated work window'+(estimated===1?'':'s'),starts&&starts+' upcoming start'+(starts===1?'':'s'),permits&&permits+' permit window'+(permits===1?'':'s')].filter(Boolean);
 summary.textContent=counts.length?counts.join(' · ')+'. '+(key.some(w=>/sidewalk|crossing|pedestrian/i.test(w.record.category+' '+w.record.name))?'Check sidewalk continuity and crossing access.':'Check work limits and access to this stop.'):'No current or upcoming windows found in the available records.';
 if(partial){
  const problems=window.TracksideInfrastructureCache?.warning(results);
  summary.append(note(['Partial coverage.',problems,land.manualDateError].filter(Boolean).join(' ')));
  const retry=button('Retry sources',async()=>{
   retry.disabled=true;
   retry.textContent='Checking…';
   await land.loadInfrastructure(true);
   if(current===state)open(state.stop,state.route.id,{fit:false,parent:state.parent});
  },'area-view-button stop-retry');
  summary.append(retry);
 }
 const uncertain=work.filter(w=>['timing-unknown','timing-review'].includes(w.timing.group));
 if(uncertain.length)summary.append(note(uncertain.length+' with unknown or conflicting timing. '+(uncertain.some(w=>w.timing.issue==='overdue')?'Verify whether work has finished.':'')));
 if(!work.length)group.append(note('No nearby matches in the available mapped work.'));
 summaryRows(group,work,({record:r,distance,timing})=>{
  const view=()=>window.TracksideAreaNavigation.openStopWork(r);
  const pedestrian=/sidewalk|crossing|pedestrian/i.test(r.category+' '+r.name);
  const color=pedestrian?'#087e7c':r.permit?'#80459c':'#875323';
  state.symbols.set(pedestrian?'Sidewalk / crossing':r.permit?'Utility permit':'Other infrastructure',color);
  const style={color,weight:3,opacity:.88,fillOpacity:.1,dashArray:'5 5',interactive:false};
  L.geoJSON(r.geometry,{style,pointToLayer:(_,ll)=>L.circleMarker(ll,{...style,radius:5})}).addTo(layers);
  const el=row(r.name,[r.category,P.feetLabel(distance),timing.label].filter(Boolean).join(' · '),view,color);
  const range=G.constructionDates(r);
  if(range.start||range.finish)el.append(note(D.endpointLabel(r,'start')+' → '+D.endpointLabel(r,'finish')));
  if(r.permit)el.append(note('Permit only. Field work is unconfirmed.'));
  return el;
 });
 const coverage=D.permitCoverage(results,work.some(w=>w.record.permit));
 if(coverage)group.append(note(coverage));
 if(nearby.unlocatedInfrastructure)group.append(note('Records without mapped locations are excluded.'));
 window.TracksideMapLegend?.refresh();
}
function showSites(state,sites){
 const group=state.sites;
 const matches=TracksideHereCore.analyze({center:state.center,radiusMeters:P.radiusMeters,sr2t:sites}).sr2t;
 group.replaceChildren(node('h3','Safe Routes to Transit'));
 if(!matches.length)group.append(note('No published sites with a mapped stop in this radius.'));
 summaryRows(group,matches,({record:site,distance})=>{
  const view=()=>window.TracksideSR2T.open(false,site.site_id);
  const p=site.profile;
  for(const pt of site.positions){
   if(map.distance(state.center,pt)>P.radiusMeters)continue;
   L.circleMarker(pt,{radius:9,color:'#ad6300',weight:3,fillOpacity:.18,bubblingMouseEvents:false})
    .bindTooltip(node('span',p.name)).on('click',view).addTo(layers);
  }
  const el=row(p.name,[p.status,p.phase,P.feetLabel(distance)+' to linked stop'].filter(Boolean).join(' · '),view,'#ad6300');
  const improvements=[...new Set((p.improvements||[]).map(item=>[item.type,item.state].filter(Boolean).join(' · ')).filter(Boolean))];
  if(improvements.length)el.append(note(improvements.join(', ')));
  if(G.dateRange(p.start_date)||G.dateRange(p.finish_date))el.append(note([p.date_certainty||'Timing unverified',G.dateLabel(p.start_date)+' – '+G.dateLabel(p.finish_date)].join(' · ')));
  return el;
 });
 state.hasSites=matches.length>0;
 window.TracksideMapLegend?.refresh();
}
function open(stop,routeId,{fit=true,parent=bus.route}={}){
 const served=bus.routesAtStop(stop.id);
 const match=served.find(s=>s.route.id===routeId)||served[0];
 if(!match)return false;
 stop=match.stop;
 const route=match.route,center={lat:stop.latitude,lng:stop.longitude};
 if(window.TracksideWorkspacePreview?.activate('explore')===false)return false;
 map.closePopup();
 dismiss();
 land.openContextProfile(panel);
 const state=current={stop,route,parent,center,symbols:new Map()};
 panel.style.display='block';
 const heading=node('h2',P.stopLabel(stop));
 heading.id='stopOverviewName';heading.tabIndex=-1;
 const routeRow=node('div',null,'stop-route');
 const routeBox=node('div',null,'stop-route-box');
 const previewNote=node('p',null,'stop-note');
 previewNote.setAttribute('role','status');
 const pathLayer=L.layerGroup();
 const openRoute=button('',()=>bus.openOverview(state.route.id));
 function preview(active){
  state.route=active;
  const color=/^#?[a-f0-9]{6}$/i.test(active.color)?'#'+active.color.replace('#',''):'#174a83';
  state.color=color;
  routeRow.style.setProperty('--stop-route',color);
  pathLayer.clearLayers();
  for(const geometry of active.alignments)L.geoJSON(geometry,{style:{color,opacity:.9,weight:3,interactive:false}}).addTo(pathLayer);
  openRoute.textContent=active.number?'Open Route '+active.number:'Open route';
  previewNote.hidden=!parent||active.id===parent.id;
  previewNote.textContent=previewNote.hidden?'':'Project filter stays on Route '+parent.number+' until you open Route '+active.number+'.';
 }
 if(served.length===1)routeRow.append(node('strong',route.name));
 else{
  const select=node('select');
  select.id='stopRoutePreview';
  const label=node('label','Preview a route at this stop','stop-preview-label');
  label.htmlFor=select.id;
  routeBox.append(label);
  for(const item of served)select.add(new Option(item.route.name,item.route.id));
  select.value=route.id;
  select.addEventListener('change',()=>{
   preview(served[select.selectedIndex].route);
   window.TracksideMapLegend?.refresh();
  });
  routeRow.append(select);
 }
 routeBox.append(routeRow,previewNote);
 const actions=node('div',null,'stop-actions');
 actions.append(link('Street View ↗','https://www.google.com/maps/@?api=1&map_action=pano&viewpoint='+center.lat+','+center.lng),
  openRoute);
 const upcoming=node('div',null,'stop-upcoming');
 state.summary=node('div','Checking published schedules…');
 state.summary.setAttribute('role','status');
 upcoming.append(node('strong','Now & next 90 days'),state.summary);
 state.works=section('Infrastructure & utilities');
 state.works.append(note('Checking public inventories…'));
 state.sites=section('Safe Routes to Transit');
 state.sites.append(note('Checking mapped SR2T sites…'));
 const circle=L.circle(center,{radius:P.radiusMeters,color:'#3173bb',weight:2,dashArray:'7 6',fillOpacity:.055,interactive:false}).addTo(layers);
 preview(route);
 pathLayer.addTo(layers);
 panel.replaceChildren(node('div','Bus stop · '+stop.id,'stop-eyebrow'),heading,routeBox,actions,upcoming,showDevelopments(state),state.works,state.sites);
 layers.addTo(map);
 L.circleMarker(center,{radius:9,weight:3,color:'white',fillColor:'#123962',fillOpacity:1,pane:'markerPane',interactive:false})
  .bindTooltip(node('strong',P.stopLabel(stop)),{permanent:true,direction:map.getSize().x<560?'top':'right',offset:map.getSize().x<560?[0,-11]:[11,0],className:'stop-overview-label'}).addTo(layers);
 updateProjectDetailActions();
 document.getElementById('workspaceBack').textContent=backLabel();
 panel.closest('aside').scrollTop=0;
 heading.focus({preventScroll:true});
 if(fit)requestAnimationFrame(()=>{
  if(current!==state)return;
  map.invalidateSize({pan:false});
  map.fitBounds(circle.getBounds(),{padding:[26,36],maxZoom:17,animate:false});
 });
 land.loadInfrastructure().then(()=>{if(state===current)showInfrastructure(state);}).catch(()=>{
  if(state!==current)return;
  state.summary.textContent='Work schedules unavailable.';
  state.works.replaceChildren(node('h3','Infrastructure & utilities'),note('Infrastructure sources unavailable. Reopen the stop to retry.'));
 });
 window.TracksideSR2T.publicLocations().then(sites=>{if(state===current)showSites(state,sites);}).catch(()=>{
  if(state===current)state.sites.replaceChildren(node('h3','Safe Routes to Transit'),note('SR2T coverage unavailable. Reopen the stop to retry.'));
 });
 return true;
}
function restoreSharedStop({id,routeId}){
 const match=bus.routesAtStop(id).find(item=>String(item.route.id)===routeId);
 return !!match&&open(match.stop,match.route.id,{fit:false});
}
window.TracksideStopOverview={open,dismiss,back,backLabel,area,restoreSharedStop,
 get selection(){return current?{type:'bus-stop',id:String(current.stop.id),routeId:String(current.route.id)}:null;},
 get legendRows(){
 if(!current)return [];
 const rows=[{kind:'line',label:current.route.name,color:current.color},{kind:'dash',label:'¼ mile from stop',color:'#3173bb'}];
 for(const [label,color] of current.symbols)rows.push({kind:'dash',label,color});
 if(current.hasSites)rows.push({kind:'ring',label:'SR2T',color:'#ad6300'});
 return rows;
}};
})();
