/** More drafting edits: stretch, array, break, join, chamfer, boundaries for hatching, blocks, and other shapes. */
import { normalOf, type P3, type Shell, add, deg, dist, eid, insPt, len, lerp, mul, norm, onArc, polar, shapes, sub, sweep, xform, type Arc, type Block, type Draft, type Ent, type Ins, type Line, type PLine, type Pt } from "./model";
import { crossings, fillet, prims } from "./edit";
import { insideLoops } from "./hatch";

/** Whether every face is still flat. */
const flatFaces = (s: Shell) => s.faces.every((f) => { const n = normalOf(s, f), o = s.pts[f[0]![0]!]!; return f.every((l) => l.every((i) => { const p = s.pts[i]!; return Math.abs((p[0] - o[0]) * n[0] + (p[1] - o[1]) * n[1] + (p[2] - o[2]) * n[2]) < 1e-4; })); });
const copyOf = (e: Ent): Ent => ({ ...e, id: eid() });
/** Moves the corners inside the window and leaves the rest where they are. Whole objects inside it simply move. */
export function stretch(e: Ent, a: Pt, b: Pt, d: Pt): Ent {
  const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y), inn = (p: Pt) => p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1, m = (p: Pt) => (inn(p) ? add(p, d) : p), whole = (p: Pt) => (inn(p) ? xform(e, { k: "move", d }) : e);
  switch (e.t) {
    case "line": return { ...e, a: m(e.a), b: m(e.b) }; case "pline": return { ...e, pts: e.pts.map(m) }; case "leader": return { ...e, pts: e.pts.map(m) }; case "hatch": return { ...e, loops: e.loops.map((l) => l.map(m)) }; case "dim": return { ...e, a: m(e.a), b: m(e.b), at: m(e.at) }; case "circle": return whole(e.c);
    case "arc": { const p = polar(e.c, e.r, e.a0), q = polar(e.c, e.r, e.a1), ip = inn(p), iq = inn(q); if (ip && iq) return xform(e, { k: "move", d }); if (!ip && !iq) return e; const mid = polar(e.c, e.r, e.a0 + sweep(e) / 2), P = m(p), Q = m(q), s0 = dist(lerp(p, q, 0.5), mid) * (sweep(e) > 180 ? 1 : 1), ch = sub(Q, P), L = len(ch); if (L < 1e-9 || s0 < 1e-9) return e; const r = (L * L) / 8 / s0 + s0 / 2, n = { x: ch.y / L, y: -ch.x / L }, c = add(lerp(P, Q, 0.5), mul(n, s0 - r)); return { ...e, c, r, a0: norm(deg(c, P)), a1: norm(deg(c, Q)) }; }
    case "solid": { const m2 = (p: P3): P3 => { const w = m({ x: p[0], y: p[1] }); return [w.x, w.y, p[2]]; }, P = e.faces.length ? e.pts : (e.wire ?? []).flat(); if (!P.some((p) => inn({ x: p[0], y: p[1] }))) return e; const n: Ent = { ...e, pts: e.pts.map(m2), ...(e.wire ? { wire: e.wire.map((l) => l.map(m2)) } : {}) }; return flatFaces(n) ? n : e; } // a pull that would twist a face is left alone
    default: return whole(e.at);
  }
}
/** Rows and columns. The first is the original, so only the copies come back. */
export const arrayRect = (list: Ent[], rows: number, cols: number, dx: number, dy: number): Ent[] => { const out: Ent[] = []; for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (r || c) for (const e of list) out.push(copyOf(xform(e, { k: "move", d: { x: c * dx, y: r * dy } }))); return out; };
/** Copies around a point. A full circle leaves no copy on top of the original. */
export function arrayPolar(list: Ent[], c: Pt, count: number, fill: number, turn: boolean, base: Pt): Ent[] { const step = Math.abs(Math.abs(fill) - 360) < 1e-9 ? fill / count : fill / Math.max(1, count - 1), out: Ent[] = []; for (let i = 1; i < count; i++) for (const e of list) { const q = polar(c, dist(c, base), deg(c, base) + i * step); out.push(copyOf(turn ? xform(e, { k: "rotate", c, deg: i * step }) : xform(e, { k: "move", d: sub(q, base) }))); } return out; }

