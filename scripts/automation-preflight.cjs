// Generate the preflight used by the three scheduled Tracker reviews.
// Supply the scheduler's ISO timestamp as $1. Never backdate a missed scan.
const {jobs}=require('../trackside-automation-health.js');
function preflight(id){
  const job=Object.hasOwn(jobs,id)&&jobs[id];
  if(!job)throw Error('Unknown Tracker schedule');
  const daily=job.days===1;
  // Use one Atlanta calendar day for a daily review, a Monday week for
  // discovery and the original alternate Tuesdays for infrastructure.
  const gate=daily?
    "select private.start_daily_project_review(t.at) as run from slot t":
    "select t.due_date as due from slot t";
  const completed=daily?
    "(r.outcome <> 'in_progress' and greatest(r.finished_at,r.run_at) >= (t.due_date::timestamp at time zone 'America/New_York'))":
    "(r.run_at >= (t.due_date::timestamp at time zone 'America/New_York') and r.outcome <> 'failed')";
  return `with trigger_time as (
    select $1::timestamptz as at, ($1::timestamptz at time zone 'America/New_York')::date as d
  ), slot as (
    select at, d, d - mod(d - date '${job.anchor}', ${job.days}) as due_date from trigger_time
  )
  ${gate}
  where t.d >= date '${job.anchor}'${job.days===14?' and t.d-t.due_date < 7':''}
    and not exists (
      select 1 from private.tracker_automation_runs r
      where r.automation_id = '${id}' and ${completed}
    );`;
}
module.exports={preflight};
if(require.main===module)console.log(preflight(process.argv[2]));
