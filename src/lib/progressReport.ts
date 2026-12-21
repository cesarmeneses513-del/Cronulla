import { DefectItem, DefectPhoto, PhotoPhase } from '../types/inspection';
import { DefectType, measuresFor } from './defectTypes';
import { thumbUrl } from './thumb';

// Progress report (Data → Progress report): the defects worked in a period, printed to PDF from
// the browser. Written in English, the language of the clients.

export interface ReportPeriod {
  from: Date; // first day, 00:00
  to: Date; // last day, 23:59:59
}

// Photo stamps are "dd/mm/yyyy" (local time on the phone).
export const parseDay = (s?: string): Date | null => {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec((s || '').trim());
  return m ? new Date(+m[3], +m[2] - 1, +m[1], 12) : null;
};
export const inPeriod = (s: string | undefined, p: ReportPeriod) => {
  const d = parseDay(s);
  return !!d && d >= p.from && d <= p.to;
};

export const photosOf = (item: DefectItem, phase: PhotoPhase) =>
  (item.photos || []).filter((p): p is DefectPhoto => typeof p === 'object' && p.phase === phase);

// Worked in the period: a photo taken in it, or the defect taken to During / completed in it.
export const workedIn = (item: DefectItem, p: ReportPeriod) =>
  (item.photos || []).some(ph => typeof ph === 'object' && inPeriod(ph.date, p)) ||
  inPeriod(item.dateDuring, p) ||
  inPeriod(item.dateCompleted, p);

export const levelRank = (l: string) => {
  const v = (l || '').toUpperCase().trim();
  if (v === 'G' || v === 'LG') return -1;
  if (v === 'R') return 100000;
  const n = parseFloat(v.replace(/^L/, ''));
  return isNaN(n) ? 50000 : n;
};
export const dropRank = (d: string) => {
  const n = parseFloat(d);
  return isNaN(n) ? 1e9 : n;
};
export const byLocation = (a: DefectItem, b: DefectItem) =>
  a.orientation.localeCompare(b.orientation, undefined, { numeric: true }) ||
  dropRank(a.drop) - dropRank(b.drop) ||
  levelRank(a.level) - levelRank(b.level) ||
  a.rowNo.localeCompare(b.rowNo, undefined, { numeric: true });

export interface ReportOptions {
  projectName: string;
  address: string;
  coverUrl: string;
  logoUrl: string;
  period: ReportPeriod;
  reportNumber: string;
  client: string;
  preparedBy: string;
  reviewedBy: string;
  // The defects in this issue (worked in the period, as chosen), and every defect of the project
  // (for cumulative progress).
  included: DefectItem[];
  all: DefectItem[];
  types: DefectType[];
  stageImage: (stage: string) => string | null;
  // What the report editor changed (all sections, normal text, quantities shown when missing).
  settings?: Partial<ReportSettings>;
  // The report's date (a final report: when it was frozen).
  asOf?: Date;
}

// A final report keeps the data as it was when it was closed, so it always comes out the same:
// its defects in full, and of the rest of their stages only what the totals use.
export interface ReportSnapshot {
  at: string;
  included: DefectItem[];
  all: DefectItem[];
  types: DefectType[];
}
export const makeSnapshot = (included: DefectItem[], all: DefectItem[], types: DefectType[], extraStages: string[] = []): ReportSnapshot => {
  // The period's stages, and any other one section 06 shows.
  const stages = new Set([...included.map(d => d.orientation), ...extraStages]);
  const ids = new Set(included.map(d => d.id));
  return {
    at: new Date().toISOString(),
    included,
    all: all
      .filter(d => stages.has(d.orientation))
      .map(d =>
        ids.has(d.id)
          ? d
          : ({
              id: d.id,
              rowNo: d.rowNo,
              orientation: d.orientation,
              drop: d.drop,
              level: d.level,
              defect: d.defect,
              status: d.status,
              dateCompleted: d.dateCompleted,
              baseM: d.baseM,
              heightM: d.heightM,
              linearMeters: d.linearMeters,
              quantity: d.quantity,
              // Only which phases have a photo (section 02 by stage counts them).
              photos: [...new Set((d.photos || []).flatMap(p => (typeof p === 'object' && p.phase ? [p.phase] : [])))].map(phase => ({ phase, url: '' })),
            } as DefectItem)
      ),
    types,
  };
};

export type SectionKey = 'overview' | 'summary' | 'work' | 'stages' | 'matrix' | 'overall' | 'byType';
export const SECTION_KEYS: SectionKey[] = ['overview', 'summary', 'work', 'stages', 'matrix', 'overall', 'byType'];
export interface ReportSettings {
  textSize: 0 | 1 | 2;
  sections: Record<SectionKey, boolean>;
  noQuantities: boolean;
  programme: string;
  nextPeriod: string;
  risks: string;
  // Each section's paragraph written by hand (missing: the automatic one).
  texts: Partial<Record<SectionKey, string>>;
  // Whether a section starts on a new page (missing: as usual, see DEFAULT_BREAKS).
  breaks: Partial<Record<SectionKey, boolean>>;
  // The order of the sections and the extra points ('c:<id>'), mixed (missing: the usual one, points at the end).
  order?: string[];
  // What section 04 shows for each stage (missing: everything); stagePartsBy: one stage's own choice.
  stageParts?: Partial<Record<StagePart, boolean>>;
  stagePartsBy?: Record<string, Partial<Record<StagePart, boolean>>>;
  // What section 05 shows (missing: everything).
  matrixParts?: Partial<Record<MatrixPart, boolean>>;
  // Points added by hand at the end (title, text, a table, photos).
  custom?: CustomSection[];
  // The stages section 06 shows (missing: those of this period's defects).
  overallStages?: string[];
  // Section 04 opens with these stages' façade drawings side by side ("Façade marking"; missing: none).
  markingStages?: string[];
  // Stages left out of section 04 (their 4.x block), and a text of its own under each stage's title.
  stageHidden?: string[];
  stageTexts?: Record<string, string>;
  // Cover written by hand (missing or empty: the project's name, address and "Façade Remediation · stages").
  coverName?: string;
  coverAddress?: string;
  coverScope?: string;
  // Section 02 adds a table with its figures stage by stage.
  summaryByStage?: boolean;
  // The stages of that table (missing: this period's); stages without defects this period show all of theirs.
  summaryStages?: string[];
  // Section 06: completion date forecast and status columns, written per stage ('ALL': the total row).
  overallForecast?: boolean;
  // Each row's values written by hand (empty: the app's); also the forecast date and status.
  stageForecast?: Record<string, OverallEdit>;
  // Which columns of section 06 are shown (missing: the numbers yes; forecast and status as overallForecast).
  overallCols?: Partial<Record<OverallCol, boolean>>;
  // Section 01's table written by hand (label, value); missing: the automatic rows.
  overviewRows?: [string, string][];
  // Section titles written by hand (missing or empty: the usual one).
  titles?: Partial<Record<SectionKey, string>>;
  // A table and photos added at the end of a section, as in the extra points.
  extras?: Partial<Record<SectionKey, AddOnSet>>;
}
// Section 02 stage by stage: this issue's defects of each stage; a stage with none this period
// (added by hand) counts every defect of its own (`whole`).
export const summaryStagesOf = (s: Partial<ReportSettings> | undefined, included: DefectItem[], all: DefectItem[]) => {
  const period = [...new Set(included.map(d => d.orientation))];
  const present = new Set(all.map(d => d.orientation));
  return [...new Set(s?.summaryStages ?? period)].filter(x => present.has(x) || period.includes(x)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
};
export const summaryRows = (included: DefectItem[], all: DefectItem[] = included, stages?: string[]) =>
  (stages ?? [...new Set(included.map(d => d.orientation))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })))
    .map(s => {
      const mine = included.filter(d => d.orientation === s);
      const whole = !mine.length;
      const list = whole ? all.filter(d => d.orientation === s) : mine;
      const has = (d: DefectItem, ph: PhotoPhase) => photosOf(d, ph).length > 0;
      const done = list.filter(d => d.status === 'COMPLETED').length;
      const wip = list.filter(d => d.status === 'IN PROGRESS').length;
      return {
        s,
        whole,
        n: list.length,
        b: list.filter(d => has(d, 'BEFORE')).length,
        d: list.filter(d => has(d, 'IN PROGRESS')).length,
        a: list.filter(d => has(d, 'COMPLETED')).length,
        pending: list.length - done - wip,
        p: pct(done, list.length),
      };
    });

