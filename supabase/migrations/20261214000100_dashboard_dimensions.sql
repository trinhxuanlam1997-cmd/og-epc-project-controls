-- =============================================================================
-- Phase 5 — Dashboard dimensions
--   * areas.area_type: Unit / Zone / Module hierarchy for area progress
--   * manpower_updates: forecast headcount; actual headcount is blank for future weeks
-- =============================================================================

create type public.area_type as enum ('UNIT', 'ZONE', 'MODULE', 'AREA');
comment on type public.area_type is 'Kind of area: UNIT (process / utility unit), ZONE (group of units), MODULE (prefabricated / offshore module), AREA (other).';

alter table public.areas add column area_type public.area_type not null default 'AREA';
comment on column public.areas.area_type is 'Unit / Zone / Module classification used by the area progress dashboard (parent_id gives the hierarchy).';

alter table public.manpower_updates
  alter column actual_headcount drop default,
  alter column actual_headcount drop not null,
  add column forecast_headcount integer,
  add constraint manpower_updates_forecast_check check (forecast_headcount is null or forecast_headcount >= 0);

comment on column public.manpower_updates.actual_headcount is 'Actual headcount on the report date (blank for future weeks).';
comment on column public.manpower_updates.forecast_headcount is 'Forecast headcount from the current schedule (future weeks).';
