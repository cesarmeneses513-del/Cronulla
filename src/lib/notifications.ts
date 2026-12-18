import { supabase } from './supabase';
import { DefectItem } from '../types/inspection';
import { HistoryRecord } from './history';

// The bell: what the clients write on the defects (their comments) and the notices the
// administrators send to the team.

// How far back the clients' comments are shown.
const CLIENT_DAYS = 60;
const DAY = 86400000;

export type AlertKind = 'client' | 'notice';
export interface Alert {
  id: string;
  kind: AlertKind;
  at: number; // ms
  defectId?: string;
  noticeId?: number;
  // What the bell shows; built with the translations by the caller.
  data: Record<string, string | number>;
}

export const whereOf = (d: DefectItem) => `${String(d.orientation || '').replace(/^STAGE\s*/i, 'Stage ')} / D${d.drop} / L${d.level}`;

const isClientComment = (r: HistoryRecord) =>
  r.action === 'edit' && r.details?.key === 'clientComment' && !!String(r.details?.to || '').trim();

// The clients' comments on this project's defects (the newest per defect).
export function clientAlerts(history: HistoryRecord[], items: DefectItem[]): Alert[] {
  const byId = new Map(items.map(d => [d.id, d]));
  const seen = new Set<string>();
  const out: Alert[] = [];
  history.forEach(r => {
    if (!isClientComment(r) || !r.defect_id || !r.created_at) return;
    const d = byId.get(r.defect_id);
    if (!d || seen.has(d.id) || !d.clientComment?.trim()) return; // another project, deleted, an older comment, or removed since
    seen.add(d.id);
    const text = String(r.details.to).trim();
    out.push({
      id: `client-${r.id}`,
      kind: 'client',
      at: new Date(r.created_at).getTime(),
      defectId: d.id,
      data: { no: d.rowNo, where: whereOf(d), defect: d.defect, who: d.clientCommentBy || r.user_name || '—', text: text.length > 140 ? `${text.slice(0, 140)}…` : text },
    });
  });
  return out;
}

export async function fetchClientComments(): Promise<HistoryRecord[]> {
  if (!supabase) return [];
  const since = new Date(Date.now() - CLIENT_DAYS * DAY).toISOString();
  const { data, error } = await supabase
    .from('defect_history')
    .select('id,created_at,user_name,action,defect_id,row_no,details')
    .gte('created_at', since)
    .eq('action', 'edit')
    .eq('details->>key', 'clientComment')
    .order('created_at', { ascending: false })
    .limit(500);
  return error ? [] : (data as HistoryRecord[]);
}
export const isClientRecord = isClientComment;

// ── Notices to the team (supabase/team-notices.sql).
export interface Notice {
  id: number;
  created_at: string;
  author_name: string;
  text: string;
}
export const noticeAlert = (n: Notice): Alert => ({
  id: `notice-${n.id}`,
  kind: 'notice',
  at: new Date(n.created_at).getTime(),
  noticeId: n.id,
  data: { who: n.author_name || '—', text: n.text },
});

export async function fetchNotices(): Promise<Notice[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('team_notices')
    .select('id,created_at,author_name,text')
    .order('created_at', { ascending: false })
    .limit(100);
  return error ? [] : (data as Notice[]);
}

// 'missing': the table isn't there yet (run supabase/team-notices.sql).
export async function sendNotice(text: string, authorName: string): Promise<Notice | 'missing' | 'error'> {
  if (!supabase) return 'error';
  const { data, error } = await supabase
    .from('team_notices')
    .insert({ text: text.trim(), author_name: authorName })
    .select('id,created_at,author_name,text')
    .single();
  if (error) return /team_notices|relation|schema cache/i.test(error.message) ? 'missing' : 'error';
  return data as Notice;
}

export async function deleteNotice(id: number): Promise<boolean> {
  if (!supabase) return false;
  const { error } = await supabase.from('team_notices').delete().eq('id', id);
  return !error;
}

let channelNo = 0;
export function subscribeToNotices(onChange: () => void): () => void {
  const client = supabase;
  if (!client) return () => {};
  const channel = client
    .channel(`team-notices-${++channelNo}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'team_notices' }, () => onChange())
    .subscribe();
  return () => {
    client.removeChannel(channel);
  };
}

// ── What each person has read (supabase/notifications.sql; on this device when it can't be saved).
export interface ReadState {
  // Everything up to here counts as read ("Mark all as read").
  seenBefore: number;
  read: string[];
}
const localKey = (user: string) => `cronulla_notif_${user}`;
const readLocal = (user: string): ReadState | null => {
  try {
    const s = JSON.parse(localStorage.getItem(localKey(user)) || 'null');
    return s && typeof s.seenBefore === 'number' ? s : null;
  } catch {
    return null;
  }
};
// The first time: only the last day counts as new.
const fresh = (): ReadState => ({ seenBefore: Date.now() - DAY, read: [] });

export async function loadReadState(userId: string | null, user: string): Promise<ReadState> {
  const local = readLocal(user);
  if (supabase && userId) {
    const { data, error } = await supabase.from('notification_state').select('seen_before,read_ids').eq('user_id', userId).maybeSingle();
    if (!error && data) return { seenBefore: data.seen_before ? new Date(data.seen_before).getTime() : 0, read: data.read_ids || [] };
  }
  return local || fresh();
}

export async function saveReadState(userId: string | null, user: string, s: ReadState): Promise<void> {
  const state = { seenBefore: s.seenBefore, read: s.read.slice(-300) };
  try {
    localStorage.setItem(localKey(user), JSON.stringify(state));
  } catch {}
  if (supabase && userId) {
    await supabase.from('notification_state').upsert({
      user_id: userId,
      seen_before: new Date(state.seenBefore).toISOString(),
      read_ids: state.read,
      updated_at: new Date().toISOString(),
    });
  }
}
