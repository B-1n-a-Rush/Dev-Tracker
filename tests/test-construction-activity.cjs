const {test}=require('node:test');
const assert=require('node:assert/strict');
const A=require('../trackside-activity');
const D=require('../trackside-infrastructure-dates');
const Bus=require('../trackside-bus-core'),Capital=require('../trackside-coordination-core');
const scanner=require('../scripts/check-construction-activity.cjs');
const today='2026-12-20';
const geometry={type:'MultiLineString',coordinates:[
 [[-84.42,33.75],[-84.4,33.75],[-84.38,33.75]],
 [[-84.32,33.75],[-84.28,33.75]]
]};
const project={id:'atl-capital:12',name:'Sample Road widening',source:{kind:'atlanta'},sourceStatus:'Design',geometry,
 start:'2026-12-12',finish:'2027-07-01',agency:'Sample',near:{routes:1,stops:2,sr2t:1,capital:1}};
const notice={url:'https://example.org/work',kind:'atlanta',agency:true,publisher:'City',published:today,headline:'Sample Road from A to B',text:'Lane closure scheduled to begin Monday'};
const lead=scanner.finding({...project,timing:A.cadence(project,today)},notice,'Exact ID',today);
const activity={...A.selection(project,0,.5,1.5),limits:'Sample Rd, A to B',start:'2026-12-19',finish:'2026-12-28',published:today,
 verified:true,fieldConfirmed:true,excerpt:'Crews working between A and B.',url:'https://example.org/second',recheck:'2026-12-23',status:'active'};
const record={id:lead.id,infrastructure_id:project.id,activity,decision:'approved',recheck_on:activity.recheck};
test('The activity admin page counts due notices separately and loads when project review is offline',async()=>{
 const {context}=require('./helpers/bus-dom.cjs').harness();
 const notices=[{...lead,decision:'pending'},{...lead,id:'b'.repeat(64),decision:'deferred',recheck_on:A.today()},
  {...lead,id:'c'.repeat(64),decision:'rejected'}];
 let calls=0;
 Object.assign(context,{AbortController,TracksideActivity:A,TracksideInfrastructureDates:D,
  tracksideSupabase:{activityEnabled:true,activityRecords:async()=>notices,
   listInfrastructureSourceFindings:async()=>{calls++;throw Error('Project queue unavailable');}}});
 require('node:vm').runInContext(require('node:fs').readFileSync(require.resolve('../trackside-infrastructure-queue.js'),'utf8'),context);
 const api=context.TracksideInfrastructureQueue,host=context.document.createElement('div');
 assert.equal(await api.countActivity(),2);
 const queue=api.mount(host,null,async()=>({byId:new Map(),problems:[],warnings:[],stats:{checked:0}}),true);
 await new Promise(setImmediate);
 assert.equal(calls,0);
 assert.match(host.textContent,/Construction activity/);
 assert.match(host.textContent,/2 to review · 0 deferred · 0 approved · 1 rejected/);
 assert.equal(host.querySelector('.infra-review-list').children.length,2);
 assert.equal(host.querySelector('.activity-card').open,false);
 assert.doesNotMatch(host.textContent,/Current schedule checks/);
 queue.destroy();
 assert.equal(host.children.length,0);
});

