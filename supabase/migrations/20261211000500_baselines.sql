-- =============================================================================
-- 0500 BASELINES
-- Multiple baselines per project (Original / Approved / Revised / Recovery),
-- each a versioned, immutable-once-locked snapshot of activity dates.
-- Importing a current schedule never touches these tables.
-- =============================================================================

create type public.baseline_type as enum ('ORIGINAL', 'APPROVED', 'REVISED', 'RECOVERY');
create type public.baseline_status as enum ('DRAFT', 'APPROVED', 'SUPERSEDED');

create table public.schedule_baselines (
  id                     uuid primary key default gen_random_uuid(),
  project_id             uuid not null references public.projects (id) on delete cascade,
  baseline_type          public.baseline_type not null,
  version                integer not null,
  name                   text not null,
  description            text,
  data_date              date not null,
  status                 public.baseline_status not null default 'DRAFT',
  is_locked              boolean not null default false,
  approved_by            uuid,
  approved_at            timestamptz,
  locked_at              timestamptz,
  source_import_batch_id uuid,
  created_by             uuid default auth.uid(),
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  constraint schedule_baselines_type_version_key unique (project_id, baseline_type, version),
  constraint schedule_baselines_project_id_id_key unique (project_id, id),
  constraint schedule_baselines_version_check check (version >= 1),
  constraint schedule_baselines_approved_check check (status = 'DRAFT' or approved_at is not null),
  constraint schedule_baselines_locked_check check (is_locked = (locked_at is not null)),
  constraint schedule_baselines_import_batch_fkey foreign key (project_id, source_import_batch_id)
    references public.import_batches (project_id, id) on delete set null (source_import_batch_id)
);
comment on table public.schedule_baselines is 'Baseline header. A new baseline (or new version) is always a new row; locked baselines are immutable.';
comment on column public.schedule_baselines.baseline_type is 'ORIGINAL, APPROVED, REVISED or RECOVERY.';
comment on column public.schedule_baselines.version is 'Version within the baseline type (1, 2, …).';
comment on column public.schedule_baselines.data_date is 'Data date of the schedule the baseline was taken from.';
comment on column public.schedule_baselines.is_locked is 'Locked baselines (and their activities) cannot be modified or deleted.';
create trigger schedule_baselines_set_updated_at before update on public.schedule_baselines
  for each row execute function app.set_updated_at();

-- Locked baseline: only status may change (e.g. APPROVED -> SUPERSEDED); no delete.
create or replace function app.protect_locked_baseline()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.is_locked then
      raise exception 'BASELINE_LOCKED: baseline % v% is locked and cannot be deleted', old.baseline_type, old.version
        using errcode = '42501';
    end if;
    return old;
  end if;

  if old.is_locked and (
    new.is_locked is distinct from old.is_locked
    or new.project_id is distinct from old.project_id
    or new.baseline_type is distinct from old.baseline_type
    or new.version is distinct from old.version
    or new.name is distinct from old.name
    or new.data_date is distinct from old.data_date
    or new.approved_at is distinct from old.approved_at
    or new.locked_at is distinct from old.locked_at
  ) then
    raise exception 'BASELINE_LOCKED: baseline % v% is locked; only its status can change', old.baseline_type, old.version
      using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger schedule_baselines_protect_locked before update or delete on public.schedule_baselines
  for each row execute function app.protect_locked_baseline();

-- ---------------------------------------------------------------------------
-- Baseline activities (snapshot rows)
-- ---------------------------------------------------------------------------
create table public.baseline_activities (
  id                        uuid primary key default gen_random_uuid(),
  project_id                uuid not null,
  baseline_id               uuid not null,
  activity_ref_id           uuid,
  activity_id               text not null,
  activity_name             text not null,
  wbs_code                  text,
  activity_type             public.activity_type not null default 'TASK_DEPENDENT',
  original_duration         numeric(10, 2) not null default 0,
  planned_start             date not null,
  planned_finish            date not null,
  total_float               numeric(10, 2),
  budgeted_manhours         numeric(14, 2) not null default 0,
  physical_percent_complete numeric(5, 2) not null default 0,
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now(),
  constraint baseline_activities_baseline_fkey foreign key (project_id, baseline_id)
    references public.schedule_baselines (project_id, id) on delete cascade,
  constraint baseline_activities_activity_fkey foreign key (project_id, activity_ref_id)
    references public.activities (project_id, id) on delete set null (activity_ref_id),
  constraint baseline_activities_baseline_activity_key unique (baseline_id, activity_id),
  constraint baseline_activities_dates_check check (planned_finish >= planned_start),
  constraint baseline_activities_pct_check check (physical_percent_complete between 0 and 100),
  constraint baseline_activities_values_check check (original_duration >= 0 and budgeted_manhours >= 0)
);
comment on table public.baseline_activities is 'Frozen copy of each activity in a baseline (dates, duration, weight). Never overwritten by schedule updates.';
comment on column public.baseline_activities.activity_ref_id is 'Link to the current activity row, if it still exists.';
comment on column public.baseline_activities.activity_id is 'Activity ID as it was in the baseline.';
create index baseline_activities_activity_ref_idx on public.baseline_activities (project_id, activity_ref_id);
create trigger baseline_activities_set_updated_at before update on public.baseline_activities
  for each row execute function app.set_updated_at();

create or replace function app.protect_locked_baseline_activities()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_baseline_id uuid := coalesce(new.baseline_id, old.baseline_id);
begin
  if exists (select 1 from public.schedule_baselines b where b.id = v_baseline_id and b.is_locked) then
    -- allow cascaded clean-up only when the current activity is removed (activity_ref_id -> NULL)
    if tg_op = 'UPDATE' and new.activity_ref_id is null and old.activity_ref_id is not null
       and (to_jsonb(new) - 'activity_ref_id' - 'updated_at') = (to_jsonb(old) - 'activity_ref_id' - 'updated_at') then
      return new;
    end if;
    raise exception 'BASELINE_LOCKED: activities of a locked baseline cannot be changed'
      using errcode = '42501';
  end if;
  return coalesce(new, old);
end;
$$;

create trigger baseline_activities_protect_locked before insert or update or delete on public.baseline_activities
  for each row execute function app.protect_locked_baseline_activities();

-- Active baseline used for planned progress.
alter table public.project_settings
  add constraint project_settings_active_baseline_fkey foreign key (project_id, active_baseline_id)
    references public.schedule_baselines (project_id, id) on delete set null (active_baseline_id);
