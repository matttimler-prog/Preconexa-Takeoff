/** Drafting edits: where things cross, trim, extend, offset, fillet, picking and object snaps. */
import { add, boxOf, deg, dist, eid, len, lerp, mul, norm, onArc, polar, shapes, sub, sweep, dimParts, type Arc, type Box, type Circle, type Ent, type Line, type PLine, type Pt } from "./model";

type Prim = { k: "seg"; a: Pt; b: Pt } | { k: "arc"; c: Pt; r: number; a0: number; a1: number };
const full = { a0: 0, a1: 360 };
/** The lines and arcs an entity is made of, for crossing and snapping. */
export function prims(e: Ent): Prim[] {
  switch (e.t) {
    case "line": return [{ k: "seg", a: e.a, b: e.b }];
    case "pline": { const q = e.closed ? [...e.pts, e.pts[0]!] : e.pts; return q.slice(1).map((b, i) => ({ k: "seg", a: q[i]!, b })); }
    case "circle": return [{ k: "arc", c: e.c, r: e.r, ...full }];
    case "arc": return [{ k: "arc", c: e.c, r: e.r, a0: e.a0, a1: e.a1 }];
    case "sym": return shapes(e, String).flatMap((s): Prim[] => s.k === "circle" ? [{ k: "arc", c: s.c, r: s.r, ...full }] : s.k === "path" ? (s.closed ? [...s.pts, s.pts[0]!] : s.pts).slice(1).map((b, i) => ({ k: "seg", a: s.pts[i]!, b })) : []);
    case "solid": return shapes(e, String).flatMap((s): Prim[] => (s.k === "path" ? s.pts.slice(1).map((b, i) => ({ k: "seg", a: s.pts[i]!, b })) : []));
    default: return [];
  }
}
const T = 1e-9;
/** Where two pieces meet. `reachA` lets the first run on past its ends, for extend. */
export function meet(p: Prim, q: Prim, reachA = false): Pt[] {
  if (p.k === "seg" && q.k === "seg") { const r = sub(p.b, p.a), s = sub(q.b, q.a), d = r.x * s.y - r.y * s.x; if (Math.abs(d) < T * (len(r) * len(s) + 1)) return []; const w = sub(q.a, p.a), u = (w.x * s.y - w.y * s.x) / d, v = (w.x * r.y - w.y * r.x) / d; return (reachA || (u > -1e-7 && u < 1 + 1e-7)) && v > -1e-7 && v < 1 + 1e-7 ? [lerp(p.a, p.b, u)] : []; }
  if (p.k === "seg" && q.k === "arc") { const d = sub(p.b, p.a), f = sub(p.a, q.c), A = d.x * d.x + d.y * d.y, B = 2 * (f.x * d.x + f.y * d.y), C = f.x * f.x + f.y * f.y - q.r * q.r; let D = B * B - 4 * A * C; if (A < T || D < -1e-7 * A) return []; D = Math.sqrt(Math.max(0, D)); const us = D < 1e-7 ? [-B / (2 * A)] : [(-B - D) / (2 * A), (-B + D) / (2 * A)]; return us.filter((u) => reachA || (u > -1e-7 && u < 1 + 1e-7)).map((u) => lerp(p.a, p.b, u)).filter((x) => onArc(q, deg(q.c, x), 1e-5)); }
  if (p.k === "arc" && q.k === "seg") return meet(q, p).filter(() => true);
  if (p.k === "arc" && q.k === "arc") { const d = dist(p.c, q.c); if (d < T || d > p.r + q.r + 1e-7 || d < Math.abs(p.r - q.r) - 1e-7) return []; const a = (p.r * p.r - q.r * q.r + d * d) / (2 * d), h = Math.sqrt(Math.max(0, p.r * p.r - a * a)), m = lerp(p.c, q.c, a / d), nx = -(q.c.y - p.c.y) / d, ny = (q.c.x - p.c.x) / d; const out = h < 1e-7 ? [m] : [{ x: m.x + nx * h, y: m.y + ny * h }, { x: m.x - nx * h, y: m.y - ny * h }]; return out.filter((x) => onArc(p, deg(p.c, x), 1e-5) && onArc(q, deg(q.c, x), 1e-5)); }
  return [];
}
const overlap = (a: Box, b: Box, t = 1e-6) => a.x0 <= b.x1 + t && b.x0 <= a.x1 + t && a.y0 <= b.y1 + t && b.y0 <= a.y1 + t;
export const crossings = (e: Ent, others: Ent[]): Pt[] => { const b = boxOf(e), P = prims(e); return others.filter((o) => o.id !== e.id && overlap(b, boxOf(o))).flatMap((o) => prims(o).flatMap((q) => P.flatMap((p) => meet(p, q)))); };

