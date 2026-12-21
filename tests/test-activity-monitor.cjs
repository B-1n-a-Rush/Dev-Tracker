'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const A=require('../trackside-activity');
const monitor=require('../scripts/activity-monitor.cjs');
const scanner=require('../scripts/check-construction-activity.cjs');
const {localStore}=require('../scripts/serve-activity-pilot.cjs');
const today='2026-12-21',date=n=>A.add(today,n);
const project={id:'atl:12',gdotId:'gdot:0000123',name:'Sample Road widening',source:{kind:'atlanta',viewer:'https://agency.example/map'},
 start:date(-30),finish:date(100),sourceStatus:'Construction',near:{routes:1,stops:2,sr2t:0,capital:0},
 geometry:{type:'LineString',coordinates:[[-84.4,33.75],[-84.39,33.75]]}};
const notice={agency:true,publisher:'City',kind:'atlanta',url:'https://agency.example/source',headline:'Sample Road',published:today,text:''};
const classify=text=>monitor.signals({...notice,text});
const updated=(text,other={})=>scanner.finding({...project,timing:A.cadence(project,today)},{...notice,text,...other},'Street name · Sample Road',today);
const report=findings=>({schema:'tracker.activity.1',checked_at:new Date().toISOString(),warnings:[],coverage:[],projects:[project],findings});

