import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  ImageRun,
  type ITableBordersOptions,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  TabStopType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  VerticalAlignTable,
  WidthType,
} from 'docx';
import { DefectItem, DefectPhoto, PhotoPhase } from '../types/inspection';
import {
  withCover,
  overviewRowsOf,
  fullOrderOf,
  numbersAll,
  isPointKey,
  pointStartsPage,
  overallColsOf,
  overallRow,
  type OverallCol,
  summaryRows,
  summaryStagesOf,
  sectionTitleOf,
  tableRows,
  SECTION_KEYS,
  coverScope,
  overallStagesOf,
  markingStagesOf,
  customOf,
  customFilled,
  ReportOptions,
  abs,
  fullSettings,
  numbersOf,
  orderOf,
  autoTexts,
  stagePartsOf,
  matrixPartsOf,
  sectionText,
  startsPage,
  textLines,
  inlinePieces,
  type SectionKey,
  type AddOnSet,
  photoSizeOf,
  photoWidthPx,
  byLocation,
  dropRank,
  fmtDate,
  fmtShort,
  img,
  inPeriod,
  levelRank,
  loc,
  measureOf,
  pct,
  photosOf,
  statusOf,
  titleCase,
} from './progressReport';

// The progress report as an editable Word document (same sections as the PDF one).

const BLUE = '1E3A8A';
const GREEN = '15803D';
const AMBER = 'B45309';
const GREY = '6B7280';
const LIGHT = 'F3F4F6';
const FONT = 'Arial';
// Text width of an A4 page with the margins below, in twentieths of a point.
const PAGE_W = 11906 - 850 * 2;
const dxa = (percent: number) => Math.round((PAGE_W * percent) / 100);

interface Pic {
  data: ArrayBuffer;
  w: number;
  h: number;
  type: 'jpg' | 'png';
}

