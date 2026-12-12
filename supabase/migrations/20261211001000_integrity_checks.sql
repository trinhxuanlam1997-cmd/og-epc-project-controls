-- =============================================================================
-- 1000 INTEGRITY CHECKS
-- Rules enforced by constraints/triggers at write time:
--   DUPLICATE_ACTIVITY_ID   unique (project_id, activity_id)
--   MISSING_WBS             activities.wbs_id NOT NULL + FK to wbs of the same project
--   DUPLICATE_RELATIONSHIP  unique (project_id, predecessor, successor)
--   CIRCULAR_RELATIONSHIP   trigger app.prevent_relationship_cycle (+ self-link check)
--   INVALID_ACTIVITY_DATES  check constraints on activities / progress_updates
--   INVALID_PERCENTAGE      check constraints (0–100)
-- Rules that are warnings on stored data (not blocking) are reported by
-- app.check_schedule_integrity(project_id), together with re-checks of the
-- blocking rules for data loaded with deferred checks.
-- =============================================================================

create or replace function app.check_schedule_integrity(p_project_id uuid)
returns table (
  rule        text,
  severity    text,
  activity_id text,
  record_id   uuid,
  message     text
)
language sql
stable
set search_path = ''
as $$
  -- Activity IDs that differ only by case / surrounding spaces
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
  -- Open start: no predecessor (start milestones and LOE are allowed)
  select 'MISSING_PREDECESSOR', 'WARNING', a.activity_id, a.id,
         format('Activity "%s" has no predecessor (open start)', a.activity_id)
  from public.activities a
  where a.project_id = p_project_id
    and a.activity_type not in ('START_MILESTONE', 'LEVEL_OF_EFFORT', 'WBS_SUMMARY')
    and not exists (select 1 from public.activity_relationships r
                    where r.project_id = a.project_id and r.successor_activity_id = a.id)

  union all
  -- Open end: no successor (finish milestones and LOE are allowed)
  select 'MISSING_SUCCESSOR', 'WARNING', a.activity_id, a.id,
         format('Activity "%s" has no successor (open end)', a.activity_id)
  from public.activities a
  where a.project_id = p_project_id
    and a.activity_type not in ('FINISH_MILESTONE', 'LEVEL_OF_EFFORT', 'WBS_SUMMARY')
    and not exists (select 1 from public.activity_relationships r
                    where r.project_id = a.project_id and r.predecessor_activity_id = a.id)

  union all
  -- Circular logic (relevant when loaded with app.defer_cycle_check = on)
  select 'CIRCULAR_RELATIONSHIP', 'ERROR', a.activity_id, a.id,
         format('Activity "%s" is part of a circular relationship loop', a.activity_id)
  from public.activities a
  where a.project_id = p_project_id
    and exists (
      with recursive reach (node) as (
        select r.successor_activity_id from public.activity_relationships r
        where r.project_id = p_project_id and r.predecessor_activity_id = a.id
        union
        select r.successor_activity_id from public.activity_relationships r
        join reach on r.predecessor_activity_id = reach.node
        where r.project_id = p_project_id
      )
      select 1 from reach where node = a.id
    )

  union all
  -- Actual dates after the project data date
  select 'INVALID_ACTIVITY_DATES', 'ERROR', a.activity_id, a.id,
         format('Activity "%s" has an actual date after the data date %s', a.activity_id, p.current_data_date)
  from public.activities a
  join public.projects p on p.id = a.project_id
  where a.project_id = p_project_id
    and p.current_data_date is not null
    and (a.actual_start > p.current_data_date or a.actual_finish > p.current_data_date)

  union all
  -- Completed activity with physical % below 100 is suspicious
  select 'INVALID_PERCENTAGE', 'WARNING', a.activity_id, a.id,
         format('Activity "%s" is COMPLETED but physical %% complete is %s', a.activity_id, a.physical_percent_complete)
  from public.activities a
  where a.project_id = p_project_id
    and a.activity_status = 'COMPLETED'
    and a.physical_percent_complete < 100

  union all
  -- Activity assigned to a WBS node of another project cannot happen (composite FK);
  -- WBS nodes without parent other than the root are reported.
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
  'Returns integrity issues (rule, severity, activity) for a project: open ends, circular logic, case-insensitive duplicate IDs, actuals after data date, completion/percentage mismatch, extra WBS roots.';

grant execute on function app.check_schedule_integrity(uuid) to authenticated;
