-- =============================================================================
-- 0400 ACTIVITIES AND RELATIONSHIPS
-- Current schedule activities (P6 TASK) and logic (P6 TASKPRED).
-- One row per relationship — never a delimited text list.
-- =============================================================================

create type public.activity_status as enum ('NOT_STARTED', 'IN_PROGRESS', 'COMPLETED');
create type public.activity_type as enum (
  'TASK_DEPENDENT',
  'RESOURCE_DEPENDENT',
  'LEVEL_OF_EFFORT',
  'START_MILESTONE',
  'FINISH_MILESTONE',
  'WBS_SUMMARY'
);
create type public.relationship_type as enum ('FS', 'SS', 'FF', 'SF');

-- ---------------------------------------------------------------------------
-- Activities
-- ---------------------------------------------------------------------------
create table public.activities (
  id                          uuid primary key default gen_random_uuid(),
  project_id                  uuid not null references public.projects (id) on delete cascade,
  wbs_id                      uuid not null,
  activity_id                 text not null,
  activity_name               text not null,
  activity_status             public.activity_status not null default 'NOT_STARTED',
  activity_type               public.activity_type not null default 'TASK_DEPENDENT',
  phase                       public.project_phase,
  discipline_id               uuid,
  calendar_id                 uuid,
  original_duration           numeric(10, 2) not null default 0,
  actual_duration             numeric(10, 2),
  remaining_duration          numeric(10, 2),
  baseline_start              date,
  baseline_finish             date,
  current_start               date,
  current_finish              date,
  actual_start                date,
  actual_finish               date,
  early_start                 date,
  early_finish                date,
  late_start                  date,
  late_finish                 date,
  total_float                 numeric(10, 2),
  free_float                  numeric(10, 2),
  physical_percent_complete   numeric(5, 2) not null default 0,
  duration_percent_complete   numeric(5, 2) not null default 0,
  critical_flag_p6            boolean not null default false,
  budgeted_manhours           numeric(14, 2) not null default 0,
  responsible_contractor_id   uuid,
  area_id                     uuid,
  system_id                   uuid,
  p6_task_id                  bigint,
  source_import_batch_id      uuid,
  created_at                  timestamptz not null default now(),
  updated_at                  timestamptz not null default now(),

  constraint activities_project_activity_id_key unique (project_id, activity_id),
  constraint activities_project_id_id_key unique (project_id, id),
  constraint activities_activity_id_not_blank check (btrim(activity_id) <> ''),

  constraint activities_wbs_fkey foreign key (project_id, wbs_id)
    references public.wbs (project_id, id) on delete restrict,
  constraint activities_discipline_fkey foreign key (project_id, discipline_id)
    references public.disciplines (project_id, id) on delete set null (discipline_id),
  constraint activities_calendar_fkey foreign key (project_id, calendar_id)
    references public.project_calendars (project_id, id) on delete set null (calendar_id),
  constraint activities_contractor_fkey foreign key (project_id, responsible_contractor_id)
    references public.subcontractors (project_id, id) on delete set null (responsible_contractor_id),
  constraint activities_area_fkey foreign key (project_id, area_id)
    references public.areas (project_id, id) on delete set null (area_id),
  constraint activities_system_fkey foreign key (project_id, system_id)
    references public.systems (project_id, id) on delete set null (system_id),
  constraint activities_import_batch_fkey foreign key (project_id, source_import_batch_id)
    references public.import_batches (project_id, id) on delete set null (source_import_batch_id),

  -- INVALID_PERCENTAGE
  constraint activities_physical_pct_check check (physical_percent_complete between 0 and 100),
  constraint activities_duration_pct_check check (duration_percent_complete between 0 and 100),
  -- durations
  constraint activities_durations_check check (
    original_duration >= 0
    and (actual_duration is null or actual_duration >= 0)
    and (remaining_duration is null or remaining_duration >= 0)
    and budgeted_manhours >= 0
  ),
  -- INVALID_ACTIVITY_DATES
  constraint activities_baseline_dates_check check (baseline_finish is null or baseline_start is null or baseline_finish >= baseline_start),
  constraint activities_current_dates_check check (current_finish is null or current_start is null or current_finish >= current_start),
  constraint activities_early_dates_check check (early_finish is null or early_start is null or early_finish >= early_start),
  constraint activities_late_dates_check check (late_finish is null or late_start is null or late_finish >= late_start),
  constraint activities_actual_dates_check check (
    (actual_finish is null or actual_start is not null)
    and (actual_finish is null or actual_finish >= actual_start)
  ),
  -- status consistent with actual dates (P6 semantics)
  constraint activities_status_dates_check check (
    case activity_status
      when 'NOT_STARTED' then actual_start is null and actual_finish is null
      when 'IN_PROGRESS' then actual_start is not null and actual_finish is null
      when 'COMPLETED'   then actual_start is not null and actual_finish is not null
    end
  ),
  -- milestones have zero duration
  constraint activities_milestone_duration_check check (
    activity_type not in ('START_MILESTONE', 'FINISH_MILESTONE') or original_duration = 0
  )
);
comment on table public.activities is 'Current schedule activities. Baseline dates are a copy from the active baseline; baselines themselves live in schedule_baselines / baseline_activities.';
comment on column public.activities.id is 'Surrogate key (uuid).';
comment on column public.activities.activity_id is 'Activity ID (P6 task_code). Unique within the project.';
comment on column public.activities.wbs_id is 'Owning WBS node (mandatory — no activity without WBS).';
comment on column public.activities.activity_status is 'NOT_STARTED / IN_PROGRESS / COMPLETED; must be consistent with actual dates.';
comment on column public.activities.activity_type is 'P6 activity type; milestones must have zero original duration.';
comment on column public.activities.original_duration is 'Original duration in working days of the activity calendar.';
comment on column public.activities.actual_duration is 'Actual duration in working days.';
comment on column public.activities.remaining_duration is 'Remaining duration in working days at the data date.';
comment on column public.activities.baseline_start is 'Start in the active baseline (copied from baseline_activities).';
comment on column public.activities.baseline_finish is 'Finish in the active baseline (copied from baseline_activities).';
comment on column public.activities.current_start is 'Current schedule start (actual if started, otherwise forecast).';
comment on column public.activities.current_finish is 'Current schedule finish (actual if completed, otherwise forecast).';
comment on column public.activities.total_float is 'Total float in working days (P6 total_float_hr_cnt / hours per day).';
comment on column public.activities.free_float is 'Free float in working days.';
comment on column public.activities.physical_percent_complete is 'Physical % complete, 0–100.';
comment on column public.activities.duration_percent_complete is 'Duration % complete, 0–100.';
comment on column public.activities.critical_flag_p6 is 'Critical flag as calculated by Primavera P6.';
comment on column public.activities.budgeted_manhours is 'Budgeted man-hours used as progress weight.';
comment on column public.activities.responsible_contractor_id is 'Responsible contractor / subcontractor (subcontractors.id).';
comment on column public.activities.p6_task_id is 'Primavera P6 task_id when imported from P6.';
comment on column public.activities.source_import_batch_id is 'Import batch that last wrote this row.';

