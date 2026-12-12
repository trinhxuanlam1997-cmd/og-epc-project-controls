-- =============================================================================
-- Phase 7 — Construction management
--   * construction_quantities + quantity_progress: planned / actual quantities per activity
--   * workfront_checks: readiness conditions per activity
--   * manpower_updates: required headcount and overtime
--   * constraints: target clearance date + impacted activities (many)
--   * recovery_actions: recovery plan with approval by the Project Manager / Admin
-- Every record is linked to an activity (and therefore to its WBS).
-- =============================================================================

create type public.quantity_uom as enum ('DI', 'INCH_DIA', 'TON', 'METER', 'LOT', 'NOS', 'M3', 'WELD');
comment on type public.quantity_uom is 'Units of measure: DI (diameter-inch), Inch Dia, Ton, Meter, Lot, Nos, m3, Weld.';

create table public.construction_quantities (
  id                    uuid primary key default gen_random_uuid(),
  project_id            uuid not null references public.projects (id) on delete cascade,
  activity_id           uuid not null,
  code                  text not null,
  description           text not null,
  uom                   public.quantity_uom not null,
  planned_quantity      numeric(14, 3) not null,
  norm_manhours_per_unit numeric(10, 3),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint construction_quantities_project_id_id_key unique (project_id, id),
  constraint construction_quantities_code_key unique (project_id, code),
  constraint construction_quantities_activity_fkey foreign key (project_id, activity_id)
    references public.activities (project_id, id) on delete restrict,
  constraint construction_quantities_planned_check check (planned_quantity > 0),
  constraint construction_quantities_norm_check check (norm_manhours_per_unit is null or norm_manhours_per_unit > 0)
);
create index construction_quantities_activity_idx on public.construction_quantities (activity_id);
comment on table public.construction_quantities is 'Quantity items of construction activities (e.g. piping DI, steel tons). Discipline, area and WBS come from the activity.';
comment on column public.construction_quantities.activity_id is 'Activity the quantity belongs to.';
comment on column public.construction_quantities.code is 'Quantity item code, unique in the project.';
comment on column public.construction_quantities.description is 'Description of the quantity item.';
comment on column public.construction_quantities.uom is 'Unit of measure.';
comment on column public.construction_quantities.planned_quantity is 'Planned (budget) quantity.';
comment on column public.construction_quantities.norm_manhours_per_unit is 'Planned norm: manhours per unit (for productivity factor and earned manhours).';

create table public.quantity_progress (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid not null,
  quantity_id   uuid not null,
  report_date   date not null,
  quantity      numeric(14, 3) not null,
  manhours      numeric(12, 2),
  remarks       text,
  entered_by    uuid default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint quantity_progress_quantity_fkey foreign key (project_id, quantity_id)
    references public.construction_quantities (project_id, id) on delete cascade,
  constraint quantity_progress_day_key unique (quantity_id, report_date),
  constraint quantity_progress_values_check check (quantity >= 0 and (manhours is null or manhours >= 0))
);
create index quantity_progress_project_date_idx on public.quantity_progress (project_id, report_date);
comment on table public.quantity_progress is 'Quantity installed per report date (daily or weekly record) with the manhours spent.';
comment on column public.quantity_progress.quantity_id is 'Quantity item.';
comment on column public.quantity_progress.report_date is 'Date of the work (one record per item and date).';
comment on column public.quantity_progress.quantity is 'Quantity installed on that date (not cumulative).';
comment on column public.quantity_progress.manhours is 'Direct manhours spent on that quantity.';
comment on column public.quantity_progress.remarks is 'Free-text remarks.';
comment on column public.quantity_progress.entered_by is 'User who entered the record.';

-- ---------------------------------------------------------------------------
create type public.workfront_condition as enum ('IFC_DRAWING', 'MATERIAL', 'WORK_PERMIT', 'SCAFFOLDING', 'EQUIPMENT', 'HSE_CLEARANCE', 'ACCESS', 'INTERFACE');
create type public.readiness_status as enum ('READY', 'NOT_READY', 'NOT_APPLICABLE');
comment on type public.workfront_condition is 'IFC drawing, material availability, work permit, scaffolding, equipment availability, HSE clearance, construction access, interface clearance.';

