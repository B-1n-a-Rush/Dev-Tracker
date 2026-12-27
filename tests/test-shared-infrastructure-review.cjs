const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const { harness } = require('./helpers/bus-dom.cjs');
const { monitoringFindings } = require('../scripts/infrastructure-review-import.cjs');
const dates = require('../trackside-infrastructure-dates.js');

const checkedAt = '2026-11-24T18:00:00.000Z';
const changes = [{
  id: 'd7', name: 'Example Road', kind: 'changed',
  changes: [{ field: 'Construction start', before: ['2026-11-09'], after: ['2027-07-19'] }]
}];

test('Shared monitoring findings retain their comparison and ignore failed feeds', () => {
  const report = {
    checkedAt, atlantaGIS: { status: 'failed' },
    sources: [
      { id: 'dk-splost-lines', name: 'DeKalb', url: 'https://example.com/roads', checkedAt, status: 'checked', changes },
      { id: 'clayton-gdot', name: 'Clayton', status: 'failed', changes }
    ]
  };
  const findings = monitoringFindings(report, null);
  assert.equal(findings.length, 1);
  assert.deepEqual(monitoringFindings(report, null), findings);
  assert.equal(findings[0].infrastructure_id, 'dk-splost:d7');
  assert.equal(findings[0].priority, 2);
  assert.equal(findings[0].comparisons[0].after[0], '2027-07-19');
  assert.equal(findings[0].decision, undefined);
});

test('Repeat Atlanta GIS findings keep the same ID and stale GIS reports are ignored', () => {
  const report = { checkedAt, sources: [], atlantaGIS: { status: 'checked', checkedAt, reverted: [] } };
  const gis = {
    checkedAt, source: 'https://example.com/gis',
    changes: [{
      id: '42', name: 'Example Bridge', kind: 'changed',
      differences: [{ field: 'CONSTRUCTION_START_DATE', before: [Date.UTC(2025, 8, 11)], after: [Date.UTC(2027, 6, 19)] }]
    }]
  };
  const [finding] = monitoringFindings(report, gis);
  assert.equal(finding.comparisons[0].after[0], '2027-07-19');
  assert.equal(finding.infrastructure_id, 'atl-capital:42');
  const later = '2026-12-08T18:00:00.000Z';
  const nextReport = { ...report, checkedAt: later, atlantaGIS: { ...report.atlantaGIS, checkedAt: later } };
  assert.deepEqual(monitoringFindings(nextReport, gis), []);
  assert.equal(monitoringFindings(nextReport, { ...gis, checkedAt: later })[0].id, finding.id);
});


function startQueue({rows,save,publish,dateContext,sync,onMap,inspection}) {
  const {context} = harness();
  context.AbortController=AbortController;
  const create = context.document.createElement;
  context.document.createElement = tag => {
    const element = create(tag);
    element.classList.toggle = () => {};
    return element;
  };
  context.document.createTextNode = text => ({textContent:text,className:'',children:[]});
  context.TracksideInfrastructureDates = dates;
  context.TracksideLand = {
    infrastructureSources:[{id:'atl-capital',url:'https://example.gov/gis/0'}],
    infrastructureDateContext:dateContext,
    syncInfrastructureDates:sync
  };
  context.tracksideSupabase = {
    listInfrastructureSourceFindings:async () => rows().map(row=>({...row})),
    saveInfrastructureSourceReview:save,
    publishInfrastructureSourceDates:publish
  };
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../trackside-infrastructure-queue.js'),'utf8'),context);
  const host = context.document.createElement('div');
  const queue = context.TracksideInfrastructureQueue.mount(host,onMap,inspection);
  return {queue,host,context};
}

function fixture(id, fields={}) {
  return {
    id, project_name:'Example '+id, infrastructure_id:'atl-capital:'+id,
    checked_at:checkedAt, source_name:'Atlanta DOT project pages', source_url:'https://example.gov/projects/'+id+'/',
    kind:'discrepancy', reason:'Verify phase and dates.', decision:'pending', review_version:0,
    previous_label:'Published GIS', incoming_label:'Agency project page', comparisons:[],
    ...fields
  };
}

