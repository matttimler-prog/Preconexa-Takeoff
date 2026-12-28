import { onSeg, type OpeningKind, type Pt } from "./model";
import { pageTilt } from "./assemble";
import { shrink, type Gray } from "./straighten";

/**
 * Wall lines on a cleaned-up drawing, with no AI. Small marks (lettering, arrowheads) are set aside, the rest is thinned to single-pixel lines,
 * followed corner to corner, and made into straight pieces. Double-line walls become one line down their middle, gaps become openings, quarter
 * circles become doors, and lines standing off outside the building are kept as dimension lines, not walls. Positions are pixels of the input.
 */
export type Lines = { walls: { a: Pt; b: Pt }[]; openings: { p: Pt; kind: OpeningKind; px: number; swing?: { m: Pt; c: Pt } }[]; dimLines: { a: Pt; b: Pt }[]; text: { x0: number; y0: number; x1: number; y1: number }[]; /** lines left out: not joined to the building */ loose: number; /** how thick double-line walls are, in pixels; 0 for single lines */ wallPx: number; mask: { w: number; h: number; m: Uint8Array } };
type Seg = { a: Pt; b: Pt; t: number };
const D = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y), ang = (s: { a: Pt; b: Pt }) => { const a = Math.atan2(s.b.y - s.a.y, s.b.x - s.a.x); return a < 0 ? a + Math.PI : a; }, dA = (p: number, q: number) => { const d = Math.abs(p - q) % Math.PI; return Math.min(d, Math.PI - d); };

