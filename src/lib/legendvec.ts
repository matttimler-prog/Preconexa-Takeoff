import type { Circle } from "./pdfgeom";
type Seg = [number, number, number, number];
import type { Rect, TBox } from "./textboxes";

type Pt = { x: number; y: number };
/** The parts of a drawn symbol, in the symbol's own frame (origin at its anchor). */
type Part = { k: "seg"; a: Pt; b: Pt; w: number } | { k: "arc"; a: Pt; b: Pt; w: number } | { k: "circ"; c: Pt; r: number; w: number } | { k: "text"; c: Pt; str: string; w: number } | { k: "wig"; c: Pt; w: number };
export type VecSymbol = { anchor: { k: "circ"; r: number } | { k: "text"; str: string; h?: number } | { k: "seg" | "arc"; len: number; ang: number }; parts: Part[]; size: number; weight: number; box?: { x0: number; y0: number; x1: number; y1: number }; ink?: number; inkN?: number };
export type Geo = { segs: Seg[]; arcs?: Seg[]; circles: Circle[]; fills?: Pt[][] };
export type VecHit = { x: number; y: number; score: number; weight: number };

const len = (s: Seg) => Math.hypot(s[2] - s[0], s[3] - s[1]);
const norm = (s: string) => s.replace(/\s+/g, "").toUpperCase();

const polyCache = new WeakMap<Seg[], Circle[]>();
/**
 * Circles drawn as a closed ring of short straight lines (some CAD exports flatten every circle this way, and not always with the same
 * number of sides on the legend as on the plan). Every corner about the same distance from the middle.
 */
export function polyCircles(segs: Seg[]): Circle[] {
  const hit = polyCache.get(segs); if (hit) return hit;
  const key = (x: number, y: number) => `${Math.round(x * 20)},${Math.round(y * 20)}`;
  const parent = new Map<string, string>(), find = (k: string): string => { let r = k; while (parent.get(r)! !== r) r = parent.get(r)!; parent.set(k, r); return r; };
  const deg = new Map<string, number>(), pts = new Map<string, Pt>(), short: [string, string][] = [];
  for (const s of segs) {
    const l = len(s); if (l < 0.2 || l > 6) continue;
    const a = key(s[0], s[1]), b = key(s[2], s[3]); if (a === b) continue;
    for (const [k, x, y] of [[a, s[0], s[1]], [b, s[2], s[3]]] as [string, number, number][]) { if (!parent.has(k)) { parent.set(k, k); pts.set(k, { x, y }); } deg.set(k, (deg.get(k) ?? 0) + 1); }
    short.push([a, b]); const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb);
  }
  const groups = new Map<string, string[]>();
  for (const k of parent.keys()) { const r = find(k), g = groups.get(r); if (g) g.push(k); else groups.set(r, [k]); }
  const out: Circle[] = [];
  for (const g of groups.values()) {
    if (g.length < 8 || g.length > 72 || g.some((k) => deg.get(k) !== 2)) continue;
    const ps = g.map((k) => pts.get(k)!), c = { x: ps.reduce((a, p) => a + p.x, 0) / ps.length, y: ps.reduce((a, p) => a + p.y, 0) / ps.length };
    const ds = ps.map((p) => Math.hypot(p.x - c.x, p.y - c.y)), r = ds.reduce((a, b) => a + b, 0) / ds.length;
    if (r >= 1.2 && r <= 40 && Math.max(...ds) - Math.min(...ds) <= 0.12 * r) out.push({ ...c, r });
  }
  polyCache.set(segs, out);
  return out;
}
const circlesOf = (geo: Geo): Circle[] => [...geo.circles, ...polyCircles(geo.segs)];
const inR = (r: Rect, x: number, y: number, pad = 0) => x >= r.x - pad && x <= r.x + r.w + pad && y >= r.y - pad && y <= r.y + r.h + pad;

/**
 * Reads the symbol drawn in one legend cell from the sheet's vectors: lines, curves, circles and the letters set in it.
 * Table borders (a line nearly as long as the cell) and the white masks behind letters are left out. Returns null when the cell holds no drawing.
 */
