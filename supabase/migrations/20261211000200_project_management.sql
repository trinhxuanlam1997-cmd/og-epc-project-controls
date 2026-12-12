-- =============================================================================
-- 0200 PROJECT MANAGEMENT
-- Calendars, project settings, reporting periods and import batches.
-- =============================================================================

create type public.reporting_period_type as enum ('DAILY', 'WEEKLY', 'MONTHLY');
create type public.reporting_period_status as enum ('OPEN', 'CLOSED');
create type public.import_source as enum ('P6_XER', 'P6_XML', 'EXCEL', 'MANUAL', 'SEED');
create type public.import_target as enum ('CURRENT_SCHEDULE', 'BASELINE', 'PROGRESS', 'MANPOWER', 'MASTER_DATA', 'REGISTER');
create type public.import_status as enum ('PENDING', 'VALIDATING', 'VALIDATED', 'FAILED', 'COMMITTED', 'ROLLED_BACK');

-- ---------------------------------------------------------------------------
-- Calendars
-- ---------------------------------------------------------------------------
create table public.project_calendars (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid not null references public.projects (id) on delete cascade,
  code          text not null,
  name          text not null,
  hours_per_day numeric(4, 2) not null default 8,
  work_week     smallint[] not null default '{1,2,3,4,5,6}',
  is_default    boolean not null default false,
  p6_calendar_id bigint,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint project_calendars_project_code_key unique (project_id, code),
  constraint project_calendars_project_id_id_key unique (project_id, id),
  constraint project_calendars_hours_check check (hours_per_day > 0 and hours_per_day <= 24),
  constraint project_calendars_work_week_check check (
    cardinality(work_week) between 1 and 7 and work_week <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]
  )
);
comment on table public.project_calendars is 'Work calendars (P6 calendars) used by activities and relationship lags.';
comment on column public.project_calendars.work_week is 'Working weekdays, 0 = Sunday … 6 = Saturday.';
comment on column public.project_calendars.is_default is 'Project default calendar (at most one per project).';
comment on column public.project_calendars.p6_calendar_id is 'Primavera P6 clndr_id when imported from P6.';
create unique index project_calendars_one_default_idx on public.project_calendars (project_id) where is_default;
create trigger project_calendars_set_updated_at before update on public.project_calendars
  for each row execute function app.set_updated_at();

create table public.calendar_exceptions (
  id             uuid primary key default gen_random_uuid(),
  calendar_id    uuid not null references public.project_calendars (id) on delete cascade,
  exception_date date not null,
  is_working     boolean not null default false,
  description    text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint calendar_exceptions_calendar_date_key unique (calendar_id, exception_date)
);
comment on table public.calendar_exceptions is 'Holidays / non-working days (is_working = false) or extra working days on a calendar.';
create trigger calendar_exceptions_set_updated_at before update on public.calendar_exceptions
  for each row execute function app.set_updated_at();

-- ---------------------------------------------------------------------------
-- Project settings (1:1 with projects)
-- ---------------------------------------------------------------------------
create table public.project_settings (
  project_id                    uuid primary key references public.projects (id) on delete cascade,
  progress_weighting_basis      text not null default 'BUDGET_MANHOURS',
  reporting_weekday             smallint not null default 5,
  critical_float_threshold_days numeric(8, 2) not null default 0,
  near_critical_float_days      numeric(8, 2) not null default 10,
  sv_warning_floor_percent      numeric(6, 2) not null default -3,
  ppi_good_threshold            numeric(6, 3) not null default 0.98,
  ppi_warning_threshold         numeric(6, 3) not null default 0.90,
  default_calendar_id           uuid,
  active_baseline_id            uuid,
  created_at                    timestamptz not null default now(),
  updated_at                    timestamptz not null default now(),
  constraint project_settings_weighting_check check (progress_weighting_basis in ('BUDGET_MANHOURS', 'BUDGET_COST', 'EQUAL')),
  constraint project_settings_weekday_check check (reporting_weekday between 0 and 6),
  constraint project_settings_float_check check (near_critical_float_days >= critical_float_threshold_days),
  constraint project_settings_ppi_check check (ppi_good_threshold >= ppi_warning_threshold and ppi_warning_threshold > 0),
  constraint project_settings_default_calendar_fkey foreign key (project_id, default_calendar_id)
    references public.project_calendars (project_id, id) on delete set null (default_calendar_id)
);
comment on table public.project_settings is 'Per-project calculation settings and KPI thresholds.';
comment on column public.project_settings.progress_weighting_basis is 'Weighting for progress roll-up: BUDGET_MANHOURS, BUDGET_COST or EQUAL.';
comment on column public.project_settings.reporting_weekday is 'Weekly cut-off weekday, 0 = Sunday … 6 = Saturday (default Friday).';
comment on column public.project_settings.critical_float_threshold_days is 'Activities with total float <= this value are critical.';
comment on column public.project_settings.near_critical_float_days is 'Activities with total float <= this value (and above critical) are near-critical.';
comment on column public.project_settings.sv_warning_floor_percent is 'Schedule variance (pp) at or above which status is warning rather than critical.';
comment on column public.project_settings.active_baseline_id is 'Baseline used for planned progress / variance (FK added in 0500).';
create trigger project_settings_set_updated_at before update on public.project_settings
  for each row execute function app.set_updated_at();

