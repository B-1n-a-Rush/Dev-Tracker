const {test} = require('node:test');
const assert = require('node:assert/strict');
const runtime=require('./helpers/runtime-file.cjs');
const land=require(runtime('trackside-land-core.js'));
const dates=require(runtime('trackside-infrastructure-dates.js'));
const bus=require(runtime('trackside-bus-core.js'));
const capital=require(runtime('trackside-coordination-core.js'));
const shapes=require(runtime('trackside-shape-data.js'));
const source=require(runtime('trackside-infrastructure-sources.js')).find(s=>s.id==='gdot');
const {readPage,projectUrl}=require('../scripts/gdot-project-pages.cjs');
const {refreshGdot,monitoredRecord,reviewFlag}=require('../scripts/refresh-gdot-schedules.cjs');
const {compareSource}=require('../scripts/check-all-infrastructure-sources.cjs');
const {monitoringFindings}=require('../scripts/infrastructure-review-import.cjs');
const day='2026-12-18', now=Date.parse(day+'T00:00:00Z');
const pi='721290-';
const block=(date='7/31/2026')=>'<b>Project ID:</b> '+pi+' Notice to Proceed Date: <script>formatDate(\'8/1/2023 12:00:00 AM\')</script> Construction Percent Complete: 56.36% Current Completion Date: formatDate(\''+date+' 12:00:00 AM\') Work Completion Date: formatDate(\'\')';
const table='<td>PE (Preliminary Engineering)</td><td>2020</td><td>ROW (Right of Way)</td><td>2022</td><td>CST (Construction)</td><td>2023</td><td>CST (Construction)</td><td>2023</td>';
const page={pi,...readPage(block()+table,pi),checkedAt:'2026-12-18T12:00:00Z'};
const bare=(props={})=>land.infrastructure({properties:{PROJECT_ID:pi,PROJECT_NAME:'SR 85',FUNDING_SOURCE:'State',GEOMETRY_SOURCE:'TPRO Web',COUNTIES:'Clayton',STATUS:'Under Construction',...props},
  geometry:{type:'LineString',coordinates:[[-84.4,33.75],[-84.401,33.75]]}},source);
const project=(fields={},props={})=>land.applyGdotSchedule(bare(props),{...page,...fields},day);

test('GeoPI parser validates project identity, US dates, actuals, zero progress and construction program years',()=>{
  assert.equal(page.notice,'2023-08-01');
  assert.equal(page.scheduled,'2026-07-31');
  assert.equal(page.completed,null);
  assert.equal(page.percent,56.36);
  assert.deepEqual(page.years,['2023']);
  assert.equal(readPage(block().replace('56.36','0.00'),pi).percent,0);
  assert.throws(()=>readPage(block(),'0008268'),/mismatch/);
  assert.throws(()=>readPage(block('2/30/2026'),pi),/Invalid/);
  assert.throws(()=>readPage(block().replace('Work Completion Date','Other date'),pi));
  assert.throws(()=>projectUrl('../a'));
  assert.equal(projectUrl(pi),bare().projectUrl);
  const row=bare();
  assert.equal(land.applyGdotSchedule(row,{...page,pi:'0008268'}),row);
});

test('Repeated headers retain identical calendar dates and conflicting contracts stay unresolved',()=>{
  assert.equal(readPage(block()+' '+block().replace('12:00:00','09:00:00'),pi).notice,page.notice);
  const conflict=readPage(block()+' '+block('3/1/2027'),pi);
  assert.equal(conflict.conflict,true);
  assert.equal(conflict.notice,null);
  assert.equal(conflict.scheduled,null);
  assert.equal(dates.constructionOutlook(project(conflict),now).group,'timing-review');
});

test('Funding is distinct from the data source, and estimates reach both impact screens, reviews and GIS',()=>{
  const r=project();
  assert.equal(r.program,null);
  assert.equal(r.dataSource,'GDOT GeoPI');
  assert.equal(r.fundingSource,'State');
  assert.equal(bare({FUNDING_SOURCE:null}).fundingSource,null);
  const [w]=bus.phases(r);
  assert.deepEqual([w.start,w.finish,w.certainty,w.timing_scope],['2023-08-01','2026-07-31','estimated','construction']);
  const range=capital.projectWindow(r);
  assert.deepEqual([range.start.raw,range.finish.raw],[w.start,w.finish]);
  assert.equal(dates.constructionOutlook(r,now).group,'timing-review');
  assert.match(dates.endpointLabel(r,'start'),/notice to proceed/);
  assert.match(dates.scheduleSummary(r),/56.36%/);
  assert.equal(shapes.gdotProps(r).notice_to_proceed,w.start);
  assert.equal(shapes.gdotProps(r).gdot_funding,'State');
  assert.equal(shapes.gdotProps(r).progress_pct,56.36);
  assert.equal(dates.constructionOutlook(project({scheduled:'2027-01-31'}),now).group,'under-construction');
});