// Downloads the pictures (a few at a time) and measures them; a failed one is left out.
async function loadPics(urls: string[], onProgress: (done: number, total: number) => void): Promise<Map<string, Pic>> {
  const out = new Map<string, Pic>();
  const queue = [...new Set(urls)];
  let done = 0;
  const worker = async () => {
    while (queue.length) {
      const url = queue.shift()!;
      try {
        const res = await fetch(url);
        if (res.ok) {
          const blob = await res.blob();
          const bmp = await createImageBitmap(blob);
          out.set(url, { data: await blob.arrayBuffer(), w: bmp.width, h: bmp.height, type: blob.type.includes('png') ? 'png' : 'jpg' });
          bmp.close();
        }
      } catch {}
      onProgress(++done, urls.length);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  return out;
}

const t = (text: string, o: { bold?: boolean; color?: string; size?: number; italics?: boolean; caps?: boolean } = {}) =>
  new TextRun({ text, bold: o.bold, color: o.color, size: o.size ?? 19, italics: o.italics, allCaps: o.caps, font: FONT });

const p = (runs: TextRun | ImageRun | (TextRun | ImageRun)[] | string, o: { align?: (typeof AlignmentType)[keyof typeof AlignmentType]; after?: number; before?: number; pageBreak?: boolean } = {}) =>
  new Paragraph({
    children: typeof runs === 'string' ? [t(runs)] : Array.isArray(runs) ? runs : [runs],
    alignment: o.align,
    spacing: { after: o.after ?? 80, before: o.before ?? 0 },
    pageBreakBefore: o.pageBreak,
  });

const none = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
const thin = { style: BorderStyle.SINGLE, size: 4, color: 'E5E7EB' };
const noBorders: ITableBordersOptions = { top: none, bottom: none, left: none, right: none, insideHorizontal: none, insideVertical: none };
const rowBorders: ITableBordersOptions = { top: none, bottom: thin, left: none, right: none, insideHorizontal: thin, insideVertical: none };

const cell = (
  children: Paragraph[] | string,
  o: { fill?: string; width?: number; bold?: boolean; color?: string; align?: (typeof AlignmentType)[keyof typeof AlignmentType]; size?: number; span?: number } = {}
) =>
  new TableCell({
    children: typeof children === 'string' ? [p(t(children, { bold: o.bold, color: o.color, size: o.size }), { align: o.align, after: 0 })] : children,
    shading: o.fill ? { type: ShadingType.CLEAR, color: 'auto', fill: o.fill } : undefined,
    width: o.width ? { size: dxa(o.width), type: WidthType.DXA } : undefined,
    columnSpan: o.span,
    verticalAlign: VerticalAlignTable.CENTER,
    margins: { top: 60, bottom: 60, left: 80, right: 80 },
  });

const headRow = (labels: string[], widths?: number[], fill = 'FFFFFF', color = GREY) =>
  new TableRow({
    tableHeader: true,
    children: labels.map((l, i) => cell(l, { bold: true, color, size: 15, width: widths?.[i], fill })),
  });

const table = (rows: TableRow[], borders: ITableBordersOptions = rowBorders, widths?: number[]) =>
  new Table({ rows, width: { size: PAGE_W, type: WidthType.DXA }, borders, columnWidths: widths?.map(dxa) });

const statusColor = (d: DefectItem) => (d.status === 'COMPLETED' ? GREEN : d.status === 'IN PROGRESS' ? AMBER : GREY);
const mark = (on: boolean) => (on ? t('✓', { bold: true, color: GREEN }) : t('—', { color: GREY }));

const sectionTitle = (n: string, title: string, label: string, projectName: string, pageBreak = true) => [
  p([t(label, { color: GREY, size: 14 }), t(`    PROGRESS REPORT · ${projectName.toUpperCase()}`, { color: GREY, size: 14 })], { pageBreak, after: 120 }),
  p([t(`${n}  `, { color: '6B7FD7', size: 36 }), t(title, { bold: true, size: 36 })], { after: 160 }),
];

export async function buildReportDocx(o0: ReportOptions, onProgress: (done: number, total: number) => void = () => {}): Promise<Blob> {
  const o = withCover(o0);
  const { period, included, all, types } = o;
  const periodText = `${fmtDate(period.from)} – ${fmtDate(period.to)}`;
  const today = fmtDate(o.asOf || new Date());
  const stages = [...new Set(included.map(d => d.orientation))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const stagesText = stages.map(titleCase).join(' and ');
  const has = (d: DefectItem, ph: PhotoPhase) => photosOf(d, ph).length > 0;
  const total = included.length;
  const completed = included.filter(d => d.status === 'COMPLETED').length;
  const inProgress = included.filter(d => d.status === 'IN PROGRESS').length;
  const pending = total - completed - inProgress;
  const completedThis = included.filter(d => d.status === 'COMPLETED' && inPeriod(d.dateCompleted, period)).length;
  const team = [
    ...new Set(included.flatMap(d => (d.photos || []).filter((x): x is DefectPhoto => typeof x === 'object' && !!x.by && inPeriod(x.date, period)).map(x => x.by!))),
  ];
  const typesWorked = [...new Set(included.map(d => titleCase(d.defect)))];
  const fullyDocumented = included.filter(d => has(d, 'BEFORE') && has(d, 'IN PROGRESS') && has(d, 'COMPLETED')).length;
  const perStage = stages.map(s => {
    const list = included.filter(d => d.orientation === s).sort(byLocation);
    return { s, list, ts: [...new Set(list.map(d => titleCase(d.defect)))], allDone: list.every(d => d.status === 'COMPLETED') };
  });
  const main = [...perStage].sort((a, b) => b.list.length - a.list.length)[0];
  const st = fullSettings(o.settings);
  const on = st.sections;
  const order = orderOf(st);
  const full = fullOrderOf(st);
  const numsAll = numbersAll(st);
  const nums = numbersOf(st);
  const auto = autoTexts(o);
  // Bold / italic pieces, and list items hanging past their bullet or number.
  const rich = (s: string) => inlinePieces(s).map(x => t(x.text, { bold: x.bold, italics: x.italic }));
  const lines = (s: string, after = 100) =>
    textLines(s).map(l =>
      l.kind === 'p'
        ? new Paragraph({ children: rich(l.text), spacing: { after } })
        : new Paragraph({
            children: [t(`${l.kind === 'ul' ? '•' : l.label}\t`), ...rich(l.text)],
            indent: { left: 500, hanging: 300 },
            tabStops: [{ type: TabStopType.LEFT, position: 500 }],
            spacing: { after: 60 },
          })
    );
  const text = (k: SectionKey) => lines(sectionText(o, auto, k), 120);
  // The first section shown after the cover always starts its own page.
  const firstOn: string | undefined = full.find(k => !!numsAll[k]);
  const brk = (k: SectionKey) => k === firstOn || startsPage(o, k);
  // A section left out: what it added to the body is dropped again.
  // Each section is made apart (dropped when left out), then put together in the chosen order.
  const parts: Partial<Record<SectionKey, (Paragraph | Table)[]>> = {};
  const keepFrom = (start: number, k: SectionKey) => {
    if (body.length > start) body.push(...addOns(st.extras?.[k]));
    const made = body.splice(start);
    if (on[k]) parts[k] = made;
  };
  // The newest two of a phase (this period's first), as in the PDF.
  const pick = (d: DefectItem, ph: PhotoPhase) =>
    [...photosOf(d, ph)].sort((a, b) => (inPeriod(b.date, period) ? 1 : 0) - (inPeriod(a.date, period) ? 1 : 0)).slice(0, 2);

  // ── Pictures
  const logoUrl = abs(o.logoUrl);
  const coverUrl = o.coverUrl ? img(o.coverUrl, 1200) : '';
  const fcrsUrl = (s: string) => {
    const f = o.stageImage(s);
    return f ? img(f, 1400) : '';
  };
  const photoUrl = (x: DefectPhoto) => img(x.url, 320);
  const urls = [
    logoUrl,
    coverUrl,
    ...(on.stages ? stages.filter(x => stagePartsOf(st, x).drawing).map(fcrsUrl) : []),
    ...(on.stages ? markingStagesOf(st, o.stageImage).map(m => img(o.stageImage(m)!, 800)) : []),
    ...(on.stages ? included.filter(d => stagePartsOf(st, d.orientation).photos) : []).flatMap(d => (['BEFORE', 'IN PROGRESS', 'COMPLETED'] as PhotoPhase[]).flatMap(ph => pick(d, ph).map(photoUrl))),
    ...customOf(st).flatMap(c => (c.photos || []).map(u => img(u, photoWidthPx(c)))),
    ...SECTION_KEYS.filter(k => on[k]).flatMap(k => (st.extras?.[k]?.photos || []).map(u => img(u, photoWidthPx(st.extras?.[k])))),
  ].filter(Boolean);
  const pics = await loadPics(urls, onProgress);
  const picture = (url: string, maxW: number, maxH = 9999) => {
    const pic = pics.get(url);
    if (!pic) return null;
    const k = Math.min(maxW / pic.w, maxH / pic.h);
    return new ImageRun({ type: pic.type, data: pic.data, transformation: { width: Math.round(pic.w * k), height: Math.round(pic.h * k) } });
  };

  // A table and photos (in the extra points and at the end of any section).
  const addOns = (a?: AddOnSet): (Paragraph | Table)[] => {
    const out: (Paragraph | Table)[] = [];
    const rows = tableRows(a?.table);
    if (rows.length) {
      const w = rows[0].map(() => 100 / rows[0].length);
      const size = [undefined, 16, 13][a?.tableSize ?? 0];
      out.push(
        table([headRow(rows[0], w), ...rows.slice(1).map(r => new TableRow({ children: r.map((x, ci) => cell(x, { width: w[ci], size })) }))]),
        p('', { after: 120 })
      );
    }
    const n = a?.photoCols ?? 2;
    const k = photoSizeOf(a) / 100;
    const [pw, ph] = n === 1 ? [640, 860] : n === 3 ? [206, 150] : [320, 240];
    const ims = (a?.photos ?? []).map(u => picture(img(u, photoWidthPx(a)), Math.round(pw * k), Math.round(ph * k))).filter((x): x is ImageRun => !!x);
    for (let k = 0; k < ims.length; k += n) {
      const row: (TextRun | ImageRun)[] = [];
      ims.slice(k, k + n).forEach((im, i) => row.push(...(i ? [t('   '), im] : [im])));
      out.push(p(row, { after: 120 }));
    }
    return out;
  };

  // ── Header and footer on every page
  const logo = picture(logoUrl, 110, 40);
  const header = new Header({
    children: [
      ...(logo ? [p(logo, { align: AlignmentType.RIGHT, after: 0 })] : []),
      p(t('CPR Group Australia Pty Ltd', { bold: true, size: 17 }), { align: AlignmentType.RIGHT, after: 0 }),
      new Paragraph({
        children: [t('ACN 153 265 475  |  ABN 72 153 265 475', { color: '4B5563', size: 13 })],
        alignment: AlignmentType.RIGHT,
        border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: BLUE, space: 4 } },
        spacing: { after: 120 },
      }),
    ],
  });
  const contact = (s: string) => p(t(s, { bold: true, color: BLUE, size: 14 }), { after: 0 });
  const footer = new Footer({
    children: [
      new Table({
        width: { size: PAGE_W, type: WidthType.DXA },
        borders: { ...noBorders, top: { style: BorderStyle.SINGLE, size: 8, color: BLUE } },
        rows: [
          new TableRow({
            children: [
              new TableCell({
                width: { size: dxa(85), type: WidthType.DXA },
                children: [
                  contact('1800 FACADE (322 233)'),
                  contact('info@facadeupgrades.com.au'),
                  contact('www.cprfacadeupgrades.com.au'),
                  contact('98 Victoria Rd, North Parramatta NSW 2151'),
                ],
                margins: { top: 80 },
              }),
              new TableCell({
                width: { size: dxa(15), type: WidthType.DXA },
                verticalAlign: VerticalAlignTable.BOTTOM,
                children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ children: [PageNumber.CURRENT], size: 15, color: GREY, font: FONT })] })],
              }),
            ],
          }),
        ],
      }),
    ],
  });

  const body: (Paragraph | Table)[] = [];

  // ── Cover
  body.push(
    table(
      [
        new TableRow({
          children: [
            cell([p(t('CPR GROUP AUSTRALIA PTY LTD', { bold: true, size: 17 }), { after: 0 })], { width: 45 }),
            cell(
              [
                p(t('AIMMS · Building Asset Intelligent Model', { bold: true, color: BLUE, size: 18 }), { align: AlignmentType.RIGHT, after: 0 }),
                p(t('Compliance, Cost, Quality, Transparency, Assurance', { color: '374151', size: 15 }), { align: AlignmentType.RIGHT, after: 0 }),
              ],
              { width: 55 }
            ),
          ],
        }),
      ],
      { ...noBorders, bottom: { style: BorderStyle.SINGLE, size: 16, color: '111827' } }
    ),
    p('', { after: 200 }),
    table(
      [
        new TableRow({
          children: [
            cell([p(t('PROGRESS', { bold: true, color: BLUE, size: 64 }), { after: 0 }), p(t('REPORT', { bold: true, color: BLUE, size: 64 }), { after: 0 })], { width: 50 }),
            cell([p(t('REPORTING PERIOD', { color: GREY, size: 14, bold: true }), { after: 60 }), p(t(periodText, { size: 28 }), { after: 0 })], { width: 50 }),
          ],
        }),
      ],
      noBorders
    ),
    p(t(o.projectName, { bold: true, size: 48 }), { before: 240, after: 40 }),
    p(t(o.address || '', { color: '374151', size: 20 }), { after: 40 }),
    p(t(coverScope(o, stagesText), { color: '1E40AF', size: 20 }), { after: 160 })
  );
  const cover = coverUrl ? picture(coverUrl, 680, 380) : null;
  if (cover) body.push(p(cover, { align: AlignmentType.CENTER, after: 160 }));
  const metaCell = (label: string, value: string) =>
    cell([p(t(label, { color: GREY, size: 14, bold: true }), { after: 40 }), p(t(value || '—', { size: 22 }), { after: 0 })], { width: 33 });
  body.push(
    table([
      new TableRow({ children: [metaCell('REPORTING PERIOD', periodText), metaCell('REPORT NUMBER', o.reportNumber), metaCell('REPORT DATE', today)] }),
      new TableRow({ children: [metaCell('CLIENT / CONTACT', o.client), metaCell('PREPARED BY', o.preparedBy), metaCell('REVIEWED BY', o.reviewedBy)] }),
    ])
  );

  // ── 01 + 02
  let mark0 = body.length;
  body.push(...sectionTitle(nums.overview || '', sectionTitleOf(st, 'overview'), sectionTitleOf(st, 'overview').toUpperCase(), o.projectName, brk('overview')), ...text('overview'));
  const kv = (k: string, v: string) => new TableRow({ children: [cell(k, { color: GREY, size: 15, bold: true, width: 35 }), cell(v, { width: 65 })] });
  const ovRows = overviewRowsOf(o).filter(([k, v]) => k.trim() || v.trim());
  if (ovRows.length) body.push(table(ovRows.map(([k, v]) => kv(k, v))));
  keepFrom(mark0, 'overview');
  mark0 = body.length;
  body.push(...sectionTitle(nums.summary || '', sectionTitleOf(st, 'summary'), sectionTitleOf(st, 'summary').toUpperCase(), o.projectName, brk('summary')), ...text('summary'));
  const nB = included.filter(d => has(d, 'BEFORE')).length;
  const nD = included.filter(d => has(d, 'IN PROGRESS')).length;
  const nA = included.filter(d => has(d, 'COMPLETED')).length;
  const kpi = (label: string, n: number, sub: string, color = '111827', fill = LIGHT) =>
    cell([p(t(label, { color: GREY, size: 14, bold: true }), { after: 20 }), p(t(String(n), { bold: true, size: 44, color }), { after: 20 }), p(t(sub, { color: GREY, size: 14 }), { after: 0 })], {
      fill,
      width: 20,
    });
  body.push(
    table(
      [
        new TableRow({
          children: [
            kpi('TOTAL DEFECTS', total, 'Included in this issue', BLUE, 'EEF2FF'),
            kpi('BEFORE', nB, 'Before evidence captured'),
            kpi('DURING', nD, 'Repair in progress'),
            kpi('AFTER', nA, 'Repair completed', GREEN),
            kpi('PENDING', pending, 'Not yet in remediation'),
          ],
        }),
      ],
      { ...noBorders, insideVertical: { style: BorderStyle.SINGLE, size: 24, color: 'FFFFFF' } }
    ),
    p(
      [
        t(`${pct(completed, total)}%`, { bold: true, color: GREEN, size: 36 }),
        t('  of the defects in this issue resolved   ', { size: 19 }),
        t(`▲ ${completedThis} completed this period`, { bold: true, color: GREEN, size: 17 }),
      ],
      { before: 200, after: 60 }
    ),
    p(t(`Completed ${completed} · In progress ${inProgress} · Pending ${pending}    This period: ${total} worked · ${completedThis} completed`, { color: '374151', size: 17 }))
  );
  if (st.summaryByStage) {
    const w = [28, 12, 12, 12, 12, 12, 12];
    body.push(
      p('', { after: 80 }),
      table([
        headRow(['STAGE', 'DEFECTS', 'BEFORE', 'DURING', 'AFTER', 'PENDING', 'RESOLVED'], w),
        ...summaryRows(included, all, summaryStagesOf(st, included, all)).map(
          r =>
            new TableRow({
              children: [
                cell(titleCase(r.s) + (r.whole ? ' *' : ''), { bold: true, width: w[0] }),
                ...[r.n, r.b, r.d, r.a, r.pending].map((v, i) => cell(String(v), { align: AlignmentType.RIGHT, width: w[i + 1] })),
                cell(`${r.p}%`, { bold: true, align: AlignmentType.RIGHT, width: w[6] }),
              ],
            })
        ),
      ])
    );
    if (summaryRows(included, all, summaryStagesOf(st, included, all)).some(r => r.whole))
      body.push(p(t('* Stage without defects in this issue: every defect of the stage.', { color: GREY, size: 15 }), { before: 60 }));
  }

  keepFrom(mark0, 'summary');

  // ── 03
  mark0 = body.length;
  body.push(...sectionTitle(nums.work || '', sectionTitleOf(st, 'work'), sectionTitleOf(st, 'work').toUpperCase(), o.projectName, brk('work')));
  body.push(
    ...text('work'),
    p(t('Summary of stages worked this period', { bold: true, size: 20 }), { after: 80 }),
    table([
      headRow(['STAGE', 'WORKS CARRIED OUT THIS PERIOD', 'DEFECTS WORKED', 'STATUS'], [15, 55, 15, 15]),
      ...perStage.map(
        x =>
          new TableRow({
            children: [
              cell(titleCase(x.s), { bold: true }),
              cell(x.ts.join(', ')),
              cell(String(x.list.length), { bold: true, align: AlignmentType.RIGHT }),
              cell(x.allDone ? 'Completed' : 'In progress', { bold: true, color: x.allDone ? GREEN : AMBER, size: 16 }),
            ],
          })
      ),
    ])
  );

  keepFrom(mark0, 'work');

  // ── 04
  mark0 = body.length;
  const stagesNo = nums.stages || '';
  body.push(...sectionTitle(stagesNo, sectionTitleOf(st, 'stages'), sectionTitleOf(st, 'stages').toUpperCase(), o.projectName, brk('stages')), ...text('stages'));
  // Façade marking: the chosen stages' drawings, two per row.
  const marking = markingStagesOf(st, o.stageImage);
  if (marking.length) {
    const mk = (m?: string) => {
      const pic = m ? picture(img(o.stageImage(m)!, 800), 300, 200) : null;
      return new TableCell({
        width: { size: 50, type: WidthType.PERCENTAGE },
        children: m
          ? [p(t(titleCase(m), { bold: true, size: 18 }), { align: AlignmentType.CENTER, after: 40 }), ...(pic ? [p(pic, { align: AlignmentType.CENTER, after: 40 })] : [])]
          : [p('')],
      });
    };
    body.push(
      p(t('Façade marking', { bold: true, size: 22 }), { after: 80 }),
      new Table({
        width: { size: PAGE_W, type: WidthType.DXA },
        rows: Array.from({ length: Math.ceil(marking.length / 2) }, (_, i) => new TableRow({ cantSplit: true, children: [mk(marking[i * 2]), mk(marking[i * 2 + 1])] })),
      }),
      p('', { after: 160 })
    );
  }
  perStage.filter(x => !(st.stageHidden || []).includes(x.s)).forEach((x, si) => {
    const sp = stagePartsOf(st, x.s);
    const list = x.list;
    const drops = [...new Set(list.map(d => d.drop))].sort((a, b) => dropRank(a) - dropRank(b));
    const levels = [...new Set(list.map(d => d.level))].sort((a, b) => levelRank(b) - levelRank(a));
    const numOf = new Map(list.map((d, i) => [d.id, i + 1]));
    body.push(
      new Table({
        width: { size: PAGE_W, type: WidthType.DXA },
        borders: noBorders,
        rows: [
          new TableRow({
            children: [
              cell(
                [
                  p(t(`${Number(stagesNo)}.${si + 1} · STAGE`, { color: 'C7D2FE', size: 14, bold: true }), { after: 20 }),
                  p(t(titleCase(x.s), { bold: true, color: 'FFFFFF', size: 32 }), { after: 20 }),
                  p(t(`${list.length} defects worked · Drops D${drops[0]}–D${drops[drops.length - 1]} · L${levels[levels.length - 1]}–L${levels[0]}`, { color: 'FFFFFF', size: 17 }), { after: 0 }),
                ],
                { fill: BLUE }
              ),
            ],
          }),
        ],
      }),
      p('', { after: 120, pageBreak: false })
    );
    if ((st.stageTexts?.[x.s] || '').trim()) body.push(...lines(st.stageTexts![x.s], 120));
    const f = fcrsUrl(x.s);
    const fcrs = f ? picture(f, 460, 300) : null;
    if (fcrs && sp.drawing) body.push(p(fcrs, { align: AlignmentType.CENTER, after: 40 }), p(t(`Façade reference drawing — ${titleCase(x.s)}`, { color: GREY, size: 14 }), { align: AlignmentType.CENTER, after: 160 }));
    // Drop × level grid with the numbered defects, the defects table, the photos' heading.
    body.push(
      ...[
      new Table({
        width: { size: PAGE_W, type: WidthType.DXA },
        borders: { top: thin, bottom: thin, left: thin, right: thin, insideHorizontal: thin, insideVertical: thin },
        columnWidths: [dxa(14), ...drops.map(() => dxa(86 / drops.length))],
        rows: [
          new TableRow({ tableHeader: true, children: [cell('Level / Drop', { bold: true, size: 15, fill: LIGHT }), ...drops.map(d => cell(`D${d}`, { bold: true, size: 15, fill: LIGHT, align: AlignmentType.CENTER }))] }),
          ...levels.map(
            l =>
              new TableRow({
                children: [
                  cell(`L${l}`, { bold: true, size: 15, fill: LIGHT }),
                  ...drops.map(d =>
                    cell(
                      [
                        p(
                          list
                            .filter(z => z.drop === d && z.level === l)
                            .map(z => t(`${numOf.get(z.id)} `, { bold: true, color: statusColor(z), size: 16 })),
                          { align: AlignmentType.CENTER, after: 0 }
                        ),
                      ],
                      {}
                    )
                  ),
                ],
              })
          ),
        ],
      }),
      p(
        [t('● Completed   ', { color: GREEN, size: 15 }), t('● In progress   ', { color: AMBER, size: 15 }), t('● Not started', { color: GREY, size: 15 })],
        { before: 60, after: 160 }
      ),
      table([
        headRow(['#', 'DEFECT', 'LOCATION', 'DEFECT TYPE', 'BEFORE', 'DURING', 'AFTER', 'STATUS'], [6, 11, 18, 27, 9, 9, 8, 12]),
        ...list.map(
          (d, i) =>
            new TableRow({
              children: [
                cell(String(i + 1), { bold: true, color: statusColor(d) }),
                cell(`#${d.rowNo}`, { bold: true }),
                cell(loc(d)),
                cell(titleCase(d.defect)),
                cell([p(mark(has(d, 'BEFORE')), { align: AlignmentType.CENTER, after: 0 })]),
                cell([p(mark(has(d, 'IN PROGRESS')), { align: AlignmentType.CENTER, after: 0 })]),
                cell([p(mark(has(d, 'COMPLETED')), { align: AlignmentType.CENTER, after: 0 })]),
                cell(statusOf(d), { bold: true, color: statusColor(d), size: 16 }),
              ],
            })
        ),
      ]),
      p(t(`Photographic evidence — ${titleCase(x.s)}`, { bold: true, size: 20 }), { before: 240, after: 80 }),
      ].filter((_, k) => [sp.grid, sp.grid, sp.table, sp.photos][k])
    );
    const evidence = (d: DefectItem, ph: PhotoPhase) => {
      const ps = pick(d, ph);
      if (!ps.length) return [p(t('— NOT YET CAPTURED', { color: '9CA3AF', size: 14 }), { align: AlignmentType.CENTER })];
      return ps.flatMap(x2 => {
        const im = picture(photoUrl(x2), 150, 115);
        const caption = [inPeriod(x2.date, period) ? 'NEW THIS PERIOD · ' : '', [fmtShort(x2.date), x2.by].filter(Boolean).join(' · ')].join('');
        return [
          ...(im ? [p(im, { after: 20 })] : [p(t('Photo unavailable', { color: '9CA3AF', size: 14 }))]),
          p(t(caption, { color: inPeriod(x2.date, period) ? '3B5BDB' : GREY, size: 13, bold: inPeriod(x2.date, period) }), { after: 100 }),
        ];
      });
    };
    if (sp.photos) body.push(
      table([
        headRow(['DEFECT', 'BEFORE', 'DURING', 'AFTER'], [19, 27, 27, 27], '111827', 'FFFFFF'),
        ...list.map(
          (d, i) =>
            new TableRow({
              cantSplit: true,
              children: [
                cell(
                  [
                    p([t(`${i + 1}  `, { bold: true, color: statusColor(d) }), t(`#${d.rowNo}`, { bold: true })], { after: 20 }),
                    p(t(loc(d), { size: 16 }), { after: 20 }),
                    p(t(titleCase(d.defect), { color: GREY, size: 15 }), { after: 20 }),
                    p(t(statusOf(d), { bold: true, color: statusColor(d), size: 15 }), { after: 0 }),
                  ],
                  { fill: 'F9FAFB' }
                ),
                cell(evidence(d, 'BEFORE')),
                cell(evidence(d, 'IN PROGRESS')),
                cell(evidence(d, 'COMPLETED')),
              ],
            })
        ),
      ]),
      p('', { after: 200 })
    );
  });

  keepFrom(mark0, 'stages');

  // ── 05
  mark0 = body.length;
  body.push(...sectionTitle(nums.matrix || '', sectionTitleOf(st, 'matrix'), sectionTitleOf(st, 'matrix').toUpperCase(), o.projectName, brk('matrix')));
  const mp = matrixPartsOf(st);
  body.push(...text('matrix'));
  body.push(
    ...[
    p(
      [
        t(`${total} `, { bold: true, size: 28 }),
        t('TOTAL    ', { color: GREY, size: 15 }),
        t(`${completed} `, { bold: true, size: 28, color: GREEN }),
        t('COMPLETED    ', { color: GREY, size: 15 }),
        t(`${inProgress} `, { bold: true, size: 28, color: AMBER }),
        t('IN PROGRESS    ', { color: GREY, size: 15 }),
        t(`${pending} `, { bold: true, size: 28 }),
        t('NOT STARTED', { color: GREY, size: 15 }),
      ],
      { after: 160 }
    ),
    table([
      headRow(['DEFECT', 'LOCATION', 'DEFECT TYPE', 'B', 'D', 'A', 'STATUS'], [12, 20, 33, 7, 7, 7, 14]),
      ...perStage.flatMap(x => [
        new TableRow({ children: [cell(`${titleCase(x.s).toUpperCase()} · ${x.list.length} DEFECTS`, { bold: true, color: 'FFFFFF', fill: BLUE, size: 15, span: 7 })] }),
        ...x.list.map(
          d =>
            new TableRow({
              children: [
                cell(`#${d.rowNo}`, { bold: true }),
                cell(loc(d)),
                cell(titleCase(d.defect)),
                cell([p(mark(has(d, 'BEFORE')), { align: AlignmentType.CENTER, after: 0 })]),
                cell([p(mark(has(d, 'IN PROGRESS')), { align: AlignmentType.CENTER, after: 0 })]),
                cell([p(mark(has(d, 'COMPLETED')), { align: AlignmentType.CENTER, after: 0 })]),
                cell(statusOf(d), { bold: true, color: statusColor(d), size: 16 }),
              ],
            })
        ),
      ]),
    ]),
    p(t('B = Before photo · D = During (repair in progress) · A = After photo (repair completed) · ✓ = evidence uploaded · — = not yet captured', { color: GREY, size: 15 }), {
      before: 80,
    }),
    ].filter((_, k) => (k === 0 ? mp.kpis : mp.table))
  );

  keepFrom(mark0, 'matrix');

  // ── 06 + 07
  const stageAll = overallStagesOf(o.settings, included, all).map(s => {
    const list = all.filter(d => d.orientation === s);
    return { s, n: list.length, done: list.filter(d => d.status === 'COMPLETED').length, wip: list.filter(d => d.status === 'IN PROGRESS').length };
  });
  const sum = stageAll.reduce((a, x) => ({ n: a.n + x.n, done: a.done + x.done, wip: a.wip + x.wip }), { n: 0, done: 0, wip: 0 });
  const oc = overallColsOf(st);
  const oCols: [OverallCol | 'stage', string, number][] = [
    ['stage', 'STAGE', 22],
    ['total', 'TOTAL', 11],
    ['resolved', 'RESOLVED', 12],
    ['wip', 'IN PROGRESS', 13],
    ['progress', 'PROGRESS', 12],
    ['forecast', 'COMPLETION FORECAST', 17],
    ['status', 'STATUS', 15],
  ];
  const oShown = oCols.filter(([k]) => k === 'stage' || oc[k]);
  const oRow = (key: string, label: string, n: number, done: number, wip: number, tot = false) => {
    const r = overallRow(st, key, n, done, wip);
    const val: Record<string, string> = { stage: label, total: r.total, resolved: r.resolved, wip: r.wip, progress: `${r.p}%`, forecast: r.date, status: r.status };
    return new TableRow({
      children: oShown.map(([k]) =>
        cell(val[k], { bold: tot || k === 'stage' || k === 'progress' || k === 'status', align: ['total', 'resolved', 'wip', 'progress'].includes(k) ? AlignmentType.RIGHT : undefined })
      ),
    });
  };
  mark0 = body.length;
  body.push(...sectionTitle(nums.overall || '', sectionTitleOf(st, 'overall'), sectionTitleOf(st, 'overall').toUpperCase(), o.projectName, brk('overall')));
  body.push(
    ...text('overall'),
    table([
      headRow(oShown.map(([, h]) => h), oShown.map(([, , w]) => w)),
      ...stageAll.map(x => oRow(x.s, titleCase(x.s), x.n, x.done, x.wip)),
      oRow('ALL', 'All stages', sum.n, sum.done, sum.wip, true),
    ])
  );
  keepFrom(mark0, 'overall');
  const scope = all.filter(d => stages.includes(d.orientation));
  const r2 = (v: number) => Math.round(v * 100) / 100;
  const byType = [...new Set(scope.map(d => d.defect))].sort().map(ty => {
    const list = scope.filter(d => d.defect === ty);
    const unit = measureOf(list[0], types).unit;
    const q = (l: DefectItem[]) => l.reduce((a, d) => a + measureOf(d, types).value, 0);
    const done = list.filter(d => d.status === 'COMPLETED');
    const wip = list.filter(d => d.status === 'IN PROGRESS');
    const doneThis = done.filter(d => inPeriod(d.dateCompleted, period));
    const allQ = q(list);
    return { ty, unit, n: list.length, q: allQ, wip: wip.length, qw: q(wip), done: done.length, qd: q(done), rem: list.length - done.length, qr: allQ - q(done), dt: doneThis.length, qdt: q(doneThis), p: allQ && !st.noQuantities ? pct(q(done), allQ) : pct(done.length, list.length) };
  });
  const qcell = (n: number, v: number, unit: string, bold = false) =>
    cell([p(t(n ? String(n) : '—', { bold }), { align: AlignmentType.RIGHT, after: 0 }), ...(v && !st.noQuantities ? [p(t(`${r2(v)} ${unit}`, { color: GREY, size: 14 }), { align: AlignmentType.RIGHT, after: 0 })] : [])]);
  mark0 = body.length;
  body.push(
    ...(brk('byType') ? [] : [p('', { after: 200 })]),
    ...sectionTitle(nums.byType || '', sectionTitleOf(st, 'byType'), sectionTitleOf(st, 'byType').toUpperCase(), o.projectName, brk('byType')),
    ...text('byType'),
    table([
      headRow(['DEFECT TYPE', 'TOTAL IDENTIFIED', 'IN PROGRESS', 'COMPLETED', 'REMAINING', 'COMPLETED THIS PERIOD', 'PROGRESS'], [24, 13, 12, 12, 12, 15, 12]),
      ...byType.map(
        r =>
          new TableRow({
            children: [
              cell(titleCase(r.ty), { bold: true }),
              qcell(r.n, r.q, r.unit, true),
              qcell(r.wip, r.qw, r.unit),
              qcell(r.done, r.qd, r.unit),
              qcell(r.rem, r.qr, r.unit),
              qcell(r.dt, r.qdt, r.unit),
              cell(`${r.p}%`, { bold: true, align: AlignmentType.RIGHT }),
            ],
          })
      ),
    ]),
    p(
      t(
        `In progress = During photograph on file, no After yet. Completed = After photograph on file. Progress = share completed${st.noQuantities ? ' of the number of defects' : ' — of the quantity where the type is measured, otherwise of the number of defects'}.`,
        { color: GREY, size: 15 }
      ),
      { before: 120 }
    )
  );
  keepFrom(mark0, 'byType');

  // ── Free-text sections (only those with text), then the closing note.
  const pointParts: Record<string, (Paragraph | Table)[]> = {};
  customOf(st)
    .filter(customFilled)
    .forEach(c => {
      const key = `c:${c.id}`;
      const title = c.title.trim() || 'Notes';
      const own = key === firstOn || pointStartsPage(st, c);
      pointParts[key] = [
        ...(own ? [] : [p('', { after: 200 })]),
        ...sectionTitle(numsAll[key], title, title.toUpperCase(), o.projectName, own),
        ...lines(c.text),
        ...addOns(c),
      ];
    });
  full.forEach(k => body.push(...((isPointKey(k) ? pointParts[k] : parts[k as SectionKey]) || [])));
  body.push(
    p(
      t(
        'This report has been prepared by CPR Group Australia Pty Ltd using data from the CPR Inspection Gallery. All defect records, repair evidence and inspection data referenced herein are stored and accessible in the system.',
        { color: GREY, size: 15 }
      ),
      { before: 200 }
    )
  );

  const doc = new Document({
    creator: 'CPR Group Australia Pty Ltd',
    title: `Progress Report ${o.reportNumber} – ${o.projectName}`,
    styles: { default: { document: { run: { font: FONT, size: [19, 22, 25][st.textSize] || 19 } } } },
    sections: [
      {
        properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1000, bottom: 1000, left: 850, right: 850, header: 400, footer: 400 } } },
        headers: { default: header },
        footers: { default: footer },
        children: body,
      },
    ],
  });
  return Packer.toBlob(doc);
}
