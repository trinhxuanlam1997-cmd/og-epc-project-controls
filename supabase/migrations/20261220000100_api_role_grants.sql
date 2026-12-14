-- Explicit table / sequence privileges for the `authenticated` role.
--
-- The app runs every request as role `authenticated` (withUserTransaction) and Row Level Security
-- decides which rows it may read or write. Earlier migrations relied on Supabase's default
-- privileges (tables in public granted to the API roles automatically). Newer Supabase projects no
-- longer grant these by default, so the privileges are stated here explicitly.
-- `anon` gets nothing: the app never queries the database as anon.

do $$
declare
  v_missing text;
begin
  -- Safety: never grant on a table without Row Level Security.
  select string_agg(c.relname, ', ' order by c.relname) into v_missing
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity;
  if v_missing is not null then
    raise exception 'Tables without row level security in public: %', v_missing;
  end if;
end;
$$;

grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- Tables created by later migrations get the same privileges (they must enable RLS as well).
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant usage, select on sequences to authenticated;
