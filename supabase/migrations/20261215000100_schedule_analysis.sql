-- =============================================================================
-- Phase 6 — Schedule analysis and critical path engine
--   * project_settings: schedule calculation settings (mirroring the P6 options the engine supports)
--   * logic_exceptions: approved exceptions to logic validation findings
--   * schedule_snapshots (+ activities, relationships): frozen schedule versions for comparison
-- The website CPM results are calculated on demand and never overwrite the imported P6 fields.
-- =============================================================================

create type public.cpm_progress_mode as enum ('RETAINED_LOGIC', 'PROGRESS_OVERRIDE');
create type public.cpm_lag_calendar as enum ('PREDECESSOR', 'SUCCESSOR', 'TWENTY_FOUR_HOUR', 'PROJECT_DEFAULT');
create type public.cpm_total_float_mode as enum ('FINISH_FLOAT', 'START_FLOAT', 'SMALLEST');
create type public.cpm_critical_definition as enum ('TOTAL_FLOAT', 'LONGEST_PATH');

alter table public.project_settings
  add column cpm_progress_mode       public.cpm_progress_mode not null default 'RETAINED_LOGIC',
  add column cpm_lag_calendar        public.cpm_lag_calendar not null default 'PREDECESSOR',
  add column cpm_total_float_mode    public.cpm_total_float_mode not null default 'FINISH_FLOAT',
  add column cpm_critical_definition public.cpm_critical_definition not null default 'TOTAL_FLOAT',
  add column cpm_open_ended_critical boolean not null default false,
  add column cpm_must_finish_by      date,
  add column excessive_lag_days      numeric(8, 2) not null default 10,
  add constraint project_settings_excessive_lag_check check (excessive_lag_days >= 0);

comment on column public.project_settings.cpm_progress_mode is 'Scheduling of progressed activities: Retained Logic (remaining work waits for predecessors) or Progress Override.';
comment on column public.project_settings.cpm_lag_calendar is 'Calendar used for relationship lag when the relationship has no lag calendar.';
comment on column public.project_settings.cpm_total_float_mode is 'Total float = Late Finish − Early Finish, Late Start − Early Start, or the smaller of both (working days).';
comment on column public.project_settings.cpm_critical_definition is 'Website critical flag: total float ≤ critical threshold, or the longest (driving) path to the project finish.';
comment on column public.project_settings.cpm_open_ended_critical is 'When true, activities without successors finish at their early finish (zero float); otherwise at the project finish.';
comment on column public.project_settings.cpm_must_finish_by is 'Project must-finish-by date for the backward pass (null = project early finish).';
comment on column public.project_settings.excessive_lag_days is 'Lags whose absolute value exceeds this (working days) are reported as excessive.';
comment on column public.project_settings.critical_float_threshold_days is 'Critical when total float ≤ this many working days (e.g. 0, 5 or 10).';
comment on column public.project_settings.near_critical_float_days is 'Near critical when total float is above the critical threshold and ≤ this many working days.';

