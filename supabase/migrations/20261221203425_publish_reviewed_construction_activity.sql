-- Staff review, public work limits and the underlying project are independent.
-- A withdrawal retains its sequence number to prevent stale browser writes.
create table private.tracker_activity_publications (
 item text primary key check(item ~ '^[0-9a-f]{64}$'),
 sequence_no int not null check(sequence_no>0),
 review_version int not null,
 segment jsonb check(segment is null or (jsonb_typeof(segment)='object' and segment->>'id'=item)),
 changed_at timestamptz not null default now(),
 changed_by uuid not null default auth.uid()
);
alter table private.tracker_activity_publications enable row level security;
revoke all on private.tracker_activity_publications from public,anon,authenticated;
grant select(segment) on private.tracker_activity_publications to anon;
grant select,insert,update on private.tracker_activity_publications to authenticated;
create policy public_current_segments on private.tracker_activity_publications
 for select to anon,authenticated using (segment is not null and
  (segment#>>'{activity,validThrough}')::date >= (now() at time zone 'America/New_York')::date);
create policy admin_segment_state on private.tracker_activity_publications for select to authenticated
 using ((select private.is_tracker_admin()));
create policy admin_first_segment on private.tracker_activity_publications for insert to authenticated
 with check ((select private.is_tracker_admin()) and changed_by=(select auth.uid()));
create policy admin_change_segment on private.tracker_activity_publications for update to authenticated
 using ((select private.is_tracker_admin()))
 with check ((select private.is_tracker_admin()) and changed_by=(select auth.uid()));

create function public.tracker_published_activity()
returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(segment order by segment->>'id'),'[]'::jsonb)
 from private.tracker_activity_publications
 where segment is not null and (segment#>>'{activity,validThrough}')::date >= (now() at time zone 'America/New_York')::date
 and (segment->>'infrastructure_id' not like 'discovered:%' or exists(
  select from private.tracker_infrastructure_publications p
  where p.project is not null and 'discovered:'||(p.project->>'id')=segment->>'infrastructure_id'
  and p.project->>'publishedAt'=segment->>'parentPublishedAt'
 ))
$$;
revoke all on function public.tracker_published_activity() from public,anon,authenticated;
grant execute on function public.tracker_published_activity() to anon,authenticated;

create function private.check_live_activity() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if new.queue='activity' and new.result->>'decision'<>'approved' and exists(
  select from private.tracker_activity_publications where item=new.item and segment is not null
 ) then raise exception 'Unpublish the work segment before changing its decision.'; end if;
 return new;
end $$;
revoke all on function private.check_live_activity() from public,anon,authenticated;
create trigger check_public_activity before insert on private.tracker_review_decisions
 for each row execute function private.check_live_activity();

create function public.tracker_activity_review(p_edit jsonb default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 action text:=p_edit->>'state'; key_id text:=p_edit->>'id';
 inbox jsonb; decision jsonb; a jsonb; snapshot jsonb; states jsonb;
 prior private.tracker_activity_publications%rowtype;
 today date:=(now() at time zone 'America/New_York')::date;
 expiry date; parent_at text; parent_key text;
begin
 if not coalesce(private.is_tracker_admin(),false) then
  raise insufficient_privilege using message='Tracker administrator access required.';
 end if;
 if action in ('publish','unpublish') then
  perform pg_advisory_xact_lock(hashtext('tracker.review.activity'));
  inbox:=public.tracker_review_inbox('activity',null);
  decision:=inbox->'decisions'->key_id;
  select * into prior from private.tracker_activity_publications where item=key_id;
  if decision is null or (p_edit->>'version')::int is distinct from (decision->>'review_version')::int
    or (p_edit->>'sequence')::int is distinct from coalesce(prior.sequence_no,0)
   then raise sqlstate 'PT409' using message='Activity or publication changed. Refresh before saving.'; end if;
  if action='publish' then
   a:=decision->'activity';
   parent_key:=decision->>'infrastructure_id';
   expiry:=least((a->>'finish')::date,(decision->>'recheck_on')::date-1);
   if (decision->>'decision'='approved' and coalesce(decision#>>'{evidence,reviewOnly}','false')='false'
      and length(parent_key)>0 and a->'verified'='true'::jsonb and a->>'status' in ('active','scheduled')
      and expiry>=today and (a->>'recheck')::date=(decision->>'recheck_on')::date
      and (a->>'finish')::date>=(a->>'start')::date and (a->>'published')::date between today-90 and today
      and (a->>'status'='scheduled' or (a->'fieldConfirmed'='true'::jsonb and (a->>'start')::date<=today
          and (a->>'published')::date>=today-14))
      and a->>'url' ~ '^https://[a-zA-Z0-9.-]+(:[0-9]+)?(/|$)') is not true
    then raise sqlstate 'PT409' using message='A current, verified work segment is required. Review the dates and evidence.'; end if;
   if parent_key like 'discovered:%' then
    select project->>'publishedAt' into parent_at from private.tracker_infrastructure_publications
     where item=substr(parent_key,12) and project is not null;
    if parent_at is null then raise exception 'Publish the infrastructure project first.'; end if;
   end if;
   if prior.segment is not null and prior.review_version=(decision->>'review_version')::int
      and prior.segment->>'parentPublishedAt' is not distinct from parent_at
    then raise exception 'This segment is already published.'; end if;
   perform private.validate_tracker_review_location(a->'geometry',false);
   if exists(select from private.tracker_activity_publications p where p.item<>key_id
      and p.segment->>'infrastructure_id'=parent_key and (p.segment#>>'{activity,validThrough}')::date>=today
      and p.segment#>'{activity,part}'=a->'part'
      and ((p.segment#>'{activity,from}'=a->'from' and p.segment#>'{activity,to}'=a->'to')
        or (p.segment#>'{activity,from}'=a->'to' and p.segment#>'{activity,to}'=a->'from')))
    then raise exception 'These work limits are already published. Withdraw the earlier segment first.'; end if;
   -- Explicit public fields only. No evidence text, review notes or administrator details.
   snapshot:=jsonb_build_object('id',key_id,'infrastructure_id',parent_key,'parentPublishedAt',parent_at,
     'activity',jsonb_build_object('part',a->'part','from',a->'from','to',a->'to',
      'geometry',jsonb_build_object('type','LineString','coordinates',a#>'{geometry,coordinates}'),
      'limits',a->>'limits','url',a->>'url','published',a->>'published','status',a->>'status',
      'start',a->>'start','finish',a->>'finish','validThrough',expiry));
  elsif prior.segment is null then raise exception 'This activity is already unpublished.';
  end if;
  insert into private.tracker_activity_publications(item,sequence_no,review_version,segment)
   values(key_id,coalesce(prior.sequence_no,0)+1,(decision->>'review_version')::int,snapshot)
   on conflict(item) do update set sequence_no=excluded.sequence_no,review_version=excluded.review_version,
    segment=excluded.segment,changed_at=excluded.changed_at,changed_by=excluded.changed_by;
 else
  inbox:=public.tracker_review_inbox('activity',p_edit);
 end if;
 select coalesce(jsonb_object_agg(item,jsonb_build_object('sequence',sequence_no,'version',review_version,
    'segment',segment)),'{}'::jsonb) into states from private.tracker_activity_publications;
 return inbox||jsonb_build_object('publications',states,'published',public.tracker_published_activity());
end $$;
revoke all on function public.tracker_activity_review(jsonb) from public,anon,authenticated;
grant execute on function public.tracker_activity_review(jsonb) to authenticated;
