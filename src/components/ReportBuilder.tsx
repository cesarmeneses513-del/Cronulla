import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X, FileText, ChevronDown, ChevronRight, Printer, Plus, ArrowLeft, Loader2, FileType2 } from 'lucide-react';
import { useI18n } from '../i18n';
import { DefectItem } from '../types/inspection';
import { useDefectTypes } from '../lib/defectTypes';
import { stageImageFor } from '../data/stageImages';
import { ReportOptions, ReportPeriod, ReportSettings, SectionKey, AddOnSet, buildReportHtml, byLocation, customFilled, customOf, workedIn } from '../lib/progressReport';
import { SavedReport, deleteReport, fetchReports, fetchSnapshot, saveReport, setReportHidden, updateReport } from '../lib/progressReports';
import { ReportEditor, periodOf, shortRange } from './ReportEditor';

// Data → Progress report: the reports already made for the building (open again, hide), and a new
// one: choose the period (and, if wanted, the defects), then it opens ready to save as PDF.

type Range = 'week' | 'two' | 'custom';

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const endOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59);
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fromIso = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};

// Report number, client and reviewer remembered per project on this device.
const storeKey = (project: string) => `cronulla_report_${project}`;
interface Stored {
  last?: number;
  client?: string;
  reviewedBy?: string;
}
const readStored = (project: string): Stored => {
  try {
    return JSON.parse(localStorage.getItem(storeKey(project)) || '{}');
  } catch {
    return {};
  }
};

interface ReportBuilderProps {
  items: DefectItem[];
  projectId: string;
  projectName: string;
  address: string;
  coverUrl: string;
  preparedBy: string;
  // Administrators can delete reports.
  canDelete?: boolean;
  onClose: () => void;
}

