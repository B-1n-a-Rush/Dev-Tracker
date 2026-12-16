const runtimeFile = require('./helpers/runtime-file.cjs');
const assert = require('node:assert/strict');
const {test} = require('node:test');
const {gzipSync} = require('node:zlib');
const dates = require(runtimeFile('trackside-infrastructure-dates.js'));
const coord = require(runtimeFile('trackside-coordination-core.js'));
const here = require(runtimeFile('trackside-here-core.js'));
const view = require(runtimeFile('trackside-map-view-core.js'));

test('Short links restore the public view and older uncompressed links still open',async()=>{
  const base='https://example.test/tracker/';
  const state={
    v:1,map:[33.75918453,-84.39150831,12],workspace:'layers',cluster:false,
    filters:{q:'Peachtree Café',status:'Planning,Construction',localBusRoute:'78',studyContext:true},
    layers:{stations:false,stops:true,infrastructure:true},bus:{routeId:'78',network:'demo-feed'},
    infrastructure:{dates:'starts-next-90'},selection:{type:'study'},
    study:{type:'polygon',points:Array.from({length:120},(_,i)=>({
      lat:33.76+0.01*Math.sin(i*Math.PI/60),lng:-84.39+0.02*Math.cos(i*Math.PI/60)
    }))},
    privateNotes:'ignore this field'
  };
  for(const settings of [{v:1,map:state.map},state]){
    const expected=view.normalize(settings);
    const legacyPayload=Buffer.from(JSON.stringify(expected)).toString('base64url');
    const legacy=base+'?view='+legacyPayload;
    const short=await view.buildUrl(base+'?project=stale#anchor',settings);
    assert.ok(short.length<legacy.length/2,'the new link should be less than half as long');
    assert.deepEqual(await view.readUrl(short),expected);
    assert.deepEqual(await view.readUrl(legacy),expected);
    assert.deepEqual([...new URL(short).searchParams.keys()],['view']);
    assert.equal(new URL(short).hash,'');
  }
});

test('Short links reject invalid compression and excessive expanded data',async()=>{
  const base='https://example.test/tracker/?view=z1.';
  const oversized=gzipSync(Buffer.from(' '.repeat(8501))).toString('base64url');
  await assert.rejects(view.readUrl(base+'invalid'),/could not be read/i);
  await assert.rejects(view.readUrl(base+oversized),/too large/i);
});

test('Shared project statuses preserve multiple choices and older single-stage links',()=>{
  const state={v:1,map:[33.76,-84.39,12]};
  const restore=status=>view.decode(view.encode({...state,filters:{status}})).filters.status;
  assert.equal(restore(undefined),'all');
  assert.equal(restore('Complete'),'Complete');
  assert.equal(restore('Construction,Planning'),'Planning,Construction');
  assert.throws(()=>restore('Planning,Unknown'),/unsupported option/);
});

test('Shared map links preserve multiple development types and earlier single-type selections',async()=>{
  const state={v:1,map:[33.76,-84.39,12]};
  const restore=async type=>(await view.readUrl(await view.buildUrl('https://example.test/tracker/',{...state,filters:{type}}))).filters.type;
  assert.equal(await restore(undefined),'all');
  assert.equal(await restore('Retail'),'Retail');
  assert.equal(await restore('Residential,Mixed-use'),'Residential,Mixed-use');
});

test('Shared route comparisons preserve the choice and legacy overlap links',()=>{
  const base={v:1,map:[33.76,-84.39,12]};
  const corridor={kind:'rapid',route:{name:'Northside Drive BRT'}};
  const pair={corridor,localBusRoute:'51'};
  const restore=filters=>view.decode(view.encode({...base,filters})).filters;
  assert.equal(restore(pair).routeMatchMode,'both');
  assert.equal(restore({...pair,routeMatchMode:'either'}).routeMatchMode,'either');
  assert.equal(restore({...pair,routeMatchMode:'both'}).routeMatchMode,'both');
  assert.equal(restore({corridor,routeMatchMode:'both'}).routeMatchMode,undefined);
  assert.throws(()=>restore({...pair,routeMatchMode:'unsupported'}),/unsupported option/);
  const twoLocal={localBusRoute:'51',secondLocalBusRoute:'78'};
  assert.equal(restore(twoLocal).routeMatchMode,'either');
  assert.equal(restore({...twoLocal,routeMatchMode:'both'}).routeMatchMode,'both');
  assert.equal(restore(twoLocal).secondLocalBusRoute,'78');
  assert.equal(restore(twoLocal).routeContext,undefined);
  assert.equal(restore({...twoLocal,routeContext:true}).routeContext,true);
  assert.equal(restore({routeContext:true}).routeContext,undefined);
  assert.throws(()=>restore({...twoLocal,secondLocalBusRoute:'51'}),/two distinct/);
  assert.throws(()=>restore({...twoLocal,corridor}),/two distinct/);
  assert.throws(()=>restore({secondLocalBusRoute:'78'}),/two distinct/);
});