test('Program years remain planning context in both timelines without false impact overlaps',()=>{
  const r=project({notice:null,scheduled:null,years:['2031']},{STATUS:'Construction Work Program'});
  assert.equal(capital.projectWindow(r).kind,'unknown');
  const [w]=bus.phases(r);
  assert.equal(w.timing_scope,'project-context');
  assert.equal(w.first,null);
  assert.equal(w.last,null);
  assert.equal(dates.constructionOutlook(r,now).group,'timing-unknown');
  assert.match(dates.scheduleSummary(r),/2031.*planning estimate/);
  assert.match(dates.gdotSummary({years:['2021','2022']}),/2021, 2022.*work dates unavailable/);
  const model=capital.timelineModel({rows:[{row:r}],now});
  assert.equal(model.items[0].window.programOnly,true);
  assert.equal(model.items[0].window.start.raw,'2031');
  assert.equal(land.schedule(r.start,r.finish,'2031','2031'),'unknown');
  assert.equal(capital.timelineModel({rows:[{row:{...r,gdotSchedule:{years:['2030','2031']}}}],now}).items[0].window.kind,'unknown');
});

test('Work completion remains separate from the estimate and cannot silently close a GIS project',()=>{
  const r=project({completed:'2026-06-30'});
  assert.equal(r.finish,'2026-06-30');
  assert.equal(r.complete,false);
  assert.equal(r.gdotSchedule.scheduled,'2026-07-31');
  assert.equal(dates.constructionOutlook(r,now).group,'timing-review');
  assert.match(reviewFlag(r.gdotSchedule,day),/remains open/);
  const reviewed=dates.apply(r,{reviewed_phase:'Completed'});
  assert.equal(dates.constructionOutlook(reviewed,now).group,'completed');
  const manual=dates.apply(project(),{construction_finish:'2027-05',finish_certainty:'estimated'});
  assert.equal(bus.phases(manual)[0].finish,'2027-05');
  assert.equal(capital.projectWindow(manual).finish.raw,'2027-05');
  assert.match(dates.scheduleSummary(manual),/manual/);
  assert.equal(manual.gdotSchedule.scheduled,page.scheduled);
});

test('Review flags overdue projects on the first check and only repeats when the source changes',()=>{
  const sourceRow={name:'SR 85',id:pi,fields:{'Published phase':'Under Construction'}};
  const scan=(p,prior,date=day)=>compareSource(source,prior,{status:'fulfilled',value:{records:[1,2].map(()=>monitoredRecord(sourceRow,p,date))}},date+'T12:00:00Z');
  const first=scan(page,null);
  const findings=monitoringFindings({checkedAt:first.checkedAt,sources:[first]});
  assert.equal(findings.length,1);
  assert.equal(findings[0].priority,2);
  assert.match(findings[0].reason,/passed.*2026-07-31/);
  assert.deepEqual(scan(page,first).changes,[]);
  const revised=scan({...page,scheduled:'2027-02-01'},first);
  assert.equal(revised.changes.length,1);
  assert.ok(revised.changes[0].changes.some(c=>c.field==='Scheduled completion'));
  const before=scan(page,null,'2026-07-31');
  assert.deepEqual(before.changes,[]);
  assert.equal(scan(page,before,'2026-08-01').changes.length,1);
});

test('Page failures preserve last verified data without inventing removals',async()=>{
  const prior={projects:{[pi]:page}};
  const check=async()=>({records:[pi,'0008268'].map(id=>({id,name:'Project',fields:{}}))});
  const fetchPages=async()=>({records:{'0008268':{...page,pi:'0008268'}},failures:[{pi,error:'HTTP 503'}]});
  const result=await refreshGdot({check,fetchPages,prior,now:new Date(now)});
  assert.equal(result.snapshot.projects[pi].retained,true);
  assert.equal(result.snapshot.projects[pi].checkedAt,page.checkedAt);
  assert.equal(result.records[0].fields['Scheduled completion'],page.scheduled);
  await assert.rejects(refreshGdot({check,prior,fetchPages:async()=>({records:{},failures:[{}]})}),/No GDOT/);
});
