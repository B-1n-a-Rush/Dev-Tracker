/* Mount shared source findings only within the authenticated admin workspace. */
(function () {
  'use strict';
  const section = document.getElementById('adminInfrastructureReview');
  const host = document.getElementById('adminInfrastructureReviewHost');
  if (!section || !host) return;
  const activitySection=document.getElementById('adminConstructionActivity');
  const activityHost=document.getElementById('adminConstructionActivityHost');
  let queue, activityQueue, unmount, pending = false, generation = 0;
  let reviewMap = null;
  let selected = false;

  function element(tag, text) {
    const item = document.createElement(tag);
    if (text) item.textContent = text;
    return item;
  }

  function action(text, handler) {
    const control = element('button',text);
    control.type = 'button';
    control.className = 'history-refresh';
    control.addEventListener('click',handler);
    return control;
  }

  function clearReviewProfile(session) {
    if (!session.panel) return;
    window.TracksideLand.closeInfrastructureReview(session.panel);
    session.panel.remove();
    session.panel = null;
  }

  function closeMap() {
    const session = reviewMap;
    if (!session) return;
    reviewMap = null;
    session.layers.remove();
    clearReviewProfile(session);
    session.bar.remove();
  }

  function exitMap() {
    closeMap();
    map.getContainer?.().focus({preventScroll:true});
  }

  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !reviewMap ||
      document.querySelector('.modal.open,dialog[open]:modal')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    exitMap();
  }, true);

  // No admin finding, review note or decision leaves this page. The worker
  // only receives public project geometry and published transit locations.
  function screenContext(input,signal) {
    return new Promise((resolve,reject)=>{
      const worker=new Worker('./trackside-bus-worker.js?v=20261221-discovery');
      function finish(error,value) {
        clearTimeout(timer);
        signal.removeEventListener('abort',cancel);
        worker.terminate();
        if(error)reject(error);else resolve(value);
      }
      function cancel(){finish(Error('Review closed'));}
      const timer=setTimeout(()=>finish(Error('Transit screening timed out')),30000);
      if(signal.aborted)return cancel();
      signal.addEventListener('abort',cancel,{once:true});
      worker.onmessage=({data})=>finish(data.error,data.result);
      worker.onerror=()=>finish(Error('Transit screening unavailable'));
      try{worker.postMessage({type:'review-context',...input});}catch(error){finish(error);}
    });
  }

  async function activeNetwork() {
    const api=window.tracksideSupabase;
    const current=(await api.listLocalBusNetworks()).find(item=>item.is_active);
    if(!current||!window.TRACKSIDE_BUS_MODE_REFERENCE)throw Error('No active bus network');
    const loaded=window.TracksideLocalBus?.network;
    const network=loaded?.fingerprint===current.fingerprint?loaded:await api.getLocalBusNetwork(current.fingerprint);
    if(!network?.data?.routes?.length)throw Error('No active routes');
    return {data:network.data,reference:window.TRACKSIDE_BUS_MODE_REFERENCE,overrides:current.mode_overrides??network.mode_overrides};
  }

  async function reviewContext(findings,force,signal,activityOnly=false) {
    const land=window.TracksideLand,dates=window.TracksideInfrastructureDates;
    const [inventory,network,locations]=await Promise.allSettled([
      land.loadInfrastructure(force),activeNetwork(),Promise.resolve().then(()=>window.TracksideSR2T.publicLocations(force))
    ]);
    if(signal.aborted)return;
    if(inventory.status==='rejected'||!land.loadedAt||!land.sourceResults.some(s=>s.ok||s.cached))
      throw Error('Infrastructure inventory unavailable');
    const warnings=[],rows=land.infrastructureRows;
    const missing=land.sourceResults.filter(s=>!s.ok||s.truncated);
    if(missing.length)warnings.push('Incomplete or cached feeds: '+missing.map(s=>s.source.name).join(', '));
    if(land.manualDateError)warnings.push(land.manualDateError);
    if(window.TracksideGdotSchedules?.failed)warnings.push('Some GDOT schedules could not refresh.');
    const input={...network.value,sites:[],corridors:[],projects:[]};
    if(!network.value)warnings.push('Local routes and stops unavailable.');
    if(!locations.value)warnings.push('SR2T locations unavailable.');
    for(const site of locations.value||[]) {
      if(!site.is_published||site.removed_at||!site.positions?.length)continue;
      input.sites.push({id:site.site_id,name:site.profile?.name,points:site.positions.map(p=>[p.lng,p.lat])});
    }
    if(locations.value?.some(s=>!s.positions?.length))warnings.push('Some SR2T sites lack mapped stops.');
    for(const r of brtArtRoutes){
      if(r.isPublished===false||isExistingTransitRoute(r))continue;
      const lines=routePointParts(r).filter(line=>line.length>1).map(line=>line.map(([lat,lng])=>[lng,lat]));
      if(lines.length)input.corridors.push({name:r.name,id:r.remoteId||r.name,geometry:{type:'MultiLineString',coordinates:lines}});
    }
    if(!input.corridors.length)warnings.push('Capital alignments unavailable.');
    const today=dates.atlantaDay(),byId=new Map(),problems=[],linked=new Set();
    const stats={checked:0,unlocated:0,held:0};
    for(const project of rows){
      const timing=dates.constructionOutlook(project,today);
      const record={project,timing};
      byId.set(project.id,record);
      if(project.gdotId)byId.set(project.gdotId,record);
      for(const arc of project.arcReferences||[])byId.set(arc.id,record);
      if(project.possibleMatches?.length){stats.held++;continue;}
      stats.checked++;
      if(!project.geometry)stats.unlocated++;
      if(!activityOnly&&timing.issue){problems.push(record);linked.add(record);}
    }
    for(const row of findings){
      const item=byId.get(row.infrastructure_id);
      if(item)linked.add(item);
    }
    for(const {project} of linked){
      if(project.possibleMatches?.length)continue;
      input.projects.push({id:project.id,geometry:project.workLimitsGeometry||project.footprintGeometry||project.geometry});
    }
    try{
      const result=await screenContext(input,signal);
      for(const match of result)byId.get(match.id).near=match;
    }catch{warnings.push('Transit proximity could not be checked.');}
    return {byId,problems,warnings,stats};
  }

  async function openMap(findings, requested, activityOnly=false) {
    const page=activityOnly?'adminConstructionActivity':'adminInfrastructureReview';
    const owner=activityOnly?activityQueue:queue;
    if (section.hidden) return;
    closeMap();
    if (typeof TracksideDiscoveryReview !== 'undefined') TracksideDiscoveryReview.stopReviewMap();
    const land = window.TracksideLand;
    const layers = L.featureGroup().addTo(map);
    const bar = element('section');
    bar.className = 'automation-map-review infra-review-map-bar';
    bar.setAttribute('aria-label','Infrastructure map review');
    const picker = element('select');
    picker.setAttribute('aria-label','Infrastructure finding');
    picker.hidden = true;
    const status = element('span','Loading infrastructure projects…');
    status.setAttribute('role','status');
    function returnToQueue() {
      closeMap();
      openAuthModal();
      const tab = document.querySelector('[data-ws-admin="'+page+'"]');
      tab?.click();
      tab?.focus();
    }
    const back = action('Back to queue',returnToQueue);
    const exit = action('Exit map review',exitMap);
    exit.setAttribute('aria-keyshortcuts','Escape');
    bar.append(element('strong','Infrastructure review'),exit,picker,status,back);
    mapArea.append(bar);
    const session = {layers,bar,panel:null};
    reviewMap = session;
    closeAuthModal();
    setPage('explore');
    document.querySelector('[data-view="map"]')?.click();
    exit.focus();

    try {
      await land.loadInfrastructure();
      if (reviewMap !== session || section.hidden) return;
      const projects = new Map(land.infrastructureRows.map(project => [project.id,project]));
      for (const project of land.infrastructureRows) {
        if (project.gdotId) projects.set(project.gdotId,project);
        for (const arc of project.arcReferences||[]) projects.set(arc.id,project);
      }
      let entries = [];
      function setFindings(rows) {
        // A requested unmapped record can still open its date editor. Do not
        // draw a placeholder or try to fit bounds for it.
        entries = rows.filter(row => projects.get(row.infrastructure_id)?.geometry ||
          (row.id===requested?.id && projects.has(row.infrastructure_id)));
        picker.replaceChildren();
        layers.clearLayers();
        const shapes = new Map();
        for (const row of entries) {
          const project = projects.get(row.infrastructure_id);
          picker.add(new Option(row.project_name+' · '+(row.group?.members.length>1?row.group.members.length+' findings':row.source_name),row.id));
          if (shapes.has(project.id)||!project.geometry) continue;
          const shape = L.geoJSON(project.geometry,{
            style:{color:'#1d60a3',weight:7,opacity:.8},
            pointToLayer:(_,point) => L.circleMarker(point,{radius:8,weight:3,color:'#1d60a3',fillOpacity:.8}),
            bubblingMouseEvents:false
          }).addTo(layers);
          shapes.set(project.id,shape);
          shape.bindTooltip(element('span',row.project_name));
          shape.on('click',() => select(row.id));
        }
        picker.hidden = !entries.length;
        const mapped=entries.filter(row=>projects.get(row.infrastructure_id)?.geometry).length;
        const unmapped=rows.length-mapped;
        status.textContent = entries.length ? mapped+' on map'+(unmapped ? ' · '+unmapped+' without map locations' : '') :
          rows.length ? 'The remaining findings can be reviewed in the queue.' : 'No more findings in this view.';
      }

      function select(id, fit = true) {
        if (reviewMap !== session) return;
        const row = entries.find(item => item.id === id);
        const project = row && projects.get(row.infrastructure_id);
        if (!project) return;
        picker.value = id;
        session.panel?.remove();
        const panel = element('section');
        panel.className = 'infra-review-map-panel';
        panel.setAttribute('aria-label','Review infrastructure source evidence');
        panel.tabIndex = -1;
        session.panel = panel;
        const card = owner.mapCard(row,{panel,onStale:returnToQueue,onSaved(rows,next) {
          if (reviewMap !== session || session.panel !== panel) return;
          setFindings(rows);
          const target = entries.find(item => item.id === next?.id) || entries.find(item => item.id !== id);
          if (target) select(target.id);
          else {
            clearReviewProfile(session);
            back.focus();
          }
        }});
        const controls = element('div');
        controls.className = 'infra-review-header-actions';
        controls.append(action('Exit map review',exitMap));
        panel.append(controls,card);
        land.focusInfrastructure(project,{fit,reviewPanel:panel});
        panel.focus({preventScroll:true});
      }

      const records = requested && !findings.some(row => row.id === requested.id) ? [requested,...findings] : findings;
      setFindings(records);
      picker.addEventListener('change',() => select(picker.value));

      requestAnimationFrame(() => {
        if (reviewMap !== session || !entries.length) return;
        map.invalidateSize();
        if (requested && entries.some(row => row.id === requested.id)) select(requested.id);
        else {
          const bounds = layers.getBounds();
          if (bounds.isValid()) map.fitBounds(bounds,{padding:[48,48],maxZoom:16});
          select(entries[0].id,false);
        }
      });
    } catch (error) {
      if (reviewMap === session) status.textContent = 'Could not open map review. '+error.message;
    }
  }

  function showSnapshotTools(container) {
    const details = document.createElement('details');
    details.className = 'land-raw infra-review-file';
    const title = document.createElement('summary');
    title.textContent = 'Atlanta DOT GIS snapshot tools';
    const body = document.createElement('div');
    details.append(title, body);
    container.append(details);
    details.addEventListener('toggle', async () => {
      if (!details.open || unmount || pending || section.hidden) return;
      const ticket = generation;
      pending = true;
      body.textContent = 'Loading snapshot tools…';
      try {
        await window.TracksideEditorReact.load();
        if (ticket !== generation || section.hidden) return;
        body.replaceChildren();
        unmount = window.TracksideShapeReact.infrastructureReview(body, async () => {
          if (section.hidden) return null;
          const session = await window.tracksideSupabase?.getSession();
          return section.hidden ? null : session?.access_token || null;
        });
      } catch {
        if (ticket === generation) body.textContent = 'Could not open the snapshot tools. Reopen this section to retry.';
      } finally {
        if (ticket === generation) pending = false;
      }
    });
  }

  window.TracksideInfrastructureReview = {
    showScheduleChecks(ids){
      if(supabaseAdmin&&!pendingInviteActivation&&!section.hidden)queue?.showScheduleChecks(ids);
    },
    closeMap,
    exitMap,
    get profileOpen() { return Boolean(reviewMap?.panel?.isConnected); },
    get mapOpen() { return Boolean(reviewMap); },
    sync(active) {
      section.hidden = !active;
      window.TracksideSourceAdmin?.sync(active);
      if(activitySection)activitySection.hidden=!active||!(window.tracksideSupabase?.sharedReviewEnabled||window.tracksideSupabase?.activityEnabled||window.TracksideInfrastructureQueue?.localPilot);
      if (active) return;
      closeMap();
      selected = false;
      generation++;
      pending = false;
      queue?.destroy();
      activityQueue?.destroy();
      activityQueue=null;
      activityHost?.replaceChildren();
      unmount?.();
      queue = unmount = null;
      host.replaceChildren();
    },
    select(showing,showActivity=false) {
      if(showActivity&&!section.hidden&&activitySection&&!activitySection.hidden){
        if(selected==='activity')return;
        selected='activity';
        if(!window.TracksideActivity){
          const link=element('a','Open the local pilot ↗');
          link.href='http://127.0.0.1:4219/';link.target='_blank';link.rel='noopener noreferrer';link.className='land-link';
          activityHost.replaceChildren(element('h3','Construction activity'),element('p','The activity report is available in the local pilot. Sign in there and choose Construction activity in Admin.'),link);
        }else if(activityQueue)void activityQueue.refresh();
        else activityQueue=window.TracksideInfrastructureQueue.mount(activityHost,
          (rows,requested)=>openMap(rows,requested,true),(rows,force,signal)=>reviewContext(rows,force,signal,true),true);
        return;
      }
      if (!showing || section.hidden) {
        selected = false;
        return;
      }
      if (selected==='projects') return;
      selected = 'projects';
      if (queue) {
        void queue.refresh();
        return;
      }
      const findings = document.createElement('div');
      host.append(findings);
      queue = window.TracksideInfrastructureQueue.mount(findings,openMap,reviewContext);
      showSnapshotTools(host);
    }
  };
  window.TracksideInfrastructureReview.sync(supabaseAdmin && !pendingInviteActivation);
})();
