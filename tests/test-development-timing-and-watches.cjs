const test = require('node:test');
const assert = require('node:assert/strict');
const runtimeFile = require('./helpers/runtime-file.cjs');
const area = require(runtimeFile('trackside-area-core.js'));
const dates = require(runtimeFile('trackside-infrastructure-dates.js'));
const digest = require(runtimeFile('trackside-digest-core.js'));
const views = require(runtimeFile('trackside-map-view-core.js'));
const at = '2026-12-15T17:00:00Z';

test('Inactive proposals retain their records but contribute no units or floor area', () => {
  const proposals = ['Canceled', 'Postponed'].map((status, id) =>
    ({id: String(id), status, residentialUnits: 50, hotelUnits: 20, retailSpaceSqFt: 500}));
  const active = {id: 'active', status: 'Planning', residentialUnits: 12};
  const totals = area.summarize([...proposals, active, proposals[0]]);
  assert.equal(totals.units, 12);
  assert.equal(totals.hotel + totals.retail + totals.unknown, 0);
  assert.equal(totals.known, 1);
  assert.deepEqual(totals.inactive.map(r => r.project), proposals);
  assert.equal(totals.stages.Planning.rows.length, 1);
  assert.equal(area.developmentStatus({status:'Cancelled'}), 'Canceled');
  assert.equal(area.developmentStatus({status:'Planning', sourceStatus:'Original project canceled'}), 'Planning');
  assert.equal(area.summarize([{...proposals[0], status:'Construction'}]).units, 50);
});

test('Shared views retain new project stages and construction timing filters', () => {
  for (const dates of ['current','estimated-current','under-construction','timing-review']) {
    const state = views.normalize({v:1,map:[33.76,-84.39,13],filters:{status:'Postponed,Canceled'},infrastructure:{dates}});
    assert.equal(state.filters.status, 'Postponed,Canceled');
    assert.equal(state.infrastructure.dates, dates);
  }
});

test('Current work is the union of reported construction and estimated windows', () => {
  const today = dates.atlantaDay(new Date(at));
  const base = {source:{kind:'atlanta'},sourceStatus:'Procurement',start:'2026-07-31',finish:'2027-06-27'};
  const cases = [
    [{}, 'estimated-current'],
    [{start:'2026-12-15',finish:'2026-12-15'}, 'estimated-current'],
    [{sourceStatus:'Construction'}, 'under-construction'],
    [{sourceStatus:'Under construction',start:null,finish:null}, 'under-construction'],
    [{sourceStatus:'Engineering',start:null}, 'timing-unknown'],
    [{sourceStatus:'Planning',finish:null}, 'timing-unknown'],
    [{source:{kind:'arc'}}, 'timing-unknown'],
    [{sourceStatus:'Construction',start:'2027-01-01'}, 'timing-review'],
    [{finish:'2026-12-14'}, 'timing-review'],
    [{sourceStatus:'On hold'}, 'inactive'],
    [{complete:true}, 'completed'],
    [{start:'2027-03-15'}, 'starts-next-90'],
    [{start:'2027-03-16'}, 'upcoming']
  ];
  for (const [extra,expected] of cases) {
    const row={...base,...extra};
    assert.equal(dates.constructionOutlook(row,today).group,expected);
    assert.equal(dates.matchesFilter(row,expected,today),true);
    assert.equal(dates.matchesFilter(row,'current',today),['under-construction','estimated-current'].includes(expected));
  }
});

test('Stop-based bus watches exclude mid-route projects, keep related news and nearby work, and preserve legacy scopes', async () => {
  const legacy={type:'bus',key:'bus:stable-id',radius:804.672};
  assert.deepEqual(digest.scope(legacy),legacy);
  const scope=digest.scope({type:'bus',key:legacy.key,basis:'stops'});
  assert.equal(scope.radius,402.336);
  const w={id:'watch',name:'Route',createdAt:at,scope,baseline:{}};
  const stops={type:'MultiPoint',coordinates:[[-84.4,33.75],[-84.38,33.75]]};
  const line={type:'LineString',coordinates:stops.coordinates};
  const items=[-84.4,-84.39,-84.38].map((longitude,i)=>digest.project({id:'p'+i,name:'Site '+i,longitude,latitude:33.75,status:'Planning'}));
  const articles=items.map(p=>digest.news({id:p.id,title:'Update',published_at:at},p));
  const work={key:'infrastructure:w',id:'w',title:'Sidewalk',type:'infrastructure',values:{},geometry:{type:'LineString',coordinates:[[-84.38,33.7501],[-84.38,33.751]]}};
  const groups={projects:{ok:true,items},news:{ok:true,items:articles},'infra:work':{ok:true,items:[work]}};
  const result=await digest.snapshot(w,{at,groups,geometry:stops});
  for (const group of ['projects','news']) assert.deepEqual(result.groups[group].items.map(p=>p.id),['p0','p2']);
  assert.equal(result.groups['infra:work'].items.length,1);
  const reviewed=digest.reviewed(w,result);
  assert.deepEqual(digest.watch(reviewed).scope,scope);
  const previous=await digest.snapshot({...w,scope:legacy},{at,groups,geometry:line});
  assert.equal(previous.groups.projects.items.length,3);
  assert.equal(previous.signature,digest.stable({s:legacy,geometry:line}));
  await assert.rejects(digest.snapshot(reviewed,{at,groups,geometry:line}),/served stops/);
});
