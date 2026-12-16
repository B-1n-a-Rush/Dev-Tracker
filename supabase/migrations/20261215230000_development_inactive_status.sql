-- Keep the original proposals and their history. A withdrawn application or a
-- stalled project is classified as postponed pending new evidence.
begin;
alter table public.projects drop constraint projects_status_check;
alter table public.projects add constraint projects_status_check
  check (status in ('Planning', 'Construction', 'Complete', 'Postponed', 'Canceled'));

-- Restrict to the exact five published revisions reviewed on December 15.
-- If a record has since been revised, leave that revision for a fresh review.
with reviewed(id, previous_update, source_wording, units, stage) as (
  values
    ('regional-5', '2026-12-07 14:49:48.724242+00'::timestamptz, 'Original 1,600-unit Ironside proposal reported cancelled', 1600, 'Canceled'),
    ('regional-80', '2026-10-01 02:49:17.689472+00'::timestamptz, 'Cancelled', 139, 'Canceled'),
    ('regional-107', '2026-12-10 15:08:31.606481+00'::timestamptz, 'Planning; SLUP 25-04 and RZ 25-05 applications withdrawn in February 2026', 225, 'Postponed'),
    ('regional-9', '2026-10-01 02:49:17.689472+00'::timestamptz, 'Stalled', 314, 'Postponed'),
    ('regional-3', '2026-11-23 18:46:41.393576+00'::timestamptz, 'Planning/Stalled', 465, 'Postponed')
)
update public.projects p
set status = r.stage,
    color = case r.stage when 'Canceled' then '#687481' else '#a77515' end,
    updated_at = now()
from reviewed r
where p.id = r.id and p.updated_at = r.previous_update
  and p.is_published and p.status = 'Planning'
  and p.source_status = r.source_wording and p.residential_units = r.units;
commit;
