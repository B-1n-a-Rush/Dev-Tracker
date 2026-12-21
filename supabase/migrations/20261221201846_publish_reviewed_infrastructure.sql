-- Each item has one public snapshot. Retain an empty, versioned row after withdrawal
-- so that an old browser cannot undo a later publish / unpublish cycle.
create table private.tracker_infrastructure_publications (
 item text primary key check(item ~ '^[0-9a-f]{64}$'),
 sequence_no int not null check(sequence_no>0),
 review_version int not null,
 project jsonb check(project is null or (jsonb_typeof(project)='object' and project->>'id'=item)),
 changed_at timestamptz not null default now(),
 changed_by uuid not null default auth.uid()
);
alter table private.tracker_infrastructure_publications enable row level security;
revoke all on private.tracker_infrastructure_publications from public,anon,authenticated;
grant select(project) on private.tracker_infrastructure_publications to anon;
grant select,insert,update on private.tracker_infrastructure_publications to authenticated;
create policy published_infrastructure on private.tracker_infrastructure_publications
 for select to anon,authenticated using (project is not null);
create policy admin_publication_status on private.tracker_infrastructure_publications
 for select to authenticated using ((select private.is_tracker_admin()));
create policy admin_first_publication on private.tracker_infrastructure_publications
 for insert to authenticated with check ((select private.is_tracker_admin()) and changed_by=(select auth.uid()));
create policy admin_change_publication on private.tracker_infrastructure_publications
 for update to authenticated using ((select private.is_tracker_admin()))
 with check ((select private.is_tracker_admin()) and changed_by=(select auth.uid()));

create function public.tracker_published_infrastructure()
returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(project order by project->>'id'),'[]'::jsonb)
 from private.tracker_infrastructure_publications where project is not null
$$;
revoke all on function public.tracker_published_infrastructure() from public,anon,authenticated;
grant execute on function public.tracker_published_infrastructure() to anon,authenticated;

-- Keep old clients from silently rejecting or deferring a project still on the map.
create function private.check_live_discovery() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if new.queue='discovery' and new.result->>'state'<>'approved' and exists(
  select 1 from private.tracker_infrastructure_publications where item=new.item and project is not null
 ) then raise exception 'Unpublish this project before changing its decision.'; end if;
 return new;
end $$;
revoke all on function private.check_live_discovery() from public,anon,authenticated;
create trigger check_public_discovery before insert on private.tracker_review_decisions
 for each row execute function private.check_live_discovery();

-- Use the same transaction lock as reviews and scanner imports. Never accept
-- a client-supplied public project. Build one from the approved revision only.
create function public.tracker_discovery_review(p_edit jsonb default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 action text:=p_edit->>'state'; key_id text:=p_edit->>'id';
 inbox jsonb; row_data jsonb; decision jsonb; snapshot jsonb; states jsonb;
 prior private.tracker_infrastructure_publications%rowtype;
 today date:=(now() at time zone 'America/New_York')::date;
begin
 if not coalesce(private.is_tracker_admin(),false) then
  raise insufficient_privilege using message='Tracker administrator access required.';
 end if;
 if action in ('publish','unpublish') then
  perform pg_advisory_xact_lock(hashtext('tracker.review.discovery'));
  inbox:=public.tracker_review_inbox('discovery',null);
  decision:=inbox->'decisions'->key_id;
  select * into prior from private.tracker_infrastructure_publications where item=key_id;
  if decision is null or (p_edit->>'version')::int is distinct from (decision->>'version')::int
     or (p_edit->>'sequence')::int is distinct from coalesce(prior.sequence_no,0)
  then raise sqlstate 'PT409' using message='Publication or review changed. Refresh the report and try again.'; end if;
  if action='publish' then
   select value into row_data from jsonb_array_elements(inbox->'report'->'items') where value->>'id'=key_id;
   if (row_data is not null and coalesce(row_data->>'stale','false')='false'
       and decision->>'state'='approved' and decision->>'revision'=row_data->>'revision'
       and decision->>'revision'=p_edit->>'revision' and (decision->>'recheck')::date>today
       and coalesce(nullif(decision->>'finish','')::date,today)>=today
       and length(btrim(row_data->>'name'))>0
       and decision->>'url' ~ '^https://[a-zA-Z0-9.-]+(:[0-9]+)?(/|$)') is not true
    then raise sqlstate 'PT409' using message='Review and approve the current project before publishing.'; end if;
   if prior.project is not null and prior.review_version=(decision->>'version')::int
    then raise exception 'This version is already published.'; end if;
   perform private.validate_tracker_review_location(decision->'geometry',true);
   snapshot:=jsonb_build_object('id',key_id,'name',row_data->>'name','agency',row_data->>'agency',
    'jurisdiction',row_data->>'jurisdiction','municipality',case
     when row_data->>'feed' in ('walk','projects','brook') then 'Brookhaven'
     when row_data->>'jurisdiction'='Atlanta' then 'Atlanta' else '' end,
    'category',decision->>'category','limits',decision->>'limits','url',decision->>'url',
    'start',nullif(decision->>'start',''),'finish',nullif(decision->>'finish',''),'publishedAt',now(),
    'geometry',jsonb_build_object('type',decision#>>'{geometry,type}','coordinates',decision#>'{geometry,coordinates}'));
  elsif prior.project is null then raise exception 'This project is already unpublished.';
  end if;
  insert into private.tracker_infrastructure_publications(item,sequence_no,review_version,project)
   values(key_id,coalesce(prior.sequence_no,0)+1,(decision->>'version')::int,snapshot)
   on conflict(item) do update set sequence_no=excluded.sequence_no,review_version=excluded.review_version,
    project=excluded.project,changed_at=excluded.changed_at,changed_by=excluded.changed_by;
 else
  inbox:=public.tracker_review_inbox('discovery',p_edit);
 end if;
 select coalesce(jsonb_object_agg(item,jsonb_build_object('sequence',sequence_no,'version',review_version,
   'project',project)),'{}'::jsonb) into states from private.tracker_infrastructure_publications;
 return inbox||jsonb_build_object('publications',states);
end $$;
revoke all on function public.tracker_discovery_review(jsonb) from public,anon,authenticated;
grant execute on function public.tracker_discovery_review(jsonb) to authenticated;
