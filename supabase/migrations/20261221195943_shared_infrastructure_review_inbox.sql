-- Private scanner snapshots and append-only admin reviews. No public map projection.
create table private.tracker_review_reports (
 queue text primary key check (queue in ('activity','discovery')),
 scanned_at timestamptz not null,
 report jsonb not null check (jsonb_typeof(report->'items')='array')
);
create table private.tracker_review_decisions (
 queue text not null references private.tracker_review_reports(queue),
 item text not null check (item ~ '^[0-9a-f]{64}$'),
 version integer not null check (version>0),
 reviewed_by uuid not null default auth.uid(),
 reviewed_at timestamptz not null default now(),
 result jsonb not null check (jsonb_typeof(result)='object'),
 primary key(queue,item,version)
);
alter table private.tracker_review_reports enable row level security;
alter table private.tracker_review_decisions enable row level security;
revoke all on private.tracker_review_reports,private.tracker_review_decisions from public,anon,authenticated;
grant select on private.tracker_review_reports,private.tracker_review_decisions to authenticated;
grant insert(queue,item,version,result) on private.tracker_review_decisions to authenticated;
create policy tracker_reports_admin on private.tracker_review_reports for select to authenticated
 using ((select private.is_tracker_admin()));
create policy tracker_decisions_admin on private.tracker_review_decisions for select to authenticated
 using ((select private.is_tracker_admin()));
create policy tracker_decisions_write on private.tracker_review_decisions for insert to authenticated
 with check ((select private.is_tracker_admin()) and reviewed_by=(select auth.uid()));

-- The scheduled importer cannot insert decisions or change the published inventory.
create function private.sync_tracker_review_reports(batch jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare k text; doc jsonb; stamp timestamptz; counts jsonb:='{}';
begin
 for k in select unnest(array['activity','discovery']) loop
  perform pg_advisory_xact_lock(hashtext('tracker.review.'||k));
  doc:=batch->k;
  stamp:=(doc->>'checked')::timestamptz;
  if stamp is null or stamp>now()+interval '10 minutes' or jsonb_typeof(doc->'items') is distinct from 'array'
     or (k='discovery' and jsonb_array_length(doc->'items')=0)
     or exists(select from jsonb_array_elements(doc->'items') t(r)
      where coalesce(r->>'id','')!~'^[0-9a-f]{64}$' or r ?| array['review','decision','activity','version','state','review_version']
         or (k='discovery' and coalesce(r->>'revision','')!~'^[0-9a-f]{64}$')
         or (k='activity' and jsonb_typeof(r->'evidence') is distinct from 'object'))
     or (select count(distinct r->>'id') from jsonb_array_elements(doc->'items') t(r))<>jsonb_array_length(doc->'items')
   then raise exception 'Invalid review snapshot for %',k; end if;
  insert into private.tracker_review_reports as t(queue,scanned_at,report) values(k,stamp,doc)
   on conflict(queue) do update set scanned_at=excluded.scanned_at,report=excluded.report
   where t.scanned_at<=excluded.scanned_at;
  if not found then raise exception 'A newer scan is already available'; end if;
  counts:=counts||jsonb_build_object(k,jsonb_array_length(doc->'items'));
 end loop;
 return counts;
end $$;
revoke all on function private.sync_tracker_review_reports(jsonb) from public,anon,authenticated;

create function private.tracker_inbox_latest(k text)
returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_object_agg(item,result),'{}'::jsonb) from (
  select distinct on(item) item,result from private.tracker_review_decisions
   where queue=k order by item,version desc
 ) d
$$;
revoke all on function private.tracker_inbox_latest(text) from public,anon,authenticated;
grant execute on function private.tracker_inbox_latest(text) to authenticated;

