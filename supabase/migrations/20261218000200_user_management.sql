-- =============================================================================
-- 20261218000200 USER MANAGEMENT AND SYSTEM SECURITY
--   * user_profiles   : one row per auth user (name, Super Admin flag, active flag)
--   * role_permissions: configurable matrix role × permission (Super Admin only)
--   * security_events : append-only log of authentication / access events
--   * permission-based access functions; the existing app.can_* functions (used by
--     every RLS policy) are redefined on top of app.has_permission()
--   * legacy roles mapped to the new role set
-- Passwords are never stored by the application: Supabase Auth (GoTrue) keeps a
-- bcrypt hash in auth.users; the local development stand-in keeps a scrypt hash.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Roles: legacy memberships mapped to the new role set
-- ---------------------------------------------------------------------------
update public.project_members set role = 'PROJECT_MANAGER' where role = 'PROJECT_ADMIN';
update public.project_members set role = 'PROJECT_PLANNER' where role in ('PROJECT_CONTROL_ENGINEER', 'PLANNING_ENGINEER');
alter table public.project_members
  add constraint project_members_role_current check (role not in ('PROJECT_ADMIN', 'PROJECT_CONTROL_ENGINEER', 'PLANNING_ENGINEER'));
comment on constraint project_members_role_current on public.project_members is
  'Legacy roles (Project Admin, Project Control Engineer, Planning Engineer) are no longer assigned; Super Admin is a user flag, not a project role.';

-- ---------------------------------------------------------------------------
-- 2. User profiles
-- ---------------------------------------------------------------------------
create table public.user_profiles (
  id             uuid primary key references auth.users (id) on delete cascade,
  email          text not null,
  full_name      text not null,
  job_title      text,
  is_super_admin boolean not null default false,
  is_active      boolean not null default true,
  deactivated_at timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint user_profiles_full_name_check check (btrim(full_name) <> ''),
  constraint user_profiles_active_check check (is_active = (deactivated_at is null))
);
comment on table public.user_profiles is 'Application profile of each auth user: display name, Super Admin flag, active flag. Created by trigger on auth.users.';
comment on column public.user_profiles.is_super_admin is 'Super Admin: every permission on every project, manages users and the permission matrix.';
comment on column public.user_profiles.is_active is 'Inactive users keep their history but have no access (checked by every permission function).';
create unique index user_profiles_email_key on public.user_profiles (lower(email));

create trigger user_profiles_set_updated_at before update on public.user_profiles
  for each row execute function app.set_updated_at();

-- Profile created with the auth user (Supabase sign-up / admin create, or the local stand-in).
create or replace function app.create_user_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_meta jsonb := coalesce(to_jsonb(new) -> 'raw_user_meta_data', '{}'::jsonb);
  v_email text := coalesce(new.email, new.id::text || '@unknown.invalid');
