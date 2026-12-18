import { supabase } from './supabase';
import { DefectItem, DefectPhoto, PhotoPhase } from '../types/inspection';
import { HistoryRecord } from './history';

// The bell: photos the team still owes (a phase waiting too long for the next one) and what the
// others did lately (photos, comments, completed and new defects), for the project open.

// A defect with a Before photo and no During after this many days (or During and no After) is due.
export const PENDING_DAYS = 3;
// How far back the team's activity is shown.
const ACTIVITY_DAYS = 14;
const DAY = 86400000;

export type AlertKind = 'pending' | 'photos' | 'comment' | 'done' | 'new';
export interface Alert {
  id: string;
  kind: AlertKind;
  at: number; // ms
  defectId: string;
  photoUrl?: string;
  // What the bell shows; built with the translations by the caller.
  data: Record<string, string | number>;
}

// Photo stamps: "dd/mm/yyyy" and "hh:mm:ss" (local time).
const stamp = (p: DefectPhoto): number | null => {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec((p.date || '').trim());
  if (!m) return null;
  const [h, mi, s] = (p.time || '12:00:00').split(':').map(Number);
  return new Date(+m[3], +m[2] - 1, +m[1], h || 0, mi || 0, s || 0).getTime();
};
const photosIn = (d: DefectItem, phase: PhotoPhase) =>
  (d.photos || []).filter((p): p is DefectPhoto => typeof p === 'object' && p.phase === phase);
const newest = (ps: DefectPhoto[]) => Math.max(...ps.map(p => stamp(p) ?? 0));

export const whereOf = (d: DefectItem) => `${String(d.orientation || '').replace(/^STAGE\s*/i, 'Stage ')} / D${d.drop} / L${d.level}`;

// Photos waiting for the next phase.
export function pendingAlerts(items: DefectItem[], now = Date.now()): Alert[] {
  const out: Alert[] = [];
  items.forEach(d => {
    if (d.status === 'COMPLETED') return;
    const before = photosIn(d, 'BEFORE');
    const during = photosIn(d, 'IN PROGRESS');
    const after = photosIn(d, 'COMPLETED');
    const check = (from: DefectPhoto[], missing: 'during' | 'after', fromLabel: 'before' | 'during') => {
      const last = newest(from);
      if (!last || now - last < PENDING_DAYS * DAY) return;
      out.push({
        id: `pending-${missing}-${d.id}`,
        kind: 'pending',
        at: last + PENDING_DAYS * DAY,
        defectId: d.id,
        data: { no: d.rowNo, where: whereOf(d), defect: d.defect, missing, from: fromLabel, days: Math.floor((now - last) / DAY) },
      });
    };
    if (before.length && !during.length && !after.length) check(before, 'during', 'before');
    else if (during.length && !after.length) check(during, 'after', 'during');
  });
  return out;
}

// What the others did lately (one alert per person, defect and day for photos).
export function activityAlerts(history: HistoryRecord[], items: DefectItem[], me: string): Alert[] {
  const byId = new Map(items.map(d => [d.id, d]));
  const mine = (me || '').trim().toLowerCase();
  const photos = new Map<string, Alert>();
  const out: Alert[] = [];
  history.forEach(r => {
    if (!r.defect_id || !r.created_at) return;
    const d = byId.get(r.defect_id);
    if (!d) return; // another project, or deleted
    if (mine && String(r.user_name || '').trim().toLowerCase() === mine) return;
    const at = new Date(r.created_at).getTime();
    const who = r.user_name || '—';
    const base = { no: d.rowNo, where: whereOf(d), defect: d.defect, who };
    if (r.action === 'photo_add') {
      const day = r.created_at.slice(0, 10);
      const key = `photos-${who}-${d.id}-${day}`;
      const a = photos.get(key);
      if (a) {
        a.data.count = Number(a.data.count) + 1;
        if (at > a.at) {
          a.at = at;
          a.photoUrl = r.details?.url;
        }
      } else photos.set(key, { id: key, kind: 'photos', at, defectId: d.id, photoUrl: r.details?.url, data: { ...base, count: 1 } });
      return;
    }
    if (r.action === 'edit' && (r.details?.key === 'comment' || r.details?.key === 'clientComment') && String(r.details?.to || '').trim()) {
      const text = String(r.details.to).trim();
      out.push({ id: `comment-${r.id}`, kind: 'comment', at, defectId: d.id, data: { ...base, text: text.length > 90 ? `${text.slice(0, 90)}…` : text } });
      return;
    }
    if (r.action === 'edit' && r.details?.key === 'status' && r.details?.to === 'COMPLETED') {
      out.push({ id: `done-${r.id}`, kind: 'done', at, defectId: d.id, data: base });
      return;
    }
    if (r.action === 'add') out.push({ id: `new-${r.id}`, kind: 'new', at, defectId: d.id, data: base });
  });
  return [...out, ...photos.values()];
}

const ACTIONS = ['photo_add', 'edit', 'add'];
export async function fetchRecentActivity(): Promise<HistoryRecord[]> {
  if (!supabase) return [];
  const since = new Date(Date.now() - ACTIVITY_DAYS * DAY).toISOString();
  const { data, error } = await supabase
    .from('defect_history')
    .select('id,created_at,user_name,action,defect_id,row_no,details')
    .gte('created_at', since)
    .in('action', ACTIONS)
    .order('created_at', { ascending: false })
    .limit(1000);
  return error ? [] : (data as HistoryRecord[]);
}
export const isActivity = (r: HistoryRecord) => ACTIONS.includes(r.action);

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
