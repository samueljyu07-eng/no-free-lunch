-- Minimal stand-in for what a Supabase project already has, so migrations can be
-- tested against a plain Postgres. NOT applied to the real project.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;

create schema auth;
create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text unique
);
-- Supabase reads the caller's user id from the JWT; tests set it per transaction.
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;

-- Newer Supabase projects do NOT grant the API roles access to new tables in
-- `public` by default, so neither does this stub: migrations must grant what
-- the app needs explicitly (see 20261211000300_grants.sql).
grant usage on schema public to anon, authenticated, service_role;
