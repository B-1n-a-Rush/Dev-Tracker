-- A notice is an admin lead. Only the reviewed limits may enter the public projection.
create table public.infrastructure_activity_findings (
 id text primary key check (id ~ '^[a-f0-9]{64}$'),
 infrastructure_id text not null check (length(infrastructure_id) between 1 and 220),
 project_name text not null, source_name text not null,
 source_url text not null check (source_url ~ '^https://[^/@ ]+(/|$)'),
 evidence jsonb not null check (jsonb_typeof(evidence)='object' and octet_length(evidence::text)<20000
   and evidence ?& array['claim','confidence','blocked','excerpt','published','limits']),
 checked_at timestamptz not null, priority integer not null,
 decision text not null default 'pending' check(decision in ('pending','approved','deferred','rejected')),
 review_version integer not null default 0, reviewed_at timestamptz, reviewed_by uuid,
 recheck_on date, activity jsonb
);
create index activity_review_due on public.infrastructure_activity_findings(decision,recheck_on);
create index activity_review_project on public.infrastructure_activity_findings(infrastructure_id);
alter table public.infrastructure_activity_findings enable row level security;
revoke all on public.infrastructure_activity_findings from public, anon, authenticated;
grant select,insert(id,infrastructure_id,project_name,source_name,source_url,evidence,checked_at,priority),
 update(decision,recheck_on,activity) on public.infrastructure_activity_findings to authenticated;
create policy activity_admin_read on public.infrastructure_activity_findings for select to authenticated using ((select private.is_tracker_admin()));
create policy activity_admin_import on public.infrastructure_activity_findings for insert to authenticated with check ((select private.is_tracker_admin()) and decision='pending');
create policy activity_admin_decide on public.infrastructure_activity_findings for update to authenticated
 using ((select private.is_tracker_admin())) with check ((select private.is_tracker_admin()));

create table public.infrastructure_activity_segments (
 id text primary key references public.infrastructure_activity_findings(id) on delete cascade,
 infrastructure_id text not null, activity jsonb not null, recheck_on date not null, finish date not null
);
alter table public.infrastructure_activity_segments enable row level security;
revoke all on public.infrastructure_activity_segments from public, anon, authenticated;
grant select on public.infrastructure_activity_segments to anon, authenticated;
create policy activity_current_read on public.infrastructure_activity_segments for select to anon,authenticated
 using (recheck_on > (now() at time zone 'America/New_York')::date and finish >= (now() at time zone 'America/New_York')::date);

create function private.review_tracker_activity() returns trigger language plpgsql security definer set search_path='' as $$
declare
 a jsonb:=new.activity;
 d date:=(now() at time zone 'America/New_York')::date;
 live boolean:=(a->>'status')='active';
 stamp date;
begin
 if not private.is_tracker_admin() then raise exception 'Approved tracker administrator access is required.'; end if;
 new.review_version:=old.review_version+1;
 new.reviewed_at:=now();
 new.reviewed_by:=auth.uid();
 delete from public.infrastructure_activity_segments where id=new.id;
 if new.decision='deferred' then
  if new.recheck_on is null or new.recheck_on <= d or new.recheck_on>d+30 then raise exception 'Choose a recheck within 30 days.'; end if;
  new.activity:=null;
 elsif new.decision='rejected' then
  new.activity:=null;
  new.recheck_on:=null;
 elsif new.decision='approved' then
  stamp:=(a->>'published')::date;
  if (jsonb_typeof(a)='object' and a->>'status' in ('active','scheduled')
   and a->'verified'='true'::jsonb and a->>'url' ~ '^https://[^/@ ]+(/|$)'
   and length(btrim(a->>'limits')) between 5 and 300 and length(btrim(a->>'excerpt')) between 12 and 500
   and a->'geometry'->>'type'='LineString' and jsonb_array_length(a->'geometry'->'coordinates') between 2 and 100000
   and (a->>'part')::integer>=0 and (a->>'from')::float>=0 and (a->>'to')::float>=0 and (a->>'from')::float<>(a->>'to')::float
   and (a->>'finish')::date>=d and (a->>'start')::date<=(a->>'finish')::date
   and (nullif(new.evidence->>'finish','')::date is null or (new.evidence->>'finish')::date>=d or stamp>(new.evidence->>'finish')::date)
   and stamp between d-90 and d and (a->>'start')::date<=d+90
   and (not live or (stamp>=d-14 and (a->>'start')::date<=d and a->'fieldConfirmed'='true'::jsonb))
   and new.recheck_on=(a->>'recheck')::date and new.recheck_on between d+1 and d+(case when live then 7 else 14 end)
   and ((new.evidence->>'confidence' in ('Medium','High') and new.evidence->'blocked'='false'::jsonb
    and (not live or new.evidence->>'claim'='active')) or split_part(split_part(a->>'url','#',1),'?',1)<>split_part(split_part(new.source_url,'#',1),'?',1))
  ) is not true then raise exception 'Verify the segment, dates, source and status before approval.'; end if;
  insert into public.infrastructure_activity_segments values(new.id,new.infrastructure_id,
   jsonb_build_object('status',a->'status','geometry',a->'geometry','part',a->'part','from',a->'from','to',a->'to',
    'limits',a->'limits','url',a->'url','start',a->'start','finish',a->'finish','published',a->'published','recheck',new.recheck_on),
   new.recheck_on,(a->>'finish')::date);
 else raise exception 'Choose an activity review decision.';
 end if;
 return new;
end $$;
revoke all on function private.review_tracker_activity() from public,anon,authenticated;
create trigger review_activity before update on public.infrastructure_activity_findings
 for each row execute function private.review_tracker_activity();
