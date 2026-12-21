import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ChevronDown, ChevronRight, Download, Eye, EyeOff, FileType2, Loader2, MoreHorizontal, Trash2, Check, AlertTriangle, Pencil, RotateCcw, Menu, Lock, Plus, X } from 'lucide-react';
import { useI18n } from '../i18n';
import { DefectItem } from '../types/inspection';
import {
  DEFAULT_BREAKS,
  customOf,
  ReportPeriod,
  ReportSettings,
  SectionKey,
  autoTexts,
  buildReportHtml,
  byLocation,
  fullSettings,
  makeSnapshot,
  titleCase,
  allStagesOf,
  overallStagesOf,
  overviewRowsOf,
  STATUS_CHOICES,
  overallColsOf,
  overallRow,
  OVERALL_COLS,
  type OverallCol,
  summaryStagesOf,
  markingStagesOf,
  STAGE_PARTS,
  stagePartsOf,
  MATRIX_PARTS,
  matrixPartsOf,
  numbersOf,
  fullOrderOf,
  numbersAll,
  isPointKey,
  customFilled,
  type CustomSection,
  workedIn,
} from '../lib/progressReport';
import { SavedReport, updateReport } from '../lib/progressReports';
import { RichTextarea } from './RichTextarea';
import { SectionAddOns, Point, newId } from './ReportCustomPoints';
import { useDragReorder } from '../lib/useDragReorder';

// A report open in the editor: the settings on the left, the report as it will come out on the
// right. Every change is saved by itself.

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fromIso = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};
export const periodOf = (from: string, to: string): ReportPeriod => {
  const a = fromIso(from);
  const b = fromIso(to);
  const [x, y] = a <= b ? [a, b] : [b, a];
  return { from: new Date(x.getFullYear(), x.getMonth(), x.getDate()), to: new Date(y.getFullYear(), y.getMonth(), y.getDate(), 23, 59, 59) };
};
export const shortRange = (a: string, b: string) => {
  const f = fromIso(a),
    g = fromIso(b);
  const m = (d: Date) => d.toLocaleDateString('en-AU', { month: 'short' });
  return f.getMonth() === g.getMonth() && f.getFullYear() === g.getFullYear()
    ? `${f.getDate()} – ${g.getDate()} ${m(g)} ${g.getFullYear()}`
    : `${f.getDate()} ${m(f)} – ${g.getDate()} ${m(g)} ${g.getFullYear()}`;
};

const SECTIONS: { key: SectionKey; title: string }[] = [
  { key: 'overview', title: 'Project overview' },
  { key: 'summary', title: 'Defect & repair register — summary' },
  { key: 'work', title: 'Work completed this period' },
  { key: 'stages', title: 'Stage-by-stage progress' },
  { key: 'matrix', title: 'Defect traceability matrix — B / D / A' },
  { key: 'overall', title: 'Overall progress status' },
  { key: 'byType', title: 'Progress by defect type' },
];

const Switch: React.FC<{ on: boolean; onChange: (v: boolean) => void; label?: string }> = ({ on, onChange, label }) => (
  <button
    type="button"
    role="switch"
    aria-checked={on}
    onClick={() => onChange(!on)}
    className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 shrink-0"
  >
    {label}
    <span className={`relative inline-block w-8 h-[18px] rounded-full transition-colors ${on ? 'bg-blue-600' : 'bg-slate-300'}`}>
      <span className={`absolute top-[2px] w-[14px] h-[14px] rounded-full bg-white shadow transition-all ${on ? 'left-[16px]' : 'left-[2px]'}`} />
    </span>
  </button>
);

interface ReportEditorProps {
  report: SavedReport;
  items: DefectItem[];
  // The report's HTML for these settings (the builder knows the project, logo, types…).
  build: (p: ReportPeriod, list: DefectItem[], r: SavedReport, settings: ReportSettings) => Parameters<typeof buildReportHtml>[0];
  canDelete?: boolean;
  wordProgress: string | null;
  onPdf: (html: string) => void;
  onWord: (opts: Parameters<typeof buildReportHtml>[0], number: string) => void;
  onHide: (r: SavedReport) => void;
  onDelete: (r: SavedReport) => void;
  onBack: (r: SavedReport) => void;
}

