import { supabase } from './supabase';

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

// Made again with the same number: that issue is updated.
export async function saveReport(r: Omit<SavedReport, 'id' | 'hidden' | 'created_at' | 'updated_at'>): Promise<boolean> {
  if (!supabase) return false;
  const { error } = await supabase
    .from('progress_reports')
    .upsert({ ...r, hidden: false, updated_at: new Date().toISOString() }, { onConflict: 'project_id,number' });
  return !error;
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
