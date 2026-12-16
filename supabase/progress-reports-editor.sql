-- Report editor: each report keeps its own settings (sections in the PDF, text size, quantities,
-- the Programme / Next period / Risks texts) and its status (draft or final).
-- Safe to run more than once.
alter table public.progress_reports add column if not exists settings jsonb not null default '{}'::jsonb;
alter table public.progress_reports add column if not exists status text not null default 'draft';
