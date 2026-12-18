type Seg = [number, number, number, number];
export type Leader = { tail: { x: number; y: number }; tip: { x: number; y: number } };

/**
 * Leader arrows: a room name set outside the room (in a hallway or beside a small space) with a line and an arrowhead pointing into it.
 * A leader is a line with a free end (the tail, by the lettering) and an end that two short strokes meet in (the arrowhead). `segs` and the
 * result share a unit. Walls fail both tests: they meet other lines at both ends.
 */
export function findLeaders(lines: Seg[], minLen: number, maxLen: number, headMax: number, curves: Seg[] = []): Leader[] {
  // a leader is usually a curve (one bezier, drawn as its end-to-end chord) or a straight line; arrowheads and everything else it touches are lines
  const segs = [...lines, ...curves], nLines = lines.length;
  const cell = Math.max(4, headMax), key = (x: number, y: number) => `${Math.floor(x / cell)},${Math.floor(y / cell)}`;
  const grid = new Map<string, number[]>(), len = (s: Seg) => Math.hypot(s[2] - s[0], s[3] - s[1]);
  segs.forEach((s, i) => { for (const [x, y] of [[s[0], s[1]], [s[2], s[3]]]) { const k = key(x, y), l = grid.get(k); if (l) l.push(i); else grid.set(k, [i]); } });
  const eps = Math.max(0.8, headMax * 0.12);
  const touching = (x: number, y: number, self: number): number[] => {
    const out: number[] = [], cx = Math.floor(x / cell), cy = Math.floor(y / cell);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const i of grid.get(`${cx + dx},${cy + dy}`) ?? []) {
      if (i === self || out.includes(i)) continue; const s = segs[i];
      if (Math.hypot(s[0] - x, s[1] - y) <= eps || Math.hypot(s[2] - x, s[3] - y) <= eps) out.push(i);
    }
    return out;
  };
  const out: Leader[] = [];
  segs.forEach((s, i) => {
    const L = len(s); if (L < minLen || L > maxLen) return;
    for (const [a, b] of [[[s[0], s[1]], [s[2], s[3]]], [[s[2], s[3]], [s[0], s[1]]]] as [number, number][][]) {
      if (touching(a[0], a[1], i).length) continue; // the tail end is free
      const head = touching(b[0], b[1], i).filter((j) => j < nLines && len(segs[j]) <= Math.min(headMax, 0.5 * L));
      if (head.length < 2) continue; // the point end is an arrowhead: two short strokes (or the sides of a small triangle)
      out.push({ tail: { x: a[0], y: a[1] }, tip: { x: b[0], y: b[1] } }); break;
    }
  });
  return out;
}

/** The point a label's leader arrow points at: the leader whose tail is nearest the label box (centre c, half sizes hw, hh), else null. */
export function tipFor(leaders: Leader[], c: { x: number; y: number }, hw: number, hh: number, push = 0): { x: number; y: number } | null {
  let best: Leader | null = null, bd = Infinity;
  for (const l of leaders) {
    const dx = Math.max(0, Math.abs(l.tail.x - c.x) - hw), dy = Math.max(0, Math.abs(l.tail.y - c.y) - hh), d = Math.hypot(dx, dy);
    if (d < bd) { bd = d; best = l; }
  }
  if (!best || bd > Math.max(hh, 4) * 1.5) return null;
  const dx = best.tip.x - best.tail.x, dy = best.tip.y - best.tail.y, L = Math.hypot(dx, dy) || 1; // a little past the arrowhead, so the seed sits inside the room, not on its wall
  return { x: best.tip.x + (dx / L) * push, y: best.tip.y + (dy / L) * push };
}
