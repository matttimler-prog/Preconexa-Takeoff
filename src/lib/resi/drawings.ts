type Seg = [number, number, number, number];
export type Box = { x0: number; y0: number; x1: number; y1: number };

/**
 * Splits a sheet into its separate drawings. Lines are joined into groups when they lie within `gap` of each other (page units); the sheet
 * border and title-block rules are left out first because they touch everything. Groups of lines that are too small are dropped, and the
 * rest come back largest first, each as a box around the drawing.
 */
export function findDrawings(segs: Seg[], pageW: number, pageH: number, gap = 8): Box[] {
  const keep = segs.filter((s) => Math.hypot(s[2] - s[0], s[3] - s[1]) < Math.min(pageW, pageH) * 0.45);
  const cell = gap, key = (x: number, y: number) => `${Math.floor(x / cell)},${Math.floor(y / cell)}`;
  const parent = keep.map((_, i) => i), find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const grid = new Map<string, number[]>();
  keep.forEach((s, i) => {
    // every cell the segment passes through, so long lines join what they cross
    const n = Math.max(1, Math.ceil(Math.hypot(s[2] - s[0], s[3] - s[1]) / cell));
    const seen = new Set<string>();
    for (let k = 0; k <= n; k++) {
      const x = s[0] + ((s[2] - s[0]) * k) / n, y = s[1] + ((s[3] - s[1]) * k) / n, cx = Math.floor(x / cell), cy = Math.floor(y / cell);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        const kk = `${cx + dx},${cy + dy}`; if (seen.has(kk)) continue; seen.add(kk);
        const l = grid.get(kk); if (l) { for (const j of l) { const a = find(i), b = find(j); if (a !== b) parent[a] = b; } }
      }
      const own = key(x, y), l = grid.get(own); if (l) l.push(i); else grid.set(own, [i]);
    }
  });
  const groups = new Map<number, { b: Box; n: number }>();
  keep.forEach((s, i) => {
    const r = find(i), g = groups.get(r) ?? { b: { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }, n: 0 };
    g.b.x0 = Math.min(g.b.x0, s[0], s[2]); g.b.x1 = Math.max(g.b.x1, s[0], s[2]); g.b.y0 = Math.min(g.b.y0, s[1], s[3]); g.b.y1 = Math.max(g.b.y1, s[1], s[3]); g.n++;
    groups.set(r, g);
  });
  return [...groups.values()]
    .filter((g) => (g.b.x1 - g.b.x0) * (g.b.y1 - g.b.y0) < pageW * pageH * 0.8 && g.n >= 40 && g.b.x1 - g.b.x0 >= pageW * 0.12 && g.b.y1 - g.b.y0 >= pageH * 0.12)
    .sort((a, b) => (b.b.x1 - b.b.x0) * (b.b.y1 - b.b.y0) - (a.b.x1 - a.b.x0) * (a.b.y1 - a.b.y0)).map((g) => g.b);
}
