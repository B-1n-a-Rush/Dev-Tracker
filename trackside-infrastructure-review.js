/* Mount shared source findings only within the authenticated admin workspace. */
(function () {
  'use strict';
  const section = document.getElementById('adminInfrastructureReview');
  const host = document.getElementById('adminInfrastructureReviewHost');
  if (!section || !host) return;
  let queue, unmount, pending = false, generation = 0;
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

  async function openMap(findings, requested) {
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
      const tab = document.querySelector('[data-ws-admin="adminInfrastructureReview"]');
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
      let entries = [];
      function setFindings(rows) {
        entries = rows.filter(row => projects.get(row.infrastructure_id)?.geometry);
        picker.replaceChildren();
        layers.clearLayers();
        const shapes = new Map();
        for (const row of entries) {
          const project = projects.get(row.infrastructure_id);
          picker.add(new Option(row.project_name+' · '+row.source_name,row.id));
          if (shapes.has(project.id)) continue;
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
        const unmapped = rows.length - entries.length;
        status.textContent = entries.length ? entries.length+' on map'+(unmapped ? ' · '+unmapped+' without map locations' : '') :
          rows.length ? 'The remaining findings can be reviewed in the queue.' : 'No more findings in this view.';
      }

      function select(id, fit = true) {
        if (reviewMap !== session) return;
        const row = entries.find(item => item.id === id);
        const project = land.infrastructureRows.find(item => item.id === row?.infrastructure_id);
        if (!project) return;
        picker.value = id;
        session.panel?.remove();
        const panel = element('section');
        panel.className = 'infra-review-map-panel';
        panel.setAttribute('aria-label','Review infrastructure source evidence');
        panel.tabIndex = -1;
        session.panel = panel;
        const card = queue.mapCard(row,{panel,onStale:returnToQueue,onSaved(rows,next) {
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
    closeMap,
    exitMap,
    get profileOpen() { return Boolean(reviewMap?.panel?.isConnected); },
    get mapOpen() { return Boolean(reviewMap); },
    sync(active) {
      section.hidden = !active;
      if (active) return;
      closeMap();
      selected = false;
      generation++;
      pending = false;
      queue?.destroy();
      unmount?.();
      queue = unmount = null;
      host.replaceChildren();
    },
    select(showing) {
      if (!showing || section.hidden) {
        selected = false;
        return;
      }
      if (selected) return;
      selected = true;
      if (queue) {
        void queue.refresh();
        return;
      }
      const findings = document.createElement('div');
      host.append(findings);
      queue = window.TracksideInfrastructureQueue.mount(findings,openMap);
      showSnapshotTools(host);
    }
  };
  window.TracksideInfrastructureReview.sync(supabaseAdmin && !pendingInviteActivation);
})();
