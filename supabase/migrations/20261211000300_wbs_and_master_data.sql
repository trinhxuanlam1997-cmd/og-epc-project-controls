-- =============================================================================
-- 0300 WBS AND MASTER DATA
-- Multi-level WBS, disciplines, areas, systems/subsystems, subcontractors.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- WBS (self-referencing hierarchy, unlimited levels)
-- ---------------------------------------------------------------------------
create table public.wbs (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects (id) on delete cascade,
  parent_id   uuid,
  code        text not null,
  name        text not null,
  level       smallint not null default 1,
  path        text not null default '',
  sort_order  integer not null default 0,
  phase       public.project_phase,
  p6_wbs_id   bigint,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint wbs_project_code_key unique (project_id, code),
  constraint wbs_project_id_id_key unique (project_id, id),
  constraint wbs_code_not_blank check (btrim(code) <> ''),
  constraint wbs_not_own_parent check (parent_id is null or parent_id <> id),
  constraint wbs_parent_fkey foreign key (project_id, parent_id)
    references public.wbs (project_id, id) on delete cascade
);
comment on table public.wbs is 'Work Breakdown Structure. Hierarchical (parent_id) with any number of levels; parent must belong to the same project.';
comment on column public.wbs.parent_id is 'Parent WBS node; NULL for a root node.';
comment on column public.wbs.level is 'Depth in the hierarchy (root = 1). Maintained by trigger.';
comment on column public.wbs.path is 'Materialised code path from the root, e.g. "GPP.C.A100". Maintained by trigger.';
comment on column public.wbs.p6_wbs_id is 'Primavera P6 wbs_id when imported from P6.';
create index wbs_parent_idx on public.wbs (project_id, parent_id);

-- Maintains level/path and rejects cycles in the hierarchy.
create or replace function app.wbs_maintain_hierarchy()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_parent public.wbs%rowtype;
begin
  if new.parent_id is null then
    new.level := 1;
    new.path := new.code;
    return new;
  end if;

  select * into v_parent from public.wbs where id = new.parent_id and project_id = new.project_id;
  if not found then
    raise exception 'MISSING_WBS: parent WBS % not found in project %', new.parent_id, new.project_id
      using errcode = '23503';
  end if;

  if tg_op = 'UPDATE' and exists (
    with recursive ancestors as (
      select w.id, w.parent_id from public.wbs w where w.id = new.parent_id
      union
      select w.id, w.parent_id from public.wbs w join ancestors a on w.id = a.parent_id
    )
    select 1 from ancestors where id = new.id
  ) then
    raise exception 'CIRCULAR_WBS: WBS % cannot be placed under its own descendant', new.code
      using errcode = '23514';
  end if;

  new.level := v_parent.level + 1;
  new.path := v_parent.path || '.' || new.code;
  return new;
end;
$$;

create trigger wbs_maintain_hierarchy before insert or update of parent_id, code on public.wbs
  for each row execute function app.wbs_maintain_hierarchy();

-- Refresh descendants when a node moves or is renamed.
create or replace function app.wbs_refresh_children()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.path is distinct from old.path or new.level is distinct from old.level then
    update public.wbs set code = code where parent_id = new.id;
  end if;
  return null;
end;
$$;

create trigger wbs_refresh_children after update of parent_id, code on public.wbs
  for each row execute function app.wbs_refresh_children();

create trigger wbs_set_updated_at before update on public.wbs
  for each row execute function app.set_updated_at();

-- ---------------------------------------------------------------------------
-- Disciplines
-- ---------------------------------------------------------------------------
create table public.disciplines (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  code       text not null,
  name       text not null,
  phase      public.project_phase not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint disciplines_project_code_key unique (project_id, code),
  constraint disciplines_project_id_id_key unique (project_id, id)
);
comment on table public.disciplines is 'Disciplines (Engineering, Procurement, Civil, Piping, Electrical, …) and the project phase they belong to.';
create trigger disciplines_set_updated_at before update on public.disciplines
  for each row execute function app.set_updated_at();

-- ---------------------------------------------------------------------------
-- Areas (optionally hierarchical: plant > unit > area)
-- ---------------------------------------------------------------------------
create table public.areas (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects (id) on delete cascade,
  parent_id   uuid,
  code        text not null,
  name        text not null,
  description text,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint areas_project_code_key unique (project_id, code),
  constraint areas_project_id_id_key unique (project_id, id),
  constraint areas_not_own_parent check (parent_id is null or parent_id <> id),
  constraint areas_parent_fkey foreign key (project_id, parent_id)
    references public.areas (project_id, id) on delete set null (parent_id)
);
comment on table public.areas is 'Plant areas / units / modules used to group progress geographically.';
create trigger areas_set_updated_at before update on public.areas
  for each row execute function app.set_updated_at();

-- ---------------------------------------------------------------------------
-- Systems / subsystems (completions & commissioning breakdown)
-- ---------------------------------------------------------------------------
create table public.systems (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects (id) on delete cascade,
  parent_id   uuid,
  area_id     uuid,
  code        text not null,
  name        text not null,
  description text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint systems_project_code_key unique (project_id, code),
  constraint systems_project_id_id_key unique (project_id, id),
  constraint systems_not_own_parent check (parent_id is null or parent_id <> id),
  constraint systems_parent_fkey foreign key (project_id, parent_id)
    references public.systems (project_id, id) on delete set null (parent_id),
  constraint systems_area_fkey foreign key (project_id, area_id)
    references public.areas (project_id, id) on delete set null (area_id)
);
comment on table public.systems is 'Systems and subsystems (parent_id) for pre-commissioning / commissioning progress.';
comment on column public.systems.parent_id is 'Parent system for a subsystem; NULL for a system.';
create trigger systems_set_updated_at before update on public.systems
  for each row execute function app.set_updated_at();

-- ---------------------------------------------------------------------------
-- Subcontractors
-- ---------------------------------------------------------------------------
create table public.subcontractors (
  id             uuid primary key default gen_random_uuid(),
  project_id     uuid not null references public.projects (id) on delete cascade,
  code           text not null,
  name           text not null,
  scope          text,
  contact_person text,
  is_active      boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint subcontractors_project_code_key unique (project_id, code),
  constraint subcontractors_project_id_id_key unique (project_id, id)
);
comment on table public.subcontractors is 'Subcontractors / responsible contractors for activities and manpower.';
create trigger subcontractors_set_updated_at before update on public.subcontractors
  for each row execute function app.set_updated_at();