-- ---------------------------------------------------------------------------
-- Reporting periods
-- ---------------------------------------------------------------------------
create table public.reporting_periods (
  id           uuid primary key default gen_random_uuid(),
  project_id   uuid not null references public.projects (id) on delete cascade,
  period_type  public.reporting_period_type not null default 'WEEKLY',
  period_start date not null,
  period_end   date not null,
  label        text not null,
  status       public.reporting_period_status not null default 'OPEN',
  closed_at    timestamptz,
  closed_by    uuid,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint reporting_periods_project_type_end_key unique (project_id, period_type, period_end),
  constraint reporting_periods_project_id_id_key unique (project_id, id),
  constraint reporting_periods_dates_check check (period_end >= period_start),
  constraint reporting_periods_closed_check check ((status = 'CLOSED') = (closed_at is not null))
);
comment on table public.reporting_periods is 'Reporting periods; period_end is the cut-off / data date of the period.';
comment on column public.reporting_periods.period_end is 'Cut-off date (data date) of the period.';
create index reporting_periods_project_end_idx on public.reporting_periods (project_id, period_end desc);
create trigger reporting_periods_set_updated_at before update on public.reporting_periods
  for each row execute function app.set_updated_at();

-- ---------------------------------------------------------------------------
-- Import batches (every import / data load is recorded)
-- ---------------------------------------------------------------------------
create table public.import_batches (
  id                uuid primary key default gen_random_uuid(),
  project_id        uuid not null references public.projects (id) on delete cascade,
  source_type       public.import_source not null,
  target            public.import_target not null,
  file_name         text,
  file_hash         text,
  file_size_bytes   bigint,
  data_date         date,
  status            public.import_status not null default 'PENDING',
  total_rows        integer not null default 0,
  valid_rows        integer not null default 0,
  error_count       integer not null default 0,
  warning_count     integer not null default 0,
  validation_report jsonb,
  notes             text,
  imported_by       uuid default auth.uid(),
  started_at        timestamptz not null default now(),
  completed_at      timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint import_batches_project_id_id_key unique (project_id, id),
  constraint import_batches_counts_check check (
    total_rows >= 0 and valid_rows between 0 and total_rows and error_count >= 0 and warning_count >= 0
  ),
  constraint import_batches_hash_check check (file_hash is null or file_hash ~ '^[0-9a-f]{64}$'),
  constraint import_batches_completed_check check (
    status not in ('COMMITTED', 'FAILED', 'ROLLED_BACK') or completed_at is not null
  ),
  constraint import_batches_committed_no_errors check (status <> 'COMMITTED' or error_count = 0)
);
comment on table public.import_batches is 'Audit record of every data load (P6, Excel, manual, seed): who, when, file, data date, validation result.';
comment on column public.import_batches.file_hash is 'SHA-256 (hex) of the source file; a file can be committed only once per target.';
comment on column public.import_batches.validation_report is 'Row/column level validation issues produced before writing.';
comment on column public.import_batches.status is 'COMMITTED requires error_count = 0 (no partial or invalid data is committed).';
create index import_batches_project_created_idx on public.import_batches (project_id, created_at desc);
create unique index import_batches_committed_file_idx on public.import_batches (project_id, target, file_hash)
  where status = 'COMMITTED' and file_hash is not null;
create trigger import_batches_set_updated_at before update on public.import_batches
  for each row execute function app.set_updated_at();
