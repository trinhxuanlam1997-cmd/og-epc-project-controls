-- Local stand-in for Supabase Auth (GoTrue) used by the PGlite development database and tests.
-- Idempotent: applied at every start of the local database, after the migrations.
-- NEVER run this file against a real Supabase project (Supabase Auth owns the auth schema there).
--
-- Passwords: only a scrypt hash is stored (auth.users.encrypted_password, like GoTrue's bcrypt hash).
-- Sessions and reset tokens: only the SHA-256 hash of the token is stored; the token itself lives in
-- an HttpOnly cookie / the reset link.
alter table auth.users add column if not exists encrypted_password text;
alter table auth.users add column if not exists raw_user_meta_data jsonb not null default '{}'::jsonb;
alter table auth.users add column if not exists last_sign_in_at timestamptz;
alter table auth.users add column if not exists created_at timestamptz not null default now();

create table if not exists auth.local_sessions (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users (id) on delete cascade,
  token_hash      text not null unique,
  created_at      timestamptz not null default now(),
  last_seen_at    timestamptz not null default now(),
  idle_expires_at timestamptz not null,
  expires_at      timestamptz not null,
  revoked_at      timestamptz,
  ip_address      text,
  user_agent      text
);
create index if not exists local_sessions_user_idx on auth.local_sessions (user_id);

create table if not exists auth.local_password_resets (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at    timestamptz
);

-- The API roles never read these tables (only the server, as owner).
revoke all on auth.local_sessions, auth.local_password_resets from anon, authenticated;
