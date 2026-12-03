alter table private.tracker_automation_runs
  alter column finished_at drop not null,
  add column project_plan jsonb,
  add column project_results jsonb,
  drop constraint tracker_automation_runs_outcome_check,
  add constraint tracker_automation_runs_outcome_check
    check (outcome in ('succeeded','partial','failed','in_progress')),
  add constraint tracker_automation_runs_progress_check
    check (
      (outcome = 'in_progress' and automation_id = 'daily-project-news-review'
       and finished_at is null and project_plan is not null and project_results is not null)
      or (outcome <> 'in_progress' and finished_at is not null)
    );

create unique index tracker_automation_runs_one_active_review
  on private.tracker_automation_runs (automation_id) where outcome = 'in_progress';

create function private.start_daily_project_review(p_run_at timestamptz)
returns private.tracker_automation_runs
language plpgsql
set search_path = ''
as $function$
declare
  job constant text := 'daily-project-news-review';
  result private.tracker_automation_runs;
  plan jsonb;
begin
  perform pg_advisory_xact_lock(hashtext(job));
  select * into result from private.tracker_automation_runs
  where automation_id=job and (run_at=p_run_at or outcome='in_progress')
  order by (outcome='in_progress') desc limit 1;
  if found then return result; end if;

  select coalesce(jsonb_agg(to_jsonb(item) order by item.position),'[]'::jsonb)
  into plan
  from (
    select p.id as project_id, p.name as project_name, q.requested_at as selected_requested_at,
      row_number() over (
        order by q.requested_at nulls last, s.last_checked_at nulls first, p.id
      ) as position
    from public.projects p
    left join public.project_monitoring_requests q on q.project_id=p.id
    left join private.project_monitoring_state s on s.project_id=p.id
    where p.is_published
    order by q.requested_at nulls last, s.last_checked_at nulls first, p.id
    limit 12
  ) item;

  insert into private.tracker_automation_runs
    (automation_id,run_at,finished_at,outcome,new_items,note,project_plan,project_results)
  values (
    job, p_run_at,
    case when jsonb_array_length(plan)=0 then greatest(clock_timestamp(),p_run_at) end,
    case when jsonb_array_length(plan)=0 then 'succeeded' else 'in_progress' end,
    0, format('Checked 0 of %s projects.',jsonb_array_length(plan)), plan, '{}'::jsonb
  ) returning * into result;
  return result;
end
$function$;

create function private.checkpoint_daily_project_review(
  p_run_at timestamptz, p_project_id text, p_baseline timestamptz, p_source_url text,
  p_error text, p_articles jsonb, p_proposal jsonb
) returns jsonb
language plpgsql
set search_path = ''
as $function$
declare
  job constant text := 'daily-project-news-review';
  run private.tracker_automation_runs;
  plan_item jsonb;
  project public.projects;
  checked_at timestamptz;
  error_text text := nullif(left(btrim(p_error),500),'');
  result text;
  article_ids bigint[] := '{}';
  proposal_id bigint;
  progress jsonb;
  total integer;
  attempted integer;
  checked integer;
  failed integer;
  skipped integer;
  new_count integer;