export function symbolFromCell(cell: Rect, geo: Geo, texts: TBox[]): VecSymbol | null {
  const tx = texts.filter((t) => inR(cell, t.x + t.w / 2, t.y + t.h / 2) && t.str.trim());
  const onMask = (s: Seg) => tx.some((t) => { const p = Math.max(2, 0.4 * Math.min(t.w, t.h)); return inR(t, s[0], s[1], p) && inR(t, s[2], s[3], p); });
  const isRule = (s: Seg) => (Math.abs(s[2] - s[0]) >= 0.9 * cell.w && Math.abs(s[3] - s[1]) < 0.5) || (Math.abs(s[3] - s[1]) >= 0.9 * cell.h && Math.abs(s[2] - s[0]) < 0.5);
  const inside = (s: Seg) => inR(cell, s[0], s[1], 0.5) && inR(cell, s[2], s[3], 0.5) && len(s) > 0.3;
  const segs0 = geo.segs.filter((s) => inside(s) && !isRule(s) && !onMask(s));
  // a wavy stroke drawn as a run of tiny lines (a furniture feed's flex tail): its shape varies from copy to copy, so it is kept as one mark
  const tiny = segs0.filter((s) => len(s) < 1.8), chains = chainsOf(tiny).filter((c) => c.length >= 4), inChain = new Set(chains.flat());
  const arcs = (geo.arcs ?? []).filter((s) => inside(s) && !onMask(s));
  const circs = circlesOf(geo).filter((c) => inR(cell, c.x, c.y) && c.r < Math.min(cell.w, cell.h));
  // the arcs (or short sides) that make up a found circle are the circle itself
  const onCirc = (s: Seg) => circs.some((c) => Math.abs(Math.hypot(s[0] - c.x, s[1] - c.y) - c.r) < 0.15 * c.r + 0.3 && Math.abs(Math.hypot(s[2] - c.x, s[3] - c.y) - c.r) < 0.15 * c.r + 0.3);
  // a polygon circle's sides are short (a line across the circle is not one of them)
  const onPoly = (s: Seg) => onCirc(s) && circs.some((c) => len(s) < 0.9 * c.r && Math.abs(Math.hypot(s[0] - c.x, s[1] - c.y) - c.r) < 0.15 * c.r + 0.3);
  const segs = segs0.filter((s) => !inChain.has(s) && !onPoly(s));
  if (!segs.length && !arcs.length && !circs.length && !tx.length) return null;
  const arcs2 = arcs.filter((s) => !onCirc(s));
  const big = [...circs].sort((a, b) => b.r - a.r)[0];
  let o: Pt, ang = 0, anchor: VecSymbol["anchor"];
  if (big) { o = { x: big.x, y: big.y }; anchor = { k: "circ", r: big.r }; }
  else if (tx.length && !segs.some((s) => len(s) > 2.5 * Math.max(...tx.map((t) => Math.min(t.w, t.h))))) {
    const t = [...tx].sort((a, b) => b.w * b.h - a.w * a.h)[0]!; o = { x: t.x + t.w / 2, y: t.y + t.h / 2 }; anchor = { k: "text", str: norm(t.str), h: Math.min(t.w, t.h) };
  } else {
    const all = [...segs.map((s) => ({ s, k: "seg" as const })), ...arcs2.map((s) => ({ s, k: "arc" as const }))].sort((a, b) => len(b.s) - len(a.s));
    const top = all[0]; if (!top) return null;
    const s = top.s; o = { x: (s[0] + s[2]) / 2, y: (s[1] + s[3]) / 2 }; ang = Math.atan2(s[3] - s[1], s[2] - s[0]);
    anchor = { k: top.k, len: len(s), ang };
  }
  const rel = (x: number, y: number): Pt => ({ x: x - o.x, y: y - o.y });
  const parts: Part[] = [
    ...segs.map((s): Part => ({ k: "seg", a: rel(s[0], s[1]), b: rel(s[2], s[3]), w: len(s) })),
    ...arcs2.map((s): Part => ({ k: "arc", a: rel(s[0], s[1]), b: rel(s[2], s[3]), w: len(s) })),
    ...circs.map((c): Part => ({ k: "circ", c: rel(c.x, c.y), r: c.r, w: 2 * Math.PI * c.r * 0.6 })),
    ...tx.map((t): Part => ({ k: "text", c: rel(t.x + t.w / 2, t.y + t.h / 2), str: norm(t.str), w: 6 })),
    ...chains.map((c): Part => { const ends = [c[0]!, c[c.length - 1]!].flatMap((q) => [{ x: q[0], y: q[1] }, { x: q[2], y: q[3] }]); const e = ends.sort((a, b) => Math.hypot(a.x - o.x, a.y - o.y) - Math.hypot(b.x - o.x, b.y - o.y))[0]!; return { k: "wig", c: rel(e.x, e.y), w: 6 }; }),
  ];
  let size = 0;
  for (const p of parts) if (p.k !== "wig") for (const q of p.k === "seg" || p.k === "arc" ? [p.a, p.b] : [p.c]) size = Math.max(size, Math.hypot(q.x, q.y) + (p.k === "circ" ? p.r : 0));
  // the box round the drawing (letters only when there is nothing else), so a plain duplex and one marked D sit at the same spot
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }, drawn = parts.some((p) => p.k !== "wig" && p.k !== "text");
  for (const p of parts) if (p.k !== "wig" && (!drawn || p.k !== "text")) for (const [q, r] of p.k === "seg" || p.k === "arc" ? [[p.a, 0], [p.b, 0]] as [Pt, number][] : [[p.c, p.k === "circ" ? p.r : 0]] as [Pt, number][]) {
    box.x0 = Math.min(box.x0, q.x - r); box.y0 = Math.min(box.y0, q.y - r); box.x1 = Math.max(box.x1, q.x + r); box.y1 = Math.max(box.y1, q.y + r);
  }
  const bx = box.x0 <= box.x1 ? box : undefined;
  // how much line the legend draws well inside its own outline (a floor box square is empty inside; a duplex has its two bars)
  const inks = bx ? segs0.map((s) => { const p = rel(s[0], s[1]), q = rel(s[2], s[3]); return clipLen(p.x, p.y, q.x, q.y, bx); }) : [];
  const ink = bx ? inks.reduce((a, v) => a + v, 0) : undefined, inkN = inks.filter((v) => v > 0.5).length;
  return { anchor, parts, size: Math.max(size, 2), weight: parts.reduce((a, p) => a + p.w, 0), box: bx, ink, inkN };
}

