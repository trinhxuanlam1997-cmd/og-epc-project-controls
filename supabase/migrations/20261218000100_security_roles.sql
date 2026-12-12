-- =============================================================================
-- 20261218000100 SECURITY ROLES AND PERMISSIONS (enumerations)
-- New project roles and the configurable permission list. Kept in its own
-- migration: PostgreSQL only allows a new enum value to be used after the
-- transaction that added it has committed (used in 20261218000200).
-- =============================================================================

alter type public.project_role add value if not exists 'DISCIPLINE_ENGINEER';
alter type public.project_role add value if not exists 'VIEWER';

create type public.app_permission as enum (
  'VIEW_PROJECT',
  'IMPORT_SCHEDULE',
  'UPDATE_PROGRESS',
  'EDIT_ACTIVITIES',
  'EDIT_BASELINE',
  'APPROVE_REPORTS',
  'MANAGE_USERS',
  'EXPORT_DATA'
);
comment on type public.app_permission is 'Permission granted to a project role (configured in role_permissions by a Super Admin).';