/** Takes out what lies between two points, or splits it when they are the same point. */
export function breakAt(e: Ent, p: Pt, q: Pt): Ent[] | null {
  const mk = (x: object) => ({ ...e, ...x, id: eid() }) as Ent;
  if (e.t === "line") { const d = sub(e.b, e.a), L2 = d.x * d.x + d.y * d.y; if (!L2) return null; const u = (z: Pt) => Math.max(0, Math.min(1, ((z.x - e.a.x) * d.x + (z.y - e.a.y) * d.y) / L2)), s = [u(p), u(q)].sort((x, y) => x - y) as [number, number]; const out = [...(s[0] > 1e-9 ? [mk({ b: lerp(e.a, e.b, s[0]) })] : []), ...(s[1] < 1 - 1e-9 ? [mk({ a: lerp(e.a, e.b, s[1]) })] : [])]; return out.length === 1 && s[0] === s[1] ? null : out; }
  if (e.t === "circle") { const a = norm(deg(e.c, p)), b = norm(deg(e.c, q)); return Math.abs(a - b) < 1e-6 ? null : [{ id: eid(), layer: e.layer, ...(e.lt !== undefined ? { lt: e.lt } : {}), t: "arc", c: e.c, r: e.r, a0: b, a1: a }]; } // AutoCAD takes out counter-clockwise from the first point
  if (e.t === "arc") { const S = sweep(e), w = (z: Pt) => { const v = norm(deg(e.c, z) - e.a0); return v <= S ? v : v - S < 360 - v ? S : 0; }, s = [w(p), w(q)].sort((x, y) => x - y) as [number, number]; const out = [...(s[0] > 1e-7 ? [mk({ a1: norm(e.a0 + s[0]) })] : []), ...(s[1] < S - 1e-7 ? [mk({ a0: norm(e.a0 + s[1]) })] : [])]; return out.length === 1 && s[0] === s[1] ? null : out; }
  if (e.t === "pline") {
    const o = e.closed ? [...e.pts, e.pts[0]!] : e.pts, N = o.length - 1, pos = (z: Pt) => { let b = { d: Infinity, t: 0 }; for (let i = 0; i < N; i++) { const s = sub(o[i + 1]!, o[i]!), l = s.x * s.x + s.y * s.y, u = l ? Math.max(0, Math.min(1, ((z.x - o[i]!.x) * s.x + (z.y - o[i]!.y) * s.y) / l)) : 0, d = dist(z, lerp(o[i]!, o[i + 1]!, u)); if (d < b.d - 1e-9) b = { d, t: i + u }; } return b.t; };
    const pt = (t: number) => { const i = Math.min(N - 1, Math.floor(t)); return lerp(o[i]!, o[i + 1]!, t - i); }, cut = (a: number, b: number) => { const l = [pt(a)]; for (let i = Math.floor(a + 1e-9) + 1; i < b - 1e-9; i++) l.push(o[i]!); l.push(pt(b)); return l; }, A = pos(p), B = pos(q), s = Math.min(A, B), t = Math.max(A, B);
    if (e.closed) return [mk({ closed: false, pts: t === s ? [...cut(s, N), ...(s > 0 ? cut(0, s).slice(1) : [])] : [...cut(t, N), ...(s > 0 ? cut(0, s).slice(1) : [])] })].filter((x) => x.t === "pline" && x.pts.length > 1);
    const out = [...(s > 1e-9 ? [mk({ pts: cut(0, s) })] : []), ...(t < N - 1e-9 ? [mk({ pts: cut(t, N) })] : [])]; return out.length === 1 && s === t ? null : out;
  }
  return null;
}
/** Joins touching lines and polylines end to end, and arcs of one circle. Lines in a row become one line. Null when nothing touches. */
export function join(list: Ent[]): Ent[] | null {
  const T = 1e-4, same = (a: Pt, b: Pt) => dist(a, b) < T, arcs = list.filter((e): e is Arc => e.t === "arc"), rest = list.filter((e): e is Line | PLine => e.t === "line" || (e.t === "pline" && !e.closed)), other = list.filter((e) => e.t !== "arc" && e.t !== "line" && !(e.t === "pline" && !e.closed)), out: Ent[] = []; let did = false;
  const pool = [...arcs]; while (pool.length) { let a = pool.shift()!, go = true, full = false; while (go && !full) { go = false; for (let i = 0; i < pool.length; i++) { const b = pool[i]!; if (dist(a.c, b.c) > T || Math.abs(a.r - b.r) > T) continue; const near = (x: number, y: number) => Math.min(norm(x - y), norm(y - x)) * a.r * 0.01745 < T || onArc(a, y); if (near(a.a1, b.a0) || near(a.a0, b.a1)) { const s = norm(b.a0 - a.a0) < sweep(a) + 1e-3 ? a.a0 : b.a0, S = Math.max(norm(a.a0 - s) + sweep(a), norm(b.a0 - s) + sweep(b)); pool.splice(i, 1); did = go = true; if (S >= 360 - 1e-3) { out.push({ id: eid(), layer: a.layer, t: "circle", c: a.c, r: a.r }); full = true; } else a = { ...a, a0: s, a1: norm(s + S) }; break; } } } if (!full) out.push(a); }
  const chains = rest.map((e) => ({ e: e as Ent, pts: e.t === "line" ? [e.a, e.b] : [...e.pts], closed: false, n: 1 })); let go = true;
  while (go) { go = false; for (let i = 0; i < chains.length && !go; i++) for (let j = i + 1; j < chains.length && !go; j++) { const a = chains[i]!, b = chains[j]!, a0 = a.pts[0]!, a1 = a.pts[a.pts.length - 1]!, b0 = b.pts[0]!, b1 = b.pts[b.pts.length - 1]!; const pts = same(a1, b0) ? [...a.pts, ...b.pts.slice(1)] : same(a1, b1) ? [...a.pts, ...[...b.pts].reverse().slice(1)] : same(a0, b1) ? [...b.pts, ...a.pts.slice(1)] : same(a0, b0) ? [...[...b.pts].reverse(), ...a.pts.slice(1)] : null; if (pts) { a.pts = pts; a.n += b.n; chains.splice(j, 1); did = go = true; } } }
  // two lines on one line with a gap between them close up, as in AutoCAD
  go = true; while (go) { go = false; for (let i = 0; i < chains.length && !go; i++) for (let j = i + 1; j < chains.length && !go; j++) { const a = chains[i]!, b = chains[j]!; if (a.pts.length !== 2 || b.pts.length !== 2) continue; const u = sub(a.pts[1]!, a.pts[0]!), L = len(u), off = (p: Pt) => Math.abs((p.x - a.pts[0]!.x) * u.y - (p.y - a.pts[0]!.y) * u.x) / L; if (L < T || off(b.pts[0]!) > T || off(b.pts[1]!) > T) continue; const k = (p: Pt) => ((p.x - a.pts[0]!.x) * u.x + (p.y - a.pts[0]!.y) * u.y) / L, all = [...a.pts, ...b.pts].sort((p, q) => k(p) - k(q)); a.pts = [all[0]!, all[3]!]; a.n += b.n; chains.splice(j, 1); did = go = true; } }
  if (!did) return null;
  for (const c of chains) { if (c.n === 1) { out.push(c.e); continue; } const closed = c.pts.length > 3 && same(c.pts[0]!, c.pts[c.pts.length - 1]!), p = closed ? c.pts.slice(0, -1) : c.pts, flat = p.filter((q, i) => { const a = p[i - 1] ?? (closed ? p[p.length - 1] : undefined), b = p[i + 1] ?? (closed ? p[0] : undefined); if (!a || !b) return true; const u = sub(q, a), v = sub(b, q); return Math.abs(u.x * v.y - u.y * v.x) > 1e-7 * (len(u) * len(v)) || u.x * v.x + u.y * v.y < 0; }); const { layer, lt } = c.e, base = { id: eid(), layer, ...(lt !== undefined ? { lt } : {}) }; out.push(!closed && flat.length === 2 ? { ...base, t: "line", a: flat[0]!, b: flat[1]! } : { ...base, t: "pline", pts: flat, closed }); }
  return [...out, ...other];
}
/** Cuts the corner between two lines, d1 back along the first and d2 along the second. */
export function chamfer(m: Ent, pm: Pt, k: Ent, pk: Pt, d1: number, d2: number): { lines: [Line, Line]; cut: Draft | null } | null {
  const sq = fillet(m, pm, k, pk, 0); if (!sq) return null; const [a, b] = sq.lines, X = [a.a, a.b].find((p) => dist(p, b.a) < 1e-6 || dist(p, b.b) < 1e-6); if (!X) return null; if (!(d1 > 0) && !(d2 > 0)) return { lines: [a, b], cut: null };
  const back = (l: Line, d: number): { l: Line; p: Pt } | null => { const st = dist(l.a, X) < 1e-6, far = st ? l.b : l.a, L = dist(far, X); if (d >= L) return null; const p = lerp(X, far, d / L); return { p, l: st ? { ...l, a: p } : { ...l, b: p } }; }, A = back(a, d1), B = back(b, d2); return A && B ? { lines: [A.l, B.l], cut: { t: "line", a: A.p, b: B.p } } : null;
}
export const polygon = (c: Pt, p: Pt, n: number): Draft => { const r = dist(c, p), a = deg(c, p); return { t: "pline", closed: true, pts: Array.from({ length: n }, (_, i) => polar(c, r, a + (360 * i) / n)) }; };
export const ellipse = (c: Pt, p: Pt, r2: number): Draft => { const r = dist(c, p), a = deg(c, p); return { t: "pline", closed: true, pts: Array.from({ length: 72 }, (_, i) => { const t = (i * Math.PI) / 36; return add(c, polar({ x: 0, y: 0 }, Math.hypot(r * Math.cos(t), r2 * Math.sin(t)), a + (Math.atan2(r2 * Math.sin(t), r * Math.cos(t)) * 180) / Math.PI)); }) }; };