create table public.workfront_checks (
  id               uuid primary key default gen_random_uuid(),
  project_id       uuid not null references public.projects (id) on delete cascade,
  activity_id      uuid not null,
  condition        public.workfront_condition not null,
  status           public.readiness_status not null,
  required_date    date,
  ready_date       date,
  responsible      text,
  remarks          text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint workfront_checks_activity_fkey foreign key (project_id, activity_id)
    references public.activities (project_id, id) on delete cascade,
  constraint workfront_checks_key unique (activity_id, condition),
  constraint workfront_checks_ready_check check ((status = 'READY') = (ready_date is not null))
);
create index workfront_checks_project_idx on public.workfront_checks (project_id);
comment on table public.workfront_checks is 'Workfront readiness conditions of an activity.';
comment on column public.workfront_checks.activity_id is 'Activity whose workfront is checked.';
comment on column public.workfront_checks.condition is 'Readiness condition.';
comment on column public.workfront_checks.status is 'READY, NOT_READY or NOT_APPLICABLE.';
comment on column public.workfront_checks.required_date is 'Date the condition is needed (normally the activity start).';
comment on column public.workfront_checks.ready_date is 'Date the condition became ready (required when READY).';
comment on column public.workfront_checks.responsible is 'Party responsible for clearing the condition.';
comment on column public.workfront_checks.remarks is 'Free-text remarks.';

-- ---------------------------------------------------------------------------
alter table public.manpower_updates
  add column required_headcount integer,
  add column overtime_hours     numeric(10, 2),
  add constraint manpower_updates_required_check check (required_headcount is null or required_headcount >= 0),
  add constraint manpower_updates_overtime_check check (overtime_hours is null or overtime_hours >= 0);
comment on column public.manpower_updates.required_headcount is 'Headcount required to achieve the plan / recovery (shortage = required − actual).';
comment on column public.manpower_updates.overtime_hours is 'Overtime hours worked on the report date.';

-- ---------------------------------------------------------------------------
alter table public.constraints add column target_clearance_date date;
alter table public.constraints add constraint constraints_project_id_id_key unique (project_id, id);
comment on column public.constraints.target_clearance_date is 'Date the responsible party commits to clear the constraint.';
comment on column public.constraints.closed_date is 'Actual clearance date (required when closed or cancelled).';
comment on column public.constraints.priority is 'Criticality assigned to the constraint.';
comment on column public.constraints.owner is 'Responsible party.';
comment on column public.constraints.raised_date is 'Identified date.';

create table public.constraint_activities (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid not null,
  constraint_id uuid not null,
  activity_id   uuid not null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint constraint_activities_constraint_fkey foreign key (project_id, constraint_id)
    references public.constraints (project_id, id) on delete cascade,
  constraint constraint_activities_activity_fkey foreign key (project_id, activity_id)
    references public.activities (project_id, id) on delete cascade,
  constraint constraint_activities_key unique (constraint_id, activity_id)
);
comment on table public.constraint_activities is 'Activities impacted by a constraint.';
comment on column public.constraint_activities.constraint_id is 'Constraint.';
comment on column public.constraint_activities.activity_id is 'Impacted activity.';

-- Existing single links become impacted activities.
insert into public.constraint_activities (project_id, constraint_id, activity_id)
select project_id, id, activity_id from public.constraints where activity_id is not null;

-- ---------------------------------------------------------------------------
create type public.recovery_status as enum ('PROPOSED', 'APPROVED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');