export type OverallCol = 'total' | 'resolved' | 'wip' | 'progress' | 'forecast' | 'status';
export const OVERALL_COLS: OverallCol[] = ['total', 'resolved', 'wip', 'progress', 'forecast', 'status'];
export interface OverallEdit {
  date?: string;
  status?: string;
  total?: string;
  resolved?: string;
  wip?: string;
  pct?: string;
}
export const overallColsOf = (s?: Partial<ReportSettings>): Record<OverallCol, boolean> => ({
  total: s?.overallCols?.total ?? true,
  resolved: s?.overallCols?.resolved ?? true,
  wip: s?.overallCols?.wip ?? true,
  progress: s?.overallCols?.progress ?? true,
  forecast: s?.overallCols?.forecast ?? !!s?.overallForecast,
  status: s?.overallCols?.status ?? !!s?.overallForecast,
});
// A row of section 06 as it goes in the report: the hand-written values over the app's.
export const overallRow = (s: Partial<ReportSettings> | undefined, key: string, n: number, done: number, wip: number) => {
  const e = s?.stageForecast?.[key] || {};
  const num = (v: string | undefined, d: number) => {
    const x = parseFloat(String(v ?? '').replace('%', '').replace(',', '.'));
    return v?.trim() && !isNaN(x) ? x : d;
  };
  const total = num(e.total, n);
  const resolved = num(e.resolved, done);
  const inProg = num(e.wip, wip);
  const p = Math.max(0, Math.min(100, Math.round(num(e.pct, pct(resolved, total)))));
  const w = Math.max(0, Math.min(100 - p, total ? Math.round((inProg / total) * 100) : 0));
  return {
    total: e.total?.trim() || String(n),
    resolved: e.resolved?.trim() || String(done),
    wip: e.wip?.trim() || String(wip),
    p,
    w,
    date: e.date?.trim() || '—',
    status: e.status?.trim() || (p === 100 ? 'Completed' : p || inProg ? 'In progress' : 'Not started'),
  };
};
// A stage's status when none was written: from its numbers.
export const autoStatus = (n: number, done: number, wip: number) =>
  n && done === n ? 'Completed' : done || wip ? 'In progress' : 'Not started';
export const STATUS_CHOICES = ['Completed', 'On track', 'In progress', 'Not started', 'Delayed', 'On hold'];
const statusPill = (v: string) => {
  const k = v.toLowerCase();
  const cls = /complete|done/.test(k) ? 'ok' : /delay|hold|behind|risk/.test(k) ? 'bad' : /not started|pending/.test(k) ? 'todo' : 'wip';
  return `<span class="pill ${cls}">${esc(v)}</span>`;
};

