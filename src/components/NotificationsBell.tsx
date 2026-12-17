import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Bell, Camera, CheckCircle2, Clock, MessageSquare, PlusCircle, X } from 'lucide-react';
import { useI18n } from '../i18n';
import { DefectItem } from '../types/inspection';
import { HistoryRecord, subscribeToHistory } from '../lib/history';
import {
  Alert,
  ReadState,
  activityAlerts,
  fetchRecentActivity,
  isActivity,
  loadReadState,
  pendingAlerts,
  saveReadState,
} from '../lib/notifications';

// The bell in the header: photos still owed and the team's latest activity, with what is new
// marked; a tap opens the defect.

interface Props {
  items: DefectItem[];
  me: string;
  userId: string | null;
  onOpenDefect: (defectId: string, photoUrl?: string) => void;
  className?: string;
}

type Tab = 'all' | 'pending' | 'activity';

export const NotificationsBell: React.FC<Props> = ({ items, me, userId, onOpenDefect, className = '' }) => {
  const { t, lang } = useI18n();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>('all');
  const [history, setHistory] = useState<HistoryRecord[]>([]);
  const [state, setState] = useState<ReadState | null>(null);
  const [now, setNow] = useState(Date.now());
  const userKey = userId || me || 'guest';

  useEffect(() => {
    let alive = true;
    fetchRecentActivity().then(h => alive && setHistory(h));
    loadReadState(userId, userKey).then(s => alive && setState(s));
    const off = subscribeToHistory(r => isActivity(r) && setHistory(h => [r, ...h]));
    // Pending photos become due as time goes by.
    const tick = window.setInterval(() => setNow(Date.now()), 10 * 60000);
    return () => {
      alive = false;
      off();
      window.clearInterval(tick);
    };
  }, [userId, userKey]);
  // Opening the bell brings the activity up to date.
  useEffect(() => {
    if (open) {
      fetchRecentActivity().then(setHistory);
      setNow(Date.now());
    }
  }, [open]);

  const alerts = useMemo(
    () => [...pendingAlerts(items, now), ...activityAlerts(history, items, me)].sort((a, b) => b.at - a.at).slice(0, 150),
    [items, history, me, now]
  );
  const isUnread = (a: Alert) => !!state && a.at > state.seenBefore && !state.read.includes(a.id);
  const unread = alerts.filter(isUnread).length;
  const shown = alerts.filter(a => tab === 'all' || (tab === 'pending' ? a.kind === 'pending' : a.kind !== 'pending'));

  const update = (s: ReadState) => {
    setState(s);
    saveReadState(userId, userKey, s);
  };
  const markAll = () => update({ seenBefore: Date.now(), read: [] });
  const openAlert = (a: Alert) => {
    if (state && isUnread(a)) update({ ...state, read: [...state.read, a.id] });
    setOpen(false);
    onOpenDefect(a.defectId, a.photoUrl);
  };

  // Closes with Escape or a tap outside.
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const onDown = (e: MouseEvent | TouchEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
    };
  }, [open]);

  const rel = (ms: number) => {
    const fmt = new Intl.RelativeTimeFormat(lang === 'fa' ? 'fa' : lang === 'en' ? 'en' : 'es', { numeric: 'auto' });
    const diff = (ms - Date.now()) / 1000;
    const abs = Math.abs(diff);
    if (abs < 3600) return fmt.format(Math.round(diff / 60), 'minute');
    if (abs < 86400) return fmt.format(Math.round(diff / 3600), 'hour');
    return fmt.format(Math.round(diff / 86400), 'day');
  };

  const phaseName = (k: string) => (k === 'before' ? t('Antes') : k === 'during' ? t('Durante') : t('Después'));
  const text = (a: Alert): { title: string; sub: string } => {
    const d = a.data;
    switch (a.kind) {
      case 'pending':
        return {
          title: t('#{no}: sin foto {phase} todavía — ve a {where}', { no: d.no, phase: phaseName(String(d.missing)), where: d.where }),
          sub: t('{defect} · foto {phase} hace {n} días', { defect: d.defect, phase: phaseName(String(d.from)), n: d.days }),
        };
      case 'photos':
        return {
          title:
            Number(d.count) === 1
              ? t('{who} subió una foto en #{no}', { who: d.who, no: d.no })
              : t('{who} subió {n} fotos en #{no}', { who: d.who, n: d.count, no: d.no }),
          sub: `${d.defect} · ${d.where}`,
        };
      case 'comment':
        return { title: t('Comentario nuevo de {who} en #{no}', { who: d.who, no: d.no }), sub: `“${d.text}”` };
      case 'done':
        return { title: t('{who} completó #{no}', { who: d.who, no: d.no }), sub: `${d.defect} · ${d.where}` };
      default:
        return { title: t('{who} agregó el defecto #{no}', { who: d.who, no: d.no }), sub: `${d.defect} · ${d.where}` };
    }
  };
  const icon = (a: Alert) => {
    const c = 'w-4 h-4';
    if (a.kind === 'pending') return <Clock className={`${c} text-amber-600`} />;
    if (a.kind === 'photos') return <Camera className={`${c} text-blue-600`} />;
    if (a.kind === 'comment') return <MessageSquare className={`${c} text-violet-600`} />;
    if (a.kind === 'done') return <CheckCircle2 className={`${c} text-emerald-600`} />;
    return <PlusCircle className={`${c} text-slate-600`} />;
  };
  const tabBtn = (k: Tab, label: string, n?: number) => (
    <button
      key={k}
      onClick={() => setTab(k)}
      className={`flex-1 px-2 py-1.5 text-xs font-medium rounded-md ${tab === k ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
    >
      {label}
      {n ? <span className="ms-1 text-slate-400">{n}</span> : null}
    </button>
  );

  return (
    <div ref={ref} className={`relative ${className}`}>
      <button
        onClick={() => setOpen(o => !o)}
        title={t('Notificaciones')}
        aria-label={t('Notificaciones')}
        className="relative inline-flex items-center justify-center h-9 w-9 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700"
      >
        <Bell className="w-4 h-4" />
        {unread > 0 && (
          <span className="absolute -top-1.5 -end-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="fixed inset-x-2 top-16 sm:absolute sm:inset-x-auto sm:top-11 sm:end-0 sm:w-[26rem] z-50 bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col max-h-[75vh]">
          <div className="flex items-center justify-between gap-2 px-4 pt-3 pb-2">
            <h3 className="text-sm font-bold text-slate-900">{t('Notificaciones')}</h3>
            <div className="flex items-center gap-1">
              {unread > 0 && (
                <button onClick={markAll} className="px-2 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-50 rounded-md">
                  {t('Marcar todo como leído')}
                </button>
              )}
              <button onClick={() => setOpen(false)} className="p-1 text-slate-400 hover:text-slate-900 rounded-md sm:hidden">
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div className="flex gap-1 p-1 mx-3 mb-2 bg-slate-100 rounded-lg">
            {tabBtn('all', t('Todo'))}
            {tabBtn('pending', t('Fotos pendientes'), alerts.filter(a => a.kind === 'pending').length)}
            {tabBtn('activity', t('Actividad'))}
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto border-t border-slate-100">
            {shown.length === 0 ? (
              <p className="px-4 py-10 text-center text-sm text-slate-500">{t('No hay notificaciones.')}</p>
            ) : (
              shown.map(a => {
                const { title, sub } = text(a);
                const isNew = isUnread(a);
                return (
                  <button
                    key={a.id}
                    onClick={() => openAlert(a)}
                    className="w-full flex items-start gap-3 px-4 py-3 text-start border-b border-slate-50 hover:bg-slate-50"
                  >
                    <span className="mt-1.5 w-2 h-2 shrink-0 rounded-full" style={{ background: isNew ? '#2563eb' : 'transparent' }} />
                    <span className="mt-0.5 shrink-0">{icon(a)}</span>
                    <span className="min-w-0 flex-1">
                      <span className={`block text-[13px] leading-snug ${isNew ? 'font-semibold text-slate-900' : 'text-slate-600'}`}>{title}</span>
                      <span className="block text-xs text-slate-500 truncate">{sub}</span>
                      <span className="block text-[11px] text-slate-400 mt-0.5">{rel(a.at)}</span>
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
