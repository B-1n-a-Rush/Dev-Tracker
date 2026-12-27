/* Owner-only schedule indicators. Use Atlanta calendar dates across DST. */
(function (root, factory) {
  if(typeof module==='object'&&module.exports)module.exports=factory();
  else root.TracksideAutomationHealth=factory();
})(globalThis,function(){
  'use strict';
  const jobs={
    'daily-project-news-review':{name:'Daily project news',anchor:'2026-12-07',days:1,minute:480,retry:'4 pm ET'},
    'weekly-transit-area-project-discovery':{name:'Weekly project discovery',anchor:'2026-12-07',days:7,minute:540,retry:'Tuesday at 9 am ET'},
    'biweekly-atlanta-infrastructure-source-review':{name:'Regional infrastructure review',anchor:'2026-12-08',days:14,minute:570,retry:'Wednesday at 9:30 am ET'}
  };
  const day=86400000;
  const et=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'numeric',day:'numeric',hour:'numeric',hourCycle:'h23',minute:'numeric'});
  function local(value){
    const date=new Date(value);
    if(!value||!Number.isFinite(+date))return null;
    const p=Object.fromEntries(et.formatToParts(date).map(({type,value})=>[type,Number(value)]));
    return {day:Date.UTC(p.year,p.month-1,p.day)/day,minute:60*p.hour+p.minute};
  }
  function period(job,d){
    const start=Date.parse(job.anchor)/day;
    return start+job.days*Math.floor((d-start)/job.days);
  }
  const label=d=>new Date(d*day).toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'});
  const pilotId='construction-pilot';
  const pilotJob={name:'Infrastructure & activity pilot',days:1,anchor:'2026-12-28',minute:420,retry:'11 am ET'};
  function timeLabel(minute){
    const hour=Math.floor(minute/60);
    return (hour%12||12)+(minute%60?':'+String(minute%60).padStart(2,'0'):'')+(hour>=12?' pm':' am')+' ET';
  }
  function nextCheck(job,clock,due,canRetry){
    const anchor=Date.parse(job.anchor)/day;
    const retryDay=due+(job.days>1?1:0);
    const retryMinute=job.days>1?job.minute:job===pilotJob?660:960;
    if(canRetry&&clock.day*1440+clock.minute<retryDay*1440+retryMinute&&due>=anchor)
      return 'Next retry · '+label(retryDay)+' at '+timeLabel(retryMinute);
    return 'Next check · '+label(Math.max(anchor,due+job.days))+' at '+timeLabel(job.minute);
  }
  function pilotStatus(history){
    const rows=history.filter(r=>r.automation_id===pilotId).sort((a,b)=>Date.parse(b.run_at)-Date.parse(a.run_at));
    const success=rows.filter(r=>r.outcome==='succeeded');
    const sync=history.find(r=>r.automation_id==='review-inbox-sync');
    return {automation_id:pilotId,history:rows,outcome:rows[0]?.outcome,
      days:new Set(success.map(r=>local(r.run_at)?.day)).size,
      last_success_at:success[0]?.finished_at,last_finished_at:rows[0]?.finished_at,
      last_sync_at:sync?.finished_at};
  }
  function health(run,now=new Date()){
    const pilot=run.automation_id===pilotId;
    const job=pilot?pilotJob:jobs[run.automation_id],clock=local(now);
    if(!job||!clock)return null;
    const current=period(job,clock.day);
    const due=current===clock.day&&clock.minute<job.minute?current-job.days:current;
    if(pilot&&(run.days>=7||due<Date.parse(job.anchor)/day)){
      const done=run.days>=7;
      return {name:job.name,states:[done?'Pilot complete':'First morning scheduled'],details:[],
        next:done?null:nextCheck(job,clock,due,false),missing:[],attention:false};
    }
    const history=Array.isArray(run.history)?run.history:null;
    const seen=new Set(),late=[];
    // A resumed daily batch can span two windows. Count the resume day for
    // coverage, without pretending intervening days ran.
    for(const record of history||[]){
      const start=local(record.run_at),end=local(record.finished_at);
      if(!start||start.day>clock.day)continue;
      const slot=period(job,start.day);
      if(!seen.has(slot)&&start.day>slot)late.push(slot);
      seen.add(slot);
      if(end&&job.days===1&&end.day<=clock.day)seen.add(end.day);
    }
    const last=local(run.last_finished_at||run.last_success_at);
    if(last&&!history)seen.add(period(job,last.day));
    const active=run.outcome==='in_progress';
    let stale=false;
    const missing=[];
    if(history&&seen.size){
      const first=Math.min(...seen);
      for(let d=due-job.days;d>=Math.max(first,due-28);d-=job.days)if(!seen.has(d))missing.push(d);
    }
    const absent=!seen.has(due)&&!active;
    const waiting=absent&&clock.day===due&&clock.minute<job.minute+120;
    const states=[];
    const details=[];
    if(active){
      const started=history?.find(r=>r.outcome==='in_progress')?.run_at;
      stale=Boolean(started)&&+new Date(now)-Date.parse(started)>7200000;
      states.push(stale?'Unfinished review':'Review in progress');
      details.push(pilot?'Both private queues must sync before this morning counts.':'The next check resumes the saved batch.');
    }
    if(absent){
      states.push(waiting?'Awaiting run record':'No run recorded for '+label(due));
      if(!waiting)details.push('The log does not show a cause. Check that Codex can run on this computer and reach Supabase.');
    }
    if(run.outcome==='failed'||run.outcome==='partial'){
      states.push(run.outcome==='partial'?'Last run had gaps':'Last run failed');
      if(!run.note)details.push('No failure details were recorded. Check the last automation message.');
    }
    if(!states.length)states.push(run.outcome==='succeeded'?'Up to date':'No successful run recorded');
    if(missing.length)details.push('No recorded run in '+missing.length+' earlier '+(missing.length===1?'period':'periods')+' · '+missing.slice(0,5).map(label).join(', ')+(missing.length>5?' …':''));
    if(late.includes(due))details.push('The check for '+label(due)+' ran late.');
    if(!history)details.push('Earlier run history unavailable. Showing latest status only.');
    const next=nextCheck(job,clock,due,absent||active||run.outcome==='failed'||pilot&&run.outcome==='partial');
    return {name:job.name,states,details,next,missing,absent,attention:stale||missing.length>0||absent&&!waiting||['failed','partial'].includes(run.outcome)};
  }
  return {health,jobs,period,local,pilotStatus};
});
