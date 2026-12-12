-- =============================================================================
-- Phase 3 — Excel (P6-aligned) import support
--   * import mode + metadata on import_batches (version control of each import)
--   * import_rows: the source Excel rows exactly as read (raw, append-only)
--   * milestone register fields carried by the 05_Milestones sheet
-- =============================================================================

create type public.import_mode as enum ('INITIAL_IMPORT', 'UPDATE_SCHEDULE', 'PROGRESS_UPDATE', 'FULL_REFRESH');
comment on type public.import_mode is
  'INITIAL_IMPORT: first load of an empty project; UPDATE_SCHEDULE: insert/update, never delete; '
  'PROGRESS_UPDATE: progress fields only; FULL_REFRESH: replace the current schedule (deletions only when explicitly selected).';

alter table public.import_batches
  add column import_mode   public.import_mode,
  add column metadata      jsonb,
  add column error_message text;

comment on column public.import_batches.import_mode is 'Import mode chosen by the user (Excel imports).';
comment on column public.import_batches.metadata is 'Import options: sheets, column mapping, baseline source, counts of inserted/updated/deleted records.';
comment on column public.import_batches.error_message is 'Reason the import failed or was rolled back.';

-- ---------------------------------------------------------------------------
-- import_rows: raw source rows (never modified) — P6 data is kept as received.
-- ---------------------------------------------------------------------------
create type public.import_row_action as enum ('INSERT', 'UPDATE', 'UNCHANGED', 'DELETE', 'SKIPPED');

create table public.import_rows (
  id              uuid primary key default gen_random_uuid(),
  project_id      uuid not null references public.projects (id) on delete cascade,
  import_batch_id uuid not null,
  sheet_name      text not null,
  row_number      integer not null,
  record_type     text not null,
  record_key      text,
  action          public.import_row_action not null,
  raw             jsonb not null,
  issues          jsonb,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint import_rows_batch_fkey foreign key (project_id, import_batch_id)
    references public.import_batches (project_id, id) on delete cascade,
  constraint import_rows_row_key unique (import_batch_id, sheet_name, row_number),
  constraint import_rows_row_number_check check (row_number >= 1),
  constraint import_rows_record_type_check check (record_type in ('WBS', 'ACTIVITY', 'RELATIONSHIP', 'PROGRESS', 'MILESTONE'))
);
create index import_rows_project_idx on public.import_rows (project_id);
create index import_rows_record_idx on public.import_rows (project_id, record_type, record_key);

create trigger import_rows_append_only before update or delete on public.import_rows
  for each row execute function app.reject_history_change();

comment on table public.import_rows is
  'Source rows of each committed import exactly as read from the Excel file (append-only). Keeps the original P6 data unchanged.';
comment on column public.import_rows.import_batch_id is 'Import batch the row belongs to.';
comment on column public.import_rows.sheet_name is 'Worksheet name in the source file.';
comment on column public.import_rows.row_number is 'Excel row number (1-based, header = row 1).';
comment on column public.import_rows.record_type is 'Kind of record the row describes.';
comment on column public.import_rows.record_key is 'Business key, e.g. Activity ID or "PRED→SUCC".';
comment on column public.import_rows.action is 'What the import did with the row.';
comment on column public.import_rows.raw is 'Cell values keyed by column header, as read (dates as ISO strings).';
comment on column public.import_rows.issues is 'Validation warnings for the row (rows with errors are never committed).';

call app.apply_project_policies('import_rows', 'can_edit_schedule', false, false);

-- ---------------------------------------------------------------------------
-- milestones: fields of the 05_Milestones sheet
-- ---------------------------------------------------------------------------
alter table public.milestones
  add column wbs_id         uuid,
  add column scheduled_date date,
  add column total_float    numeric(10, 2),
  add constraint milestones_wbs_fkey foreign key (project_id, wbs_id)
    references public.wbs (project_id, id) on delete set null (wbs_id);

comment on column public.milestones.wbs_id is 'WBS node of the milestone.';
comment on column public.milestones.scheduled_date is 'Current scheduled date from the latest schedule (P6 "Current Date").';
comment on column public.milestones.total_float is 'Total float (days) from the latest schedule.';

-- ---------------------------------------------------------------------------
-- Data date of the project after an import. projects can only be updated by a Project Admin,
-- so schedule editors move the data date through this checked function.
-- ---------------------------------------------------------------------------
create or replace function app.advance_project_data_date(p_project_id uuid, p_data_date date)
returns date
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_date date;
begin
  if not app.can_edit_schedule(p_project_id) then
    raise exception 'PERMISSION_DENIED: you cannot update the schedule of this project' using errcode = '42501';
  end if;
  update public.projects
     set current_data_date = greatest(coalesce(current_data_date, p_data_date), p_data_date)
   where id = p_project_id
  returning current_data_date into v_date;
  return v_date;
end;
$$;
comment on function app.advance_project_data_date(uuid, date) is
  'Moves projects.current_data_date forward to the imported data date (never backwards). Requires schedule edit permission.';
grant execute on function app.advance_project_data_date(uuid, date) to authenticated;