test('Activity planning cadence separates past, current, near, future and unscheduled work',()=>{
 for(const [start,interval] of [[0,1],[30,1],[31,4],[90,4],[91,14],[180,14],[181,30]]){
   assert.equal(A.cadence({...project,start:A.add(today,start),finish:'2029'},today).interval,interval);
 }
 assert.equal(A.cadence({...project,finish:'2026-12-18'},today).interval,7);
 assert.equal(A.cadence({...project,start:null,finish:null},today).interval,7);
 assert.equal(A.cadence({...project,complete:true},today),null);
 assert.equal(A.cadence({...project,permit:{}},today),null);
 assert.equal(scanner.choose([project],[],today,{[project.id]:today}).length,0);
 assert.equal(scanner.choose([project],[],today,{[project.id]:today},30,new Set([project.id]))[0].recheck,true);
});
test('Notices and award, stale, cancelled and shared street matches cannot silently confirm work',()=>{
 assert.equal(lead.evidence.claim,'scheduled');
 for(const text of ['Bids awarded for construction','Funding for installation'])assert.equal(scanner.classify({...notice,text},today),null);
 assert.equal(scanner.classify({...notice,published:'2025-01-01'},today),null);
 assert.equal(scanner.classify({...notice,finish:'2026-12-19',start:'2026-12-17'},today),null);
 assert.equal(scanner.classify({...notice,text:'Crews are working but now suspended'},today).claim,'verify');
 const both=scanner.choose([project,{...project,id:'other'}],[{...notice}],today);
 assert.equal(both.length,2);
 for(const p of both){
  const {notice,reason}=p.matches[0],f=scanner.finding(p,notice,reason,today);
  assert.equal(f.evidence.confidence,'Low');assert.match(f.evidence.match,/multiple/);
 }
 const report={schema:'tracker.activity.1',findings:[{...lead,decision:'approved',activity},lead]};
 const items=A.parseReport(report);assert.equal(items.length,1);assert.equal(items[0].decision,undefined);assert.equal(items[0].activity,undefined);
 assert.throws(()=>A.parseReport({...report,findings:[{...lead,source_url:'javascript:1'}]}));
});
test('Only dated, reviewed evidence and original line geometry can be approved',()=>{
 for(const patch of [{verified:false},{fieldConfirmed:false},{recheck:today},{finish:'2026-12-19'},{url:notice.url+'#different'},
   {published:'2026-11-01'},{part:1},{geometry:{type:'LineString',coordinates:geometry.coordinates[1]}}]){
  assert.throws(()=>A.validate(project,lead,{...activity,...patch},today));
 }
 assert.equal(A.validate(project,lead,activity,today),activity);
 assert.throws(()=>A.validate(project,{...lead,evidence:{...lead.evidence,finish:'2026-12-19'}},{...activity,published:'2026-12-19'},today),/newer/);
 for(const decision of ['pending','rejected','deferred'])assert.equal(A.attach([project],[{...record,decision}],today).impacts[0],project);
 const scheduled={...activity,status:'scheduled',fieldConfirmed:false,url:notice.url};
 A.validate(project,lead,scheduled,today);
 const row=A.attach([project],[{...record,activity:scheduled}],today).impacts[0];
 assert.equal(D.constructionOutlook(row,Date.parse(today)).group,'estimated-current');
 assert.equal(A.state(record,'2026-12-23'),'pending');
 assert.equal(A.state({decision:'deferred',recheck_on:today},today),'pending');
 assert.equal(A.attach([project],[record],'2026-12-23').impacts[0],project);
 assert.deepEqual(A.attach([{...project,geometry:null}],[record],today).stale,[lead.id]);
 assert.equal(A.attach([project],[record,{...record,id:'repeat'}],today).impacts.length,1);
});
test('Reconciled agency IDs keep their map identity and ambiguous aliases cannot publish',()=>{
 const row={...project,id:'arc-mtp:sample',gdotId:'gdot:0000123'};
 const found={...record,infrastructure_id:row.gdotId};
 A.validate(row,{...lead,infrastructure_id:row.gdotId},activity,today);
 const linked=A.attach([row],[found],today);
 assert.equal(linked.mapped.length,1);
 assert.equal(linked.impacts[0].projectId,row.id);
 const conflict=A.attach([row,{...row,id:'another'}],[found],today);
 assert.deepEqual(conflict.stale,[found.id]);
});
test('Permit activity descriptions do not change utility permit screening',()=>{
 const row={...project,permit:{},activity:'Utility trenching',scheduleType:'Permitted activity'};
 assert.match(D.scheduleSummary(row),/Permitted utility/);
 assert.equal(D.constructionOutlook(row,Date.parse(today)).group.startsWith('permit-'),true);
 assert.doesNotMatch(Bus.location(row).basis,/Reviewed/);
});
test('Local review decisions persist across reruns and stale edits cannot undo them',t=>{
 const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tracker-activity-test-'));
 const report=path.join(dir,'latest.json');
 const data={schema:'tracker.activity.1',findings:[lead],coverage:[],warnings:[],projects:[{}],checked_at:new Date().toISOString()};
 fs.writeFileSync(report,JSON.stringify(data));
 t.after(()=>{
   for(const name of ['latest.json','decisions.json'])if(fs.existsSync(path.join(dir,name)))fs.unlinkSync(path.join(dir,name));
   fs.rmdirSync(dir);
 });
 const {localStore}=require('../scripts/serve-activity-pilot.cjs');
 const save=(version,changes)=>localStore(dir).save({id:lead.id,version,changes});
 assert.equal(localStore(dir).read().items.length,1);
 save(0,{decision:'deferred',recheck_on:A.add(A.today(),1)});
 assert.throws(()=>save(0,{decision:'rejected'}),/changed/);
 assert.equal(localStore(dir).read().items[0].decision,'deferred');
 save(1,{decision:'rejected'});
 fs.writeFileSync(report,JSON.stringify({...data,findings:[lead,lead]}));
 assert.equal(localStore(dir).read().items.length,1);
 assert.equal(localStore(dir).read().items[0].decision,'rejected');
});
test('Both impact screens honor two selected limits without flagging a second corridor or the rest of a line',()=>{
 const {mapped,impacts}=A.attach([project],[record],today);
 assert.equal(mapped[0].geometry,geometry);
 assert.equal(mapped[0].sourceStatus,'Design');
 assert.equal(impacts.length,1);
 assert.equal(D.constructionOutlook(impacts[0],Date.parse(today)).group,'under-construction');
 assert.equal(impacts[0].start,activity.start);
 assert.equal(impacts[0].finish,activity.finish);
 assert.ok(Math.abs(A.projectClick(geometry.coordinates[0],[-84.41,33.75])-.5)<1e-6);
 for(const [x,expected] of [[-84.4,1],[-84.419,0],[-84.3,0]]){
  const route={line_id:'route',line_name:'123 Demo',geometry:{type:'MultiLineString',coordinates:[[[x,33.74],[x,33.76]]]}};
  const index=Bus.buildIndex({network_key:'test',routes:[route],directions:[{dir_id:'d',line_id:'route',geometry:route.geometry}],
    relationships:[{dir_id:'d',stop_id:'stop'}],stops:[{stop_id:'stop',geometry:{type:'Point',coordinates:[x,33.75]}}]},
    {routes:[{route_short_name:'123',route_long_name:'Demo',route_type:'3'}]});
  const capital=rows=>Capital.screen({rows,route,start:today,finish:today});
  assert.equal(capital([project]).rows.length,1);
  assert.equal(capital(impacts).rows.length,expected);
  const bus=rows=>Bus.screen(index,rows,{route:'route'}).findings;
  assert.equal(bus([project]).length,1);
  assert.equal(bus(impacts).length,expected);
  if(expected){
    assert.equal(capital(impacts).overlaps,1);
    assert.deepEqual(bus(impacts)[0].stop_ids,['stop']);
    assert.equal(bus(impacts)[0].windows[0].start,activity.start);
  }
 }
});
