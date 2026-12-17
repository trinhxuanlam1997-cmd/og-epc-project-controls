-- =============================================================================
-- Phase 12 — Material readiness and risk register
--   * material_items: material take-off (MTO) items, each linked to the activity that needs them
--   * material_transactions: receipts / issues / returns per date (append-only; a mistake is
--     corrected by a reversal entry, never by editing or deleting the original)
--   * risk_reviews: every assessment of a risk (probability, impact, status…) per review date
--     (append-only) — risk trend and the 5x5 matrix at any data date
--   * risk_actions: mitigation actions of a risk (owner, due date, status)
-- Policies follow the statement-level form of 20261219000100_performance.sql.
-- =============================================================================

create type public.material_category as enum ('PIPE', 'FITTING', 'VALVE', 'FLANGE_BOLTING', 'STEEL', 'CABLE', 'INSTRUMENT', 'EQUIPMENT', 'CIVIL', 'BULK', 'OTHER');
comment on type public.material_category is 'Material group of an MTO item.';
create type public.material_transaction_kind as enum ('RECEIPT', 'ISSUE', 'RETURN');
comment on type public.material_transaction_kind is 'RECEIPT: received at site store; ISSUE: issued from the store to construction; RETURN: returned from construction to the store.';

create table public.material_items (
  id                uuid primary key default gen_random_uuid(),
  project_id        uuid not null references public.projects (id) on delete cascade,
  activity_id       uuid not null,
  code              text not null,
  description       text not null,
  category          public.material_category not null,
  uom               text not null,
  required_quantity numeric(14, 3) not null,
  need_date         date,
  supplier          text,
  po_number         text,
  po_date           date,
  eta               date,
  remarks           text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint material_items_project_id_id_key unique (project_id, id),
  constraint material_items_code_key unique (project_id, code),
  constraint material_items_activity_fkey foreign key (project_id, activity_id)
    references public.activities (project_id, id) on delete restrict,
  constraint material_items_required_check check (required_quantity > 0),
  constraint material_items_uom_check check (uom in ('NOS', 'SET', 'METER', 'KG', 'TON', 'M2', 'M3', 'LOT', 'DI')),
  constraint material_items_code_check check (length(btrim(code)) between 1 and 60)
);
create index material_items_activity_idx on public.material_items (activity_id);
comment on table public.material_items is 'Material take-off (MTO) items. Each item is needed by one activity (discipline, area and WBS come from the activity).';
comment on column public.material_items.activity_id is 'Activity that needs the material.';
comment on column public.material_items.code is 'Material item code (tag / item number), unique in the project.';
comment on column public.material_items.description is 'Material description.';
comment on column public.material_items.category is 'Material group.';
comment on column public.material_items.uom is 'Unit of measure: NOS, SET, METER, KG, TON, M2, M3, LOT, DI.';
comment on column public.material_items.required_quantity is 'Quantity required (MTO).';
comment on column public.material_items.need_date is 'Date the material is needed at site when entered; blank = start of the activity (website CPM).';
comment on column public.material_items.supplier is 'Supplier / vendor.';
comment on column public.material_items.po_number is 'Purchase order number.';
comment on column public.material_items.po_date is 'Purchase order date.';
comment on column public.material_items.eta is 'Expected delivery date at site (latest forecast).';
comment on column public.material_items.remarks is 'Free-text remarks.';

