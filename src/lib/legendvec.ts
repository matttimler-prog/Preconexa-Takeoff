import type { Circle } from "./pdfgeom";
type Seg = [number, number, number, number];
import type { Rect, TBox } from "./textboxes";

type Pt = { x: number; y: number };
/** The parts of a drawn symbol, in the symbol's own frame (origin at its anchor). */
type Part = { k: "seg"; a: Pt; b: Pt; w: number } | { k: "arc"; a: Pt; b: Pt; w: number } | { k: "circ"; c: Pt; r: number; w: number } | { k: "text"; c: Pt; str: string; w: number } | { k: "wig"; c: Pt; w: number };
export type VecSymbol = { anchor: { k: "circ"; r: number } | { k: "text"; str: string } | { k: "seg" | "arc"; len: number; ang: number }; parts: Part[]; size: number; weight: number };
export type Geo = { segs: Seg[]; arcs?: Seg[]; circles: Circle[] };
export type VecHit = { x: number; y: number; score: number; weight: number };

const len = (s: Seg) => Math.hypot(s[2] - s[0], s[3] - s[1]);
const norm = (s: string) => s.replace(/\s+/g, "").toUpperCase();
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
  const segs = segs0.filter((s) => !inChain.has(s));
  const arcs = (geo.arcs ?? []).filter((s) => inside(s) && !onMask(s));
  const circs = geo.circles.filter((c) => inR(cell, c.x, c.y) && c.r < Math.min(cell.w, cell.h));
  if (!segs.length && !arcs.length && !circs.length && !tx.length) return null;
  // the arcs that make up a found circle are the circle itself
  const onCirc = (s: Seg) => circs.some((c) => Math.abs(Math.hypot(s[0] - c.x, s[1] - c.y) - c.r) < 0.15 * c.r + 0.3 && Math.abs(Math.hypot(s[2] - c.x, s[3] - c.y) - c.r) < 0.15 * c.r + 0.3);
  const arcs2 = arcs.filter((s) => !onCirc(s));
  const big = [...circs].sort((a, b) => b.r - a.r)[0];
  let o: Pt, ang = 0, anchor: VecSymbol["anchor"];
  if (big) { o = { x: big.x, y: big.y }; anchor = { k: "circ", r: big.r }; }
  else if (tx.length && !segs.some((s) => len(s) > 2.5 * Math.max(...tx.map((t) => Math.min(t.w, t.h))))) {
    const t = [...tx].sort((a, b) => b.w * b.h - a.w * a.h)[0]!; o = { x: t.x + t.w / 2, y: t.y + t.h / 2 }; anchor = { k: "text", str: norm(t.str) };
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
  return { anchor, parts, size: Math.max(size, 2), weight: parts.reduce((a, p) => a + p.w, 0) };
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
    t0 = Math.max(t0, 0); t1 = Math.min(t1, L); if (t1 > t0) iv.push([t0, t1]);
  }
  iv.sort((p, q) => p[0] - q[0]); let tot = 0, end = -Infinity;
  for (const [s0, s1] of iv) { if (s1 <= end) continue; tot += s1 - Math.max(s0, end); end = s1; }
  return tot / L;
}

/**
 * Finds every copy of a legend symbol on a sheet's vectors, turned to any angle and mirrored, at the legend's own size.
 * A copy counts when its anchor and at least `min` of the symbol's drawing (by length) are on the sheet, with every letter of the symbol there too.
 */
