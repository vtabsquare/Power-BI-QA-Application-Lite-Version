-- PBI QA Suite Web Lite: close the server-only tables to the public API.
-- Run once in the Supabase SQL editor after desktop_sync_rls.sql, and after the web app has
-- started once against this database (it creates the tables). Safe to re-run.
--
-- The web backend creates these tables in the public schema. Without row-level security, Supabase
-- can expose them to anyone holding the public anon key. No policies are added on purpose: only
-- the web backend (database owner, not limited by RLS) needs them.
alter table if exists public.app_users    enable row level security;
alter table if exists public.app_settings enable row level security;
alter table if exists public.audit_logs   enable row level security;
alter table if exists public.sync_state   enable row level security;