create table public.material_transactions (
  id               uuid primary key default gen_random_uuid(),
  project_id       uuid not null,
  material_id      uuid not null,
  kind             public.material_transaction_kind not null,
  transaction_date date not null,
  quantity         numeric(14, 3) not null,
  reference        text,
  remarks          text,
  reverses_id      uuid,
  entered_by       uuid default auth.uid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint material_transactions_project_id_id_key unique (project_id, id),
  constraint material_transactions_material_fkey foreign key (project_id, material_id)
    references public.material_items (project_id, id) on delete restrict,
  constraint material_transactions_reverses_fkey foreign key (project_id, reverses_id)
    references public.material_transactions (project_id, id) on delete restrict,
  constraint material_transactions_reverses_key unique (reverses_id),
  constraint material_transactions_quantity_check check (quantity > 0),
  constraint material_transactions_not_self check (reverses_id is null or reverses_id <> id)
);
create index material_transactions_material_idx on public.material_transactions (material_id, transaction_date);
create index material_transactions_project_date_idx on public.material_transactions (project_id, transaction_date);
comment on table public.material_transactions is 'Material movements per date (append-only). A reversal entry (reverses_id) cancels a wrong entry; nothing is edited or deleted.';
comment on column public.material_transactions.material_id is 'Material item.';
comment on column public.material_transactions.kind is 'RECEIPT, ISSUE or RETURN (a reversal has the kind of the entry it cancels).';
comment on column public.material_transactions.transaction_date is 'Date of the movement (not after the project data date).';
comment on column public.material_transactions.quantity is 'Quantity moved (positive; a reversal subtracts it).';
comment on column public.material_transactions.reference is 'Document reference: MRR, MIV, delivery note…';
comment on column public.material_transactions.remarks is 'Free-text remarks.';
comment on column public.material_transactions.reverses_id is 'Entry cancelled by this reversal (each entry can be reversed once).';
comment on column public.material_transactions.entered_by is 'User who entered the movement.';

-- A reversal must cancel an original entry of the same material and kind, with the same quantity.
create or replace function app.check_material_reversal()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_original public.material_transactions;
begin
  if new.reverses_id is null then
    return new;
  end if;
  select * into v_original from public.material_transactions where id = new.reverses_id;
  if v_original.id is null or v_original.reverses_id is not null
     or v_original.material_id <> new.material_id or v_original.kind <> new.kind or v_original.quantity <> new.quantity then
    raise exception 'INVALID_REVERSAL: a reversal must cancel an original entry of the same material, kind and quantity'
      using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger material_transactions_check_reversal before insert on public.material_transactions
  for each row execute function app.check_material_reversal();
create trigger material_transactions_append_only before update or delete on public.material_transactions
  for each row execute function app.reject_history_change();

-- ---------------------------------------------------------------------------
-- Risk register: reviews (history) and mitigation actions
-- ---------------------------------------------------------------------------
alter table public.risks add constraint risks_project_id_id_key unique (project_id, id);

create table public.risk_reviews (
  id                   uuid primary key default gen_random_uuid(),
  project_id           uuid not null,
  risk_id              uuid not null,
  review_date          date not null,
  probability          smallint not null,
  impact               smallint not null,
  risk_score           smallint generated always as (probability * impact) stored,
  status               public.risk_status not null,
  schedule_impact_days numeric(8, 2),
  cost_impact          numeric(16, 2),
  notes                text,
  reviewed_by          uuid default auth.uid(),
  reviewed_by_name     text,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint risk_reviews_risk_fkey foreign key (project_id, risk_id)
    references public.risks (project_id, id) on delete restrict,
  constraint risk_reviews_probability_check check (probability between 1 and 5),
  constraint risk_reviews_impact_check check (impact between 1 and 5),
  constraint risk_reviews_impacts_check check (
    (schedule_impact_days is null or schedule_impact_days >= 0) and (cost_impact is null or cost_impact >= 0)
  )
);
create index risk_reviews_risk_idx on public.risk_reviews (risk_id, review_date, created_at);
create index risk_reviews_project_date_idx on public.risk_reviews (project_id, review_date);
create trigger risk_reviews_append_only before update or delete on public.risk_reviews
  for each row execute function app.reject_history_change();
comment on table public.risk_reviews is 'Assessment history of each risk (append-only): the latest review on or before a date gives the risk at that date.';
comment on column public.risk_reviews.risk_id is 'Risk.';
comment on column public.risk_reviews.review_date is 'Date of the assessment.';
comment on column public.risk_reviews.probability is 'Probability 1–5 at the review.';
comment on column public.risk_reviews.impact is 'Impact 1–5 at the review.';
comment on column public.risk_reviews.risk_score is 'probability x impact (1–25), generated.';
comment on column public.risk_reviews.status is 'Risk status at the review.';
comment on column public.risk_reviews.schedule_impact_days is 'Estimated schedule impact if the risk occurs (calendar days).';
comment on column public.risk_reviews.cost_impact is 'Estimated cost impact if the risk occurs.';
comment on column public.risk_reviews.notes is 'Review notes.';
comment on column public.risk_reviews.reviewed_by is 'User who recorded the review.';
comment on column public.risk_reviews.reviewed_by_name is 'Display name of the reviewer.';

