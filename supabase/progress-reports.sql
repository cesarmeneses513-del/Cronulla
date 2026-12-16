-- Progress reports made from Data → Progress report: which ones were made, for which period, by
-- whom and with which defects (so any of them can be opened again). Run once in Supabase →
-- SQL Editor (safe to run again).
--
-- Administrators and Project Managers who see a building see and make its reports; only
-- administrators delete them (Project Managers hide them).

create table if not exists public.progress_reports (
  id bigint generated always as identity primary key,
  project_id text not null,
  number int not null,
  period_from date not null,
  period_to date not null,
  defect_ids jsonb not null default '[]'::jsonb,
  client text not null default '',
  prepared_by text not null default '',
  reviewed_by text not null default '',
  hidden boolean not null default false,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, number)
);

alter table public.progress_reports enable row level security;

drop policy if exists "progress reports read"   on public.progress_reports;
drop policy if exists "progress reports insert" on public.progress_reports;
drop policy if exists "progress reports update" on public.progress_reports;
drop policy if exists "progress reports delete" on public.progress_reports;
create policy "progress reports read" on public.progress_reports for select to authenticated
  using (public.can_see_project(project_id) and public.my_role() in ('admin', 'project_manager'));
create policy "progress reports insert" on public.progress_reports for insert to authenticated
  with check (public.can_see_project(project_id) and public.my_role() in ('admin', 'project_manager'));
create policy "progress reports update" on public.progress_reports for update to authenticated
  using (public.can_see_project(project_id) and public.my_role() in ('admin', 'project_manager'))
  with check (public.can_see_project(project_id) and public.my_role() in ('admin', 'project_manager'));
create policy "progress reports delete" on public.progress_reports for delete to authenticated
  using (public.is_admin());