begin
  select * into strict run from private.tracker_automation_runs
  where automation_id=job and run_at=p_run_at for update;
  if run.project_results ? p_project_id then
    return jsonb_build_object('state','already_recorded','run',to_jsonb(run));
  end if;
  if run.outcome <> 'in_progress' then raise exception 'Daily review is closed'; end if;
  select item into strict plan_item from jsonb_array_elements(run.project_plan) item
  where item->>'project_id'=p_project_id;

  select * into project from public.projects
  where id=p_project_id and is_published for share;
  if not found then
    result := 'skipped';
  elsif project.updated_at is distinct from p_baseline then
    return jsonb_build_object('state','refresh_required','project_id',p_project_id);
  elsif error_text is not null then
    result := 'failed';
  else
    result := 'checked';
    if jsonb_typeof(p_articles) is distinct from 'array' or jsonb_array_length(p_articles)>3 then
      raise exception 'Expected up to three articles';
    end if;

    with inserted as (
      insert into public.project_news_articles
        (project_id,title,url,publisher,published_at,source_query,evidence_excerpt,match_confidence,review_status,dedupe_fingerprint)
      select p_project_id,a.title,a.url,a.publisher,a.published_at,a.source_query,a.evidence_excerpt,a.match_confidence,
        'pending',md5(p_project_id||lower(a.url))
      from jsonb_to_recordset(p_articles) as a(title text,url text,publisher text,published_at timestamptz,
        source_query text,evidence_excerpt text,match_confidence numeric)
      on conflict (dedupe_fingerprint) do nothing returning id
    )
    select coalesce(array_agg(id order by id),'{}'::bigint[]) into article_ids from inserted;

    if p_proposal is not null then
      if jsonb_typeof(p_proposal->'proposed_patch') is distinct from 'object'
         or p_proposal->'proposed_patch'='{}'::jsonb
         or (p_proposal->>'confidence')::numeric is null
         or (p_proposal->>'confidence')::numeric<0.80
         or exists (select 1 from jsonb_object_keys(p_proposal->'proposed_patch') field
           where field not in ('status','project_type','subtypes','dri','residential_units','investment',
                               'description','source_url','source_status','events','metadata')) then
        raise exception 'Invalid daily review patch';
      end if;
      insert into public.project_change_proposals
        (project_id,status,source_title,source_url,source_publisher,source_published_at,source_excerpt,
         analysis_summary,proposed_patch,changed_fields,confidence,baseline_updated_at,dedupe_fingerprint)
      select p_project_id,'pending',p.source_title,p.source_url,p.source_publisher,p.source_published_at,
        p.source_excerpt,p.analysis_summary,p.proposed_patch,array(select jsonb_object_keys(p.proposed_patch)),
        p.confidence,project.updated_at,md5(p_project_id||p.source_url||p.proposed_patch::text)
      from jsonb_to_record(p_proposal) as p(source_title text,source_url text,source_publisher text,
        source_published_at date,source_excerpt text,analysis_summary text,proposed_patch jsonb,confidence numeric)
      on conflict (dedupe_fingerprint) do nothing returning id into proposal_id;
    end if;
  end if;

  checked_at := clock_timestamp();
  if result <> 'skipped' then
    insert into private.project_monitoring_state
      (project_id,last_checked_at,last_result,last_source_url,last_error,updated_at)
    values (
      p_project_id,checked_at,case
        when result='failed' then 'failed'
        when proposal_id is not null and cardinality(article_ids)>0 then 'proposal_and_news_created'
        when proposal_id is not null then 'proposal_created'
        when cardinality(article_ids)>0 then 'news_candidate_created'
        else 'no_new_verified_items' end,
      p_source_url,error_text,checked_at
    ) on conflict (project_id) do update
      set last_checked_at=excluded.last_checked_at,last_result=excluded.last_result,
          last_source_url=excluded.last_source_url,last_error=excluded.last_error,updated_at=excluded.updated_at;

    insert into public.project_news_monitoring_status (project_id,last_checked_at,updated_at)
    values (p_project_id,checked_at,checked_at)
    on conflict (project_id) do update
      set last_checked_at=excluded.last_checked_at,updated_at=excluded.updated_at;
  end if;

  delete from public.project_monitoring_requests
  where project_id=p_project_id and requested_at<=(plan_item->>'selected_requested_at')::timestamptz;

  progress := run.project_results || jsonb_build_object(p_project_id,jsonb_build_object(
    'result',result,'checked_at',checked_at,'news_ids',article_ids,'proposal_id',proposal_id));
  total := jsonb_array_length(run.project_plan);
  select count(*), count(*) filter (where value->>'result'='checked'),
    count(*) filter (where value->>'result'='failed'), count(*) filter (where value->>'result'='skipped'),
    coalesce(sum(jsonb_array_length(value->'news_ids')+(value->>'proposal_id' is not null)::int),0)
  into attempted,checked,failed,skipped,new_count from jsonb_each(progress);

  update private.tracker_automation_runs
  set project_results=progress, new_items=new_count,
    outcome=case when attempted<total then 'in_progress' when failed=0 then 'succeeded'
                 when checked=0 then 'failed' else 'partial' end,
    finished_at=case when attempted=total then greatest(checked_at,run.run_at) end,
    note=format('Checked %s of %s projects.%s%s',checked,total,
      case when failed>0 then format(' %s failed.',failed) else '' end,
      case when skipped>0 then format(' %s no longer published.',skipped) else '' end)
  where automation_id=job and run_at=p_run_at returning * into run;

  return jsonb_build_object('state','recorded','run',to_jsonb(run));
end
$function$;

revoke all on function private.start_daily_project_review(timestamptz)
  from public, anon, authenticated;
revoke all on function private.checkpoint_daily_project_review(timestamptz,text,timestamptz,text,text,jsonb,jsonb)
  from public, anon, authenticated;
grant execute on function private.start_daily_project_review(timestamptz) to service_role;
grant execute on function private.checkpoint_daily_project_review(timestamptz,text,timestamptz,text,text,jsonb,jsonb)
  to service_role;