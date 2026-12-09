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
  const watchCoverage = document.createElement('p');
  watchCoverage.id = 'busRouteWatchCoverage';
  watchCoverage.className = 'overview-actions-note';
  watchCoverage.textContent = 'Development and infrastructure';
  followButton.setAttribute('aria-describedby', watchCoverage.id);
  actions.add(profile, 'follow', followButton, watchCoverage);

  const impactsButton = document.createElement('button');
  impactsButton.type = 'button';
  impactsButton.id = 'busRouteConstructionImpacts';
  impactsButton.textContent = 'Construction impacts';
  actions.add(profile, 'construction', impactsButton);
  installRouteContextToggle(profile);
  document.getElementById('corridorDetail').after(profile);
  const viewButton = document.createElement('button');
  viewButton.id = 'openBusFilterOverview';
  viewButton.type = 'button';
  viewButton.className = 'area-view-button';
  viewButton.textContent = 'Open route overview';
  viewButton.hidden = true;
  select.parentElement.after(viewButton);

  let networkKey = '', checkedAt = 0, loading, selectedRoute, secondRoute;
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
    document.getElementById('busRouteDetailName').textContent = selectedRoute.name;
    for (const node of profile.querySelectorAll('.corridor-route-mark,.corridor-buffer-note')) node.style.setProperty('--corridor-color', color);
    renderAreaOverview('busRoute', 'busRouteDetailSummary', nearby, filtered, defaultNote, {
      kind: 'bus route', name: selectedRoute.name, localBus: { color, geometry: routeGeometry(selectedRoute) },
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
