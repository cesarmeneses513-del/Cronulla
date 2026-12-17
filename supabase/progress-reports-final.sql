-- Final reports are frozen: when a report is marked Final, a copy of its data at that moment is
-- kept here, so it always comes out the same. Back to Draft clears it. Safe to run more than once.
alter table public.progress_reports add column if not exists snapshot jsonb;
