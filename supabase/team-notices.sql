-- Notices from the administrators to the team (the bell). Safe to run more than once.
create table if not exists public.team_notices (
  id          bigserial primary key,
  created_at  timestamptz not null default now(),
  author_id   uuid default auth.uid() references auth.users(id) on delete set null,
  author_name text not null default '',
  text        text not null check (length(trim(text)) > 0)
);

alter table public.team_notices enable row level security;

drop policy if exists "team_notices team read"    on public.team_notices;
drop policy if exists "team_notices admin insert" on public.team_notices;
drop policy if exists "team_notices admin delete" on public.team_notices;
-- The team reads them (clients don't); only administrators send and delete.
create policy "team_notices team read"    on public.team_notices for select to authenticated using (public.my_role() not in ('', 'client'));
create policy "team_notices admin insert" on public.team_notices for insert to authenticated with check (public.is_admin());
create policy "team_notices admin delete" on public.team_notices for delete to authenticated using (public.is_admin());

-- New notices arrive live.
do $$
begin
  alter publication supabase_realtime add table public.team_notices;
exception when duplicate_object then null;
end $$;