export function findLines(src: Gray, long = 1200): Lines {
  const s = shrink(src, long), { w, h } = s, S = Math.max(w, h), N = w * h, ink = new Uint8Array(N); for (let i = 0; i < N; i++) if (s.g[i]! < 165) ink[i] = 1;
  // close pinholes in pencil strokes
  const cl = morph(morph(ink, w, h, true), w, h, false);
  const lab = new Int32Array(N).fill(-1), q = new Int32Array(N), box: { x0: number; y0: number; x1: number; y1: number; n: number }[] = [];
  for (let i = 0; i < N; i++) if (cl[i] && lab[i]! < 0) { const c = box.length, b = { x0: w, y0: h, x1: 0, y1: 0, n: 0 }; let a = 0, e = 0; q[e++] = i; lab[i] = c; while (a < e) { const p = q[a++]!, x = p % w, y = (p - x) / w; b.n++; b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x); b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y); for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) { const X = x + k, Y = y + j; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const m = Y * w + X; if (cl[m] && lab[m]! < 0) { lab[m] = c; q[e++] = m; } } } box.push(b); }
  const small = box.map((b) => Math.max(b.x1 - b.x0, b.y1 - b.y0) < S * 0.045), line = new Uint8Array(N), text = new Uint8Array(N); for (let i = 0; i < N; i++) if (cl[i]) { if (small[lab[i]!]) text[i] = 1; else line[i] = 1; }
  // solid ink much wider than a stroke at a sheet's edge is the table or a shadow, never a wall
  const dt = distance(line, w, h), sk = thin(line, w, h), paths = trace(sk, w, h, S * 0.014), segs: Seg[] = [], arcs: { a: Pt; b: Pt; m: Pt; c: Pt }[] = [];
  for (const p of paths) {
    const c = simplify(p, Math.max(2.2, S * 0.0052)), used = new Uint8Array(c.length), at: number[] = []; let from = 0; for (const e of c) { const i = p.indexOf(e, from); at.push(i < 0 ? p.indexOf(e) : i); from = at[at.length - 1]!; }
    // between sharp corners, a piece that keeps to one circle for about a quarter turn is a door swing
    for (let i = 0; i + 1 < c.length;) { let k = i + 1; while (k + 1 < c.length && turnAt(c[k - 1]!, c[k]!, c[k + 1]!) < 1) k++; if (k - i >= 2) { const m = swing(p.slice(at[i]!, at[k]! + 1), S); if (m) { arcs.push({ a: c[i]!, b: c[k]!, ...m }); for (let j = i; j < k; j++) used[j] = 1; } } i = k; }
    for (let i = 1; i < c.length; i++) if (!used[i - 1]) { const a = c[i - 1]!, b = c[i]!; if (D(a, b) < 1) continue; let t = 0, n = 0; for (let f = at[i - 1]!; f <= at[i]!; f++) { const e = p[f]!; t += dt[e.y * w + e.x]!; n++; } segs.push({ a, b, t: n ? (t / n) * 2 : 1 }); }
  }
  // finishing: a swing drawn in two strokes is one swing
  for (let i = 0; i < arcs.length; i++) for (let k = arcs.length - 1; k > i; k--) if (D(arcs[i]!.m, arcs[k]!.m) < S * 0.03) arcs.splice(k, 1);
  const tilt = pageTilt(segs), size = S;
  let cur = joinInLine(segs.filter((g) => D(g.a, g.b) > S * 0.012), S * 0.012, Math.max(1.6, S * 0.0014));
  const windows: { p: Pt; px: number }[] = [];
  const left: Seg[] = [], gauge = { px: 0 }; cur = joinInLine(doubles(cur, size, windows, left, gauge), S * 0.012, S * 0.007);
  // the building is the biggest set of lines that touch, or that line up across a gap
  const long1 = cur.filter((g) => D(g.a, g.b) > S * 0.02), grp = groups(long1, S * 0.02, S * 0.17), total = new Map<number, number>(); long1.forEach((g, i) => total.set(grp[i]!, (total.get(grp[i]!) ?? 0) + D(g.a, g.b)));
  const main = [...total].sort((a, b) => b[1] - a[1])[0]?.[0] ?? -1; let walls = long1.filter((_, i) => grp[i] === main); const rest = [...long1.filter((_, i) => grp[i] !== main), ...left];
  // thin lines tied on to a bold building are dimension and extension lines
  const bold = walls.map((g) => ({ t: g.t, l: D(g.a, g.b) })).sort((a, b) => b.t - a.t); let acc = 0; const half = bold.reduce((t, e) => t + e.l, 0) * 0.3; const heavy = bold.find((e) => (acc += e.l) >= half)?.t ?? 0;
  if (heavy > 4) { const thinOnes = walls.filter((g) => g.t < heavy * 0.5); if (thinOnes.length) { walls = walls.filter((g) => g.t >= heavy * 0.5); rest.push(...thinOnes); } }
  if (!walls.length) return { walls: [], openings: [], dimLines: [], text: [], loose: rest.length, wallPx: 0, mask: { w, h, m: text } };
  let bx = bounds(walls); const inBox = (p: Pt, m: number) => p.x > bx.x0 - m && p.x < bx.x1 + m && p.y > bx.y0 - m && p.y < bx.y1 + m;
  // leaves of doors: short lines hinged at one end with a swing at the other
  walls = walls.filter((g) => !(D(g.a, g.b) < S * 0.13 && arcs.some((c) => [[g.a, g.b], [g.b, g.a]].some(([p, z]) => Math.min(D(p!, c.a), D(p!, c.b)) < S * 0.022 && D(z!, c.c) < S * 0.03 && !walls.some((o) => o !== g && onSeg(p!, o.a, o.b).d < S * 0.012)))));
  // a lone inside wall whose ends stop short of others still belongs, if it is drawn as heavily as the rest
  const lone = rest.filter((g) => D(g.a, g.b) > S * 0.07 && inBox(g.a, -S * 0.02) && inBox(g.b, -S * 0.02) && g.t >= (heavy || g.t) * 0.7 && !left.includes(g) && !arcs.some((c) => Math.min(D(g.a, c.a), D(g.a, c.b), D(g.b, c.a), D(g.b, c.b)) < S * 0.022 && Math.min(D(g.a, c.c), D(g.b, c.c)) < S * 0.03) && [g.a, g.b].some((p, i) => { const f = reach(p, i ? g.a : g.b, walls, g, S); return f !== null && f.d < S * 0.12; }));
  walls.push(...lone); const lost = rest.filter((g) => !lone.includes(g));
  const openings: Lines["openings"] = [], arcAt = (p: Pt, r: number) => arcs.map((c) => ({ c, d: Math.min(D(c.a, p), D(c.b, p), D(c.m, p)) })).filter((e) => e.d < r).sort((a, b) => a.d - b.d)[0]?.c, near = (p: Pt, r: number) => !!arcAt(p, r);
  // shut gaps: end to end first, then an end that faces a crossing wall
  for (let k = 0; k < 60; k++) {
    let best: { i: number; e: "a" | "b"; to: Pt; j: number; d: number } | null = null;
    walls.forEach((g, i) => { for (const e of ["a", "b"] as const) { const p = g[e], o = e === "a" ? g.b : g.a; if (walls.some((z) => z !== g && onSeg(p, z.a, z.b).d < S * 0.02)) continue; const f = reach(p, o, walls, g, S); if (!f || f.d > S * (f.end ? 0.3 : near(p, S * 0.06) ? 0.16 : 0.1)) continue; if (!best || f.d < best.d) best = { i, e, to: f.p, j: f.j, d: f.d }; } });
    if (!best) break; const { i, e, to, d } = best as { i: number; e: "a" | "b"; to: Pt; d: number }, g = walls[i]!, p = g[e], m = { x: (p.x + to.x) / 2, y: (p.y + to.y) / 2 };
    if (d > S * 0.022) { const c = arcAt(m, Math.max(d * 1.15, S * 0.04)); openings.push({ p: m, px: d, kind: c ? "door" : "opening", ...(c ? { swing: { m: c.m, c: c.c } } : {}) }); } g[e] = to;
  }
  bx = bounds(walls);
  // swings drawn against an unbroken wall
  for (const c of arcs) if (!openings.some((o) => o.kind === "door" && Math.min(D(o.p, c.a), D(o.p, c.b), D(o.p, c.m)) < Math.max(o.px * 1.15, S * 0.04))) { const r = D(c.a, c.b) / Math.SQRT2, on = [c.a, c.b].map((p) => ({ p, d: Math.min(...walls.map((g) => onSeg(p, g.a, g.b).d)) })).sort((a, b) => a.d - b.d)[0]!, other = on.p === c.a ? c.b : c.a; if (on.d > S * 0.02 || r > S * 0.14) continue; const host = walls.map((g) => ({ g, q: onSeg(on.p, g.a, g.b) })).sort((a, b) => a.q.d - b.q.d)[0]!, foot = onSeg(other, host.g.a, host.g.b).p; openings.push({ p: { x: (on.p.x + foot.x) / 2, y: (on.p.y + foot.y) / 2 }, px: r, kind: "door", swing: { m: c.m, c: c.c } }); }
  for (const z of windows) if (walls.some((g) => onSeg(z.p, g.a, g.b).d < S * 0.02) && !openings.some((o) => D(o.p, z.p) < S * 0.02)) openings.push({ ...z, kind: "window" });
  // a stub that hangs off the outside is an extension line or a stray stroke
  for (let k = 0; k < 3; k++) { const b2 = bounds(walls.filter((g) => D(g.a, g.b) > S * 0.06)); walls = walls.filter((g) => D(g.a, g.b) > S * 0.05 || [g.a, g.b].every((p) => walls.some((z) => z !== g && onSeg(p, z.a, z.b).d < S * 0.02)) || (g.a.x >= b2.x0 && g.a.x <= b2.x1 && g.b.x >= b2.x0 && g.b.x <= b2.x1 && g.a.y >= b2.y0 && g.a.y <= b2.y1 && g.b.y >= b2.y0 && g.b.y <= b2.y1 && D(g.a, g.b) > S * 0.03)); }
  bx = bounds(walls);
  const square = (g: Seg) => { const a = dA(ang(g), tilt); return a < 0.16 || Math.abs(a - Math.PI / 2) < 0.16; };
  const dimLines = joinInLine(lost.filter((g) => square(g) || D(g.a, g.b) > S * 0.06), S * 0.14, S * 0.01).filter((g) => D(g.a, g.b) > S * 0.05), k = src.w / w, up = (p: Pt) => ({ x: p.x * k, y: p.y * k });
  const tb = box.filter((b, i) => small[i] && b.n > 3).map((b) => ({ x0: b.x0 * k, y0: b.y0 * k, x1: (b.x1 + 1) * k, y1: (b.y1 + 1) * k }));
  return { walls: walls.map((g) => ({ a: up(g.a), b: up(g.b) })), openings: openings.map((o) => ({ ...o, p: up(o.p), px: o.px * k, ...(o.swing ? { swing: { m: up(o.swing.m), c: up(o.swing.c) } } : {}) })), dimLines: dimLines.map((g) => ({ a: up(g.a), b: up(g.b) })), text: tb, loose: lost.filter((g) => D(g.a, g.b) > S * 0.03 && g.a.x > bx.x0 && g.a.x < bx.x1 && g.a.y > bx.y0 && g.a.y < bx.y1).length, wallPx: gauge.px * k, mask: { w, h, m: text } };
}

