-- No findings or decisions in this log. Only the trusted scheduled importer
-- may write an attempt. A completed morning requires both snapshots to commit.
create table private.tracker_pilot_runs (
  started timestamptz primary key default now(),
  finished timestamptz,
  outcome text not null default 'in_progress'
    check (outcome in ('in_progress','failed','partial','succeeded')),
  check ((outcome='in_progress') = (finished is null))
);
alter table private.tracker_pilot_runs enable row level security;
revoke all on private.tracker_pilot_runs from public,anon,authenticated;
create policy no_client_access on private.tracker_pilot_runs as restrictive
  for all to anon,authenticated using(false) with check(false);
create unique index tracker_pilot_once on private.tracker_pilot_runs
  (((started at time zone 'America/New_York')::date)) where outcome='succeeded';

create function private.tracker_pilot_attempt(action text, attempt timestamptz default null, batch jsonb default null)
returns jsonb language plpgsql security invoker set search_path='' as $pilot$
declare
  t timestamp:=now() at time zone 'America/New_York';
  n integer; result jsonb; k text;
begin
  perform pg_advisory_xact_lock(hashtext('tracker.morning.pilot'));
  select count(*) into n from private.tracker_pilot_runs where outcome='succeeded';
  if action='begin' then
    if n>=7 then return jsonb_build_object('status','complete'); end if;
    if t::time < time '06:00' or t::time >= time '12:00' then
      return jsonb_build_object('status','outside morning');
    end if;
    if exists (select from private.tracker_pilot_runs where (started at time zone 'America/New_York')::date=t::date
       and (outcome='succeeded' or (outcome='in_progress' and started>now()-interval '2 hours'))) then
      return jsonb_build_object('status','already checked or running');
    end if;
    update private.tracker_pilot_runs set outcome='failed',finished=now() where outcome='in_progress';
    insert into private.tracker_pilot_runs default values returning started into attempt;
    return jsonb_build_object('status','started','attempt',attempt,'completed',n);
  end if;
  if action is null or action not in ('failed','partial','sync') or
    not exists(select from private.tracker_pilot_runs where started=attempt and outcome='in_progress')
    then raise exception 'No matching open pilot run'; end if;
  if action='sync' then
    foreach k in array array['activity','discovery'] loop
      if (batch->k->>'checked')::timestamptz < attempt or
         ((batch->k->>'checked')::timestamptz at time zone 'America/New_York')::date
          <> (attempt at time zone 'America/New_York')::date then
        raise exception 'Stale pilot report';
      end if;
    end loop;
    result:=private.sync_tracker_review_reports(batch);
    action:='succeeded';
    n:=n+1;
  end if;
  update private.tracker_pilot_runs set outcome=action,finished=now() where started=attempt;
  return jsonb_build_object('status',action,'completed',n,'imported',result,
    'activity', batch->'activity'->>'checked', 'discovery', batch->'discovery'->>'checked');
end
$pilot$;
revoke all on function private.tracker_pilot_attempt(text,timestamptz,jsonb) from public,anon,authenticated;

-- Bounded, owner-only history. No project plan, results, notes, or review data.
create function private.tracker_automation_history()
returns table (automation_id text, run_at timestamptz, finished_at timestamptz, outcome text)
language plpgsql stable security definer set search_path = ''
as $body$
begin
  if private.is_tracker_owner() is not true then
    raise exception 'A live owner session is required.' using errcode = '42501';
  end if;
  return query
  select r.automation_id, r.run_at, r.finished_at, r.outcome
    from private.tracker_automation_runs r
    where r.run_at >= now() - interval '56 days' or r.outcome = 'in_progress'
  union all
  select 'construction-pilot', p.started, p.finished, p.outcome from private.tracker_pilot_runs p
    where p.outcome in ('succeeded','in_progress') or p.started >= now() - interval '56 days'
  union all
  select 'review-inbox-sync',min(i.scanned_at),max(i.scanned_at),'succeeded'
    from private.tracker_review_reports i having count(*)=2
  order by 2 desc;
end
$body$;
revoke all on function private.tracker_automation_history() from public, anon, authenticated;
grant execute on function private.tracker_automation_history() to authenticated;

create function public.tracker_automation_history()
returns table (automation_id text, run_at timestamptz, finished_at timestamptz, outcome text)
language sql stable security invoker set search_path = ''
as $body$
  select * from private.tracker_automation_history();
$body$;
revoke all on function public.tracker_automation_history() from public, anon, authenticated;
grant execute on function public.tracker_automation_history() to authenticated;
notify pgrst, 'reload schema';
