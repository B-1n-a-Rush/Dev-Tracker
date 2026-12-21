'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const runtime=require('./helpers/runtime-file.cjs');
const sources=require(runtime('trackside-infrastructure-sources.js'));
const land=require(runtime('trackside-land-core.js'));
const dates=require(runtime('trackside-infrastructure-dates.js'));
const A=require(runtime('trackside-activity.js'));
const capital=require(runtime('trackside-coordination-core.js'));
const bus=require(runtime('trackside-bus-core.js'));
const notices=require('../scripts/notice-evidence.cjs');
const discovery=require('../scripts/discover-infrastructure.cjs');
const review=require('../scripts/discovery-review.cjs');
const {compareSource}=require('../scripts/check-all-infrastructure-sources.cjs');
const source=id=>sources.find(s=>s.id===id);
const permit=source('atl-traffic'),today=Date.UTC(2026,11,18);
const point={type:'Point',coordinates:[-84.4,33.75]};
const street=(x=-84.4,extra={})=>({
 properties:{OBJECTID:3,PERMIT_NUMBER:'ATLWOR230',APPLICATION_STATUS:'approved',START_DATE:'2026-12-18',END_DATE:'2026-12-20',
  COMPANY_NAME:'Agency',TIME:'Night',LOCATION_NAME:'Peach St',APPLICANT_NAME:'private',CONTACT:'private',LSSC_CLOSURE_TYPE:'Lane',LANES_CLOSED:1,...extra},
 geometry:{type:'LineString',coordinates:[[x,33.74],[x,33.76]]}
});
test('Traffic restrictions stay on disjoint permit segments with one permit and no personal fields',()=>{
 assert.doesNotMatch(permit.outFields,/APPLICANT|CONTACT|EMAIL|PHONE/);
 const inv=land.permitInventory([street(),street(-84.6,{TIME:'Day',LOCATION_NAME:'Park Dr',LSSC_CLOSURE_TYPE:'Sidewalk'}),
  street(-84.4,{APPLICATION_STATUS:'new'}),street(-84.4,{START_DATE:'2026-12-01',END_DATE:'2026-12-16'})],permit,today);
 assert.deepEqual([inv.features.length,inv.invalid,inv.expired],[1,1,1]);
 const r=land.infrastructure(inv.features[0],permit);
 assert.equal(r.geometry.type,'MultiLineString');
 assert.equal(r.permit.sidewalk,true);
 assert.match(r.permit.hours,/vary/);
 assert.match(r.name,/Park Dr/);
 assert.doesNotMatch(JSON.stringify(r),/private/);
 assert.equal(dates.matchesFilter(r,'permit-current',today),true);
 assert.equal(dates.matchesFilter(r,'under-construction',today),false);
 assert.equal(dates.matchesFilter(r,'estimated-current',today),false);
 assert.equal(dates.timingAllowed('permit-current','','atl-traffic'),true);
 assert.equal(dates.eligible(r),false);
 assert.equal(land.permitInventory([street(),street(-84.6,{END_DATE:'2027-01-01'})],permit,today).conflicts,1);
 const geometry={type:'MultiLineString',coordinates:[[[-84.41,33.75],[-84.39,33.75]]]};
 const index=bus.buildIndex({network_key:'test',routes:[{line_id:'route',line_name:'123 Demo'}],
  directions:[{dir_id:'d',line_id:'route',geometry}],relationships:[{dir_id:'d',stop_id:'stop'}],
  stops:[{stop_id:'stop',geometry:point}]},{routes:[{route_short_name:'123',route_long_name:'Demo',route_type:'3'}]});
 const {findings}=bus.screen(index,[r],{route:'route'});
 assert.equal(bus.filter(findings,{category:'Traffic control permits'}).length,1);
 assert.deepEqual(findings[0].stop_ids,['stop']);
 assert.equal(findings[0].windows[0].timing_scope,'permit');
 const screen=g=>capital.screen({rows:[r],route:{geometry:g},category:'Traffic control permits',start:'2026-12-18',finish:'2026-12-18'});
 assert.equal(screen(geometry).overlaps,1);
 assert.equal(screen(street(-84.5).geometry).rows.length,0);
 const capture=id=>({status:'fulfilled',value:{records:[{id,name:id,fields:{}}]}});
 const old=compareSource(permit,null,capture('A'),'2026-12-18');
 assert.equal(compareSource(permit,old,capture('B'),'2026-12-19').changes.length,0);
 assert.match(dates.permitCoverage([{source:permit,ok:false,cached:false}],0,'Traffic control permits'),/unavailable/i);
});
test('A valid empty traffic feed is distinct from a failed response',async()=>{
 const cache=require(runtime('trackside-infrastructure-cache.js'));
 const empty={features:[]};
 assert.equal(await cache.retrieve(permit,async()=>empty),empty);
 await assert.rejects(()=>cache.retrieve(permit,async()=>({}),async()=>{}),/Empty/);
});
const city=(name,extra={})=>land.infrastructure({geometry:point,properties:{OBJECTID:1,PROJECT_NAME:name,PROJECT_NUMBER:'T0066',
 ActiveStatus:'Active',PROJECT_PHASE:'CST',FiscalYear:2026,Complete_DT:2027,...extra}},source('sandy-points'));
