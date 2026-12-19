const {test} = require('node:test');
const assert = require('node:assert/strict');
const runtime = require('./helpers/runtime-file.cjs');
const source = id => require(runtime('trackside-infrastructure-sources.js')).find(s=>s.id===id);
const land = require(runtime('trackside-land-core.js'));
const dates = require(runtime('trackside-infrastructure-dates.js'));
const shapes = require(runtime('trackside-shape-data.js'));
const bus = require(runtime('trackside-bus-core.js'));
const {captureRegional} = require('../scripts/check-regional-infrastructure-feeds.cjs');
const {compareSource} = require('../scripts/check-all-infrastructure-sources.cjs');
const {monitoringFindings} = require('../scripts/infrastructure-review-import.cjs');
const gdot = source('gdot');
const props = {OBJECTID:12,PROJECT_ID:'0008268',PROJECT_NAME:'Flat Shoals Road sidewalks',
  PRIMARY_WORK_TYPE:'Sidewalks',COUNTIES:'DeKalb',STATUS:'Under Construction',GEOMETRY_SOURCE:'TPRO Web'};
const line = (x=-84.4)=>({type:'LineString',coordinates:[[x,33.75],[x+.001,33.75]]});
const state = (fields={},geometry=line())=>land.infrastructure({properties:{...props,...fields},geometry},gdot);
const local = (fields={},geometry=line())=>land.infrastructure({properties:{
  PROJECT_NUMBER:'77',FUNDING_PROJECT_NAME:'Flat Shoals Road sidewalk',PROJECT_CATEGORY:'Sidewalks',...fields
},geometry},source('atl-capital'));
const compare = (...rows)=>land.reconcileInfrastructure(rows);
const published = rows=>shapes.infrastructure(rows,[],null).features;

test('GeoPI accepts real alignments in the three counties, never county centers or degenerate shapes',()=>{
  assert.deepEqual(state({COUNTIES:'Fulton, Cobb, Clayton',CITIES:'Atlanta,Not City'}).jurisdictions,['Atlanta','Fulton','Clayton']);
  for(const fields of [{GEOMETRY_SOURCE:'County Centroid'},{GEOMETRY_SOURCE:null},{PROJECT_ID:''},
    {COUNTIES:'Cobb',CITIES:'Atlanta'},{STATUS:'Completed'}])assert.equal(state(fields),null);
  assert.equal(state({}, {type:'Point',coordinates:[-84,33]}),null);
  assert.equal(state({}, {type:'LineString',coordinates:[[-84,33],[-84,33]]}),null);
  assert.equal(state({GEOMETRY_SOURCE:'tproweb',PROJECT_ID:'M006448'}).id,'gdot:M006448');
});

test('GeoPI work program is not active construction, dates are not inferred and studies stay out of impacts',()=>{
  const programmed=state({STATUS:'Construction Work Program',USER_DT:1780000000000,LOAD_DT:1790000000000});
  assert.equal(programmed.phase,'Planning / design');
  assert.equal(programmed.start,null);
  assert.equal(programmed.finish,null);
  assert.equal(dates.constructionOutlook(programmed).group,'timing-unknown');
  assert.equal(dates.constructionOutlook(state()).group,'under-construction');
  const study=state({PRIMARY_WORK_TYPE:'Scoping'});
  assert.equal(dates.constructionOutlook(study).group,'timing-unknown');
  assert.equal(bus.screen({directions:new Map()},[study]).coverage.excluded,1);
});

test('Repeat PI segments including reversed lines make one project, with disconnected geometry kept separate',()=>{
  const result=compare(state(),state({},line(-84.38)),state({}, {type:'LineString',coordinates:line().coordinates.reverse()}));
  assert.deepEqual(result.gdot,{projects:1,linked:0,held:0,added:1});
  const [r]=result.rows;
  assert.deepEqual(r.geometry,{type:'MultiLineString',coordinates:[line().coordinates,line(-84.38).coordinates]});
  const features=published(result.rows);
  assert.equal(features.length,1);
  assert.equal(features[0].properties.gdot_pi,'0008268');
  assert.match(features[0].properties.gdot_url,/ProjectID=0008268$/);
});