/** Length of a line inside a box shrunk by a fifth on every side. */
function clipLen(x0: number, y0: number, x1: number, y1: number, b: { x0: number; y0: number; x1: number; y1: number }): number {
  const ix = 0.2 * (b.x1 - b.x0), iy = 0.2 * (b.y1 - b.y0), L = [b.x0 + ix, b.y0 + iy, b.x1 - ix, b.y1 - iy];
  if (L[2]! <= L[0]! || L[3]! <= L[1]!) return 0;
  let t0 = 0, t1 = 1; const dx = x1 - x0, dy = y1 - y0;
  for (const [p, q] of [[-dx, x0 - L[0]!], [dx, L[2]! - x0], [-dy, y0 - L[1]!], [dy, L[3]! - y0]] as [number, number][]) {
    if (Math.abs(p) < 1e-12) { if (q < 0) return 0; continue; }
    const r = q / p; if (p < 0) { if (r > t1) return 0; if (r > t0) t0 = r; } else { if (r < t0) return 0; if (r < t1) t1 = r; }
  }
  return (t1 - t0) * Math.hypot(dx, dy);
}

/** Runs of lines joined end to end. */
function chainsOf(segs: Seg[]): Seg[][] {
  const left = new Set(segs), out: Seg[][] = [], touch = (a: Seg, b: Seg) => [[a[0], a[1]], [a[2], a[3]]].some(([x, y]) => [[b[0], b[1]], [b[2], b[3]]].some(([u, v]) => Math.abs(x! - u!) + Math.abs(y! - v!) < 0.05));
  for (const s0 of segs) {
    if (!left.has(s0)) continue; left.delete(s0); const c = [s0];
    for (let grew = true; grew;) { grew = false; for (const s of left) if (c.some((q) => touch(q, s))) { c.push(s); left.delete(s); grew = true; } }
    out.push(c);
  }
  return out;
}