test('Sandy Springs contracts retain separate locations, phases and missing dates',()=>{
 const a=city('River Exchange intersection'),b=city('Roswell Road intersection');
 assert.notEqual(a.id,b.id);
 assert.equal(a.sourceStatus,'Construction');
 assert.equal(a.start,null);assert.equal(a.finish,null);
 assert.equal(city('Test',{PublicWebsite:'No'}),null);
 assert.equal(city('Test',{ActiveStatus:'Inactive'}),null);
 const local={...a,id:'fulton:101',source:source('atl-capital')};
 assert.equal(land.reconcileInfrastructure([a,local]).rows.find(r=>r.id===a.id).possibleMatches[0].id,local.id);
 const other={...local,name:'River Exchange intersection Phase II'};
 const first=city('River Exchange intersection Phase I');
 assert.ok(!land.reconcileInfrastructure([first,other]).rows.some(r=>r.possibleMatches?.length));
 const far={...local,geometry:{type:'Point',coordinates:[-84.1,33.82]}};
 assert.ok(!land.reconcileInfrastructure([a,far]).rows.some(r=>r.possibleMatches?.length));
});
test('Read full notices and keep source precision, including single days and year boundaries',()=>{
 const n=notices.article({headline:'Road work',published:'2026-12-04',url:'https://agency.example/page',kind:'dwm'},
  '<main><article><img /></article>Location: Davidson Avenue between A and B Date &amp; Duration: Monday, December 7, through Friday, February 5, 2027. Operational hours are weekdays. <a href="/limits.pdf">Limits</a><a href="https://external.example/file.pdf">Other</a></main>');
 assert.equal(n.limits,'Davidson Avenue between A and B');
 assert.deepEqual([n.start,n.finish],['2026-12-07','2027-02-05']);
 assert.equal(n.documents.length,1);
 assert.equal(n.documents[0].url,'https://agency.example/limits.pdf');
 const single=notices.schedule('Date & Duration: Thursday, December 10, 2026, from 9 a.m. to 5 p.m.');
 assert.equal(single.start,single.finish);assert.equal(single.start,'2026-12-10');
 assert.equal(notices.schedule('Date & Duration: December 10, 2026, from 9 p.m. to 5 a.m.').finish,'');
 const m=notices.schedule('Construction begins Dec. 16. Work spans December 2026 to June 2027.','2026-12-09');
 assert.deepEqual([m.start,m.finish,m.window],['2026-12-16','','December 2026 to June 2027']);
 assert.ok(discovery.planLeads().every(r=>!r.start&&!r.finish&&!r.geometry));
});
test('A shared asset type or a different phase does not create a discovery match',()=>{
 const candidates=[{name:'Hamby Road extension · water main',id:'1',words:['hamby']},
  {name:'Greenway Phase III',id:'2',words:['greenway']}];
 assert.equal(discovery.related('Woodstock Road extension · water main',candidates).length,0);
 assert.equal(discovery.related('Greenway Phase II',candidates).length,0);
 assert.equal(discovery.related('Hamby Road Water Main Upgrade',candidates)[0].id,'1');
});
function scratch(t){
 const d=fs.mkdtempSync(path.join(os.tmpdir(),'tracker-discovery-test-'));
 t.after(()=>fs.rmSync(d,{recursive:true,force:true}));return d;
}
test('Discovery approval requires current evidence, separate scope and continuous geometry. Revisions reopen review',t=>{
 const root=scratch(t),store=review.store(root),file=path.join(root,'latest.json');
 const row={id:'id1',revision:'rev1',name:'Example',url:'https://agency.example/a',matches:[{id:'other'}]};
 const write=extra=>fs.writeFileSync(file,JSON.stringify({items:[{...row,...extra}]}));
 write({});
 const request={id:row.id,revision:row.revision,version:0,state:'approved'};
 const changes={url:row.url,category:'Utilities',limits:'A to B',verified:true,recheck:A.add(A.today(),5),geometry:point};
 const save=(extra={})=>store.save({...request,changes:{...changes,...extra}});
 assert.throws(()=>save(),/matches/);
 assert.throws(()=>save({distinct:true,verified:false}),/official/);
 assert.throws(()=>save({distinct:true,url:'javascript:test'}),/official/);
 assert.throws(()=>save({distinct:true,recheck:A.today()}),/recheck/);
 assert.throws(()=>save({distinct:true,finish:A.add(A.today(),-1)}),/dates/);
 assert.throws(()=>review.geometry({type:'Polygon',coordinates:[]}),/exact/);
 assert.throws(()=>review.geometry({type:'LineString',coordinates:[point.coordinates,[-84.5,33.76]]}),/2 km/);
 assert.equal(save({distinct:true}).items[0].state,'approved');
 assert.throws(()=>save({distinct:true}),/changed/);
 write({revision:'rev2'});
 assert.equal(store.read().items[0].state,'pending');
 assert.equal(store.read().items[0].changed,true);
 write({stale:true});
 assert.equal(store.read().items[0].state,'stale');
 assert.throws(()=>store.save({...request,version:1,state:'rejected'}),/changed/);
});
test('A failed or incomplete discovery source retains old leads with no approval path',async t=>{
 const dir=scratch(t);
 const sample={feed:'walk',id:'old',name:'Sample sidewalk',matches:[]};
 fs.writeFileSync(path.join(dir,'latest.json'),JSON.stringify({items:[sample],health:[]}));
 const r=await discovery.run({dir,read:async()=>{throw Error('Unavailable');}});
 assert.equal(r.items.find(i=>i.id==='old').stale,true);
 assert.match(r.health.find(h=>h.key==='walk').error,/Unavailable/);
 await assert.rejects(()=>discovery.gis('walk',async()=>JSON.stringify({features:[{}],exceededTransferLimit:true})),/Incomplete/);
});
