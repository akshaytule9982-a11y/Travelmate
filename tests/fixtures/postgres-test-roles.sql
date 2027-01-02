-- Ephemeral CI PostgreSQL 16 pre-migration role bootstrap (Phase 3.5.15).
-- Creates Supabase-compatible roles without relying on implicit default grants.
-- NEVER run this script against a Supabase project or production database.
--
-- Usage:
--   psql -h 127.0.0.1 -U postgres -d travelmate_test \
--     -v ON_ERROR_STOP=1 -v authenticator_pw="$PGRST_AUTHENTICATOR_PW" \
--     -f tests/fixtures/postgres-test-roles.sql

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin noinherit bypassrls;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticator') then
    create role authenticator login noinherit;
  end if;
end $$;

-- Assign ephemeral per-run password passed via psql variable.
alter role authenticator with password :'authenticator_pw';

-- Allow PostgREST's authenticator login role to SET LOCAL ROLE from JWT claims.
grant anon to authenticator;
grant authenticated to authenticator;
grant service_role to authenticator;

-- Least-privilege public schema access: USAGE only (no CREATE grant).
revoke all on schema public from public;
grant usage on schema public to anon, authenticated, service_role;