// Section 01's table: the rows written by hand, otherwise the project, location, stages and period.
export const overviewRowsOf = (o: ReportOptions): [string, string][] => {
  if (o.settings?.overviewRows) return o.settings.overviewRows;
  const p = withCover(o);
  const stages = [...new Set(o.included.map(d => d.orientation))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return [
    ['PROJECT', `${p.projectName} – Façade Remediation`],
    ['LOCATION', p.address || '—'],
    ['ACTIVE STAGE', stages.map(titleCase).join(' and ') || '—'],
    ['REPORTING PERIOD', `${fmtDate(o.period.from)} – ${fmtDate(o.period.to)}`],
  ];
};

export const SECTION_TITLES: Record<SectionKey, string> = {
  overview: 'Project overview',
  summary: 'Defect & repair register — summary',
  work: 'Work completed this period',
  stages: 'Stage-by-stage progress',
  matrix: 'Defect traceability matrix — B / D / A',
  overall: 'Overall progress status',
  byType: 'Progress by defect type',
};
export const sectionTitleOf = (s: Partial<ReportSettings> | undefined, k: SectionKey) => s?.titles?.[k]?.trim() || SECTION_TITLES[k];
// The rows of a hand-made table that have something (the first one: the column titles).
export const tableRows = (t?: string[][]) =>
  t && t.some(r => r.some(c => c.trim())) ? t.filter((r, i) => i === 0 || r.some(x => x.trim())) : [];
const byStageName = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
// Every stage with defects in the project, in order.
export const allStagesOf = (all: DefectItem[]) => [...new Set(all.map(d => d.orientation).filter(Boolean))].sort(byStageName);
// The stages of section 06: the ones chosen (that still have defects), otherwise this period's.
export const overallStagesOf = (s: Partial<ReportSettings> | undefined, included: DefectItem[], all: DefectItem[]): string[] => {
  const period = [...new Set(included.map(d => d.orientation))].sort(byStageName);
  if (!s?.overallStages) return period;
  const present = new Set(all.map(d => d.orientation));
  return [...new Set(s.overallStages)].filter(x => present.has(x)).sort(byStageName);
};

// The stages of the "Façade marking" grid: those chosen that have a drawing, in order.
export const markingStagesOf = (s: Partial<ReportSettings> | undefined, stageImage: (stage: string) => string | null): string[] =>
  [...new Set(s?.markingStages || [])].filter(x => !!stageImage(x)).sort(byStageName);

export type StagePart = 'drawing' | 'grid' | 'table' | 'photos';
export const STAGE_PARTS: StagePart[] = ['drawing', 'grid', 'table', 'photos'];
export const stagePartsOf = (s?: Partial<ReportSettings>, stage?: string): Record<StagePart, boolean> => {
  const own = (stage && s?.stagePartsBy?.[stage]) || {};
  return {
    drawing: own.drawing ?? s?.stageParts?.drawing ?? true,
    grid: own.grid ?? s?.stageParts?.grid ?? true,
    table: own.table ?? s?.stageParts?.table ?? true,
    photos: own.photos ?? s?.stageParts?.photos ?? true,
  };
};
export type MatrixPart = 'kpis' | 'table';
export const MATRIX_PARTS: MatrixPart[] = ['kpis', 'table'];
export const matrixPartsOf = (s?: Partial<ReportSettings>): Record<MatrixPart, boolean> => ({
  kpis: s?.matrixParts?.kpis ?? true,
  table: s?.matrixParts?.table ?? true,
});
export interface CustomSection {
  id: string;
  title: string;
  text: string;
  // First row: the column titles.
  table?: string[][];
  photos?: string[];
  // Starts on a new page (missing: only the first point does).
  newPage?: boolean;
  // Table text: 0 normal, 1 small, 2 very small. Photos per row (missing: 2).
  tableSize?: TableSize;
  photoCols?: PhotoCols;
  photoSize?: number;
}
export type TableSize = 0 | 1 | 2;
export type PhotoCols = 1 | 2 | 3;
// A table and photos added by hand, with their sizes.
export interface AddOnSet {
  table?: string[][];
  photos?: string[];
  tableSize?: TableSize;
  photoCols?: PhotoCols;
  // How wide the photos are, in % of the page width (missing: 100).
  photoSize?: number;
}
// The photos' width in % (40 to 100).
export const photoSizeOf = (a?: AddOnSet) => Math.min(100, Math.max(40, Math.round(a?.photoSize ?? 100)));
// Photos alone in their row are shown whole and sharper.
export const photoWidthPx = (a?: AddOnSet) => ((a?.photoCols ?? 2) === 1 ? 1600 : 640);
// The points added by hand (reports from before them: their Programme / Next period / Risks texts).
export const customOf = (s?: Partial<ReportSettings>): CustomSection[] =>
  s?.custom ??
  EXTRA_SECTIONS.filter(x => (s?.[x.key] || '').trim()).map(x => ({ id: x.key, title: x.title, text: s?.[x.key] || '' }));
const hasRows = (t?: string[][]) => !!t && t.some(r => r.some(c => c.trim()));
// A point goes in the report once it has something in it.
export const customFilled = (c: CustomSection) => !!(c.title.trim() || c.text.trim() || hasRows(c.table) || c.photos?.length);
// The sections in the order chosen (any missing one goes at the end, in its usual place).
export const orderOf = (s?: Partial<ReportSettings>): SectionKey[] => {
  const chosen = (s?.order || []).filter((k, i, a): k is SectionKey => SECTION_KEYS.includes(k as SectionKey) && a.indexOf(k) === i);
  return [...chosen, ...SECTION_KEYS.filter(k => !chosen.includes(k))];
};
export const isPointKey = (k: string) => k.startsWith('c:');
// Sections and extra points together, in the order chosen: a missing section goes after the last
// section, a missing point at the end.
export const fullOrderOf = (s?: Partial<ReportSettings>): string[] => {
  const points = customOf(s).map(c => `c:${c.id}`);
  const valid = new Set<string>([...SECTION_KEYS, ...points]);
  const out = (s?.order || []).filter((k, i, a) => valid.has(k) && a.indexOf(k) === i);
  SECTION_KEYS.forEach(k => {
    if (out.includes(k)) return;
    let at = -1;
    out.forEach((x, i) => !isPointKey(x) && (at = i));
    out.splice(at + 1, 0, k);
  });
  points.forEach(k => !out.includes(k) && out.push(k));
  return out;
};
// What is in the report (sections switched on, points with something in them), with its number.
export const numbersAll = (s: ReportSettings): Record<string, string> => {
  const byId = new Map(customOf(s).map(c => [`c:${c.id}`, c]));
  const out: Record<string, string> = {};
  let n = 0;
  fullOrderOf(s).forEach(k => {
    const shown = isPointKey(k) ? !!byId.get(k) && customFilled(byId.get(k)!) : s.sections[k as SectionKey];
    if (shown) out[k] = String(++n).padStart(2, '0');
  });
  return out;
};
// Each section's number in the report (only those in it, in the chosen order, points included).
export const numbersOf = (s: ReportSettings): Partial<Record<SectionKey, string>> => {
  const all = numbersAll(s);
  const out: Partial<Record<SectionKey, string>> = {};
  SECTION_KEYS.forEach(k => all[k] && (out[k] = all[k]));
  return out;
};
// Whether a point starts a page: its own choice, otherwise only the first point does.
export const pointStartsPage = (s: Partial<ReportSettings> | undefined, c: CustomSection) =>
  c.newPage ?? customOf(s).filter(customFilled)[0]?.id === c.id;
export const DEFAULT_BREAKS: Record<SectionKey, boolean> = {
  overview: true,
  summary: false,
  work: true,
  stages: true,
  matrix: true,
  overall: true,
  byType: false,
};
export const defaultSettings = (): ReportSettings => ({
  textSize: 0,
  sections: { overview: true, summary: true, work: true, stages: true, matrix: true, overall: true, byType: true },
  noQuantities: false,
  programme: '',
  nextPeriod: '',
  risks: '',
  texts: {},
  breaks: {},
});
export const fullSettings = (s?: Partial<ReportSettings>): ReportSettings => {
  const d = defaultSettings();
  return {
    ...d,
    ...(s || {}),
    sections: { ...d.sections, ...(s?.sections || {}) },
    texts: { ...(s?.texts || {}) },
    breaks: { ...(s?.breaks || {}) },
  };
};
// The free-text sections, in their order at the end of the report.
export const EXTRA_SECTIONS = [
  { key: 'programme', title: 'Programme', label: 'PROGRAMME' },
  { key: 'nextPeriod', title: 'Next period — look-ahead', label: 'NEXT PERIOD — LOOK-AHEAD' },
  { key: 'risks', title: 'Risks & issues', label: 'RISKS & ISSUES' },
] as const;

const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export const fmtDate = (d: Date) => d.toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric' });
export const fmtShort = (s?: string) => {
  const d = parseDay(s);
  return d ? d.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
};
export const abs = (url: string) => (url.startsWith('/') ? window.location.origin + url : url);
// JPEG previews: Chrome keeps them compressed inside the PDF (WebP ones would be stored raw).
export const img = (url: string, w: number) => {
  const t = thumbUrl(url, w);
  return abs(t.startsWith('/api/thumb') ? `${t}&f=jpg` : t);
};
export const num = (v?: string) => {
  const n = parseFloat(String(v ?? '').replace(',', '.'));
  return isNaN(n) ? 0 : n;
};
export const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const stageShort = (s: string) => s.replace(/^STAGE\s*/i, 'St');
export const loc = (d: DefectItem) => `${stageShort(d.orientation)} / D${d.drop} / L${d.level}`;
export const titleCase = (s: string) => s.toLowerCase().replace(/\b\w/g, c => c.toUpperCase());

export const statusOf = (d: DefectItem) =>
  d.status === 'COMPLETED' ? 'Completed' : d.status === 'IN PROGRESS' ? 'In progress' : 'Not started';
const pill = (d: DefectItem) => {
  const s = statusOf(d);
  const cls = s === 'Completed' ? 'ok' : s === 'In progress' ? 'wip' : 'todo';
  return `<span class="pill ${cls}">${s}</span>`;
};
const tick = (on: boolean) => (on ? '<span class="tick">✓</span>' : '<span class="dash">—</span>');

// Quantity of a defect in its type's unit (m², Lm, units), for the progress-by-type table.
export const measureOf = (d: DefectItem, types: DefectType[]) => {
  const m = measuresFor(d.defect, types)[0];
  if (m === 'area') return { unit: 'm²', value: num(d.baseM) * num(d.heightM) };
  if (m === 'linear') return { unit: 'Lm', value: num(d.linearMeters) };
  return { unit: 'unit', value: num(d.quantity) };
};

// The paragraph the report writes by itself under each section's title (the editor lets it be
// rewritten by hand).
export function autoTexts(o: ReportOptions): Record<SectionKey, string> {
  const { period, included, all } = o;
  const st = fullSettings(o.settings);
  const today = fmtDate(o.asOf || new Date());
  const stages = [...new Set(included.map(d => d.orientation))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const stagesText = stages.map(titleCase).join(' and ');
  const has = (d: DefectItem, ph: PhotoPhase) => photosOf(d, ph).length > 0;
  const total = included.length;
  const completed = included.filter(d => d.status === 'COMPLETED').length;
  const team = [
    ...new Set(
      included.flatMap(d => (d.photos || []).filter((p): p is DefectPhoto => typeof p === 'object' && !!p.by && inPeriod(p.date, period)).map(p => p.by!))
    ),
  ];
  const typesWorked = [...new Set(included.map(d => titleCase(d.defect)))];
  const fullyDocumented = included.filter(d => has(d, 'BEFORE') && has(d, 'IN PROGRESS') && has(d, 'COMPLETED')).length;
  const count = new Map<string, number>();
  included.forEach(d => count.set(d.orientation, (count.get(d.orientation) || 0) + 1));
  const main = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  return {
    overview: '',
    summary: `Data extracted from CPR Inspection Gallery as at ${today}. This summary covers ${stagesText || 'the stages worked'}.`,
    work:
      `The following remediation works were carried out between ${fmtDate(period.from)} and ${fmtDate(period.to)}. ` +
      (main ? `Works during this reporting period focused primarily on ${titleCase(main)}. ` : '') +
      `${team.length ? `Field activities carried out by the site team (${team.join(', ')})` : 'Field activities'} included ${typesWorked.join(', ').toLowerCase() || 'façade repairs'}. ` +
      `A total of ${total} defects recorded active field work during this period, with photographic evidence uploaded to the system. ` +
      `Of the ${total} defects worked, ${fullyDocumented} have been fully documented (Before / During / After) and ${completed} are completed.`,
    stages:
      'The remediation works carried out on each active stage: the façade reference drawing, the drop/level grid with every defect worked this period marked, and the Before / During / After photographic evidence for each defect.',
    matrix: 'Every defect worked during this reporting period, sorted by drop and level within each stage, with its photographic evidence status and remediation progress.',
    overall: o.settings?.overallStages
      ? `Cumulative defect resolution across ${overallStagesOf(o.settings, included, all).map(titleCase).join(', ').replace(/, ([^,]*)$/, ' and $1') || 'the stages selected'} (every defect of each stage, not only this period's), as at ${today}.`
      : `Cumulative defect resolution across the stages in this issue (every defect of each stage, not only this period's), as at ${today}.`,
    byType: `Every defect identified on ${stagesText}, by defect type${st.noQuantities ? '' : ' and quantity'}, and how much of it has been repaired, as at ${today}.`,
  };
}

// A section's text as it goes in the report: the hand-written one, otherwise the automatic one.
export const sectionText = (o: ReportOptions, auto: Record<SectionKey, string>, k: SectionKey) => {
  const own = o.settings?.texts?.[k];
  return own !== undefined ? own : auto[k];
};
export const startsPage = (o: ReportOptions, k: SectionKey) => o.settings?.breaks?.[k] ?? DEFAULT_BREAKS[k];

// Text split in lines: each line a paragraph; "- " (or •, ●, ▪… as pasted from Word) a bullet,
// "1. " / "a) " a numbered item. Inside a line, **bold** and *italic*.
export interface TextLine {
  kind: 'p' | 'ul' | 'ol';
  text: string;
  // A numbered item's own label ("1.", "a)").
  label?: string;
}
const BULLET = /^\s*[-•●▪◦○■□–*]\s+/;
const NUMBER = /^\s*((?:\d{1,3}|[a-zA-Z])[.)])\s+/;
// Text copied from a PDF breaks every line: a line that starts in lower case (or with a number
// that isn't a list item) carries on the line before it.
const carriesOn = (l: string) => /^\s*([a-z]|\d+(?![.)]\s))/.test(l);
export const textLines = (s: string): TextLine[] => {
  const out: TextLine[] = [];
  s.trim()
    .split(/\n/)
    .filter(l => l.trim())
    .forEach(l => {
      if (BULLET.test(l)) return out.push({ kind: 'ul', text: l.replace(BULLET, '').trim() });
      const n = l.match(NUMBER);
      if (n) return out.push({ kind: 'ol', text: l.slice(n[0].length).trim(), label: n[1] });
      const prev = out[out.length - 1];
      if (prev && carriesOn(l)) prev.text += ' ' + l.trim();
      else out.push({ kind: 'p', text: l.trim() });
    });
  return out;
};
// **bold** and *italic* inside a line, as pieces.
export const inlinePieces = (s: string): { text: string; bold?: boolean; italic?: boolean }[] => {
  const out: { text: string; bold?: boolean; italic?: boolean }[] = [];
  const re = /\*\*([^*]+)\*\*|\*([^*\s][^*]*)\*/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push({ text: s.slice(last, m.index) });
    out.push(m[1] !== undefined ? { text: m[1], bold: true } : { text: m[2], italic: true });
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push({ text: s.slice(last) });
  return out;
};
const richHtml = (s: string) =>
  inlinePieces(s)
    .map(x => (x.bold ? `<b>${esc(x.text)}</b>` : x.italic ? `<i>${esc(x.text)}</i>` : esc(x.text)))
    .join('');
