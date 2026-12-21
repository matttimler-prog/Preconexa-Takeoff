type Seg = [number, number, number, number];
export type LegendTable = { box: { x: number; y: number; w: number; h: number }; cols: number[]; rows: { y0: number; y1: number }[] };

const dedupe = (v: number[], gap: number) => { const o: number[] = []; for (const x of [...v].sort((a, b) => a - b)) if (!o.length || x - o[o.length - 1] > gap) o.push(x); return o; };

/**
 * Finds a ruled legend table on a sheet's vectors: a stack of long horizontal rules that all start and end at the same places (the rows),
 * crossed by long vertical rules (the columns). Returns the column edges and each row's top and bottom, in page units, or null when the
 * sheet has no table of at least `minRows` rows and two columns.
 */
export function findLegendTable(segs: Seg[], minRows = 5): LegendTable | null {
  const hs = segs.filter((s) => Math.abs(s[1] - s[3]) < 0.4 && Math.abs(s[2] - s[0]) >= 60).map((s) => ({ x0: Math.min(s[0], s[2]), x1: Math.max(s[0], s[2]), y: (s[1] + s[3]) / 2 }));
  const groups = new Map<string, typeof hs>();
  for (const h of hs) { const k = `${Math.round(h.x0 / 3)},${Math.round(h.x1 / 3)}`; const l = groups.get(k); if (l) l.push(h); else groups.set(k, [h]); }
  let best: typeof hs | null = null;
  for (const l of groups.values()) if (dedupe(l.map((h) => h.y), 3).length >= minRows && (!best || l.length > best.length)) best = l;
  if (!best) return null;
  const x0 = Math.min(...best.map((h) => h.x0)), x1 = Math.max(...best.map((h) => h.x1)), ys = dedupe(best.map((h) => h.y), 3), y0 = ys[0], y1 = ys[ys.length - 1];
  const vs = segs.filter((s) => Math.abs(s[0] - s[2]) < 0.4 && Math.abs(s[3] - s[1]) >= (y1 - y0) * 0.6 && s[0] >= x0 - 3 && s[0] <= x1 + 3).map((s) => (s[0] + s[2]) / 2);
  const cols = dedupe(vs, 3);
  if (cols.length < 3) return null;
  return { box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, cols, rows: ys.slice(0, -1).map((y, i) => ({ y0: y, y1: ys[i + 1] })) };
}
