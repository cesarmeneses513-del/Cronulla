// A project's grid (projects.grid, supabase/projects-grid.sql): its stages (faces) and, for each,
// the drops and levels a defect can be on. Written by the administrator as short lists:
// drops "1-6", levels "G, 1-5, R". An empty list means "type it freely".

export interface GridStage {
  stage: string;
  drops: string;
  levels: string;
}

// "G, 1-5, R" → ['G', '1', '2', '3', '4', '5', 'R']; "L1-L3" → ['1', '2', '3'].
export function expandList(spec: string): string[] {
  const out: string[] = [];
  spec
    .replace(/\s*-\s*/g, '-')
    .split(/[,;\s]+/)
    .map(s => s.trim().toUpperCase())
    .filter(Boolean)
    .forEach(part => {
      const m = /^[DL]?(-?\d+)\s*-\s*[DL]?(-?\d+)$/.exec(part);
      if (m) {
        const a = +m[1], b = +m[2];
        const step = a <= b ? 1 : -1;
        for (let n = a; step > 0 ? n <= b : n >= b; n += step) out.push(String(n));
        return;
      }
      out.push(part.replace(/^[DL](?=\d)/, ''));
    });
  return [...new Set(out)];
}

export const normalStage = (s: string) => s.toUpperCase().replace(/[.\s]+$/, '').replace(/\s+/g, ' ').trim();

// The open project's grid, set by the app when the project loads (like the stage drawings).
let grid: GridStage[] = [];
export const setProjectGrid = (g: GridStage[] | undefined | null) => {
  grid = Array.isArray(g) ? g.filter(s => s && s.stage) : [];
};
export const gridStages = (): string[] => grid.map(s => normalStage(s.stage));
const find = (stage: string) => grid.find(s => normalStage(s.stage) === normalStage(stage));
export const dropsFor = (stage: string): string[] => expandList(find(stage)?.drops || '');
export const levelsFor = (stage: string): string[] => expandList(find(stage)?.levels || '');
