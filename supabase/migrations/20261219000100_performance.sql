-- =============================================================================
-- PHASE 10 – PERFORMANCE
-- Circular-logic detection in O(activities + relationships) instead of one recursive
-- search per activity (O(N × E): minutes for a few hundred activities, unusable at 10,000).
-- =============================================================================

-- Kahn's algorithm, processed frontier by frontier with indexed temporary tables:
--   forward pass removes every activity that can be reached from an activity without predecessors;
--   backward pass removes every activity that leads to an activity without successors.
-- What survives both passes lies on, or between, relationship loops.
create or replace function app.cyclic_activity_ids(p_project_id uuid)
returns setof uuid
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_rows integer;
begin
  create temp table if not exists cyc_edges (p uuid not null, s uuid not null) on commit drop;
  create temp table if not exists cyc_deg (node uuid primary key, deg integer not null) on commit drop;
  create temp table if not exists cyc_front (node uuid primary key) on commit drop;
  create temp table if not exists cyc_next (node uuid primary key) on commit drop;
  create temp table if not exists cyc_alive (node uuid primary key) on commit drop;
  truncate cyc_edges, cyc_deg, cyc_front, cyc_next, cyc_alive;
  create index if not exists cyc_edges_p on cyc_edges (p);
  create index if not exists cyc_edges_s on cyc_edges (s);

  insert into cyc_edges (p, s)
  select r.predecessor_activity_id, r.successor_activity_id
  from public.activity_relationships r
  where r.project_id = p_project_id;
  if not found then
    return;
  end if;
  analyze cyc_edges;

  -- Forward pass (in-degree).
  insert into cyc_deg (node, deg)
  select n.node, count(e.p)::integer
  from (select p as node from cyc_edges union select s from cyc_edges) n
  left join cyc_edges e on e.s = n.node
  group by n.node;
  insert into cyc_front select node from cyc_deg where deg = 0;
  delete from cyc_deg d using cyc_front f where d.node = f.node;
  loop
    with dec as (
      select e.s as node, count(*)::integer as cnt
      from cyc_front f join cyc_edges e on e.p = f.node
      group by e.s
    ), upd as (
      update cyc_deg d set deg = d.deg - dec.cnt from dec where d.node = dec.node
      returning d.node, d.deg
    )
    insert into cyc_next select node from upd where deg = 0;
    get diagnostics v_rows = row_count;
    exit when v_rows = 0;
    delete from cyc_deg d using cyc_next n where d.node = n.node;
    truncate cyc_front;
    insert into cyc_front select node from cyc_next;
    truncate cyc_next;
  end loop;
  insert into cyc_alive select node from cyc_deg;
  if not exists (select 1 from cyc_alive) then
    return;
  end if;

  -- Backward pass (out-degree) restricted to the survivors.
  delete from cyc_edges e where not exists (select 1 from cyc_alive a where a.node = e.p)
                             or not exists (select 1 from cyc_alive a where a.node = e.s);
  truncate cyc_deg, cyc_front, cyc_next;
  insert into cyc_deg (node, deg)
  select a.node, count(e.s)::integer from cyc_alive a left join cyc_edges e on e.p = a.node group by a.node;
  insert into cyc_front select node from cyc_deg where deg = 0;
  delete from cyc_deg d using cyc_front f where d.node = f.node;
  loop
    with dec as (
      select e.p as node, count(*)::integer as cnt
      from cyc_front f join cyc_edges e on e.s = f.node
      group by e.p
    ), upd as (
      update cyc_deg d set deg = d.deg - dec.cnt from dec where d.node = dec.node
      returning d.node, d.deg
    )
    insert into cyc_next select node from upd where deg = 0;
    get diagnostics v_rows = row_count;
    exit when v_rows = 0;
    delete from cyc_deg d using cyc_next n where d.node = n.node;
    truncate cyc_front;
    insert into cyc_front select node from cyc_next;
    truncate cyc_next;
  end loop;
  return query select node from cyc_deg;
end;
$$;
comment on function app.cyclic_activity_ids(uuid) is
  'Activities on (or between) relationship loops of a project. Kahn topological peeling forward and backward, O(activities + relationships).';
grant execute on function app.cyclic_activity_ids(uuid) to authenticated;