test('Local and ARC records with one official PI keep the same saved ID, scope and source evidence',()=>{
  const atl=local({FUNDING_PROJECT_NAME:'Sidewalks (PI 008268)',CONSTRUCTION_START_DATE:1780000000000});
  const arc=land.infrastructure({properties:{ARCID:'DK-42',GDOTPI:'0008268',COUNTY:'DeKalb',STATUS:'Programmed',PRJ_DESC:'Project'},geometry:line()},source('arc-mtp'));
  const combined=compare(atl,arc,state());
  assert.equal(combined.rows.length,1);
  const [record]=combined.rows;
  assert.equal(record.id,atl.id);
  assert.equal(record.start,atl.start);
  assert.equal(record.arcReferences.length,1);
  assert.equal(record.gdotReference.id,'gdot:0008268');
  const [arcOnly]=compare(arc,state()).rows;
  assert.equal(arcOnly.id,arc.id);
  assert.equal(arcOnly.identitySourceId,arc.source.id);
  assert.equal(arcOnly.arcReferences[0].sourceId,arc.sourceId);
  assert.equal(arcOnly.sourceStatus,'Under Construction');
  const [closed]=compare({...arc,complete:true,sourceStatus:'Completed'},state()).rows;
  assert.equal(closed.complete,true);
  assert.equal(closed.gdotReference.sourceStatus,'Under Construction');
});

test('An ARC candidate and its exact PI stay on one comparison card outside map and export totals',()=>{
  const arc=land.infrastructure({properties:{ARCID:'DK-42',GDOTPI:'0008268',COUNTY:'DeKalb',STATUS:'Programmed',
    PRJ_DESC:'Flat Shoals Road sidewalks'},geometry:line()},source('arc-mtp'));
  const result=compare(local(),arc,state());
  assert.equal(result.rows.length,2);
  assert.equal(result.gdot.held,1);
  const [review]=result.rows.filter(r=>r.possibleMatches?.length);
  assert.equal(review.id,arc.id);
  assert.equal(review.gdotReference.sourceId,'0008268');
  assert.equal(published(result.rows).length,1);
});

test('Clayton GeoPI dashboard links reconcile older project numbers without changing the original ID',()=>{
  const county=land.infrastructure({properties:{OBJECTID:2,Name:'State Route 85',
    Link:'http://www.dot.ga.gov/applications/geopi/Pages/Dashboard.aspx?ProjectID=721290-'},geometry:line()},source('clayton-gdot'));
  const result=compare(county,state({PROJECT_ID:'721290-',PROJECT_NAME:'SR 85'}));
  assert.equal(result.gdot.linked,1);
  assert.equal(result.rows.length,1);
  assert.equal(result.rows[0].id,'clayton-gdot:2');
  assert.equal(result.rows[0].localReference.sourceId,'2');
});

test('Hold ambiguous IDs, conflicting phases, distant alignments and nearby similar names out of default totals',()=>{
  const a=local({GDOTPI:'0008268'});
  for(const input of [[a,local({GDOTPI:'0008268',PROJECT_NUMBER:'88'}),state()],
    [a,state({},line(-84.8))],[{...a,name:'Road PH II'},state({PROJECT_NAME:'Road Phase 1'})],[local(),state()]]) {
    const result=compare(...input);
    assert.equal(result.gdot.held,1);
    assert.equal(result.gdot.added,0);
    assert.ok(result.rows.at(-1).possibleMatches.length);
    assert.ok(!published(result.rows).some(f=>f.properties.id==='gdot:0008268'));
    assert.equal(shapes.infrastructure(result.rows,[],null,true).features.length,input.length);
    assert.equal(bus.screen({directions:new Map()},[result.rows.at(-1)]).coverage.excluded,1);
  }
  const separate=compare(local({FUNDING_PROJECT_NAME:'Flat Shoals Rd resurfacing',PROJECT_CATEGORY:'Road resurfacing'}),state());
  assert.equal(separate.gdot.added,1);
  assert.equal(separate.rows.length,2);
});

test('Automated GeoPI check groups GIS segments, starts quietly and reports a PI change once with a public link',async t=>{
  const checkedAt='2026-12-18T12:00:00Z';
  let phase='Construction Work Program';
  t.mock.method(globalThis,'fetch',async url=>{
    const ids=[12,13];
    const data=url.searchParams.has('returnIdsOnly')?{objectIdFieldName:'OBJECTID',objectIds:ids}:
      url.searchParams.has('objectIds')?{features:ids.map(OBJECTID=>({attributes:{...props,OBJECTID,STATUS:phase}}))}:{};
    return {ok:true,json:async()=>data};
  });
  const capture=async previous=>compareSource(gdot,previous,{status:'fulfilled',value:await captureRegional(gdot)},checkedAt);
  const initial=await capture(null);
  assert.equal(initial.count,1);
  assert.deepEqual(initial.changes,[]);
  phase='Under Construction';
  const update=await capture(initial);
  const findings=monitoringFindings({checkedAt,sources:[update]});
  assert.equal(findings.length,1);
  assert.equal(findings[0].infrastructure_id,'gdot:0008268');
  assert.match(findings[0].source_url,/Dashboard\.aspx\?ProjectID=0008268$/);
  assert.deepEqual((await capture(update)).changes,[]);
});