const gridCache = new WeakMap<Seg[], ReturnType<typeof gridOf>>();
/** One grid per sheet, shared by every symbol looked for on it. */
function gridCached(segs: Seg[]) { let g = gridCache.get(segs); if (!g) { g = gridOf(segs, 8); gridCache.set(segs, g); } return g; }

/** A coarse grid of the sheet's lines, so the lines near a point can be found quickly. */
function gridOf(segs: Seg[], cs: number) {
  const g = new Map<number, number[]>();
  const key = (x: number, y: number) => Math.floor(x / cs) * 100003 + Math.floor(y / cs);
  segs.forEach((s, i) => {
    const n = Math.max(1, Math.ceil(len(s) / cs)), seen = new Set<number>();
    for (let k = 0; k <= n; k++) { const kk = key(s[0] + ((s[2] - s[0]) * k) / n, s[1] + ((s[3] - s[1]) * k) / n); if (seen.has(kk)) continue; seen.add(kk); const a = g.get(kk); if (a) a.push(i); else g.set(kk, [i]); }
  });
  return (x: number, y: number, r: number) => {
    const out = new Set<number>();
    for (let gx = Math.floor((x - r) / cs); gx <= Math.floor((x + r) / cs); gx++) for (let gy = Math.floor((y - r) / cs); gy <= Math.floor((y + r) / cs); gy++) for (const i of g.get(gx * 100003 + gy) ?? []) out.add(i);
    return [...out];
  };
}

/** How much of a line (a to b) is drawn on the sheet: collinear sheet lines within tol, their overlap along it. */
function covered(a: Pt, b: Pt, segs: Seg[], near: number[], tol: number): number {
  const L = Math.hypot(b.x - a.x, b.y - a.y); if (L < 1e-6) return 0;
  const ux = (b.x - a.x) / L, uy = (b.y - a.y) / L, iv: [number, number][] = [];
  for (const i of near) {
    const s = segs[i]!, sl = len(s); if (sl < 1e-6) continue;
    if (Math.abs(((s[2] - s[0]) * uy - (s[3] - s[1]) * ux) / sl) > 0.1) continue; // not parallel
    const d0 = (s[0] - a.x) * -uy + (s[1] - a.y) * ux, d1 = (s[2] - a.x) * -uy + (s[3] - a.y) * ux;
    if (Math.abs(d0) > tol || Math.abs(d1) > tol) continue;
    let t0 = (s[0] - a.x) * ux + (s[1] - a.y) * uy, t1 = (s[2] - a.x) * ux + (s[3] - a.y) * uy; if (t0 > t1) [t0, t1] = [t1, t0];
    // a sheet line running well past both ends belongs to something bigger (a tag box, a wall), not to this symbol
    const over = Math.max(0.6 * L, 3 * tol); if (-t0 > over && t1 - L > over) continue;
    t0 = Math.max(t0, 0); t1 = Math.min(t1, L); if (t1 > t0) iv.push([t0, t1]);
  }
  iv.sort((p, q) => p[0] - q[0]); let tot = 0, end = -Infinity;
  for (const [s0, s1] of iv) { if (s1 <= end) continue; tot += s1 - Math.max(s0, end); end = s1; }
  return tot / L;
}

/**
 * Finds every copy of a legend symbol on a sheet's vectors, turned to any angle, mirrored, and drawn a little bigger or smaller than on the legend
 * (CAD legends are often drawn at their own scale). A copy counts when its anchor and at least `min` of the symbol's drawing (by length) are on
 * the sheet, with every letter of the symbol there too. The copies of one symbol on a sheet share one size, so hits at stray sizes are dropped.
 */
