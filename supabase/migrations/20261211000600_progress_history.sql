-- =============================================================================
-- 0600 PROGRESS HISTORY
-- progress_updates  : per-activity progress at each data date (append-only).
-- progress_snapshots: aggregated planned/actual progress per period and level.
-- =============================================================================

create type public.snapshot_level as enum ('PROJECT', 'PHASE', 'DISCIPLINE', 'AREA', 'WBS', 'SYSTEM');

-- ---------------------------------------------------------------------------
-- Progress updates (history of each activity, never updated or deleted)
-- ---------------------------------------------------------------------------
create table public.progress_updates (
  id                        uuid primary key default gen_random_uuid(),
  project_id                uuid not null,
  activity_id               uuid not null,
  reporting_period_id       uuid,
  data_date                 date not null,
  revision                  smallint not null default 1,
  activity_status           public.activity_status not null,
  physical_percent_complete numeric(5, 2) not null,
  actual_start              date,
  actual_finish             date,
  remaining_duration        numeric(10, 2),
  import_batch_id           uuid,
  remarks                   text,
  entered_by                uuid default auth.uid(),
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now(),
  constraint progress_updates_activity_fkey foreign key (project_id, activity_id)
    references public.activities (project_id, id) on delete restrict,
  constraint progress_updates_period_fkey foreign key (project_id, reporting_period_id)
    references public.reporting_periods (project_id, id) on delete restrict,
  constraint progress_updates_import_batch_fkey foreign key (project_id, import_batch_id)
    references public.import_batches (project_id, id) on delete restrict,
  constraint progress_updates_activity_date_revision_key unique (activity_id, data_date, revision),
  constraint progress_updates_revision_check check (revision >= 1),
  constraint progress_updates_pct_check check (physical_percent_complete between 0 and 100),
  constraint progress_updates_remaining_check check (remaining_duration is null or remaining_duration >= 0),
  constraint progress_updates_actual_dates_check check (
    (actual_finish is null or actual_start is not null)
    and (actual_finish is null or actual_finish >= actual_start)
    and (actual_start is null or actual_start <= data_date)
    and (actual_finish is null or actual_finish <= data_date)
  ),
  constraint progress_updates_status_dates_check check (
    case activity_status
      when 'NOT_STARTED' then actual_start is null and actual_finish is null
      when 'IN_PROGRESS' then actual_start is not null and actual_finish is null
      when 'COMPLETED'   then actual_start is not null and actual_finish is not null
    end
  )
);
comment on table public.progress_updates is 'Append-only progress history: Data Date, Physical %, Actual Start/Finish and Remaining Duration of each activity per period. Corrections are new revisions.';
comment on column public.progress_updates.activity_id is 'activities.id (uuid) the update belongs to.';
comment on column public.progress_updates.data_date is 'Data date (cut-off) of the update. Actual dates cannot be later than this.';
comment on column public.progress_updates.revision is 'Correction number for the same activity and data date (1 = original entry).';
comment on column public.progress_updates.remaining_duration is 'Remaining duration (working days) at the data date.';
create index progress_updates_project_date_idx on public.progress_updates (project_id, data_date);
create index progress_updates_period_idx on public.progress_updates (project_id, reporting_period_id);

create or replace function app.reject_history_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'HISTORY_IMMUTABLE: % rows are append-only; insert a new revision instead', tg_table_name
    using errcode = '42501';
end;
$$;
comment on function app.reject_history_change() is 'Trigger that makes history tables append-only.';

create trigger progress_updates_append_only before update or delete on public.progress_updates
  for each row execute function app.reject_history_change();

-- Latest revision of each activity per data date.
create view public.v_progress_updates_latest
with (security_invoker = true) as
select distinct on (pu.activity_id, pu.data_date) pu.*
from public.progress_updates pu
order by pu.activity_id, pu.data_date, pu.revision desc;
comment on view public.v_progress_updates_latest is 'Latest revision of each activity progress update per data date.';

-- ---------------------------------------------------------------------------
-- Progress snapshots (aggregates for S-curves / trend reports)
-- ---------------------------------------------------------------------------
create table public.progress_snapshots (
  id                  uuid primary key default gen_random_uuid(),
  project_id          uuid not null,
  reporting_period_id uuid not null,
  data_date           date not null,
  level               public.snapshot_level not null,
  group_key           text not null,
  group_name          text not null,
  baseline_id         uuid,
  planned_percent     numeric(7, 4) not null,
  actual_percent      numeric(7, 4) not null,
  forecast_percent    numeric(7, 4),
  budgeted_manhours   numeric(16, 2) not null default 0,
  earned_manhours     numeric(16, 2) not null default 0,
  import_batch_id     uuid,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint progress_snapshots_period_fkey foreign key (project_id, reporting_period_id)
    references public.reporting_periods (project_id, id) on delete cascade,
  constraint progress_snapshots_baseline_fkey foreign key (project_id, baseline_id)
    references public.schedule_baselines (project_id, id) on delete set null (baseline_id),
  constraint progress_snapshots_import_batch_fkey foreign key (project_id, import_batch_id)
    references public.import_batches (project_id, id) on delete set null (import_batch_id),
  constraint progress_snapshots_period_level_group_key unique (reporting_period_id, level, group_key),
  constraint progress_snapshots_pct_check check (
    planned_percent between 0 and 100
    and actual_percent between 0 and 100
    and (forecast_percent is null or forecast_percent between 0 and 100)
  ),
  constraint progress_snapshots_manhours_check check (
    budgeted_manhours >= 0 and earned_manhours >= 0 and earned_manhours <= budgeted_manhours
  )
);
comment on table public.progress_snapshots is 'Weighted planned / actual / forecast progress per reporting period at project, phase, discipline, area, WBS or system level.';
comment on column public.progress_snapshots.group_key is 'Code of the group (e.g. discipline code); "PROJECT" for project level.';
comment on column public.progress_snapshots.baseline_id is 'Baseline used for planned_percent.';
create index progress_snapshots_project_level_idx on public.progress_snapshots (project_id, level, data_date);
create trigger progress_snapshots_set_updated_at before update on public.progress_snapshots
  for each row execute function app.set_updated_at();
