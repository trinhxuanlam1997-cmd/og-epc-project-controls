-- =============================================================================
-- Phase 4 — Progress calculation engine
--   * progress_weighting_configs: approved weighting method per project (versioned, immutable once approved)
--   * progress_weights: manual weights (activity / phase / WBS / discipline / area / system)
--   * progress_snapshots: link to the weighting configuration used for each saved calculation
-- No progress is calculated without an APPROVED configuration (the engine never assumes a method).
-- =============================================================================

create type public.weighting_status as enum ('DRAFT', 'APPROVED', 'SUPERSEDED');
create type public.activity_weight_method as enum ('BUDGET_MANHOURS', 'EQUAL', 'MANUAL');
create type public.weight_group_dimension as enum ('NONE', 'PHASE', 'WBS', 'DISCIPLINE', 'AREA', 'SYSTEM');
create type public.group_weight_method as enum ('DERIVED', 'MANUAL');
create type public.actual_progress_basis as enum ('PHYSICAL', 'DURATION');
create type public.planned_progress_method as enum ('LINEAR_CALENDAR_DAYS', 'LINEAR_WORKING_DAYS');
create type public.planned_dates_source as enum ('ACTIVE_BASELINE', 'ACTIVITY_BL_DATES');
create type public.weight_level as enum ('ACTIVITY', 'PHASE', 'WBS', 'DISCIPLINE', 'AREA', 'SYSTEM');

comment on type public.activity_weight_method is 'Raw weight of an activity: budgeted manhours, equal (1 each) or a manually entered %.';
comment on type public.weight_group_dimension is 'Optional top-down level whose weights split the project 100 % before activity weights apply within each group.';

create table public.progress_weighting_configs (
  id                      uuid primary key default gen_random_uuid(),
  project_id              uuid not null references public.projects (id) on delete cascade,
  version                 integer not null,
  name                    text not null,
  description             text,
  status                  public.weighting_status not null default 'DRAFT',
  activity_weight_method  public.activity_weight_method not null,
  group_dimension         public.weight_group_dimension not null default 'NONE',
  group_wbs_level         integer,
  group_weight_method     public.group_weight_method not null default 'DERIVED',
  actual_progress_basis   public.actual_progress_basis not null,
  planned_progress_method public.planned_progress_method not null,
  planned_dates_source    public.planned_dates_source not null,
  approved_by             uuid,
  approved_by_name        text,
  approved_at             timestamptz,
  created_by              uuid default auth.uid(),
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  constraint progress_weighting_configs_project_id_id_key unique (project_id, id),
  constraint progress_weighting_configs_version_key unique (project_id, version),
  constraint progress_weighting_configs_version_check check (version >= 1),
  constraint progress_weighting_configs_wbs_level_check check (
    (group_dimension = 'WBS') = (group_wbs_level is not null) and (group_wbs_level is null or group_wbs_level between 1 and 20)
  ),
  constraint progress_weighting_configs_group_method_check check (group_dimension <> 'NONE' or group_weight_method = 'DERIVED'),
  constraint progress_weighting_configs_approved_check check ((status = 'DRAFT') = (approved_at is null))
);
create unique index progress_weighting_configs_one_approved on public.progress_weighting_configs (project_id) where status = 'APPROVED';

comment on table public.progress_weighting_configs is
  'Weighting method of a project, versioned. Only an APPROVED configuration is used for progress calculation; approved versions are immutable (only superseded).';
comment on column public.progress_weighting_configs.version is 'Version number within the project.';
comment on column public.progress_weighting_configs.status is 'DRAFT (editable) → APPROVED (in use, immutable) → SUPERSEDED (replaced by a newer approval).';
comment on column public.progress_weighting_configs.activity_weight_method is 'How the raw weight of each activity is obtained.';
comment on column public.progress_weighting_configs.group_dimension is 'Top-down grouping level (NONE = activity weights across the whole project).';
comment on column public.progress_weighting_configs.group_wbs_level is 'WBS level used as group when group_dimension = WBS (1 = first level below the project root).';
comment on column public.progress_weighting_configs.group_weight_method is 'DERIVED = group weight is the sum of its activity weights; MANUAL = entered group % (must total 100).';
comment on column public.progress_weighting_configs.actual_progress_basis is 'Activity Actual % = Physical % Complete or Duration % Complete.';
comment on column public.progress_weighting_configs.planned_progress_method is 'Planned % distribution between baseline start and finish.';
comment on column public.progress_weighting_configs.planned_dates_source is 'Baseline dates for Planned %: the active baseline or the BL Start / BL Finish columns of the activities.';
comment on column public.progress_weighting_configs.approved_by is 'User who approved the configuration.';
comment on column public.progress_weighting_configs.approved_by_name is 'Display name of the approver at approval time.';
comment on column public.progress_weighting_configs.approved_at is 'Approval time (set for APPROVED and SUPERSEDED).';

