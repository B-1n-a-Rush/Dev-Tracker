alter table public.infrastructure_construction_dates
  add column start_source_url text check (start_source_url is null or
    (construction_start is not null and char_length(start_source_url) <= 2000 and start_source_url ~* '^https?://[^[:space:]]+$')),
  add column finish_source_url text check (finish_source_url is null or
    (construction_finish is not null and char_length(finish_source_url) <= 2000 and finish_source_url ~* '^https?://[^[:space:]]+$'));

create function public.publish_infrastructure_source_dates(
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
    raise check_violation using message = 'This finding has no matching project schedule to publish.';
  end if;

  if p_updated_at is null then
    insert into public.infrastructure_construction_dates (
      infrastructure_id, project_name, construction_start, start_certainty, construction_finish, finish_certainty,
      source_url, agency_start, agency_finish, start_source_url, finish_source_url
    ) values (
      finding.infrastructure_id, proposed.project_name, proposed.construction_start, proposed.start_certainty,
      proposed.construction_finish, proposed.finish_certainty, finding.source_url, proposed.agency_start,
      proposed.agency_finish, proposed.start_source_url, proposed.finish_source_url
    ) on conflict (infrastructure_id) do nothing returning * into saved;
  else
    update public.infrastructure_construction_dates
    set (project_name, construction_start, start_certainty, construction_finish, finish_certainty,
      source_url, agency_start, agency_finish, start_source_url, finish_source_url) = (
      proposed.project_name, proposed.construction_start, proposed.start_certainty, proposed.construction_finish,
      proposed.finish_certainty, finding.source_url, proposed.agency_start, proposed.agency_finish,
      proposed.start_source_url, proposed.finish_source_url
    ) where infrastructure_id = finding.infrastructure_id and updated_at = p_updated_at
    returning * into saved;
  end if;
  if not found then
    raise sqlstate 'PT409' using message = 'The profile dates changed. The latest dates are shown here for review before publishing again.';
  end if;

  return jsonb_build_object('finding', to_jsonb(finding), 'schedule', to_jsonb(saved));
end;
$$;

revoke all on function public.publish_infrastructure_source_dates(text, integer, text, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.publish_infrastructure_source_dates(text, integer, text, jsonb, timestamptz) to authenticated;
