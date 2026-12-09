/* Shared administrator inbox for infrastructure source verification. */
(function () {
  'use strict';
  const decisions = {
    pending:'Needs review',
    agency_confirmation:'Needs agency confirmation',
    verified_update:'Use verified update',
    keep_current:'Keep current'
  };
  const kinds = {discrepancy:'Source discrepancy',new:'New source record',changed:'Source change',missing:'Missing from source',reverted:'Source reversal'};
  const pageSize = 25;
  function node(tag, className, text) {
    const result = document.createElement(tag);
    if (className) result.className = className;
    if (text) result.textContent = text;
    return result;
  }
  function button(text, action) {
    const result = node('button', 'history-refresh', text);
    result.type = 'button';
    result.addEventListener('click', action);
    return result;
  }
  function values(value) {
    return Array.isArray(value) && value.length ? value.map(item => item == null ? 'Unpublished' : item).join(' / ') : '—';
  }
  function safeSourceUrl(value) {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
    } catch { return null; }
  }

  function sourceLink(value, label = 'Open source ↗') {
    const href = safeSourceUrl(value);
    if (!href) return null;
    const link = node('a','land-link',label);
    link.href = href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    return link;
  }


  function sourceConfidence(row) {
    // A review score measures the evidence for using the incoming value.
    // It is separate from the certainty an agency assigns to its dates.
    if (row.kind === 'discrepancy') return {score:35, detail:'The sources differ. Confirm the phase or dates with the agency before using either value.'};
    if (['missing','reverted'].includes(row.kind)) return {score:25, detail:'The source record disappeared or a prior change reversed. Its current status needs confirmation.'};
    if (row.comparisons?.some(item => item.after?.some(value => value != null && value !== ''))) {
      return {score:65, detail:'One source publishes an incoming value. Verify it against the current project record.'};
    }
    return {score:null, detail:'There is too little evidence to score this finding.'};
  }

  function atlantaGisLink(row) {
    const match = /^atl-capital:([a-z0-9-]+)$/i.exec(row.infrastructure_id || '');
    const source = window.TracksideLand?.infrastructureSources?.find(item => item.id === 'atl-capital');
    if (!match || !source || row.source_name !== 'Atlanta DOT project pages') return null;
    const query = new URL(source.url + '/query');
    query.search = new URLSearchParams({
      where: "PROJECT_NUMBER = '" + match[1] + "'",
      outFields: 'PROJECT_NUMBER,FUNDING_PROJECT_NAME,RATL_STATUS,CONSTRUCTION_START_DATE,CONSTRUCTION_COMPLETION_DATE,LAST_UPDATE',
      returnGeometry: 'false',
      f: 'pjson'
    });
    return sourceLink(query.href, 'Open Atlanta DOT GIS record ↗');
  }


  function fieldLabel(text, input) {
    const label = node('label', 'land-field', text);
    label.append(input);
    return label;
  }

  function mount(host, openMap) {
    const api = window.tracksideSupabase;
    const dates = window.TracksideInfrastructureDates;
    const landCore = window.TracksideLandCore;
    const drafts = new Map();
    let active = true;
    let rows = [];
    let limit = pageSize;
    let currentId;
    let loaded = false;
    let loading = false;
    let saving = false;
    let loadError = '';
    let notice = '';

    const header = node('header','proposal-heading infra-review-head');
    const title = node('div');
    title.append(node('h3','','Infrastructure Review'),
      node('p','','Compare agency evidence and publish verified phase and construction date decisions.'));
    const refreshButton = button('Refresh', () => refresh());
    const headerActions = node('div','infra-review-header-actions');
    const mapButton = openMap && button('Review on map', () => openMap(filteredRows()));
    if (mapButton) headerActions.append(mapButton);
    headerActions.append(refreshButton);
    header.append(title,headerActions);
    const message = node('p','data-health-empty');
    message.setAttribute('role','status');
    const controls = node('div','data-health-controls infra-review-controls');
    const search = node('input');
    search.type = 'search';
    search.placeholder = 'Search by project, source, or ID';
    search.setAttribute('aria-label','Search infrastructure findings');
    const filter = node('select');
    filter.setAttribute('aria-label','Filter infrastructure findings');
    filter.add(new Option('Needs review','pending'));
    filter.add(new Option('Needs agency confirmation','agency_confirmation'));
    filter.add(new Option('Open source conflicts','conflicts'));
    filter.add(new Option('Reviewed','reviewed'));
    filter.add(new Option('All findings','all'));
    filter.add(new Option('Verified only','verified_update'));
    filter.add(new Option('Kept current only','keep_current'));
    const list = node('div','proposal-list infra-review-list');
    controls.append(search,filter);
    host.append(header,message,controls,list);
    for (const [control,event] of [[search,'input'],[filter,'change']]) {
      control.addEventListener(event, () => {
        limit = pageSize;
        currentId = null;
        notice = '';
        render();
      });
    }

    const pending = row => row.decision === 'pending';
    const awaitingAgency = row => row.decision === 'agency_confirmation';
    const reviewed = row => !pending(row) && !awaitingAgency(row);
    function filteredRows() {
      const query = search.value.trim().toLowerCase();
      return rows.filter(row => {
        if (query && ![row.project_name,row.source_name,row.infrastructure_id,row.reason].some(value => value?.toLowerCase().includes(query))) return false;
        if (filter.value === 'all') return true;
        if (filter.value === 'reviewed') return reviewed(row);
        if (filter.value === 'conflicts') return row.kind === 'discrepancy' && !reviewed(row);
        return row.decision === filter.value;
      });
    }

    function updateHeader() {
      refreshButton.disabled = loading || saving;
      search.disabled = filter.disabled = saving;
      if (mapButton) mapButton.disabled = loading || saving || !filteredRows().some(row => row.infrastructure_id);
      if (loading) message.textContent = 'Loading infrastructure findings…';
      else if (loadError) message.textContent = loadError;
      else {
        const counts = rows.filter(pending).length+' to review · '+rows.filter(awaitingAgency).length+' awaiting agency confirmation · '+rows.filter(reviewed).length+' reviewed';
        message.textContent = notice ? notice+' '+counts : counts;
      }
    }

    function finding(row, mapReview, expanded = false) {
      const card = node('details','proposal-item infra-review-item');
      const summary = node('summary','proposal-title-row');
      const names = node('span','data-health-project proposal-title',row.project_name);
      names.append(node('span','data-health-meta',row.source_name + (row.infrastructure_id ? ' · '+row.infrastructure_id.split(':').slice(1).join(':') : '')));
      const badges = node('span','proposal-title-tools');
      const state = node('span','data-health-badge infra-review-decision',decisions[row.decision]);
      state.setAttribute('data-decision',row.decision);
      badges.append(node('span','data-health-badge',kinds[row.kind] || 'Source finding'),state);
      const assessment = sourceConfidence(row);
      if (assessment.score !== null) {
        badges.append(node('span','proposal-confidence '+(assessment.score < 50 ? 'low' : 'medium'),
          'Evidence confidence '+assessment.score+'/100'));
      }
      summary.append(names,badges);

      const context = node('div','infra-review-context');
      context.append(node('strong','proposal-section-label','Why it was flagged'),
        node('p','',row.reason),node('p','proposal-summary',assessment.detail));
      const date = new Date(row.checked_at);
      if (!Number.isNaN(date.getTime())) {
        const checked = new Intl.DateTimeFormat('en-US',{dateStyle:'medium',timeZone:'America/New_York'}).format(date);
        context.append(node('p','history-meta','Source checked '+checked));
      }
      card.append(summary,context);

      const comparisonSection = node('section','infra-review-schedule');
      comparisonSection.append(node('h4','','Changed-field comparison'));
      const schedule = dates.findingSchedule(row);
      const dateEvidence = new Map(schedule.map(item => [item.evidence,item]));
      const editable = !!row.infrastructure_id && !['missing','reverted'].includes(row.kind);
      const conflict = row.kind === 'discrepancy';
      const phaseComparisons = (row.comparisons || []).filter(item =>
        /^(?:(?:published|project|construction) phase|phase|RATL_STATUS|current stage(?: of project)?|current_stage_of_project|(?:project|published|current) status|status)$/i.test(item.field || item.label));
      const phaseEvidence = phaseComparisons.length === 1 ? phaseComparisons[0] : null;
      const phaseChoice = node('select','infra-review-phase-decision');
      const phaseOptions = new Map();
      const phaseOption = (key,label,evidence,url) => {
        const value = evidence?.length === 1 ? String(evidence[0] ?? '').trim() : '';
        if (!url || !value || value.length > 400 || /^(?:tbd|tba|unknown|not published|unpublished)$/i.test(value)) return;
        const option = new Option(label+' — '+value,key);
        phaseOptions.set(key,{value,url,option});
        phaseChoice.add(option);
      };
      const gis = atlantaGisLink(row);
      const isProjectPage = row.source_name === 'Atlanta DOT project pages';
      let currentPhaseCell;
      if (editable && phaseEvidence) {
        phaseChoice.add(new Option('Choose a decision','pending'));
        phaseChoice.add(new Option('Keep current Tracker phase','keep'));
        if (gis) phaseOption('gis','Use GIS phase',phaseEvidence.before,gis.href);
        phaseOption('incoming',isProjectPage ? 'Use project page phase' :
          /\bgis\b/i.test(row.source_name) ? 'Use GIS phase' : 'Use source phase',
          phaseEvidence.after,safeSourceUrl(row.source_url));
      }
      const editors = new Map();
      const currentCells = new Map();
      let baseline;
      let loadedProfile = false;
      let loadingProfile = false;
      let busy = false;
      let stale = false;
      let finished = false;
      let draft = drafts.get(row.id);
      if (!draft || draft.version !== row.review_version) {
        draft = {version:row.review_version, note:row.review_note || '', dates:{}, phase:'pending'};
      }
      const canReviewPhase = phaseOptions.size > 0;
      if (canReviewPhase) phaseChoice.value = draft.phase;
      const profileStatus = node('p','land-message');
      profileStatus.setAttribute('role','status');

      for (const comparison of row.comparisons || []) {
        const entry = dateEvidence.get(comparison);
        const group = node('div','infra-review-date');
        const valuesRow = node('dl','infra-review-date-values');
        group.append(node('h5','',comparison.label),valuesRow);
        function cell(label,value) {
          const item = node('div');
          const data = node('dd','',value);
          item.append(node('dt','',label),data);
          valuesRow.append(item);
          return data;
        }
        if (entry && editable) currentCells.set(entry.endpoint,cell('Current Tracker date','Open finding to load'));
        if (comparison === phaseEvidence && canReviewPhase) currentPhaseCell = cell('Current Tracker phase','Open finding to load');
        cell(row.previous_label,values(comparison.before));
        cell(row.incoming_label,values(comparison.after));
        if (entry && editable) {
          const {endpoint} = entry;
          const selected = draft.dates[endpoint] || {};
          const choice = node('select');
          choice.className = 'infra-review-date-decision';
          choice.add(new Option('Choose a decision','pending'));
          choice.add(new Option('Keep current date','keep'));
          const allowEstimate = !conflict && entry.date && safeSourceUrl(row.source_url);
          const estimate = allowEstimate ? new Option('Use source estimate','source') : null;
          if (estimate) choice.add(estimate);
          choice.add(new Option('Enter verified date','manual'));
          choice.value = selected.choice || 'pending';
          const input = node('input');
          input.placeholder = 'YYYY, YYYY-MM, or YYYY-MM-DD';
          input.value = selected.value || '';
          input.maxLength = 10;
          const certainty = node('select');
          for (const [key,label] of Object.entries(dates.certainty)) certainty.add(new Option(label,key));
          certainty.value = selected.certainty || 'estimated';
          const source = node('input');
          source.type = 'url';
          source.value = selected.source || '';
          source.placeholder = 'https://…';
          source.maxLength = 1800;
          const manual = node('div','infra-review-edit-endpoint');
          manual.append(fieldLabel('Verified date',input),fieldLabel('Date certainty',certainty),
            fieldLabel('Verified source URL',source));
          group.append(fieldLabel(comparison.label+' decision',choice),manual);
          editors.set(endpoint,{entry,choice,input,certainty,source,manual,estimate});
          for (const [control,event] of [[choice,'change'],[input,'input'],[certainty,'change'],[source,'input']]) {
            control.addEventListener(event, () => { remember(); updateActions(); });
          }
        }
        if (comparison === phaseEvidence && canReviewPhase) {
          group.append(fieldLabel('Phase decision',phaseChoice));
          phaseChoice.addEventListener('change',() => { remember(); updateActions(); });
        }
        comparisonSection.append(group);
      }
      if (comparisonSection.children.length > 1) card.append(comparisonSection);
      const hasEditors = editors.size > 0 || canReviewPhase;
      if (hasEditors) card.append(profileStatus);

      const evidence = node('div','proposal-evidence');
      const links = node('div','data-health-actions');
      const source = sourceLink(row.source_url,
        isProjectPage ? 'Open project page ↗' : 'Open source ↗');
      if (source) links.append(source);
      if (gis) links.append(gis);
      const onMap = row.infrastructure_id && !mapReview && openMap &&
        button('Review on map', () => { remember(); openMap(filteredRows(),row); });
      if (onMap) links.append(onMap);
      if (links.children.length) {
        evidence.append(node('strong','proposal-section-label','Source evidence'),links);
        card.append(evidence);
      }

      const form = node('form','infra-review-form');
      const note = node('textarea');
      note.placeholder = 'Optional';
      note.value = draft.note;
      note.rows = 2;
      note.maxLength = 1000;
      form.append(fieldLabel('Review note',note));
      note.addEventListener('input',remember);
      const actions = node('div','proposal-actions infra-review-form-actions');
      const defer = button('Needs agency confirmation', () => save('agency_confirmation'));
      const keep = button('Keep current', () => save('keep_current'));
      keep.className += ' proposal-reject';
      actions.append(defer,keep);
      const publish = node('button','proposal-accept proposal-primary');
      publish.type = 'submit';
      if (hasEditors) actions.append(publish);
      else if (!['missing','reverted'].includes(row.kind)) actions.append(button('Mark evidence verified',() => save('verified_update')));
      form.append(actions);
      card.append(form);
      const status = node('p','data-health-empty infra-review-result');
      status.setAttribute('role','status');
      card.append(status);

      function remember() {
        draft.note = note.value;
        if (canReviewPhase) draft.phase = phaseChoice.value;
        for (const [endpoint,{choice,input,certainty,source}] of editors) {
          draft.dates[endpoint] = {choice:choice.value,value:input.value,certainty:certainty.value,source:source.value};
        }
        drafts.set(row.id,draft);
      }

      function updateActions() {
        const locked = busy || stale || finished;
        let unresolved = 0;
        const accepted = [];
        let invalid = false;
        for (const [endpoint,{choice,input,certainty,source,manual}] of editors) {
          const enter = choice.value === 'manual';
          manual.hidden = !enter;
          choice.disabled = locked || !baseline;
          input.disabled = certainty.disabled = source.disabled = locked || !enter || !baseline;
          if (choice.value === 'pending') unresolved++;
          if (enter || choice.value === 'source') accepted.push(endpoint === 'start' ? 'start date' : 'finish date');
          if (enter && (!input.value.trim() || !safeSourceUrl(source.value))) invalid = true;
        }
        if (canReviewPhase) {
          phaseChoice.disabled = locked || !baseline;
          if (phaseChoice.value === 'pending') unresolved++;
          if (phaseOptions.has(phaseChoice.value)) accepted.unshift('phase');
        }
        note.disabled = locked;
        for (const action of actions.children) action.disabled = locked;
        if (onMap) onMap.disabled = busy || stale;
        publish.disabled = locked || !baseline || unresolved > 0 || invalid;
        const fields = new Intl.ListFormat('en-US').format(accepted);
        publish.textContent = !baseline ? 'Load current project fields to publish' :
          unresolved ? 'Review '+unresolved+' remaining '+(unresolved === 1 ? 'field' : 'fields') :
          fields ? 'Publish '+fields : 'Keep current values';
        publish.classList.toggle('blocked',publish.disabled);
      }

      async function loadProfile() {
        if (!hasEditors || loadingProfile || loadedProfile || !active) return;
        loadingProfile = true;
        profileStatus.textContent = 'Loading current Tracker fields…';
        try {
          baseline = await window.TracksideLand.infrastructureDateContext(row.infrastructure_id);
          if (currentPhaseCell) {
            currentPhaseCell.textContent = baseline.profile.sourceStatus || 'Not published';
            const gisOption = phaseOptions.get('gis');
            const currentGis = baseline.agency.raw?.RATL_STATUS;
            if (gisOption && currentGis && gisOption.value.toLowerCase() !== String(currentGis).trim().toLowerCase()) {
              gisOption.option.disabled = true;
              gisOption.option.textContent += ' (GIS has changed)';
              if (phaseChoice.value === 'gis') phaseChoice.value = 'pending';
            }
          }
          for (const [endpoint,cell] of currentCells) {
            cell.textContent = dates.endpointLabel(baseline.profile,endpoint);
            const {choice,entry,estimate} = editors.get(endpoint);
            if (!estimate) continue;
            const current = landCore.dateRange(landCore.constructionDates(baseline.profile)[endpoint]);
            const incoming = landCore.dateRange(entry.date);
            estimate.disabled = Boolean(current && incoming && current.first === incoming.first && current.last === incoming.last);
            if (estimate.disabled && choice.value === 'source') choice.value = 'pending';
          }
          loadedProfile = true;
          profileStatus.textContent = '';
        } catch (error) {
          for (const cell of currentCells.values()) cell.textContent = 'Unavailable';
          if (currentPhaseCell) currentPhaseCell.textContent = 'Unavailable';
          profileStatus.textContent = error.message;
          profileStatus.append(button('Retry current fields',loadProfile));
        } finally {
          loadingProfile = false;
          if (active) updateActions();
        }
      }

      form.addEventListener('submit',async event => {
        event.preventDefault();
        if (publish.disabled) return;
        const selection = {};
        const confidence = {};
        const sources = {};
        for (const [endpoint,{entry,choice,input,certainty,source}] of editors) {
          if (choice.value === 'keep') continue;
          selection[endpoint] = choice.value === 'manual' ? input.value.trim() : entry.date;
          confidence[endpoint] = choice.value === 'manual' ? certainty.value : 'estimated';
          sources[endpoint] = choice.value === 'manual' ? safeSourceUrl(source.value) : safeSourceUrl(row.source_url);
        }
        const phase = phaseOptions.get(phaseChoice.value);
        if (phase?.option.disabled) return;
        if (!Object.keys(selection).length && !phase) return save('keep_current');
        try {
          const {agency,profile} = baseline;
          const record = dates.verifiedReview(agency,profile.reviewedInfrastructure,selection,confidence,sources,phase);
          await save('verified_update',record);
        } catch (error) {
          status.textContent = error.message;
          status.setAttribute('data-state','error');
        }
      });

      async function save(decision, record) {
        if (!active || busy || saving || loading || stale || finished) return;
        remember();
        const before = filteredRows();
        busy = saving = true;
        updateActions();
        updateHeader();
        status.setAttribute('data-state','');
        status.textContent = record ? 'Publishing accepted fields…' : 'Saving review decision…';
        let result;
        let savedSchedule;
        try {
          if (record) {
            const saved = await api.publishInfrastructureSourceDates(row.id,row.review_version,note.value.trim(),record,baseline.profile.reviewedInfrastructure);
            result = saved.finding;
            savedSchedule = saved.schedule;
          } else {
            result = await api.saveInfrastructureSourceReview(row.id,row.review_version,decision,note.value.trim());
          }
          if (!active) return;
          Object.assign(row,result);
          // A refresh can replace the row objects while the map view is still open.
          const current = rows.find(item=>item.id === row.id);
          if (current) Object.assign(current,result);
          drafts.delete(row.id);
          finished = true;
          notice = row.project_name + (record ? ' — accepted fields published.' : ' — review decision saved.');
          status.textContent = notice;
          status.setAttribute('data-state','success');
        } catch (error) {
          if (!active) return;
          status.textContent = error.message;
          status.setAttribute('data-state','error');
          if (error.status === 409 || /Refresh findings/i.test(error.message)) {
            stale = true;
            status.append(button(mapReview ? 'Return to queue and refresh' : 'Refresh findings', async () => {
              drafts.delete(row.id);
              if (mapReview) mapReview.onStale?.();
              await refresh();
            }));
          }
        } finally {
          busy = saving = false;
          if (active) {
            updateActions();
            updateHeader();
          }
        }
        if (!active || !finished) return;
        if (savedSchedule) {
          try {
            window.TracksideLand.syncInfrastructureDates(savedSchedule,mapReview?.panel);
          } catch (error) {
            console.error('Could not refresh the infrastructure profile after publishing.',error);
            notice += ' Reload the map to see the updated project fields.';
          }
        }
        const after = filteredRows();
        const position = before.findIndex(item => item.id === row.id);
        const available = after.filter(item => item.id !== row.id);
        const availableIds = new Set(available.map(item=>item.id));
        const next = before.slice(position+1).find(item => availableIds.has(item.id)) || available[0];
        currentId = next?.id;
        render(!mapReview);
        mapReview?.onSaved?.(after,next);
      }

      card.addEventListener('toggle',() => {
        if (!card.open) return;
        if (!mapReview) currentId = row.id;
        void loadProfile();
      });
      updateActions();
      if (mapReview || expanded) {
        card.open = true;
        void loadProfile();
      }
      return card;
    }

    function render(focus = false) {
      const displayed = filteredRows();
      const selected = displayed.findIndex(row => row.id === currentId);
      if (selected >= limit) limit = selected + 1;
      if (selected < 0) currentId = displayed[0]?.id;
      const cards = displayed.slice(0,limit).map(row => finding(row,null,row.id === currentId));
      list.replaceChildren(...cards);
      if (!displayed.length && loaded) {
        list.append(node('p','history-details',rows.length ? 'No findings match this view.' : 'No infrastructure findings have been recorded.'));
      }
      if (limit < displayed.length) list.append(button('Show more findings',() => { limit += pageSize; render(); }));
      updateHeader();
      if (focus) {
        const next = cards[displayed.findIndex(row => row.id === currentId)]?.children[0] || filter;
        next.focus?.();
      }
    }

    async function refresh() {
      if (!active || loading || saving) return;
      loading = true;
      loadError = '';
      updateHeader();
      try {
        const next = await api.listInfrastructureSourceFindings();
        if (!active) return;
        rows = next;
        loaded = true;
        for (const [id,draft] of drafts) {
          if (!rows.some(row => row.id === id && row.review_version === draft.version)) drafts.delete(id);
        }
      } catch (error) {
        if (active) loadError = error.status === 401 || error.status === 403 ?
          'Administrator sign-in is required to view these findings.' : 'Infrastructure findings could not load. Refresh to retry.';
      } finally {
        loading = false;
        if (active) render();
      }
    }
    void refresh();
    return {refresh,mapCard:finding,destroy(){active=false;host.replaceChildren();}};
  }
  window.TracksideInfrastructureQueue = {mount};
})();