/** Nearest point on a segment and how far along it is. */
const near = (p: Pt, a: Pt, b: Pt) => { const d = sub(b, a), L = d.x * d.x + d.y * d.y, u = L ? Math.max(0, Math.min(1, ((p.x - a.x) * d.x + (p.y - a.y) * d.y) / L)) : 0, q = lerp(a, b, u); return { q, u, d: dist(p, q) }; };
export function distTo(e: Ent, p: Pt): number {
  if (e.t === "text") { const b = boxOf(e); return p.x >= b.x0 && p.x <= b.x1 && p.y >= b.y0 && p.y <= b.y1 ? 0 : Math.hypot(Math.max(b.x0 - p.x, 0, p.x - b.x1), Math.max(b.y0 - p.y, 0, p.y - b.y1)); }
  if (e.t === "sym") return Math.max(0, dist(p, e.at) - e.r);
  if (e.t === "dim") { const d = dimParts(e); return Math.min(near(p, d.p, d.q).d, near(p, e.a, d.p).d, near(p, e.b, d.q).d); }
  return Math.min(...prims(e).map((q) => (q.k === "seg" ? near(p, q.a, q.b).d : onArc(q, deg(q.c, p)) ? Math.abs(dist(p, q.c) - q.r) : Math.min(dist(p, polar(q.c, q.r, q.a0)), dist(p, polar(q.c, q.r, q.a1))))));
}
export function pick(ents: Ent[], p: Pt, tol: number): Ent | null { let best: Ent | null = null, bd = tol; for (const e of ents) { const b = boxOf(e); if (p.x < b.x0 - tol || p.x > b.x1 + tol || p.y < b.y0 - tol || p.y > b.y1 + tol) continue; const d = distTo(e, p); if (d <= bd) { bd = d; best = e; } } return best; }
/** Left to right takes only what is fully inside; right to left takes anything it touches. */
export function pickBox(ents: Ent[], a: Pt, b: Pt): Ent[] {
  const B = { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) }, inside = (q: Box) => q.x0 >= B.x0 && q.x1 <= B.x1 && q.y0 >= B.y0 && q.y1 <= B.y1; if (b.x >= a.x) return ents.filter((e) => inside(boxOf(e)));
  const c = [{ x: B.x0, y: B.y0 }, { x: B.x1, y: B.y0 }, { x: B.x1, y: B.y1 }, { x: B.x0, y: B.y1 }], sides = c.map((p, i): Prim => ({ k: "seg", a: p, b: c[(i + 1) % 4]! })); return ents.filter((e) => inside(boxOf(e)) || (overlap(boxOf(e), B) && (e.t === "text" || e.t === "dim" || prims(e).some((p) => sides.some((s) => meet(p, s).length > 0)))));
}