-- Same result set as before; only the circular-logic branch changes (and the function becomes
-- volatile because the cycle search uses temporary tables).
create or replace function app.check_schedule_integrity(p_project_id uuid)
returns table (
  rule        text,
  severity    text,
  activity_id text,
  record_id   uuid,
  message     text
)
language sql
volatile
set search_path = ''
as $$
  select 'DUPLICATE_ACTIVITY_ID', 'ERROR', a.activity_id, a.id,
         format('Activity ID "%s" duplicates another activity ID (case/space-insensitive)', a.activity_id)
  from public.activities a
  where a.project_id = p_project_id
    and exists (
      select 1 from public.activities b
      where b.project_id = a.project_id and b.id <> a.id
        and upper(btrim(b.activity_id)) = upper(btrim(a.activity_id))
    )

  union all
  select 'MISSING_PREDECESSOR', 'WARNING', a.activity_id, a.id,
         format('Activity "%s" has no predecessor (open start)', a.activity_id)
  from public.activities a
  where a.project_id = p_project_id
    and a.activity_type not in ('START_MILESTONE', 'LEVEL_OF_EFFORT', 'WBS_SUMMARY')
    and not exists (select 1 from public.activity_relationships r
                    where r.project_id = a.project_id and r.successor_activity_id = a.id)

  union all
  select 'MISSING_SUCCESSOR', 'WARNING', a.activity_id, a.id,
         format('Activity "%s" has no successor (open end)', a.activity_id)
  from public.activities a
  where a.project_id = p_project_id
    and a.activity_type not in ('FINISH_MILESTONE', 'LEVEL_OF_EFFORT', 'WBS_SUMMARY')
    and not exists (select 1 from public.activity_relationships r
                    where r.project_id = a.project_id and r.predecessor_activity_id = a.id)

  union all
  select 'CIRCULAR_RELATIONSHIP', 'ERROR', a.activity_id, a.id,
         format('Activity "%s" is part of a circular relationship loop', a.activity_id)
  from public.activities a
  join app.cyclic_activity_ids(p_project_id) c(id) on c.id = a.id
  where a.project_id = p_project_id

  union all
  select 'INVALID_ACTIVITY_DATES', 'ERROR', a.activity_id, a.id,
         format('Activity "%s" has an actual date after the data date %s', a.activity_id, p.current_data_date)
  from public.activities a
  join public.projects p on p.id = a.project_id
  where a.project_id = p_project_id
    and p.current_data_date is not null
    and (a.actual_start > p.current_data_date or a.actual_finish > p.current_data_date)

  union all
  select 'INVALID_PERCENTAGE', 'WARNING', a.activity_id, a.id,
         format('Activity "%s" is COMPLETED but physical %% complete is %s', a.activity_id, a.physical_percent_complete)
  from public.activities a
  where a.project_id = p_project_id
    and a.activity_status = 'COMPLETED'
    and a.physical_percent_complete < 100

  union all
  select 'MISSING_WBS', 'WARNING', null, w.id,
         format('WBS "%s" is a second root node; expected a single project root', w.code)
  from public.wbs w
  where w.project_id = p_project_id
    and w.parent_id is null
    and w.id <> (select w2.id from public.wbs w2
                 where w2.project_id = p_project_id and w2.parent_id is null
                 order by w2.sort_order, w2.code limit 1);
$$;
comment on function app.check_schedule_integrity(uuid) is
  'Returns integrity issues (rule, severity, activity) for a project: open ends, circular logic (app.cyclic_activity_ids), case-insensitive duplicate IDs, actuals after data date, completion/percentage mismatch, extra WBS roots.';

-- Case-insensitive duplicate check above: expression index instead of a nested scan per activity.
create index if not exists activities_upper_id_idx on public.activities (project_id, upper(btrim(activity_id)));

-- -----------------------------------------------------------------------------
-- Row-level security evaluated once per statement instead of once per row.
-- app.is_project_member(project_id) in a policy runs a membership sub-query for every row
-- (≈ 0.15 ms each: seconds on 50,000 relationships). The set of projects the current user may
-- view is computed once (uncorrelated sub-select = InitPlan) and each row only tests
-- project_id = any(...). Same rule as app.is_project_member: Super Admin, or an active member whose
-- role holds VIEW_PROJECT; a null project_id is never visible.
-- -----------------------------------------------------------------------------
create or replace function app.viewable_project_ids()
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when auth.uid() is null then array[]::uuid[]
    when app.is_super_admin() then array(select p.id from public.projects p)
    else array(
      select m.project_id
      from public.project_members m
      join public.role_permissions rp on rp.role = m.role and rp.permission = 'VIEW_PROJECT' and rp.granted
      join public.user_profiles u on u.id = m.user_id and u.is_active
      where m.user_id = auth.uid()
    )
  end;