/** The closed shape an object makes by itself, for hatching. */
export function loopOf(e: Ent): Pt[] | null { if (e.t === "pline") return e.closed || (e.pts.length > 3 && dist(e.pts[0]!, e.pts[e.pts.length - 1]!) < 1e-4) ? e.pts : null; if (e.t === "circle") return Array.from({ length: 96 }, (_, i) => polar(e.c, e.r, i * 3.75)); return null; }
const area = (l: Pt[]) => l.reduce((s, p, i) => { const q = l[(i + 1) % l.length]!; return s + p.x * q.y - q.x * p.y; }, 0) / 2;
/** The space around a point, walled in by whatever is drawn, with anything standing inside it left out. Null when it isn't closed. */
export function boundary(ents: Ent[], p: Pt): Pt[][] | null {
  const src = ents.filter((e) => ["line", "pline", "circle", "arc"].includes(e.t)); if (src.length > 6000) return null;
  // cut everything into short pieces between crossings, then walk the tightest way round
  const key = (q: Pt) => `${Math.round(q.x * 500)},${Math.round(q.y * 500)}`, nodes = new Map<string, { p: Pt; out: Map<string, number> }>(), node = (q: Pt) => { const x = Math.round(q.x * 500), y = Math.round(q.y * 500); for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) { const k = `${x + i},${y + j}`; if (nodes.has(k)) return k; } nodes.set(key(q), { p: q, out: new Map() }); return key(q); }, edge = (a: Pt, b: Pt) => { const s = node(a), t = node(b); if (s === t) return; const A = nodes.get(s)!, B = nodes.get(t)!; A.out.set(t, deg(A.p, B.p)); B.out.set(s, deg(B.p, A.p)); };
  for (const e of src) { const X = crossings(e, src); for (const q of prims(e)) { if (q.k === "seg") { const d = sub(q.b, q.a), L2 = d.x * d.x + d.y * d.y; if (!L2) continue; const us = [0, 1, ...X.filter((x) => { const u = ((x.x - q.a.x) * d.x + (x.y - q.a.y) * d.y) / L2; return u > 0 && u < 1 && dist(x, lerp(q.a, q.b, u)) < 1e-3; }).map((x) => ((x.x - q.a.x) * d.x + (x.y - q.a.y) * d.y) / L2)].sort((a, b) => a - b); us.slice(1).forEach((u, i) => edge(lerp(q.a, q.b, us[i]!), lerp(q.a, q.b, u))); } else { const S = sweep(q), n = Math.max(8, Math.ceil(S / 3.75)), as = [...Array.from({ length: n + 1 }, (_, i) => (S * i) / n), ...X.map((x) => norm(deg(q.c, x) - q.a0)).filter((v) => v < S)].sort((a, b) => a - b); as.slice(1).forEach((v, i) => edge(polar(q.c, q.r, q.a0 + as[i]!), polar(q.c, q.r, q.a0 + v))); } } }
  // lines that end in the open can't be part of a wall
  let go = true; while (go) { go = false; for (const [k, n] of nodes) if (n.out.size === 1) { const [o] = n.out.keys(); nodes.get(o!)!.out.delete(k); n.out.clear(); go = true; } }
  const seen = new Set<string>(), faces: Pt[][] = [];
  for (const [k, n] of nodes) for (const t of n.out.keys()) { if (seen.has(`${k}>${t}`)) continue; const l: Pt[] = []; let a = k, b = t; for (let i = 0; i < 40000; i++) { const id = `${a}>${b}`; if (seen.has(id)) break; seen.add(id); l.push(nodes.get(a)!.p); const B = nodes.get(b)!, inn = B.out.get(a)!; let best = "", bt = Infinity; for (const [c, v] of B.out) { const turn = c === a ? 360 : norm(inn - v); if (turn < bt && turn > 0) { bt = turn; best = c; } } a = b; b = best; if (!b) break; } if (l.length > 2) faces.push(l); }
  const holds = faces.filter((l) => area(l) > 1e-6 && insideLoops([l], p)).sort((a, b) => area(a) - area(b))[0]; if (!holds) return null;
  const on = new Set(holds.map(key)), isl = faces.filter((l) => area(l) < -1e-6 && !l.some((q) => on.has(key(q))) && insideLoops([holds], l[0]!)), top = isl.filter((l) => !isl.some((m) => m !== l && insideLoops([m], l[0]!)));
  return [holds, ...top];
}