create index activities_wbs_idx on public.activities (project_id, wbs_id);
create index activities_discipline_idx on public.activities (project_id, discipline_id);
create index activities_area_idx on public.activities (project_id, area_id);
create index activities_system_idx on public.activities (project_id, system_id);
create index activities_status_idx on public.activities (project_id, activity_status);
create index activities_total_float_idx on public.activities (project_id, total_float);
create unique index activities_project_p6_task_idx on public.activities (project_id, p6_task_id) where p6_task_id is not null;

create trigger activities_set_updated_at before update on public.activities
  for each row execute function app.set_updated_at();

-- ---------------------------------------------------------------------------
-- Activity relationships
-- ---------------------------------------------------------------------------
create table public.activity_relationships (
  id                      uuid primary key default gen_random_uuid(),
  project_id              uuid not null references public.projects (id) on delete cascade,
  predecessor_activity_id uuid not null,
  successor_activity_id   uuid not null,
  relationship_type       public.relationship_type not null default 'FS',
  lag                     numeric(10, 2) not null default 0,
  lag_calendar_id         uuid,
  source_import_batch_id  uuid,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  constraint activity_relationships_pred_fkey foreign key (project_id, predecessor_activity_id)
    references public.activities (project_id, id) on delete cascade,
  constraint activity_relationships_succ_fkey foreign key (project_id, successor_activity_id)
    references public.activities (project_id, id) on delete cascade,
  constraint activity_relationships_lag_calendar_fkey foreign key (project_id, lag_calendar_id)
    references public.project_calendars (project_id, id) on delete set null (lag_calendar_id),
  constraint activity_relationships_import_batch_fkey foreign key (project_id, source_import_batch_id)
    references public.import_batches (project_id, id) on delete set null (source_import_batch_id),
  -- DUPLICATE_RELATIONSHIP: one link per predecessor/successor pair (as in P6)
  constraint activity_relationships_pair_key unique (project_id, predecessor_activity_id, successor_activity_id),
  constraint activity_relationships_not_self check (predecessor_activity_id <> successor_activity_id)
);
comment on table public.activity_relationships is 'Schedule logic: one row per predecessor → successor link (FS/SS/FF/SF with lag). Activities may have many predecessors and successors.';
comment on column public.activity_relationships.predecessor_activity_id is 'activities.id of the predecessor (same project).';
comment on column public.activity_relationships.successor_activity_id is 'activities.id of the successor (same project).';
comment on column public.activity_relationships.relationship_type is 'FS, SS, FF or SF.';
comment on column public.activity_relationships.lag is 'Lag in working days (negative = lead).';
comment on column public.activity_relationships.lag_calendar_id is 'Calendar used to count the lag (NULL = predecessor calendar).';
create index activity_relationships_succ_idx on public.activity_relationships (project_id, successor_activity_id);

create trigger activity_relationships_set_updated_at before update on public.activity_relationships
  for each row execute function app.set_updated_at();

-- CIRCULAR_RELATIONSHIP: reject a link if the successor already reaches the predecessor.
-- Bulk loaders may set `app.defer_cycle_check = on` for the transaction and must then call
-- app.check_schedule_integrity() before commit.
create or replace function app.prevent_relationship_cycle()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if coalesce(current_setting('app.defer_cycle_check', true), '') = 'on' then
    return new;
  end if;

  if exists (
    with recursive reachable as (
      select r.successor_activity_id as activity_id
      from public.activity_relationships r
      where r.project_id = new.project_id
        and r.predecessor_activity_id = new.successor_activity_id
        and r.id <> new.id
      union
      select r.successor_activity_id
      from public.activity_relationships r
      join reachable x on r.predecessor_activity_id = x.activity_id
      where r.project_id = new.project_id
        and r.id <> new.id
    )
    select 1 from reachable where activity_id = new.predecessor_activity_id
  ) then
    raise exception 'CIRCULAR_RELATIONSHIP: link % -> % would create a loop in the schedule logic',
      new.predecessor_activity_id, new.successor_activity_id
      using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger activity_relationships_prevent_cycle
  before insert or update of predecessor_activity_id, successor_activity_id on public.activity_relationships
  for each row execute function app.prevent_relationship_cycle();
