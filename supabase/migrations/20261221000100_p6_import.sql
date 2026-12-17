-- Phase 11: Primavera P6 (XER / XML) import.
--
-- The P6 file goes through the same import pipeline as Excel (validate → preview → commit, one
-- transaction, import_batches with the SHA-256 hash of the WHOLE file). In addition, the source
-- records of the P6 tables the application uses (PROJECT, CALENDAR, PROJWBS, TASK, TASKPRED — or
-- the XML elements Project, Calendar, WBS, Activity, Relationship) are kept exactly as received
-- in p6_raw_records. The table is append-only: P6 data is never changed by the application.

create table public.p6_raw_records (
  id              uuid primary key default gen_random_uuid(),
  project_id      uuid not null references public.projects (id) on delete cascade,
  import_batch_id uuid not null,
  p6_table        text not null,
  line_number     integer not null,
  p6_object_id    text,
  record_key      text,
  raw             jsonb not null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint p6_raw_records_batch_fkey foreign key (project_id, import_batch_id)
    references public.import_batches (project_id, id) on delete cascade,
  constraint p6_raw_records_row_key unique (import_batch_id, p6_table, line_number),
  constraint p6_raw_records_line_check check (line_number >= 1),
  constraint p6_raw_records_table_check check (p6_table in (
    'PROJECT', 'CALENDAR', 'PROJWBS', 'TASK', 'TASKPRED',
    'Project', 'Calendar', 'WBS', 'Activity', 'Relationship'
  ))
);
create index p6_raw_records_batch_idx on public.p6_raw_records (import_batch_id);
create index p6_raw_records_record_idx on public.p6_raw_records (project_id, p6_table, record_key);

create trigger p6_raw_records_append_only before update or delete on public.p6_raw_records
  for each row execute function app.reject_history_change();

comment on table public.p6_raw_records is
  'Primavera P6 source records of each committed P6 import exactly as read (append-only). Only the tables the application uses are kept; import_batches.file_hash identifies the whole file.';
comment on column public.p6_raw_records.import_batch_id is 'Import batch (source_type P6_XER / P6_XML) the record came with.';
comment on column public.p6_raw_records.p6_table is 'XER table (PROJECT, CALENDAR, PROJWBS, TASK, TASKPRED) or XML element (Project, Calendar, WBS, Activity, Relationship).';
comment on column public.p6_raw_records.line_number is 'XER: line number in the file; XML: position of the element among elements of the same kind (1-based).';
comment on column public.p6_raw_records.p6_object_id is 'P6 object id (task_id, wbs_id, clndr_id, ObjectId…).';
comment on column public.p6_raw_records.record_key is 'Business key: Activity ID, WBS code, calendar name or "PRED → SUCC".';
comment on column public.p6_raw_records.raw is 'Field values as received (XER: text by field name; XML: child elements).';

-- Row Level Security, statement-level form (see 20261219000100_performance.sql).
alter table public.p6_raw_records enable row level security;
create policy p6_raw_records_select_members on public.p6_raw_records for select to authenticated
  using (project_id = any ((select app.viewable_project_ids())::uuid[]));
create policy p6_raw_records_insert on public.p6_raw_records for insert to authenticated
  with check (project_id = any ((select app.permitted_project_ids('can_import_schedule'))::uuid[]));
grant select, insert on public.p6_raw_records to authenticated;

comment on column public.project_calendars.p6_calendar_id is
  'Primavera P6 clndr_id / Calendar ObjectId when the calendar was imported (or last updated) from a P6 file.';
