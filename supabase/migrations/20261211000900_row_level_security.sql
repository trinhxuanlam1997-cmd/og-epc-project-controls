-- =============================================================================
-- 0900 ROW LEVEL SECURITY (authorisation per project)
-- Read : any member of the project (incl. PMC, Client, Project Director).
-- Write: by role group — see app.can_* functions in 0100.
-- The Supabase service_role bypasses RLS (server-side imports / admin jobs).
-- =============================================================================

grant usage on schema app to authenticated;
grant execute on function
  app.has_project_role(uuid, public.project_role[]),
  app.is_project_member(uuid),
  app.can_edit_schedule(uuid),
  app.can_manage_controls(uuid),
  app.can_manage_baselines(uuid),
  app.can_admin_project(uuid)
to authenticated;

-- Creates SELECT (members) + INSERT/UPDATE/DELETE policies (given write function) on a project-scoped table.
create or replace procedure app.apply_project_policies(
  p_table text,
  p_write_fn text,
  p_allow_update boolean default true,
  p_allow_delete boolean default true
)
language plpgsql
set search_path = ''
as $$
begin
  execute format('alter table public.%I enable row level security', p_table);
  execute format(
    'create policy %I on public.%I for select to authenticated using (app.is_project_member(project_id))',
    p_table || '_select_members', p_table);
  execute format(
    'create policy %I on public.%I for insert to authenticated with check (app.%I(project_id))',
    p_table || '_insert', p_table, p_write_fn);
  if p_allow_update then
    execute format(
      'create policy %I on public.%I for update to authenticated using (app.%I(project_id)) with check (app.%I(project_id))',
      p_table || '_update', p_table, p_write_fn, p_write_fn);
  end if;
  if p_allow_delete then
    execute format(
      'create policy %I on public.%I for delete to authenticated using (app.%I(project_id))',
      p_table || '_delete', p_table, p_write_fn);
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- projects: any signed-in user may create a project (becomes PROJECT_ADMIN);
-- only members can see it; only project admins can change or delete it.
-- ---------------------------------------------------------------------------
alter table public.projects enable row level security;
create policy projects_select_members on public.projects for select to authenticated
  using (app.is_project_member(id) or created_by = auth.uid());
create policy projects_insert on public.projects for insert to authenticated
  with check (created_by = auth.uid());
create policy projects_update on public.projects for update to authenticated
  using (app.can_admin_project(id)) with check (app.can_admin_project(id));
create policy projects_delete on public.projects for delete to authenticated
  using (app.can_admin_project(id));

-- project_members: visible to members, managed by project admins.
call app.apply_project_policies('project_members', 'can_admin_project');

-- Settings: project admin / planning manager.
call app.apply_project_policies('project_settings', 'can_manage_baselines');

-- Schedule data, master data, progress aggregates, manpower, imports, periods.
call app.apply_project_policies('project_calendars', 'can_edit_schedule');
call app.apply_project_policies('reporting_periods', 'can_edit_schedule');
call app.apply_project_policies('import_batches', 'can_edit_schedule', true, false);
call app.apply_project_policies('wbs', 'can_edit_schedule');
call app.apply_project_policies('disciplines', 'can_edit_schedule');
call app.apply_project_policies('areas', 'can_edit_schedule');
call app.apply_project_policies('systems', 'can_edit_schedule');
call app.apply_project_policies('subcontractors', 'can_edit_schedule');
call app.apply_project_policies('activities', 'can_edit_schedule');
call app.apply_project_policies('activity_relationships', 'can_edit_schedule');
call app.apply_project_policies('progress_snapshots', 'can_edit_schedule');
call app.apply_project_policies('manpower_updates', 'can_edit_schedule');

-- Append-only history: insert only.
call app.apply_project_policies('progress_updates', 'can_edit_schedule', false, false);

-- Baselines: planning manager / project admin.
call app.apply_project_policies('schedule_baselines', 'can_manage_baselines');
call app.apply_project_policies('baseline_activities', 'can_manage_baselines');

-- Registers: schedule editors + project manager.
call app.apply_project_policies('constraints', 'can_manage_controls');
call app.apply_project_policies('risks', 'can_manage_controls');
call app.apply_project_policies('milestones', 'can_manage_controls');

-- calendar_exceptions has no project_id: authorise through its calendar.
alter table public.calendar_exceptions enable row level security;
create policy calendar_exceptions_select_members on public.calendar_exceptions for select to authenticated
  using (exists (select 1 from public.project_calendars c where c.id = calendar_id and app.is_project_member(c.project_id)));
create policy calendar_exceptions_write on public.calendar_exceptions for all to authenticated
  using (exists (select 1 from public.project_calendars c where c.id = calendar_id and app.can_edit_schedule(c.project_id)))
  with check (exists (select 1 from public.project_calendars c where c.id = calendar_id and app.can_edit_schedule(c.project_id)));

-- audit_log: read-only for members; rows are written by the audit trigger only.
alter table public.audit_log enable row level security;
create policy audit_log_select_members on public.audit_log for select to authenticated
  using (project_id is not null and app.is_project_member(project_id));
