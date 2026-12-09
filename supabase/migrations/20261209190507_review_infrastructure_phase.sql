alter table public.infrastructure_construction_dates
  drop constraint infrastructure_construction_dates_check,
  add column reviewed_phase text,
  add column phase_source_url text,
  add constraint infrastructure_review_has_fields check (
    construction_start is not null or construction_finish is not null or reviewed_phase is not null
  ),
  add constraint infrastructure_review_phase_source check (
    (reviewed_phase is null and phase_source_url is null)
    or (reviewed_phase is not null and char_length(btrim(reviewed_phase)) between 1 and 400
      and phase_source_url is not null and char_length(phase_source_url) <= 2000
      and phase_source_url ~ '^https://[^[:space:]]+$')
  );

comment on column public.infrastructure_construction_dates.reviewed_phase is
  'Agency wording independently accepted by an administrator through Infrastructure Review.';

create or replace function public.publish_infrastructure_source_dates(
  p_id text, p_version integer, p_note text, p_schedule jsonb, p_updated_at timestamptz
)
returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  finding public.infrastructure_source_findings;
  proposed public.infrastructure_construction_dates;
  saved public.infrastructure_construction_dates;
begin
  update public.infrastructure_source_findings
  set decision = 'verified_update', review_note = p_note
  where id = p_id and review_version = p_version
  returning * into finding;
  if not found then
    raise sqlstate 'PT409' using message = 'This finding changed. Refresh findings and review the latest decision.';
  end if;

  proposed := jsonb_populate_record(null::public.infrastructure_construction_dates, p_schedule);
  if finding.infrastructure_id is null or finding.kind in ('missing', 'reverted')
    or proposed.infrastructure_id is distinct from finding.infrastructure_id then
    raise check_violation using message = 'This finding has no matching infrastructure record to publish.';
  end if;

  if p_updated_at is null then
    insert into public.infrastructure_construction_dates (
      infrastructure_id, project_name, construction_start, start_certainty, construction_finish, finish_certainty,
      source_url, agency_start, agency_finish, start_source_url, finish_source_url, reviewed_phase, phase_source_url
    ) values (
      finding.infrastructure_id, proposed.project_name, proposed.construction_start, proposed.start_certainty,
      proposed.construction_finish, proposed.finish_certainty, finding.source_url, proposed.agency_start,
      proposed.agency_finish, proposed.start_source_url, proposed.finish_source_url, proposed.reviewed_phase,
      proposed.phase_source_url
    ) on conflict (infrastructure_id) do nothing returning * into saved;
  else
    update public.infrastructure_construction_dates as current_record
    set project_name = proposed.project_name,
      construction_start = proposed.construction_start,
      start_certainty = proposed.start_certainty,
      construction_finish = proposed.construction_finish,
      finish_certainty = proposed.finish_certainty,
      source_url = finding.source_url,
      agency_start = proposed.agency_start,
      agency_finish = proposed.agency_finish,
      start_source_url = proposed.start_source_url,
      finish_source_url = proposed.finish_source_url,
      reviewed_phase = coalesce(proposed.reviewed_phase, current_record.reviewed_phase),
      phase_source_url = case when proposed.reviewed_phase is null then current_record.phase_source_url
        else proposed.phase_source_url end
    where current_record.infrastructure_id = finding.infrastructure_id and current_record.updated_at = p_updated_at
    returning * into saved;
  end if;
  if not found then
    raise sqlstate 'PT409' using message = 'The reviewed project fields changed. Refresh findings before publishing again.';
  end if;

  return jsonb_build_object('finding', to_jsonb(finding), 'schedule', to_jsonb(saved));
end;
$$;

