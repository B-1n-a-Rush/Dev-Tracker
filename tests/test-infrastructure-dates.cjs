const runtimeFile = require('./helpers/runtime-file.cjs');
const assert = require('node:assert/strict');
const {test} = require('node:test');
const dates = require(runtimeFile('trackside-infrastructure-dates.js'));
const coordination = require(runtimeFile('trackside-coordination-core.js'));
const bus = require(runtimeFile('trackside-bus-core.js'));
const shapes = require(runtimeFile('trackside-shape-data.js'));
const agency = Object.freeze({id:'atl-capital:1',sourceId:'1',name:'Test roadwork',source:{kind:'atlanta'},start:'2028-02',finish:null,scheduleType:'Anticipated construction'});
const source_url = 'https://example.gov/schedule';

test('A sourced finish combines with an agency construction start and preserves the feed values', () => {
  const record = dates.validate({construction_finish:'2028-08',finish_certainty:'estimated',source_url}, agency);
  const project = dates.apply(agency, record);
  assert.equal(project.start,'2028-02');
  assert.equal(project.finish,'2028-08');
  assert.equal(project.agencySchedule.finish,null);
  assert.equal(agency.finish,null);
  assert.match(dates.endpointLabel(project,'finish'),/Aug 2028 \(manual, estimated\)/);
  assert.equal(coordination.comparison('2028-06','2028-10',project.start,project.finish),'overlap');
});

test('A generic agency project start is not converted to a construction start', () => {
  const fulton = {...agency,source:{kind:'fulton'},scheduleType:'Estimated project start / construction finish'};
  const record = dates.validate({construction_finish:'2028-08',finish_certainty:'confirmed',source_url}, fulton);
  const project = dates.apply(fulton, record);
  assert.equal(project.start,null);
  assert.equal(project.agencySchedule.start,'2028-02');
  assert.equal(coordination.timingLabel({state:'unknown',row:project}),'Timing incomplete');
  assert.equal(coordination.comparison('2028-06','2028-10',project.start,project.finish),'unknown');
  assert.equal(dates.apply(fulton,null),fulton);
});

test('Validation rejects impossible dates, missing sources, and inverted effective windows', () => {
  const validate = (finish,url=source_url) => dates.validate({construction_finish:finish,finish_certainty:'estimated',source_url:url}, agency);
  assert.throws(()=>validate('2028-02-30'),/valid finish/);
  assert.throws(()=>validate('1899-02'),/valid finish/);
  assert.throws(()=>validate('2027-12'),/on or after/);
  assert.throws(()=>validate('2028-08','javascript:alert(1)'),/source link/);
});

test('Later agency changes remain visible beside the saved manual date', () => {
  const record = dates.validate({construction_finish:'2028-08',finish_certainty:'confirmed',source_url}, agency);
  const updated = dates.apply({...agency,finish:'2028-10'},record);
  assert.equal(updated.finish,'2028-08');
  assert.equal(updated.agencySchedule.finish,'2028-10');
  assert.equal(dates.agencyChanged(updated),true);
  assert.equal(dates.agencyChanged(dates.apply(agency,record)),false);
});

test('Date filters distinguish missing dates, invalid dates, and saved dates', () => {
  assert.equal(dates.matchesFilter(agency,'finish'),true);
  assert.equal(dates.matchesFilter(agency,'both'),false);
  assert.equal(dates.matchesFilter({...agency,start:'TBD'},'both'),true);
  assert.equal(dates.matchesFilter({...agency,finish:'2028-02-30'},'invalid'),true);
  assert.equal(dates.matchesFilter({...agency,finish:'2028-02-30'},'finish'),false);
  const manual = dates.apply(agency,dates.validate({construction_finish:'2028-08',finish_certainty:'estimated',source_url},agency));
  assert.equal(dates.matchesFilter(manual,'manual'),true);
  assert.equal(dates.matchesFilter(manual,'finish'),false);
});