test('Review actions advance to the next pending finding and preserve deferred and reviewed views', async () => {
  const rows = [fixture('100'),fixture('200')];
  let received;
  const {host,queue} = startQueue({
    rows:()=>rows,
    async save(id, version, decision, note) {
      received = [id,version,decision,note];
      const row = rows.find(item=>item.id === id);
      Object.assign(row,{decision,review_note:note,review_version:version+1});
      return {...row};
    }
  });
  await new Promise(setImmediate);
  const list=host.children[3];
  const first=list.children[0];
  assert.equal(first.open,true);
  const form=first.querySelector('.infra-review-form');
  form.children[0].children[0].value='Ask Atlanta DOT.';
  await form.querySelector('.infra-review-form-actions').children[0].click();
  assert.deepEqual(received,['100',0,'agency_confirmation','Ask Atlanta DOT.']);
  assert.equal(list.children.length,1);
  assert.match(list.children[0].textContent,/Example 200/);
  assert.equal(list.children[0].open,true);
  assert.match(host.children[1].textContent,/1 to review · 1 awaiting agency confirmation/);
  await list.children[0].querySelector('.infra-review-form-actions').children[1].click();
  assert.match(list.textContent,/No findings match this view/);
  const filter=host.children[2].children[1];
  filter.value='agency_confirmation';
  await filter.fire('change');
  assert.match(list.textContent,/Example 100/);
  assert.equal(list.children[0].querySelector('.infra-review-form').children[0].children[0].value,'Ask Atlanta DOT.');
  filter.value='reviewed';
  await filter.fire('change');
  assert.match(list.textContent,/Example 200/);
  rows.push(fixture('300'));
  filter.value='pending';
  await filter.fire('change');
  await queue.refresh();
  assert.match(list.textContent,/Example 300/);
  queue.destroy();
  assert.equal(host.children.length,0);
});

test('Disputed dates can be published from the queue with their own provenance after deliberate field decisions', async () => {
  const row=fixture('4114',{comparisons:[
    {field:'RATL_STATUS',label:'Published phase',before:['Construction'],after:['Planning/Scoping']},
    {field:'CONSTRUCTION_START_DATE',label:'Construction start',before:['2026-06-12'],after:['2027-07-19']},
    {field:'CONSTRUCTION_COMPLETION_DATE',label:'Construction finish',before:['2029-06-21'],after:['2029-11-11']}
  ]});
  const agency={id:row.infrastructure_id,sourceId:row.id,name:row.project_name,start:'2026-06-12',finish:'2029-06-21',source:{kind:'atlanta'}};
  const saved={infrastructure_id:agency.id, construction_start:'2026-06-14',start_certainty:'confirmed',
    source_url:'https://example.gov/verified-start',updated_at:checkedAt};
  const alternative='https://example.gov/verified-finish';
  let profile=dates.apply(agency,saved);
  let writeCount=0;
  let mapArgs;
  const {host,queue,context}=startQueue({
    rows:()=>[row,fixture('4200')],
    onMap:(...args)=>{mapArgs=args;},
    async dateContext(id) { assert.equal(id,agency.id); return {agency,profile}; },
    async publish(id,version,note,schedule,baseline) {
      writeCount++;
      assert.equal(id,row.id);
      assert.equal(version,0);
      assert.equal(baseline,saved);
      assert.equal(schedule.construction_start,'2026-06-14');
      assert.equal(schedule.construction_finish,'2029-10-15');
      assert.equal(schedule.finish_certainty,'confirmed');
      assert.equal(schedule.finish_source_url,alternative);
      assert.equal(schedule.reviewed_phase,undefined);
      return {
        finding:{...row,decision:'verified_update',review_version:1,review_note:note},
        schedule:{...schedule,source_url:row.source_url}
      };
    },
    sync(stored){ profile=dates.apply(agency,stored); }
  });
  await new Promise(setImmediate);
  const card=host.children[3].children[0];
  assert.match(card.textContent,/Evidence confidence 35\/100/);
  assert.match(card.textContent,/Current Tracker date.*Jun 14, 2026.*Published GIS.*2026-06-12/);
  const actions=card.querySelector('.data-health-actions');
  const gis=actions.children.find(link=>link.textContent.includes('GIS record'));
  assert.equal(new URL(gis.href).searchParams.get('where'),"PROJECT_NUMBER = '4114'");
  const comparison=card.querySelector('.infra-review-schedule');
  const [start,finish]=comparison.children.slice(-2);
  const startChoice=start.querySelector('.infra-review-date-decision');
  const finishChoice=finish.querySelector('.infra-review-date-decision');
  assert.equal(finishChoice.options.some(option => option._optionValue === 'source'),false);
  startChoice.value='keep';
  await startChoice.fire('change');
  finishChoice.value='manual';
  await finishChoice.fire('change');
  const manual=finish.querySelector('.infra-review-edit-endpoint');
  const [date,certainty,source]=manual.children.map(label=>label.children[0]);
  const form=card.querySelector('.infra-review-form');
  const publish=form.querySelector('.proposal-primary');
  assert.equal(publish.disabled,true);
  date.value='2029-10-15';
  certainty.value='confirmed';
  source.value=alternative;
  await source.fire('input');
  assert.equal(publish.disabled,true);
  const phaseChoice=card.querySelector('.infra-review-phase-decision');
  phaseChoice.value='keep';
  await phaseChoice.fire('change');
  assert.equal(publish.disabled,false);
  // Map review uses the same decisions and source, without dropping the queue draft.
  await actions.children.find(link=>link.tagName==='BUTTON').click();
  assert.equal(mapArgs[0].length,2);
  assert.equal(mapArgs[1].id,row.id);
  const panel=context.document.createElement('section');
  const mapCard=queue.mapCard(mapArgs[1],{panel});
  await new Promise(setImmediate);
  assert.match(mapCard.querySelector('.proposal-primary').textContent,/Publish finish date/);
  await form.handlers.submit[0]({preventDefault() {}});
  assert.equal(writeCount,1);
  assert.match(host.children[1].textContent,/accepted fields published/);
  assert.match(host.children[3].children[0].textContent,/Example 4200/);
  assert.deepEqual(dates.projectDateSources(profile),[
    {label:'Start source',url:saved.source_url},{label:'Finish source',url:alternative}
  ]);
  queue.destroy();
});