const turnAt = (a: Pt, b: Pt, c: Pt) => { let d = Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x); while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return Math.abs(d); };
/** The middle of a door swing: 55 to 115 degrees of one circle of door size. Null for anything else. */
function swing(p: Pt[], S: number): { m: Pt; c: Pt } | null {
  if (p.length < 12) return null; const a = p[0]!, b = p[p.length - 1]!, m = p[Math.floor(p.length / 2)]!, d = 2 * (a.x * (m.y - b.y) + m.x * (b.y - a.y) + b.x * (a.y - m.y)); if (Math.abs(d) < 1e-6) return null;
  const q = (z: Pt) => z.x * z.x + z.y * z.y, c = { x: (q(a) * (m.y - b.y) + q(m) * (b.y - a.y) + q(b) * (a.y - m.y)) / d, y: (q(a) * (b.x - m.x) + q(m) * (a.x - b.x) + q(b) * (m.x - a.x)) / d }, r = D(c, a); if (r < S * 0.015 || r > S * 0.16) return null;
  const chord = D(a, b), t = 2 * Math.asin(Math.min(1, chord / (2 * r))); if (t < 0.95 || t > 2) return null; return p.every((z) => Math.abs(D(z, c) - r) < Math.max(2.5, r * 0.09)) ? { m, c } : null;
}