test('Bus screening and GIS exports use the manual schedule with its provenance', () => {
  const manual = dates.apply(agency,dates.validate({construction_finish:'2028-08',finish_certainty:'estimated',source_url},agency));
  const [window] = bus.phases(manual);
  assert.equal(window.timing_scope,'construction');
  assert.equal(window.kind,'complete');
  assert.equal(window.certainty,'estimated');
  const [feature] = shapes.infrastructure([manual],[],null).features;
  assert.equal(feature.properties.construction_finish,'2028-08');
  assert.equal(feature.properties.agency_finish,null);
  assert.equal(feature.properties.manual_finish_certainty,'estimated');
  assert.equal(feature.properties.construction_date_source,source_url);
});

test('Infrastructure checkpoints flag changed dates and certainty while preserving legacy reviews', () => {
  const manual = dates.apply(agency,dates.validate({construction_finish:'2028-08',finish_certainty:'estimated',source_url},agency));
  assert.equal(dates.reviewNeeded({},agency),false);
  assert.equal(dates.reviewNeeded({},manual),true);
  const review = {notes:'Keep this follow-up',reviewed_infrastructure_schedule:dates.reviewSnapshot(manual)};
  assert.equal(dates.reviewNeeded(review,manual),false);
  assert.equal(dates.reviewNeeded(review,{...manual,finish:'2028-09'}),true);
  assert.equal(dates.reviewNeeded(review,{...manual,manualSchedule:{...manual.manualSchedule,finish_certainty:'confirmed'}}),true);
  assert.equal(dates.reviewNeeded(review,agency),true);
  assert.equal(review.notes,'Keep this follow-up');
});

test('Infrastructure search matches street and linked source IDs without relying on punctuation or case', () => {
  const row = {...agency,name:'Briarcliff Avenue sidewalk',arcReferences:[{sourceId:'DK-104',limits:'North Druid Hills Road'}]};
  assert.equal(dates.matchesSearch(row,'SIDEWALK dk-104'),true);
  assert.equal(dates.matchesSearch(row,'druid briarcliff'),true);
  assert.equal(dates.matchesSearch(row,'unrelated'),false);
});

test('Date sources follow the published start and estimated finish separately', () => {
  const primary = 'https://example.gov/construction';
  const opening = 'https://example.gov/opening';
  const completion = 'https://example.gov/completion-estimate';
  const route = {
    construction_start:'2026-10-26', start_label:'October 26, 2026 (scheduled)',
    construction_finish:'2029', finish_label:'Mid-2029 (estimated)', source_url:primary,
    additional_sources:[
      {url:opening, purpose:'Passenger service, not construction finish'},
      {url:completion, purpose:'Reported completion estimate'}
    ]
  };
  assert.equal(dates.routeEndpointLabel(route,'start'),'October 26, 2026 (scheduled)');
  assert.equal(dates.routeEndpointLabel(route,'finish'),'Mid-2029 (estimated)');
  assert.deepEqual(dates.routeDateSources(route),[
    {label:'Start source',url:primary},
    {label:'Finish source',url:completion}
  ]);
  assert.equal(dates.routeEndpointLabel({start_label:'Not currently published'},'start'),'Not published');
  assert.deepEqual(dates.routeDateSources({source_url:primary}),[]);
});

test('Project evidence distinguishes an agency estimate from sourced manual dates', () => {
  const agencyUrl = 'https://example.gov/inventory';
  const manual = dates.validate({construction_finish:'2028-08',finish_certainty:'confirmed',source_url},agency);
  const project = dates.apply(agency,manual);
  assert.equal(dates.endpointLabel(project,'start'),'Feb 2028 (estimated)');
  assert.equal(dates.endpointLabel(project,'finish'),'Aug 2028 (manual, confirmed)');
  assert.deepEqual(dates.projectDateSources(project,agencyUrl),[
    {label:'Start source',url:agencyUrl},
    {label:'Finish source',url:source_url}
  ]);
  assert.equal(dates.endpointLabel({...agency,finish:'TBD'},'finish'),'Not published');
  assert.equal(dates.endpointLabel({...agency,finish:'2028-02-30'},'finish'),'Needs review');
});