export function findVecSymbol(sym: VecSymbol, geo: Geo, texts: TBox[], opt: { min?: number; skip?: Rect[] } = {}): VecHit[] {
  const min = opt.min ?? 0.85, tol = Math.max(0.6, 0.06 * sym.size);
  const segGrid = gridOf(geo.segs, 8), arcs = geo.arcs ?? [], arcGrid = gridOf(arcs, 8);
  const tnorm = texts.map((t) => ({ c: { x: t.x + t.w / 2, y: t.y + t.h / 2 }, s: norm(t.str), h: Math.min(t.w, t.h) }));
  const lineParts = sym.parts.filter((p) => p.k === "seg" || p.k === "arc") as Extract<Part, { k: "seg" | "arc" }>[];
  const lead = [...lineParts].sort((a, b) => b.w - a.w)[0];
  const score = (o: Pt, ang: number, mir: number): number => {
    const c = Math.cos(ang), s = Math.sin(ang), T = (p: Pt): Pt => ({ x: o.x + c * p.x - s * p.y * mir, y: o.y + s * p.x + c * p.y * mir });
    let got = 0;
    for (const p of sym.parts) {
      if (p.k === "seg" || p.k === "arc") {
        const a = T(p.a), b = T(p.b), m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const ss = p.k === "seg" ? geo.segs : arcs, near = (p.k === "seg" ? segGrid : arcGrid)(m.x, m.y, p.w / 2 + tol);
        got += p.w * Math.min(1, covered(a, b, ss, near, tol) / 0.9);
      } else if (p.k === "circ") {
        const q = T(p.c); if (geo.circles.some((k) => Math.abs(k.x - q.x) < tol && Math.abs(k.y - q.y) < tol && Math.abs(k.r - p.r) < 0.12 * p.r + 0.2)) got += p.w;
      } else if (p.k === "wig") {
        const q = T(p.c); let n = 0;
        for (const i of segGrid(q.x, q.y, 3)) { const z = geo.segs[i]!; if (len(z) < 1.8 && Math.hypot((z[0] + z[2]) / 2 - q.x, (z[1] + z[3]) / 2 - q.y) < 3) n++; }
        if (n >= 2) got += p.w;
      } else {
        const q = T(p.c), r = Math.max(2 * tol, 0.5 * Math.hypot(p.c.x, p.c.y));
        if (tnorm.some((t) => t.s === p.str && Math.hypot(t.c.x - q.x, t.c.y - q.y) < r)) got += p.w; else return 0;
      }
    }
    return got / sym.weight;
  };
  // where to try: each anchor on the sheet, at each angle that lines the symbol's longest line up with a sheet line beside it
  const tries: { o: Pt; angs: number[] }[] = [];
  const turns = (o: Pt): number[] => {
    if (!lead) return [0, Math.PI / 2, Math.PI, -Math.PI / 2];
    const la = Math.atan2(lead.b.y - lead.a.y, lead.b.x - lead.a.x), ld = Math.hypot((lead.a.x + lead.b.x) / 2, (lead.a.y + lead.b.y) / 2);
    const ss = lead.k === "seg" ? geo.segs : arcs, out: number[] = [];
    for (const i of (lead.k === "seg" ? segGrid : arcGrid)(o.x, o.y, ld + lead.w)) { const q = ss[i]!, ql = len(q); if (Math.abs(ql - lead.w) > 0.15 * lead.w + tol && ql < lead.w) continue; const qa = Math.atan2(q[3] - q[1], q[2] - q[0]); out.push(qa - la, qa - la + Math.PI); }
    return out.length ? out : [];
  };
  const A = sym.anchor;
  if (A.k === "circ") { for (const k of geo.circles) if (Math.abs(k.r - A.r) < 0.12 * A.r + 0.2) tries.push({ o: { x: k.x, y: k.y }, angs: turns(k) }); }
  else if (A.k === "text") { for (const t of tnorm) if (t.s === A.str) tries.push({ o: t.c, angs: turns(t.c) }); }
  else {
    const ss = A.k === "seg" ? geo.segs : arcs;
    for (const q of ss) { const ql = len(q); if (Math.abs(ql - A.len) > 0.08 * A.len + 0.3) continue; const qa = Math.atan2(q[3] - q[1], q[2] - q[0]); tries.push({ o: { x: (q[0] + q[2]) / 2, y: (q[1] + q[3]) / 2 }, angs: [qa - A.ang, qa - A.ang + Math.PI] }); }
  }
  const hits: VecHit[] = [];
  for (const t of tries) {
    if (opt.skip?.some((r) => inR(r, t.o.x, t.o.y))) continue;
    let best = 0;
    for (const a of t.angs.length ? t.angs : [0]) for (const mir of [1, -1]) { best = Math.max(best, score(t.o, a, mir)); if (best >= 0.999) break; }
    if (best >= min) hits.push({ x: t.o.x, y: t.o.y, score: best, weight: best * sym.weight });
  }
  // one hit per copy
  hits.sort((a, b) => b.score - a.score);
  const keep: VecHit[] = [];
  for (const h of hits) if (!keep.some((k) => Math.hypot(k.x - h.x, k.y - h.y) < 0.5 * sym.size)) keep.push(h);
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
    if (kept.some((q) => Math.hypot(q.h.x - e.h.x, q.h.y - e.h.y) < Math.max(r, 0.6 * Math.min(sizes.get(q.k) ?? 4, 8)))) continue;
    kept.push(e);
  }
  const out = new Map<K, VecHit[]>([...found.keys()].map((k) => [k, []]));
  for (const e of kept) out.get(e.k)!.push(e.h);
  return out;
}
