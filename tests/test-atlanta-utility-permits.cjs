const {test}=require('node:test');
const assert=require('node:assert/strict');
const runtime=require('./helpers/runtime-file.cjs');
const land=require(runtime('trackside-land-core.js'));
const dates=require(runtime('trackside-infrastructure-dates.js'));
const bus=require(runtime('trackside-bus-core.js'));
const capital=require(runtime('trackside-coordination-core.js'));
const shapes=require(runtime('trackside-shape-data.js'));
const sources=require(runtime('trackside-infrastructure-sources.js'));
const {projectRecord}=require('../scripts/check-regional-infrastructure-feeds.cjs');
const {compareSource}=require('../scripts/check-all-infrastructure-sources.cjs');
const source=sources.find(s=>s.id==='atl-utility');
const today=Date.UTC(2026,11,18);
function part(change={},lon=-84.4){
  return {properties:{PERMIT_NUMBER:'ATLFRN12',APPLICATION_STATUS:'approved',LOCATION_NAME:'Example St',
    COMPANY_NAME:'Utility A',START_DATE:Date.parse('2026-12-18T05:00:00Z'),END_DATE:Date.parse('2026-12-20T05:00:00Z'),
    APPLICANT_NAME:'Private contact',COMPANY_PHONE:'Private phone',...change},
    geometry:{type:'LineString',coordinates:[[lon,33.74],[lon,33.76]]}};
}
const inventory=(...fs)=>land.permitInventory(fs,source,today);
const records=(...fs)=>inventory(...fs).features.map(f=>land.infrastructure(f,source));

test('Timing choices distinguish permit windows, construction and shared date comparisons',()=>{
  for(const key of ['permit-current','permit-upcoming']){
    assert.ok(dates.timingAllowed(key));
    assert.ok(dates.timingAllowed(key,'Utility work permits'));
    assert.ok(dates.timingAllowed(key,'','atl-utility'));
    assert.equal(dates.timingAllowed(key,'Utilities'),false);
    assert.equal(dates.timingAllowed(key,'','gdot'),false);
  }
  for(const key of ['current','under-construction','estimated-current','starts-next-90','upcoming','completed','manual']){
    assert.equal(dates.timingAllowed(key,'Utility work permits'),false);
    assert.equal(dates.timingAllowed(key,'','atl-utility'),false);
    assert.ok(dates.timingAllowed(key,'Sidewalks'));
  }
  for(const key of ['','overlap','outside','unknown'])
    assert.ok(dates.timingAllowed(key,'Utility work permits'));
  assert.deepEqual(dates.impactFilters.filter(([key])=>dates.timingAllowed(key,'Utility work permits')).map(([key])=>key),['permit-current','permit-upcoming']);
});

test('Atlanta permits use only approved/current dates and street segments without contact data',()=>{
  assert.doesNotMatch(source.outFields,/CONTACT|APPLICANT|PHONE|OWNER|CREATED_USER/);
  assert.match(source.where,/approved.*current/);
  const grouped=inventory(part({LANE_CLOSURE_TYPE:'One lane'}),part({CLOSE_SIDEWALK:1,LANE_CLOSURE_TYPE:'Full closure'},-84.6),
    part({PERMIT_NUMBER:'ANOTHER',APPLICATION_STATUS:'current'}),part({PERMIT_NUMBER:'OLD',START_DATE:'2026-01-10',END_DATE:'2026-12-17'}));
  assert.equal(grouped.expired,1);
  assert.equal(grouped.features.length,2);
  const [row,other]=grouped.features.map(f=>land.infrastructure(f,source));
  assert.equal(row.geometry.type,'MultiLineString');
  assert.equal(row.geometry.coordinates.length,2);
  assert.equal(row.permit.sidewalk,true);
  assert.equal(row.permit.lanes,'One lane / Full closure');
  assert.equal(land.reconcileInfrastructure([row,other]).rows.length,2);
  assert.equal(dates.matchesSearch(row,'example utility ATLFRN12'),true);
  const out=shapes.infrastructure([row],[],null).features[0];
  assert.doesNotMatch(JSON.stringify(out),/Private/);
  assert.equal(out.properties.permit_start,'2026-12-18');
  assert.equal(out.properties.construction_start,undefined);
});