-- Risks that already exist get one review: their current assessment, dated when identified
-- (and the closing date for closed risks). History before this migration is not known.
insert into public.risk_reviews (project_id, risk_id, review_date, probability, impact, status, schedule_impact_days, cost_impact, notes, reviewed_by)
select project_id, id, identified_date, probability, impact, case when status = 'CLOSED' then 'OPEN' else status end, schedule_impact_days, cost_impact,
       'Initial assessment recorded when the review history was introduced', null
from public.risks;
insert into public.risk_reviews (project_id, risk_id, review_date, probability, impact, status, schedule_impact_days, cost_impact, notes, reviewed_by)
select project_id, id, closed_date, probability, impact, 'CLOSED', schedule_impact_days, cost_impact,
       'Closure recorded when the review history was introduced', null
from public.risks where status = 'CLOSED';

create type public.risk_action_status as enum ('OPEN', 'IN_PROGRESS', 'DONE', 'CANCELLED');

create table public.risk_actions (
  id             uuid primary key default gen_random_uuid(),
  project_id     uuid not null,
  risk_id        uuid not null,
  action         text not null,
  owner          text not null,
  due_date       date not null,
  status         public.risk_action_status not null default 'OPEN',
  completed_date date,
  remarks        text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint risk_actions_risk_fkey foreign key (project_id, risk_id)
    references public.risks (project_id, id) on delete cascade,
  constraint risk_actions_completed_check check ((status in ('DONE', 'CANCELLED')) = (completed_date is not null))
);
create index risk_actions_risk_idx on public.risk_actions (risk_id);
create index risk_actions_project_status_idx on public.risk_actions (project_id, status);
comment on table public.risk_actions is 'Mitigation actions of a risk.';
comment on column public.risk_actions.risk_id is 'Risk mitigated by the action.';
comment on column public.risk_actions.action is 'Mitigation action.';
comment on column public.risk_actions.owner is 'Action owner.';
comment on column public.risk_actions.due_date is 'Date the action must be completed.';
comment on column public.risk_actions.status is 'OPEN, IN_PROGRESS, DONE or CANCELLED.';
comment on column public.risk_actions.completed_date is 'Date the action was completed or cancelled (required then).';
comment on column public.risk_actions.remarks is 'Free-text remarks / progress notes.';

-- ---------------------------------------------------------------------------
-- updated_at, audit, Row Level Security (statement-level form)
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
  v_append_only constant text[] := array['material_transactions', 'risk_reviews'];
begin
  foreach t in array array['material_items', 'material_transactions', 'risk_reviews', 'risk_actions'] loop
    execute format('create trigger %I before update on public.%I for each row execute function app.set_updated_at()', t || '_set_updated_at', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function app.audit_row()', t || '_audit', t);
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'create policy %I on public.%I for select to authenticated using (project_id = any ((select app.viewable_project_ids())::uuid[]))',
      t || '_select_members', t);
    execute format(
      'create policy %I on public.%I for insert to authenticated with check (project_id = any ((select app.permitted_project_ids(%L))::uuid[]))',
      t || '_insert', t, 'can_manage_controls');
    if not t = any (v_append_only) then
      execute format(
        'create policy %I on public.%I for update to authenticated using (project_id = any ((select app.permitted_project_ids(%L))::uuid[])) with check (project_id = any ((select app.permitted_project_ids(%L))::uuid[]))',
        t || '_update', t, 'can_manage_controls', 'can_manage_controls');
      execute format(
        'create policy %I on public.%I for delete to authenticated using (project_id = any ((select app.permitted_project_ids(%L))::uuid[]))',
        t || '_delete', t, 'can_manage_controls');
      execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    else
      execute format('grant select, insert on public.%I to authenticated', t);
    end if;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Excel import of site & register data: raw rows keep their register type.
-- ---------------------------------------------------------------------------
alter table public.import_rows drop constraint import_rows_record_type_check;
alter table public.import_rows add constraint import_rows_record_type_check check (record_type in (
  'WBS', 'ACTIVITY', 'RELATIONSHIP', 'PROGRESS', 'MILESTONE',
  'QUANTITY_PROGRESS', 'MANPOWER', 'SITE_RECORDS', 'EQUIPMENT', 'MATERIAL_ITEMS', 'MATERIAL_MOVEMENTS', 'RISKS'
));
