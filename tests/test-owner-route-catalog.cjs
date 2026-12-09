const runtimeFile = require('./helpers/runtime-file.cjs');
const assert = require('node:assert/strict');
const {test} = require('node:test');
const catalog = require(runtimeFile('trackside-transit-catalog.js'));

const bundled = {name: 'Example ART', color: '#3d9bd1'};
const uploaded = {name: 'example ART', isPublished: true, remoteId: '26', color: '#b84f2a'};

test('a published upload takes precedence over a same-name bundled route', () => {
  assert.deepEqual(catalog.publishedRoutes([bundled], [uploaded], new Map()), [uploaded]);
});

test('a hidden upload can fall back to the enabled bundled route', () => {
  assert.deepEqual(catalog.publishedRoutes([bundled], [{...uploaded, isPublished: false}], new Map()), [bundled]);
});

test('a disabled bundled alignment stays out of the public catalog', () => {
  const visibility = new Map([[bundled.name, {is_published: false}]]);
  assert.deepEqual(catalog.publishedRoutes([bundled], [{...uploaded, isPublished: false}], visibility), []);
  assert.deepEqual(catalog.publishedRoutes([bundled], [uploaded], visibility), [uploaded]);
});

const scheduleCoverage = require(runtimeFile('trackside-schedule-coverage-core.js'));
const coordination = require(runtimeFile('trackside-coordination-core.js'));

test('a route rename removes its old bundled copy and keeps the schedule on the same ID', () => {
  const backups = [{name:'MARTA Rapid Campbellton'}, {name:'Summerhill BRT'}, {name:'Unrelated ART'}];
  const live = [
    {name:'MARTA Rapid C-Line (Campbellton)',slug:'marta-rapid-c-line-campbellton',remoteId:'2',isPublished:true},
    {name:'MARTA Rapid A-Line (Summerhill)',slug:'marta-rapid-a-line-summerhill',remoteId:'13',isPublished:true}
  ];
  const catalogRows=catalog.publishedRoutes(backups,live,new Map());
  assert.deepEqual(catalogRows,[backups[2],...live]);
  const schedules=[{route_id:2,phase:'Final design'},{route_id:13,phase:'Operating service'}];
  const covered=scheduleCoverage.build(catalogRows,schedules);
  assert.equal(covered.find(row=>row.route.remoteId==='2').schedule,schedules[0]);
  assert.equal(covered.find(row=>row.route.remoteId==='13').schedule,schedules[1]);
  assert.equal(catalog.matchesName(live[0],'MARTA Rapid Campbellton'),true);
  assert.equal(catalog.matchesName(live[1],'summerhill brt'),true);
  const snapshot=[{route_slug:'summerhill-brt',phase:'Prior research'}];
  assert.equal(coordination.resolveSchedule(live[1],new Map(),snapshot,catalog.legacyName(live[1])),snapshot[0]);
  assert.deepEqual(catalog.publishedRoutes(backups,[],new Map()),backups);
});
