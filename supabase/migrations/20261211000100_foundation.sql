-- =============================================================================
-- 0100 FOUNDATION
-- Helper schema, enumerations, updated_at trigger, projects and project-level
-- access control (project_members + role helper functions used by RLS).
-- Target: PostgreSQL 15+ (Supabase). Requires Supabase "auth" schema (auth.uid()).
-- =============================================================================

create schema if not exists app;
comment on schema app is 'Internal helper functions (access control, triggers, integrity checks). Not exposed through the API.';

-- ---------------------------------------------------------------------------
-- Enumerations
-- ---------------------------------------------------------------------------
create type public.project_role as enum (
  'PROJECT_ADMIN',
  'PROJECT_DIRECTOR',
  'PROJECT_MANAGER',
  'PLANNING_MANAGER',
  'PROJECT_CONTROL_ENGINEER',
  'PLANNING_ENGINEER',
  'PROJECT_PLANNER',
  'PMC',
  'CLIENT'
);
comment on type public.project_role is 'Role of a user within one project. Permissions are evaluated per project.';

create type public.project_status as enum ('PLANNING', 'ACTIVE', 'ON_HOLD', 'COMPLETED', 'CLOSED');
create type public.project_phase as enum ('ENGINEERING', 'PROCUREMENT', 'CONSTRUCTION', 'PRE_COMMISSIONING', 'COMMISSIONING');

-- ---------------------------------------------------------------------------
-- updated_at maintenance
-- ---------------------------------------------------------------------------
create or replace function app.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
comment on function app.set_updated_at() is 'BEFORE UPDATE trigger: stamps updated_at.';

-- ---------------------------------------------------------------------------
-- Projects
-- ---------------------------------------------------------------------------
create table public.projects (
  id                  uuid primary key default gen_random_uuid(),
  code                text not null,
  name                text not null,
  client              text,
  location            text,
  contract_type       text,
  description         text,
  status              public.project_status not null default 'ACTIVE',
  start_date          date not null,
  planned_finish_date date not null,
  current_data_date   date,
  created_by          uuid default auth.uid(),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint projects_code_key unique (code),
  constraint projects_code_not_blank check (btrim(code) <> ''),
  constraint projects_dates_check check (planned_finish_date >= start_date),
  constraint projects_data_date_check check (current_data_date is null or current_data_date >= start_date)
);
comment on table public.projects is 'EPC projects. Every project-scoped table carries project_id referencing this table.';
comment on column public.projects.code is 'Short unique project code (e.g. contract number).';
comment on column public.projects.current_data_date is 'Latest schedule data date (cut-off) loaded for the project.';
comment on column public.projects.created_by is 'auth.users id of the creator (becomes PROJECT_ADMIN automatically).';

create trigger projects_set_updated_at before update on public.projects
  for each row execute function app.set_updated_at();

-- ---------------------------------------------------------------------------
-- Project membership (authorisation by project)
-- ---------------------------------------------------------------------------
create table public.project_members (
  project_id uuid not null references public.projects (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  role       public.project_role not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint project_members_pkey primary key (project_id, user_id)
);
comment on table public.project_members is 'Users authorised on a project and their project role. Basis of all row level security.';
create index project_members_user_idx on public.project_members (user_id);

create trigger project_members_set_updated_at before update on public.project_members
  for each row execute function app.set_updated_at();

-- ---------------------------------------------------------------------------
-- Access helper functions (SECURITY DEFINER so RLS policies can call them
-- without recursive RLS evaluation on project_members).
-- ---------------------------------------------------------------------------
create or replace function app.has_project_role(p_project_id uuid, p_roles public.project_role[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.project_members m
    where m.project_id = p_project_id
      and m.user_id = auth.uid()
      and (p_roles is null or m.role = any (p_roles))
  );
$$;
comment on function app.has_project_role(uuid, public.project_role[]) is 'True when the current user is a member of the project with one of the given roles (NULL roles = any role).';

create or replace function app.is_project_member(p_project_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select app.has_project_role(p_project_id, null); $$;
comment on function app.is_project_member(uuid) is 'Read access: any member of the project (including PMC and Client).';

create or replace function app.can_edit_schedule(p_project_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select app.has_project_role(p_project_id, array[
    'PROJECT_ADMIN', 'PLANNING_MANAGER', 'PROJECT_CONTROL_ENGINEER', 'PLANNING_ENGINEER', 'PROJECT_PLANNER'
  ]::public.project_role[]);
$$;
comment on function app.can_edit_schedule(uuid) is 'Write access to schedule, WBS, progress, manpower, imports and master data.';

create or replace function app.can_manage_controls(p_project_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select app.can_edit_schedule(p_project_id)
      or app.has_project_role(p_project_id, array['PROJECT_MANAGER']::public.project_role[]);
$$;
comment on function app.can_manage_controls(uuid) is 'Write access to constraints, risks and milestones (schedule editors + Project Manager).';

create or replace function app.can_manage_baselines(p_project_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select app.has_project_role(p_project_id, array['PROJECT_ADMIN', 'PLANNING_MANAGER']::public.project_role[]);
$$;
comment on function app.can_manage_baselines(uuid) is 'Create / approve / lock baselines, close reporting periods.';

create or replace function app.can_admin_project(p_project_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select app.has_project_role(p_project_id, array['PROJECT_ADMIN']::public.project_role[]);
$$;
comment on function app.can_admin_project(uuid) is 'Project administration: settings, calendars and membership.';

-- The creator of a project becomes its PROJECT_ADMIN.
create or replace function app.add_project_creator_as_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null then
    insert into public.project_members (project_id, user_id, role)
    values (new.id, auth.uid(), 'PROJECT_ADMIN')
    on conflict (project_id, user_id) do nothing;
  end if;
  return new;
end;
$$;

create trigger projects_add_creator_as_admin after insert on public.projects
  for each row execute function app.add_project_creator_as_admin();