export function findVecSymbol(sym: VecSymbol, geo: Geo, texts: TBox[], opt: { min?: number; skip?: Rect[]; scales?: [number, number] } = {}): VecHit[] {
  const min = opt.min ?? 0.85, [kLo, kHi] = opt.scales ?? [0.6, 1.6];
  const arcs = geo.arcs ?? [], segGrid = gridCached(geo.segs), arcGrid = gridCached(arcs), cs = circlesOf(geo);
  const tnorm = texts.map((t) => ({ c: { x: t.x + t.w / 2, y: t.y + t.h / 2 }, s: norm(t.str), h: Math.min(t.w, t.h) }));
  const lineParts = sym.parts.filter((p) => p.k === "seg" || p.k === "arc") as Extract<Part, { k: "seg" | "arc" }>[];
  const lead = [...lineParts].sort((a, b) => b.w - a.w)[0];
  // how far the drawing (not its letters) reaches from the anchor
  const loose = sym.parts.some((p) => p.k !== "text" && p.k !== "wig");
  let inner = 0;
  for (const p of sym.parts) if (p.k === "seg" || p.k === "arc") inner = Math.max(inner, Math.hypot(p.a.x, p.a.y), Math.hypot(p.b.x, p.b.y)); else if (p.k === "circ") inner = Math.max(inner, Math.hypot(p.c.x, p.c.y) + p.r);
  // heaviest parts first, so a copy that is not there is given up on early
  const parts = [...sym.parts].sort((a, b) => b.w - a.w), slack = (1 - min) * sym.weight + 1e-9;
  const score = (o: Pt, ang: number, mir: number, k: number): number => {
    const c = Math.cos(ang) * k, s = Math.sin(ang) * k, T = (p: Pt): Pt => ({ x: o.x + c * p.x - s * p.y * mir, y: o.y + s * p.x + c * p.y * mir });
    const tol = Math.max(0.6, 0.06 * sym.size * k);
    let got = 0, lost = 0;
    for (const p of parts) {
      // stop as soon as too much of the drawing is missing for this to count
      if (lost > slack) return got / sym.weight;
      if (p.k === "seg" || p.k === "arc") {
        const a = T(p.a), b = T(p.b), m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const ss = p.k === "seg" ? geo.segs : arcs, near = (p.k === "seg" ? segGrid : arcGrid)(m.x, m.y, (p.w * k) / 2 + tol);
        const g = p.w * Math.min(1, covered(a, b, ss, near, tol) / 0.9); got += g; lost += p.w - g;
      } else if (p.k === "circ") {
        const q = T(p.c), r = p.r * k; if (cs.some((z) => Math.abs(z.x - q.x) < tol && Math.abs(z.y - q.y) < tol && Math.abs(z.r - r) < 0.12 * r + 0.2)) got += p.w; else lost += p.w;
      } else if (p.k === "wig") {
        const q = T(p.c); let n = 0;
        for (const i of segGrid(q.x, q.y, 3 * k)) { const z = geo.segs[i]!; if (len(z) < 1.8 * k && Math.hypot((z[0] + z[2]) / 2 - q.x, (z[1] + z[3]) / 2 - q.y) < 3 * k) n++; }
        if (n >= 2) got += p.w; else lost += p.w;
      } else {
        // a letter set inside the drawing keeps its place; one set beside it (the D of a dedicated outlet) is put wherever there is room on the plan
        const q = T(p.c), d = k * Math.hypot(p.c.x, p.c.y), r = Math.max(2 * tol, 0.5 * d);
        const ok = loose && d > 0.6 * k * inner ? tnorm.some((t) => t.s === p.str && Math.hypot(t.c.x - o.x, t.c.y - o.y) < 1.3 * d + 2 * tol) : tnorm.some((t) => t.s === p.str && Math.hypot(t.c.x - q.x, t.c.y - q.y) < r);
        if (ok) got += p.w; else return 0;
      }
    }
    return got / sym.weight;
  };
  // where to try: each anchor on the sheet (which also gives the size), at each angle that lines the symbol's longest line up with a sheet line beside it
  // a turn is [angle, mirror]: a mirrored copy turns its lines the other way, so it needs its own angle
  const tries: { o: Pt; k: number; angs: [number, number][] }[] = [];
  const all4 = [0, Math.PI / 2, Math.PI, -Math.PI / 2].flatMap((a): [number, number][] => [[a, 1], [a, -1]]);
  const both = (qa: number, la: number): [number, number][] => [[qa - la, 1], [qa - la + Math.PI, 1], [qa + la, -1], [qa + la + Math.PI, -1]];
  const turns = (o: Pt, k: number): [number, number][] => {
    if (!lead) return all4;
    const la = Math.atan2(lead.b.y - lead.a.y, lead.b.x - lead.a.x), ld = Math.hypot((lead.a.x + lead.b.x) / 2, (lead.a.y + lead.b.y) / 2) * k, lw = lead.w * k;
    const tol = Math.max(0.6, 0.06 * sym.size * k), ss = lead.k === "seg" ? geo.segs : arcs, out: [number, number][] = [];
    for (const i of (lead.k === "seg" ? segGrid : arcGrid)(o.x, o.y, ld + lw)) { const q = ss[i]!, ql = len(q); if (Math.abs(ql - lw) > 0.15 * lw + tol && ql < lw) continue; const qa = Math.atan2(q[3] - q[1], q[2] - q[0]); out.push(...both(qa, la)); }
    return out;
  };
  const okK = (k: number) => k >= kLo && k <= kHi;
  const A = sym.anchor;
  if (A.k === "circ") { for (const z of cs) { const k = z.r / A.r; if (okK(k)) tries.push({ o: { x: z.x, y: z.y }, k, angs: turns(z, k) }); } }
  else if (A.k === "text") { for (const t of tnorm) if (t.s === A.str) { const k = A.h ? Math.min(kHi, Math.max(kLo, t.h / A.h)) : 1; tries.push({ o: t.c, k, angs: turns(t.c, k) }); } }
  else {
    const ss = A.k === "seg" ? geo.segs : arcs;
    for (const q of ss) { const ql = len(q), k = ql / A.len; if (!okK(k)) continue; const qa = Math.atan2(q[3] - q[1], q[2] - q[0]); tries.push({ o: { x: (q[0] + q[2]) / 2, y: (q[1] + q[3]) / 2 }, k, angs: both(qa, A.ang) }); }
  }
  const hits: (VecHit & { k: number })[] = [], b = sym.box;
  for (const t of tries) {
    if (opt.skip?.some((r) => inR(r, t.o.x, t.o.y))) continue;
    let best = 0, ba = 0, bm = 1;
    for (const [a, mir] of t.angs.length ? t.angs : ([[0, 1], [0, -1]] as [number, number][])) { const v = score(t.o, a, mir, t.k); if (v > best) { best = v; ba = a; bm = mir; } if (best >= 0.999) break; }
    if (best < min) continue;
    const c = Math.cos(ba), sn = Math.sin(ba);
    // letters set inside the copy that the legend symbol does not have (a tag box "8A" is not an empty floor box square)
    if (b && b.x1 - b.x0 > 1 && b.y1 - b.y0 > 1) {
      const ix = 0.15 * (b.x1 - b.x0), iy = 0.15 * (b.y1 - b.y0);
      const foreign = tnorm.some((q) => {
        if (q.h > 2.5 * sym.size * t.k) return false;
        const dx = (q.c.x - t.o.x) / t.k, dy = (q.c.y - t.o.y) / t.k, u = c * dx + sn * dy, v = (-sn * dx + c * dy) * bm;
        if (u < b.x0 + ix || u > b.x1 - ix || v < b.y0 + iy || v > b.y1 - iy) return false;
        return !sym.parts.some((p) => p.k === "text" && p.str === q.s);
      });
      if (foreign) continue;
    }
    // a shape of plain lines with more lines running through its inside on the sheet than on the legend (the rungs of a louver are not a floor box) is something else
    if (b && sym.ink !== undefined && sym.inkN !== undefined && sym.parts.every((p) => p.k === "seg" || p.k === "arc")) {
      let ink = 0, n = 0; const R = sym.size * t.k * 1.5;
      for (const i of segGrid(t.o.x, t.o.y, R)) {
        const z = geo.segs[i]!, f = (x: number, y: number) => { const dx = (x - t.o.x) / t.k, dy = (y - t.o.y) / t.k; return [c * dx + sn * dy, (-sn * dx + c * dy) * bm] as const; };
        const [u0, v0] = f(z[0], z[1]), [u1, v1] = f(z[2], z[3]), l = clipLen(u0, v0, u1, v1, b); ink += l; if (l > 0.5) n++;
      }
      // one stray line through it (a leader, a dimension) is fine; a run of them is a different drawing
      if (n - sym.inkN! >= 3 && ink > sym.ink + 1.2 * sym.size) continue;
    }
    // where the copy is: the middle of the symbol's drawing, so every way of anchoring one copy lands on the same spot
    const mx = (b ? (b.x0 + b.x1) / 2 : 0) * t.k, my = (b ? (b.y0 + b.y1) / 2 : 0) * t.k;
    // weight: the drawing a copy explains, less a charge for the parts it is missing (a bigger symbol only partly there loses to a whole smaller one)
    hits.push({ x: t.o.x + c * mx - sn * my * bm, y: t.o.y + sn * mx + c * my * bm, score: best, weight: sym.weight * (3 * best - 2), k: t.k });
  }
  // one size per sheet: the size most of the drawing is found at
  const bins = new Map<number, number>();
  for (const h of hits) { const i = Math.round(Math.log(h.k) / 0.04); for (const j of [i - 1, i, i + 1]) bins.set(j, (bins.get(j) ?? 0) + h.score * (j === i ? 1 : 0.5)); }
  const top = [...bins.entries()].sort((p, q) => q[1] - p[1])[0], kMode = top ? Math.exp(top[0] * 0.04) : 1;
  const sized = hits.filter((h) => Math.abs(Math.log(h.k / kMode)) < 0.09);
  // one hit per copy
  sized.sort((p, q) => q.score - p.score);
  const keep: VecHit[] = [];
  for (const h of sized) if (!keep.some((z) => Math.hypot(z.x - h.x, z.y - h.y) < 0.5 * sym.size * kMode)) keep.push({ x: h.x, y: h.y, score: h.score, weight: h.weight });
  return keep;
}

