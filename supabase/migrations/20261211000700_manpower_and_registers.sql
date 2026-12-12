-- =============================================================================
-- 0700 MANPOWER AND REGISTERS
-- Manpower updates, constraint register, risk register, milestone register.
-- =============================================================================

create type public.manpower_category as enum ('DIRECT', 'INDIRECT');
create type public.constraint_category as enum (
  'ENGINEERING', 'MATERIAL', 'PERMIT', 'WORKFRONT', 'VENDOR_DATA', 'MANPOWER', 'EQUIPMENT', 'OTHER'
);
create type public.constraint_status as enum ('OPEN', 'IN_PROGRESS', 'CLOSED', 'CANCELLED');
create type public.priority_level as enum ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');
create type public.risk_status as enum ('OPEN', 'MITIGATING', 'CLOSED', 'OCCURRED');
create type public.risk_response as enum ('AVOID', 'MITIGATE', 'TRANSFER', 'ACCEPT');
create type public.milestone_type as enum ('CONTRACTUAL', 'KEY', 'INTERNAL');

-- ---------------------------------------------------------------------------
-- Manpower updates
-- ---------------------------------------------------------------------------
create table public.manpower_updates (
  id                  uuid primary key default gen_random_uuid(),
  project_id          uuid not null references public.projects (id) on delete cascade,
  report_date         date not null,
  reporting_period_id uuid,
  discipline_id       uuid,
  area_id             uuid,
  subcontractor_id    uuid,
  category            public.manpower_category not null default 'DIRECT',
  planned_headcount   integer not null default 0,
  actual_headcount    integer not null default 0,
  actual_manhours     numeric(12, 2),
  import_batch_id     uuid,
  remarks             text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint manpower_updates_period_fkey foreign key (project_id, reporting_period_id)
    references public.reporting_periods (project_id, id) on delete set null (reporting_period_id),
  constraint manpower_updates_discipline_fkey foreign key (project_id, discipline_id)
    references public.disciplines (project_id, id) on delete restrict,
  constraint manpower_updates_area_fkey foreign key (project_id, area_id)
    references public.areas (project_id, id) on delete restrict,
  constraint manpower_updates_subcontractor_fkey foreign key (project_id, subcontractor_id)
    references public.subcontractors (project_id, id) on delete restrict,
  constraint manpower_updates_import_batch_fkey foreign key (project_id, import_batch_id)
    references public.import_batches (project_id, id) on delete set null (import_batch_id),
  constraint manpower_updates_values_check check (
    planned_headcount >= 0 and actual_headcount >= 0 and (actual_manhours is null or actual_manhours >= 0)
  ),
  constraint manpower_updates_unique_key unique nulls not distinct
    (project_id, report_date, discipline_id, area_id, subcontractor_id, category)
);
comment on table public.manpower_updates is 'Planned vs actual headcount per report date, discipline, area, subcontractor and category (direct / indirect).';
comment on column public.manpower_updates.report_date is 'Date the headcount applies to (daily) or the period cut-off (weekly).';
create index manpower_updates_project_date_idx on public.manpower_updates (project_id, report_date);
create trigger manpower_updates_set_updated_at before update on public.manpower_updates
  for each row execute function app.set_updated_at();

-- ---------------------------------------------------------------------------
-- Constraint register
-- ---------------------------------------------------------------------------
create table public.constraints (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid not null references public.projects (id) on delete cascade,
  code          text not null,
  title         text not null,
  description   text,
  category      public.constraint_category not null,
  status        public.constraint_status not null default 'OPEN',
  priority      public.priority_level not null default 'MEDIUM',
  activity_id   uuid,
  discipline_id uuid,
  area_id       uuid,
  owner         text,
  raised_date   date not null,
  required_date date not null,
  closed_date   date,
  resolution    text,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint constraints_project_code_key unique (project_id, code),
  constraint constraints_activity_fkey foreign key (project_id, activity_id)
    references public.activities (project_id, id) on delete set null (activity_id),
  constraint constraints_discipline_fkey foreign key (project_id, discipline_id)
    references public.disciplines (project_id, id) on delete set null (discipline_id),
  constraint constraints_area_fkey foreign key (project_id, area_id)
    references public.areas (project_id, id) on delete set null (area_id),
  constraint constraints_dates_check check (
    required_date >= raised_date and (closed_date is null or closed_date >= raised_date)
  ),
  constraint constraints_closed_check check (
    (status in ('CLOSED', 'CANCELLED')) = (closed_date is not null)
  )
);
comment on table public.constraints is 'Constraint register: items that prevent work from starting / progressing, with owner and required date.';
comment on column public.constraints.required_date is 'Date by which the constraint must be removed.';
comment on column public.constraints.closed_date is 'Set when status is CLOSED or CANCELLED (and only then).';
create index constraints_project_status_idx on public.constraints (project_id, status);
create index constraints_activity_idx on public.constraints (project_id, activity_id);
create trigger constraints_set_updated_at before update on public.constraints
  for each row execute function app.set_updated_at();