test('Access and project completion are independent, even in a single announcement',()=>{
 for(const [s,road,work] of [
  ['Sample Road reopened to traffic while crews continue working.','reopened','ongoing'],
  ['Traffic has been restored. Construction will continue through June.','reopened','continuing'],
  ['All lanes have reopened.','reopened',undefined],
  ['The project is complete.',undefined,'complete'],
  ['The city completed the Sample Road project. The road remains closed.','closed','complete'],
  ['Road reopening delayed until tomorrow.','verify',undefined],
  ['The road is now open to traffic. The project is complete.','reopened','complete'],
  ['The road has reopened. Phase 1 of the project is complete.','reopened','verify'],
  ['The road closure was extended through Tuesday.','extended',undefined],
  ['The ramp has reopened.','partial',undefined],
  ['One lane reopened. Other lanes remain closed.','verify',undefined],
  ['Road expected to reopen Friday. Project completion expected in June.','planned','planned'],
  ['The road has not reopened. The project is not yet complete.','verify','verify'],
  ['Work has ended.',undefined,'verify'],
  ['Construction start postponed until March.',undefined,'delay']
 ]){
  const f=updated(s);
  assert.equal(f.evidence.signals.traffic?.kind,road,s);
  assert.equal(f.evidence.signals.project?.kind,work,s);
  assert.equal(f.evidence.claim,'verify');
  assert.equal(f.evidence.reviewOnly,true);
  assert.throws(()=>A.validate(project,f,{},today),/review only/);
  assert.deepEqual(A.attach([project],[f],today).impacts,[project]);
 }
 assert.deepEqual(A.labels(updated('The road reopened but work continues').evidence),['Reopening reported','Work continuing']);
});
test('Warnings, phase milestones, ambiguous and proposed dates cannot confirm completion or reopening',()=>{
 for(const s of ['The road may reopen tomorrow','The store on Sample Road will reopen on Friday','The road reopening was postponed','When will the bridge reopen?',
  'It is expected to be reopened Friday.','The road has never reopened.'])assert.notEqual(classify(s).traffic?.kind,'reopened',s);
 for(const s of ['Estimated project completion April','Repairs completed','Contractor completed design of the project',
   'Project 99% complete','Project substantially complete','Phase II of the project was completed','Project will be completed','The project is incomplete.'])
  assert.notEqual(classify(s).project?.kind,'complete',s);
 for(const s of ['Use alternate routes to avoid delays.','The project could finish by June, barring any weather delays.','Traffic delays expected.'])
  assert.notEqual(classify(s).project?.kind,'delay');
 assert.equal(scanner.match(project,{...notice,kind:'dwm',limits:'Other Drive between A and Sample Road'}),null);
 assert.equal(updated('Construction has begun').evidence.claim,'verify'); // street match needs independent evidence
 assert.equal(scanner.classify({...notice,text:'Construction has begun.'},today).claim,'active');
});
test('Recent follow-up can reference a past closure without reviving expired work',()=>{
 const window={start:date(-12),finish:date(-2)};
 assert.equal(updated('Lane closure scheduled.',window),null);
 const n={...notice,...window,text:'Sample Road has reopened to traffic.'};
 const p=scanner.choose([project],[n],today)[0];
 assert.equal(p.matches.length,1);
 const f=updated(n.text,window);
 assert.equal(f.evidence.signals.traffic.kind,'reopened');
 assert.equal(updated(n.text,{...window,published:date(-31)}),null);
 assert.equal(updated(n.text,{...window,published:date(1)}),null);
 assert.equal(A.parseReport(report([f]))[0].id,f.id);
});
test('Estimated windows, saved segment dates, aliased IDs and rechecks independently prioritize scans',()=>{
 const check=w=>monitor.checkWindow('project',w,today);
 assert.equal(check({start:date(30)}).stage,'starting');
 assert.equal(check({start:date(31)}),null);
 assert.equal(check({finish:date(7)}).stage,'ending');
 assert.equal(check({finish:date(8)}),null);
 assert.equal(check({finish:today}).stage,'ending');
 assert.equal(check({finish:date(-1)}).stage,'overdue');
 assert.equal(check({finish:'2026-12'}),null);
 assert.equal(check({finish:'2026'}),null);
 assert.equal(check({start:date(10),finish:date(-4)}),null);
 const segment={id:'segment',infrastructure_id:project.gdotId,decision:'approved',activity:{limits:'A to B',start:date(-3),finish:date(2),recheck:today},recheck_on:today};
 const jobs=[{...project,id:'other',gdotId:null},project];
 const [p]=scanner.choose(jobs,[],today,{[project.id]:today},1,new Set(),[segment]);
 assert.equal(p.id,project.id);
 assert.ok(p.recheck&&p.ending);
 assert.equal(p.checks[0].stage,'progress');
 assert.equal(p.checks[1].stage,'ending');
 assert.match(A.checkLabel(p.checks[1]),/Recheck due/);
 assert.equal(scanner.choose(jobs,[],today,{},1,new Set(),[{...segment,decision:'deferred',activity:null,evidence:{limits:'A to B'}}])[0].id,project.id);
});
test('A past closure is checked independently from the parent scheduled finish and uses a stable reminder',()=>{
 const past={...project,finish:date(-1)};
 const original=updated('Lane closure scheduled',{start:date(-2),finish:today});
 const refs=monitor.references([report([original,original])],[],date(1));
 assert.equal(refs.length,1);
 const p=scanner.choose([past],[],date(1),{},30,new Set(),refs)[0];
 const checks=scanner.followUps(p,[],refs,date(1));
 assert.deepEqual(checks.map(f=>f.evidence.reminder),['project','closure']);
 assert.equal(A.parseReport(report(checks)).length,2);
 const again=scanner.followUps(p,[],refs,date(2));
 assert.deepEqual(checks.map(f=>f.id),again.map(f=>f.id));
 const change=updated('Sample Road reopened');
 change.evidence.match='Exact GDOT project ID 0000123';
 assert.deepEqual(scanner.followUps(p,[change],refs,date(1)).map(f=>f.evidence.reminder),['project']);
 const completion=updated('The project is complete.');
 completion.evidence.match=change.evidence.match;
 assert.deepEqual(scanner.followUps(p,[completion],refs,date(1)).map(f=>f.evidence.reminder),['closure']);
 assert.equal(monitor.references([report(checks)],[],date(2)).length,0);
 assert.equal(monitor.references([report([original])],[{...original,decision:'rejected'}],date(2)).length,0);
});
test('Project closeout can never remove an outstanding closure check or re-enable project approvals',()=>{
 const n=updated('Lane closure scheduled',{start:date(-2),finish:today});
 const refs=monitor.references([report([n])],[],date(1));
 const done={...project,complete:true,sourceStatus:'Complete'};
 const [p]=scanner.choose([done],[],date(1),{},30,new Set(),refs);
 assert.equal(p.trafficOnly,true);
 assert.equal(p.checks.length,1);
 assert.equal(p.checks[0].justEnded,true);
 assert.equal(scanner.followUps(p,[],refs,date(1))[0].evidence.reminder,'closure');
 assert.equal(scanner.finding(p,{...notice,text:'Work begins today.'},'Street name',date(1)),null);
 assert.equal(A.cadence(done,date(1)),null);
 assert.deepEqual(scanner.choose([done],[],date(1)),[]);
});
test('Local review-only notices can be deferred or acknowledged without publishing a work segment',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'activity-update-'));
 t.after(()=>{for(const f of fs.readdirSync(dir))fs.unlinkSync(path.join(dir,f));fs.rmdirSync(dir);});
 const f=updated('Road reopened while crews continue working.');
 fs.writeFileSync(path.join(dir,'latest.json'),JSON.stringify(report([f])));
 const store=localStore(dir),save=(version,decision)=>store.save({id:f.id,version,changes:{decision,recheck_on:A.add(A.today(),2)}});
 assert.throws(()=>save(0,'approved'),/Invalid decision/);
 assert.equal(save(0,'deferred').decision,'deferred');
 assert.equal(A.state(store.read().items[0],A.add(A.today(),2)),'pending');
 save(1,'reviewed');
 const r=store.read().items[0];
 assert.equal(r.activity,null);
 assert.equal(r.recheck_on,null);
 assert.equal(r.decision,'reviewed');
 assert.deepEqual(A.attach([project],[r],today).mapped,[project]);
});
