-- =============================================================================
-- 0800 AUDIT LOG
-- Every insert / update / delete on business tables is recorded with old and
-- new values, changed columns, user and time.
-- =============================================================================

create table public.audit_log (
  id             bigint generated always as identity primary key,
  project_id     uuid,
  table_name     text not null,
  record_id      text not null,
  action         text not null,
  old_data       jsonb,
  new_data       jsonb,
  changed_fields text[],
  changed_by     uuid default auth.uid(),
  changed_at     timestamptz not null default now(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint audit_log_action_check check (action in ('INSERT', 'UPDATE', 'DELETE'))
);
comment on table public.audit_log is 'Change history (who, when, old → new) for business tables. Append-only; written by trigger only.';
comment on column public.audit_log.project_id is 'Project of the changed row (no FK so history survives project deletion).';
comment on column public.audit_log.record_id is 'Primary key of the changed row (text).';
comment on column public.audit_log.changed_fields is 'Columns whose value changed (UPDATE only; updated_at excluded).';
create index audit_log_project_changed_idx on public.audit_log (project_id, changed_at desc);
create index audit_log_record_idx on public.audit_log (table_name, record_id);

create trigger audit_log_append_only before update or delete on public.audit_log
  for each row execute function app.reject_history_change();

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
    coalesce(v_row ->> 'id', concat_ws(':', v_row ->> 'project_id', v_row ->> 'user_id')),
    tg_op,
    v_old,
    v_new,
    v_changed
  );
  return null;
end;
$$;
comment on function app.audit_row() is 'AFTER row trigger writing to audit_log.';

do $$
declare
  t text;
begin
  foreach t in array array[
    'projects', 'project_members', 'project_settings', 'project_calendars', 'reporting_periods',
    'wbs', 'disciplines', 'areas', 'systems', 'subcontractors',
    'activities', 'activity_relationships', 'schedule_baselines',
    'manpower_updates', 'constraints', 'risks', 'milestones'
  ]
  loop
    execute format(
      'create trigger %I after insert or update or delete on public.%I for each row execute function app.audit_row()',
      t || '_audit', t
    );
  end loop;
end;
$$;