test('Shared bus layers retain an exact route ID and still read earlier search links',()=>{
  const base={v:1,map:[33.76,-84.39,12],layers:{bus:true}};
  const restore=bus=>view.decode(view.encode({...base,bus})).bus;
  assert.deepEqual(restore({routeId:'r1',search:'1'}),{routeId:'r1',search:'',network:''});
  assert.deepEqual(restore({search:'1'}),{search:'1',network:''});
  assert.throws(()=>restore({routeId:'x'.repeat(161)}),/too long/);
});

test('Station focus shares independently of the strict station filter',()=>{
  const base={v:1,map:[33.76,-84.39,12]};
  const restore=filters=>view.decode(view.encode({...base,filters})).filters;
  const station='North Avenue';
  assert.equal(restore({station}).station,station);
  assert.equal(restore({station}).stationFocus,undefined);
  assert.equal(restore({stationFocus:station}).station,'all');
  assert.equal(restore({stationFocus:station,radius:'1'}).stationFocus,station);
  assert.throws(()=>restore({station,stationFocus:station}),/Choose a station/);
  assert.throws(()=>restore({stationFocus:station,corridor:{route:{name:'North Ave BRT'}}}),/Choose a station/);
});

test('City overview and strict city filter round-trip separately',()=>{
  const base={v:1,map:[33.76,-84.39,12]};
  const restore=filters=>view.decode(view.encode({...base,filters})).filters;
  const city='1304000';
  assert.equal(restore({city}).city,city);
  assert.equal(restore({city}).cityFocus,undefined);
  assert.equal(restore({cityFocus:city}).city,'all');
  assert.equal(restore({cityFocus:city,county:'Fulton County'}).cityFocus,city);
  assert.throws(()=>restore({city,cityFocus:city}),/Choose one city/);
});

test('Reach and study shares retain surrounding project settings',()=>{
  const base={v:1,map:[33.76,-84.39,12]};
  const restore=state=>view.decode(view.encode({...base,...state}));
  assert.equal(restore({filters:{reach:'301'}}).filters.reachContext,true);
  assert.equal(restore({filters:{reach:'301',reachContext:false},selection:{type:'reach',id:'301'}}).filters.reachContext,false);
  assert.throws(()=>restore({filters:{reach:'301'},selection:{type:'reach',id:'302'}}),/Reach zone/);
  const study={type:'buffer',center:[33.76,-84.39],radiusMeters:804.672};
  assert.equal(restore({study,filters:{studyContext:true}}).filters.studyContext,true);
  assert.equal(restore({study}).filters.studyContext,undefined);
});

test('outlook uses Atlanta day, appropriate date evidence, and a bounded 90-day window', () => {
  const today = dates.atlantaDay(new Date('2026-11-22T02:00:00Z'));
  assert.equal(today, Date.UTC(2026,10,21));
  const planned = {source:{kind:'atlanta'}, sourceStatus:'Design', start:'2027-01-15'};
  assert.equal(dates.matchesFilter(planned,'starts-next-90',today),true);
  assert.equal(dates.matchesFilter({...planned,start:'2027-02-20'},'starts-next-90',today),false);
  assert.equal(dates.matchesFilter({...planned,start:'2027-02-19'},'starts-next-90',today),true);
  assert.equal(dates.matchesFilter({...planned,start:'2027'},'starts-next-90',today),false);
  assert.equal(dates.matchesFilter({...planned,source:{kind:'arc'}},'starts-next-90',today),false);
  assert.equal(dates.matchesFilter({...planned,source:{kind:'fulton'}},'starts-next-90',today),false);
  assert.equal(dates.matchesFilter({...planned,sourceStatus:'Preconstruction'},'under-construction',today),false);
  assert.equal(dates.matchesFilter({...planned,sourceStatus:'Under construction'},'timing-review',today),true);
  assert.equal(dates.matchesFilter({...planned,start:'2026-10-10',sourceStatus:'Under construction'},'under-construction',today),true);
  assert.equal(dates.matchesFilter({...planned,sourceStatus:'On hold'},'starts-next-90',today),false);
  const active = dates.apply({...planned,id:'work',name:'Work',sourceId:'source'}, {
    construction_start:'2026-11-21',start_certainty:'confirmed',construction_finish:'2027-01-15',finish_certainty:'estimated'
  });
  assert.equal(dates.matchesFilter(active,'under-construction',today),true);
  assert.equal(dates.matchesFilter({...active,complete:true},'under-construction',today),false);
});

