-- =============================================================================
-- Phase 8 – Automated project reporting
--   * daily_site_records : daily HSE and site information (DRAFT → CONFIRMED)
--   * equipment_daily    : daily equipment on site (counted once the day is confirmed)
--   * project_reports    : generated report revisions, frozen content,
--                          Prepared → Reviewed → Approved workflow
--   * project_settings.report_logo : project logo printed on the reports
-- =============================================================================

create type public.site_record_status as enum ('DRAFT', 'CONFIRMED');
create type public.report_type as enum ('DAILY', 'WEEKLY', 'MONTHLY');
create type public.report_status as enum ('DRAFT', 'REVIEWED', 'APPROVED', 'REJECTED');

-- ---------------------------------------------------------------------------
-- Role helpers
-- ---------------------------------------------------------------------------
create or replace function app.can_review_reports(p_project_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select app.has_project_role(p_project_id, array['PROJECT_ADMIN', 'PLANNING_MANAGER']::public.project_role[]);
$$;
comment on function app.can_review_reports(uuid) is 'Review of project reports: Project Admin or Planning Manager.';
grant execute on function app.can_review_reports(uuid) to authenticated;

create or replace function app.can_approve_reports(p_project_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select app.has_project_role(p_project_id, array['PROJECT_ADMIN', 'PROJECT_MANAGER', 'PROJECT_DIRECTOR']::public.project_role[]);
$$;
comment on function app.can_approve_reports(uuid) is 'Approval (issue) of project reports: Project Admin, Project Manager or Project Director.';
grant execute on function app.can_approve_reports(uuid) to authenticated;

create or replace function app.can_view_unissued_reports(p_project_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select app.is_project_member(p_project_id) and not app.has_project_role(p_project_id, array['CLIENT']::public.project_role[]);
$$;
comment on function app.can_view_unissued_reports(uuid) is 'Members other than the Client may see draft / reviewed / rejected report revisions.';
grant execute on function app.can_view_unissued_reports(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Project logo for the reports
-- ---------------------------------------------------------------------------
alter table public.project_settings add column report_logo text;
alter table public.project_settings add constraint project_settings_report_logo_check
  check (report_logo is null or (report_logo ~ '^data:image/(png|jpeg);base64,[A-Za-z0-9+/=]+$' and length(report_logo) <= 400000));
comment on column public.project_settings.report_logo is 'Project logo printed on the reports (PNG / JPEG data URL, at most about 290 KB).';

-- ---------------------------------------------------------------------------
-- Daily site records (HSE + site information)
-- ---------------------------------------------------------------------------
create table public.daily_site_records (
  id                  uuid primary key default gen_random_uuid(),
  project_id          uuid not null references public.projects (id) on delete cascade,
  report_date         date not null,
  weather             text,
  manhours_worked     numeric(12, 1) not null default 0,
  lti_count           integer not null default 0,
  recordable_count    integer not null default 0,
  first_aid_count     integer not null default 0,
  near_miss_count     integer not null default 0,
  hse_observations    integer not null default 0,
  toolbox_talks       integer not null default 0,
  permits_issued      integer not null default 0,
  hse_remarks         text,
  site_remarks        text,
  status              public.site_record_status not null default 'DRAFT',
  confirmed_by        uuid,
  confirmed_by_name   text,
  confirmed_at        timestamptz,
  created_by          uuid default auth.uid(),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint daily_site_records_project_id_id_key unique (project_id, id),
  constraint daily_site_records_date_key unique (project_id, report_date),
  constraint daily_site_records_counts_check check (
    manhours_worked >= 0 and lti_count >= 0 and recordable_count >= 0 and first_aid_count >= 0 and near_miss_count >= 0
    and hse_observations >= 0 and toolbox_talks >= 0 and permits_issued >= 0),
  constraint daily_site_records_recordable_check check (recordable_count >= lti_count),
  constraint daily_site_records_confirmed_check check ((status = 'CONFIRMED') = (confirmed_at is not null))
);
comment on table public.daily_site_records is 'Daily site record per project and date: weather, manhours worked and HSE statistics. Only CONFIRMED records are used by the reports.';
comment on column public.daily_site_records.report_date is 'Calendar day of the record.';
comment on column public.daily_site_records.weather is 'Weather condition of the day (free text).';
comment on column public.daily_site_records.manhours_worked is 'Manhours worked on site during the day (all personnel).';
comment on column public.daily_site_records.lti_count is 'Lost time injuries of the day.';
comment on column public.daily_site_records.recordable_count is 'Total recordable injuries of the day (LTI + restricted work + medical treatment); includes the LTI.';
comment on column public.daily_site_records.first_aid_count is 'First aid cases of the day.';
comment on column public.daily_site_records.near_miss_count is 'Near misses reported during the day.';
comment on column public.daily_site_records.hse_observations is 'HSE observations / cards raised during the day.';
comment on column public.daily_site_records.toolbox_talks is 'Toolbox talks held during the day.';
comment on column public.daily_site_records.permits_issued is 'Work permits issued during the day.';
comment on column public.daily_site_records.hse_remarks is 'HSE remarks (incidents, stop-work, campaigns).';
comment on column public.daily_site_records.site_remarks is 'General site remarks of the day.';
comment on column public.daily_site_records.status is 'DRAFT while being entered; CONFIRMED once checked (then locked: reopen needed to change).';
comment on column public.daily_site_records.confirmed_by is 'auth.users id of the user who confirmed the record.';
comment on column public.daily_site_records.confirmed_by_name is 'Display name of the user who confirmed the record.';
comment on column public.daily_site_records.confirmed_at is 'When the record was confirmed.';
comment on column public.daily_site_records.created_by is 'auth.users id of the creator.';

-- ---------------------------------------------------------------------------
-- Daily equipment
-- ---------------------------------------------------------------------------
create table public.equipment_daily (
  id                  uuid primary key default gen_random_uuid(),
  project_id          uuid not null references public.projects (id) on delete cascade,
  report_date         date not null,
  equipment_type      text not null,
  description         text,
  subcontractor_id    uuid,
  planned_count       integer not null default 0,
  on_site_count       integer not null default 0,
  working_count       integer not null default 0,
  breakdown_count     integer not null default 0,
  working_hours       numeric(10, 1),
  remarks             text,
  created_by          uuid default auth.uid(),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint equipment_daily_project_id_id_key unique (project_id, id),
  constraint equipment_daily_subcontractor_fkey foreign key (project_id, subcontractor_id)
    references public.subcontractors (project_id, id) on delete restrict,
  constraint equipment_daily_type_not_blank check (btrim(equipment_type) <> ''),
  constraint equipment_daily_counts_check check (
    planned_count >= 0 and on_site_count >= 0 and working_count >= 0 and breakdown_count >= 0
    and working_count + breakdown_count <= on_site_count and (working_hours is null or working_hours >= 0))
);
create unique index equipment_daily_key on public.equipment_daily
  (project_id, report_date, lower(equipment_type), coalesce(subcontractor_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index equipment_daily_date_idx on public.equipment_daily (project_id, report_date);
comment on table public.equipment_daily is 'Construction equipment per day, type and contractor. Used by the reports when the daily site record of the day is CONFIRMED.';
comment on column public.equipment_daily.report_date is 'Calendar day.';
comment on column public.equipment_daily.equipment_type is 'Equipment type (e.g. Mobile crane 50 t, Excavator, Welding machine).';
comment on column public.equipment_daily.description is 'Optional description / capacity.';
comment on column public.equipment_daily.subcontractor_id is 'Contractor providing the equipment (optional).';
comment on column public.equipment_daily.planned_count is 'Units planned on site for the day.';
comment on column public.equipment_daily.on_site_count is 'Units mobilised on site.';
comment on column public.equipment_daily.working_count is 'Units working during the day.';
comment on column public.equipment_daily.breakdown_count is 'Units under breakdown / repair (idle = on site − working − breakdown).';
comment on column public.equipment_daily.working_hours is 'Total working hours of the units of this line.';
comment on column public.equipment_daily.remarks is 'Remarks.';
comment on column public.equipment_daily.created_by is 'auth.users id of the creator.';

-- Confirmed days are locked: changes need the record to be reopened (Planning Manager / Admin).
create or replace function app.protect_daily_site_record()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.status = 'CONFIRMED' then
      raise exception 'SITE_RECORD_LOCKED: a confirmed daily site record cannot be deleted' using errcode = '42501';
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' and old.status = 'CONFIRMED' then
    if new.status = 'DRAFT' then
      if auth.uid() is not null and not app.can_manage_baselines(new.project_id) then
        raise exception 'PERMISSION_DENIED: only the Planning Manager or Project Admin can reopen a confirmed daily site record' using errcode = '42501';
      end if;
      new.confirmed_by := null;
      new.confirmed_by_name := null;
      new.confirmed_at := null;
      return new;
    end if;
    raise exception 'SITE_RECORD_LOCKED: the daily site record of % is confirmed; reopen it first', old.report_date using errcode = '42501';
  end if;
  if new.status = 'CONFIRMED' and (tg_op = 'INSERT' or old.status = 'DRAFT') then
    new.confirmed_at := coalesce(new.confirmed_at, now());
    new.confirmed_by := coalesce(auth.uid(), new.confirmed_by);
  end if;
  return new;
end;
$$;
create trigger daily_site_records_protect before insert or update or delete on public.daily_site_records
  for each row execute function app.protect_daily_site_record();

create or replace function app.protect_equipment_daily()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_row public.equipment_daily;
begin
  v_row := case when tg_op = 'DELETE' then old else new end;
  if exists (select 1 from public.daily_site_records r
             where r.project_id = v_row.project_id and r.report_date = v_row.report_date and r.status = 'CONFIRMED')
     or (tg_op = 'UPDATE' and exists (select 1 from public.daily_site_records r
             where r.project_id = old.project_id and r.report_date = old.report_date and r.status = 'CONFIRMED')) then
    raise exception 'SITE_RECORD_LOCKED: the daily site record of % is confirmed; reopen it to change the equipment', v_row.report_date using errcode = '42501';
  end if;
  return v_row;
end;
$$;
create trigger equipment_daily_protect before insert or update or delete on public.equipment_daily
  for each row execute function app.protect_equipment_daily();

-- ---------------------------------------------------------------------------
-- Report revisions
-- ---------------------------------------------------------------------------
create table public.project_reports (
  id                  uuid primary key default gen_random_uuid(),
  project_id          uuid not null references public.projects (id) on delete cascade,
  report_type         public.report_type not null,
  period_start        date not null,
  period_end          date not null,
  data_date           date not null,
  discipline_id       uuid,
  area_id             uuid,
  subcontractor_id    uuid,
  scope_key           text generated always as (
                        coalesce(discipline_id::text, '*') || '/' || coalesce(area_id::text, '*') || '/' || coalesce(subcontractor_id::text, '*')) stored,
  scope_label         text not null default 'All disciplines / areas / contractors',
  revision            integer not null default 0,
  title               text not null,
  status              public.report_status not null default 'DRAFT',
  content             jsonb not null,
  preparer_comments   text,
  prepared_by         uuid default auth.uid(),
  prepared_by_name    text not null,
  prepared_at         timestamptz not null default now(),
  reviewed_by         uuid,
  reviewed_by_name    text,
  reviewed_at         timestamptz,
  review_comments     text,
  approved_by         uuid,
  approved_by_name    text,
  approved_at         timestamptz,
  approval_comments   text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint project_reports_project_id_id_key unique (project_id, id),
  constraint project_reports_revision_key unique (project_id, report_type, period_end, scope_key, revision),
  constraint project_reports_discipline_fkey foreign key (project_id, discipline_id) references public.disciplines (project_id, id) on delete restrict,
  constraint project_reports_area_fkey foreign key (project_id, area_id) references public.areas (project_id, id) on delete restrict,
  constraint project_reports_subcontractor_fkey foreign key (project_id, subcontractor_id) references public.subcontractors (project_id, id) on delete restrict,
  constraint project_reports_period_check check (period_end >= period_start and period_end <= data_date),
  constraint project_reports_reviewed_check check ((status in ('REVIEWED', 'APPROVED')) <= (reviewed_at is not null)),
  constraint project_reports_approved_check check ((status = 'APPROVED') = (approved_at is not null))
);
create index project_reports_lookup_idx on public.project_reports (project_id, report_type, period_end desc);
comment on table public.project_reports is 'Generated report revisions. The content is frozen when the revision is generated (immutable); the workflow is DRAFT → REVIEWED → APPROVED (issued), or REJECTED. Clients only see approved revisions.';
comment on column public.project_reports.report_type is 'DAILY, WEEKLY or MONTHLY.';
comment on column public.project_reports.period_start is 'First day of the reporting period.';
comment on column public.project_reports.period_end is 'Last day of the reporting period (not after the data date).';
comment on column public.project_reports.data_date is 'Schedule / progress data date (cut-off) used by the report.';
comment on column public.project_reports.discipline_id is 'Discipline filter of the report (null = all).';
comment on column public.project_reports.area_id is 'Area filter of the report, including its sub-areas (null = all).';
comment on column public.project_reports.subcontractor_id is 'Contractor filter of the report (null = all).';
comment on column public.project_reports.scope_key is 'Generated key of the filter combination (revisions are numbered per type, period end and scope).';
comment on column public.project_reports.scope_label is 'Readable description of the filters.';
comment on column public.project_reports.revision is 'Revision number (0, 1, 2…) assigned when the revision is generated.';
comment on column public.project_reports.title is 'Report title.';
comment on column public.project_reports.status is 'DRAFT (prepared), REVIEWED, APPROVED (issued) or REJECTED.';
comment on column public.project_reports.content is 'Frozen report content (figures, tables and narrative) built from confirmed data at generation time.';
comment on column public.project_reports.preparer_comments is 'Comments of the preparer (Planner remarks).';
comment on column public.project_reports.prepared_by is 'auth.users id of the preparer.';
comment on column public.project_reports.prepared_by_name is 'Display name of the preparer (Prepared By).';
comment on column public.project_reports.prepared_at is 'When the revision was generated.';
comment on column public.project_reports.reviewed_by is 'auth.users id of the reviewer.';
comment on column public.project_reports.reviewed_by_name is 'Display name of the reviewer (Reviewed By).';
comment on column public.project_reports.reviewed_at is 'When the revision was reviewed.';
comment on column public.project_reports.review_comments is 'Reviewer comments (required when rejecting).';
comment on column public.project_reports.approved_by is 'auth.users id of the approver.';
comment on column public.project_reports.approved_by_name is 'Display name of the approver (Approved By).';
comment on column public.project_reports.approved_at is 'When the revision was approved (issued).';
comment on column public.project_reports.approval_comments is 'Approver comments (required when rejecting).';

-- Revision numbering, immutable content and the review / approval workflow.
create or replace function app.protect_project_report()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'DRAFT' and auth.uid() is not null then
      raise exception 'REPORT_WORKFLOW: a new report revision starts as DRAFT' using errcode = '23514';
    end if;
    if auth.uid() is not null then
      new.prepared_by := auth.uid();
      new.prepared_at := now();
    end if;
    perform pg_advisory_xact_lock(hashtext(new.project_id::text || new.report_type::text || new.period_end::text || coalesce(new.discipline_id::text, '*') || coalesce(new.area_id::text, '*') || coalesce(new.subcontractor_id::text, '*')));
    select coalesce(max(r.revision) + 1, 0) into new.revision
    from public.project_reports r
    where r.project_id = new.project_id and r.report_type = new.report_type and r.period_end = new.period_end
      and r.discipline_id is not distinct from new.discipline_id and r.area_id is not distinct from new.area_id
      and r.subcontractor_id is not distinct from new.subcontractor_id;
    return new;
  end if;

  if new.content is distinct from old.content or new.report_type <> old.report_type or new.period_start <> old.period_start
     or new.period_end <> old.period_end or new.data_date <> old.data_date or new.revision <> old.revision
     or new.discipline_id is distinct from old.discipline_id or new.area_id is distinct from old.area_id
     or new.subcontractor_id is distinct from old.subcontractor_id or new.title <> old.title
     or new.prepared_by is distinct from old.prepared_by or new.prepared_by_name <> old.prepared_by_name
     or new.prepared_at <> old.prepared_at or new.preparer_comments is distinct from old.preparer_comments then
    raise exception 'REPORT_IMMUTABLE: the content of a report revision cannot be changed; generate a new revision' using errcode = '42501';
  end if;
  if old.status in ('APPROVED', 'REJECTED') then
    raise exception 'REPORT_IMMUTABLE: report revision % is %', old.revision, old.status using errcode = '42501';
  end if;
  if new.status = old.status then
    raise exception 'REPORT_WORKFLOW: no status change' using errcode = '23514';
  end if;
  if auth.uid() is null then
    return new;
  end if;

  if old.status = 'DRAFT' and new.status in ('REVIEWED', 'REJECTED') then
    if not app.can_review_reports(new.project_id) then
      raise exception 'PERMISSION_DENIED: only the Planning Manager or Project Admin can review a report' using errcode = '42501';
    end if;
    if auth.uid() = old.prepared_by then
      raise exception 'REPORT_WORKFLOW: the preparer cannot review their own report' using errcode = '42501';
    end if;
    if new.status = 'REJECTED' and btrim(coalesce(new.review_comments, '')) = '' then
      raise exception 'REPORT_WORKFLOW: a comment is required to reject a report' using errcode = '23514';
    end if;
    new.reviewed_by := auth.uid();
    new.reviewed_at := now();
  elsif old.status = 'REVIEWED' and new.status in ('APPROVED', 'REJECTED') then
    if not app.can_approve_reports(new.project_id) then
      raise exception 'PERMISSION_DENIED: only the Project Manager, Project Director or Project Admin can approve a report' using errcode = '42501';
    end if;
    if auth.uid() = old.prepared_by or auth.uid() = old.reviewed_by then
      raise exception 'REPORT_WORKFLOW: the approver must be different from the preparer and the reviewer' using errcode = '42501';
    end if;
    if new.status = 'REJECTED' and btrim(coalesce(new.approval_comments, '')) = '' then
      raise exception 'REPORT_WORKFLOW: a comment is required to reject a report' using errcode = '23514';
    end if;
    if new.reviewed_by is distinct from old.reviewed_by or new.reviewed_at is distinct from old.reviewed_at then
      raise exception 'REPORT_IMMUTABLE: the review signature cannot be changed' using errcode = '42501';
    end if;
    if new.status = 'APPROVED' then
      new.approved_by := auth.uid();
      new.approved_at := now();
    end if;
  else
    raise exception 'REPORT_WORKFLOW: transition % → % is not allowed', old.status, new.status using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger project_reports_protect before insert or update on public.project_reports
  for each row execute function app.protect_project_report();

-- ---------------------------------------------------------------------------
-- updated_at + audit
-- ---------------------------------------------------------------------------
create trigger daily_site_records_set_updated_at before update on public.daily_site_records for each row execute function app.set_updated_at();
create trigger equipment_daily_set_updated_at before update on public.equipment_daily for each row execute function app.set_updated_at();
create trigger project_reports_set_updated_at before update on public.project_reports for each row execute function app.set_updated_at();

create trigger daily_site_records_audit after insert or update or delete on public.daily_site_records for each row execute function app.audit_row();
create trigger equipment_daily_audit after insert or update or delete on public.equipment_daily for each row execute function app.audit_row();
create trigger project_reports_audit after insert or update on public.project_reports for each row execute function app.audit_row();

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
call app.apply_project_policies('daily_site_records', 'can_manage_controls');
call app.apply_project_policies('equipment_daily', 'can_manage_controls');

alter table public.project_reports enable row level security;
create policy project_reports_select on public.project_reports for select to authenticated
  using (status = 'APPROVED' and app.is_project_member(project_id) or app.can_view_unissued_reports(project_id));
create policy project_reports_insert on public.project_reports for insert to authenticated
  with check (app.can_manage_controls(project_id));
create policy project_reports_update on public.project_reports for update to authenticated
  using (app.can_review_reports(project_id) or app.can_approve_reports(project_id))
  with check (app.can_review_reports(project_id) or app.can_approve_reports(project_id));
-- No delete policy: report revisions are kept as history.