create trigger progress_weighting_configs_set_updated_at before update on public.progress_weighting_configs
  for each row execute function app.set_updated_at();

-- Approved configurations are immutable; approval needs Project Admin or Planning Manager.
create or replace function app.protect_weighting_config()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'DRAFT' then
      raise exception 'WEIGHTING_LOCKED: approved weighting configuration % cannot be deleted', old.id;
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' and old.status <> 'DRAFT' then
    if not (old.status = 'APPROVED' and new.status = 'SUPERSEDED'
            and (to_jsonb(new) - 'status' - 'updated_at') = (to_jsonb(old) - 'status' - 'updated_at')) then
      raise exception 'WEIGHTING_LOCKED: approved weighting configuration % can only be superseded', old.id;
    end if;
    return new;
  end if;
  if new.status <> 'DRAFT' and auth.uid() is not null and not app.can_manage_baselines(new.project_id) then
    raise exception 'PERMISSION_DENIED: only a Project Admin or Planning Manager can approve a weighting configuration'
      using errcode = '42501';
  end if;
  if new.status = 'APPROVED' and (tg_op = 'INSERT' or old.status = 'DRAFT') then
    new.approved_at := coalesce(new.approved_at, now());
    new.approved_by := coalesce(new.approved_by, auth.uid());
  end if;
  return new;
end;
$$;
create trigger progress_weighting_configs_protect before insert or update or delete on public.progress_weighting_configs
  for each row execute function app.protect_weighting_config();

-- ---------------------------------------------------------------------------
create table public.progress_weights (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects (id) on delete cascade,
  config_id   uuid not null,
  level       public.weight_level not null,
  ref_key     text not null,
  weight      numeric(9, 4) not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint progress_weights_config_fkey foreign key (project_id, config_id)
    references public.progress_weighting_configs (project_id, id) on delete cascade,
  constraint progress_weights_key unique (config_id, level, ref_key),
  constraint progress_weights_range_check check (weight >= 0 and weight <= 100)
);
create index progress_weights_project_idx on public.progress_weights (project_id);

comment on table public.progress_weights is
  'Manually entered weights (%) of a weighting configuration. Group weights total 100 % of the project; activity weights total 100 % within their group.';
comment on column public.progress_weights.config_id is 'Weighting configuration the weight belongs to.';
comment on column public.progress_weights.level is 'Level the weight applies to.';
comment on column public.progress_weights.ref_key is 'Referenced record: activity / WBS / discipline / area / system id, or the phase name.';
comment on column public.progress_weights.weight is 'Weight in percent (0–100).';

create trigger progress_weights_set_updated_at before update on public.progress_weights
  for each row execute function app.set_updated_at();

create or replace function app.protect_weights()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_config uuid := case when tg_op = 'DELETE' then old.config_id else new.config_id end;
  v_status public.weighting_status;
begin
  select status into v_status from public.progress_weighting_configs where id = v_config;
  if v_status is not null and v_status <> 'DRAFT' then
    raise exception 'WEIGHTING_LOCKED: weights of an approved configuration cannot be changed';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
create trigger progress_weights_protect before insert or update or delete on public.progress_weights
  for each row execute function app.protect_weights();

-- ---------------------------------------------------------------------------
-- Saved calculations: which configuration and who calculated.
-- ---------------------------------------------------------------------------
alter table public.progress_snapshots
  add column weighting_config_id uuid,
  add column total_weight        numeric(18, 6),
  add column calculated_by       uuid,
  add column calculated_at       timestamptz,
  add constraint progress_snapshots_weighting_fkey foreign key (project_id, weighting_config_id)
    references public.progress_weighting_configs (project_id, id) on delete restrict;

comment on column public.progress_snapshots.weighting_config_id is 'Approved weighting configuration used for the calculation (null for imported / seeded snapshots).';
comment on column public.progress_snapshots.total_weight is 'Sum of the effective weights of the group (fraction of the project, 0–1).';
comment on column public.progress_snapshots.calculated_by is 'User who saved the calculation.';
comment on column public.progress_snapshots.calculated_at is 'Time the calculation was saved.';

-- ---------------------------------------------------------------------------
-- Audit + RLS
-- ---------------------------------------------------------------------------
create trigger progress_weighting_configs_audit after insert or update or delete on public.progress_weighting_configs
  for each row execute function app.audit_row();
create trigger progress_weights_audit after insert or update or delete on public.progress_weights
  for each row execute function app.audit_row();

call app.apply_project_policies('progress_weighting_configs', 'can_edit_schedule');
call app.apply_project_policies('progress_weights', 'can_edit_schedule');
