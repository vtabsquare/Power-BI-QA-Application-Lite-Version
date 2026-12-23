-- PBI QA Suite desktop sync: Supabase PostgREST + Row-Level Security
-- Run once in the Supabase SQL editor (project owner). Safe to re-run.
--
-- The desktop app syncs finished jobs with the public anon key + the signed-in user's JWT.
-- RLS limits every row to user_id = auth.uid(). The web backend on Render connects with the
-- database owner role through DATABASE_URL, which bypasses RLS, so it keeps working unchanged.

create table if not exists public.jobs (
    id                   varchar(36) primary key,
    user_id              uuid not null,
    method               varchar(50),
    source               varchar(500),
    status               varchar(50) default 'queued',
    progress             integer default 0,
    current_step         varchar(255) default '',
    started_at           timestamptz,
    completed_at         timestamptz,
    summary_total        integer default 0,
    summary_passed       integer default 0,
    summary_failed       integer default 0,
    summary_warnings     integer default 0,
    report_pdf_path      varchar(500),
    report_html_path     varchar(500),
    layout_str           text,
    excluded_counts_str  text
);
create index if not exists ix_jobs_user_id on public.jobs (user_id);

create table if not exists public.rule_violations (
    id               serial primary key,
    job_id           varchar(36) references public.jobs(id) on delete cascade,
    category         varchar(100),
    target           varchar(255),
    status           varchar(50),
    message          text,
    suggested_fix    text,
    screenshot_url   varchar(500),
    screenshot_note  text,
    page_name        varchar(255),
    visual_id        varchar(255),
    visual_title     varchar(255)
);
create index if not exists ix_rule_violations_job_id on public.rule_violations (job_id);

alter table public.jobs enable row level security;
alter table public.rule_violations enable row level security;

-- jobs: a user can only see and write their own rows
drop policy if exists "jobs_select_own" on public.jobs;
create policy "jobs_select_own" on public.jobs
    for select to authenticated using (user_id = auth.uid());

drop policy if exists "jobs_insert_own" on public.jobs;
create policy "jobs_insert_own" on public.jobs
    for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "jobs_update_own" on public.jobs;
create policy "jobs_update_own" on public.jobs
    for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "jobs_delete_own" on public.jobs;
create policy "jobs_delete_own" on public.jobs
    for delete to authenticated using (user_id = auth.uid());

-- rule_violations: allowed when the parent job belongs to the user
drop policy if exists "violations_select_own" on public.rule_violations;
create policy "violations_select_own" on public.rule_violations
    for select to authenticated
    using (exists (select 1 from public.jobs j where j.id = rule_violations.job_id and j.user_id = auth.uid()));

drop policy if exists "violations_insert_own" on public.rule_violations;
create policy "violations_insert_own" on public.rule_violations
    for insert to authenticated
    with check (exists (select 1 from public.jobs j where j.id = rule_violations.job_id and j.user_id = auth.uid()));

drop policy if exists "violations_delete_own" on public.rule_violations;
create policy "violations_delete_own" on public.rule_violations
    for delete to authenticated
    using (exists (select 1 from public.jobs j where j.id = rule_violations.job_id and j.user_id = auth.uid()));

grant select, insert, update, delete on public.jobs to authenticated;
grant select, insert, delete on public.rule_violations to authenticated;
grant usage, select on sequence public.rule_violations_id_seq to authenticated;

-- Admins: grant the role server-side (cannot be self-assigned by users), e.g.
--   update auth.users set raw_app_meta_data = raw_app_meta_data || '{"role":"admin"}' where email = 'you@company.com';