test('Invalid dates, denied applications and inconsistent windows cannot imply active work',()=>{
  for(const change of [{PERMIT_NUMBER:''},{APPLICATION_STATUS:'declined'},{APPLICATION_STATUS:'new'},
    {START_DATE:null},{END_DATE:'2026-02-31'},{END_DATE:'2026-12-16'}])
    assert.equal(land.infrastructure(part(change),source),null);
  assert.equal(inventory(part(),part({END_DATE:'2026-12-21'})).conflicts,1);
  assert.equal(inventory({...part(),geometry:null}).features.length,0);
  const [row]=records(part());
  assert.equal(dates.eligible(row),false);
  assert.equal(dates.apply(row,{reviewed_phase:'Under Construction'}),row);
  for(const filter of ['current','under-construction','estimated-current','starts-next-90','completed']){
    assert.equal(dates.matchesFilter(row,filter,today),false);
  }
  assert.equal(dates.matchesFilter(row,'permit-upcoming',dates.atlantaDay(new Date('2026-12-18T04:59:59Z'))),true);
  assert.equal(dates.matchesFilter(row,'permit-current',today),true);
  assert.equal(dates.matchesFilter(row,'permit-current',Date.UTC(2026,11,20)),true);
  assert.equal(dates.matchesFilter(row,'permit-current',Date.UTC(2026,11,21)),false);
  assert.match(dates.scheduleSummary(row),/Permitted utility work/);
});

test('Bus stops and capital alignments screen each permit once using actual segments and permit dates',()=>{
  const rows=records(part({},-84.65),part(),part({PERMIT_NUMBER:'NEXT',START_DATE:'2026-12-19'}));
  const geometry={type:'MultiLineString',coordinates:[[[-84.41,33.75],[-84.39,33.75]]]};
  const route={line_id:'route',line_name:'123 Demo'};
  const index=bus.buildIndex({network_key:'test',routes:[route],
    directions:[{dir_id:'d',line_id:'route',geometry}],relationships:[{dir_id:'d',stop_id:'stop'}],
    stops:[{stop_id:'stop',geometry:{type:'Point',coordinates:[-84.4,33.75]}}]},
    {routes:[{route_short_name:'123',route_long_name:'Demo',route_type:'3'}]});
  const {findings}=bus.screen(index,rows,{route:'route'});
  assert.equal(findings.length,2);
  assert.deepEqual(findings[0].stop_ids,['stop']);
  assert.equal(findings[0].windows[0].timing_scope,'permit');
  assert.equal(findings[0].windows[0].certainty,'permitted');
  assert.equal(bus.filter(findings,{category:'Utility work permits',finish:'2026-12-18'}).length,1);
  assert.match(bus.simultaneous(findings)[0].certainty,/permit/);
  const screen=geometry=>capital.screen({rows,route:{geometry},category:'Utility work permits',start:'2026-12-18',finish:'2026-12-18'});
  assert.equal(screen(geometry).overlaps,1);
  assert.equal(screen({type:'LineString',coordinates:[[-84.5,33.73],[-84.5,33.78]]}).rows.length,0);
});

test('A rolling permit feed gets health checks without generating capital project changes',()=>{
  const record=projectRecord(part().properties,source);
  assert.equal(record.fields['Permit start'],'2026-12-18');
  assert.equal(record.fields['Construction start'],undefined);
  const capture=records=>({status:'fulfilled',value:{records}});
  const baseline=compareSource(source,null,capture([record]),'2026-12-18');
  const next=compareSource(source,baseline,capture([{...record,id:'NEXT'}]),'2026-12-19');
  assert.deepEqual(next.changes,[]);
  assert.equal(next.status,'checked');
});


test('Permit filters survive shared map links and saved capital views',()=>{
  const map=require(runtime('trackside-map-view-core.js'));
  const views=require(runtime('trackside-coordination-views-core.js'));
  const share=infrastructure=>map.decode(map.encode({v:1,map:[33.7,-84.4,11],layers:{infrastructure:true},infrastructure})).infrastructure;
  assert.equal(share({permits:false}).permits,false);
  for(const screen of ['permit-current','permit-upcoming']){
    assert.equal(share({dates:screen}).dates,screen);
    assert.equal(views.normalize({v:1,route:'rapid:cleveland',screen}).screen,screen);
  }
});

test('Permit coverage distinguishes empty, incomplete, cached and failed results',()=>{
  const message=state=>dates.permitCoverage([{source,ok:true,...state}],0);
  assert.match(message({}),/outside its coverage/);
  assert.match(message({truncated:true}),/incomplete/);
  assert.match(message({ok:false,cached:true}),/last successful check/);
  assert.match(message({ok:false}),/unavailable/);
});