/** A block around a base point, so it lands by that point when placed. */
export const makeBlock = (name: string, list: Ent[], base: Pt): Block => ({ name, ents: list.map((e) => ({ ...xform(e, { k: "move", d: { x: -base.x, y: -base.y } }), id: eid() })) });
export const holdsBlock = (e: Ent, b: Block): boolean => e.t === "ins" && (e.b === b || e.b.ents.some((q) => holdsBlock(q, b)));
/** Swaps one block for another everywhere, inside other blocks too. */
export function swapBlock(list: Ent[], from: Block, to: Block): Ent[] { const done = new Map<Block, Block>([[from, to]]), one = (e: Ent): Ent => { if (e.t !== "ins" || !holdsBlock(e, from)) return e; let b = done.get(e.b); if (!b) { b = { ...e.b, ents: e.b.ents.map(one) }; done.set(e.b, b); } return { ...e, b }; }; return list.map(one); }
/** Back to separate objects. Pieces on layer 0 take the layer the block was on. */
export function explodeIns(e: Ins, fmt: (n: number) => string): Ent[] {
  const own = (q: Ent): Ent => ({ ...q, id: eid(), layer: q.layer === "0" ? e.layer : q.layer }) as Ent, k = Math.abs(e.sx);
  if (Math.abs(k - Math.abs(e.sy)) < 1e-9 * k) { const O = { x: 0, y: 0 }, half = e.sx < 0 && e.sy < 0, flipX = e.sx < 0 && !half, flipY = e.sy < 0 && !half; return e.b.ents.map((q) => { let z = xform(q, { k: "scale", c: O, f: k }); if (flipX) z = xform(z, { k: "mirror", a: O, b: { x: 0, y: 1 } }); if (flipY) z = xform(z, { k: "mirror", a: O, b: { x: 1, y: 0 } }); z = xform(z, { k: "rotate", c: O, deg: e.rot + (half ? 180 : 0) }); return own(xform(z, { k: "move", d: e.at })); }); }
  return shapes(e, fmt).flatMap((s) => pieces(s, s.on ?? e.layer));
}
/** A drawn shape as plain objects. */
export function pieces(s: ReturnType<typeof shapes>[number], layer: string): Ent[] {
  const b = { layer, ...(s.lt !== undefined ? { lt: s.lt } : {}) };
  switch (s.k) {
    case "circle": return [{ ...b, id: eid(), t: "circle", c: s.c, r: s.r }]; case "arc": return [{ ...b, id: eid(), t: "arc", c: s.c, r: s.r, a0: s.a0, a1: s.a1 }]; case "fill": return [{ ...b, id: eid(), t: "hatch", loops: s.loops, pat: "SOLID", sc: 1, ang: 0 }];
    case "text": return [{ ...b, id: eid(), t: "text", s: s.s, h: s.h, rot: s.rot, at: s.mid ? polar(polar(s.at, (s.s.length * s.h * 0.62) / 2, s.rot + 180), s.h / 2, s.rot - 90) : s.at }];
    case "path": { const q = s.closed ? [...s.pts, s.pts[0]!] : s.pts; return q.slice(1).map((p, i) => ({ ...b, id: eid(), t: "line" as const, a: q[i]!, b: p })); }
  }
}
export { insPt };