-- ---------------------------------------------------------------------------
-- Risk register
-- ---------------------------------------------------------------------------
create table public.risks (
  id                   uuid primary key default gen_random_uuid(),
  project_id           uuid not null references public.projects (id) on delete cascade,
  code                 text not null,
  title                text not null,
  description          text,
  category             text,
  cause                text,
  effect               text,
  probability          smallint not null,
  impact               smallint not null,
  risk_score           smallint generated always as (probability * impact) stored,
  status               public.risk_status not null default 'OPEN',
  response_strategy    public.risk_response,
  mitigation_plan      text,
  owner                text,
  activity_id          uuid,
  discipline_id        uuid,
  area_id              uuid,
  identified_date      date not null,
  target_date          date,
  closed_date          date,
  schedule_impact_days numeric(8, 2),
  cost_impact          numeric(16, 2),
  created_by           uuid default auth.uid(),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint risks_project_code_key unique (project_id, code),
  constraint risks_activity_fkey foreign key (project_id, activity_id)
    references public.activities (project_id, id) on delete set null (activity_id),
  constraint risks_discipline_fkey foreign key (project_id, discipline_id)
    references public.disciplines (project_id, id) on delete set null (discipline_id),
  constraint risks_area_fkey foreign key (project_id, area_id)
    references public.areas (project_id, id) on delete set null (area_id),
  constraint risks_probability_check check (probability between 1 and 5),
  constraint risks_impact_check check (impact between 1 and 5),
  constraint risks_dates_check check (
    (target_date is null or target_date >= identified_date)
    and (closed_date is null or closed_date >= identified_date)
  ),
  constraint risks_closed_check check ((status = 'CLOSED') = (closed_date is not null)),
  constraint risks_impacts_check check (
    (schedule_impact_days is null or schedule_impact_days >= 0) and (cost_impact is null or cost_impact >= 0)
  )
);
comment on table public.risks is 'Schedule risk register with 5x5 probability / impact scoring.';
comment on column public.risks.risk_score is 'probability x impact (1–25), generated.';
comment on column public.risks.schedule_impact_days is 'Estimated schedule impact if the risk occurs (calendar days).';
create index risks_project_status_idx on public.risks (project_id, status);
create trigger risks_set_updated_at before update on public.risks
  for each row execute function app.set_updated_at();

-- ---------------------------------------------------------------------------
-- Milestone register
-- ---------------------------------------------------------------------------
create table public.milestones (
  id             uuid primary key default gen_random_uuid(),
  project_id     uuid not null references public.projects (id) on delete cascade,
  code           text not null,
  name           text not null,
  description    text,
  phase          public.project_phase,
  milestone_type public.milestone_type not null default 'KEY',
  activity_id    uuid,
  baseline_date  date not null,
  forecast_date  date,
  actual_date    date,
  weight_percent numeric(5, 2),
  sort_order     integer not null default 0,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint milestones_project_code_key unique (project_id, code),
  constraint milestones_activity_fkey foreign key (project_id, activity_id)
    references public.activities (project_id, id) on delete set null (activity_id),
  constraint milestones_weight_check check (weight_percent is null or weight_percent between 0 and 100)
);
comment on table public.milestones is 'Contractual / key / internal milestones, optionally linked to the P6 milestone activity.';
comment on column public.milestones.forecast_date is 'Current forecast date while not achieved.';
comment on column public.milestones.actual_date is 'Achieved date (NULL while open).';
create index milestones_project_baseline_idx on public.milestones (project_id, baseline_date);
create trigger milestones_set_updated_at before update on public.milestones
  for each row execute function app.set_updated_at();