create function private.validate_tracker_review_location(g jsonb, allow_point boolean)
returns void language plpgsql immutable security invoker set search_path='' as $$
declare pts jsonb; pt jsonb; x float8; y float8; px float8; py float8; gap float8;
begin
 if g->>'type'='Point' and allow_point then pts:=jsonb_build_array(g->'coordinates');
 elsif g->>'type'='LineString' and jsonb_array_length(g->'coordinates') between 2 and 5000 then pts:=g->'coordinates';
 else raise exception 'Verify the map location.'; end if;
 for pt in select value from jsonb_array_elements(pts) loop
  if (jsonb_array_length(pt)=2 and jsonb_typeof(pt->0)='number' and jsonb_typeof(pt->1)='number') is not true
   then raise exception 'Invalid location.'; end if;
  x:=(pt->>0)::float8; y:=(pt->>1)::float8;
  if x not between -85.1 and -83.8 or y not between 33.2 and 34.4 then raise exception 'Check the work location.'; end if;
  if px is not null and allow_point then
   gap:=sqrt(((x-px)*92500)^2+((y-py)*111200)^2);
   if gap<0.1 or gap>2000 then raise exception 'Verify the work line and remove repeated points.'; end if;
  end if;
  px:=x;py:=y;
 end loop;
end $$;
revoke all on function private.validate_tracker_review_location(jsonb,boolean) from public,anon,authenticated;
grant execute on function private.validate_tracker_review_location(jsonb,boolean) to authenticated;