test('route replacement flags only changed proximity at the saved screening distance', () => {
  const line = offset => ({type:'LineString',coordinates:[[-84.41+offset,33.75],[-84.41+offset,33.76]]});
  const row = {geometry:{type:'Point',coordinates:[-84.41,33.755]}};
  assert.deepEqual(coord.alignmentChange(row,line(0),line(.004),76.2),{entered:false,threshold:76.2});
  assert.deepEqual(coord.alignmentChange(row,line(.004),line(0),76.2),{entered:true,threshold:76.2});
  assert.equal(coord.alignmentChange(row,line(0),line(.0001),76.2),null);
  assert.equal(coord.alignmentChange(row,line(0),line(.004),804.672),null);
  assert.equal(coord.alignmentChange({},line(0),line(.004),76.2),null);
});

test('nearby SR2T results use the nearest public stop and omit drafts and removed sites', () => {
  const sr2t = [
    {site_id:'public',is_published:true,positions:[{lat:33.8,lng:-84.4},{lat:33.7501,lng:-84.4}]},
    {site_id:'draft',is_published:false,positions:[{lat:33.75,lng:-84.4}]},
    {site_id:'removed',is_published:true,removed_at:'2026-11-20',positions:[{lat:33.75,lng:-84.4}]},
    {site_id:'unmapped',is_published:true,positions:[]}
  ];
  const result = here.analyze({center:{lat:33.75,lng:-84.4},sr2t});
  assert.deepEqual(result.sr2t.map(item=>item.record.site_id),['public']);
  assert.ok(result.sr2t[0].distance<15);
});

test('share links round-trip the construction outlook and corridor identity', async () => {
  const route={kind:'rapid',route:{id:'26',name:'Clifton BRT'}};
  const state={v:1,map:[33.75,-84.39,12],layers:{infrastructure:true,routes:[route.route]},
    filters:{corridor:route},infrastructure:{dates:'starts-next-90'},selection:{type:'route',...route}};
  const restored=await view.readUrl(await view.buildUrl('https://example.test/trackside/',state));
  assert.equal(restored.infrastructure.dates,'starts-next-90');
  assert.deepEqual(restored.selection,state.selection);
});

test('share links retain address pins and optional nearby controls with a public parcel reference', () => {
  const map={v:1,map:[33.75,-84.39,15],layers:{parcels:true,stations:false}};
  const place={title:'2424 Piedmont Rd NE',center:[33.75,-84.4],parcel:{sourceId:'fulton',objectId:42,parcelId:'A-12'}};
  const nearby={radiusMeters:402.336,includeCompleted:true,includeLongRange:false};
  const saved=view.decode(view.encode({...map,place:{...place,nearby,owner:'private',geometry:{type:'Polygon'}}}));
  assert.deepEqual(saved.place,{...place,nearby});
  assert.equal(saved.layers.parcels,true);
  assert.equal(saved.layers.stations,false);
  assert.deepEqual(view.decode(view.encode({...map,place})).place,place);
  assert.equal(view.decode(view.encode(map)).place,undefined);
});

test('share links reject unsupported parcel sources, positions and nearby radii', () => {
  const map={v:1,map:[33.75,-84.39,15]},place={title:'A place',center:[33.75,-84.4]};
  assert.throws(()=>view.encode({...map,place:{...place,parcel:{sourceId:'unknown',objectId:42,parcelId:'A'}}}),/unsupported option/);
  assert.throws(()=>view.encode({...map,place:{...place,center:[999,0]}}),/location/);
  assert.throws(()=>view.encode({...map,place:{...place,nearby:{radiusMeters:1}}}),/unsupported option/);
});