create table public.recovery_actions (
  id                   uuid primary key default gen_random_uuid(),
  project_id           uuid not null references public.projects (id) on delete cascade,
  code                 text not null,
  activity_id          uuid,
  wbs_id               uuid,
  action               text not null,
  original_finish      date not null,
  revised_finish       date not null,
  required_manpower    integer,
  required_equipment   text,
  target_productivity  numeric(12, 3),
  productivity_uom     public.quantity_uom,
  responsible          text not null,
  status               public.recovery_status not null default 'PROPOSED',
  due_date             date,
  approved_by          uuid,
  approved_by_name     text,
  approved_at          timestamptz,
  remarks              text,
  created_by           uuid default auth.uid(),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint recovery_actions_code_key unique (project_id, code),
  constraint recovery_actions_activity_fkey foreign key (project_id, activity_id)
    references public.activities (project_id, id) on delete restrict,
  constraint recovery_actions_wbs_fkey foreign key (project_id, wbs_id)
    references public.wbs (project_id, id) on delete restrict,
  constraint recovery_actions_target_check check (activity_id is not null or wbs_id is not null),
  constraint recovery_actions_values_check check (
    (required_manpower is null or required_manpower >= 0) and (target_productivity is null or target_productivity > 0)
  ),
  constraint recovery_actions_approval_check check ((status in ('PROPOSED', 'CANCELLED')) or approved_at is not null)
);
comment on table public.recovery_actions is 'Recovery plan: actions to recover delayed activities / WBS, approved by the Project Manager.';
comment on column public.recovery_actions.code is 'Recovery action ID.';
comment on column public.recovery_actions.activity_id is 'Delayed activity the action recovers (or wbs_id).';
comment on column public.recovery_actions.wbs_id is 'WBS element the action recovers (when not a single activity).';
comment on column public.recovery_actions.action is 'Recovery action.';
comment on column public.recovery_actions.original_finish is 'Finish date before recovery (current forecast).';
comment on column public.recovery_actions.revised_finish is 'Finish date targeted with the recovery action.';
comment on column public.recovery_actions.required_manpower is 'Additional manpower required (persons).';
comment on column public.recovery_actions.required_equipment is 'Additional equipment required.';
comment on column public.recovery_actions.target_productivity is 'Target productivity (units per day).';
comment on column public.recovery_actions.productivity_uom is 'Unit of the target productivity.';
comment on column public.recovery_actions.responsible is 'Responsible party.';
comment on column public.recovery_actions.status is 'PROPOSED → APPROVED → IN_PROGRESS → COMPLETED, or CANCELLED.';
comment on column public.recovery_actions.due_date is 'Date the action must be implemented.';
comment on column public.recovery_actions.approved_by is 'User who approved the action.';
comment on column public.recovery_actions.approved_by_name is 'Display name of the approver.';
comment on column public.recovery_actions.approved_at is 'Approval time.';
comment on column public.recovery_actions.remarks is 'Free-text remarks / progress notes.';

create or replace function app.can_approve_recovery(p_project_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select app.has_project_role(p_project_id, array['PROJECT_ADMIN', 'PROJECT_MANAGER', 'PROJECT_DIRECTOR']::public.project_role[]);
$$;
comment on function app.can_approve_recovery(uuid) is 'Approval of recovery actions: Project Admin, Project Manager or Project Director.';
grant execute on function app.can_approve_recovery(uuid) to authenticated;

create or replace function app.protect_recovery_approval()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is not null and new.status = 'APPROVED' and (tg_op = 'INSERT' or old.status <> 'APPROVED')
     and not app.can_approve_recovery(new.project_id) then
    raise exception 'PERMISSION_DENIED: only the Project Manager, Project Director or Project Admin can approve a recovery action'
      using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger recovery_actions_protect_approval before insert or update on public.recovery_actions
  for each row execute function app.protect_recovery_approval();

-- ---------------------------------------------------------------------------
-- updated_at, audit, RLS
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['construction_quantities', 'quantity_progress', 'workfront_checks', 'constraint_activities', 'recovery_actions'] loop
    execute format('create trigger %I before update on public.%I for each row execute function app.set_updated_at()', t || '_set_updated_at', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function app.audit_row()', t || '_audit', t);
  end loop;
end;
$$;

call app.apply_project_policies('construction_quantities', 'can_edit_schedule');
call app.apply_project_policies('quantity_progress', 'can_edit_schedule');
call app.apply_project_policies('workfront_checks', 'can_manage_controls');
call app.apply_project_policies('constraint_activities', 'can_manage_controls');
call app.apply_project_policies('recovery_actions', 'can_manage_controls');
