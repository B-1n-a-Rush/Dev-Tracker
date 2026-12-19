const {test}=require('node:test');
const assert=require('node:assert/strict');
const runtimeFile=require('./helpers/runtime-file.cjs');
const D=require(runtimeFile('trackside-infrastructure-dates.js'));
const bus=require(runtimeFile('trackside-bus-core.js'));
const capital=require(runtimeFile('trackside-coordination-core.js'));
const sources=require(runtimeFile('trackside-infrastructure-sources.js'));
const {projectRecord}=require('../scripts/check-regional-infrastructure-feeds.cjs');
const {compareSource,atlantaScheduleChecks}=require('../scripts/check-all-infrastructure-sources.cjs');
const {monitoringFindings}=require('../scripts/infrastructure-review-import.cjs');
const today=Date.UTC(2026,11,18);
const review=row=>D.constructionOutlook(row,today);
const active={sourceStatus:'Construction',start:'2026-06',finish:'2026-12'};

test('All feed families honor sourced dates and separate current evidence from overdue, conflicts and missing timing',()=>{
  for(const source of sources){
    const base={source,id:source.id+':x',name:'Example',sourceId:'x',sourceStatus:'Design'};
    const manual=(finish,start='2026-05')=>D.apply(base,{construction_start:start,construction_finish:finish,start_certainty:'estimated',finish_certainty:'estimated'});
    assert.equal(review(base).group,'timing-unknown',source.id);
    assert.equal(review(manual('2027-01')).group,'estimated-current');
    assert.equal(review(manual('2026-12')).issue,undefined);
    assert.equal(review({...manual('2026-12'),sourceStatus:'Construction'}).group,'under-construction');
    assert.equal(review(manual('2026-11')).issue,'overdue');
    assert.equal(review(manual('2026-10','2026-11')).issue,'schedule-conflict');
    assert.equal(review({...manual('2026-09'),sourceStatus:'Canceled'}).group,'inactive');
    assert.equal(review({...manual('2026-09'),complete:true}).group,'completed');
    assert.equal(D.matchesFilter(manual('2026-09'),'overdue',today),true);
    assert.equal(D.matchesFilter(manual('2026-09'),'timing-review',today),true);
    assert.equal(D.matchesFilter(manual('2026-09'),'current',today),false);
  }
  assert.equal(review({...active,start:'2027',finish:'2028'}).issue,'schedule-conflict');
  assert.equal(review({...active,arcReferences:[{complete:true}]}).issue,'completion-conflict');
  assert.equal(review({...active,source:{kind:'clayton'},raw:{ActComplDate:'2026-09'}}).issue,'completion-conflict');
  assert.equal(review({...active,segmentConflict:true}).issue,'schedule-conflict');
  assert.equal(D.segmentsDisagree(active,{...active,finish:'2026-12-01'}),false);
  assert.equal(D.segmentsDisagree(active,{...active,finish:'2027'}),true);
});

test('Program and activity dates, N/A and absent dates cannot create overdue alerts in either tool',()=>{
  for(const kind of ['arc','watershed','splost','clayton-resurfacing','fulton']){
    const row={source:{kind},sourceStatus:'Design',start:'2021',finish:kind==='fulton'?'Not Applicable':'2022'};
    assert.equal(review(row).group,'timing-unknown');
    assert.equal(capital.projectWindow(row).kind,'unknown');
    assert.equal(bus.phases(row)[0].kind,'unknown');
  }
  const water={source:{kind:'watershed'},raw:{CONSTRUCTION_COMPLETION_DATE:'2026-11'}};
  assert.equal(review(water).issue,'overdue');
  assert.equal(review({...active,finish:'2026-12-18'}).issue,undefined);
  assert.equal(review({...active,finish:'2026-12-17'}).issue,'overdue');
});

test('Review context uses published alignments, deduplicates directions and sites, and does not rank unmapped projects as clear',()=>{
  const p=[-84.39,33.75],line=[p,[-84.388,33.75]],geometry={type:'MultiLineString',coordinates:[line]};
  const data={routes:[{line_id:'a',line_name:'78 Road'}],directions:['n','s'].map(dir_id=>({dir_id,line_id:'a',geometry})),
    stops:[{stop_id:'1',stop_name:'A',geometry:{type:'Point',coordinates:p}}],
    relationships:['n','s'].map(dir_id=>({dir_id,stop_id:'1'}))};
  const [near,far,missing]=bus.reviewContext({data,overrides:{a:{mode:'local_bus',evidence:'Unit test'}},
    corridors:[{id:'art',name:'ART',geometry}],sites:[{id:'site1',name:'Stop pair',points:[p,p]}],
    projects:[{id:'1',geometry:{type:'Point',coordinates:[-84.39,33.7506]}},{id:'2',geometry:{type:'Point',coordinates:[-84.39,33.751]}},{id:'3'}]});
  for(const key of ['routes','stops','sr2t','capital']){
    assert.equal(near[key].length,1);
    assert.equal(far[key].length,0);
  }
  assert.equal(missing.unmapped,true);
  const priority=value=>D.reviewPriority({priority:2},{near:value});
  assert.ok(priority(near).priority);
  assert.ok(priority(near).rank>priority(far).rank);
  assert.ok(!priority(missing).priority);
  assert.ok(!D.reviewPriority({priority:0},{near}).priority);
});

test('Fulton and county feeds create one review when a finish passes even without a source edit',()=>{
  const fulton=sources.find(s=>s.kind==='fulton');
  const record=projectRecord({project_id:'F-1',project_name_title:'Bridge',estimated_start_date_for:'2020',estimated_construction:'November, 2026',current_stage_of_project:'Design'},fulton);
  const day='2026-12-01T06:00:00Z';
  const check=(s,previous,at,records)=>compareSource({...s,url:s.viewer},previous,{status:'fulfilled',value:{records}},at);
  for(const source of sources.filter(s=>['fulton','clayton','atlanta','watershed','splost'].includes(s.kind))){
    const pre=check(source,null,'2026-12-01T04:00:00Z',[record]);
    assert.equal(pre.changes.length,0);
    const late=check(source,pre,day,[record,record]);
    assert.equal(late.changes.length,1);
    const [f]=monitoringFindings({checkedAt:day,sources:[late]});
    assert.equal(f.priority,2);
    assert.match(f.reason,/finish has passed/);
    const failed=compareSource(source,late,{status:'rejected',reason:Error('HTTP 503')},day);
    assert.equal(check(source,failed,day,[record]).changes.length,0);
  }
});
test('Atlanta GIS calendar reviews skip simultaneous GIS changes and project page alerts',()=>{
 const features=['1','2','3'].map(PROJECT_NUMBER=>({properties:{PROJECT_NUMBER,FUNDING_PROJECT_NAME:'Road '+PROJECT_NUMBER,RATL_STATUS:'Construction',CONSTRUCTION_COMPLETION_DATE:Date.UTC(2026,5,3)}}));
 const day='2026-12-18T12:00:00Z';
 const first=atlantaScheduleChecks(features,null,{changes:[{id:'1'}]},{changes:[{id:'2'}]},day);
 const findings=monitoringFindings({checkedAt:day,sources:[first]});
 assert.deepEqual(findings.map(f=>f.infrastructure_id),['atl-capital:3']);
 assert.equal(atlantaScheduleChecks(features,first,null,null,day).changes.length,0);
});