begin
  insert into public.user_profiles (id, email, full_name)
  values (new.id, v_email, coalesce(nullif(btrim(v_meta ->> 'full_name'), ''), split_part(v_email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end;
$$;
comment on function app.create_user_profile() is 'AFTER INSERT on auth.users: creates the user profile.';
create trigger auth_users_create_profile after insert on auth.users
  for each row execute function app.create_user_profile();

insert into public.user_profiles (id, email, full_name)
select u.id, coalesce(u.email, u.id::text || '@unknown.invalid'), split_part(coalesce(u.email, u.id::text), '@', 1)
from auth.users u
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- 3. Permission matrix
-- ---------------------------------------------------------------------------
create table public.role_permissions (
  role       public.project_role not null,
  permission public.app_permission not null,
  granted    boolean not null,
  updated_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint role_permissions_pkey primary key (role, permission),
  constraint role_permissions_role_current check (role not in ('PROJECT_ADMIN', 'PROJECT_CONTROL_ENGINEER', 'PLANNING_ENGINEER')),
  constraint role_permissions_view_check check (permission <> 'VIEW_PROJECT' or granted),
  constraint role_permissions_read_only_roles check (
    role not in ('CLIENT', 'VIEWER') or not granted or permission in ('VIEW_PROJECT', 'EXPORT_DATA')
  )
);
comment on table public.role_permissions is 'Configurable permissions of each project role (Super Admin). VIEW_PROJECT is always granted; Client and Viewer can never receive write permissions.';

create trigger role_permissions_set_updated_at before update on public.role_permissions
  for each row execute function app.set_updated_at();

insert into public.role_permissions (role, permission, granted)
select r.role::public.project_role, p.permission::public.app_permission, p.permission = any (r.granted)
from (values
  ('PROJECT_DIRECTOR',    array['VIEW_PROJECT', 'APPROVE_REPORTS', 'MANAGE_USERS', 'EXPORT_DATA']),
  ('PROJECT_MANAGER',     array['VIEW_PROJECT', 'APPROVE_REPORTS', 'MANAGE_USERS', 'EXPORT_DATA']),
  ('PLANNING_MANAGER',    array['VIEW_PROJECT', 'IMPORT_SCHEDULE', 'UPDATE_PROGRESS', 'EDIT_ACTIVITIES', 'EDIT_BASELINE', 'APPROVE_REPORTS', 'EXPORT_DATA']),
  ('PROJECT_PLANNER',     array['VIEW_PROJECT', 'IMPORT_SCHEDULE', 'UPDATE_PROGRESS', 'EDIT_ACTIVITIES', 'EXPORT_DATA']),
  ('DISCIPLINE_ENGINEER', array['VIEW_PROJECT', 'UPDATE_PROGRESS', 'EXPORT_DATA']),
  ('PMC',                 array['VIEW_PROJECT', 'EXPORT_DATA']),
  ('CLIENT',              array['VIEW_PROJECT', 'EXPORT_DATA']),
  ('VIEWER',              array['VIEW_PROJECT'])
) as r (role, granted)
cross join unnest(enum_range(null::public.app_permission)::text[]) as p (permission);

-- ---------------------------------------------------------------------------
-- 4. Security events (authentication and access log)
-- ---------------------------------------------------------------------------
create table public.security_events (
  id         bigint generated always as identity primary key,
  user_id    uuid,
  email      text,
  event      text not null,
  success    boolean not null default true,
  project_id uuid,
  ip_address text,
  user_agent text,
  details    jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint security_events_event_check check (event in (
    'LOGIN', 'LOGIN_FAILED', 'LOGOUT', 'ACCOUNT_LOCKED', 'SESSION_REVOKED',
    'PASSWORD_RESET_REQUESTED', 'PASSWORD_RESET', 'PASSWORD_CHANGED',
    'USER_CREATED', 'USER_UPDATED', 'ACCESS_DENIED'
  ))
);
comment on table public.security_events is 'Append-only log of sign-in, sign-out, password and access-denied events (written by the server).';
create index security_events_user_idx on public.security_events (user_id, created_at desc);
create index security_events_email_idx on public.security_events (lower(email), created_at desc);
create trigger security_events_append_only before update or delete on public.security_events
  for each row execute function app.reject_history_change();

-- ---------------------------------------------------------------------------
-- 5. Access functions
-- ---------------------------------------------------------------------------
create or replace function app.is_super_admin()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.user_profiles u where u.id = auth.uid() and u.is_super_admin and u.is_active);
$$;
comment on function app.is_super_admin() is 'True for an active Super Admin.';

create or replace function app.has_permission(p_project_id uuid, p_permission public.app_permission)
returns boolean language sql stable security definer set search_path = ''
as $$
  select p_project_id is not null and (
    app.is_super_admin()
    or exists (
      select 1
      from public.project_members m
      join public.role_permissions rp on rp.role = m.role and rp.permission = p_permission and rp.granted
      join public.user_profiles u on u.id = m.user_id and u.is_active
      where m.project_id = p_project_id and m.user_id = auth.uid()
    )
  );
$$;
comment on function app.has_permission(uuid, public.app_permission) is 'True when the current (active) user holds the permission on the project through their role, or is Super Admin.';

create or replace function app.has_project_role(p_project_id uuid, p_roles public.project_role[])
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.project_members m
    join public.user_profiles u on u.id = m.user_id and u.is_active
    where m.project_id = p_project_id
      and m.user_id = auth.uid()
      and (p_roles is null or m.role = any (p_roles))
  );
$$;

create or replace function app.is_project_member(p_project_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select app.has_permission(p_project_id, 'VIEW_PROJECT'); $$;
comment on function app.is_project_member(uuid) is 'Read access: VIEW_PROJECT (every role) or Super Admin.';

create or replace function app.can_import_schedule(p_project_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select app.has_permission(p_project_id, 'IMPORT_SCHEDULE'); $$;
comment on function app.can_import_schedule(uuid) is 'IMPORT_SCHEDULE: import batches and raw import rows.';

create or replace function app.can_edit_activities(p_project_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select app.has_permission(p_project_id, 'EDIT_ACTIVITIES') or app.has_permission(p_project_id, 'IMPORT_SCHEDULE'); $$;
comment on function app.can_edit_activities(uuid) is 'EDIT_ACTIVITIES (or IMPORT_SCHEDULE, which writes the imported schedule): activities, logic, WBS, master data, calendars, snapshots, weighting set-up.';

create or replace function app.can_update_progress(p_project_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select app.has_permission(p_project_id, 'UPDATE_PROGRESS') or app.has_permission(p_project_id, 'IMPORT_SCHEDULE'); $$;
comment on function app.can_update_progress(uuid) is 'UPDATE_PROGRESS (or IMPORT_SCHEDULE, which loads progress): progress, manpower, quantities, site records.';

create or replace function app.can_export_data(p_project_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select app.has_permission(p_project_id, 'EXPORT_DATA'); $$;
comment on function app.can_export_data(uuid) is 'EXPORT_DATA: Excel / PDF exports (checked by the server).';

-- Existing function names used by the RLS policies, redefined on permissions.
create or replace function app.can_edit_schedule(p_project_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select app.can_edit_activities(p_project_id); $$;
comment on function app.can_edit_schedule(uuid) is 'Schedule structure (same as app.can_edit_activities).';

create or replace function app.can_manage_controls(p_project_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select app.can_update_progress(p_project_id) or app.can_edit_activities(p_project_id)
      or app.has_project_role(p_project_id, array['PROJECT_MANAGER']::public.project_role[]);
$$;
comment on function app.can_manage_controls(uuid) is 'Registers (constraints, risks, milestones, recovery, workfront, site records) and report preparation: UPDATE_PROGRESS or EDIT_ACTIVITIES, plus the Project Manager (owner of the registers and of recovery approval).';

create or replace function app.can_manage_baselines(p_project_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select app.has_permission(p_project_id, 'EDIT_BASELINE'); $$;
comment on function app.can_manage_baselines(uuid) is 'EDIT_BASELINE: baselines, schedule settings, logic exceptions, weighting approval, reopening site records.';

create or replace function app.can_admin_project(p_project_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select app.has_permission(p_project_id, 'MANAGE_USERS'); $$;
comment on function app.can_admin_project(uuid) is 'MANAGE_USERS: project membership and project details.';

create or replace function app.can_review_reports(p_project_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select app.has_permission(p_project_id, 'APPROVE_REPORTS'); $$;
comment on function app.can_review_reports(uuid) is 'APPROVE_REPORTS (review step; reviewer ≠ preparer, enforced by trigger).';

create or replace function app.can_approve_reports(p_project_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select app.has_permission(p_project_id, 'APPROVE_REPORTS'); $$;
comment on function app.can_approve_reports(uuid) is 'APPROVE_REPORTS (approval step; approver ≠ preparer and ≠ reviewer, enforced by trigger).';

create or replace function app.can_view_unissued_reports(p_project_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select app.is_super_admin()
      or (app.is_project_member(p_project_id) and not app.has_project_role(p_project_id, array['CLIENT', 'VIEWER']::public.project_role[]));
$$;
comment on function app.can_view_unissued_reports(uuid) is 'Draft / reviewed reports: every role except Client and Viewer (they see approved reports only).';

create or replace function app.can_approve_recovery(p_project_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select app.is_super_admin() or app.has_project_role(p_project_id, array['PROJECT_MANAGER', 'PROJECT_DIRECTOR']::public.project_role[]); $$;
comment on function app.can_approve_recovery(uuid) is 'Approval of recovery actions: Project Manager, Project Director or Super Admin.';

create or replace function app.advance_project_data_date(p_project_id uuid, p_data_date date)
returns date
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_date date;
begin
  if not app.can_update_progress(p_project_id) then
    raise exception 'PERMISSION_DENIED: you cannot update the schedule of this project' using errcode = '42501';
  end if;
  update public.projects
     set current_data_date = greatest(coalesce(current_data_date, p_data_date), p_data_date)
   where id = p_project_id
  returning current_data_date into v_date;
  return v_date;
end;
$$;

grant execute on function
  app.is_super_admin(),
  app.has_permission(uuid, public.app_permission),
  app.can_import_schedule(uuid),
  app.can_edit_activities(uuid),
  app.can_update_progress(uuid),
  app.can_export_data(uuid)
to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Policies pointed at the narrower permissions
-- ---------------------------------------------------------------------------
create or replace procedure app.repoint_project_policies(p_table text, p_write_fn text)
language plpgsql
set search_path = ''
as $$
declare
  v_op text;
begin
  foreach v_op in array array['insert', 'update', 'delete'] loop
    if exists (select 1 from pg_policies where schemaname = 'public' and tablename = p_table and policyname = p_table || '_' || v_op) then
      execute format('drop policy %I on public.%I', p_table || '_' || v_op, p_table);
      if v_op = 'insert' then
        execute format('create policy %I on public.%I for insert to authenticated with check (app.%I(project_id))', p_table || '_insert', p_table, p_write_fn);
      elsif v_op = 'update' then
        execute format('create policy %I on public.%I for update to authenticated using (app.%I(project_id)) with check (app.%I(project_id))', p_table || '_update', p_table, p_write_fn, p_write_fn);
      else
        execute format('create policy %I on public.%I for delete to authenticated using (app.%I(project_id))', p_table || '_delete', p_table, p_write_fn);
      end if;
    end if;
  end loop;
end;
$$;

call app.repoint_project_policies('import_batches', 'can_import_schedule');
call app.repoint_project_policies('import_rows', 'can_import_schedule');
call app.repoint_project_policies('progress_updates', 'can_update_progress');
call app.repoint_project_policies('progress_snapshots', 'can_update_progress');
call app.repoint_project_policies('manpower_updates', 'can_update_progress');
call app.repoint_project_policies('construction_quantities', 'can_update_progress');
call app.repoint_project_policies('quantity_progress', 'can_update_progress');

-- Projects: created by Super Admins; visible to members; changed by MANAGE_USERS.
drop policy projects_select_members on public.projects;
drop policy projects_insert on public.projects;
create policy projects_select_members on public.projects for select to authenticated
  using (app.is_project_member(id));
create policy projects_insert on public.projects for insert to authenticated
  with check (app.is_super_admin() and created_by = auth.uid());

-- The creator of a project (when not Super Admin) becomes its Project Manager.
create or replace function app.add_project_creator_as_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and not app.is_super_admin() then
    insert into public.project_members (project_id, user_id, role)
    values (new.id, auth.uid(), 'PROJECT_MANAGER')
    on conflict (project_id, user_id) do nothing;
  end if;
  return new;
end;
$$;

-- Membership changes: no self-change and no granting more than you hold (except Super Admin).
create or replace function app.protect_project_members()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_missing text;
begin
  if auth.uid() is null or app.is_super_admin() then
    return coalesce(new, old);
  end if;
  if (tg_op <> 'INSERT' and old.user_id = auth.uid()) or (tg_op <> 'DELETE' and new.user_id = auth.uid()) then
    raise exception 'PERMISSION_DENIED: you cannot change your own project role' using errcode = '42501';
  end if;
  if tg_op <> 'DELETE' then
    if not exists (select 1 from public.user_profiles u where u.id = new.user_id and u.is_active) then
      raise exception 'MEMBERSHIP_INVALID: the user is inactive or unknown' using errcode = '23514';
    end if;
    select string_agg(rp.permission::text, ', ' order by rp.permission) into v_missing
    from public.role_permissions rp
    where rp.role = new.role and rp.granted and not app.has_permission(new.project_id, rp.permission);
    if v_missing is not null then
      raise exception 'PERMISSION_DENIED: the role % grants permissions you do not hold (%)', new.role, v_missing using errcode = '42501';
    end if;
  end if;
  -- Nor change or remove a member whose current role holds more than you do.
  if tg_op <> 'INSERT' then
    select string_agg(rp.permission::text, ', ' order by rp.permission) into v_missing
    from public.role_permissions rp
    where rp.role = old.role and rp.granted and not app.has_permission(old.project_id, rp.permission);
    if v_missing is not null then
      raise exception 'PERMISSION_DENIED: the member''s role % holds permissions you do not hold (%)', old.role, v_missing using errcode = '42501';
    end if;
  end if;
  return coalesce(new, old);
end;
$$;
comment on function app.protect_project_members() is 'Prevents self role changes and privilege escalation through membership (Super Admin exempt).';
create trigger project_members_protect before insert or update or delete on public.project_members
  for each row execute function app.protect_project_members();

-- Profiles: users edit their own name / job title; flags and e-mail by Super Admin only.
create or replace function app.protect_user_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or app.is_super_admin() then
    if new.is_active is distinct from old.is_active then
      new.deactivated_at := case when new.is_active then null else now() end;
    end if;
    if new.id = auth.uid() and old.is_super_admin and not new.is_super_admin then
      raise exception 'PERMISSION_DENIED: a Super Admin cannot remove their own Super Admin flag' using errcode = '42501';
    end if;
    if new.id = auth.uid() and old.is_active and not new.is_active then
      raise exception 'PERMISSION_DENIED: you cannot deactivate your own account' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.id <> auth.uid() then
    raise exception 'PERMISSION_DENIED: you can only change your own profile' using errcode = '42501';
  end if;
  if new.is_super_admin is distinct from old.is_super_admin or new.is_active is distinct from old.is_active
     or new.email is distinct from old.email or new.deactivated_at is distinct from old.deactivated_at then
    raise exception 'PERMISSION_DENIED: only a Super Admin can change e-mail, Super Admin or active flags' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger user_profiles_protect before update on public.user_profiles
  for each row execute function app.protect_user_profile();

alter table public.user_profiles enable row level security;
create policy user_profiles_select on public.user_profiles for select to authenticated
  using (
    id = auth.uid() or app.is_super_admin()
    or exists (
      select 1 from public.project_members mine
      join public.project_members theirs on theirs.project_id = mine.project_id
      where mine.user_id = auth.uid() and theirs.user_id = user_profiles.id
    )
  );
create policy user_profiles_update on public.user_profiles for update to authenticated
  using (id = auth.uid() or app.is_super_admin()) with check (id = auth.uid() or app.is_super_admin());

alter table public.role_permissions enable row level security;
create policy role_permissions_select on public.role_permissions for select to authenticated using (true);
create policy role_permissions_update on public.role_permissions for update to authenticated
  using (app.is_super_admin()) with check (app.is_super_admin());

alter table public.security_events enable row level security;
create policy security_events_select on public.security_events for select to authenticated
  using (user_id = auth.uid() or app.is_super_admin());

-- Audit log: project rows for members, global rows (profiles, permission matrix) for Super Admins.
drop policy audit_log_select_members on public.audit_log;
create policy audit_log_select_members on public.audit_log for select to authenticated
  using (app.is_super_admin() or (project_id is not null and app.is_project_member(project_id)));

-- ---------------------------------------------------------------------------
-- 7. Audit trail: record id of tables without an id column; every project table audited
-- ---------------------------------------------------------------------------
create or replace function app.audit_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_new jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  v_row jsonb := coalesce(v_new, v_old);
  v_changed text[];
begin
  if tg_op = 'UPDATE' then
    select array_agg(n.key order by n.key) into v_changed
    from jsonb_each(v_new) n
    where n.key <> 'updated_at' and n.value is distinct from v_old -> n.key;
    if v_changed is null then
      return null; -- nothing but updated_at changed
    end if;
  end if;

  insert into public.audit_log (project_id, table_name, record_id, action, old_data, new_data, changed_fields)
  values (
    case when tg_table_name = 'projects' then (v_row ->> 'id')::uuid else (v_row ->> 'project_id')::uuid end,
    tg_table_name,
    coalesce(
      v_row ->> 'id',
      case when v_row ? 'user_id' then concat_ws(':', v_row ->> 'project_id', v_row ->> 'user_id') end,
      case when v_row ? 'permission' then concat_ws(':', v_row ->> 'role', v_row ->> 'permission') end,
      v_row ->> 'project_id'
    ),
    tg_op,
    v_old,
    v_new,
    v_changed
  );
  return null;
end;
$$;

create trigger user_profiles_audit after insert or update or delete on public.user_profiles
  for each row execute function app.audit_row();
create trigger role_permissions_audit after insert or update or delete on public.role_permissions
  for each row execute function app.audit_row();

-- Every project-scoped business table gets the audit trigger (raw import rows and frozen
-- snapshots are append-only copies and stay outside the audit log).
do $$
declare
  t text;
begin
  for t in
    select c.table_name
    from information_schema.columns c
    join information_schema.tables tb on tb.table_schema = c.table_schema and tb.table_name = c.table_name and tb.table_type = 'BASE TABLE'
    where c.table_schema = 'public' and c.column_name = 'project_id'
      and c.table_name not in ('audit_log', 'security_events', 'import_rows', 'schedule_snapshot_activities', 'schedule_snapshot_relationships')
      and not exists (
        select 1 from information_schema.triggers tr
        where tr.event_object_schema = 'public' and tr.event_object_table = c.table_name and tr.trigger_name = c.table_name || '_audit'
      )
  loop
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function app.audit_row()', t || '_audit', t);
  end loop;
end;
$$;
