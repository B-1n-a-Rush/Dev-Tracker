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
    if (row.comparisons?.some(item => item.field==='Schedule review'&&item.after?.some(Boolean))) {
      return {score:null,detail:'This alert calls for verification. It supplies no confirmed replacement dates.'};
    }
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

  const localPilot=['127.0.0.1','localhost','[::1]'].includes(window.location?.hostname);
  const shared=window.tracksideSupabase?.sharedReviewEnabled===true,adminPreview=shared||localPilot;
  const connectedPilot=shared||window.location?.origin==='http://127.0.0.1:4219';
  async function reviewActivity(body,signal){
    if(shared){
      const data=await window.tracksideSupabase.sharedReview('activity',body,signal);
      if(!body)return data;
      const saved=data.items.find(row=>row.id===body.id);
      if(!saved||saved.review_version!==body.version+1)throw Error('Refresh to confirm the decision.');
      return saved;
    }
    const session=await window.tracksideSupabase.getSession();
    if(signal?.aborted||!connectedPilot||!session?.access_token)throw Error('Sign in as a Tracker administrator.');
    const response=await fetch('/__trackside/infrastructure/activity',{
      headers:{'X-Trackside-Review':'1','Content-Type':'application/json',Authorization:'Bearer '+session.access_token},
      method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,redirect:'error',cache:'no-store',signal
    });
    if(!response.ok)throw Error(response.status===409?'Decision changed. Refresh the queue.':'Local pilot unavailable. Refresh to retry.');
    return response.json();
  }
  async function countActivity(){
    const activity=window.TracksideActivity,api=window.tracksideSupabase;
    if(!activity||!connectedPilot&&!api?.activityEnabled)return null;
    const rows=connectedPilot?(await reviewActivity()).items:await api.activityRecords(true);
    const land=window.TracksideLand,index=land?.loadedAt&&activity.projectIndex(land.infrastructureRows);
    return rows.filter(row=>{
      const state=activity.state(row);
      if(state!=='approved'||!index)return state==='pending';
      const project=index.get(row.infrastructure_id);
      return !project||!activity.shapeMatches(project,row.activity)||!activity.cadence(project);
    }).length;
  }

  function mount(host, openMap, loadContext, activityOnly=false) {
    const controller=loadContext?new AbortController():null;
    let inspection,contextError='';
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
    title.append(node('h3','',activityOnly?'Construction activity':'Infrastructure Review'),
      node('p','',activityOnly?'Check notices against the map before confirming where and when work is happening.':
        'Compare agency evidence and publish verified phase and construction date decisions.'));
    const refreshButton = button('Refresh', () => refresh(true));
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
    if(activityOnly){
      filter.setAttribute('aria-label','Filter construction activity');
      filter.add(new Option('Deferred','agency_confirmation'));
      filter.add(new Option('Approved','verified_update'));
      if(shared)filter.add(new Option('Published','published'));
      filter.add(new Option('Rejected','keep_current'));
      if(adminPreview)filter.add(new Option('Reviewed updates','acknowledged'));
      filter.add(new Option('All findings','all'));
    }else{
      filter.add(new Option('Needs agency confirmation','agency_confirmation'));
      filter.add(new Option('Open source conflicts','conflicts'));
      filter.add(new Option('Reviewed','reviewed'));
      filter.add(new Option('All findings','all'));
      filter.add(new Option('Verified only','verified_update'));
      filter.add(new Option('Kept current only','keep_current'));
    }
    const list = node('div','proposal-list infra-review-list');
    controls.append(search,filter);
    const urgency=node('select');
    urgency.setAttribute('aria-label','Filter by review priority');
    for(const [key,label] of Object.entries({'':'All priorities',conflict:'Source or schedule conflicts',soon:'Current or next 90 days',stops:'Near stops or SR2T'}))
      urgency.add(new Option(label,key));
    const exposure=node('select'),agency=node('select'),scope=node('div','infra-checks');
    const checkStatus=node('p','history-meta'),checkFilters=node('div','infra-check-filters');
    const checkWarning=node('p','history-meta infra-check-warning');
    const typeNames={routes:'Local bus routes',stops:'Bus stops',sr2t:'SR2T sites',capital:'Capital projects'};
    const getRecord=row=>inspection?.byId.get(row.infrastructure_id);
    const sourceOf=row=>getRecord(row)?.project.agency||row.source_name;
    const priority=row=>dates.reviewPriority(row,getRecord(row));
    const live=()=>filter.value==='schedule';
    let mapChecks=null;
    let issue='';
    function showScheduleChecks(ids){
      if(!loadContext||!active)return;
      mapChecks=new Set(ids);
      filter.value='schedule';
      search.value=agency.value=exposure.value=urgency.value=issue=notice='';
      limit=pageSize;
      currentId=null;
      render();
      filter.focus();
    }
    if(loadContext){
      if(!activityOnly)filter.add(new Option('Current schedule checks','schedule'));
      agency.setAttribute('aria-label','Filter by responsible agency or source');
      agency.add(new Option('All agencies',''));
      exposure.setAttribute('aria-label','Filter by proximity to transit');
      for(const [key,label] of Object.entries({'':'All locations',priority:'Priority near transit',...typeNames,unknown:'Location unchecked'}))
        exposure.add(new Option(label,key));
      controls.append(agency,exposure);
      scope.append(checkFilters,checkStatus,checkWarning);
      if(!activityOnly)controls.append(urgency,scope);
      search.placeholder=activityOnly?'Search projects, roads or notices':'Project, route or stop';
      if(activityOnly)search.setAttribute('aria-label','Search construction activity');
    }
    const checkRows=()=>inspection?.problems.map(({project,timing})=>({
      id:'check:'+project.id,infrastructure_id:project.id,project_name:project.name,source_name:project.source.name,
      source_url:project.projectUrl||project.source.viewer,liveCheck:true,reason:timing.reason,issue:timing.issue
    }))||[];
    function updateSources(){
      const value=agency.value;
      const names=new Set((activityOnly?rows:[...rows,...checkRows()]).map(sourceOf).filter(Boolean));
      agency.replaceChildren(new Option('All agencies',''));
      for(const name of [...names].sort())agency.add(new Option(name,name));
      if(names.has(value))agency.value=value;
    }
    function showChecks(){
      if(!loadContext)return;
      checkFilters.replaceChildren();
      checkWarning.textContent='';
      if(!inspection){
        checkStatus.textContent=loading?'Checking current schedules and transit proximity…':contextError;
        return;
      }
      const {stats,warnings}=inspection;
      const choices={'':'Schedule checks',overdue:'Overdue','completion-conflict':'Completion conflicts','schedule-conflict':'Schedule conflicts'};
      const issues=checkRows().filter(matchesControls);
      if(mapChecks){
        checkFilters.append(button('Clear map selection ('+mapChecks.size+')',()=>{
          mapChecks=null;currentId=null;limit=pageSize;render();
        }));
      }
      for(const [key,label] of Object.entries(choices)){
        const option=button(label+' · '+issues.filter(r=>!key||r.issue===key).length,()=>{
          issue=key;
          filter.value='schedule';urgency.value='';
          limit=pageSize;currentId=null;notice='';render();
        });
        option.setAttribute('aria-pressed',String(live()&&issue===key));
        option.disabled=saving||loading;
        checkFilters.append(option);
      }
      const note=live()?'Current project checks are separate from saved review decisions. ':'Live inventory · ';
      checkStatus.textContent=note+stats.checked.toLocaleString()+(stats.checked===1?' project checked · ':' projects checked · ')+stats.unlocated+' without geometry · '+stats.held+' possible duplicates excluded.';
      checkWarning.textContent=warnings.join(' ');
    }
    const activity=window.TracksideActivity;
    let pilot=[],reportNote='',activityError='';
    const pilotTools=node('div','activity-tools'),reportStatus=node('p','history-meta');
    const upload=node('input');
    const expandedNotices=new Set();
    const approved=()=>pilot.filter(row=>activity.state(row)==='approved');
    function activityRows(){
      return pilot.map(raw=>{
        const project=getRecord(raw)?.project;
        let state=activity.state(raw);
        if(state==='approved'&&(!project||!activity.shapeMatches(project,raw.activity)||!activity.cadence(project)))state='pending';
        return {...raw,kind:'activity',reason:raw.evidence.match,activityState:state,
          decision:({pending:'pending',deferred:'agency_confirmation',approved:'verified_update',rejected:'keep_current',reviewed:'acknowledged'})[state]};
      });
    }
    function showActivity(){
      upload.disabled=loading||saving||!loaded;
      reportStatus.textContent=activityError||(shared&&reportNote?reportNote.replace(/Approvals stay in the admin map preview\./,'Approvals stay private until published.'):reportNote)||(shared?'Shared admin review':connectedPilot?'Local pilot':localPilot?'Local preview · Open the activity report to review findings in this tab.':'Only approved segments are public.');
    }
    if(activityOnly){
      upload.type='file';upload.accept='.json,application/json';upload.hidden=true;
      upload.addEventListener('change',async()=>{
        const file=upload.files[0];upload.value='';
        if(!file||saving||loading||!active)return;
        try{
          if(file.size>5000000)throw Error('This activity report is too large.');
          const report=JSON.parse(await file.text()),items=activity.parseReport(report);
          if(!active||saving||loading)return;
          const errors=[...(report.warnings||[]),...(report.coverage||[]).filter(c=>c.error).map(c=>c.source)];
          const status=(report.projects?.length||0)+' projects checked · '+items.length+' leads · '+(report.checked_at||'')+
            (errors.length?' · Incomplete coverage · '+errors.join(', '):'');
          if(localPilot){
            const seen=new Set(pilot.map(r=>r.id));
            pilot.push(...items.filter(r=>!seen.has(r.id)).map(r=>({...r,decision:'pending',review_version:0})));
          }else{
            saving=true;updateHeader();
            try{await api.importActivity(report);}finally{saving=false;}
          }
          reportNote=status+(localPilot?' · Local only. Reload or sign out to clear decisions.':'');
          activityError='';filter.value='pending';search.value=agency.value=exposure.value='';
          await refresh();
        }catch(e){activityError='Could not import report. '+e.message;if(active)updateHeader();}
      });
      if(connectedPilot)pilotTools.append(reportStatus);
      else pilotTools.append(button(localPilot?'Open activity report':'Import activity report',()=>upload.click()),upload,reportStatus);
      host.append(header,pilotTools,message,controls,list);
    }else host.append(header,message,controls,list);

    function activityCard(row,mapReview,expanded){
      const project=getRecord(row)?.project,lines=activity.parts(project?.geometry);
      const raw=pilot.find(r=>r.id===row.id);
      const e=row.evidence,previous=row.activity||{},now=activity.today();
      const card=node('details','proposal-item infra-review-item activity-card');
      const pub=row.publication,live=pub?.segment;
      const releaseLabel=live?(!row.released?'Hidden · recheck':row.activityState!=='approved'?'Published · check location':
        pub.version===row.review_version?'Published':'Published · changes pending'):row.activityState==='approved'?'Approved · private':'';
      const summary=node('summary','proposal-title-row'),name=node('span','data-health-project proposal-title',row.project_name);
      const expired=e.finish&&e.finish<now;
      const updates=activity.labels(e);
      const claim=e.reviewOnly?'Review only':expired?'Notice window ended':({verify:'Verify match',scheduled:'Scheduled work',active:'Reported in progress'})[e.claim];
      const displayDate=stamp=>new Date(stamp+'T12:00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'America/New_York'});
      const windowLabel=activity.validDate(e.start)&&activity.validDate(e.finish)?' · Work window '+displayDate(e.start)+' – '+displayDate(e.finish):' · Verify work dates';
      const sourceLabel=e.reminder?'Schedule check · '+e.checks[0].finish:
        'Published '+displayDate(e.published)+(e.reviewOnly?'':windowLabel);
      if(shared&&releaseLabel)name.append(node('span','data-health-meta activity-signal',releaseLabel));
      if(updates.length)name.append(node('span','data-health-meta activity-signal',updates.join(' · ')));
      if(e.limits!==row.project_name)name.append(node('span','data-health-meta',e.limits));
      name.append(node('span','data-health-meta activity-publisher',row.source_name+' · '+sourceLabel));
      summary.append(name,node('span','data-health-badge',e.reviewOnly?claim:claim+' · '+e.confidence+' confidence'),
        node('span','data-health-badge activity-decision '+row.activityState,({pending:'Needs review',approved:'Approved',rejected:'Rejected',deferred:'Deferred',reviewed:'Reviewed'})[row.activityState]+(row.recheck_on?' · '+row.recheck_on:'')));
      const content=node('div','activity-detail');
      card.append(summary,content);
      if(!mapReview)card.addEventListener('toggle',()=>{
        if(card.isConnected){if(card.open)expandedNotices.add(row.id);else expandedNotices.delete(row.id);}
      });
      if(loading){
        content.append(node('p','history-meta','Checking the map and nearby transit…'));
        card.open=expandedNotices.has(row.id);
        return card;
      }
      if(shared&&(live||row.activityState==='approved')&&!e.reviewOnly){
        const panel=node('div','activity-publication');
        const feedback=node('p','land-message');feedback.setAttribute('role','status');
        const controls=node('div','infra-review-header-actions');
        panel.append(node('strong','',releaseLabel));
        if(live){
          const a=live.activity;
          panel.append(node('p','',(row.released?'Public work limits':'Previous work limits')+' · '+a.limits+' · '+a.start+' – '+a.finish+' · Display through '+a.validThrough));
        }
        if(row.activityState==='approved'&&(!live||pub.version!==row.review_version||!row.released)){
          panel.append(node('p','',previous.limits+' · '+previous.start+' – '+previous.finish+' · '+(previous.status==='active'?'Active work':'Scheduled work')));
          controls.append(button(live?'Publish changes':'Publish to public map',()=>release(true)));
        }
        if(live)controls.append(button('Unpublish',()=>release(false)));
        panel.append(controls,feedback);content.append(panel);
        async function release(publish){
          if(!active||saving||loading)return;
          const a=publish?previous:live.activity;
          const question=publish?'Publish this saved work segment to the public map and construction tools? Unsaved edits stay private.':'Remove this segment from the public map and construction tools? The project and your approval stay saved.';
          if(!window.confirm([question,row.project_name,a.limits,a.start+' – '+a.finish].join('\n\n')))return;
          saving=true;controls.inert=true;updateHeader();
          try{
            if(publish){
              const parent=activity.projectIndex(window.TracksideLand.infrastructureRows).get(row.infrastructure_id);
              activity.validate(parent,row,previous);
              if(activity.state(raw)!=='approved')throw Error('Recheck the work window before publishing.');
            }
            const data=await api.sharedReview('activity',{id:row.id,version:row.review_version,sequence:pub?.sequence||0,
              state:publish?'publish':'unpublish'},controller.signal);
            if(!active)return;
            pilot=data.items;
            window.TracksideLand.setPublishedActivity(data.published);
            rows=activityRows();
            notice=(publish?'Published work segment · ':'Unpublished work segment · ')+row.project_name+'.';
            if(!publish&&!mapReview&&filter.value==='published')filter.value=row.decision;
            currentId=row.id;render(true);
            mapReview?.onSaved(filteredRows(),filteredRows().find(r=>r.id===row.id)||filteredRows()[0]);
          }catch(error){feedback.textContent=error.message;feedback.dataset.state='error';}
          finally{saving=false;controls.inert=false;if(active)updateHeader();}
        }
      }
      const near=e.near||{};
      content.append(node('strong','',[row.source_name,e.published,row.infrastructure_id].filter(Boolean).join(' · ')),
        node('p','history-meta',e.match+' · '+(e.timing||'Timing unknown')+' · '+(e.schedule||'Dates unavailable')),
        node(e.reminder?'p':'blockquote',e.reminder?'land-banner':'',e.excerpt),
        sourceLink(row.source_url,e.reminder==='project'?'Check project source ↗':'Read the notice ↗'),
        node('p','history-meta',Object.entries(typeNames).map(([k,label])=>label+' '+(near[k]??'unchecked')).join(' · ')+' near the full project.'));
      if(e.reviewOnly&&!e.reminder){
        const traffic=e.signals?.traffic,projectSignal=e.signals?.project;
        const label=scope=>activity.labels({signals:{[scope]:e.signals?.[scope]}})[0];
        const note=node('div','activity-change');
        note.append(node('strong','','Traffic access'),node('span','',label('traffic')||'Reopening unverified'),
          node('strong','','Project status'),node('span','',label('project')||'Completion unverified'));
        content.append(note);
        for(const quote of new Set([traffic?.quote,projectSignal?.quote])){
          if(quote&&!e.excerpt.includes(quote)&&!e.limits.includes(quote))content.append(node('blockquote','',quote));
        }
      }
      for(const check of e.checks||[]){
        const label=activity.checkLabel(check);
        if(label)content.append(node('p','history-meta',label+(check.limits&&check.limits!==e.limits?' · '+check.limits:'')));
      }
      if(e.window||e.hours)content.append(node('p','history-meta',[e.window,e.hours].filter(Boolean).join(' · ')));
      for(const doc of e.documents||[]){
        if(window.TracksideActivity.safeUrl(doc.url)){content.append(sourceLink(doc.url,doc.label+' ↗'));if(doc.excerpt)content.append(node('blockquote','',doc.excerpt));}
      }
      if(row.activityState==='pending'&&row.recheck_on)content.append(node('p','land-banner','Recheck due. Verify the latest evidence and alignment before renewing.'));
      if(expired&&!e.reviewOnly)content.append(node('p','land-banner','The reported window has ended. A newer dated source is needed to extend these limits.'));
      if(!e.reviewOnly&&(e.blocked||e.confidence==='Low'))content.append(node('p','land-banner','Uncertain match or conflicting notice. A separate dated source is required.'));
      if(e.reviewOnly)content.append(node('p','', 'Verify the location, date and scope with the agency. Marking this reviewed leaves traffic access, project phase and work limits unchanged.'));
      else content.append(node('p','', 'Approval applies only to the selected segment and time window. The project phase and dates stay unchanged.'));
      const preview=node('div','activity-map'),hint=node('p','history-meta');
      hint.setAttribute('role','status');
      const initial='Click the mapped line at the start and end of the work. Both points must be on the same piece.';
      let selected=activity.shapeMatches(project||{},previous)?previous:null;
      let mini,first,highlight,marker;
      const reset=button('Clear limits',()=>{
        selected=first=null;highlight?.remove();marker?.remove();hint.textContent=initial;
      });
      function draw(){
        highlight?.remove();marker?.remove();
        highlight=L.geoJSON(selected.geometry,{style:{color:'#cc5400',weight:7,opacity:1},interactive:false}).addTo(mini);
        hint.textContent='Selected limits in orange · Piece '+(selected.part+1)+' of '+lines.length;
      }
      function pick(part,point){
        const t=activity.projectClick(lines[part],[point.lng,point.lat]);
        if(!first){
          selected=null;highlight?.remove();marker?.remove();
          first={part,t};marker=L.circleMarker(point,{color:'#cc5400',radius:5,interactive:false}).addTo(mini);
          hint.textContent='Now select the other end on this same line.';return;
        }
        if(first.part!==part){hint.textContent='Choose the same piece or clear the limits to start over.';return;}
        try{selected=activity.selection(project,part,first.t,t);first=null;draw();}
        catch(err){hint.textContent=err.message;}
      }
      function mountMap(){
        if(!active||!card.open||!card.isConnected||!lines.length||!preview.clientWidth)return;
        if(mini){mini.invalidateSize();return;}
        if(!window.L){hint.textContent='Map unavailable. Defer until the alignment can be checked.';return;}
        mini=L.map(preview,{scrollWheelZoom:false,preferCanvas:true,maxZoom:20});
        if(typeof cartoBasemapUrl==='string')L.tileLayer(cartoBasemapUrl,{attribution:'© OpenStreetMap contributors © CARTO',maxZoom:20}).addTo(mini);
        const base=L.featureGroup().addTo(mini);
        lines.forEach((line,i)=>{
          const route=L.polyline(line.map(([x,y])=>[y,x]),{color:'#18578f',weight:8,opacity:.76,interactive:!e.reviewOnly}).addTo(base);
          if(!e.reviewOnly)route.on('click',ev=>pick(i,ev.latlng));
        });
        mini.fitBounds(base.getBounds(),{padding:[20,20],maxZoom:17});
        if(selected)draw();
      }
      if(lines.length){
        hint.textContent=e.reviewOnly?'The blue line shows the full project. Verify the affected section in the source.':initial;
        content.append(preview,hint);
        if(!e.reviewOnly)content.append(reset);
        card.addEventListener('toggle',()=>{if(card.open)requestAnimationFrame(mountMap);});
        if(expanded||mapReview)requestAnimationFrame(mountMap);
      }else content.append(node('p','land-banner',e.reviewOnly?'No current line available. Check the source location.':'No current line available. Defer or reject until the work can be located.'));
      const grid=node('div','activity-fields');
      const input=(label,value,type='text')=>{
        const el=node('input');el.type=type;el.value=value||'';grid.append(fieldLabel(label,el));return el;
      };
      const feedback=node('p','land-message');feedback.setAttribute('role','status');
      const actions=node('div','infra-review-header-actions');
      let recheck;
      if(e.reviewOnly){
        recheck=input('Recheck on',activity.add(now,1),'date');
        if(adminPreview)actions.append(button('Mark reviewed',()=>save('reviewed')));
        actions.append(button('Defer for recheck',()=>save('deferred')),button('Reject finding',()=>save('rejected')));
        content.append(grid,feedback,actions);
        card.open=!!(expanded||mapReview);
        return card;
      }
      const status=node('select');
      status.add(new Option('Select status',''));status.add(new Option('Scheduled · unconfirmed start','scheduled'));status.add(new Option('Active work','active'));
      status.value=previous.status||(e.claim==='scheduled'?'scheduled':'');
      grid.append(fieldLabel('Reviewed status',status));
      const limits=input('Work limits · from / to',previous.limits||e.limits);
      const start=input('Work starts',previous.start||e.start,'date'),finish=input('Work ends',previous.finish||e.finish,'date');
      const url=input('Evidence URL',previous.url||row.source_url,'url'),published=input('Published',previous.published||e.published,'date');
      const excerpt=node('textarea');excerpt.rows=3;excerpt.value=previous.excerpt||e.excerpt;
      grid.append(fieldLabel('Supporting excerpt',excerpt));
      recheck=input('Recheck on',activity.add(now,1),'date');
      const verified=node('input'),field=node('input');
      verified.type=field.type='checkbox';
      const confirm=(box,label)=>{const wrap=node('label','activity-confirm');wrap.append(box,node('span','',label));return wrap;};
      const activeCheck=confirm(field,'The dated source explicitly confirms work in progress here.');
      const sync=()=>{activeCheck.hidden=status.value!=='active';};
      sync();status.addEventListener('change',sync);
      const approve=button(shared?'Approve privately':'Approve activity',()=>save('approved'));
      approve.disabled=!lines.length;
      actions.append(approve);
      if(live)content.append(node('p','history-meta','Save a revised approval to publish changes. Unpublish before deferring or rejecting.'));
      else actions.append(button('Reject finding',()=>save('rejected')),button('Defer for recheck',()=>save('deferred')));
      content.append(grid,confirm(verified,'I verified the project, work limits and dates against this source.'),activeCheck,feedback,actions);
      async function save(decision){
        if(!active||saving||loading)return;
        saving=true;updateHeader();actions.inert=true;
        try{
          if(!raw||raw.review_version!==row.review_version||!pilot.includes(raw))throw Error('Refresh before reviewing this finding.');
          const changes={decision,activity:null,recheck_on:['reviewed','rejected'].includes(decision)?null:recheck.value};
          if(decision==='deferred'&&(!activity.validDate(recheck.value)||recheck.value<=activity.today()||recheck.value>activity.add(activity.today(),30)))
            throw Error('Choose a recheck date within 30 days.');
          if(decision==='approved'){
            const current=activity.projectIndex(window.TracksideLand?.infrastructureRows||[]).get(row.infrastructure_id);
            changes.activity=activity.validate(current,row,{...selected,limits:limits.value.trim(),url:url.value.trim(),published:published.value,
              start:start.value,finish:finish.value,status:status.value,verified:verified.checked,fieldConfirmed:field.checked,
              recheck:recheck.value,excerpt:excerpt.value.trim()});
          }
          const saved=connectedPilot?await reviewActivity({id:raw.id,version:raw.review_version,changes},controller.signal):localPilot?{...changes,review_version:raw.review_version+1}:await api.saveActivityDecision(raw.id,raw.review_version,changes);
          if(!active)return;
          Object.assign(raw,saved);
          expandedNotices.delete(row.id);
          rows=activityRows();
          window.dispatchEvent(new CustomEvent('trackside:admin-review-changed',{detail:{section:'adminConstructionActivity'}}));
          if(shared){
            if(decision==='approved'&&!mapReview){
              filter.value='verified_update';expandedNotices.add(row.id);
            }
          }else if(localPilot)window.TracksideLand.setActivityPreview(approved().length?approved():null);
          else await window.TracksideLand.loadInfrastructure(true);
          if(!active)return;
          notice=(shared?'Shared review · ':localPilot?'Local pilot · ':'')+row.project_name+' · '+decision+'.';
          currentId=shared&&decision==='approved'?row.id:null;render(true);
          mapReview?.onSaved(filteredRows(),filteredRows()[0]);
        }catch(error){feedback.textContent=error.message;feedback.dataset.state='error';}
        finally{saving=false;actions.inert=false;if(active)updateHeader();}
      }
      card.open=!!(expanded||mapReview);
      return card;
    }
    for (const [control,event] of [[search,'input'],[filter,'change'],[agency,'change'],[exposure,'change'],[urgency,'change']]) {
      control.addEventListener(event, () => {
        if(control===filter){issue='';mapChecks=null;if(live())urgency.value='';}
        if(control===search)selectedSource.clear();
        limit = pageSize;
        currentId = null;
        notice = '';
        render();
      });
    }

    const pending = row => row.decision === 'pending';
    const awaitingAgency = row => row.decision === 'agency_confirmation';
    const reviewed = row => !pending(row) && !awaitingAgency(row);
    function matchesControls(row){
      if(mapChecks&&row.liveCheck&&!mapChecks.has(row.infrastructure_id))return false;
      const q=search.value.trim().toLowerCase();
      const info=getRecord(row),near=info?.near;
      if(agency.value&&sourceOf(row)!==agency.value)return false;
      const kind=exposure.value;
      if(kind==='priority'?!priority(row).priority:kind==='unknown'?near&&!near.unmapped:kind&&!near?.[kind]?.length)return false;
      if(!q)return true;
      const matches=v=>String(v??'').toLowerCase().includes(q);
      return [row.project_name,row.source_name,row.infrastructure_id,row.reason,row.evidence?.limits,row.evidence?.excerpt,...(row.evidence&&activity?activity.labels(row.evidence):[]),sourceOf(row),info?.timing.label].some(matches)||
        Object.keys(typeNames).some(key=>near?.[key]?.some(v=>matches(v.name)||matches(v.id)));
    }

    const selectedSource=new Map();
    function projectRows(){
      // Decision filters narrow the available actions. Keep the other open
      // evidence in view even when a name or a source only matches one row.
      const mode=filter.value;
      const candidates=rows.filter(row=>mode==='all'||(mode==='reviewed'?reviewed(row):
        ['pending','agency_confirmation','conflicts'].includes(mode)?!reviewed(row):row.decision===mode));
      const projects=dates.reviewGroups(candidates,inspection?.byId);
      const result=[];
      for(const group of projects){
        if(mode==='conflicts'&&!group.conflict||urgency.value&&!group[urgency.value])continue;
        if(!group.members.some(matchesControls))continue;
        const choices=group.checks.map(check=>check.row).filter(row=>!['pending','agency_confirmation'].includes(mode)||row.decision===mode);
        if(!choices.length)continue;
        const preferred=choices.find(r=>r.id===selectedSource.get(group.key))||
          choices.find(r=>matchesControls(r)&&pending(r))||choices.find(matchesControls)||choices[0];
        result.push({...preferred,group,choices});
      }
      return result;
    }

    function comparison(view,card,context,mapReview,remember){
      const {group,choices}=view;
      const section=node('section','infra-source-grid');
      const caption=node('h4','','Phase and construction dates');
      const table=node('table'),head=node('thead'),body=node('tbody'),headers=node('tr');
      for(const label of ['Source','Phase','Start','Finish']){
        const th=node('th','',label);
        th.scope='col';
        headers.append(th);
      }
      head.append(headers);
      const line=(name,phase,start,finish,description,active,url)=>{
        const row=node('tr',active?'infra-source-current':'');
        const source=node('th');
        const link=sourceLink(url,name+' ↗');
        if(link)source.append(link);
        else source.textContent=name;
        source.scope='row';
        if(description)source.append(node('small','',description));
        row.append(source);
        for(const [i,v] of [phase,start,finish].entries()){
          const cell=node('td','',v);
          cell.setAttribute('data-label',['Phase','Start','Finish'][i]);
          row.append(cell);
        }
        body.append(row);
      };
      const project=group.record?.project;
      if(project){
        const endpoint=(record,key)=>record.permit?'—':dates.endpointLabel(record,key);
        line('Tracker',project.sourceStatus||'Unknown',endpoint(project,'start'),endpoint(project,'finish'));
        for(const ref of [project.localReference,project.gdotReference,...(project.arcReferences||[])].filter(Boolean)){
          line(ref.source.name,ref.sourceStatus||'Unknown',endpoint(ref,'start'),endpoint(ref,'finish'),
            'Linked inventory',false,ref.projectUrl||ref.source.viewer);
        }
      }else line('Tracker','Unavailable','Unavailable','Unavailable');
      const evidence=(items,isDate=false)=>items===undefined?'—':items.length?
        items.map(v=>isDate&&landCore.dateRange(v)?landCore.dateLabel(v):v).join(' / '):'Not reported';
      const stamp=r=>Number.isFinite(Date.parse(r.checked_at))?new Date(r.checked_at).toLocaleDateString('en-US',{timeZone:'America/New_York'}):'Check date unknown';
      for(const check of group.checks){
        const {row,phase,start,finish,earlier}=check;
        line(row.source_name,evidence(phase),evidence(start,true)+(check.notice?' (notice to proceed)':''),evidence(finish,true)+(check.scheduled?' (scheduled)':''),
          [stamp(row),earlier?'Earlier check':'',decisions[row.decision]].filter(Boolean).join(' · '),view.id===row.id,row.source_url);
      }
      table.append(head,body);
      section.append(caption,table,node('p','history-meta','— means this check did not compare that field. Verify estimated dates before assuming active work.'));
      if(choices.length>1){
        const picker=node('select','infra-source-picker');
        picker.setAttribute('aria-label','Finding to review');
        for(const [i,r] of choices.entries()){
          picker.add(new Option((i+1)+' · '+r.source_name+' · '+stamp(r)+' · '+decisions[r.decision],r.id));
        }
        picker.value=view.id;
        picker.addEventListener('change',()=>{
          const chosen=choices.find(r=>r.id===picker.value);
          if(saving||!chosen){picker.value=view.id;return;}
          remember();
          selectedSource.set(group.key,chosen.id);
          const next=finding({...chosen,group,choices},mapReview,true);
          if(!mapReview)currentId=chosen.id;
          card.replaceWith(next);
          next.querySelector('.infra-source-picker').focus();
        });
        section.append(fieldLabel('Finding to review',picker),node('p','history-meta','Each decision applies only to the selected finding.'));
      }else if(group.members.length>1){
        section.append(node('p','history-meta','Reviewing '+view.source_name+'. Other findings keep their own decisions.'));
      }
      context.append(section);
    }


    function filteredRows() {
      if(!live()&&!activityOnly)return projectRows();
      const selected=(live()?checkRows():rows).filter(row => {
        if(!matchesControls(row))return false;
        if(live())return !issue||row.issue===issue;
        if (filter.value === 'all') return true;
        if (filter.value === 'published') return !!row.publication?.segment;
        if (filter.value === 'reviewed') return reviewed(row);
        return row.decision === filter.value;
      });
      if(inspection)selected.sort((a,b)=>priority(b).rank-priority(a).rank||(b.priority||0)-(a.priority||0));
      return selected;
    }

    function updateHeader(displayed=filteredRows()) {
      urgency.hidden=live();
      urgency.disabled=saving;
      refreshButton.disabled = loading || saving;
      search.disabled = filter.disabled = agency.disabled = exposure.disabled = saving;
      if(activityOnly)showActivity();else showChecks();
      if (mapButton) mapButton.disabled = loading || saving || activityOnly&&!inspection||!displayed.some(row => inspection?getRecord(row)?.project.geometry:row.infrastructure_id);
      if (loading) message.textContent = activityOnly?(loaded?'Checking work limits and nearby transit…':'Loading construction notices…'):'Loading infrastructure findings…';
      else if (loadError) message.textContent = loadError;
      else {
        const counts = activityOnly?rows.filter(pending).length+' to review · '+rows.filter(awaitingAgency).length+' deferred · '+
          rows.filter(row=>row.activityState==='approved').length+' approved · '+(shared?rows.filter(r=>r.released).length+' published · ':'')+rows.filter(row=>row.activityState==='rejected').length+' rejected'+
          (rows.some(row=>row.activityState==='reviewed')?' · '+rows.filter(row=>row.activityState==='reviewed').length+' reviewed updates':''):
          live()?displayed.length+' current schedule checks':displayed.length+' project'+(displayed.length===1?'':'s')+' shown · '+displayed.reduce((n,p)=>n+p.choices.length,0)+' matching findings. Total findings · '+rows.filter(pending).length+' to review · '+rows.filter(awaitingAgency).length+' awaiting agency confirmation · '+rows.filter(reviewed).length+' reviewed';
        message.textContent = notice ? notice+' '+counts : counts;
      }
    }

    function describeReview(row,names,badges,context) {
      if(!loadContext)return;
      const item=getRecord(row),near=item?.near;
      const {priority:urgent,categories,action}=priority(row);
      if(item){
        const {project,timing}=item;
        if(urgent)(row.group?context:badges).append(node('span','data-health-badge infra-urgent','Priority near transit'));
        (row.group?context:badges).append(node('span','data-health-badge'+(timing.issue?' infra-check-alert':''),timing.label));
        if(categories.length)names.append(node('span','data-health-meta',categories.map(k=>{
          const n=near[k].length;
          return n+' '+({routes:'route',stops:'stop',sr2t:'SR2T site',capital:'capital project'})[k]+(n===1?'':'s');
        }).join(' · ')));
        if(!row.group)context.append(node('strong','proposal-section-label','Current Tracker schedule'),
          node('p','',[project.sourceStatus||'Phase unavailable',dates.scheduleSummary(project)].join(' · ')));
        if(!row.liveCheck&&timing.issue&&timing.reason!==row.reason)context.append(node('p','',timing.reason));
        for(const ref of [project.localReference,project.gdotReference,...(project.arcReferences||[])].filter(Boolean)){
          if(!row.group)context.append(node('p','history-meta',ref.source.name+' · '+(ref.sourceStatus||'Phase unavailable')+' · '+dates.scheduleSummary(ref)));
        }
        if(project.manualSchedule){
          const agency=landCore.constructionDates({...project,...project.agencySchedule,manualSchedule:null});
          context.append(node('p','history-meta','Agency construction dates · '+landCore.dateLabel(agency.start)+' → '+landCore.dateLabel(agency.finish)));
        }
        if(categories.length){
          const details=node('section','infra-near');
          details.append(node('strong','proposal-section-label','Within 250 feet'));
          for(const key of categories){
            const matches=near[key];
            const describe=m=>(key==='stops'?'#'+m.id+' · ':'')+m.name+' ('+Math.round(m.distance/.3048)+' ft)';
            const line=node('p','',typeNames[key]+' · '+matches.slice(0,3).map(describe).join(', '));
            details.append(line);
            if(matches.length>3){
              const more=node('details');
              more.append(node('summary','','Show '+(matches.length-3)+' more '+typeNames[key].toLowerCase()),node('p','',matches.slice(3).map(describe).join(', ')));
              details.append(more);
            }
          }
          details.append(node('p','history-meta',(project.geometryBasis||'Mapped location')+'. Check work limits and stop access before assuming a service impact.'));
          context.append(details);
        }else{
          const location=project.possibleMatches?.length?'Possible duplicate. Check project identity before screening.':
            near?.unmapped?'Location missing or unsupported. Transit proximity could not be checked.':
            near?'No matches within 250 feet in the available transit layers.':'Transit proximity unavailable.';
          context.append(node('p','history-meta',location));
        }
      }else context.append(node('p','history-meta','No matching project in the loaded inventory. Verify the project ID and source coverage.'));
      if(!row.group)context.append(node('strong','proposal-section-label','Recommended action'),node('p','',action));
    }

    function currentCheck(row,card,summary,names,badges,mapReview,expanded){
      summary.append(names,badges);
      const context=node('div','infra-review-context');
      context.append(node('strong','proposal-section-label','Why it was flagged'),node('p','',row.reason));
      describeReview(row,names,badges,context);
      card.append(summary,context);
      const actions=node('div','data-health-actions');
      const source=sourceLink(row.source_url);
      if(source)actions.append(source);
      const record=getRecord(row);
      const saved=rows.filter(r=>getRecord(r)===record);
      const linked=saved.find(pending)||saved.find(awaitingAgency)||saved[0];
      if(linked&&!mapReview)actions.append(button('Open saved finding · '+decisions[linked.decision],()=>{
        filter.value=linked.decision;issue='';currentId=linked.id;
        search.value=agency.value=exposure.value=urgency.value='';
        selectedSource.set('project:'+record.project.id,linked.id);
        render(true);
      }));
      if(!mapReview&&openMap)actions.append(button(record.project.geometry?'Review on map':'Open project details',
        ()=>openMap(record.project.geometry?filteredRows():[row],row)));
      if(!linked)context.append(node('p','history-meta','No saved finding. Check the source before editing dates in Public infrastructure.'));
      card.append(actions);
      card.open=Boolean(mapReview||expanded);
      return card;
    }

    function finding(view, mapReview, expanded = false) {
      const {group}=view;
      const row=group?view.choices.find(r=>r.id===view.id):view;
      if(row.kind==='activity')return activityCard(row,mapReview,expandedNotices.has(row.id));
      const card = node('details','proposal-item infra-review-item');
      const summary = node('summary','proposal-title-row');
      const names = node('span','data-health-project proposal-title',group?.record?.project.name||row.project_name);
      names.append(node('span','data-health-meta',row.source_name + (row.infrastructure_id ? ' · '+row.infrastructure_id.split(':').slice(1).join(':') : '')));
      const badges = node('span','proposal-title-tools');
      if(row.liveCheck)return currentCheck(row,card,summary,names,badges,mapReview,expanded);
      if(group){
        card.className+=' infra-project-card';
        if(group.members.length>1){
          const count=new Set(group.members.map(r=>r.source_name)).size;
          names.append(node('span','data-health-meta',group.members.length+' findings · '+count+(count===1?' source':' sources')));
        }
        if(group.flags.length)names.append(node('span','infra-project-flags',group.flags.join(' · ')));
      }
      const state = node('span','data-health-badge infra-review-decision',decisions[row.decision]);
      state.setAttribute('data-decision',row.decision);
      badges.append(state);
      const assessment = sourceConfidence(row);
      if(group?.caution && assessment.score>35){
        assessment.score=35;
        assessment.detail='Resolve the project or schedule warning before accepting this source.';
      }
      if (assessment.score !== null) {
        badges.append(node('span','proposal-confidence '+(assessment.score < 50 ? 'low' : 'medium'),
          'Evidence confidence '+assessment.score+'/100'));
      }
      summary.append(names,badges);

      const context = node('div','infra-review-context');
      if(group){
        context.append(node('strong','proposal-section-label','Recommended action'),node('p','',group.action));
        comparison(view,card,context,mapReview,remember);
      }
      context.append(node('strong','proposal-section-label',(kinds[row.kind]||'Source finding')+' · '+row.source_name),
        node('p','',row.reason),node('p','proposal-summary',assessment.detail));
      describeReview(view,names,badges,context);
      const date = new Date(row.checked_at);
      if (!group&&!Number.isNaN(date.getTime())) {
        const checked = new Intl.DateTimeFormat('en-US',{dateStyle:'medium',timeZone:'America/New_York'}).format(date);
        context.append(node('p','history-meta','Source checked '+checked));
      }
      card.append(summary,context);

      const comparisonSection = node('section','infra-review-schedule');
      comparisonSection.append(node('h4','','Changed-field comparison'));
      const schedule = dates.findingSchedule(row);
      const dateEvidence = new Map(schedule.map(item => [item.evidence,item]));
      // A saved finding must publish against its original source ID. A legacy
      // layer alias can locate a project but cannot safely write its schedule.
      const linkedReference=group?.record?.project?.arcReferences?.some(r=>r.id===row.infrastructure_id);
      const editable = !!row.infrastructure_id && !row.legacyLayerId && !linkedReference && !['missing','reverted'].includes(row.kind);
      if(row.legacyLayerId||linkedReference)comparisonSection.append(node('p','history-meta','Reference record only. Review the evidence here and edit the linked project schedule in Public infrastructure.'));
      const conflict = row.kind === 'discrepancy';
      const phaseEvidence = dates.findingPhase(row);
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
      const unmapped=getRecord(row)&&!getRecord(row).project.geometry;
      const onMap = row.infrastructure_id && (!inspection||getRecord(row)) && !mapReview && openMap &&
        button(unmapped?'Open project details':'Review on map', () => { remember(); openMap(unmapped?[view]:filteredRows(),view); });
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
          if(row.legacyLayerId)result={...result,infrastructure_id:row.infrastructure_id};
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
            const item=getRecord(row);
            if(item){
              const updated=window.TracksideLand.infrastructureRows.find(p=>p.id===item.project.id);
              if(updated){
                item.project=updated;
                item.timing=dates.constructionOutlook(updated);
                inspection.problems=inspection.problems.filter(v=>v!==item);
                if(item.timing.issue&&!updated.possibleMatches?.length)inspection.problems.push(item);
              }
            }
          } catch (error) {
            console.error('Could not refresh the infrastructure profile after publishing.',error);
            notice += ' Reload the map to see the updated project fields.';
          }
        }
        const remaining=view.choices?.find(item=>item.id!==row.id&&pending(item));
        if(remaining)selectedSource.set(group.key,remaining.id);
        const after = filteredRows();
        const position = before.findIndex(item => item.id === row.id||group&&item.group?.key===group.key);
        const available = after.filter(item => item.id !== row.id);
        const availableIds = new Set(available.map(item=>item.id));
        const next = available.find(item=>group&&item.group?.key===group.key) ||
          before.slice(position+1).find(item => availableIds.has(item.id)) || available[0];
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
      const cards = displayed.slice(0,limit).map(row => finding(row,null,!activityOnly&&row.id === currentId));
      list.replaceChildren(...cards);
      if (!displayed.length && loaded&&!loadError&&!loading) {
        const empty=activityOnly?(rows.length?'No construction notices match these filters.':'No notices in this report. Construction may still be happening.') : live()&&!inspection?'Schedule checks unavailable.':live()||rows.length?'No findings match this view.':'No infrastructure findings have been recorded.';
        list.append(node('p','history-details',empty));
      }
      if (limit < displayed.length) list.append(button('Show more findings',() => { limit += pageSize; render(); }));
      updateHeader(displayed);
      if (focus) {
        const next = cards[displayed.findIndex(row => row.id === currentId)]?.children[0] || filter;
        next.focus?.();
      }
    }

    async function refresh(force=false) {
      if (!active || loading || saving) return;
      loading = true;
      loadError = '';
      updateHeader();
      try {
        const next=activityOnly?[]:await api.listInfrastructureSourceFindings();
        // Older scans stored layer IDs instead of the inventory's group ID.
        // Retain the original finding ID and version for every review operation.
        for(const row of next){
          if(/^sandy-(lines|points):/.test(row.infrastructure_id)){
            row.legacyLayerId=row.infrastructure_id;
            row.infrastructure_id=row.infrastructure_id.replace(/^sandy-(lines|points):/,'sandy:');
          }
        }
        if(activityOnly&&connectedPilot){
          const data=await reviewActivity(null,controller.signal);
          if(!active)return;
          pilot=data.items;
          reportNote=data.note.replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/,stamp=>new Date(stamp).toLocaleString('en-US',{timeZone:'America/New_York',dateStyle:'medium',timeStyle:'short'})+' ET');
          if(shared)window.TracksideLand.setPublishedActivity(data.published);
          else window.TracksideLand.setActivityPreview(approved().length?approved():null);
        }else if(activityOnly&&!localPilot)pilot=await api.activityRecords(true);
        if (!active) return;
        if(activityOnly){
          rows=activityRows();
          loaded=true;activityError='';
          render();
        }
        if(loadContext){
          message.textContent=activityOnly?'Checking work limits and nearby transit…':'Checking schedules and transit proximity…';
          try{
            inspection=await loadContext(pilot.length?next.concat(pilot):next,force,controller.signal);
            contextError='';
          }catch{
            inspection=null;
            contextError='Schedule checks unavailable. Showing saved evidence without transit screening.';
            if(activityOnly)activityError='Map data unavailable. Refresh before approving any work limits.';
          }
          if(!active)return;
        }
        rows = pilot.length?next.concat(activityRows()):next;
        if(loadContext)updateSources();
        loaded = true;
        for (const [id,draft] of drafts) {
          if (!rows.some(row => row.id === id && row.review_version === draft.version)) drafts.delete(id);
        }
      } catch (error) {
        if (active) loadError = error.status === 401 || error.status === 403 ?
          'Administrator sign-in is required to view these findings.' : activityOnly?
          'Construction activity could not load. '+(loaded?'Showing the previous report. ':'')+'Refresh to retry.':'Infrastructure findings could not load. Refresh to retry.';
      } finally {
        loading = false;
        if (active) render();
      }
    }
    void refresh();
    return {refresh,showScheduleChecks,mapCard:finding,destroy(){active=false;if(activityOnly&&localPilot&&!shared)window.TracksideLand?.setActivityPreview(null);pilot=[];controller?.abort();host.replaceChildren();}};
  }
  window.TracksideInfrastructureQueue = {mount,countActivity,localPilot};
})();