test('A stale review stays visible and cannot be repeated until the latest decision is loaded', async () => {
  let row=fixture('500');
  let writes=0;
  const {host,queue}=startQueue({
    rows:()=>[row],
    async save() {
      writes++;
      row={...row,decision:'keep_current',review_version:1};
      throw Object.assign(Error('This finding changed. Refresh findings.'),{status:409});
    }
  });
  await new Promise(setImmediate);
  const list=host.children[3];
  const card=list.children[0];
  const keep=card.querySelector('.infra-review-form-actions').children[1];
  await keep.click();
  await keep.click();
  assert.equal(writes,1);
  assert.equal(keep.disabled,true);
  assert.match(card.textContent,/This finding changed/);
  await card.querySelector('.infra-review-result').children[0].click();
  await new Promise(setImmediate);
  assert.match(list.textContent,/No findings match this view/);
  assert.match(host.children[1].textContent,/1 reviewed/);
  queue.destroy();
});

for (const [source,choice,expected] of [
 ['GIS','gis','Engineering/Design'],['project page','incoming','Planning/Scoping']
]) {
 test('The queue publishes the '+source+' phase by itself with its own evidence URL', async () => {
  const phase={field:'RATL_STATUS',label:'Published phase',before:['Engineering/Design'],after:['Planning/Scoping']};
  const row=fixture('4120',{comparisons:[phase]});
  const agency={id:row.infrastructure_id,sourceId:'4120',name:row.project_name,source:{kind:'atlanta'},
    sourceStatus:'Construction',raw:{RATL_STATUS:'Engineering/Design'},start:'2027-06',finish:'2029-08'};
  const saved={infrastructure_id:agency.id,construction_start:'2027-07',start_certainty:'estimated',
    source_url:'https://example.gov/earlier-review',updated_at:checkedAt};
  let submitted;
  const {host,queue}=startQueue({
    rows:()=>[row],
    async dateContext() { return {agency,profile:dates.apply(agency,saved)}; },
    async publish(id,version,note,record,baseline) {
      assert.equal(baseline,saved);
      submitted=record;
      return {finding:{...row,decision:'verified_update',review_version:1},schedule:record};
    },
    sync() {}
  });
  await new Promise(setImmediate);
  const card=host.children[3].children[0];
  assert.match(card.textContent,/Current Tracker phase\s+Construction/);
  const choiceField=card.querySelector('.infra-review-phase-decision');
  assert.deepEqual(choiceField.options.map(option=>option._optionValue),['pending','keep','gis','incoming']);
  const publish=card.querySelector('.proposal-primary');
  assert.equal(publish.disabled,true);
  choiceField.value=choice;
  await choiceField.fire('change');
  assert.equal(publish.disabled,false);
  assert.equal(publish.textContent,'Publish phase');
  await card.querySelector('.infra-review-form').handlers.submit[0]({preventDefault(){}});
  assert.equal(submitted.reviewed_phase,expected);
  if (choice === 'gis') assert.equal(new URL(submitted.phase_source_url).searchParams.get('where'),"PROJECT_NUMBER = '4120'");
  else assert.equal(submitted.phase_source_url,row.source_url);
  assert.equal(submitted.construction_start,saved.construction_start);
  assert.equal(submitted.start_certainty,saved.start_certainty);
  assert.equal(submitted.start_source_url,saved.source_url);
  assert.equal(submitted.construction_finish,null);
  assert.equal(dates.apply(agency,submitted).sourceStatus,expected);
  queue.destroy();
 });
}

