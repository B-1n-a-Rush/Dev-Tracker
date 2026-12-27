/* Sourced manual construction dates for external infrastructure projects. */
(function(root, factory) {
  const land = typeof module === 'object' && module.exports ? require('./trackside-land-core.js') : root.TracksideLandCore;
  const api = factory(land);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TracksideInfrastructureDates = api;
})(globalThis, function(land) {
  'use strict';

  const certainty = {estimated: 'Estimated', confirmed: 'Confirmed'};
  const endpoints = ['start', 'finish'];
  const findingDateFields = {
    start: ['construction_start_date', 'construction start', 'anticipated construction start'],
    finish: ['construction_completion_date', 'construction finish', 'anticipated construction finish']
  };
  const manualRange = value => /^\d{4}(?:-\d{2}(?:-\d{2})?)?$/.test(value) &&
    Number(value.slice(0, 4)) >= 1900 && Number(value.slice(0, 4)) <= 2200 ? land.dateRange(value) : null;
  const clean = value => String(value ?? '').trim();

  function eligible(row) {
    return !row.localDiscovery && row.source?.kind!=='discovered' && !row.permit && Boolean(row.sourceId && row.id.length <= 250 && row.name.length <= 500);
  }

  function agencyConstructionDate(row, endpoint) {
    const value = land.constructionDates(row)[endpoint];
    return land.dateRange(value) ? value : null;
  }

  function apply(row, manual) {
    if (!manual || !eligible(row)) return row;
    const reviewed = { ...row, reviewedInfrastructure: manual };
    if (manual.reviewed_phase) {
      reviewed.sourceStatus = manual.reviewed_phase;
      reviewed.phase = land.infrastructurePhase(manual.reviewed_phase);
      reviewed.complete = land.completeStatus(manual.reviewed_phase);
      reviewed.longRange = /^long range$/i.test(manual.reviewed_phase);
    }
    if (!manual.construction_start && !manual.construction_finish) return reviewed;
    const start = manual.construction_start ?? agencyConstructionDate(row, 'start');
    const finish = manual.construction_finish ?? agencyConstructionDate(row, 'finish');
    return {
      ...reviewed, start, finish, manualSchedule: manual,
      agencySchedule: {start: row.start, finish: row.finish, label: row.scheduleType},
      scheduleType: 'Sourced construction dates',
      date_certainty: manual.start_certainty === 'confirmed' && manual.finish_certainty === 'confirmed' ? 'confirmed' : 'estimated'
    };
  }

  function endpointLabel(row, endpoint) {
    if(row.reviewedActivity)return land.dateLabel(row[endpoint])+' (reviewed work window)';
    const value = land.constructionDates(row)[endpoint];
    if (!land.dateRange(value)) return missingDate(value) ? 'Not published' : 'Needs review';
    const date = land.dateLabel(value);
    if(row.permit)return date+' (permit '+(endpoint==='start'?'start':'end')+')';
    const status = row.manualSchedule?.[endpoint + '_certainty'];
    if (certainty[status]) return date + ' (manual, ' + certainty[status].toLowerCase() + ')';
    if(row.gdotSchedule){
      if(endpoint==='start')return date+' (notice to proceed)';
      return date+(value===row.gdotSchedule.completed?' (work completed)':' (scheduled estimate)');
    }
    const basis = row.agencySchedule?.label || row.scheduleType || '';
    if (endpoint === 'finish' && /^actual completion\b/i.test(basis)) return date + ' (confirmed)';
    if (/^(?:anticipated|estimated)\b/i.test(basis)) return date + ' (estimated)';
    return date + ' (confidence not stated)';
  }

  function gdotSummary(page) {
    if(!page)return '';
    if(page.conflict)return 'Multiple GDOT schedules · verify the relevant contract';
    const parts=[];
    if(page.notice)parts.push('Notice to proceed '+land.dateLabel(page.notice));
    if(page.completed)parts.push('Work completed '+land.dateLabel(page.completed));
    else if(page.scheduled)parts.push('Scheduled completion '+land.dateLabel(page.scheduled)+' (estimated)');
    if(!parts.length&&page.years.length){
      const single=page.years.length===1;
      parts.push((single?'Construction program year ':'Construction program years ')+page.years.join(', ')+
        (single?' (planning estimate only)':' (planning only)')+' · work dates unavailable');
    }
    if(!parts.length)parts.push('Construction dates unavailable');
    if(page.percent!=null)parts.push(page.percent+'% complete');
    if(page.retained)parts.push('Previous GDOT check');
    return parts.join(' · ');
  }

  function scheduleSummary(row){
    if(row.reviewedActivity)return row.scheduleType+' · '+row.start+' – '+row.finish;
    if(row.permit)return (row.source?.kind==='traffic-permit'?'Traffic control permit':'Permitted utility work')+' · '+land.dateLabel(row.start)+' – '+land.dateLabel(row.finish);
    if(row.gdotSchedule&&!row.manualSchedule)return gdotSummary(row.gdotSchedule);
    const kind=dateKind(row);
    if(kind==='finish-only')return 'Finish only · '+endpointLabel(row,'finish');
    if(kind==='start-only')return 'Start only · '+endpointLabel(row,'start');
    if(kind==='both')return 'No construction dates published';
    return endpointLabel(row,'start')+' → '+endpointLabel(row,'finish');
  }
  function gdotDetails(row){
    const g=row.gdotSchedule;
    if(!g)return [];
    return [['Notice to proceed',land.dateLabel(g.notice)],['Scheduled completion',g.scheduled?land.dateLabel(g.scheduled)+' (estimated)':'Not published'],
      ['Work completed',land.dateLabel(g.completed)],['Construction progress',g.percent==null?'Not published':g.percent+'%'],
      ['Construction program year',g.years.length?g.years.join(', ')+' (planning only)':'Not published'],
      ['GDOT schedule checked',land.dateLabel(g.checkedAt)+(g.retained?' · refresh failed, previous data retained':'')]];
  }

  function missingDate(value) {
    return /^(?:tbd|tba|unknown|not (?:currently )?published|not set|pending|0)?$/i.test(clean(value));
  }

  function routeEndpointLabel(schedule, endpoint) {
    const value = schedule['construction_' + endpoint];
    const label = clean(schedule[endpoint + '_label']);
    if (!land.dateRange(value) && missingDate(label)) return missingDate(value) ? 'Not published' : 'Needs review';
    return missingDate(label) ? land.dateLabel(value) : label;
  }

  function routeConstructionLabel(schedule, endpoint) {
    const value = schedule['construction_' + endpoint];
    if (!land.dateRange(value)) return missingDate(value) ? 'Not published' : 'Needs review';
    const date = routeEndpointLabel(schedule, endpoint);
    if (/\b(?:confirmed|estimated)\b/i.test(date)) return date;
    if (/\b(?:anticipated|expected|target|planned|scheduled|forecast)\b/i.test(date)) return date + ' · estimated';
    if (/\b(?:actual|began|started|completed|immediate start)\b/i.test(date)) return date + ' · confirmed';
    return date + ' (confidence not stated)';
  }

  function endpointSources(values) {
    const sources = [];
    for (const [index, value] of values.entries()) {
      const url = land.http(value);
      if (!url) continue;
      if (sources[0]?.url === url) sources[0].label = 'Start and finish source';
      else sources.push({label: index === 0 ? 'Start source' : 'Finish source', url});
    }
    return sources;
  }

  function projectDateSources(row, agencyUrl) {
    if(row.permit)return []; // The permit is already linked with the record.
    return endpointSources(endpoints.map(endpoint => {
      if (!land.dateRange(land.constructionDates(row)[endpoint])) return null;
      return row.manualSchedule?.['construction_' + endpoint] != null
        ? row.manualSchedule[endpoint + '_source_url'] || row.manualSchedule.source_url
        : row.agencyDateSources?.[endpoint] || agencyUrl;
    }));
  }

  function routeDateSources(schedule) {
    const hints = {start: /\b(?:start|groundbreaking)\b/i, finish: /\b(?:finish|completion|year-end)\b/i};
    const additional = Array.isArray(schedule.additional_sources) ? schedule.additional_sources : [];
    return endpointSources(endpoints.map(endpoint => {
      if (!land.dateRange(schedule['construction_' + endpoint])) return null;
      const supporting = additional.find(source => source
        && hints[endpoint].test(source.purpose)
        && !/\bnot\s+(?:the\s+)?(?:construction\s+)?(?:start|finish|completion)\b/i.test(source.purpose)
        && land.http(source.url));
      return supporting?.url || schedule.source_url;
    }));
  }

  function agencyChanged(row) {
    const saved = row.manualSchedule;
    if (!saved) return false;
    return endpoints.some(endpoint => clean(saved['agency_' + endpoint]) !== clean(row.agencySchedule[endpoint]));
  }

  function reviewSnapshot(row) {
    if (!row) return null;
    return endpoints.map(endpoint => {
      const range = land.dateRange(land.constructionDates(row)[endpoint]);
      return [range?.first ?? null, range?.last ?? null, row.manualSchedule?.[endpoint + '_certainty'] ?? null];
    });
  }

  function reviewNeeded(review, row) {
    if (!review || !row) return false;
    const saved = review.reviewed_infrastructure_schedule;
    return saved == null ? Boolean(row.manualSchedule) : JSON.stringify(saved) !== JSON.stringify(reviewSnapshot(row));
  }

  function coverage(row) {
    const dates = land.constructionDates(row);
    const start = land.dateRange(dates.start), finish = land.dateRange(dates.finish);
    const invalid = (value, range) => !range && Boolean(clean(value)) && !/^(tbd|tba|unknown|not set|pending|0)$/i.test(clean(value));
    return {
      missingStart: !start && !invalid(dates.start,start),
      missingFinish: !finish && !invalid(dates.finish,finish),
      invalid: invalid(dates.start,start) || invalid(dates.finish,finish) || Boolean(start && finish && start.first > finish.last)
    };
  }

  // Date availability is separate from the published phase. An overdue
  // finish is a review flag within these records, never another project.
  const dateLabels = Object.freeze({
    'both-known':'Start and finish','start-only':'Start only',
    'finish-only':'Finish only',both:'Neither date',invalid:'Invalid dates'
  });
  function dateKind(row) {
    if(row.permit)return 'permit';
    const dates=coverage(row);
    if(dates.invalid)return 'invalid';
    if(dates.missingStart)return dates.missingFinish?'both':'finish-only';
    return dates.missingFinish?'start-only':'both-known';
  }
  function scheduleCounts(rows,today=atlantaDay()){
    const dates=Object.fromEntries(Object.keys(dateLabels).map(key=>[key,0]));
    const overdue=[],issues=[];
    let permits=0,overlaps=0;
    for(const row of rows){
      if(row.screen==='overlap')overlaps++;
      if(row.permit){permits++;continue;}
      dates[dateKind(row)]++;
      const status=constructionOutlook(row,today);
      if(status.issue==='overdue')overdue.push(row.id);
      if(status.group==='timing-review'&&!row.possibleMatches?.length)issues.push(row.id);
    }
    return {dates,permits,overlaps,overdue,issues};
  }

  function atlantaDay(now = new Date()) {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York', year: 'numeric', month: 'numeric', day: 'numeric'
    }).formatToParts(now);
    const part = name => Number(parts.find(value => value.type === name).value);
    return Date.UTC(part('year'), part('month')-1, part('day'));
  }

  const permitKinds={'atl-utility':'Utility work permits','atl-traffic':'Traffic control permits'};
  const permitCategory=value=>Object.values(permitKinds).includes(value);
  function permitCoverage(results,matched,category='',program=''){
    const feeds=results.filter(s=>['utility-permit','traffic-permit'].includes(s.source?.kind)&&
      (!permitCategory(category)||permitKinds[s.source.id]===category)&&(!permitKinds[program]||s.source.id===program));
    if(!feeds.length)return '';
    const warnings=feeds.flatMap(f=>!f.ok?[(f.source.name||'Atlanta permits')+(f.cached?' refresh failed. Showing the last successful check.':' unavailable. Retry the source.')]:
      f.truncated?[(f.source.name||'Atlanta permits')+' coverage is incomplete.']:[]);
    if(warnings.length)return warnings.join(' ');
    return matched?'Permit coverage is limited to the City of Atlanta.':'No matching Atlanta permits. Other cities are outside its coverage.';
  }

  const outlookLabels = Object.freeze({
    current: 'Current work · confirmed and estimated',
    'under-construction': 'Under construction now',
    'estimated-current': 'Within estimated work window',
    'starts-next-90': 'Starting in the next 90 days',
    upcoming: 'Starting later',
    'permit-current': 'Current permit window',
    'permit-upcoming': 'Upcoming permit window',
    'timing-unknown': 'Timing unknown or incomplete',
    'timing-review': 'Timing needs review',
    overdue: 'Overdue finish',
    'completion-conflict': 'Completion conflict',
    'schedule-conflict': 'Schedule conflict',
    inactive: 'On hold or canceled',
    completed: 'Completed'
  });
  const impactFilters=[...Object.entries(outlookLabels).filter(([key])=>!['completed','inactive'].includes(key)),
    ...Object.entries(dateLabels).map(([key,label])=>[key,'Dates · '+label])];
  // A permit authorizes a window. Its dates do not establish construction status.
  // Capital comparison filters use the selected window regardless of its source.
  function timingAllowed(value,category='',program=''){
    if(!value||['overlap','outside','unknown'].includes(value))return true;
    const permits=permitCategory(category)||!!permitKinds[program];
    if(permits)return value.startsWith('permit-');
    return !(category||program)||!value.startsWith('permit-');
  }
  // Work status and certainty of individual dates are independent. A reported
  // construction phase can have estimated endpoints. Calendar overlap alone
  // never confirms work, completion or a service disruption.
  function segmentsDisagree(a,b) {
    const x=land.constructionDates(a),y=land.constructionDates(b);
    return Boolean(a.sourceStatus&&b.sourceStatus&&clean(a.sourceStatus).toLowerCase()!==clean(b.sourceStatus).toLowerCase()) ||
      endpoints.some(k=>{
        const left=land.dateRange(x[k]),right=land.dateRange(y[k]);
        return left&&right&&(left.last<right.first||right.last<left.first);
      });
  }
  const reviewActions = {
    overdue:'Check for a revised finish or dated completion notice before changing the phase.',
    'completion-conflict':'Verify which work was completed and confirm the remaining scope with the agency.',
    'schedule-conflict':'Compare the original source dates and phase. Request agency confirmation if they disagree.'
  };
  function constructionOutlook(row, today = atlantaDay()) {
    if(row.reviewedActivity){
      const a=row.reviewedActivity,active=a.status==='active',future=Date.parse(a.start)>today;
      if(Date.parse(a.recheck)<=today||Date.parse(a.validThrough)<today||Date.parse(a.finish)<today)return {group:'timing-review',issue:'overdue',label:'Recheck work limits',reason:'The reviewed window has expired.'};
      return {group:active?'under-construction':future?'starts-next-90':'estimated-current',
        label:active?'Active work · reviewed segment':'Scheduled segment · start unconfirmed',
        reason:a.limits+' · '+a.start+' – '+a.finish+(a.validThrough?' · Display through '+a.validThrough:' · Recheck by '+a.recheck)};
    }
    const result = (group,reason) => ({group,label:outlookLabels[group],reason});
    const flag=(issue,reason)=>({group:'timing-review',issue,label:outlookLabels[issue],reason,action:reviewActions[issue]});
    const conflict=reason=>flag('schedule-conflict',reason);
    if(row.permit){
      const start=land.dateRange(row.start),finish=land.dateRange(row.finish);
      if(!start||!finish||finish.last<start.first)return conflict('Check the permit dates with the issuing agency.');
      if(finish.last<today)return result('inactive','Permit window ended. Refresh the source before relying on it.');
      return result(start.first>today?'permit-upcoming':'permit-current',
        'The permit allows work during these dates. Verify field activity, closures and stop access with the issuing agency.');
    }
    const phase = clean(row.sourceStatus);
    if (/\b(?:on[ -]hold|suspended|deferred|cancelled|canceled|postponed)\b/i.test(phase))
      return result('inactive','The published phase indicates work is on hold or canceled.');
    const closed=row.complete || /^(?:complete|completed|closeout|closed)$/i.test(phase);
    const approved=row.reviewedInfrastructure?.reviewed_phase;
    const actual=land.dateRange(row.gdotSchedule?.completed || (row.source?.kind==='clayton'?row.raw?.ActComplDate:null));
    if(!approved && actual && (!closed||actual.first>today))
      return flag('completion-conflict',actual.first>today?'Reported work completion is in the future.':'The agency reports work completion but the project phase remains open.');
    if(!approved&&row.arcReferences?.some(a=>Boolean(a.complete)!==Boolean(closed)))
      return flag('completion-conflict','The linked ARC and agency records disagree on completion. Verify that they cover the same work.');
    if (closed) return result('completed','The source reports completion.');
    if (row.longRange) return result('timing-unknown','Long-range programming does not establish a construction window.');
    if(row.studyOnly&&!approved)return result('timing-unknown','Study or design scope. Field construction is unconfirmed.');
    if(row.gdotSchedule?.conflict&&!row.manualSchedule)return conflict('GDOT records differ. Confirm the relevant contract before using dates.');
    if(row.segmentConflict&&!row.manualSchedule&&!approved)return conflict('Published sections of this project have different construction dates or phases. Verify the work limits.');
    const reported = /^(?:construction(?: in progress| underway| ongoing| phase)?|under construction|in construction|active construction|construction started|construction phase underway)$/i.test(phase);
    const start = land.dateRange(row.manualSchedule?.construction_start ?? agencyConstructionDate(row,'start'));
    const finish = land.dateRange(row.manualSchedule?.construction_finish ?? agencyConstructionDate(row,'finish'));
    if (coverage(row).invalid) return conflict('Invalid or reversed dates. Verify the source schedule.');
    if (reported && start?.first > today)
      return conflict('The source reports construction but the start date is in the future. Verify the phase and dates.');
    if (finish?.last < today) return flag('overdue','The recorded finish has passed. Completion is unverified.');
    if(row.gdotSchedule&&!row.manualSchedule&&row.gdotSchedule.notice&&!reported)
      return conflict('GDOT lists a notice to proceed but the published phase does not report active work. Verify the phase.');
    if (reported) return result('under-construction',row.reviewedInfrastructure?.reviewed_phase
      ? 'The reviewed phase indicates construction. Check date certainty separately.'
      : 'The agency reports construction. Check date certainty separately.');
    const day = 86400000;
    if (start?.last < today + day && finish?.first >= today) {
      if (row.manualSchedule?.start_certainty === 'confirmed' || row.date_certainty === 'confirmed')
        return result('under-construction','The start is confirmed and the finish window has not passed.');
      return result('estimated-current','Today falls within the published dates. The start of work is unconfirmed.');
    }
    if (start?.first > today) {
      if (start.last < today + 91*day) return result('starts-next-90','The start falls within the next 90 days.');
      if (start.first >= today + 91*day) return result('upcoming','The start is more than 90 days away.');
    }
    if(row.gdotSchedule?.years?.length&&!start&&!finish)
      return result('timing-unknown','The GDOT construction program year is a planning estimate. Specific work dates are unknown.');
    return result('timing-unknown','Available construction dates do not establish whether work is current.');
  }

  function reviewPriority(row,context){
    const near=context?.near;
    const categories=['routes','stops','sr2t','capital'].filter(k=>near?.[k]?.length);
    const timing=Boolean(context?.timing?.issue || row.kind==='discrepancy' || row.priority>=2 ||
      row.comparisons?.some(c=>/schedule|phase|status|construction|notice to proceed|completion/i.test(c.field)));
    // Count types of exposure rather than segments or directions. A project
    // with no map location must still be reviewable on its source evidence.
    const approximate=/representative|planning area|ARC planning/i.test(context?.project?.geometryBasis||'');
    const rank=(timing?6:0)+categories.length+(near?.sr2t?.length?1:0)+(categories.length&&!approximate?0.5:0);
    return {rank,categories,priority:timing&&categories.length>0,action:context?.timing?.action||
      (row.kind==='discrepancy'?reviewActions['schedule-conflict']:
       ['missing','reverted'].includes(row.kind)?'Check that the source still covers this project before changing its status.':
       'Compare the source with the current record and accept only verified changes.')};
  }

  function matchesOutlook({group,issue}, filter) {
    return filter==='current' ? group==='under-construction'||group==='estimated-current' : group===filter || Boolean(issue&&issue===filter);
  }

  function matchesFilter(row, filter, today) {
    if (!filter) return true;
    if (Object.hasOwn(outlookLabels,filter)) return matchesOutlook(constructionOutlook(row,today??atlantaDay()),filter);
    if (filter === 'manual') return Boolean(row.manualSchedule);
    if (filter === 'changed') return agencyChanged(row);
    if (Object.hasOwn(dateLabels,filter)) return dateKind(row)===filter;
    const dates = coverage(row);
    switch (filter) {
      case 'missing': return dates.missingStart || dates.missingFinish;
      case 'start': return dates.missingStart;
      case 'finish': return dates.missingFinish;
      default: return true;
    }
  }

  function matchesSearch(row, query) {
    const words = value => clean(value).normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
    const terms = words(query);
    if (!terms.length) return true;
    const records = [row, ...(row.arcReferences || []),row.gdotReference,row.localReference].filter(Boolean);
    const searchable = records.map(record => words([
      record.name, record.sourceId, record.municipality, record.agency, record.limits, record.permit?record.activity:null,
      ...(record.identifiers?.arcIds || []), ...(record.identifiers?.gdotPis || [])
    ].join(' ')).join(' ')).join(' ');
    return terms.every(term => searchable.includes(term));
  }

  function validate(values, row) {
    const record = {
      infrastructure_id: row.id,
      project_name: row.name,
      source_url: land.http(values.source_url),
      agency_start: clean(row.start) || null,
      agency_finish: clean(row.finish) || null
    };
    for (const endpoint of endpoints) {
      const key = 'construction_' + endpoint;
      const value = clean(values[key]);
      if (value && !manualRange(value)) throw Error('Enter a valid ' + endpoint + ' as YYYY, YYYY-MM, or YYYY-MM-DD.');
      const status = values[endpoint + '_certainty'];
      if (value && !Object.hasOwn(certainty, status)) throw Error('Choose the certainty of the ' + endpoint + ' date.');
      record[key] = value || null;
      record[endpoint + '_certainty'] = value ? status : null;
    }
    if (!record.construction_start && !record.construction_finish) throw Error('Enter at least one construction date.');
    if (!record.source_url || record.source_url.length > 2000) throw Error('Enter a valid HTTP or HTTPS source link.');
    const effective = apply(row, record);
    const start = land.dateRange(effective.start), finish = land.dateRange(effective.finish);
    if (start && finish && start.first > finish.last) throw Error('The construction finish must be on or after the start, including any agency date in use.');
    return record;
  }

  function findingSchedule(finding) {
    return endpoints.flatMap(endpoint => {
      const evidence = (finding.comparisons || []).filter(comparison =>
        findingDateFields[endpoint].includes(clean(comparison.field || comparison.label).toLowerCase()));
      if (evidence.length !== 1) return [];
      const {before, after} = evidence[0];
      const date = after?.length === 1 && manualRange(clean(after[0])) ? clean(after[0]) : null;
      return [{endpoint, evidence: evidence[0], before, after, date}];
    });
  }

  // Compare project evidence by identity, never by a name, street or proximity.
  // Earlier checks remain individually reviewable, but are not another agency vote.
  function findingPhase(row) {
    const fields=row.comparisons||[];
    for(const pattern of [
      /^(?:(?:published|project|construction) phase|phase|RATL_STATUS|current stage(?: of project)?|current_stage_of_project)$/i,
      /^(?:(?:project|published|current) status|status)$/i
    ]) {
      const matches=fields.filter(c=>pattern.test(c.field||c.label));
      if(matches.length)return matches.length===1?matches[0]:null;
    }
    return null;
  }

  function reviewEvidence(row) {
    const schedule=findingSchedule(row);
    const incoming=field=>field?.after?.map(clean).filter(Boolean);
    const get=endpoint=>incoming(schedule.find(s=>s.endpoint===endpoint)?.evidence);
    // These are contract milestones, not proof of field work. Keep them out
    // of the construction date editor and identify them in the comparison.
    const field=name=>incoming(row.comparisons?.find(c=>c.field===name));
    const notice=field('Notice to proceed'),scheduled=field('Scheduled completion');
    const start=get('start'),finish=get('finish');
    return {row,phase:incoming(findingPhase(row)),notice:!start?.length&&notice?.length,
      scheduled:!finish?.length&&scheduled?.length,start:start?.length?start:notice||start,finish:finish?.length?finish:scheduled||finish};
  }

  // Discovery records may predate an official project. These are reversible
  // display groups only. Scope them to the agency and jurisdiction, and
  // keep the original record, phase, version and geometry for each action.
  function discoveryGroups(items) {
    const groups=new Map();
    const cleanText=v=>String(v??'').trim().replace(/\s+/g,' ');
    const normalized=v=>cleanText(v).toLowerCase();
    const canonicalStreet=v=>normalized(v).replace(/\.$/,'').replace(/\b(road|drive|street|avenue|boulevard|parkway|lane|trail|court|highway|way)$/i,
      word=>({road:'rd',drive:'dr',street:'st',avenue:'ave',boulevard:'blvd',parkway:'pkwy',lane:'ln',trail:'trl',court:'ct',highway:'hwy',way:'way'})[word]);
    for(const item of items){
      const agency=normalized(item.agency||item.feed),place=normalized(item.jurisdiction);
      const project=cleanText(item.infrastructure_id||item.project_id||item.projectId);
      const title=cleanText(item.name);
      // A GlobalID/key identifies one feature. A fuzzy match or a guessed
      // road centerline cannot establish a shared project identity.
      const street=cleanText(item.street||item.streetName||title.match(/^(.+?)\s+·\s+proposed sidewalk\b/i)?.[1]);
      const kind=project?'project':street?'street':'title';
      const subject=project||(street?canonicalStreet(street):normalized(title));
      const safe=agency&&subject&&(place||project)&&!['unknown','unnamed','n/a','various','tbd'].includes(subject);
      const key=safe?JSON.stringify([agency,place,kind,subject]):'single:'+item.id;
      if(!groups.has(key))groups.set(key,{key,kind,label:street||title,members:[]});
      groups.get(key).members.push(item);
    }
    return [...groups.values()];
  }

  function reviewGroups(rows,byId,today=atlantaDay()) {
    const groups=new Map();
    for(const row of rows){
      const id=row.infrastructure_id;
      const record=id&&byId?.get(id);
      const canonical=record?.project?.possibleMatches?.length?null:record?.project?.id;
      const key=id?'project:'+(canonical||id):'unlinked:'+row.id;
      if(!groups.has(key))groups.set(key,{key,record,members:[]});
      groups.get(key).members.push(row);
    }
    const horizon=today+91*86400000;
    const rangesDiffer=ranges=>ranges.length>1&&Math.max(...ranges.map(d=>d.first))>Math.min(...ranges.map(d=>d.last));
    const phaseKey=v=>clean(v).toLowerCase().replace(/\s+/g,' ').replace(/^under construction$/,'construction').replace(/^completed$/,'complete');
    const list=[...groups.values()];
    for(const group of list){
      const {record,members}=group;
      const project=record?.project,timing=record?.timing;
      const tracker=project&&!project.permit?land.constructionDates(project):{};
      const checks=members.slice().sort((a,b)=>Date.parse(b.checked_at)-Date.parse(a.checked_at)).map(reviewEvidence);
      const latest=new Set();
      const plans=[];
      for(const check of checks){
        const {row}=check,source=JSON.stringify([row.infrastructure_id,row.source_name]);
        check.earlier=latest.has(source);
        latest.add(source);
        if(!check.earlier&&!['missing','reverted'].includes(row.kind))plans.push(check);
      }
      const stops=Boolean(record?.near?.stops?.length||record?.near?.sr2t?.length);
      const flags=[], conflicts=[];
      const phaseSet=new Set(plans.flatMap(p=>p.phase||[]).map(phaseKey).filter(p=>p&&!/^(unknown|not published|tbd|unpublished)$/.test(p)));
      if(phaseSet.size>1)conflicts.push('phase');
      let differs=Boolean(project?.sourceStatus&&phaseSet.size&&!phaseSet.has(phaseKey(project.sourceStatus)));
      let soon=['under-construction','estimated-current'].includes(timing?.group);
      const upcoming=(start,finish)=>start&&start.last<horizon&&(start.first>=today||
        (start.last<today+86400000&&finish?.first>=today));
      const start=land.dateRange(tracker.start),finish=land.dateRange(tracker.finish);
      const inactive=['inactive','completed'].includes(timing?.group);
      const canScreen=!inactive&&!project?.longRange&&!project?.studyOnly&&!project?.permit;
      if(canScreen&&upcoming(start,finish))soon=true;
      for(const endpoint of endpoints){
        const values=plans.flatMap(p=>p[endpoint]||[]).map(manualRange).filter(Boolean);
        if(rangesDiffer(values))conflicts.push(endpoint);
        const current=land.dateRange(tracker[endpoint]);
        if(current&&values.some(v=>rangesDiffer([v,current])))differs=true;
      }
      for(const plan of plans){
        const a=plan.start?.length===1&&manualRange(plan.start[0]);
        const b=plan.finish?.length===1&&manualRange(plan.finish[0]);
        if(a&&b&&a.first>b.last)conflicts.push('invalid window');
        else if(canScreen&&upcoming(a,b)&&!plan.phase?.some(v=>/^(?:complete|completed|closed|cancelled|canceled|on hold|postponed)$/i.test(v)))soon=true;
      }
      const conflict=Boolean(conflicts.length||['completion-conflict','schedule-conflict'].includes(timing?.issue)||
        plans.some(({row})=>row.kind==='discrepancy'||row.comparisons?.some(c=>
          c.field==='Schedule review'&&c.after?.some(v=>/conflict|disagree|discrepancy|precedes|remains open/i.test(v)))));
      const uncertain=checks.some(c=>!c.earlier&&['missing','reverted'].includes(c.row.kind));
      const needsId=!members[0].infrastructure_id||project?.possibleMatches?.length;
      if(conflict)flags.push(conflicts.length?'Check '+[...new Set(conflicts)].join(' / '):'Source conflict');
      else if(differs)flags.push('Differs from Tracker');
      if(soon)flags.push('Current or next 90 days');
      if(stops)flags.push('Near stops or SR2T');
      const priority=Math.max(...members.map(r=>reviewPriority(r,record).rank));
      const rank=(conflict?100:0)+(soon?40:0)+(stops?20:0)+(differs?5:0)+priority;
      const action=needsId?'Check the project identity before applying changes.':
        uncertain?'Verify source coverage with the agency before changing the record.':
        conflict?'Request agency confirmation of conflicting fields. Keep the current values until verified.':
        timing?.issue?timing.action||timing.reason:
        differs?'Verify the difference against the dated source. Publish only the fields you can confirm.':
        soon?'Verify the work window and whether construction has started.':
        'Check the source and keep the current record unless the change is verified.';
      Object.assign(group,{checks,flags,rank,conflict,soon,stops,action,
        caution:Boolean(needsId||conflict||uncertain||timing?.issue)});
    }
    return list.sort((a,b)=>b.rank-a.rank);
  }


  function verifiedSchedule(agency, saved, sourceUrl, selection, confidence = {}) {
    const values = {...saved, source_url: sourceUrl};
    for (const [endpoint, date] of Object.entries(selection)) {
      values['construction_' + endpoint] = date;
      values[endpoint + '_certainty'] = confidence[endpoint] || 'estimated';
    }
    const record = validate(values, agency);
    for (const endpoint of endpoints) {
      record[endpoint + '_source_url'] = !record['construction_' + endpoint] || selection[endpoint]
        ? null : saved?.[endpoint + '_source_url'] || saved?.source_url || null;
    }
    return record;
  }

  function verifiedReview(agency, saved, selection, confidence, sources, phase) {
    const endpointsChanged = Object.keys(selection);
    const record = endpointsChanged.length
      ? verifiedSchedule(agency, saved, sources[endpointsChanged[0]], selection, confidence)
      : {
          infrastructure_id: agency.id,
          project_name: agency.name,
          source_url: saved?.source_url || phase.url,
          agency_start: saved?.agency_start ?? null,
          agency_finish: saved?.agency_finish ?? null,
          ...Object.fromEntries(endpoints.flatMap(endpoint => [
            ['construction_' + endpoint, saved?.['construction_' + endpoint] ?? null],
            [endpoint + '_certainty', saved?.[endpoint + '_certainty'] ?? null],
            [endpoint + '_source_url', saved?.['construction_' + endpoint]
              ? saved[endpoint + '_source_url'] || saved.source_url : null]
          ]))
        };
    for (const endpoint of endpointsChanged) record[endpoint + '_source_url'] = sources[endpoint];
    if (phase) {
      record.reviewed_phase = phase.value;
      record.phase_source_url = phase.url;
    }
    return record;
  }

  return {permitCategory,permitKinds,segmentsDisagree, eligible, apply, verifiedReview, endpointLabel, gdotSummary, gdotDetails, scheduleSummary, routeEndpointLabel, routeConstructionLabel, projectDateSources, routeDateSources, agencyChanged, reviewSnapshot, reviewNeeded, coverage, dateLabels, dateKind, scheduleCounts, atlantaDay, permitCoverage, outlookLabels, reviewPriority, reviewActions, impactFilters, timingAllowed, constructionOutlook, matchesOutlook, matchesFilter, matchesSearch, validate, discoveryGroups, reviewGroups, findingPhase, findingSchedule, verifiedSchedule, certainty};
});