const bounds = (l: Seg[]) => ({ x0: Math.min(...l.flatMap((g) => [g.a.x, g.b.x])), y0: Math.min(...l.flatMap((g) => [g.a.y, g.b.y])), x1: Math.max(...l.flatMap((g) => [g.a.x, g.b.x])), y1: Math.max(...l.flatMap((g) => [g.a.y, g.b.y])) });

/** Straight on from end `p` of a line that comes from `o`: the first wall it meets, or a wall end facing it. */
function reach(p: Pt, o: Pt, walls: Seg[], self: Seg, S: number): { p: Pt; j: number; d: number; end: boolean } | null {
  const L = D(p, o) || 1, u = { x: (p.x - o.x) / L, y: (p.y - o.y) / L }; let best: { p: Pt; j: number; d: number; end: boolean } | null = null;
  walls.forEach((z, j) => { if (z === self) return; const same = dA(ang(z), ang(self)) < 0.2;
    if (same) { for (const e of [z.a, z.b]) { const v = { x: e.x - p.x, y: e.y - p.y }, f = v.x * u.x + v.y * u.y, off = Math.abs(v.x * u.y - v.y * u.x); if (f > 0 && off < Math.max(S * 0.02, f * 0.12) && (!best || f < best.d)) best = { p: e, j, d: f, end: true }; } return; }
    const zx = z.b.x - z.a.x, zy = z.b.y - z.a.y, den = u.x * zy - u.y * zx; if (Math.abs(den) < 1e-6) return; const f = ((z.a.x - p.x) * zy - (z.a.y - p.y) * zx) / den, t = ((z.a.x - p.x) * u.y - (z.a.y - p.y) * u.x) / den, pad = (S * 0.02) / (D(z.a, z.b) || 1); if (f > 0 && t > -pad && t < 1 + pad && (!best || f < best.d)) best = { p: { x: p.x + u.x * f, y: p.y + u.y * f }, j, d: f, end: false }; });
  return best;
}

/** Join pieces of one line broken by a small gap or a junction. */
function joinInLine(list: Seg[], gap: number, off: number): Seg[] {
  const l = list.map((g) => ({ ...g })).sort((a, b) => D(b.a, b.b) - D(a.a, a.b));
  for (let i = 0; i < l.length; i++) for (let again = true; again;) { again = false; const g = l[i]!, L = D(g.a, g.b), u = { x: (g.b.x - g.a.x) / L, y: (g.b.y - g.a.y) / L };
    for (let k = l.length - 1; k > i; k--) { const z = l[k]!, lz = D(z.a, z.b); if (dA(ang(g), ang(z)) > (lz < 25 ? 0.5 : 0.2)) continue; const f = [z.a, z.b].map((p) => ({ t: (p.x - g.a.x) * u.x + (p.y - g.a.y) * u.y, o: Math.abs((p.x - g.a.x) * u.y - (p.y - g.a.y) * u.x) })); if (Math.max(f[0]!.o, f[1]!.o) > off * 1.6) continue; const lo = Math.min(f[0]!.t, f[1]!.t), hi = Math.max(f[0]!.t, f[1]!.t); if (lo > L + gap || hi < -gap) continue;
      const far0 = lo < 0 ? (f[0]!.t < f[1]!.t ? z.a : z.b) : g.a, far1 = hi > L ? (f[0]!.t > f[1]!.t ? z.a : z.b) : g.b; g.t = (g.t * L + z.t * lz) / (L + lz); g.a = far0; g.b = far1; l.splice(k, 1); again = true; break; } }
  return l;
}