export const ReportEditor: React.FC<ReportEditorProps> = ({ report, items, build, canDelete, wordProgress, onPdf, onWord, onHide, onDelete, onBack }) => {
  const { t } = useI18n();
  const [r, setR] = useState<SavedReport>(report);
  const settings = useMemo(() => fullSettings(r.settings), [r.settings]);
  const matrixParts = matrixPartsOf(settings);
  const period = useMemo(() => periodOf(r.period_from, r.period_to), [r.period_from, r.period_to]);
  const ids = useMemo(() => new Set(r.defect_ids || []), [r.defect_ids]);
  const included = useMemo(() => items.filter(d => ids.has(d.id)).sort(byLocation), [items, ids]);
  // What can be chosen: worked in the period, plus anything already in the report.
  const candidates = useMemo(() => items.filter(d => ids.has(d.id) || workedIn(d, period)).sort(byLocation), [items, ids, period]);
  const byStage = useMemo(() => {
    const m = new Map<string, DefectItem[]>();
    candidates.forEach(d => m.set(d.orientation, [...(m.get(d.orientation) || []), d]));
    return [...m.entries()];
  }, [candidates]);
  const number = String(r.number).padStart(3, '0');

  const patch = (p: Partial<SavedReport>) => setR(x => ({ ...x, ...p }));
  const setSettings = (p: Partial<ReportSettings>) => setR(x => ({ ...x, settings: { ...fullSettings(x.settings), ...p } }));
  const setSection = (k: SectionKey, v: boolean) => setSettings({ sections: { ...settings.sections, [k]: v } });
  const setText = (k: SectionKey, v: string | undefined) => {
    const texts = { ...settings.texts };
    if (v === undefined) delete texts[k];
    else texts[k] = v;
    setSettings({ texts });
  };
  const setBreak = (k: SectionKey, v: boolean) => {
    const breaks = { ...settings.breaks };
    if (v === DEFAULT_BREAKS[k]) delete breaks[k];
    else breaks[k] = v;
    setSettings({ breaks });
  };
  const [openStageText, setOpenStageText] = useState<string | null>(null);
  // Sections 04–06: their options stay folded until "Options" is tapped.
  const [openOpts, setOpenOpts] = useState<string | null>(null);
  const [openCover, setOpenCover] = useState(false);
  // Sections 01–07 in the chosen order; moving one swaps it with its neighbour.
  const nums = numbersOf(settings);
  // Sections and extra points in one list, in the report's order.
  const full = fullOrderOf(settings);
  const numsAll = numbersAll(settings);
  const points = customOf(settings);
  const drag = useDragReorder(full, o => setSettings({ order: o }), 'sections');
  // Photo uploads may finish one after the other: each change applies to the newest settings.
  const updatePoint = (id: string, c: CustomSection) =>
    setR(x => {
      const cur = fullSettings(x.settings);
      return { ...x, settings: { ...cur, custom: customOf(cur).map(p => (p.id === id ? c : p)) } };
    });
  const removePoint = (id: string) =>
    setR(x => {
      const cur = fullSettings(x.settings);
      return { ...x, settings: { ...cur, custom: customOf(cur).filter(p => p.id !== id), order: fullOrderOf(cur).filter(k => k !== `c:${id}`) } };
    });
  const addPoint = () => {
    const id = newId();
    setSettings({ custom: [...points, { id, title: '', text: '' }], order: [...full, `c:${id}`] });
    setOpenOpts(`c:${id}`);
  };
  const firstPointId = points.find(customFilled)?.id;

  // ── Saving: a moment after the last change (and when leaving).
  const [save, setSave] = useState<'saved' | 'saving' | 'error' | 'missing'>('saved');
  const pending = useRef<SavedReport | null>(null);
  const first = useRef(true);
  const flush = async () => {
    const x = pending.current;
    if (!x) return;
    pending.current = null;
    setSave('saving');
    const base = {
      number: x.number,
      period_from: x.period_from,
      period_to: x.period_to,
      defect_ids: x.defect_ids,
      client: x.client,
      prepared_by: x.prepared_by,
      reviewed_by: x.reviewed_by,
    };
    let res = await updateReport(x.id, { ...base, settings: x.settings || {}, status: x.status || 'draft' });
    // The editor's columns aren't there yet: keep at least the rest.
    if (res === 'missing') res = (await updateReport(x.id, base)) === 'ok' ? 'missing' : 'error';
    setSave(res === 'ok' ? 'saved' : res);
  };
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    pending.current = r;
    setSave('saving');
    const h = setTimeout(flush, 800);
    return () => clearTimeout(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r]);
  useEffect(
    () => () => {
      flush();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );
  const back = () => {
    flush();
    onBack(r);
  };

  // ── Live preview (rebuilt a moment after the last change, keeping the scroll position).
  // A final report uses the data frozen when it was closed (and that day's date).
  const frozen = r.status === 'final' ? r.snapshot || null : null;
  const options = () => {
    const o = build(period, frozen ? frozen.included : included, r, settings);
    return frozen ? { ...o, all: frozen.all, types: frozen.types?.length ? frozen.types : o.types, asOf: new Date(frozen.at) } : o;
  };
  const auto = useMemo(() => autoTexts(options()), [period, included, settings.noQuantities, settings.overallStages]); // eslint-disable-line react-hooks/exhaustive-deps
  const [html, setHtml] = useState(() => buildReportHtml(options()));
  const frame = useRef<HTMLIFrameElement>(null);
  const scroll = useRef(0);
  const [loading, setLoading] = useState(true);
  const firstPreview = useRef(true);
  useEffect(() => {
    if (firstPreview.current) {
      firstPreview.current = false;
      return;
    }
    const h = setTimeout(() => {
      const next = buildReportHtml(options());
      if (next === html) return;
      scroll.current = frame.current?.contentWindow?.scrollY ?? scroll.current;
      setLoading(true);
      setHtml(next);
    }, 450);
    return () => clearTimeout(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period, included, settings, r.client, r.prepared_by, r.reviewed_by, r.number, frozen]);
  const pdf = () => onPdf(buildReportHtml(options()));
  const onFrameLoad = () => {
    setLoading(false);
    const w = frame.current?.contentWindow;
    if (w) w.scrollTo(0, scroll.current);
  };

  // ── Period
  const [tab, setTab] = useState<'edit' | 'preview'>('edit');
  const [changing, setChanging] = useState(false);
  const [from, setFrom] = useState(r.period_from);
  const [to, setTo] = useState(r.period_to);
  const applyPeriod = () => {
    const p = periodOf(from, to);
    const worked = items.filter(d => workedIn(d, p));
    patch({ period_from: iso(p.from), period_to: iso(p.to), defect_ids: worked.map(d => d.id) });
    setChanging(false);
  };

  const [picking, setPicking] = useState(false);
  const toggleDefect = (id: string) => {
    const n = new Set(ids);
    n.has(id) ? n.delete(id) : n.add(id);
    patch({ defect_ids: candidates.filter(d => n.has(d.id)).map(d => d.id) });
  };

  const [menu, setMenu] = useState(false);
  const field = 'w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-300 bg-white';
  const card = 'rounded-xl border border-slate-200 bg-white';
  const sizeBtn = (v: 0 | 1 | 2, label: string) => (
    <button
      key={v}
      onClick={() => setSettings({ textSize: v })}
      className={`flex-1 py-1.5 font-semibold rounded-md transition-colors ${v === 0 ? 'text-xs' : v === 1 ? 'text-sm' : 'text-base'} ${
        settings.textSize === v ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-900'
      }`}
    >
      {label}
    </button>
  );
  const final = r.status === 'final';
  // Final: the data of this moment is frozen in the report. Back to draft: it follows the app again.
  const [freezing, setFreezing] = useState(false);
  const toggleFinal = async () => {
    if (freezing) return;
    const toFinal = !final;
    if (
      !window.confirm(
        toFinal
          ? t('¿Marcar como Final? El informe queda congelado con los datos de hoy y ya no cambia.')
          : t('¿Volver a Borrador? El informe vuelve a tomar los datos actuales de la app.')
      )
    )
      return;
    const o = build(period, included, r, settings);
    const snapshot = toFinal ? makeSnapshot(included, o.all, o.types, [...overallStagesOf(settings, included, o.all), ...(settings.summaryByStage ? summaryStagesOf(settings, included, o.all) : [])]) : null;
    setFreezing(true);
    await flush();
    const res = await updateReport(r.id, { status: toFinal ? 'final' : 'draft', snapshot });
    setFreezing(false);
    if (res !== 'ok') {
      window.alert(res === 'missing' ? t('Falta ejecutar en Supabase el SQL progress-reports-final.sql.') : t('No se pudo guardar el informe.'));
      return;
    }
    setR(x => ({ ...x, status: toFinal ? 'final' : 'draft', snapshot }));
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-100 flex flex-col">
      {/* Header */}
      <div className="flex items-center gap-2 px-3 sm:px-4 py-2.5 bg-white border-b border-slate-200" style={{ paddingTop: 'max(0.625rem, env(safe-area-inset-top))' }}>
        <button onClick={back} className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md" title={t('Volver')}>
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-slate-900 truncate">
            Progress Report #{number} <span className="font-normal text-slate-500">· {shortRange(r.period_from, r.period_to)}</span>
          </p>
          <p className="text-[11px] text-slate-500 truncate flex items-center gap-1.5">
            <button
              onClick={toggleFinal}
              disabled={freezing}
              title={t('Cambiar estado')}
              className={`inline-flex items-center gap-1 px-1.5 py-px rounded font-semibold ${final ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-700'}`}
            >
              {freezing ? <Loader2 className="w-3 h-3 animate-spin" /> : final ? <Lock className="w-3 h-3" /> : null}
              {final ? t('Final') : t('Borrador')}
            </button>
            {r.prepared_by && <span className="truncate">{r.prepared_by}</span>}
            <span className="text-slate-400">·</span>
            {save === 'saving' ? (
              <span className="inline-flex items-center gap-1">
                <Loader2 className="w-3 h-3 animate-spin" />
                {t('Guardando…')}
              </span>
            ) : save === 'saved' ? (
              <span className="inline-flex items-center gap-1 text-green-700">
                <Check className="w-3 h-3" />
                {t('Guardado')}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-red-600">
                <AlertTriangle className="w-3 h-3" />
                {save === 'missing' ? t('Ajustes sin guardar (falta el SQL)') : t('No se pudo guardar')}
              </span>
            )}
          </p>
        </div>
        {wordProgress && (
          <span className="hidden sm:inline-flex items-center gap-1 text-xs text-blue-700">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            Word {wordProgress}
          </span>
        )}
        <button
          onClick={pdf}
          className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
        >
          <Download className="w-3.5 h-3.5" />
          PDF
        </button>
        <div className="relative">
          <button onClick={() => setMenu(m => !m)} className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md border border-slate-200">
            <MoreHorizontal className="w-4 h-4" />
          </button>
          {menu && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setMenu(false)} />
              <div className="absolute right-0 mt-1 w-64 z-20 bg-white rounded-xl shadow-xl border border-slate-200 py-1 text-xs">
                <button
                  onClick={() => {
                    setMenu(false);
                    pdf();
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-slate-50"
                >
                  <Download className="w-3.5 h-3.5 text-slate-500" />
                  {t('Descargar PDF')}
                </button>
                <button
                  disabled={!!wordProgress}
                  onClick={() => {
                    setMenu(false);
                    onWord(options(), number);
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-slate-50 disabled:opacity-50"
                >
                  <FileType2 className="w-3.5 h-3.5 text-blue-600" />
                  {wordProgress ? t('Preparando el Word… {p}', { p: wordProgress }) : t('Descargar Word')}
                </button>
                <div className="my-1 border-t border-slate-100" />
                <label className="w-full flex items-center gap-2 px-3 py-2 hover:bg-slate-50 cursor-pointer">
                  <input type="checkbox" checked={settings.noQuantities} disabled={final} onChange={e => setSettings({ noQuantities: e.target.checked })} />
                  {t('Dejar fuera las cantidades')}
                </label>
                <div className="my-1 border-t border-slate-100" />
                <button
                  onClick={() => {
                    setMenu(false);
                    onHide(r);
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-slate-50"
                >
                  {r.hidden ? <Eye className="w-3.5 h-3.5 text-slate-500" /> : <EyeOff className="w-3.5 h-3.5 text-slate-500" />}
                  {r.hidden ? t('Mostrar en la lista') : t('Ocultar de la lista')}
                </button>
                {canDelete && (
                  <button
                    onClick={() => {
                      setMenu(false);
                      onDelete(r);
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 text-left text-red-600 hover:bg-red-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {t('Borrar este informe')}
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Phone: one side at a time */}
      <div className="md:hidden flex gap-1 p-1 mx-3 mt-2 bg-slate-200 rounded-lg">
        {(['edit', 'preview'] as const).map(k => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className={`flex-1 py-1.5 text-xs font-medium rounded-md ${tab === k ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}
          >
            {k === 'edit' ? t('Editar') : t('Vista previa')}
          </button>
        ))}
      </div>

      <div className="flex-1 min-h-0 grid md:grid-cols-[380px_1fr]">
        {/* Settings */}
        <div className={`${tab === 'edit' ? 'block' : 'hidden'} md:block min-h-0 overflow-y-auto p-3 sm:p-4 space-y-3 border-r border-slate-200`}>
          {final && (
            <div className="flex gap-2 rounded-xl border border-green-200 bg-green-50 px-3 py-2.5 text-[11px] text-green-900">
              <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>
                {frozen
                  ? t('Informe final: congelado con los datos del {d}. Siempre sale igual. Para cambiarlo, pásalo a Borrador (arriba).', {
                      d: new Date(frozen.at).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }),
                    })
                  : t('Informe final sin datos congelados: pásalo a Borrador y otra vez a Final para congelarlo.')}
              </span>
            </div>
          )}
          <fieldset disabled={final} className={`min-w-0 space-y-3 ${final ? 'opacity-60 pointer-events-none select-none' : ''}`}>
          <div className={`${card} p-3`}>
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">{t('Periodo del informe')}</p>
                <p className="text-sm font-semibold text-slate-900">{shortRange(r.period_from, r.period_to)}</p>
              </div>
              <button onClick={() => setChanging(c => !c)} className="px-2.5 py-1 text-xs font-medium text-blue-700 border border-slate-200 rounded-lg hover:bg-blue-50">
                {t('Cambiar')}
              </button>
            </div>
            {changing && (
              <div className="mt-2 space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-[11px] text-slate-500">
                    {t('Desde')}
                    <input type="date" value={from} onChange={e => setFrom(e.target.value)} className={field} />
                  </label>
                  <label className="text-[11px] text-slate-500">
                    {t('Hasta')}
                    <input type="date" value={to} onChange={e => setTo(e.target.value)} className={field} />
                  </label>
                </div>
                <p className="text-[11px] text-slate-500">{t('Al cambiar el periodo se vuelven a elegir los defectos trabajados en esas fechas.')}</p>
                <div className="flex justify-end gap-2">
                  <button onClick={() => setChanging(false)} className="px-2.5 py-1 text-xs text-slate-600 border border-slate-200 rounded-lg hover:bg-slate-50">
                    {t('Cancelar')}
                  </button>
                  <button onClick={applyPeriod} className="px-2.5 py-1 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800">
                    {t('Aplicar')}
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className={`${card} p-3`}>
            <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-1.5">{t('Tamaño de texto')}</p>
            <div className="flex gap-1 p-1 bg-slate-100 rounded-lg">
              {sizeBtn(0, 'A')}
              {sizeBtn(1, 'A+')}
              {sizeBtn(2, 'A++')}
            </div>
          </div>

          <div className={card}>
            <div className="px-3 pt-3 pb-1">
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">{t('Secciones')}</p>
            </div>
            <div className="px-3 py-2 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <p className="flex-1 text-sm font-semibold text-slate-900">{t('Portada')}</p>
                <button onClick={() => setOpenCover(v => !v)} className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:underline">
                  <Pencil className="w-3 h-3" />
                  {t('Editar')}
                  {openCover ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                </button>
              </div>
              {openCover && (
              <div className="grid grid-cols-2 gap-2 mt-2">
                <label className="text-[11px] text-slate-500">
                  {t('Número de informe')}
                  <input
                    value={number}
                    onChange={e => {
                      const n = parseInt(e.target.value, 10);
                      if (!isNaN(n) && n > 0) patch({ number: n });
                    }}
                    inputMode="numeric"
                    className={field}
                  />
                </label>
                <label className="text-[11px] text-slate-500">
                  {t('Cliente / contacto')}
                  <input value={r.client} onChange={e => patch({ client: e.target.value })} className={field} />
                </label>
                <label className="text-[11px] text-slate-500">
                  {t('Preparado por')}
                  <input value={r.prepared_by} onChange={e => patch({ prepared_by: e.target.value })} className={field} />
                </label>
                <label className="text-[11px] text-slate-500">
                  {t('Revisado por')}
                  <input value={r.reviewed_by} onChange={e => patch({ reviewed_by: e.target.value })} className={field} />
                </label>
                {(() => {
                  const o = build(period, included, r, settings);
                  const stages = allStagesOf(included).map(titleCase).join(' and ');
                  return (
                    <>
                      <label className="col-span-2 text-[11px] text-slate-500">
                        {t('Nombre del proyecto')}
                        <input value={settings.coverName ?? ''} placeholder={o.projectName} onChange={e => setSettings({ coverName: e.target.value })} className={field} />
                      </label>
                      <label className="col-span-2 text-[11px] text-slate-500">
                        {t('Dirección')}
                        <input value={settings.coverAddress ?? ''} placeholder={o.address} onChange={e => setSettings({ coverAddress: e.target.value })} className={field} />
                      </label>
                      <label className="col-span-2 text-[11px] text-slate-500">
                        {t('Línea bajo la dirección')}
                        <input
                          value={settings.coverScope ?? ''}
                          placeholder={`Façade Remediation · ${stages || '—'}`}
                          onChange={e => setSettings({ coverScope: e.target.value })}
                          className={field}
                        />
                      </label>
                      <p className="col-span-2 text-[10px] text-slate-400">{t('Vacío: se usa el texto automático (en gris).')}</p>
                    </>
                  );
                })()}
              </div>
              )}
            </div>
            {full.map((key, i) => {
              if (isPointKey(key)) {
                const c = points.find(p => `c:${p.id}` === key);
                if (!c) return null;
                return (
                  <Point
                    key={key}
                    c={c}
                    number={numsAll[key] || '—'}
                    handle={drag.handleProps(i)}
                    row={drag.rowProps(i)}
                    active={drag.dragging === i}
                    newPageDefault={firstPointId === c.id}
                    open={openOpts === key}
                    onToggle={() => setOpenOpts(k => (k === key ? null : key))}
                    onChange={x => updatePoint(c.id, x)}
                    onRemove={() => removePoint(c.id)}
                  />
                );
              }
              const s = SECTIONS.find(x => x.key === key)!;
              const on = settings.sections[s.key];
              return (
                <div
                  key={s.key}
                  {...drag.rowProps(i)}
                  className={`px-3 py-2.5 border-b border-slate-100 last:border-b-0 transition-colors ${drag.dragging === i ? 'bg-blue-50' : ''}`}
                >
                  <div className="flex items-center gap-2">
                    <span {...drag.handleProps(i)} title={t('Arrastra para mover')} className="p-1 -m-1 text-slate-400 hover:text-slate-700 select-none">
                      <Menu className="w-4 h-4" />
                    </span>
                    <span className="text-xs font-light text-indigo-500 w-5">{nums[s.key] || '—'}</span>
                    <span className={`flex-1 text-xs font-medium ${on ? 'text-slate-900' : 'text-slate-400'}`}>{s.title}</span>
                    <Switch on={on} onChange={v => setSection(s.key, v)} label={t('En el PDF')} />
                  </div>
                  {on && (
                    <div className="ml-11 mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                      <button
                        onClick={() => setOpenOpts(k => (k === s.key ? null : s.key))}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:underline"
                      >
                        <Pencil className="w-3 h-3" />
                        {t('Editar')}
                        {openOpts === s.key ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                      </button>
                      {openOpts !== s.key && (settings.texts[s.key] !== undefined || settings.titles?.[s.key]?.trim() || settings.extras?.[s.key]?.table || settings.extras?.[s.key]?.photos?.length) && (
                        <span className="text-[10px] text-slate-400">{t('Editado')}</span>
                      )}
                    </div>
                  )}
                  {on && openOpts === s.key && (
                    <div className="ml-11 mt-1.5">
                      <label className="block text-[11px] text-slate-500 mb-1">
                        {t('Título')}
                        <input
                          value={settings.titles?.[s.key] ?? ''}
                          placeholder={s.title}
                          onChange={e => setSettings({ titles: { ...(settings.titles || {}), [s.key]: e.target.value } })}
                          className={field}
                        />
                      </label>
                      <span className="block text-[11px] text-slate-500 mb-0.5">{t('Texto')}</span>
                      <RichTextarea
                        value={settings.texts[s.key] ?? auto[s.key]}
                        onChange={v => setText(s.key, v)}
                        rows={s.key === 'work' ? 7 : 3}
                        placeholder={t('Sin texto: escribe uno si quieres.')}
                      />
                      {settings.texts[s.key] !== undefined && (
                        <button onClick={() => setText(s.key, undefined)} className="mt-1 inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-900">
                          <RotateCcw className="w-3 h-3" />
                          {t('Volver al texto automático')}
                        </button>
                      )}
                      <label className="mt-1.5 flex items-center gap-1 text-[11px] text-slate-500">
                        <input
                          type="checkbox"
                          checked={settings.breaks[s.key] ?? DEFAULT_BREAKS[s.key]}
                          onChange={e => setBreak(s.key, e.target.checked)}
                        />
                        {t('Empieza en página nueva')}
                      </label>
                    </div>
                  )}
                  {s.key === 'overview' && on && openOpts === 'overview' && (() => {
                    const rows = overviewRowsOf(options());
                    const own = !!settings.overviewRows;
                    const put = (next: [string, string][]) => setSettings({ overviewRows: next });
                    return (
                      <div className="ml-11 mt-2 rounded-lg bg-slate-50 px-2.5 py-2">
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <span className="text-[11px] font-medium text-slate-600">{t('Tabla del proyecto')}</span>
                          {own && (
                            <button onClick={() => setSettings({ overviewRows: undefined })} className="text-[11px] font-medium text-blue-700 hover:underline">
                              {t('Volver a la tabla automática')}
                            </button>
                          )}
                        </div>
                        <div className="space-y-1">
                          {rows.map(([k, v], ri) => (
                            <div key={ri} className="grid grid-cols-[7rem_1fr_auto] items-center gap-1">
                              <input
                                value={k}
                                onChange={e => put(rows.map((r, j) => (j === ri ? [e.target.value, r[1]] : r)))}
                                className={`${field} !text-[10px] font-semibold uppercase`}
                              />
                              <input value={v} onChange={e => put(rows.map((r, j) => (j === ri ? [r[0], e.target.value] : r)))} className={field} />
                              <button onClick={() => put(rows.filter((_, j) => j !== ri))} title={t('Quitar fila')} className="p-1 text-slate-400 hover:text-red-600">
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          ))}
                        </div>
                        <button onClick={() => put([...rows, ['', '']])} className="mt-1.5 text-[11px] font-medium text-blue-700 hover:underline">
                          + {t('Fila')}
                        </button>
                      </div>
                    );
                  })()}
                  {s.key === 'summary' && on && openOpts === 'summary' && (() => {
                    const o = options();
                    const every = allStagesOf(o.all);
                    const chosen = summaryStagesOf(settings, o.included, o.all);
                    const toggle = (stage: string) =>
                      !(chosen.length === 1 && chosen[0] === stage) &&
                      setSettings({ summaryStages: chosen.includes(stage) ? chosen.filter(x => x !== stage) : [...chosen, stage] });
                    return (
                      <div className="ml-11 mt-2 rounded-lg bg-slate-50 px-2.5 py-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className={`text-[11px] ${settings.summaryByStage ? 'text-slate-700' : 'text-slate-400'}`}>{t('Desglose por stage')}</span>
                          <Switch on={!!settings.summaryByStage} onChange={v => setSettings({ summaryByStage: v })} />
                        </div>
                        {settings.summaryByStage && (
                          <>
                            <div className="flex items-center justify-between gap-2 mt-2 mb-1.5">
                              <span className="text-[11px] font-medium text-slate-600">{t('Stages que se muestran')}</span>
                              {settings.summaryStages && (
                                <button onClick={() => setSettings({ summaryStages: undefined })} className="text-[11px] font-medium text-blue-700 hover:underline">
                                  {t('Solo los del periodo')}
                                </button>
                              )}
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {every.map(stage => {
                                const sel = chosen.includes(stage);
                                return (
                                  <button
                                    key={stage}
                                    onClick={() => toggle(stage)}
                                    className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold ${
                                      sel ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-slate-200 text-slate-500 hover:border-blue-300'
                                    }`}
                                  >
                                    {titleCase(stage)}
                                  </button>
                                );
                              })}
                            </div>
                            <p className="mt-1.5 text-[10px] text-slate-400">{t('Los stages sin defectos en este informe muestran todos sus defectos (marcados con *).')}</p>
                          </>
                        )}
                      </div>
                    );
                  })()}
                  {s.key === 'overall' && on && openOpts === 'overall' && (() => {
                    const o = options();
                    const every = allStagesOf(o.all);
                    const chosen = overallStagesOf(settings, o.included, o.all);
                    // At least one stage stays.
                    const toggle = (stage: string) =>
                      !(chosen.length === 1 && chosen[0] === stage) &&
                      setSettings({ overallStages: chosen.includes(stage) ? chosen.filter(x => x !== stage) : [...chosen, stage] });
                    return (
                      <div className="ml-11 mt-2 rounded-lg bg-slate-50 px-2.5 py-2">
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <span className="text-[11px] font-medium text-slate-600">{t('Stages que se muestran')}</span>
                          {settings.overallStages && (
                            <button onClick={() => setSettings({ overallStages: undefined })} className="text-[11px] font-medium text-blue-700 hover:underline">
                              {t('Solo los del periodo')}
                            </button>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {every.map(stage => {
                            const sel = chosen.includes(stage);
                            return (
                              <button
                                key={stage}
                                onClick={() => toggle(stage)}
                                className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold ${
                                  sel ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-slate-200 text-slate-500 hover:border-blue-300'
                                }`}
                              >
                                {titleCase(stage)}
                              </button>
                            );
                          })}
                        </div>
                        {(() => {
                          const oc = overallColsOf(settings);
                          const colName: Record<OverallCol, string> = {
                            total: 'Total',
                            resolved: 'Resolved',
                            wip: 'In progress',
                            progress: 'Progress',
                            forecast: 'Completion forecast',
                            status: 'Status',
                          };
                          return (
                            <>
                              <span className="block mt-3 mb-1.5 text-[11px] font-medium text-slate-600">{t('Columnas')}</span>
                              <div className="flex flex-wrap gap-1.5">
                                {OVERALL_COLS.map(c => (
                                  <button
                                    key={c}
                                    onClick={() => setSettings({ overallCols: { ...oc, [c]: !oc[c] } })}
                                    className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold ${
                                      oc[c] ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-slate-200 text-slate-500 hover:border-blue-300'
                                    }`}
                                  >
                                    {colName[c]}
                                  </button>
                                ))}
                              </div>
                              <span className="block mt-3 mb-1 text-[11px] font-medium text-slate-600">{t('Valores a mano')}</span>
                              <datalist id="status-choices">
                                {STATUS_CHOICES.map(c => (
                                  <option key={c} value={c} />
                                ))}
                              </datalist>
                              <div className="space-y-2">
                                {[...chosen, 'ALL'].map(stage => {
                                  const list = stage === 'ALL' ? o.all.filter(d => chosen.includes(d.orientation)) : o.all.filter(d => d.orientation === stage);
                                  const auto = overallRow({}, stage, list.length, list.filter(d => d.status === 'COMPLETED').length, list.filter(d => d.status === 'IN PROGRESS').length);
                                  const f = settings.stageForecast?.[stage] || {};
                                  const put = (p: Record<string, string>) =>
                                    setSettings({ stageForecast: { ...(settings.stageForecast || {}), [stage]: { ...f, ...p } } });
                                  const small = (k: 'total' | 'resolved' | 'wip' | 'pct', label: string, ph: string) => (
                                    <label className="text-[10px] text-slate-400">
                                      {label}
                                      <input value={f[k] || ''} onChange={e => put({ [k]: e.target.value })} placeholder={ph} className={`${field} !px-1.5 text-center`} />
                                    </label>
                                  );
                                  return (
                                    <div key={stage} className="rounded-md bg-white border border-slate-200 px-2 py-1.5">
                                      <span className="text-[11px] font-semibold text-slate-700">{stage === 'ALL' ? t('Todos') : titleCase(stage)}</span>
                                      <div className="grid grid-cols-4 gap-1 mt-0.5">
                                        {oc.total && small('total', 'Total', auto.total)}
                                        {oc.resolved && small('resolved', 'Resolved', auto.resolved)}
                                        {oc.wip && small('wip', 'In prog.', auto.wip)}
                                        {oc.progress && small('pct', '%', `${auto.p}%`)}
                                      </div>
                                      {(oc.forecast || oc.status) && (
                                        <div className="grid grid-cols-2 gap-1 mt-1">
                                          {oc.forecast && (
                                            <input value={f.date || ''} onChange={e => put({ date: e.target.value })} placeholder={t('Fecha estimada')} className={field} />
                                          )}
                                          {oc.status && (
                                            <input value={f.status || ''} onChange={e => put({ status: e.target.value })} placeholder={auto.status} list="status-choices" className={field} />
                                          )}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                              <p className="mt-1 text-[10px] text-slate-400">{t('Vacío: el valor de la app (en gris). Si cambias el %, la barra lo sigue.')}</p>
                            </>
                          );
                        })()}
                      </div>
                    );
                  })()}
                  {s.key === 'stages' && on && openOpts === 'stages' && (() => {
                    const o = options();
                    const list = allStagesOf(o.included);
                    if (!list.length) return null;
                    const hidden = settings.stageHidden || [];
                    const texts = settings.stageTexts || {};
                    let n = 0;
                    return (
                      <div className="ml-11 mt-2 rounded-lg bg-slate-50 px-2.5 py-2 space-y-1.5">
                        <span className="block text-[11px] font-medium text-slate-600">{t('Stages de esta sección')}</span>
                        {list.map(stage => {
                          const shown = !hidden.includes(stage);
                          const no = shown ? `${Number(nums.stages || 4)}.${++n}` : '—';
                          const count = o.included.filter(d => d.orientation === stage).length;
                          const own = texts[stage] !== undefined && texts[stage].trim() !== '';
                          return (
                            <div key={stage}>
                              <div className="flex items-center gap-2">
                                <span className="w-7 text-[11px] font-mono text-indigo-500">{no}</span>
                                <span className={`flex-1 text-[11px] font-semibold ${shown ? 'text-slate-800' : 'text-slate-400'}`}>
                                  {titleCase(stage)} <span className="font-normal text-slate-400">· {t('{n} defectos', { n: count })}</span>
                                </span>
                                <Switch
                                  on={shown}
                                  onChange={v => setSettings({ stageHidden: v ? hidden.filter(x => x !== stage) : [...hidden, stage] })}
                                />
                              </div>
                              {shown && (
                                <div className="ml-9 mt-1 mb-1 grid grid-cols-2 gap-x-3 gap-y-1">
                                  {STAGE_PARTS.map(part => {
                                    const parts = stagePartsOf(settings, stage);
                                    return (
                                      <div key={part} className="flex items-center justify-between gap-2">
                                        <span className={`text-[11px] ${parts[part] ? 'text-slate-700' : 'text-slate-400'}`}>
                                          {part === 'drawing'
                                            ? t('Dibujo de fachada')
                                            : part === 'grid'
                                              ? t('Grilla drop / nivel')
                                              : part === 'table'
                                                ? t('Tabla de defectos')
                                                : t('Evidencia fotográfica')}
                                        </span>
                                        <Switch
                                          on={parts[part]}
                                          onChange={v =>
                                            setSettings({
                                              stagePartsBy: { ...(settings.stagePartsBy || {}), [stage]: { ...(settings.stagePartsBy?.[stage] || {}), [part]: v } },
                                            })
                                          }
                                        />
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                              {shown && (
                                <div className="ml-9">
                                  <button
                                    onClick={() => setOpenStageText(k => (k === stage ? null : stage))}
                                    className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:underline"
                                  >
                                    <Pencil className="w-3 h-3" />
                                    {own ? t('Texto editado') : t('Añadir texto')}
                                  </button>
                                  {openStageText === stage && (
                                    <div className="mt-1">
                                      <RichTextarea
                                        value={texts[stage] || ''}
                                        onChange={v => setSettings({ stageTexts: { ...texts, [stage]: v } })}
                                        rows={3}
                                        placeholder={t('Texto bajo el título de este stage (opcional).')}
                                      />
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}
                  {s.key === 'stages' && on && openOpts === 'stages' && (() => {
                    const o = options();
                    const every = allStagesOf(o.all).filter(x => !!o.stageImage(x));
                    if (!every.length) return null;
                    const chosen = markingStagesOf(settings, o.stageImage);
                    const toggle = (stage: string) =>
                      setSettings({ markingStages: chosen.includes(stage) ? chosen.filter(x => x !== stage) : [...chosen, stage] });
                    return (
                      <div className="ml-11 mt-2 rounded-lg bg-slate-50 px-2.5 py-2">
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="text-[11px] font-medium text-slate-600">{t('Façade marking: dibujos de los stages')}</span>
                          {chosen.length > 0 && (
                            <button onClick={() => setSettings({ markingStages: [] })} className="text-[11px] font-medium text-blue-700 hover:underline">
                              {t('Quitar todos')}
                            </button>
                          )}
                        </div>
                        <p className="text-[10px] text-slate-400 mb-1.5">{t('Salen pequeños, de a dos por fila, al inicio de esta sección.')}</p>
                        <div className="flex flex-wrap gap-1.5">
                          {every.map(stage => {
                            const sel = chosen.includes(stage);
                            return (
                              <button
                                key={stage}
                                onClick={() => toggle(stage)}
                                className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold ${
                                  sel ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-slate-200 text-slate-500 hover:border-blue-300'
                                }`}
                              >
                                {titleCase(stage)}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}
                  {s.key === 'matrix' && on && openOpts === 'matrix' && (
                    <div className="ml-11 mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 rounded-lg bg-slate-50 px-2.5 py-2">
                      {MATRIX_PARTS.map(part => (
                        <div key={part} className="flex items-center justify-between gap-2">
                          <span className={`text-[11px] ${matrixParts[part] ? 'text-slate-700' : 'text-slate-400'}`}>
                            {part === 'kpis' ? t('Resumen en cifras') : t('Tabla de defectos')}
                          </span>
                          <Switch on={matrixParts[part]} onChange={v => setSettings({ matrixParts: { ...matrixParts, [part]: v } })} />
                        </div>
                      ))}
                    </div>
                  )}
                  {s.key === 'stages' && on && openOpts === 'stages' && (
                    <div className="ml-11 mt-1">
                      <button onClick={() => setPicking(p => !p)} className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:underline">
                        {picking ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                        {t('{a} de {b} defectos', { a: included.length, b: candidates.length })}
                      </button>
                      {picking && (
                        <div className="mt-1.5 max-h-72 overflow-y-auto space-y-2 pr-1">
                          {byStage.length === 0 && <p className="text-[11px] text-slate-500">{t('No hay defectos trabajados en este periodo: elige otras fechas.')}</p>}
                          {byStage.map(([stage, list]) => (
                            <div key={stage}>
                              <p className="text-[10px] font-bold text-slate-500 uppercase">{stage}</p>
                              {list.map(d => (
                                <label key={d.id} className="flex items-center gap-2 py-0.5 text-[11px] text-slate-700">
                                  <input type="checkbox" checked={ids.has(d.id)} onChange={() => toggleDefect(d.id)} />
                                  <b>#{d.rowNo}</b>
                                  <span className="text-slate-500 shrink-0">
                                    D{d.drop} / L{d.level}
                                  </span>
                                  <span className="truncate">{d.defect}</span>
                                </label>
                              ))}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  {on && openOpts === s.key && (
                    <div className="ml-11 mt-2">
                      <span className="block text-[11px] text-slate-500">{t('Tabla y fotos al final de esta sección')}</span>
                      <SectionAddOns
                        value={settings.extras?.[s.key] || {}}
                        onChange={v => setR(x => {
                          const cur = fullSettings(x.settings);
                          return { ...x, settings: { ...cur, extras: { ...(cur.extras || {}), [s.key]: v } } };
                        })}
                      />
                    </div>
                  )}
                </div>
              );
            })}
            <div className="px-3 py-3">
              <button
                onClick={addPoint}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-blue-700 border border-dashed border-blue-300 rounded-lg hover:bg-blue-50"
              >
                <Plus className="w-3.5 h-3.5" />
                {t('Añadir punto nuevo')}
              </button>
            </div>
          </div>
          </fieldset>
        </div>

        {/* Live preview */}
        <div className={`${tab === 'preview' ? 'block' : 'hidden'} md:block relative min-h-0 bg-slate-200`}>
          <iframe ref={frame} srcDoc={html} onLoad={onFrameLoad} title="preview" className="absolute inset-0 w-full h-full" />
          {loading && (
            <div className="absolute top-3 right-3 inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] text-slate-600 bg-white/90 rounded-full shadow">
              <Loader2 className="w-3 h-3 animate-spin" />
              {t('Actualizando…')}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