$$;
comment on function app.viewable_project_ids() is
  'Projects the current user may view (same rule as app.is_project_member), for policies evaluated once per statement.';
grant execute on function app.viewable_project_ids() to authenticated;

do $$
declare
  r record;
  v_count integer := 0;
begin
  for r in
    select tablename, policyname, roles
    from pg_policies
    where schemaname = 'public' and cmd = 'SELECT' and qual = 'app.is_project_member(project_id)'
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
    execute format(
      'create policy %I on public.%I for select to %s using (project_id = any ((select app.viewable_project_ids())::uuid[]))',
      r.policyname, r.tablename, array_to_string(r.roles, ', ')
    );
    v_count := v_count + 1;
  end loop;
  if v_count = 0 then
    raise exception 'No project read policy found to optimise';
  end if;
end;
$$;

-- Same treatment for write policies of the form app.<permission function>(project_id).
-- Every such function is true only for an active member (role-based) or a Super Admin, so the
-- candidate projects are the user's memberships (or all projects for a Super Admin); the function is
-- evaluated once per candidate project per statement instead of once per written row.
create or replace function app.permitted_project_ids(p_function text)
returns uuid[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_ids uuid[];
begin
  if p_function not in ('can_edit_schedule', 'can_edit_activities', 'can_manage_controls', 'can_update_progress',
                        'can_manage_baselines', 'can_import_schedule', 'can_export_data') then
    raise exception 'Unknown permission function %', p_function;
  end if;
  if auth.uid() is null then
    return array[]::uuid[];
  end if;
  execute format(
    'select coalesce(array_agg(c.id), array[]::uuid[]) from (
       select p.id from public.projects p where app.is_super_admin()
       union
       select m.project_id from public.project_members m where m.user_id = auth.uid()
     ) c where app.%I(c.id)', p_function)
  into v_ids;
  return v_ids;
end;
$$;
comment on function app.permitted_project_ids(text) is
  'Projects on which app.<p_function>(project) is true for the current user (whitelisted permission functions), for policies evaluated once per statement.';
grant execute on function app.permitted_project_ids(text) to authenticated;

do $$
declare
  r record;
  v_fn_qual text;
  v_fn_check text;
  v_sql text;
  v_count integer := 0;
  v_pattern constant text := '^app\.(can_edit_schedule|can_edit_activities|can_manage_controls|can_update_progress|can_manage_baselines|can_import_schedule)\(project_id\)$';
begin
  for r in
    select tablename, policyname, cmd, roles, qual, with_check
    from pg_policies
    where schemaname = 'public' and cmd in ('INSERT', 'UPDATE', 'DELETE')
      and tablename not in ('projects', 'project_members')
      and (coalesce(qual, '') ~ v_pattern or coalesce(with_check, '') ~ v_pattern)
  loop
    v_fn_qual := substring(coalesce(r.qual, '') from v_pattern);
    v_fn_check := substring(coalesce(r.with_check, '') from v_pattern);
    -- Only rewrite policies whose expressions are entirely of the recognised form.
    if (r.qual is not null and v_fn_qual is null) or (r.with_check is not null and v_fn_check is null) then
      continue;
    end if;
    v_sql := format('create policy %I on public.%I for %s to %s', r.policyname, r.tablename, lower(r.cmd), array_to_string(r.roles, ', '));
    if r.qual is not null then
      v_sql := v_sql || format(' using (project_id = any ((select app.permitted_project_ids(%L))::uuid[]))', v_fn_qual);
    end if;
    if r.with_check is not null then
      v_sql := v_sql || format(' with check (project_id = any ((select app.permitted_project_ids(%L))::uuid[]))', v_fn_check);
    end if;
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
    execute v_sql;
    v_count := v_count + 1;
  end loop;
  if v_count = 0 then
    raise exception 'No project write policy found to optimise';
  end if;
end;
$$;
