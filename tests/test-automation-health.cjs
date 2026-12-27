const {test}=require('node:test');
const assert=require('node:assert/strict');
const {health,jobs}=require('../trackside-automation-health.js');
const {preflight}=require('../scripts/automation-preflight.cjs');
const [daily,weekly,regional]=Object.keys(jobs);
function status(job,timestamps,outcome='succeeded'){
  const dates=timestamps.map(d=>d+'T14:30:00Z');
  return {automation_id:job,outcome,last_success_at:dates.at(-1),last_finished_at:dates.at(-1),
    history:dates.map(d=>({run_at:d,finished_at:d,outcome:'succeeded'}))};
}
test('A later success cannot hide earlier days with no record',()=>{
  const run=status(daily,['2026-12-21','2026-12-27']);
  const info=health(run,new Date('2026-12-27T21:00Z'));
  assert.equal(info.missing.length,5);
  assert.equal(info.absent,false);
  assert.equal(info.attention,true);
  assert.match(info.details.join(' '),/Dec 26/);
  delete run.history;
  const fallback=health(run,new Date('2026-12-27T21:00Z'));
  assert.equal(fallback.missing.length,0);
  assert.match(fallback.details.join(' '),/history unavailable/);
});
test('A resumed batch accounts for both dates and leaves the intervening gap',()=>{
  const run=status(daily,['2026-12-22']);
  run.history[0].finished_at='2026-12-24T21:00:00Z';
  const info=health(run,new Date('2026-12-24T22:00Z'));
  assert.equal(info.missing.length,1);
  assert.equal(info.absent,false);
  const unfinished=health({...run,history:[{run_at:'2026-12-27T13:00Z',outcome:'in_progress'}],outcome:'in_progress'},new Date('2026-12-27T20:00Z'));
  assert.match(unfinished.states.join(' '),/Unfinished/);
});
test('Atlanta cutoffs respect daylight saving changes and retry windows',()=>{
  const spring=status(daily,['2027-03-13']);
  assert.equal(health(spring,new Date('2027-03-14T11:59:59Z')).absent,false);
  assert.equal(health(spring,new Date('2027-03-14T12:00:00Z')).absent,true);
  const fall=status(daily,['2027-11-06']);
  assert.equal(health(fall,new Date('2027-11-07T12:59:59Z')).absent,false);
  assert.equal(health(fall,new Date('2027-11-07T13:00:00Z')).absent,true);
  const discovery=status(weekly,['2026-12-14']);
  assert.equal(health(discovery,new Date('2026-12-27T17:00:00Z')).absent,true);
  const check=status(regional,['2026-12-08','2026-12-27']);
  assert.equal(health(check,new Date('2026-12-29T17:00:00Z')).absent,false);
  assert.equal(health(check,new Date('2027-01-05T17:00:00Z')).absent,true);
  assert.match(health(check,new Date('2026-12-29T17:00:00Z')).details[0],/ran late/);
});
test('The preflight reserves daily batch creation for the daily job',()=>{
  assert.match(preflight(daily),/private.start_daily_project_review/);
  for(const job of [weekly,regional]){
    assert.doesNotMatch(preflight(job),/start_daily|insert|update|delete/i);
    assert.match(preflight(job),/outcome <> 'failed'/);
  }
  assert.throws(()=>preflight('other'));
});
test('Upcoming checks follow the actual calendar and partial regional runs skip the retry',()=>{
 const run=status(regional,['2026-12-22'],'partial');
 assert.match(health(run,'2026-12-22T17:00Z').next,/Jan 5 at 9:30 am ET/);
 assert.match(health({...run,outcome:'failed'},'2026-12-22T17:00Z').next,/Dec 23 at 9:30 am ET/);
 assert.match(health(status(weekly,['2026-12-14']),'2026-12-27T20:00Z').next,/Dec 28 at 9 am/);
 assert.match(health(status(daily,['2026-12-27']),'2026-12-27T16:00Z').next,/Dec 28 at 8 am/);
});
test('Private queue refreshes are separate from pilot days, overdue checks, retries and completion',()=>{
 const {pilotStatus}=require('../trackside-automation-health.js');
 const row=(day,outcome)=>({automation_id:'construction-pilot',run_at:day+'T12:00Z',finished_at:day+'T12:10Z',outcome});
 const initial=pilotStatus([{...row('2026-12-27','succeeded'),automation_id:'review-inbox-sync'}]);
 assert.equal(initial.days,0);
 assert.ok(initial.last_sync_at);
 assert.match(health(initial,'2026-12-27T23:00Z').next,/Dec 28 at 7 am ET/);
 assert.equal(health(initial,'2026-12-28T14:10Z').attention,true);
 const failed=pilotStatus([row('2026-12-28','partial')]);
 assert.match(health(failed,'2026-12-28T14:10Z').next,/retry.*11 am/);
 const done=pilotStatus(Array.from({length:7},(_,i)=>row('2027-01-0'+(i+1),'succeeded')));
 assert.equal(health(done,'2027-01-09T14:00Z').next,null);
 assert.equal(health(done,'2027-01-09T14:00Z').attention,false);
});