test('Schedule checks prioritize transit exposure and keep missing locations and saved decisions accessible',async()=>{
  const saved=[fixture('10'),fixture('20')];
  const records=saved.map(({infrastructure_id:id,project_name:name},i)=>{
    const project={id,name,source:{kind:'atlanta',name:'Atlanta'},agency:'Atlanta DOT',sourceStatus:'Design',
      finish:'2025-01',geometry:i?{type:'Point',coordinates:[-84.4,33.7]}:null};
    return {project,timing:dates.constructionOutlook(project,Date.UTC(2026,11,18)),near:i?
      {routes:[{id:'r',name:'78 Cleveland',distance:50}],sr2t:[{id:'s',name:'Site 24',distance:10}]}:{unmapped:true}};
  });
  const inspection=async()=>({byId:new Map(records.map(r=>[r.project.id,r])),problems:records,
    stats:{checked:2,unlocated:1,held:0},warnings:[]});
  let mapped;
  const {host,queue}=startQueue({rows:()=>saved,inspection,onMap:(rows,row)=>{mapped=row.infrastructure_id;}});
  await new Promise(setImmediate);
  const controls=host.children[2],list=host.children[3];
  assert.match(list.children[0].textContent,/Example 20/);
  assert.match(list.children[0].textContent,/Priority near transit/);
  assert.match(list.children[0].textContent,/Site 24/);
  assert.match(list.children[0].textContent,/Recommended action/);
  controls.children[0].value='78 Cleveland';
  await controls.children[0].fire('input');
  assert.equal(list.children.length,1);
  await controls.querySelector('.infra-check-filters').children[1].click();
  assert.equal(controls.children[1].value,'schedule');
  assert.match(list.textContent,/Open saved finding/);
  assert.equal(list.children[0].querySelector('.infra-review-form'),undefined);
  controls.children[0].value='';
  controls.children[3].value='unknown';
  await controls.children[3].fire('change');
  assert.equal(list.children.length,1);
  assert.match(list.textContent,/Location missing/);
  const links=list.querySelector('.data-health-actions');
  await links.children.find(child=>child.textContent==='Open project details').click();
  assert.equal(mapped,'atl-capital:10');
  assert.ok(saved.every(r=>r.decision==='pending'));
  queue.destroy();
});

test('Regional projects keep one queue and map entry, with independent notes and decisions',async()=>{
  const input=[
    fixture('1',{source_name:'Sandy Springs points',kind:'changed',infrastructure_id:'sandy-points:12'}),
    fixture('2',{source_name:'Sandy Springs lines',kind:'changed',infrastructure_id:'sandy-lines:12'}),
    fixture('3',{source_name:'Fulton',kind:'changed',infrastructure_id:'fulton-tsplost:12'})
  ];
  let mapped;
  const calls=[];
  const {host,queue}=startQueue({rows:()=>input,onMap:rows=>{mapped=rows;},save:async(id,version,decision,note)=>{
    calls.push({id,version,decision,note});
    return {...input.find(f=>f.id===id),decision,review_version:version+1};
  }});
  await new Promise(setImmediate);
  const list=host.children[3];
  assert.equal(list.children.length,2);
  const first=list.children[0];
  assert.match(first.textContent,/2 findings · 2 sources/);
  await first.querySelector('.data-health-actions').children.find(b=>b.textContent==='Review on map').click();
  assert.equal(mapped.length,2);
  assert.equal(mapped[0].infrastructure_id,'sandy:12');
  const form=first.querySelector('.infra-review-form');
  form.children[0].children[0].value='Only the point record';
  await form.querySelector('.proposal-reject').click();
  assert.deepEqual(calls,[{id:'1',version:0,decision:'keep_current',note:'Only the point record'}]);
  assert.ok(list.children[0].open);
  assert.match(list.children[0].textContent,/Sandy Springs lines/);
  assert.equal(list.children[0].querySelector('.infra-review-form').children[0].children[0].value,'');
  queue.destroy();
});