// Each line its own block (so a long list can carry on to the next page); list items hang
// their text past the bullet, like Word.
export const textHtml = (s: string) =>
  textLines(s)
    .map(l =>
      l.kind === 'p'
        ? `<p>${richHtml(l.text)}</p>`
        : `<p class="li"><span class="bu">${l.kind === 'ul' ? '•' : esc(l.label)}</span><span>${richHtml(l.text)}</span></p>`
    )
    .join('');

// The project's name and address as the cover shows them (also in the headers and the overview).
export const withCover = (o: ReportOptions): ReportOptions => ({
  ...o,
  projectName: o.settings?.coverName?.trim() || o.projectName,
  address: o.settings?.coverAddress?.trim() || o.address,
});
export const coverScope = (o: ReportOptions, stagesText: string) =>
  o.settings?.coverScope?.trim() || `Façade Remediation · ${stagesText || '—'}`;

export function buildReportHtml(o0: ReportOptions): string {
  const o = withCover(o0);
  const { period, included, all, types } = o;
  const periodText = `${fmtDate(period.from)} – ${fmtDate(period.to)}`;
  const today = fmtDate(o.asOf || new Date());
  const stages = [...new Set(included.map(d => d.orientation))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const stagesText = stages.map(titleCase).join(' and ');
  const has = (d: DefectItem, ph: PhotoPhase) => photosOf(d, ph).length > 0;
  const total = included.length;
  const nB = included.filter(d => has(d, 'BEFORE')).length;
  const nD = included.filter(d => has(d, 'IN PROGRESS')).length;
  const nA = included.filter(d => has(d, 'COMPLETED')).length;
  const completed = included.filter(d => d.status === 'COMPLETED').length;
  const inProgress = included.filter(d => d.status === 'IN PROGRESS').length;
  const pending = total - completed - inProgress;
  const completedThis = included.filter(d => d.status === 'COMPLETED' && inPeriod(d.dateCompleted, period)).length;
  const team = [
    ...new Set(
      included.flatMap(d => (d.photos || []).filter((p): p is DefectPhoto => typeof p === 'object' && !!p.by && inPeriod(p.date, period)).map(p => p.by!))
    ),
  ];
  const typesWorked = [...new Set(included.map(d => titleCase(d.defect)))];
  const fullyDocumented = included.filter(d => has(d, 'BEFORE') && has(d, 'IN PROGRESS') && has(d, 'COMPLETED')).length;
  const st = fullSettings(o.settings);
  const on = st.sections;
  // Sections are numbered in the order they appear (a section left out doesn't leave a gap).
  const order = orderOf(st);
  const full = fullOrderOf(st);
  const numsAll = numbersAll(st);
  const nums = numbersOf(st);
  const auto = autoTexts(o);
  const paras = textHtml;
  const text = (k: SectionKey) => paras(sectionText(o, auto, k));
  // Each section is its own block; one that doesn't start a page carries on under the one before.
  // (The first one after the cover always starts its own page.)
  const firstOn: string | undefined = full.find(k => !!numsAll[k]);
  const open = (k: SectionKey, extra = '') => {
    const cont = k !== firstOn && !startsPage(o, k);
    return `<section class="page${extra}${cont ? ' cont' : ''}">`;
  };

  // Section labels were a running header; the CPR block at the top of every page replaces them.
  // Section label under the page header, as in the AIMMS reports.
  const header = (section: string) =>
    `<div class="run"><span>${esc(section)}</span><span>PROGRESS REPORT · ${esc(o.projectName.toUpperCase())}</span></div>`;

  // ── Cover
  let html = `<section class="page cover">
    <div class="brand"><span class="co">CPR GROUP AUSTRALIA PTY LTD</span><div class="brand-r"><img src="${esc(abs(o.logoUrl))}" alt="CPR"/><b class="cn">CPR Group Australia Pty Ltd</b><small>ACN 153 265 475 &nbsp;|&nbsp; ABN 72 153 265 475</small><i class="rule"></i><b>AIMMS · Building Asset Intelligent Model</b><span>Compliance, Cost, Quality, Transparency, Assurance</span></div></div>
    <div class="cover-head"><h1>PROGRESS<br/>REPORT</h1><div class="period"><small>REPORTING PERIOD</small><div>${esc(periodText)}</div></div></div>
    <h2 class="proj">${esc(o.projectName)}</h2>
    <div class="addr">${esc(o.address)}</div>
    <div class="scope">${esc(coverScope(o, stagesText))}</div>
    ${o.coverUrl ? `<div class="hero"><img src="${esc(img(o.coverUrl, 1200))}"/><span>PROGRESS REPORT · ${esc(today.toUpperCase())}</span></div>` : ''}
    <div class="meta">
      <div><small>REPORTING PERIOD</small>${esc(periodText)}</div>
      <div><small>REPORT NUMBER</small>${esc(o.reportNumber || '—')}</div>
      <div><small>REPORT DATE</small>${esc(today)}</div>
      <div><small>CLIENT / CONTACT</small>${esc(o.client || '—')}</div>
      <div><small>PREPARED BY</small>${esc(o.preparedBy || '—')}</div>
      <div><small>REVIEWED BY</small>${esc(o.reviewedBy || '—')}</div>
    </div>
  </section>`;

  // ── 01 overview + 02 summary
  // Each section is made apart, then they are put together in the chosen order.
  const cover = html;
  html = '';
  const parts: Partial<Record<SectionKey, string>> = {};
  const T = (k: SectionKey) => sectionTitleOf(st, k);
  // A table and photos (in the extra points and at the end of any section).
  const addOns = (a?: AddOnSet) => {
    const rows = tableRows(a?.table);
    const photos = a?.photos ?? [];
    const size = ['', ' tsm', ' txs'][a?.tableSize ?? 0] ?? '';
    const table = rows.length
      ? `<table class="grid${size}"><thead><tr>${rows[0].map(x => `<th>${esc(x)}</th>`).join('')}</tr></thead><tbody>${rows
          .slice(1)
          .map(r => `<tr>${r.map(x => `<td>${esc(x)}</td>`).join('')}</tr>`)
          .join('')}</tbody></table>`
      : '';
    const n = a?.photoCols ?? 2;
    const sz = photoSizeOf(a);
    const pics = Array.from({ length: Math.ceil(photos.length / n) }, (_, k) =>
      `<div class="cpics c${n}" style="width:${sz}%;--s:${sz / 100}">${photos
        .slice(k * n, k * n + n)
        .map(u => `<img src="${esc(img(u, photoWidthPx(a)))}"/>`)
        .join('')}</div>`
    ).join('');
    return table + pics;
  };
  const take = (k: SectionKey) => {
    const more = html ? addOns(st.extras?.[k]) : '';
    if (more) {
      const at = html.lastIndexOf('</section>');
      html = at < 0 ? html + more : html.slice(0, at) + more + html.slice(at);
    }
    parts[k] = html;
    html = '';
  };
  if (on.overview) html += `${open('overview')}${header(T('overview').toUpperCase())}
    <h3><i>${nums.overview}</i> ${esc(T('overview'))}</h3>${text('overview')}
    ${(() => {
      const rows = overviewRowsOf(o).filter(([k, v]) => k.trim() || v.trim());
      return rows.length ? `<table class="kv">${rows.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</table>` : '';
    })()}</section>`;
  take('overview');
  if (on.summary) html += `${open('summary')}${header(T('summary').toUpperCase())}
    <h3><i>${nums.summary}</i> ${esc(T('summary'))}</h3>
    ${text('summary')}
    <div class="kpis">
      <div class="k blue"><small>TOTAL DEFECTS</small><b>${total}</b><span>Included in this issue</span></div>
      <div class="k"><small>BEFORE</small><b>${nB}</b><span>Before evidence captured</span></div>
      <div class="k amber"><small>DURING</small><b>${nD}</b><span>Repair in progress</span></div>
      <div class="k green"><small>AFTER</small><b class="g">${nA}</b><span>Repair completed</span></div>
      <div class="k grey"><small>PENDING</small><b>${pending}</b><span>Not yet in remediation</span></div>
    </div>
    <div class="bar-box">
      <div class="bar-top"><b class="g big">${pct(completed, total)}%</b> of the defects in this issue resolved <span class="chip">▲ ${completedThis} completed this period</span></div>
      <div class="bar"><i style="width:${pct(completed, total)}%" class="bg-g"></i><i style="width:${pct(inProgress, total)}%" class="bg-a"></i></div>
      <div class="legend"><span><em class="dot g"></em>Completed ${completed}</span><span><em class="dot a"></em>In progress ${inProgress}</span><span><em class="dot n"></em>Pending ${pending}</span><span class="r">This period: <b>${total}</b> worked · <b>${completedThis}</b> completed</span></div>
    </div>
    ${st.summaryByStage ? `<table class="grid"><thead><tr><th>STAGE</th><th class="n">DEFECTS</th><th class="n">BEFORE</th><th class="n">DURING</th><th class="n">AFTER</th><th class="n">PENDING</th><th class="n">RESOLVED</th></tr></thead><tbody>${summaryRows(included, all, summaryStagesOf(st, included, all))
      .map(r => `<tr><td><b>${esc(titleCase(r.s))}${r.whole ? ' *' : ''}</b></td><td class="n">${r.n}</td><td class="n">${r.b}</td><td class="n">${r.d}</td><td class="n">${r.a}</td><td class="n">${r.pending}</td><td class="n"><b>${r.p}%</b></td></tr>`)
      .join('')}</tbody></table>${summaryRows(included, all, summaryStagesOf(st, included, all)).some(r => r.whole) ? '<p class="note">* Stage without defects in this issue: every defect of the stage.</p>' : ''}` : ''}</section>`;

  take('summary');

  // ── 03 work completed
  const perStage = stages.map(s => {
    const list = included.filter(d => d.orientation === s);
    const ts = [...new Set(list.map(d => titleCase(d.defect)))];
    const allDone = list.every(d => d.status === 'COMPLETED');
    return { s, list, ts, allDone };
  });
  const main = [...perStage].sort((a, b) => b.list.length - a.list.length)[0];
  if (on.work) html += `${open('work')}${header(T('work').toUpperCase())}
    <h3><i>${nums.work}</i> ${esc(T('work'))}</h3>
    ${text('work')}
    <h4>Summary of stages worked this period</h4>
    <table class="grid"><thead><tr><th>STAGE</th><th>WORKS CARRIED OUT THIS PERIOD</th><th class="n">DEFECTS WORKED</th><th>STATUS</th></tr></thead><tbody>
    ${perStage
      .map(
        x =>
          `<tr><td><b>${esc(titleCase(x.s))}</b></td><td>${esc(x.ts.join(', '))}</td><td class="n"><b>${x.list.length}</b></td><td><span class="pill ${x.allDone ? 'ok' : 'wip'}">${x.allDone ? 'Completed' : 'In progress'}</span></td></tr>`
      )
      .join('')}
    </tbody></table>
  </section>`;

  // ── 04 stage by stage
  take('work');
  const stagesNo = nums.stages || '';
  const marking = markingStagesOf(st, o.stageImage);
  const markCell = (m?: string) =>
    m ? `<figure><b>${esc(titleCase(m))}</b><img src="${esc(img(o.stageImage(m)!, 800))}"/></figure>` : '<figure class="empty"></figure>';
  if (on.stages) html += `${open('stages', ' intro')}${header(T('stages').toUpperCase())}
    <h3><i>${stagesNo}</i> ${esc(T('stages'))}</h3>
    ${text('stages')}
    ${marking.length ? `<h4 class="fmk-h">Façade marking</h4>${Array.from({ length: Math.ceil(marking.length / 2) }, (_, i) => `<div class="fmk">${markCell(marking[i * 2])}${markCell(marking[i * 2 + 1])}</div>`).join('')}` : ''}`;
  const stageHidden = new Set(st.stageHidden || []);
  if (on.stages) perStage.filter(x => !stageHidden.has(x.s)).forEach((x, si) => {
    const list = [...x.list].sort(byLocation);
    const drops = [...new Set(list.map(d => d.drop))].sort((a, b) => dropRank(a) - dropRank(b));
    const levels = [...new Set(list.map(d => d.level))].sort((a, b) => levelRank(b) - levelRank(a));
    const fcrs = o.stageImage(x.s);
    const sp = stagePartsOf(st, x.s);
    const numOf = new Map(list.map((d, i) => [d.id, i + 1]));
    html += `<div class="stage-head"><small>${Number(stagesNo)}.${si + 1} · STAGE</small><h3>${esc(titleCase(x.s))}</h3>
      <span><b>${list.length}</b> defects worked · Drops D${esc(drops[0])}–D${esc(drops[drops.length - 1])} · L${esc(levels[levels.length - 1])}–L${esc(levels[0])}</span></div>
      ${(st.stageTexts?.[x.s] || '').trim() ? paras(st.stageTexts![x.s]) : ''}
      ${fcrs && sp.drawing ? `<div class="fcrs"><img src="${esc(img(fcrs, 1400))}"/><small>Façade reference drawing — ${esc(titleCase(x.s))}</small></div>` : ''}
      ${sp.grid ? `<table class="matrix"><thead><tr><th>Level / Drop</th>${drops.map(d => `<th>D${esc(d)}</th>`).join('')}</tr></thead><tbody>
      ${levels
        .map(
          l =>
            `<tr><th>L${esc(l)}</th>${drops
              .map(d => {
                const here = list.filter(z => z.drop === d && z.level === l);
                return `<td>${here
                  .map(z => `<span class="mk ${z.status === 'COMPLETED' ? 'ok' : z.status === 'IN PROGRESS' ? 'wip' : 'todo'}">${numOf.get(z.id)}</span>`)
                  .join('')}</td>`;
              })
              .join('')}</tr>`
        )
        .join('')}
      </tbody></table>
      <div class="legend small"><span><em class="dot g"></em>Completed</span><span><em class="dot a"></em>In progress</span><span><em class="dot n"></em>Not started</span></div>` : ''}
      ${sp.table ? `<table class="grid"><thead><tr><th>#</th><th>DEFECT</th><th>LOCATION</th><th>DEFECT TYPE</th><th class="c">BEFORE</th><th class="c">DURING</th><th class="c">AFTER</th><th>STATUS</th></tr></thead><tbody>
      ${list
        .map(
          (d, i) =>
            `<tr><td><span class="mk ${d.status === 'COMPLETED' ? 'ok' : d.status === 'IN PROGRESS' ? 'wip' : 'todo'}">${i + 1}</span></td><td><b>#${esc(d.rowNo)}</b></td><td>${esc(loc(d))}</td><td>${esc(titleCase(d.defect))}</td><td class="c">${tick(has(d, 'BEFORE'))}</td><td class="c">${tick(has(d, 'IN PROGRESS'))}</td><td class="c">${tick(has(d, 'COMPLETED'))}</td><td>${pill(d)}</td></tr>`
        )
        .join('')}
      </tbody></table>` : ''}
      ${sp.photos ? `<h4>Photographic evidence — ${esc(titleCase(x.s))}</h4>
      <table class="evidence"><thead><tr><th>DEFECT</th><th>BEFORE</th><th>DURING</th><th>AFTER</th></tr></thead><tbody>
      ${list
        .map((d, i) => {
          const cell = (ph: PhotoPhase) => {
            const ps = photosOf(d, ph);
            if (!ps.length) return `<div class="empty">— <br/>NOT YET CAPTURED</div>`;
            // The newest two (this period's first).
            const pick = [...ps].sort((a, b) => (inPeriod(b.date, period) ? 1 : 0) - (inPeriod(a.date, period) ? 1 : 0)).slice(0, 2);
            return pick
              .map(
                p =>
                  `<figure><img src="${esc(img(p.url, 320))}"/>${inPeriod(p.date, period) ? '<b class="new">NEW THIS PERIOD</b>' : ''}<figcaption>${esc([fmtShort(p.date), p.by].filter(Boolean).join(' · '))}</figcaption></figure>`
              )
              .join('');
          };
          return `<tr><td class="who"><span class="mk ${d.status === 'COMPLETED' ? 'ok' : d.status === 'IN PROGRESS' ? 'wip' : 'todo'}">${i + 1}</span> <b>#${esc(d.rowNo)}</b><br/>${esc(loc(d))}<br/><span class="muted">${esc(titleCase(d.defect))}</span><br/>${pill(d)}</td><td>${cell('BEFORE')}</td><td>${cell('IN PROGRESS')}</td><td>${cell('COMPLETED')}</td></tr>`;
        })
        .join('')}
      </tbody></table>` : ''}`;
  });
  if (on.stages) html += `</section>`;

  // ── 05 traceability
  take('stages');
  if (on.matrix) html += `${open('matrix')}${header(T('matrix').toUpperCase())}
    <h3><i>${nums.matrix}</i> ${esc(T('matrix'))}</h3>
    ${text('matrix')}
    ${matrixPartsOf(st).kpis ? `<div class="kpis four"><div class="k blue"><b>${total}</b><small>TOTAL</small></div><div class="k green"><b>${completed}</b><small>COMPLETED</small></div><div class="k amber"><b>${inProgress}</b><small>IN PROGRESS</small></div><div class="k grey"><b>${pending}</b><small>NOT STARTED</small></div></div>` : ''}
    ${matrixPartsOf(st).table ? `<table class="grid"><thead><tr><th>DEFECT</th><th>LOCATION</th><th>DEFECT TYPE</th><th class="c">B</th><th class="c">D</th><th class="c">A</th><th>STATUS</th></tr></thead><tbody>
    ${perStage
      .map(
        x =>
          `<tr class="band"><td colspan="7">${esc(titleCase(x.s).toUpperCase())} · ${x.list.length} DEFECTS</td></tr>` +
          [...x.list]
            .sort(byLocation)
            .map(
              d =>
                `<tr><td><b>#${esc(d.rowNo)}</b></td><td>${esc(loc(d))}</td><td>${esc(titleCase(d.defect))}</td><td class="c">${tick(has(d, 'BEFORE'))}</td><td class="c">${tick(has(d, 'IN PROGRESS'))}</td><td class="c">${tick(has(d, 'COMPLETED'))}</td><td>${pill(d)}</td></tr>`
            )
            .join('')
      )
      .join('')}
    </tbody></table>
    <p class="note">B = Before photo · D = During (repair in progress) · A = After photo (repair completed) · ✓ = evidence uploaded · — = not yet captured</p>` : ''}
  </section>`;

  // ── 06 overall progress (whole stages, cumulative) + 07 by defect type
  const stageAll = overallStagesOf(o.settings, included, all).map(s => {
    const list = all.filter(d => d.orientation === s);
    const done = list.filter(d => d.status === 'COMPLETED').length;
    const wip = list.filter(d => d.status === 'IN PROGRESS').length;
    return { s, n: list.length, done, wip };
  });
  const sum = stageAll.reduce((a, x) => ({ n: a.n + x.n, done: a.done + x.done, wip: a.wip + x.wip }), { n: 0, done: 0, wip: 0 });
  const scope = all.filter(d => stages.includes(d.orientation));
  const byType = [...new Set(scope.map(d => d.defect))].sort().map(t => {
    const list = scope.filter(d => d.defect === t);
    const unit = measureOf(list[0], types).unit;
    const q = (l: DefectItem[]) => l.reduce((a, d) => a + measureOf(d, types).value, 0);
    const done = list.filter(d => d.status === 'COMPLETED');
    const wip = list.filter(d => d.status === 'IN PROGRESS');
    const doneThis = done.filter(d => inPeriod(d.dateCompleted, period));
    const allQ = q(list);
    return { t, unit, n: list.length, q: allQ, wip: wip.length, qw: q(wip), done: done.length, qd: q(done), rem: list.length - done.length, qr: allQ - q(done), dt: doneThis.length, qdt: q(doneThis), p: allQ ? pct(q(done), allQ) : pct(done.length, list.length) };
  });
  const qty = (v: number, unit: string) => (v && !st.noQuantities ? `<br/><span class="muted">${Math.round(v * 100) / 100} ${unit}</span>` : '');
  if (st.noQuantities) byType.forEach(r => (r.p = pct(r.done, r.n)));
  take('matrix');
  const oc = overallColsOf(st);
  const oHead = `<tr><th>STAGE</th>${oc.total ? '<th class="n">TOTAL</th>' : ''}${oc.resolved ? '<th class="n">RESOLVED</th>' : ''}${oc.wip ? '<th class="n">IN PROGRESS</th>' : ''}${oc.progress ? '<th>PROGRESS</th>' : ''}${oc.forecast ? '<th>COMPLETION FORECAST</th>' : ''}${oc.status ? '<th>STATUS</th>' : ''}</tr>`;
  const oRow = (key: string, label: string, n: number, done: number, wip: number, tot = false) => {
    const r = overallRow(st, key, n, done, wip);
    const b = (v: string) => (tot ? `<b>${esc(v)}</b>` : esc(v));
    return `<tr${tot ? ' class="tot"' : ''}><td><b>${esc(label)}</b></td>${oc.total ? `<td class="n">${b(r.total)}</td>` : ''}${oc.resolved ? `<td class="n">${b(r.resolved)}</td>` : ''}${oc.wip ? `<td class="n">${b(r.wip)}</td>` : ''}${
      oc.progress ? `<td><div class="bar sm"><i style="width:${r.p}%" class="bg-g"></i><i style="width:${r.w}%" class="bg-a"></i></div> <b>${r.p}%</b></td>` : ''
    }${oc.forecast ? `<td>${esc(r.date)}</td>` : ''}${oc.status ? `<td>${statusPill(r.status)}</td>` : ''}</tr>`;
  };
  if (on.overall) html += `${open('overall')}${header(T('overall').toUpperCase())}
    <h3><i>${nums.overall}</i> ${esc(T('overall'))}</h3>
    ${text('overall')}
    <table class="grid"><thead>${oHead}</thead><tbody>
    ${stageAll.map(x => oRow(x.s, titleCase(x.s), x.n, x.done, x.wip)).join('')}
    ${oRow('ALL', 'All stages', sum.n, sum.done, sum.wip, true)}
    </tbody></table></section>`;
  take('overall');
  if (on.byType) html += `${open('byType')}${header(T('byType').toUpperCase())}
    <h3><i>${nums.byType}</i> ${esc(T('byType'))}</h3>
    ${text('byType')}
    <table class="grid"><thead><tr><th>DEFECT TYPE</th><th class="n">TOTAL IDENTIFIED</th><th class="n">IN PROGRESS</th><th class="n">COMPLETED</th><th class="n">REMAINING</th><th class="n">COMPLETED THIS PERIOD</th><th class="n">PROGRESS</th></tr></thead><tbody>
    ${byType
      .map(
        r =>
          `<tr><td><b>${esc(titleCase(r.t))}</b></td><td class="n"><b>${r.n}</b>${qty(r.q, r.unit)}</td><td class="n">${r.wip || '—'}${qty(r.qw, r.unit)}</td><td class="n">${r.done || '—'}${qty(r.qd, r.unit)}</td><td class="n">${r.rem}${qty(r.qr, r.unit)}</td><td class="n">${r.dt || '—'}${qty(r.qdt, r.unit)}</td><td class="n"><b>${r.p}%</b></td></tr>`
      )
      .join('')}
    </tbody></table>
    <p class="note">In progress = During photograph on file, no After yet. Completed = After photograph on file. Progress = share completed${st.noQuantities ? ' of the number of defects' : ' — of the quantity where the type is measured, otherwise of the number of defects'}.</p></section>`;
  take('byType');
  const closing = `<p class="note">This report has been prepared by CPR Group Australia Pty Ltd using data from the CPR Inspection Gallery. All defect records, repair evidence and inspection data referenced herein are stored and accessible in the system.</p>`;

  // ── Points added by hand (only those with something in them), among the sections in the chosen
  // order; the closing note goes at the very end.
  const pointParts: Record<string, string> = {};
  customOf(st)
    .filter(customFilled)
    .forEach(c => {
      const key = `c:${c.id}`;
      const title = c.title.trim() || 'Notes';
      const cont = key !== firstOn && !pointStartsPage(st, c);
      pointParts[key] = `<section class="page${cont ? ' cont' : ''}">${header(title.toUpperCase())}<h3><i>${numsAll[key]}</i> ${esc(title)}</h3>${paras(c.text)}${addOns(c)}</section>`;
    });
  html = cover + full.map(k => (isPointKey(k) ? pointParts[k] : parts[k as SectionKey]) || '').join('');
  html += `<section class="page cont">${closing}</section>`;

  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>Progress Report ${esc(o.reportNumber)} – ${esc(o.projectName)}</title><style>${CSS}</style></head>
<body class="ts${st.textSize}"><div id="src">${html}</div><div id="out"></div>
<template id="tpl"><div class="sheet"><div class="ph"><img src="${esc(abs(o.logoUrl))}" alt="CPR"/><b>CPR Group Australia Pty Ltd</b><small>ACN 153 265 475 &nbsp;|&nbsp; ABN 72 153 265 475</small></div><div class="pbody"></div><div class="pf">
<div><svg viewBox="0 0 24 24"><path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1A17 17 0 0 1 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.3 0 .7-.2 1z"/></svg>1800 FACADE (322 233)</div>
<div><svg viewBox="0 0 24 24"><path d="M3 5h18v14H3zM3 6l9 7 9-7" fill="none" stroke="currentColor" stroke-width="2"/></svg>info@facadeupgrades.com.au</div>
<div><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18" fill="none" stroke="currentColor" stroke-width="2"/></svg>www.cprfacadeupgrades.com.au</div>
<div><svg viewBox="0 0 24 24"><path d="M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z"/></svg>98 Victoria Rd, North Parramatta NSW 2151</div>
<span class="pn"></span></div></div></template>
<script>${PAGINATE}</script></body></html>`;
}

// Lays the report out on A4 sheets, each with the CPR header, the contact footer and its number
// (browsers don't repeat a header and footer on every printed page in the same way, Safari not at all).
// Runs in the report's window once its pictures are loaded, then opens the print dialog.
const PAGINATE = `
(function(){
  var src=document.getElementById('src'),out=document.getElementById('out'),tpl=document.getElementById('tpl');
  var body,n=0;
  function newPage(){n++;var pg=tpl.content.firstElementChild.cloneNode(true);pg.querySelector('.pn').textContent=n;if(n===1){pg.querySelector('.ph').remove();pg.querySelector('.pbody').style.paddingTop='12mm';}out.appendChild(pg);body=pg.querySelector('.pbody');}
  function fits(){return body.scrollHeight<=body.clientHeight+1;}
  function isHead(el){return el&&(/^H[34]$/.test(el.tagName)||el.classList.contains('stage-head')||el.classList.contains('run'));}
  function shell(t){var c=t.cloneNode(false);if(t.tHead)c.appendChild(t.tHead.cloneNode(true));c.appendChild(document.createElement('tbody'));return c;}
  function splitTable(t){
    var rows=[].slice.call(t.tBodies[0].rows),cur=shell(t);body.appendChild(cur);
    rows.forEach(function(r){
      cur.tBodies[0].appendChild(r);
      if(fits())return;
      cur.tBodies[0].removeChild(r);
      var moveHead=null;
      if(!cur.tBodies[0].rows.length){body.removeChild(cur);var prev=body.lastElementChild;if(isHead(prev)&&body.children.length>1){moveHead=prev;body.removeChild(prev);}}
      newPage();if(moveHead)body.appendChild(moveHead);
      cur=shell(t);body.appendChild(cur);cur.tBodies[0].appendChild(r);
    });
  }
  function place(el){
    if(el.tagName==='TABLE'&&el.tBodies[0]&&el.tBodies[0].rows.length>1){splitTable(el);return;}
    body.appendChild(el);if(fits())return;
    body.removeChild(el);
    if(body.children.length){var prev=body.lastElementChild,moveHead=null;if(isHead(prev)&&body.children.length>1){moveHead=prev;body.removeChild(prev);}newPage();if(moveHead)body.appendChild(moveHead);}
    body.appendChild(el);
  }
  function run(){
    newPage();
    [].slice.call(src.children).forEach(function(sec,i){
      if(i>0&&body.children.length&&!sec.classList.contains('cont'))newPage();
      var kids=[].slice.call(sec.children);
      // A heading stays with what follows it (unless that is a table, handled row by row).
      for(var k=0;k<kids.length;k++){
        var el=kids[k];
        if(isHead(el)){
          // Headings in a row (section label, title…) stay together, and with what follows unless it is a table.
          var w=document.createElement('div');w.appendChild(el);
          while(isHead(kids[k+1])){w.appendChild(kids[k+1]);k++;}
          if(kids[k+1]&&kids[k+1].tagName!=='TABLE'){w.appendChild(kids[k+1]);k++;}
          place(w);
        }
        else place(el);
      }
    });
    src.remove();
    // On a phone the A4 sheets are shrunk to the screen's width (only on screen, not when printed).
    // Scaled down to the window without changing the layout (zoom would re-wrap the text and cut the end of full pages).
    function fit(){var s=Math.min(1,(document.documentElement.clientWidth-16)/794);document.documentElement.style.setProperty('--fit',String(s));out.style.marginBottom=(-(1-s)*out.offsetHeight)+'px';out.style.marginLeft=Math.max(0,(document.documentElement.clientWidth-794*s)/2)+'px';}
    fit();window.addEventListener('resize',fit);
    if(window.parent===window)setTimeout(function(){window.print();},300);
  }
  var imgs=[].slice.call(src.querySelectorAll('img')),left=imgs.length,done=false;
  function go(){if(!done){done=true;run();}}
  if(!left)go();
  imgs.forEach(function(im){if(im.complete){if(--left===0)go();}else{im.addEventListener('load',function(){if(--left===0)go();});im.addEventListener('error',function(){if(--left===0)go();});}});
  setTimeout(go,20000);
})();
`;

const CSS = `
@page{size:A4;margin:0}
*{box-sizing:border-box}body{margin:0;font:11px/1.45 -apple-system,'Segoe UI',Helvetica,Arial,sans-serif;color:#111827;-webkit-print-color-adjust:exact;print-color-adjust:exact}
#src{position:absolute;left:-10000px;top:0;width:186mm}
.sheet{width:210mm;height:296mm;padding:0 12mm;display:flex;flex-direction:column;overflow:hidden;background:#fff;break-after:page;page-break-after:always;position:relative}
.sheet:last-child{break-after:auto;page-break-after:auto}
.pbody{flex:1;min-height:0;overflow:hidden}
.pn{position:absolute;right:0;bottom:8mm;font-size:8px;color:#9ca3af;font-weight:400}
.keep{break-inside:avoid}
.ph{display:flex;flex-direction:column;align-items:flex-end;padding:9mm 0 2mm;border-bottom:1px solid #1e3a8a;margin-bottom:4mm;line-height:1.25}
.ph img{height:36px;margin-bottom:2px}.ph b{font-size:9.5px;color:#111827}.ph small{font-size:7.5px;color:#4b5563}
.pf{position:relative;padding:3mm 0 8mm;margin-top:3mm;border-top:2px solid;border-image:linear-gradient(90deg,#1e3a8a,#c7d2fe 60%,transparent) 1;color:#1e3a8a;font-weight:700;font-size:8.5px;line-height:1.55}
.pf div{display:flex;align-items:center;gap:6px}.pf svg{width:10px;height:10px;fill:currentColor}
.run{display:flex;justify-content:space-between;font-size:8px;letter-spacing:.1em;color:#9ca3af;border-top:1px solid #c7d2fe;padding-top:6px;margin:6mm 0 4mm}.pbody>.run:first-child,.pbody>div:first-child>.run:first-child{margin-top:2mm}
h3{font-size:20px;margin:16px 0 8px;display:flex;gap:10px;align-items:baseline}h3:after{content:'';flex:1;height:1px;background:#e5e7eb;align-self:center;margin-left:8px}h3 i{font-style:normal;color:#6b7fd7;font-weight:300}
h4{font-size:11px;margin:14px 0 6px;color:#374151;letter-spacing:.02em}
p{margin:6px 0 10px;color:#374151}p.li{display:flex;gap:7px;margin:3px 0 3px 10px}p.li .bu{flex:0 0 auto;min-width:9px}p+p.li{margin-top:2px}
.ts1 p:not(.note),.ts1 .grid td,.ts1 .kv td{font-size:12.5px}.ts1 .evidence td.who{font-size:11px}.ts1 h3{font-size:22px}
.ts2 p:not(.note),.ts2 .grid td,.ts2 .kv td{font-size:14px}.ts2 .evidence td.who{font-size:12.5px}.ts2 h3{font-size:24px}.muted{color:#6b7280}.note{font-size:8.5px;color:#6b7280}
.brand{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #111827;padding-bottom:8px}.co{font-size:10px;font-weight:700;letter-spacing:.2em;color:#111827}
.brand-r{text-align:right;font-size:9px;color:#374151;display:flex;flex-direction:column;align-items:flex-end;line-height:1.3}.brand-r img{height:40px;margin-bottom:3px}.brand-r b{color:#1e3a8a;font-size:10.5px}.brand-r b.cn{color:#111827;font-size:10px}.brand-r small{font-size:7.5px;color:#4b5563}.brand-r .rule{display:block;width:260px;height:1px;background:linear-gradient(90deg,transparent,#1e3a8a);margin:4px 0}
.cover-head{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin:30px 0 14px}.cover-head h1{font-size:34px;line-height:1.05;color:#1e3a8a;margin:0;letter-spacing:.01em}
.period{border-left:3px solid #3b5bdb;padding-left:14px}.period small,.meta small,.kv th{display:block;font-size:8px;letter-spacing:.1em;color:#6b7280;font-weight:600}
.period div{font-size:17px;margin-top:6px;line-height:1.45}
.proj{font-size:26px;margin:16px 0 2px}.addr{color:#374151}.scope{color:#1e40af;margin:4px 0 10px}
.hero{position:relative;border-radius:8px;overflow:hidden;height:95mm}.hero img{width:100%;height:100%;object-fit:cover}
.hero span{position:absolute;left:12px;bottom:10px;color:#fff;font-weight:700;font-size:10px;letter-spacing:.1em;text-shadow:0 1px 3px #000}
.meta{display:grid;grid-template-columns:repeat(3,1fr);column-gap:16px;margin-top:12px;border-top:1px solid #e5e7eb}.meta div{padding:12px 0 14px;border-bottom:1px solid #e5e7eb;font-size:13.5px}.meta small{margin-bottom:5px}
.kv{width:100%;border-collapse:collapse}.kv th,.kv td{text-align:left;padding:9px 0;border-bottom:1px solid #e5e7eb}.kv th{width:35%}
.kpis{display:grid;grid-template-columns:repeat(5,1fr);gap:6px;margin:10px 0}.kpis.four{grid-template-columns:repeat(4,1fr)}
.k{background:#f3f4f6;border-top:3px solid #9ca3af;padding:8px 10px}.k small{display:block;font-size:8px;letter-spacing:.1em;color:#6b7280}
.k b{display:block;font-size:24px;margin:2px 0}.k span{font-size:8.5px;color:#6b7280}.k.blue{border-color:#1e3a8a;background:#eef2ff}.k.blue b{color:#1e3a8a}
.k.amber{border-color:#d97706}.k.green{border-color:#15803d}.g{color:#15803d}.k.grey{border-color:#d1d5db}
.bar-box{border:1px solid #e5e7eb;border-radius:8px;padding:10px 12px}.bar-top{display:flex;align-items:center;gap:8px}.big{font-size:22px}
.chip{background:#dcfce7;color:#15803d;font-weight:700;font-size:9px;padding:2px 8px;border-radius:10px}
.bar{display:flex;height:10px;background:#e5e7eb;border-radius:5px;overflow:hidden;margin:8px 0}.bar.sm{display:inline-flex;width:150px;height:8px;vertical-align:middle;margin:0 6px 0 0}
.bg-g{background:#15803d}.bg-a{background:#f59e0b}
.legend{display:flex;gap:14px;font-size:9px;color:#374151;align-items:center}.legend .r{margin-left:auto}.legend.small{margin:4px 0 8px}
.dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:4px;vertical-align:middle}.dot.g{background:#15803d}.dot.a{background:#f59e0b}.dot.n{background:#9ca3af}
table.grid{width:100%;border-collapse:collapse;margin:6px 0}.grid th{font-size:8px;letter-spacing:.08em;color:#6b7280;text-align:left;border-bottom:1.5px solid #111827;padding:6px 5px}
.grid td{padding:6px 5px;border-bottom:1px solid #e5e7eb;vertical-align:middle}.n{text-align:right}.c{text-align:center}
.grid.tsm th{font-size:7px;padding:3px 4px}.grid.tsm td{font-size:9.5px;padding:3px 4px}.grid.txs th{font-size:6.5px;padding:2px 3px}.grid.txs td{font-size:8px;padding:1.5px 3px}
.grid tr.band td{background:#1e3a8a;color:#fff;font-weight:700;font-size:9px;letter-spacing:.08em}.grid tr.tot td{border-top:1.5px solid #111827}
.pill{display:inline-block;padding:2px 8px;border-radius:10px;font-size:8.5px;font-weight:700;white-space:nowrap}.pill.ok{background:#dcfce7;color:#15803d}.pill.wip{background:#fef3c7;color:#b45309}.pill.todo{background:#f3f4f6;color:#6b7280}.pill.bad{background:#fee2e2;color:#b91c1c}
.tick{display:inline-flex;width:15px;height:15px;border-radius:50%;background:#15803d;color:#fff;font-size:9px;align-items:center;justify-content:center}.dash{color:#9ca3af}
.mk{display:inline-flex;min-width:17px;height:17px;padding:0 4px;border-radius:9px;color:#fff;font-size:8.5px;font-weight:700;align-items:center;justify-content:center;margin:1px}
.mk.ok{background:#15803d}.mk.wip{background:#f59e0b}.mk.todo{background:#6b7280}
.stage-head{background:linear-gradient(90deg,#1e3a8a,#1e40af);color:#fff;border-radius:8px;padding:12px 16px;margin:18px 0 10px;page-break-inside:avoid}
.stage-head small{font-size:8px;letter-spacing:.12em;opacity:.8}.stage-head h3{color:#fff;margin:2px 0;font-size:18px}.stage-head span{font-size:10px;opacity:.9}
.fcrs{text-align:center;margin:6px 0;page-break-inside:avoid}.fcrs img{max-width:72%;max-height:78mm;border-radius:6px}.fmk-h{margin:10px 0 4px}.fmk{display:flex;gap:4mm;margin-bottom:4mm;page-break-inside:avoid}.fmk figure{flex:1;min-width:0;margin:0;border:1px solid #cbd5e1;border-radius:4px;padding:2mm 2mm 2.5mm;text-align:center}.fmk figure.empty{visibility:hidden}.fmk figure b{display:block;font-size:11px;margin-bottom:1.5mm}.fmk img{display:block;width:100%;height:56mm;object-fit:cover;border-radius:3px}.fcrs small{display:block;color:#6b7280;font-size:8px;margin-top:3px}
table.matrix{border-collapse:collapse;margin:8px auto;page-break-inside:avoid}.matrix th,.matrix td{border:1px solid #d1d5db;padding:3px 5px;text-align:center;font-size:8.5px;min-width:30px}.matrix th{background:#f3f4f6;color:#374151}
table.evidence{width:100%;border-collapse:collapse}.evidence th{background:#111827;color:#fff;font-size:8px;letter-spacing:.08em;text-align:left;padding:6px}
.evidence td{vertical-align:top;padding:5px;border-bottom:1px solid #e5e7eb;width:27%}.evidence td.who{width:19%;background:#f9fafb;border-left:3px solid #1e3a8a;font-size:9.5px}
.evidence tr{page-break-inside:avoid}figure{margin:0 0 5px}.cpics{display:flex;justify-content:center;gap:4mm;margin:3mm auto}.cpics img{width:calc(50% - 2mm);height:calc(62mm * var(--s,1));object-fit:cover;border-radius:5px}.cpics.c1 img{width:100%;height:auto;max-height:215mm;object-fit:contain}.cpics.c3 img{width:calc((100% - 8mm) / 3);height:calc(42mm * var(--s,1))}figure img{width:100%;height:30mm;object-fit:cover;border-radius:5px;display:block}
figcaption{font-size:7.5px;color:#6b7280;margin-top:1px}.new{display:inline-block;background:#3b5bdb;color:#fff;font-size:6.5px;padding:1px 6px;border-radius:7px;margin-top:2px;letter-spacing:.06em}
.empty{height:30mm;border-radius:5px;background:#f3f4f6;color:#9ca3af;font-size:7.5px;display:flex;align-items:center;justify-content:center;text-align:center;letter-spacing:.06em}
@media screen{body{background:#e5e7eb;padding:12px 0}#out{transform:scale(var(--fit,1));transform-origin:0 0;width:794px}.sheet{margin:0 auto 14px;box-shadow:0 2px 10px rgba(0,0,0,.15)}}
@media print{#out{transform:none!important;margin:0!important;width:auto!important}}
`;