-- Every read and save requires an active Tracker admin session, including after sign-out.
create function public.tracker_review_inbox(p_queue text,p_edit jsonb default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 doc jsonb; decisions jsonb; item_id text:=p_edit->>'id'; r jsonb; old_result jsonb;
 c jsonb:=p_edit->'changes'; a jsonb; e jsonb; choice text; v int; result jsonb;
 due date; d date:=(now() at time zone 'America/New_York')::date;
 start_on date; finish_on date; published date; live boolean;
begin
 if not coalesce(private.is_tracker_admin(),false) then raise insufficient_privilege using message='Tracker administrator access required.'; end if;
 if p_queue not in ('discovery','activity') then raise exception 'Invalid queue.'; end if;
 if p_edit is not null and (jsonb_typeof(p_edit) is distinct from 'object' or octet_length(p_edit::text)>1000000)
  then raise exception 'Invalid review payload.'; end if;
 if p_edit is not null then perform pg_advisory_xact_lock(hashtext('tracker.review.'||p_queue)); end if;
 select report into doc from private.tracker_review_reports where queue=p_queue;
 if doc is null then raise exception 'No shared scan available yet.'; end if;
 decisions:=private.tracker_inbox_latest(p_queue);
 if p_edit is not null then
  old_result:=decisions->item_id;
  select value into r from jsonb_array_elements(doc->'items') where value->>'id'=item_id;
  if p_queue='activity' then r:=coalesce(r,old_result); end if;
  v:=coalesce((old_result->>'version')::int,(old_result->>'review_version')::int,0);
  if r is null or (p_edit->>'version')::int is distinct from v or r->>'stale'='true'
    or (p_queue='discovery' and r->>'revision' is distinct from p_edit->>'revision')
    then raise sqlstate 'PT409' using message='This review changed. Refresh the queue before saving.'; end if;
  if p_queue='discovery' then
   choice:=p_edit->>'state';
   if choice is null or choice not in ('duplicate','approved','rejected','deferred') then raise exception 'Choose a decision.'; end if;
   result:=jsonb_build_object('state',choice,'reviewed',now(),'version',v+1,'revision',r->>'revision');
   if choice='duplicate' then
    if (length(btrim(c->>'existing')) between 1 and 250) is not true then raise exception 'Choose the matching project.'; end if;
    result:=result||jsonb_build_object('existing',c->>'existing');
   elsif choice in ('approved','deferred') then
    due:=(c->>'recheck')::date;
    if (due between d+1 and d+30) is not true then raise exception 'Set a recheck in the next 30 days.'; end if;
    result:=result||jsonb_build_object('recheck',due);
    if choice='approved' then
     start_on:=nullif(c->>'start','')::date; finish_on:=nullif(c->>'finish','')::date;
     if (c->'verified'='true'::jsonb and c->>'url' ~ '^https://[a-zA-Z0-9.-]+(:[0-9]+)?(/|$)' and length(c->>'url')<=1800 and length(btrim(c->>'limits')) between 5 and 300
      and c->>'category' in ('Utilities','Sidewalks','Trails & paths','Roads & bridges','Signals & safety','Bikeways','Streetscape','Other')
      and (coalesce(jsonb_array_length(r->'matches'),0)=0 or c->'distinct'='true'::jsonb)
      and (coalesce(r->>'suspended','false')<>'true' or r->>'url'<>c->>'url')
      and (finish_on is null or (finish_on>=d and (start_on is null or finish_on>=start_on)))) is not true
      then raise exception 'Verify the evidence, work limits, duplicates and dates.'; end if;
     perform private.validate_tracker_review_location(c->'geometry',true);
     result:=result||jsonb_build_object('geometry',c->'geometry','url',c->>'url','category',c->>'category',
      'limits',btrim(c->>'limits'),'start',coalesce(start_on::text,''),'finish',coalesce(finish_on::text,''));
    end if;
   end if;
  else
   choice:=c->>'decision'; e:=r->'evidence';
   if choice is null or choice not in ('approved','deferred','rejected','reviewed')
    or (choice='reviewed' and e->>'reviewOnly' is distinct from 'true')
    or (choice='approved' and e->>'reviewOnly'='true') then raise exception 'Invalid activity decision.'; end if;
   if choice in ('deferred','approved') then
    due:=(c->>'recheck_on')::date;
    if (due between d+1 and d+30) is not true then raise exception 'Choose a recheck within 30 days.'; end if;
   end if;
   if choice='approved' then
    a:=c->'activity'; live:=a->>'status'='active'; published:=(a->>'published')::date;
    start_on:=(a->>'start')::date; finish_on:=(a->>'finish')::date;
    if (a->>'status' in ('active','scheduled') and a->'verified'='true'::jsonb
      and a->>'url' ~ '^https://[a-zA-Z0-9.-]+(:[0-9]+)?(/|$)' and length(a->>'url')<=1800 and length(btrim(a->>'limits')) between 5 and 300
      and length(btrim(a->>'excerpt')) between 12 and 500 and jsonb_typeof(a->'part')='number' and (a->>'part')::int>=0
      and jsonb_typeof(a->'from')='number' and jsonb_typeof(a->'to')='number'
      and (a->>'from')::float8>=0 and (a->>'to')::float8>=0 and (a->>'from')::float8<>(a->>'to')::float8
      and finish_on>=d and start_on<=finish_on and start_on<=d+90 and published between d-90 and d
      and (not live or (start_on<=d and published>=d-14 and a->'fieldConfirmed'='true'::jsonb))
      and due=(a->>'recheck')::date and due<=d+(case when live then 7 else 14 end)
      and (nullif(e->>'finish','')::date is null or (e->>'finish')::date>=d or published>(e->>'finish')::date)
      and ((e->>'confidence' in ('Medium','High') and e->'blocked'='false'::jsonb and (not live or e->>'claim'='active'))
       or split_part(split_part(a->>'url','#',1),'?',1)<>split_part(split_part(r->>'source_url','#',1),'?',1))
    ) is not true then raise exception 'Verify the segment, dates and evidence.'; end if;
    perform private.validate_tracker_review_location(a->'geometry',false);
   end if;
   result:=r||jsonb_build_object('decision',choice,'reviewed_at',now(),'review_version',v+1,'activity',a,'recheck_on',due);
  end if;
  insert into private.tracker_review_decisions(queue,item,version,result) values(p_queue,item_id,v+1,result);
  decisions:=decisions||jsonb_build_object(item_id,result);
 end if;
 return jsonb_build_object('report',doc,'decisions',decisions);
end $$;
revoke all on function public.tracker_review_inbox(text,jsonb) from public,anon,authenticated;
grant execute on function public.tracker_review_inbox(text,jsonb) to authenticated;
