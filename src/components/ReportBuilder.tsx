import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X, FileText, ChevronDown, ChevronRight, Printer } from 'lucide-react';
import { useI18n } from '../i18n';
import { DefectItem } from '../types/inspection';
import { useDefectTypes } from '../lib/defectTypes';
import { stageImageFor } from '../data/stageImages';
import { ReportPeriod, buildReportHtml, byLocation, workedIn } from '../lib/progressReport';

// Data → Progress report: choose the period (and, if wanted, the defects), then the report opens
// in a new tab ready to save as PDF.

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
  onClose: () => void;
}

export const ReportBuilder: React.FC<ReportBuilderProps> = ({ items, projectId, projectName, address, coverUrl, preparedBy, onClose }) => {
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

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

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

  const create = () => {
    const html = buildReportHtml({
      projectName,
      address,
      coverUrl,
      logoUrl: '/cpr-logo-full.png',
      period,
      reportNumber,
      client,
      preparedBy: prepared,
      reviewedBy,
      included,
      all: items,
      types,
      stageImage: s => stageImageFor(s)?.full || null,
    });
    remember();
    // Installed app (home screen): a new tab would open outside it, empty. Show it here instead.
    const standalone =
      window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
    const win = standalone ? null : window.open('', '_blank');
    if (win) {
      win.document.open();
      win.document.write(html);
      win.document.close();
      onClose();
    } else {
      setPreview(html);
    }
  };

  if (preview) {
    return (
      <div className="fixed inset-0 z-50 bg-slate-900 flex flex-col">
        <div className="flex items-center justify-between gap-2 px-3 py-2 bg-slate-900 text-white" style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top))' }}>
          <button onClick={onClose} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-white/10 hover:bg-white/20">
            <X className="w-4 h-4" />
            {t('Cerrar')}
          </button>
          <span className="text-xs font-semibold truncate">{t('Informe de avance')} {reportNumber}</span>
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

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-start justify-center p-4 overflow-y-auto" onClick={onClose}>
      <div className="w-full max-w-lg my-auto bg-white rounded-xl shadow-2xl border border-slate-200" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <FileText className="w-4 h-4 text-slate-500" />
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
            {included.length === 0 ? t('No hay defectos trabajados en este periodo: elige otras fechas.') : t('El informe se abre en otra pestaña: usa Imprimir → Guardar como PDF.')}
          </p>
        </div>

        <div className="flex justify-end gap-2 px-5 py-3 border-t border-slate-200">
          <button onClick={onClose} className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg">
            {t('Cancelar')}
          </button>
          <button
            onClick={create}
            disabled={included.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-40"
          >
            <FileText className="w-3.5 h-3.5" />
            {t('Crear informe')}
          </button>
        </div>
      </div>
    </div>
  );
};