-- ---------------------------------------------------------------------------
-- Approved exceptions to logic findings (kept by business key across imports)
-- ---------------------------------------------------------------------------
create table public.logic_exceptions (
  id              uuid primary key default gen_random_uuid(),
  project_id      uuid not null references public.projects (id) on delete cascade,
  rule            text not null,
  activity_code   text not null,
  related_code    text not null default '',
  reason          text not null,
  approved_by     uuid default auth.uid(),
  approved_by_name text,
  approved_at     timestamptz not null default now(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint logic_exceptions_key unique (project_id, rule, activity_code, related_code),
  constraint logic_exceptions_reason_check check (length(btrim(reason)) >= 5)
);
comment on table public.logic_exceptions is 'Logic validation findings approved as exceptions (e.g. the project start milestone has no predecessor by design).';
comment on column public.logic_exceptions.rule is 'Logic rule code, e.g. OPEN_START, NEGATIVE_LAG.';
comment on column public.logic_exceptions.activity_code is 'Activity ID the finding concerns.';
comment on column public.logic_exceptions.related_code is 'Related activity ID (relationship findings), empty otherwise.';
comment on column public.logic_exceptions.reason is 'Justification of the exception.';
comment on column public.logic_exceptions.approved_by is 'User who approved the exception.';
comment on column public.logic_exceptions.approved_by_name is 'Display name of the approver.';
comment on column public.logic_exceptions.approved_at is 'Approval time.';

create trigger logic_exceptions_set_updated_at before update on public.logic_exceptions
  for each row execute function app.set_updated_at();
create trigger logic_exceptions_audit after insert or update or delete on public.logic_exceptions
  for each row execute function app.audit_row();
-- Approving exceptions is a Planning Manager / Project Admin decision.
call app.apply_project_policies('logic_exceptions', 'can_manage_baselines');

-- ---------------------------------------------------------------------------
-- Schedule versions (append-only snapshots of activities and logic)
-- ---------------------------------------------------------------------------
create type public.schedule_snapshot_source as enum ('IMPORT', 'MANUAL');

create table public.schedule_snapshots (
  id              uuid primary key default gen_random_uuid(),
  project_id      uuid not null references public.projects (id) on delete cascade,
  label           text not null,
  data_date       date,
  source          public.schedule_snapshot_source not null,
  import_batch_id uuid,
  created_by      uuid default auth.uid(),
  created_by_name text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint schedule_snapshots_project_id_id_key unique (project_id, id),
  constraint schedule_snapshots_batch_fkey foreign key (project_id, import_batch_id)
    references public.import_batches (project_id, id) on delete set null (import_batch_id)
);
create index schedule_snapshots_project_idx on public.schedule_snapshots (project_id, created_at desc);
comment on table public.schedule_snapshots is 'Frozen version of the current schedule (captured at each schedule import or on request) for version comparison.';
comment on column public.schedule_snapshots.label is 'Version label shown to users.';
comment on column public.schedule_snapshots.data_date is 'Data date of the schedule at capture.';
comment on column public.schedule_snapshots.source is 'IMPORT (captured after a committed import) or MANUAL.';
comment on column public.schedule_snapshots.import_batch_id is 'Import batch that produced this version.';
comment on column public.schedule_snapshots.created_by is 'User who captured the version.';
comment on column public.schedule_snapshots.created_by_name is 'Display name of that user.';

create table public.schedule_snapshot_activities (
  id                 uuid primary key default gen_random_uuid(),
  project_id         uuid not null,
  snapshot_id        uuid not null,
  activity_id        text not null,
  activity_name      text not null,
  wbs_code           text,
  activity_type      public.activity_type not null,
  activity_status    public.activity_status not null,
  calendar_code      text,
  original_duration  numeric(10, 2) not null,
  remaining_duration numeric(10, 2),
  baseline_start     date,
  baseline_finish    date,
  current_start      date,
  current_finish     date,
  actual_start       date,
  actual_finish      date,
  total_float        numeric(10, 2),
  free_float         numeric(10, 2),
  physical_percent_complete numeric(5, 2) not null default 0,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint schedule_snapshot_activities_snapshot_fkey foreign key (project_id, snapshot_id)
    references public.schedule_snapshots (project_id, id) on delete cascade,
  constraint schedule_snapshot_activities_key unique (snapshot_id, activity_id)
);
comment on table public.schedule_snapshot_activities is 'Activities of a schedule version as they were at capture.';
comment on column public.schedule_snapshot_activities.snapshot_id is 'Schedule version.';
comment on column public.schedule_snapshot_activities.calendar_code is 'Calendar code at capture.';

create table public.schedule_snapshot_relationships (
  id                 uuid primary key default gen_random_uuid(),
  project_id         uuid not null,
  snapshot_id        uuid not null,
  predecessor_code   text not null,
  successor_code     text not null,
  relationship_type  public.relationship_type not null,
  lag                numeric(10, 2) not null default 0,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint schedule_snapshot_relationships_snapshot_fkey foreign key (project_id, snapshot_id)
    references public.schedule_snapshots (project_id, id) on delete cascade,
  constraint schedule_snapshot_relationships_key unique (snapshot_id, predecessor_code, successor_code)
);
comment on table public.schedule_snapshot_relationships is 'Relationships of a schedule version as they were at capture.';
comment on column public.schedule_snapshot_relationships.snapshot_id is 'Schedule version.';
comment on column public.schedule_snapshot_relationships.predecessor_code is 'Predecessor Activity ID.';
comment on column public.schedule_snapshot_relationships.successor_code is 'Successor Activity ID.';

create trigger schedule_snapshots_append_only before update on public.schedule_snapshots
  for each row execute function app.reject_history_change();
create trigger schedule_snapshot_activities_append_only before update or delete on public.schedule_snapshot_activities
  for each row execute function app.reject_history_change();
create trigger schedule_snapshot_relationships_append_only before update or delete on public.schedule_snapshot_relationships
  for each row execute function app.reject_history_change();

call app.apply_project_policies('schedule_snapshots', 'can_edit_schedule', false, false);
call app.apply_project_policies('schedule_snapshot_activities', 'can_edit_schedule', false, false);
call app.apply_project_policies('schedule_snapshot_relationships', 'can_edit_schedule', false, false);