/** Two lines side by side a wall's width apart are the two faces of one wall. Short ones beside a longer wall, or a third line between, are a window. */
function doubles(list: Seg[], S: number, windows: { p: Pt; px: number }[], left: Seg[], gauge: { px: number }): Seg[] {
  type P = { i: number; j: number; d: number; lo: number; hi: number };
  const l = [...list].sort((a, b) => D(b.a, b.b) - D(a.a, a.b)), pair = (i: number, j: number): P | null => { const g = l[i]!, z = l[j]!; if (dA(ang(g), ang(z)) > 0.09) return null; const L = D(g.a, g.b), u = { x: (g.b.x - g.a.x) / L, y: (g.b.y - g.a.y) / L }, f = [z.a, z.b].map((p) => ({ t: (p.x - g.a.x) * u.x + (p.y - g.a.y) * u.y, o: (p.x - g.a.x) * u.y - (p.y - g.a.y) * u.x })), d = Math.abs((f[0]!.o + f[1]!.o) / 2); if (d > S * 0.03 || d < S * 0.003) return null; const lo = Math.max(0, Math.min(f[0]!.t, f[1]!.t)), hi = Math.min(L, Math.max(f[0]!.t, f[1]!.t)); return hi - lo > D(z.a, z.b) * 0.6 ? { i, j, d, lo, hi } : null; };
  const all: P[] = []; for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) { const p = pair(i, j); if (p) all.push(p); }
  const len = (i: number) => D(l[i]!.a, l[i]!.b), sum = l.reduce((t, _, i) => t + (len(i) > S * 0.03 ? len(i) : 0), 0), inPair = new Set(all.filter((p) => p.hi - p.lo > S * 0.03).flatMap((p) => [p.i, p.j])), cover = [...inPair].reduce((t, i) => t + len(i), 0);
  if (cover < sum * 0.55) {
    // single-line walls: a short line hugging a long one is a window
    const gone = new Set<number>(); for (const p of all) { const lj = len(p.j); if (lj < S * 0.18 && lj < len(p.i) * 0.6 && p.d < S * 0.02) { const g = l[p.i]!, L = len(p.i), m = (p.lo + p.hi) / 2 / L, at = { x: g.a.x + (g.b.x - g.a.x) * m, y: g.a.y + (g.b.y - g.a.y) * m }; gone.add(p.j); if (!windows.some((z) => D(z.p, at) < S * 0.02)) windows.push({ p: at, px: lj }); } }
    // the little end marks of those windows go too
    return l.filter((g, i) => !gone.has(i) && !(D(g.a, g.b) < S * 0.03 && windows.some((z) => Math.min(D(g.a, z.p), D(g.b, z.p)) < z.px * 0.75)));
  }
  const ds = all.filter((p) => p.hi - p.lo > S * 0.05).map((p) => p.d).sort((a, b) => a - b), wide = ds[Math.floor(ds.length * 0.6)] ?? S * 0.012, out: Seg[] = [], use = new Set<number>();
  gauge.px = wide;
  // middle lines first: a line inside a pair is glass
  for (const p of all) for (const z of all) { if (p === z) continue; const s3 = new Set([p.i, p.j, z.i, z.j]); if (s3.size !== 3 || p.d > wide * 0.72 || z.d > wide * 0.72) continue; const mid = [p.i, p.j].find((i) => i === z.i || i === z.j)!; const o = [...s3].filter((i) => i !== mid); if (!all.some((q) => (q.i === o[0] && q.j === o[1]) || (q.i === o[1] && q.j === o[0]))) continue; if (use.has(mid) || len(mid) > S * 0.25) continue; use.add(mid); const g = l[mid]!; windows.push({ p: { x: (g.a.x + g.b.x) / 2, y: (g.a.y + g.b.y) / 2 }, px: len(mid) }); }
  for (const p of all.filter((e) => e.d < wide * 1.7).sort((a, b) => b.hi - b.lo - (a.hi - a.lo))) { if (use.has(p.i) && use.has(p.j)) continue; if ([p.i, p.j].some((i) => windows.some((z) => D(z.p, { x: (l[i]!.a.x + l[i]!.b.x) / 2, y: (l[i]!.a.y + l[i]!.b.y) / 2 }) < 0.5))) continue;
    const g = l[p.i]!, z = l[p.j]!, L = len(p.i), u = { x: (g.b.x - g.a.x) / L, y: (g.b.y - g.a.y) / L }, t = [z.a, z.b].map((e) => (e.x - g.a.x) * u.x + (e.y - g.a.y) * u.y), za = t[0]! < t[1]! ? z.a : z.b, zb = za === z.a ? z.b : z.a, o = (za.x - g.a.x) * u.y - (za.y - g.a.y) * u.x, o2 = (zb.x - g.a.x) * u.y - (zb.y - g.a.y) * u.x, h = (o + o2) / 4, n = { x: u.y, y: -u.x }, lo = Math.min(p.lo, Math.max(0, Math.min(...t))), hi = p.hi;
    out.push({ a: { x: g.a.x + u.x * lo + n.x * h, y: g.a.y + u.y * lo + n.y * h }, b: { x: g.a.x + u.x * hi + n.x * h, y: g.a.y + u.y * hi + n.y * h }, t: g.t + z.t }); use.add(p.i); use.add(p.j); }
  left.push(...l.filter((_, i) => !use.has(i)));
  return joinInLine(out, S * 0.012, S * 0.006);
}

