-- Notifications (the bell): what each person has already read, so it is the same on every device.
-- Safe to run more than once.
create table if not exists public.notification_state (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  seen_before timestamptz,            -- everything up to here is read ("Mark all as read")
  read_ids    text[] not null default '{}',
  updated_at  timestamptz not null default now()
);

alter table public.notification_state enable row level security;

drop policy if exists "notification_state own read"   on public.notification_state;
drop policy if exists "notification_state own insert" on public.notification_state;
drop policy if exists "notification_state own update" on public.notification_state;
create policy "notification_state own read"   on public.notification_state for select to authenticated using (user_id = auth.uid());
create policy "notification_state own insert" on public.notification_state for insert to authenticated with check (user_id = auth.uid());
create policy "notification_state own update" on public.notification_state for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