export const ReportBuilder: React.FC<ReportBuilderProps> = ({ items, projectId, projectName, address, coverUrl, preparedBy, canDelete, onClose }) => {
  const { t } = useI18n();
  const { types } = useDefectTypes();
  const stored = useMemo(() => readStored(projectId), [projectId]);
  const today = startOfDay(new Date());
  const [range, setRange] = useState<Range>('week');
  const [customFrom, setCustomFrom] = useState(iso(new Date(today.getTime() - 13 * 86400000)));
  const [customTo, setCustomTo] = useState(iso(today));
  const [reportNumber, setReportNumber] = useState(String((stored.last || 0) + 1).padStart(3, '0'));
  const [client, setClient] = useState(stored.client || '');
  const [reviewedBy, setReviewedBy] = useState(stored.reviewedBy || '');
  const [prepared, setPrepared] = useState(preparedBy);
  const [picking, setPicking] = useState(false);
  // Defects left out by hand (everything worked is included by default).
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  // Reports made so far (null while loading; 'off' when they can't be read, e.g. the table isn't
  // created yet: then only a new one can be made).
  const [reports, setReports] = useState<SavedReport[] | null | 'off'>(null);
  const [view, setView] = useState<'list' | 'new'>('list');
  // The report open in the editor.
  const [editing, setEditing] = useState<SavedReport | null>(null);
  const [creating, setCreating] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const reload = () => fetchReports(projectId).then(r => setReports(r ?? 'off'));
  useEffect(() => {
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);
  useEffect(() => {
    if (reports === 'off') setView('new');
    if (Array.isArray(reports)) {
      // The saved list decides the next number (the device's own counter only when it can't be read).
      const max = Math.max(0, ...reports.map(r => r.number));
      setReportNumber(String(max + 1).padStart(3, '0'));
    }
  }, [reports, stored.last]);

  useEffect(() => {
    // In the editor Escape doesn't close everything (it is saved anyway, but it's easy to press by mistake).
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !editing && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, editing]);

  const period: ReportPeriod = useMemo(() => {
    if (range === 'week') {
      // Monday of this week to today.
      const monday = new Date(today);
      monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
      return { from: monday, to: endOfDay(today) };
    }
    if (range === 'two') return { from: new Date(today.getTime() - 13 * 86400000), to: endOfDay(today) };
    const a = fromIso(customFrom);
    const b = fromIso(customTo);
    return a <= b ? { from: startOfDay(a), to: endOfDay(b) } : { from: startOfDay(b), to: endOfDay(a) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range, customFrom, customTo]);

  const worked = useMemo(() => items.filter(d => workedIn(d, period)).sort(byLocation), [items, period]);
  const included = worked.filter(d => !excluded.has(d.id));
  const stages = new Set(included.map(d => d.orientation)).size;
  const byStage = useMemo(() => {
    const m = new Map<string, DefectItem[]>();
    worked.forEach(d => m.set(d.orientation, [...(m.get(d.orientation) || []), d]));
    return [...m.entries()];
  }, [worked]);

  const toggle = (id: string) =>
    setExcluded(s => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });

  // The finished report, shown inside the app when it can't open in a new tab (installed app on
  // the phone, pop-ups blocked).
  const [preview, setPreview] = useState<string | null>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);

  const remember = () => {
    try {
      const n = parseInt(reportNumber, 10);
      localStorage.setItem(
        storeKey(projectId),
        JSON.stringify({ last: isNaN(n) ? stored.last : Math.max(n, stored.last || 0), client, reviewedBy })
      );
    } catch {}
  };

  const openHtml = (html: string) => {
    // Installed app (home screen): a new tab would open outside it, empty. Show it here instead.
    const standalone =
      window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
    const win = standalone ? null : window.open('', '_blank');
    if (win) {
      win.document.open();
      win.document.write(html);
      win.document.close();
    } else {
      setPreview(html);
    }
  };

  const options = (p: ReportPeriod, list: DefectItem[], number: string, c: string, prep: string, rev: string, settings?: Partial<ReportSettings>): ReportOptions => ({
    projectName,
    address,
    coverUrl,
    logoUrl: '/cpr-logo-full.png',
    period: p,
    reportNumber: number,
    client: c,
    preparedBy: prep,
    reviewedBy: rev,
    included: list,
    all: items,
    types,
    stageImage: (s: string) => stageImageFor(s)?.full || null,
    settings,
  });

  // The Word version: built here (pictures downloaded one by one), then saved as a .docx file.
  const [wordProgress, setWordProgress] = useState<string | null>(null);
  const downloadWord = async (o: ReportOptions, number: string) => {
    if (wordProgress) return;
    setWordProgress('0%');
    try {
      const { buildReportDocx } = await import('../lib/progressReportDocx');
      const blob = await buildReportDocx(o, (done, total) => setWordProgress(`${Math.round((done / Math.max(total, 1)) * 100)}%`));
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `Progress-Report-${number}-${projectName.replace(/[^\w-]+/g, '-')}.docx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    } catch (e) {
      console.error(e);
      window.alert(t('No se pudo crear el Word.'));
    }
    setWordProgress(null);
  };

  const create = async (kind: 'pdf' | 'word' | 'edit' = 'edit') => {
    remember();
    const n = parseInt(reportNumber, 10);
    const o = options(period, included, reportNumber, client, prepared, reviewedBy);
    // Without the saved list (table missing) it can only be made straight away.
    if (reports === 'off' || isNaN(n)) {
      if (kind === 'word') downloadWord(o, reportNumber);
      else openHtml(buildReportHtml(o));
      return;
    }
    setCreating(true);
    const saved = await saveReport({
      project_id: projectId,
      number: n,
      period_from: iso(period.from),
      period_to: iso(period.to),
      defect_ids: included.map(d => d.id),
      client,
      prepared_by: prepared,
      reviewed_by: reviewedBy,
    });
    if (!saved) {
      setCreating(false);
      window.alert(t('No se pudo guardar el informe.'));
      return;
    }
    // A new report carries on from the latest one: the cover, the tables (project table, the
    // section tables and the 06 table) and the extra points (titles, texts and tables). The
    // photos are each period's own, so they are not copied.
    const prev = Array.isArray(reports)
      ? reports.filter(r => r.id !== saved.id).sort((a, b) => b.number - a.number)[0]
      : undefined;
    if (prev) {
      const ps = prev.settings || {};
      const copy = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
      const settings: Partial<ReportSettings> = { ...(saved.settings || {}) };
      for (const k of ['coverName', 'coverAddress', 'coverScope', 'overviewRows', 'overallStages', 'overallForecast', 'overallCols', 'stageForecast'] as const) {
        if (ps[k] !== undefined && settings[k] === undefined) (settings as Record<string, unknown>)[k] = copy(ps[k]);
      }
      if (ps.extras && !settings.extras) {
        const extras: NonNullable<ReportSettings['extras']> = {};
        for (const [k, v] of Object.entries(ps.extras) as [SectionKey, AddOnSet][]) {
          if (v?.table) extras[k] = { table: copy(v.table), ...(v.tableSize ? { tableSize: v.tableSize } : {}), ...(v.photoCols ? { photoCols: v.photoCols } : {}), ...(v.photoSize ? { photoSize: v.photoSize } : {}) };
        }
        if (Object.keys(extras).length) settings.extras = extras;
      }
      const ids: Record<string, string> = {};
      if (!settings.custom) {
        const custom = customOf(ps)
          .filter(customFilled)
          .map((c, i) => {
            const id = `p${Date.now().toString(36)}${i}`;
            ids[`c:${c.id}`] = `c:${id}`;
            return {
              id,
              title: c.title,
              text: c.text,
              ...(c.table ? { table: copy(c.table) } : {}),
              ...(c.newPage !== undefined ? { newPage: c.newPage } : {}),
              ...(c.tableSize ? { tableSize: c.tableSize } : {}),
              ...(c.photoCols ? { photoCols: c.photoCols } : {}),
              ...(c.photoSize ? { photoSize: c.photoSize } : {}),
            };
          });
        if (custom.length) settings.custom = custom;
      }
      // The order of the sections and points, with the copied points under their new ids.
      if (ps.order && !settings.order) settings.order = ps.order.filter(k => !k.startsWith('c:') || ids[k]).map(k => ids[k] || k);
      const fields: { settings: Partial<ReportSettings>; client?: string; reviewed_by?: string } = { settings };
      if (!client.trim() && prev.client) fields.client = prev.client;
      if (!reviewedBy.trim() && prev.reviewed_by) fields.reviewed_by = prev.reviewed_by;
      if ((await updateReport(saved.id, fields)) === 'ok') Object.assign(saved, fields);
    }
    setCreating(false);
    reload();
    setView('list');
    setEditing(saved);
  };

  // A report's defects as saved (older reports without a list: those worked in its period).
  const listOf = (r: SavedReport) => {
    const p = periodOf(r.period_from, r.period_to);
    const ids = new Set(r.defect_ids || []);
    return (ids.size ? items.filter(d => ids.has(d.id)) : items.filter(d => workedIn(d, p))).sort(byLocation);
  };
  const openEditor = async (r: SavedReport) => {
    const base = r.defect_ids?.length ? r : { ...r, defect_ids: listOf(r).map(d => d.id) };
    // A final report opens with its frozen data.
    setEditing(r.status === 'final' ? { ...base, snapshot: await fetchSnapshot(r.id) } : base);
  };

  const toggleHidden = (r: SavedReport) =>
    setReportHidden(r.id, !r.hidden).then(ok => {
      if (!ok) return window.alert(t('No se pudo guardar el informe.'));
      setEditing(null);
      reload();
    });
  const remove = (r: SavedReport) => {
    if (!window.confirm(t('¿Borrar el informe #{n}? No se puede deshacer.', { n: String(r.number).padStart(3, '0') }))) return;
    deleteReport(r.id).then(ok => {
      if (!ok) return window.alert(t('No se pudo borrar el informe.'));
      setEditing(null);
      reload();
    });
  };

  if (preview) {
    return (
      <div className="fixed inset-0 z-50 bg-slate-900 flex flex-col">
        <div className="flex items-center justify-between gap-2 px-3 py-2 bg-slate-900 text-white" style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top))' }}>
          <button onClick={() => setPreview(null)} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-white/10 hover:bg-white/20">
            <X className="w-4 h-4" />
            {t('Cerrar')}
          </button>
          <span className="text-xs font-semibold truncate">{t('Informe de avance')}</span>
          <button
            onClick={() => frameRef.current?.contentWindow?.print()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-white text-slate-900 hover:bg-slate-100"
          >
            <Printer className="w-4 h-4" />
            {t('Imprimir / PDF')}
          </button>
        </div>
        <iframe ref={frameRef} srcDoc={preview} title="report" className="flex-1 w-full bg-white" />
      </div>
    );
  }

  if (editing) {
    return (
      <ReportEditor
        key={editing.id}
        report={editing}
        items={items}
        build={(p, list, r, settings) => options(p, list, String(r.number).padStart(3, '0'), r.client, r.prepared_by, r.reviewed_by, settings)}
        canDelete={canDelete}
        wordProgress={wordProgress}
        onPdf={openHtml}
        onWord={downloadWord}
        onHide={toggleHidden}
        onDelete={remove}
        onBack={r => {
          // Shown as edited straight away (the save may still be on its way).
          setReports(list => (Array.isArray(list) ? list.map(x => (x.id === r.id ? { ...r, updated_at: new Date().toISOString() } : x)) : list));
          setEditing(null);
          setTimeout(reload, 1500);
        }}
      />
    );
  }

  const tab = (value: Range, label: string) => (
    <button
      key={value}
      onClick={() => setRange(value)}
      className={`flex-1 px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
        range === value ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
      }`}
    >
      {label}
    </button>
  );
  const field = 'w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-300';
  const when = (s: string) =>
    new Date(s).toLocaleString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

  if (view === 'list') {
    const list = Array.isArray(reports) ? reports.filter(r => showHidden || !r.hidden) : [];
    const hiddenCount = Array.isArray(reports) ? reports.filter(r => r.hidden).length : 0;
    return (
      <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-start justify-center p-4 overflow-y-auto" onClick={onClose}>
        <div className="w-full max-w-2xl my-auto bg-white rounded-xl shadow-2xl border border-slate-200" onClick={e => e.stopPropagation()}>
          <div className="flex items-center justify-between gap-2 px-5 py-4 border-b border-slate-200">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <FileText className="w-4 h-4 text-slate-500" />
              {t('Informes de avance')}
            </h2>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setView('new')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
              >
                <Plus className="w-3.5 h-3.5" />
                {t('Nuevo informe')}
              </button>
              <button onClick={onClose} className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md">
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          {wordProgress && (
            <div className="flex items-center gap-2 px-5 py-2 bg-blue-50 text-xs text-blue-800 border-b border-blue-100">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              {t('Preparando el Word… {p}', { p: wordProgress })}
            </div>
          )}
          {reports === null ? (
            <div className="flex justify-center py-10 text-slate-400">
              <Loader2 className="w-5 h-5 animate-spin" />
            </div>
          ) : list.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-slate-500">{t('Todavía no hay informes de este edificio.')}</p>
          ) : (
            <div className="divide-y divide-slate-100">
              <div className="hidden sm:grid grid-cols-[4rem_1fr_5.5rem_9rem_1rem] gap-3 px-5 py-2 text-[11px] font-semibold text-slate-500">
                <span>{t('Número')}</span>
                <span>{t('Periodo')}</span>
                <span>{t('Estado')}</span>
                <span>{t('Actualizado')}</span>
                <span />
              </div>
              {list.map(r => (
                <button
                  key={r.id}
                  onClick={() => openEditor(r)}
                  className={`w-full text-left grid grid-cols-[4rem_1fr_auto_1rem] sm:grid-cols-[4rem_1fr_5.5rem_9rem_1rem] gap-3 items-center px-5 py-3 hover:bg-slate-50 ${r.hidden ? 'opacity-50' : ''}`}
                >
                  <b className="text-sm text-slate-900">#{String(r.number).padStart(3, '0')}</b>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900">{shortRange(r.period_from, r.period_to)}</p>
                    <p className="text-xs text-slate-500 truncate">
                      {r.prepared_by || '—'} · {t('{n} defectos', { n: (r.defect_ids || []).length })}
                    </p>
                  </div>
                  <span>
                    <span
                      className={`px-1.5 py-0.5 text-[11px] font-semibold rounded ${r.status === 'final' ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-700'}`}
                    >
                      {r.status === 'final' ? t('Final') : t('Borrador')}
                    </span>
                  </span>
                  <span className="hidden sm:block text-xs text-slate-500">{when(r.updated_at || r.created_at)}</span>
                  <ChevronRight className="w-4 h-4 text-slate-400" />
                </button>
              ))}
            </div>
          )}
          {hiddenCount > 0 && (
            <div className="px-5 py-3 border-t border-slate-200">
              <button onClick={() => setShowHidden(v => !v)} className="text-xs text-slate-500 hover:text-slate-900 hover:underline">
                {showHidden ? t('No mostrar los ocultos') : t('Ver ocultos ({n})', { n: hiddenCount })}
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-start justify-center p-4 overflow-y-auto" onClick={onClose}>
      <div className="w-full max-w-lg my-auto bg-white rounded-xl shadow-2xl border border-slate-200" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            {reports !== 'off' ? (
              <button onClick={() => setView('list')} className="p-1 -ml-1 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md">
                <ArrowLeft className="w-4 h-4" />
              </button>
            ) : (
              <FileText className="w-4 h-4 text-slate-500" />
            )}
            {t('Nuevo informe de avance')}
          </h2>
          <button onClick={onClose} className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-4 space-y-4">
          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-700">{t('Periodo del informe')}</p>
            <div className="flex gap-1 p-1 bg-slate-100 rounded-lg">
              {tab('week', t('Esta semana'))}
              {tab('two', t('Últimas 2 semanas'))}
              {tab('custom', t('Fechas a medida'))}
            </div>
            {range === 'custom' && (
              <div className="grid grid-cols-2 gap-2">
                <label className="text-[11px] text-slate-500">
                  {t('Desde')}
                  <input type="date" value={customFrom} onChange={e => setCustomFrom(e.target.value)} className={field} />
                </label>
                <label className="text-[11px] text-slate-500">
                  {t('Hasta')}
                  <input type="date" value={customTo} onChange={e => setCustomTo(e.target.value)} className={field} />
                </label>
              </div>
            )}
            <p className="text-[11px] text-slate-500">
              {period.from.toLocaleDateString()} – {period.to.toLocaleDateString()}
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
            <p className="text-sm text-slate-900">
              <b>{t('{n} defectos trabajados en este periodo', { n: included.length })}</b>
              {stages > 0 && <span className="text-slate-500"> · {t('en {n} stages', { n: stages })}</span>}
            </p>
            {worked.length > 0 && (
              <button onClick={() => setPicking(p => !p)} className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline">
                {picking ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                {t('Elegir defectos')}
                <span className="text-slate-500 font-normal">
                  · {excluded.size ? t('{a} de {b} incluidos', { a: included.length, b: worked.length }) : t('Todos incluidos')}
                </span>
              </button>
            )}
            {picking && (
              <div className="mt-2 max-h-60 overflow-y-auto space-y-2">
                {byStage.map(([stage, list]) => (
                  <div key={stage}>
                    <p className="text-[11px] font-bold text-slate-600 uppercase">{stage}</p>
                    {list.map(d => (
                      <label key={d.id} className="flex items-center gap-2 py-0.5 text-xs text-slate-700">
                        <input type="checkbox" checked={!excluded.has(d.id)} onChange={() => toggle(d.id)} />
                        <b>#{d.rowNo}</b>
                        <span className="text-slate-500">D{d.drop} / L{d.level}</span>
                        <span className="truncate">{d.defect}</span>
                      </label>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="text-[11px] text-slate-500">
              {t('Número de informe')}
              <input value={reportNumber} onChange={e => setReportNumber(e.target.value)} className={field} />
            </label>
            <label className="text-[11px] text-slate-500">
              {t('Cliente / contacto')}
              <input value={client} onChange={e => setClient(e.target.value)} className={field} />
            </label>
            <label className="text-[11px] text-slate-500">
              {t('Preparado por')}
              <input value={prepared} onChange={e => setPrepared(e.target.value)} className={field} />
            </label>
            <label className="text-[11px] text-slate-500">
              {t('Revisado por')}
              <input value={reviewedBy} onChange={e => setReviewedBy(e.target.value)} className={field} />
            </label>
          </div>
          <p className="text-[11px] text-slate-500">
            {included.length === 0 ? t('No hay defectos trabajados en este periodo: elige otras fechas.') : reports === 'off' ? t('El informe se abre en otra pestaña: usa Imprimir → Guardar como PDF.') : t('Se abre en el editor: ahí eliges las secciones, ves cómo queda y lo descargas en PDF o Word.')}
          </p>
        </div>

        <div className="flex justify-end gap-2 px-5 py-3 border-t border-slate-200">
          <button onClick={() => (reports === 'off' ? onClose() : setView('list'))} className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg">
            {t('Cancelar')}
          </button>
          {reports === 'off' && (
            <button
              onClick={() => create('word')}
              disabled={included.length === 0 || !!wordProgress}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-white border border-blue-200 hover:bg-blue-50 rounded-lg disabled:opacity-40"
            >
              {wordProgress ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileType2 className="w-3.5 h-3.5" />}
              {wordProgress ? wordProgress : t('Crear Word')}
            </button>
          )}
          <button
            onClick={() => create(reports === 'off' ? 'pdf' : 'edit')}
            disabled={included.length === 0 || creating}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-40"
          >
            {creating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
            {t('Crear informe')}
          </button>
        </div>
      </div>
    </div>
  );
};