/** Number lines that touch, or that line up end to end across a gap. */
function groups(l: Seg[], tol: number, gap: number): number[] {
  const p = l.map((_, i) => i), f = (i: number): number => (p[i] === i ? i : (p[i] = f(p[i]!)));
  for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) { const a = l[i]!, b = l[j]!; if (cross(a, b) || Math.min(onSeg(a.a, b.a, b.b).d, onSeg(a.b, b.a, b.b).d, onSeg(b.a, a.a, a.b).d, onSeg(b.b, a.a, a.b).d) < tol) { p[f(i)] = f(j); continue; }
    if (dA(ang(a), ang(b)) < 0.12) { const L = D(a.a, a.b), u = { x: (a.b.x - a.a.x) / L, y: (a.b.y - a.a.y) / L }; for (const e of [b.a, b.b]) { const t = (e.x - a.a.x) * u.x + (e.y - a.a.y) * u.y, o = Math.abs((e.x - a.a.x) * u.y - (e.y - a.a.y) * u.x), g = t < 0 ? -t : t - L; if (g > 0 && g < gap && o < tol * 0.6 && Math.min(L, D(b.a, b.b)) > tol * 1.5) p[f(i)] = f(j); } } }
  return l.map((_, i) => f(i));
}
const cross = (s: Seg, t: Seg) => { const o = (a: Pt, b: Pt, c: Pt) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)); return o(s.a, s.b, t.a) !== o(s.a, s.b, t.b) && o(t.a, t.b, s.a) !== o(t.a, t.b, s.b); };

