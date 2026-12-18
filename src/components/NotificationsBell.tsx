import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Bell, Loader2, Megaphone, MessageSquare, Send, Trash2, X } from 'lucide-react';
import { useI18n } from '../i18n';
import { DefectItem } from '../types/inspection';
import { HistoryRecord, subscribeToHistory } from '../lib/history';
import {
  Alert,
  Notice,
  ReadState,
  clientAlerts,
  deleteNotice,
  fetchClientComments,
  fetchNotices,
  isClientRecord,
  loadReadState,
  noticeAlert,
  saveReadState,
  sendNotice,
  subscribeToNotices,
} from '../lib/notifications';

// The bell in the header: the clients' comments on the defects and the notices the
// administrators send to the team (administrators write them here), with what is new marked.

interface Props {
  items: DefectItem[];
  me: string;
  userId: string | null;
  // Administrators: send and delete notices.
  isAdmin?: boolean;
  onOpenDefect: (defectId: string, photoUrl?: string) => void;
  // Administrators: delete a client's comment.
  onDeleteClientComment?: (defectId: string) => void;
  className?: string;
}

type Tab = 'all' | 'client' | 'notice';

export const NotificationsBell: React.FC<Props> = ({ items, me, userId, isAdmin = false, onOpenDefect, onDeleteClientComment, className = '' }) => {
  const { t, lang } = useI18n();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>('all');
  const [history, setHistory] = useState<HistoryRecord[]>([]);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [state, setState] = useState<ReadState | null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const userKey = userId || me || 'guest';

  useEffect(() => {
    let alive = true;
    fetchClientComments().then(h => alive && setHistory(h));
    fetchNotices().then(n => alive && setNotices(n));
    loadReadState(userId, userKey).then(s => alive && setState(s));
    const offHistory = subscribeToHistory(r => isClientRecord(r) && setHistory(h => [r, ...h]));
    const offNotices = subscribeToNotices(() => fetchNotices().then(n => alive && setNotices(n)));
    return () => {
      alive = false;
      offHistory();
      offNotices();
    };
  }, [userId, userKey]);
  // Opening the bell brings everything up to date.
  useEffect(() => {
    if (open) {
      fetchClientComments().then(setHistory);
      fetchNotices().then(setNotices);
    }
  }, [open]);

  const alerts = useMemo(
    () => [...clientAlerts(history, items), ...notices.map(noticeAlert)].sort((a, b) => b.at - a.at).slice(0, 150),
    [items, history, notices]
  );
  // Your own notices are never "new" for you.
  const isUnread = (a: Alert) => !!state && a.at > state.seenBefore && !state.read.includes(a.id) && !(a.kind === 'notice' && isAdmin && a.data.who === me);
  const unread = alerts.filter(isUnread).length;
  const shown = alerts.filter(a => tab === 'all' || a.kind === tab);

  const update = (s: ReadState) => {
    setState(s);
    saveReadState(userId, userKey, s);
  };
  const markAll = () => update({ seenBefore: Date.now(), read: [] });
  const markRead = (a: Alert) => {
    if (state && isUnread(a)) update({ ...state, read: [...state.read, a.id] });
  };
  const openAlert = (a: Alert) => {
    markRead(a);
    if (a.defectId) {
      setOpen(false);
      onOpenDefect(a.defectId);
    }
  };

  const send = async () => {
    if (!draft.trim() || sending) return;
    setSending(true);
    setSendError('');
    const res = await sendNotice(draft, me);
    setSending(false);
    if (res === 'missing') setSendError(t('Falta crear la tabla de avisos en Supabase (supabase/team-notices.sql).'));
    else if (res === 'error') setSendError(t('No se pudo enviar el aviso. Inténtalo de nuevo.'));
    else {
      setDraft('');
      setNotices(n => [res, ...n.filter(x => x.id !== res.id)]);
    }
  };
  const remove = async (id: number) => {
    if (!window.confirm(t('¿Borrar este aviso? El equipo dejará de verlo.'))) return;
    if (await deleteNotice(id)) setNotices(n => n.filter(x => x.id !== id));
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

  const icon = (a: Alert) =>
    a.kind === 'notice' ? <Megaphone className="w-4 h-4 text-violet-600" /> : <MessageSquare className="w-4 h-4 text-sky-600" />;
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
          {isAdmin && (
            <div className="mx-3 mb-2">
              <textarea
                value={draft}
                onChange={e => setDraft(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) send();
                }}
                rows={2}
                placeholder={t('Escribe un aviso para los trabajadores…')}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg resize-none focus:outline-none focus:ring-2 focus:ring-violet-300"
              />
              <div className="flex items-center justify-between gap-2 mt-1">
                <span className="text-[11px] text-rose-600">{sendError}</span>
                <button
                  onClick={send}
                  disabled={!draft.trim() || sending}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-violet-600 hover:bg-violet-700 disabled:opacity-40 rounded-lg"
                >
                  {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  {t('Enviar aviso')}
                </button>
              </div>
            </div>
          )}
          <div className="flex gap-1 p-1 mx-3 mb-2 bg-slate-100 rounded-lg">
            {tabBtn('all', t('Todo'))}
            {tabBtn('client', t('Clientes'), alerts.filter(a => a.kind === 'client').length)}
            {tabBtn('notice', t('Avisos'), alerts.filter(a => a.kind === 'notice').length)}
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto border-t border-slate-100">
            {shown.length === 0 ? (
              <p className="px-4 py-10 text-center text-sm text-slate-500">{t('No hay notificaciones.')}</p>
            ) : (
              shown.map(a => {
                const isNew = isUnread(a);
                const d = a.data;
                const title =
                  a.kind === 'notice'
                    ? t('Aviso de {who}', { who: d.who })
                    : t('{who} (cliente) comentó en #{no}', { who: d.who, no: d.no });
                return (
                  <div key={a.id} className="flex items-start border-b border-slate-50 hover:bg-slate-50">
                    <button onClick={() => openAlert(a)} className="flex-1 min-w-0 flex items-start gap-3 ps-4 py-3 text-start">
                      <span className="mt-1.5 w-2 h-2 shrink-0 rounded-full" style={{ background: isNew ? '#2563eb' : 'transparent' }} />
                      <span className="mt-0.5 shrink-0">{icon(a)}</span>
                      <span className="min-w-0 flex-1">
                        <span className={`block text-[13px] leading-snug ${isNew ? 'font-semibold text-slate-900' : 'text-slate-600'}`}>{title}</span>
                        {a.kind === 'notice' ? (
                          <span className="block text-[13px] text-slate-700 whitespace-pre-wrap break-words mt-0.5">{d.text}</span>
                        ) : (
                          <>
                            <span className="block text-xs text-slate-700 break-words">“{d.text}”</span>
                            <span className="block text-[11px] text-slate-500 truncate">{`${d.defect} · ${d.where}`}</span>
                          </>
                        )}
                        <span className="block text-[11px] text-slate-400 mt-0.5">{rel(a.at)}</span>
                      </span>
                    </button>
                    {a.kind === 'client' && onDeleteClientComment && a.defectId && (
                      <button onClick={() => onDeleteClientComment(a.defectId!)} title={t('Borrar comentario del cliente')} className="m-2 p-1.5 shrink-0 text-slate-300 hover:text-rose-600 rounded-md">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {a.kind === 'notice' && isAdmin && a.noticeId != null && (
                      <button onClick={() => remove(a.noticeId!)} title={t('Eliminar')} className="m-2 p-1.5 shrink-0 text-slate-300 hover:text-rose-600 rounded-md">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