/**
 * Where two legend symbols are found at the same spot (a duplex inside a quadplex, a plain duplex under a dedicated one marked D),
 * the spot goes to the symbol that explains more of the drawing there.
 */
export function settleOverlaps<K>(found: Map<K, VecHit[]>, sizes: Map<K, number>): Map<K, VecHit[]> {
  const all: { k: K; h: VecHit }[] = [];
  for (const [k, hs] of found) for (const h of hs) all.push({ k, h });
  all.sort((a, b) => b.h.weight - a.h.weight || b.h.score - a.h.score);
  const kept: { k: K; h: VecHit }[] = [];
  for (const e of all) {
    const r = 0.6 * Math.min(sizes.get(e.k) ?? 4, 8);
    // a lone letter (S) beside a small symbol that is drawn with that letter off to one side (S3) is part of it
    if (kept.some((q) => { const z = sizes.get(q.k) ?? 4; return Math.hypot(q.h.x - e.h.x, q.h.y - e.h.y) < Math.max(r, q.k !== e.k && z <= 24 && (sizes.get(e.k) ?? 4) < 4 ? z : 0.6 * Math.min(z, 8)); })) continue;
    kept.push(e);
  }
  const out = new Map<K, VecHit[]>([...found.keys()].map((k) => [k, []]));
  for (const e of kept) out.get(e.k)!.push(e.h);
  return out;
}