/** Cuts away the piece of `e` under the click, back to whatever crosses it on each side. Null when nothing crosses it. */
export function trim(e: Ent, at: Pt, others: Ent[]): Ent[] | null {
  const X = crossings(e, others), keep = <Q extends Ent>(q: Omit<Q, "id">) => ({ ...q, id: eid() }) as unknown as Ent;
  if (e.t === "line") {
    const L = dist(e.a, e.b), us = X.map((x) => near(x, e.a, e.b).u).filter((u) => u > 1e-6 && u < 1 - 1e-6), u = near(at, e.a, e.b).u, lo = Math.max(0, ...us.filter((v) => v <= u)), hi = Math.min(1, ...us.filter((v) => v > u)); if (lo === 0 && hi === 1) return null;
    return [...(lo * L > 1e-6 ? [keep<Line>({ ...e, b: lerp(e.a, e.b, lo) })] : []), ...((1 - hi) * L > 1e-6 ? [keep<Line>({ ...e, a: lerp(e.a, e.b, hi) })] : [])];
  }
  if (e.t === "circle") {
    const as = [...new Set(X.map((x) => Math.round(norm(deg(e.c, x)) * 1e6) / 1e6))].sort((a, b) => a - b); if (as.length < 2) return null; const u = norm(deg(e.c, at)), hi = as.find((a) => a > u) ?? as[0]!, lo = [...as].reverse().find((a) => a <= u) ?? as[as.length - 1]!;
    return [{ id: eid(), layer: e.layer, t: "arc", c: e.c, r: e.r, a0: hi, a1: lo }];
  }
  if (e.t === "arc") {
    const S = sweep(e), w = (x: Pt) => norm(deg(e.c, x) - e.a0), vs = X.map(w).filter((v) => v > 1e-5 && v < S - 1e-5), u = Math.min(S, w(at)), lo = Math.max(0, ...vs.filter((v) => v <= u)), hi = Math.min(S, ...vs.filter((v) => v > u)); if (lo === 0 && hi === S) return null;
    return [...(lo > 0 ? [keep<Arc>({ ...e, a1: norm(e.a0 + lo) })] : []), ...(hi < S ? [keep<Arc>({ ...e, a0: norm(e.a0 + hi) })] : [])];
  }
  if (e.t === "pline") {
    const q = e.closed ? [...e.pts, e.pts[0]!] : e.pts, N = q.length - 1, pos = (x: Pt) => { let b = { d: Infinity, t: 0 }; for (let i = 0; i < N; i++) { const r = near(x, q[i]!, q[i + 1]!); if (r.d < b.d - 1e-9) b = { d: r.d, t: i + r.u }; } return b.t; }, pt = (t: number) => { const i = Math.min(N - 1, Math.floor(t)); return lerp(q[i]!, q[i + 1]!, t - i); };
    const cut = (a: number, b: number) => { const o = [pt(a)]; for (let i = Math.floor(a + 1e-9) + 1; i < b - 1e-9; i++) o.push(q[i]!); o.push(pt(b)); return o; }, long = (p: Pt[]) => p.slice(1).reduce((s, z, i) => s + dist(p[i]!, z), 0) > 1e-6;
    const ts = X.map(pos), u = pos(at);
    if (e.closed) { const s = [...new Set(ts.map((t) => Math.round((t % N) * 1e7) / 1e7))].sort((a, b) => a - b); if (s.length < 2) return null; const hi = s.find((t) => t > u), lo = [...s].reverse().find((t) => t <= u); if (hi !== undefined && lo !== undefined) return [keep<PLine>({ ...e, closed: false, pts: [...cut(hi, N), ...cut(0, lo).slice(1)] })]; return [keep<PLine>({ ...e, closed: false, pts: cut(s[0]!, s[s.length - 1]!) })]; }
    const v = ts.filter((t) => t > 1e-6 && t < N - 1e-6), lo = Math.max(0, ...v.filter((t) => t <= u)), hi = Math.min(N, ...v.filter((t) => t > u)); if (lo === 0 && hi === N) return null;
    return [...(lo > 0 ? [cut(0, lo)] : []), ...(hi < N ? [cut(hi, N)] : [])].filter(long).map((pts) => keep<PLine>({ ...e, pts }));
  }
  return null;
}
/** Runs the end nearest the click on to the next thing in its way. */
export function extend(e: Ent, at: Pt, others: Ent[]): Ent | null {
  const reach = (from: Pt, end: Pt): Pt | null => { const p: Prim = { k: "seg", a: from, b: end }, L = dist(from, end); let best: Pt | null = null, bd = Infinity; for (const o of others) if (o.id !== e.id) for (const q of prims(o)) for (const x of meet(p, q, true)) { const f = ((x.x - from.x) * (end.x - from.x) + (x.y - from.y) * (end.y - from.y)) / L; if (f > L + 1e-6 && f < bd) { bd = f; best = x; } } return best; };
  if (e.t === "line") { const nearA = dist(at, e.a) < dist(at, e.b), x = nearA ? reach(e.b, e.a) : reach(e.a, e.b); return x ? (nearA ? { ...e, a: x } : { ...e, b: x }) : null; }
  if (e.t === "pline" && !e.closed) { const n = e.pts.length, start = dist(at, e.pts[0]!) < dist(at, e.pts[n - 1]!), x = start ? reach(e.pts[1]!, e.pts[0]!) : reach(e.pts[n - 2]!, e.pts[n - 1]!); return x ? { ...e, pts: start ? [x, ...e.pts.slice(1)] : [...e.pts.slice(0, -1), x] } : null; }
  return null;
}
const lineMeet = (a: Pt, b: Pt, c: Pt, d: Pt): Pt | null => { const r = sub(b, a), s = sub(d, c), k = r.x * s.y - r.y * s.x; if (Math.abs(k) < 1e-9 * (len(r) * len(s) + 1)) return null; const w = sub(c, a); return lerp(a, b, (w.x * s.y - w.y * s.x) / k); };
/** A parallel copy at a distance, on the side clicked. */
export function offset(e: Ent, by: number, side: Pt): Ent | null {
  if (!(by > 0)) return null;
  if (e.t === "circle" || e.t === "arc") { const r = dist(side, e.c) > e.r ? e.r + by : e.r - by; return r > 1e-6 ? ({ ...e, id: eid(), r } as Circle | Arc) : null; }
  if (e.t !== "line" && e.t !== "pline") return null;
  const pts = e.t === "line" ? [e.a, e.b] : e.pts, closed = e.t === "pline" && e.closed, q = closed ? [...pts, pts[0]!] : pts, segs = q.slice(1).map((b, i) => ({ a: q[i]!, b })).filter((s) => dist(s.a, s.b) > 1e-9); if (!segs.length) return null;
  const c = segs.reduce((m, s) => { const d = near(side, s.a, s.b).d; return d < m.d ? { d, s } : m; }, { d: Infinity, s: segs[0]! }).s, left = (c.b.x - c.a.x) * (side.y - c.a.y) - (c.b.y - c.a.y) * (side.x - c.a.x) > 0 ? 1 : -1;
  const off = segs.map((s) => { const u = sub(s.b, s.a), L = len(u), o = { x: (-u.y / L) * by * left, y: (u.x / L) * by * left }; return { a: add(s.a, o), b: add(s.b, o) }; });
  if (e.t === "line") return { ...e, id: eid(), a: off[0]!.a, b: off[0]!.b };
  const j = (m: (typeof off)[number], k: (typeof off)[number]) => lineMeet(m.a, m.b, k.a, k.b) ?? m.b, out = closed ? off.map((s, i) => j(off[(i + off.length - 1) % off.length]!, s)) : [off[0]!.a, ...off.slice(1).map((s, i) => j(off[i]!, s)), off[off.length - 1]!.b];
  // an inside copy that has turned itself over is too far in
  if (segs.length === out.length - (closed ? 0 : 1)) { const o2 = closed ? [...out, out[0]!] : out; if (segs.some((s, i) => { const u = sub(s.b, s.a), v = sub(o2[i + 1]!, o2[i]!); return u.x * v.x + u.y * v.y < -1e-9; })) return null; }
  return { ...e, id: eid(), pts: out };
}
/** Joins two lines with a round of radius r, or a square corner when r is 0. Keeps the parts that were clicked. */
export function fillet(m: Ent, pm: Pt, k: Ent, pk: Pt, r: number): { lines: [Line, Line]; arc: Omit<Arc, "layer"> | null } | null {
  if (m.t !== "line" || k.t !== "line" || m.id === k.id) return null; const X = lineMeet(m.a, m.b, k.a, k.b); if (!X) return null;
  const far = (l: Line, p: Pt) => { const u = sub(near(p, l.a, l.b).q, X), s = Math.abs(u.x) + Math.abs(u.y) > 1e-9 ? u : sub(dist(l.a, X) > dist(l.b, X) ? l.a : l.b, X), d = (q: Pt) => (q.x - X.x) * s.x + (q.y - X.y) * s.y; return d(l.a) > d(l.b) ? "a" : "b"; }, fm = far(m, pm), fk = far(k, pk), um = sub(m[fm], X), uk = sub(k[fk], X), Lm = len(um), Lk = len(uk); if (Lm < 1e-9 || Lk < 1e-9) return null;
  const set = (l: Line, f: "a" | "b", p: Pt): Line => (f === "a" ? { ...l, b: p } : { ...l, a: p }); if (!(r > 0)) return { lines: [set(m, fm, X), set(k, fk, X)], arc: null };
  const half = Math.acos(Math.max(-1, Math.min(1, (um.x * uk.x + um.y * uk.y) / (Lm * Lk)))) / 2, t = r / Math.tan(half); if (!(t <= Lm + 1e-9 && t <= Lk + 1e-9)) return null;
  const p = add(X, mul(um, t / Lm)), q = add(X, mul(uk, t / Lk)), bis = add(mul(um, 1 / Lm), mul(uk, 1 / Lk)), c = add(X, mul(bis, r / Math.sin(half) / len(bis))), a = norm(deg(c, p)), b = norm(deg(c, q)), ccw = norm(b - a) <= 180;
  return { lines: [set(m, fm, p), set(k, fk, q)], arc: { id: eid(), t: "arc", c, r, a0: ccw ? a : b, a1: ccw ? b : a } };
}