function morph(m: Uint8Array, w: number, h: number, grow: boolean): Uint8Array {
  const o = new Uint8Array(m.length); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; const n = [m[i], x > 0 ? m[i - 1] : grow ? 0 : 1, x < w - 1 ? m[i + 1] : grow ? 0 : 1, y > 0 ? m[i - w] : grow ? 0 : 1, y < h - 1 ? m[i + w] : grow ? 0 : 1]; o[i] = grow ? (n.some(Boolean) ? 1 : 0) : n.every(Boolean) ? 1 : 0; } return o;
}
/** Distance in pixels to the nearest blank. */
function distance(m: Uint8Array, w: number, h: number): Float32Array {
  const d = new Float32Array(m.length), R = Math.SQRT2; for (let i = 0; i < d.length; i++) d[i] = m[i] ? 1e6 : 0; const g = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : d[y * w + x]!);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (d[i]) d[i] = Math.min(d[i]!, g(x - 1, y) + 1, g(x, y - 1) + 1, g(x - 1, y - 1) + R, g(x + 1, y - 1) + R); }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const i = y * w + x; if (d[i]) d[i] = Math.min(d[i]!, g(x + 1, y) + 1, g(x, y + 1) + 1, g(x + 1, y + 1) + R, g(x - 1, y + 1) + R); } return d;
}
/** Zhang-Suen thinning. */
export function thin(src: Uint8Array, w: number, h: number): Uint8Array {
  const m = src.slice(); for (let x = 0; x < w; x++) m[x] = m[(h - 1) * w + x] = 0; for (let y = 0; y < h; y++) m[y * w] = m[y * w + w - 1] = 0; let live: number[] = []; for (let i = 0; i < m.length; i++) if (m[i]) live.push(i);
  for (let ch = true; ch;) { ch = false; for (let s = 0; s < 2; s++) { const del: number[] = []; for (const i of live) { if (!m[i]) continue; const p = [m[i - w]!, m[i - w + 1]!, m[i + 1]!, m[i + w + 1]!, m[i + w]!, m[i + w - 1]!, m[i - 1]!, m[i - w - 1]!]; let b = 0, a = 0; for (let k = 0; k < 8; k++) { b += p[k]!; if (!p[k] && p[(k + 1) % 8]) a++; } if (b < 2 || b > 6 || a !== 1) continue; if (s === 0 ? p[0]! * p[2]! * p[4]! || p[2]! * p[4]! * p[6]! : p[0]! * p[2]! * p[6]! || p[0]! * p[4]! * p[6]!) continue; del.push(i); } for (const i of del) m[i] = 0; if (del.length) ch = true; } live = live.filter((i) => m[i]); }
  return m;
}
/** Follow the thinned lines from junction to junction. Little side spurs are dropped. */
function trace(m: Uint8Array, w: number, h: number, spur: number): Pt[][] {
  const nb = (i: number) => { const r: number[] = []; for (const d of [-w, 1, w, -1]) if (m[i + d]) r.push(i + d); for (const [d, a, b] of [[-w - 1, -w, -1], [-w + 1, -w, 1], [w + 1, w, 1], [w - 1, w, -1]] as const) if (m[i + d] && !m[i + a] && !m[i + b]) r.push(i + d); return r; };
  const run = () => { const done = new Set<string>(), out: number[][] = [], seen = new Uint8Array(m.length), go = (s: number, n: number) => { const k = `${s}:${n}`; if (done.has(k)) return; const p = [s, n]; let a = s, c = n; for (;;) { seen[c] = 1; const l = nb(c); if (l.length !== 2) break; const x = l[0] === a ? l[1]! : l[0]!; a = c; c = x; p.push(c); if (c === s) break; } done.add(k); done.add(`${c}:${a}`); out.push(p); };
    for (let i = 0; i < m.length; i++) if (m[i]) { const l = nb(i); if (l.length !== 2) { seen[i] = 1; for (const n of l) go(i, n); } } for (let i = 0; i < m.length; i++) if (m[i] && !seen[i]) { const l = nb(i); if (l.length === 2) { seen[i] = 1; go(i, l[0]!); } } return out; };
  let p = run(); for (const c of p) { const e0 = nb(c[0]!).length, e1 = nb(c[c.length - 1]!).length; if (c.length < spur && (e0 === 1) !== (e1 === 1)) { for (const i of e0 === 1 ? c.slice(0, -1) : c.slice(1)) m[i] = 0; } } p = run();
  return p.map((c) => c.map((i) => ({ x: i % w, y: Math.floor(i / w) })));
}
function simplify(p: Pt[], tol: number): Pt[] {
  if (p.length < 3) return p; const a = p[0]!, z = p[p.length - 1]!;
  if (D(a, z) < 3 && p.length > 20) { let f = 0, fd = -1; p.forEach((q, i) => { const d = D(q, a); if (d > fd) { fd = d; f = i; } }); const l = simplify(p.slice(0, f + 1), tol), r = simplify(p.slice(f), tol); return [...l.slice(0, -1), ...r]; }
  let k = -1, md = tol; for (let i = 1; i < p.length - 1; i++) { const d = onSeg(p[i]!, a, z).d; if (d > md) { md = d; k = i; } } if (k < 0) return [a, z]; return [...simplify(p.slice(0, k + 1), tol).slice(0, -1), ...simplify(p.slice(k), tol)];
}
