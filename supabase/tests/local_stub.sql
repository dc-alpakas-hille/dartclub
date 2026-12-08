-- Nur für lokale Tests: bildet die Supabase-Umgebung nach
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
create schema auth; create schema extensions;
create extension pgcrypto schema extensions;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
grant usage on schema public, auth, extensions to anon, authenticated, service_role;
grant execute on all functions in schema extensions to public;
alter default privileges in schema public grant select, insert, update, delete on tables to anon, authenticated, service_role;
do $$ begin execute format('alter database %I set search_path = public, extensions', current_database()); end $$;