export type SnapKind = "end" | "mid" | "center" | "cross" | "quad" | "perp" | "near";
export const SNAP_LABEL: Record<SnapKind, string> = { end: "End", mid: "Middle", center: "Center", cross: "Crossing", quad: "Quarter point", perp: "Square to", near: "On line" };
/** The best point to grab near the cursor. Ends and crossings win over middles, and those over a plain point on the line. */
export function snapAt(ents: Ent[], p: Pt, tol: number, from?: Pt | null): { p: Pt; kind: SnapKind } | null {
  const close = ents.filter((e) => { const b = boxOf(e); return p.x >= b.x0 - tol && p.x <= b.x1 + tol && p.y >= b.y0 - tol && p.y <= b.y1 + tol; }).slice(0, 60), out: { p: Pt; kind: SnapKind; s: number }[] = [], put = (q: Pt, kind: SnapKind, bias: number) => { const d = dist(p, q); if (d <= tol) out.push({ p: q, kind, s: d + bias * tol }); };
  const P: { e: Ent; q: Prim }[] = [];
  for (const e of close) {
    if (e.t === "sym") put(e.at, "center", 0.05); if (e.t === "text") put(e.at, "end", 0.3); if (e.t === "dim") { put(e.a, "end", 0.1); put(e.b, "end", 0.1); }
    for (const q of prims(e)) {
      if (e.t !== "sym") P.push({ e, q });
      if (q.k === "seg") { if (e.t !== "sym") { put(q.a, "end", 0); put(q.b, "end", 0); put(lerp(q.a, q.b, 0.5), "mid", 0.15); } const nr = near(p, q.a, q.b); if (from && dist(q.a, q.b) > 1e-9) { const u = sub(q.b, q.a), k = ((from.x - q.a.x) * u.x + (from.y - q.a.y) * u.y) / (u.x * u.x + u.y * u.y); if (k >= 0 && k <= 1) { const f = lerp(q.a, q.b, k); if (dist(f, from) > 1e-6) put(f, "perp", 0.2); } } if (e.t !== "sym") put(nr.q, "near", 1); }
      else if (e.t !== "sym") { put(q.c, "center", 0.1); if (sweep(q) < 360) { put(polar(q.c, q.r, q.a0), "end", 0); put(polar(q.c, q.r, q.a1), "end", 0); } for (const a of [0, 90, 180, 270]) if (onArc(q, a)) put(polar(q.c, q.r, a), "quad", 0.2); const a = deg(q.c, p); if (onArc(q, a)) put(polar(q.c, q.r, a), "near", 1); }
    }
  }
  // the center of a circle can be grabbed from its edge
  for (const e of close) if ((e.t === "circle" || e.t === "arc") && Math.abs(dist(p, e.c) - e.r) > tol && dist(p, e.c) <= tol * 1.5) out.push({ p: e.c, kind: "center", s: dist(p, e.c) });
  for (let i = 0; i < Math.min(P.length, 80); i++) for (let j = i + 1; j < Math.min(P.length, 80); j++) if (P[i]!.e.id !== P[j]!.e.id) for (const x of meet(P[i]!.q, P[j]!.q)) put(x, "cross", 0.02);
  out.sort((a, b) => a.s - b.s); return out[0] ? { p: out[0].p, kind: out[0].kind } : null;
}
