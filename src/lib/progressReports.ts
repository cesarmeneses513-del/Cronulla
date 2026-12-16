import { supabase } from './supabase';
import type { ReportSettings } from './progressReport';

// The progress reports made for a building (supabase/progress-reports.sql).
export interface SavedReport {
  id: number;
  project_id: string;
  number: number;
  period_from: string; // yyyy-mm-dd
  period_to: string;
  defect_ids: string[];
  client: string;
  prepared_by: string;
  reviewed_by: string;
  hidden: boolean;
  // supabase/progress-reports-editor.sql (missing until it is run).
  settings?: Partial<ReportSettings>;
  status?: 'draft' | 'final';
  created_at: string;
  updated_at: string;
}

// null when they can't be read (table not created yet, offline).
export async function fetchReports(projectId: string): Promise<SavedReport[] | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('progress_reports')
    .select('*')
    .eq('project_id', projectId)
    .order('number', { ascending: false });
  return error ? null : (data as SavedReport[]);
}

// Made again with the same number: that issue is updated. Returns the saved report (null on error).
export async function saveReport(
  r: Omit<SavedReport, 'id' | 'hidden' | 'created_at' | 'updated_at' | 'settings' | 'status'>
): Promise<SavedReport | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('progress_reports')
    .upsert({ ...r, hidden: false, updated_at: new Date().toISOString() }, { onConflict: 'project_id,number' })
    .select()
    .single();
  return error ? null : (data as SavedReport);
}

// The editor's changes. 'missing' when the editor columns aren't there yet (SQL not run).
export async function updateReport(
  id: number,
  patch: Partial<Omit<SavedReport, 'id' | 'project_id' | 'created_at'>>
): Promise<'ok' | 'missing' | 'error'> {
  if (!supabase) return 'error';
  const { error } = await supabase
    .from('progress_reports')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', id);
  if (!error) return 'ok';
  return /settings|status/.test(error.message || '') ? 'missing' : 'error';
}

export async function setReportHidden(id: number, hidden: boolean): Promise<boolean> {
  if (!supabase) return false;
  const { error } = await supabase.from('progress_reports').update({ hidden }).eq('id', id);
  return !error;
}

// Administrators only (the others hide them).
export async function deleteReport(id: number): Promise<boolean> {
  if (!supabase) return false;
  const { error } = await supabase.from('progress_reports').delete().eq('id', id);
  return !error;
}
