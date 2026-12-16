-- New projects made from the web (Projects → New project) and each project's grid: its stages
-- (faces) and the drops and levels of each, e.g.
--   [{"stage": "STAGE 1", "drops": "1-6", "levels": "G, 1-5"}, …]
-- Run once in Supabase → SQL Editor (safe to run again).
--
-- Administrators already create and edit projects (policy "projects admin"); a project made
-- from the web is editable, so the people given it (Data → Users → Buildings) add defects and
-- photos there.

alter table public.projects add column if not exists grid jsonb not null default '[]'::jsonb;