test('The Atlanta project-page schedule corrects dated bus findings while preserving the GIS record', () => {
  const land = require(runtimeFile('trackside-land-core.js'));
  const gis = {...agency,start:'2026-07-28',finish:'2029-04-29',sourceStatus:'Construction',geometry:{type:'Point',coordinates:[-84.36,33.82]}};
  const page = {id:'1',start:'2027-07-19',finish:'2028-10-15',phase:'Engineering/Design',url:'https://atldot.atlantaga.gov/projects/cheshire-bridge-rd-resurfacing-safety-improvements/',gis:{start:[gis.start],finish:[gis.finish],phase:[gis.sourceStatus]}};
  const refreshed = land.applyAtlantaProjectPage(gis,page);
  assert.equal(refreshed.id,gis.id);
  assert.equal(refreshed.geometry,gis.geometry);
  assert.equal(refreshed.sourceStatus,'Engineering/Design');
  assert.equal(refreshed.phase,'Planning / design');
  assert.deepEqual(land.constructionDates(refreshed),{start:page.start,finish:page.finish});
  assert.deepEqual(dates.projectDateSources(refreshed,source_url),[{label:'Start and finish source',url:page.url}]);
  assert.equal(bus.phases(refreshed)[0].finish,page.finish);
  const laterGIS = {...gis,start:'2027-07-20',sourceStatus:'Closeout'};
  const later = land.applyAtlantaProjectPage(laterGIS,page);
  assert.equal(later.start,laterGIS.start);
  assert.equal(later.finish,laterGIS.finish);
  assert.equal(later.complete,true);
  assert.deepEqual(dates.projectDateSources(later,source_url),[{label:'Start and finish source',url:source_url}]);
});

test('Bus screening retains explicit partial construction dates and excludes general project dates', () => {
  const fulton = {...agency,source:{kind:'fulton'},start:'2027-08',finish:'2028-12',scheduleType:'Estimated project start / construction finish'};
  const window = bus.phases(fulton)[0];
  assert.equal(window.start,null);
  assert.equal(window.finish,'2028-12');
  assert.equal(window.timing_scope,'construction');
  const watershed = {...agency,source:{kind:'watershed'},start:'2028-02',finish:null,scheduleType:'Anticipated project schedule'};
  assert.equal(bus.phases(watershed)[0].start,null);
  assert.equal(require(runtimeFile('trackside-land-core.js')).constructionDates(watershed).start,null);
});

test('A reviewed phase changes screening status without making agency dates manual', () => {
  const observed = {...agency,sourceStatus:'Construction',phase:'Construction'};
  const phase = {value:'Engineering/Design',url:'https://example.gov/phase'};
  const record = dates.verifiedReview(observed,null,{},{},{},phase);
  const project = dates.apply(observed,record);
  assert.equal(project.sourceStatus,phase.value);
  assert.equal(project.phase,'Planning / design');
  assert.equal(project.start,observed.start);
  assert.equal(project.finish,observed.finish);
  assert.equal(project.manualSchedule,undefined);
  assert.equal(project.reviewedInfrastructure.phase_source_url,phase.url);
  assert.equal(dates.matchesFilter(project,'under-construction',Date.UTC(2028,2,1)),false);
  assert.equal(dates.matchesFilter(project,'manual'),false);
  assert.equal(observed.sourceStatus,'Construction');
});

test('A combined review records independent provenance for phase and date', () => {
  const phase = {value:'Construction',url:'https://example.gov/phase'};
  const saved = dates.verifiedReview(agency,null,{finish:'2028-08'},{finish:'estimated'},{finish:source_url},phase);
  const row = dates.apply(agency,saved);
  assert.equal(row.phase,'Construction');
  assert.equal(row.sourceStatus,'Construction');
  assert.equal(row.reviewedInfrastructure.phase_source_url,phase.url);
  assert.equal(row.finish,'2028-08');
  assert.deepEqual(dates.projectDateSources(row),[{label:'Finish source',url:source_url}]);
});
