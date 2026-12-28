/** Real solids: flat faces that close up. Makes them, joins, cuts and overlaps them, and writes or reads the text form CAD files keep them in. Inches, z up. */
import type { Pt } from "../measure";

export type P3 = [number, number, number];
/** Each face is its outer loop, counter-clockwise seen from outside, then any holes the other way round. */
export type Shell = { pts: P3[]; faces: number[][][] };
const EPS = 1e-6, sub = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a: P3, b: P3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len = (a: P3) => Math.hypot(...a), unit = (a: P3): P3 => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
/** The way a loop faces, times twice its area. */
const areaOf = (l: P3[]): P3 => { const o = l[0]!; let n: P3 = [0, 0, 0]; for (let i = 1; i + 1 < l.length; i++) { const c = cross(sub(l[i]!, o), sub(l[i + 1]!, o)); n = [n[0] + c[0], n[1] + c[1], n[2] + c[2]]; } return n; };
const loopPts = (s: Shell, l: number[]) => l.map((i) => s.pts[i]!);
export const normalOf = (s: Shell, f: number[][]): P3 => unit(areaOf(loopPts(s, f[0]!)));
export const volumeOf = (s: Shell) => { let v = 0; for (const f of s.faces) for (const l of f) { const p = loopPts(s, l); v += dot(areaOf(p), p[0]!); } return v / 6; };

/** A closed outline stood up. Works for any outline that doesn't cross itself. */
export function prism(outline: Pt[], z: number, h: number): Shell | null {
  let p = outline.filter((q, i) => { const w = outline[(i + outline.length - 1) % outline.length]!; return Math.hypot(q.x - w.x, q.y - w.y) > 1e-4; }); const a = p.reduce((s, q, i) => { const r = p[(i + 1) % p.length]!; return s + q.x * r.y - r.x * q.y; }, 0); if (p.length < 3 || Math.abs(a) < 1e-4 || Math.abs(h) < 1e-4) return null; if (a < 0) p = p.reverse(); if (h < 0) { z += h; h = -h; }
  const n = p.length, X = (i: number, j: number) => { const [a1, a2, b1, b2] = [p[i]!, p[(i + 1) % n]!, p[j]!, p[(j + 1) % n]!], s = (u: Pt, v: Pt, w: Pt) => Math.sign((v.x - u.x) * (w.y - u.y) - (v.y - u.y) * (w.x - u.x)); return s(a1, a2, b1) * s(a1, a2, b2) < 0 && s(b1, b2, a1) * s(b1, b2, a2) < 0; }; if (n < 400) for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) if (!(i === 0 && j === n - 1) && X(i, j)) return null;
  return { pts: [...p.map((q): P3 => [q.x, q.y, z]), ...p.map((q): P3 => [q.x, q.y, z + h])], faces: [[p.map((_, i) => n - 1 - i)], [p.map((_, i) => n + i)], ...p.map((_, i) => [[i, (i + 1) % n, n + ((i + 1) % n), n + i]])] };
}
export const SIDES = 48;
export const cylinder = (c: Pt, r: number, z: number, h: number) => prism(Array.from({ length: SIDES }, (_, i) => ({ x: c.x + r * Math.cos((i * 2 * Math.PI) / SIDES), y: c.y + r * Math.sin((i * 2 * Math.PI) / SIDES) })), z, h);

/** Cuts a face, holes and all, into triangles. */
export function triangles(s: Shell, f: number[][]): [P3, P3, P3][] {
  const n = normalOf(s, f), k = Math.abs(n[2]) >= Math.abs(n[0]) && Math.abs(n[2]) >= Math.abs(n[1]) ? 2 : Math.abs(n[0]) >= Math.abs(n[1]) ? 0 : 1, sg = Math.sign(n[k]) || 1, F = (p: P3): Pt => (k === 2 ? { x: p[0] * sg, y: p[1] } : k === 0 ? { x: p[1] * sg, y: p[2] } : { x: p[2] * sg, y: p[0] }), X = (a: Pt, b: Pt, c: Pt) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  let v = loopPts(s, f[0]!).map((p) => ({ p, q: F(p) })); const holes = f.slice(1).map((l) => loopPts(s, l).map((p) => ({ p, q: F(p) }))).sort((a, b) => Math.max(...b.map((w) => w.q.x)) - Math.max(...a.map((w) => w.q.x)));
  // each hole is tied to the outside by a cut that crosses nothing
  const hits = (a: Pt, b: Pt, c: Pt, d: Pt) => X(a, b, c) * X(a, b, d) < 0 && X(c, d, a) * X(c, d, b) < 0; holes.forEach((h, hi) => { let best: [number, number, number] | null = null; const all = [v, ...holes.slice(hi)]; for (let i = 0; i < v.length; i++) for (let j = 0; j < h.length; j++) { const a = v[i]!.q, b = h[j]!.q, D = Math.hypot(a.x - b.x, a.y - b.y); if (best && D >= best[0]) continue; if (!all.some((l) => l.some((w, m) => hits(a, b, w.q, l[(m + 1) % l.length]!.q)))) best = [D, i, j]; } if (best) { const [, i, j] = best; v = [...v.slice(0, i + 1), ...h.slice(j), ...h.slice(0, j + 1), ...v.slice(i)]; } });
  const out: [P3, P3, P3][] = []; let guard = v.length * 3 + 10; while (v.length > 3 && guard-- > 0) { let cut = false; for (let i = 0; i < v.length; i++) { const a = v[(i + v.length - 1) % v.length]!, b = v[i]!, c = v[(i + 1) % v.length]!, t = X(a.q, b.q, c.q); if (t <= 1e-9) { if (Math.abs(t) <= 1e-9 && v.length > 3 && Math.hypot(a.q.x - c.q.x, a.q.y - c.q.y) > 0) { v.splice(i, 1); cut = true; break; } continue; } if (v.some((w) => w !== a && w !== b && w !== c && w.p !== a.p && w.p !== b.p && w.p !== c.p && X(a.q, b.q, w.q) > -1e-9 && X(b.q, c.q, w.q) > -1e-9 && X(c.q, a.q, w.q) > -1e-9)) continue; out.push([a.p, b.p, c.p]); v.splice(i, 1); cut = true; break; } if (!cut) break; }
  if (v.length === 3) out.push([v[0]!.p, v[1]!.p, v[2]!.p]); return out;
}

// ---- join, cut and overlap: each solid is split by the other's faces and the unwanted pieces dropped ----
type Plane = { n: P3; w: number }; type Poly = { v: P3[]; pl: Plane };
const flipPoly = (p: Poly): Poly => ({ v: [...p.v].reverse(), pl: { n: [-p.pl.n[0], -p.pl.n[1], -p.pl.n[2]], w: -p.pl.w } });
function split(pl: Plane, p: Poly, cf: Poly[], cb: Poly[], fr: Poly[], bk: Poly[]) {
  const D = p.v.map((v) => dot(pl.n, v) - pl.w), k = D.map((d) => (d > EPS ? 1 : d < -EPS ? 2 : 0)), all = k.reduce((s: number, x) => s | x, 0); if (all === 0) { (dot(pl.n, p.pl.n) > 0 ? cf : cb).push(p); return; } if (all === 1) { fr.push(p); return; } if (all === 2) { bk.push(p); return; }
  const f: P3[] = [], b: P3[] = []; p.v.forEach((v, i) => { const j = (i + 1) % p.v.length; if (k[i] !== 2) f.push(v); if (k[i] !== 1) b.push(v); if ((k[i]! | k[j]!) === 3) { const t = D[i]! / (D[i]! - D[j]!), u = p.v[j]!, m: P3 = [v[0] + (u[0] - v[0]) * t, v[1] + (u[1] - v[1]) * t, v[2] + (u[2] - v[2]) * t]; f.push(m); b.push(m); } }); if (f.length > 2) fr.push({ v: f, pl: p.pl }); if (b.length > 2) bk.push({ v: b, pl: p.pl });
}
class Node {
  pl: Plane | null = null; f: Node | null = null; b: Node | null = null; own: Poly[] = [];
  constructor(l?: Poly[]) { if (l) this.add(l); }
  add(start: Poly[]) { const todo: [Node, Poly[]][] = [[this, start]]; while (todo.length) { const [n, l] = todo.pop()!; if (!l.length) continue; if (!n.pl) n.pl = l[l.length >> 1]!.pl; const f: Poly[] = [], b: Poly[] = []; for (const p of l) split(n.pl, p, n.own, n.own, f, b); if (f.length) todo.push([(n.f ??= new Node()), f]); if (b.length) todo.push([(n.b ??= new Node()), b]); } }
  each(fn: (n: Node) => void) { const s: Node[] = [this]; while (s.length) { const n = s.pop()!; if (n.f) s.push(n.f); if (n.b) s.push(n.b); fn(n); } }
  flip() { this.each((n) => { n.own = n.own.map(flipPoly); if (n.pl) n.pl = { n: [-n.pl.n[0], -n.pl.n[1], -n.pl.n[2]], w: -n.pl.w }; [n.f, n.b] = [n.b, n.f]; }); }
  keep(l: Poly[]): Poly[] { const out: Poly[] = [], s: [Node, Poly[]][] = [[this, l]]; while (s.length) { const [n, q] = s.pop()!; if (!n.pl) { for (const p of q) out.push(p); continue; } const f: Poly[] = [], b: Poly[] = []; for (const p of q) split(n.pl, p, f, b, f, b); if (n.f) { if (f.length) s.push([n.f, f]); } else for (const p of f) out.push(p); if (n.b && b.length) s.push([n.b, b]); } return out; }
  clip(o: Node) { this.each((n) => { n.own = o.keep(n.own); }); }
  all() { const out: Poly[] = []; this.each((n) => { for (const p of n.own) out.push(p); }); return out; }
}
const polys = (s: Shell): Poly[] => s.faces.flatMap((f) => { const n = normalOf(s, f), w = dot(n, s.pts[f[0]![0]!]!); return triangles(s, f).map((v) => ({ v, pl: { n, w } })); });
export type Bool = "join" | "cut" | "overlap";
/** Null when nothing is left, or the shapes are too busy to work out. */
export function combine(x: Shell, y: Shell, how: Bool): Shell | null {
  const px = polys(x), py = polys(y); if (px.length + py.length > 6000) return null; const a = new Node(px), b = new Node(py);
  if (how === "join") { a.clip(b); b.clip(a); b.flip(); b.clip(a); b.flip(); a.add(b.all()); } else if (how === "cut") { a.flip(); a.clip(b); b.clip(a); b.flip(); b.clip(a); b.flip(); a.add(b.all()); a.flip(); } else { a.flip(); b.clip(a); b.flip(); a.clip(b); b.clip(a); a.add(b.all()); a.flip(); }
  return tidy(a.all());
}
/** Loose pieces back into whole faces: pieces in one plane are merged, and every edge is shared by exactly two faces. */
function tidy(l: Poly[]): Shell | null {
  const pts: P3[] = [], cell = new Map<string, number[]>(), K = 1 / 1e-4, at = (p: P3) => { const c = p.map((v) => Math.floor(v * K)) as P3; for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (let k = -1; k < 2; k++) for (const q of cell.get(`${c[0] + i},${c[1] + j},${c[2] + k}`) ?? []) if (len(sub(pts[q]!, p)) < 1e-5) return q; pts.push(p); const key = c.join(); cell.set(key, [...(cell.get(key) ?? []), pts.length - 1]); return pts.length - 1; };
  const planes: { pl: Plane; e: Map<string, [number, number]> }[] = [], raw = l.map((p) => ({ pl: p.pl, v: p.v.map(at).filter((q, i, a) => q !== a[(i + a.length - 1) % a.length]) })).filter((p) => p.v.length > 2); if (pts.length > 6000) return null;
  for (const p of raw) { let g = planes.find((q) => dot(q.pl.n, p.pl.n) > 1 - 1e-10 && Math.abs(q.pl.w - p.pl.w) < 1e-5); if (!g) planes.push((g = { pl: p.pl, e: new Map() })); for (let i = 0; i < p.v.length; i++) { const a = p.v[i]!, b = p.v[(i + 1) % p.v.length]!, A = pts[a]!, d = sub(pts[b]!, A), L = len(d), on: [number, number][] = [[0, a], [1, b]]; const lo = [0, 1, 2].map((i) => Math.min(A[i]!, A[i]! + d[i]!) - 1e-4), hi = [0, 1, 2].map((i) => Math.max(A[i]!, A[i]! + d[i]!) + 1e-4), x0 = lo[0]!, x1 = hi[0]!, y0 = lo[1]!, y1 = hi[1]!, z0 = lo[2]!, z1 = hi[2]!; pts.forEach((q, j) => { if (q[0] < x0 || q[0] > x1 || q[1] < y0 || q[1] > y1 || q[2] < z0 || q[2] > z1 || j === a || j === b) return; const r = sub(q, A), t = dot(r, d) / (L * L); if (t > 0 && t < 1 && len(sub(r, [d[0] * t, d[1] * t, d[2] * t])) < 1e-5) on.push([t, j]); }); on.sort((x, y) => x[0] - y[0]); for (let j = 1; j < on.length; j++) { const u = on[j - 1]![1], w = on[j]![1], back = `${w},${u}`; if (g.e.has(back)) g.e.delete(back); else g.e.set(`${u},${w}`, [u, w]); } } }
  const faces: number[][][] = [];
  for (const { pl, e } of planes) {
    const from = new Map<number, number[]>(); for (const [a, b] of e.values()) from.set(a, [...(from.get(a) ?? []), b]); const loops: number[][] = [], X = (a: P3, b: P3) => dot(cross(a, b), pl.n);
    for (const start of [...from.keys()]) while (from.get(start)?.length) { const loop = [start]; let cur = start, was = -1; for (let guard = 0; guard < 1e5; guard++) { const o = from.get(cur); if (!o?.length) { loop.length = 0; break; } let pickAt = 0; if (o.length > 1 && was >= 0) { const d = unit(sub(pts[cur]!, pts[was]!)); let best = -9; o.forEach((q, i) => { const u = unit(sub(pts[q]!, pts[cur]!)), t = Math.atan2(X(d, u), dot(d, u)); if (t > best) { best = t; pickAt = i; } }); } const nx = o.splice(pickAt, 1)[0]!; was = cur; cur = nx; if (cur === start) break; loop.push(cur); } if (loop.length > 2) loops.push(loop); }
    const sized = loops.map((q) => ({ q, a: dot(areaOf(q.map((i) => pts[i]!)), pl.n) })).filter((q) => Math.abs(q.a) > 1e-6), outer = sized.filter((q) => q.a > 0).sort((a, b) => a.a - b.a).map((q) => ({ l: [q.q], q: q.q })); for (const h of sized) if (h.a < 0) (outer.find((o) => h.q.some((i) => !o.q.includes(i) && within(pts[i]!, o.q.map((j) => pts[j]!), pl.n))) ?? outer[outer.length - 1])?.l.push(h.q); faces.push(...outer.map((o) => o.l));
  }
  // a point halfway along a straight edge, on both of the faces that meet there, isn't a corner
  const uses = new Map<number, number>(), bent = new Set<number>(); for (const f of faces) for (const q of f) q.forEach((v, i) => { uses.set(v, (uses.get(v) ?? 0) + 1); const a = unit(sub(pts[v]!, pts[q[(i + q.length - 1) % q.length]!]!)), b = unit(sub(pts[q[(i + 1) % q.length]!]!, pts[v]!)); if (dot(a, b) < 1 - 1e-9) bent.add(v); });
  const used = new Map<number, number>(), keep: P3[] = [], done = faces.map((f) => f.map((q) => q.filter((v) => bent.has(v) || uses.get(v) !== 2)).filter((q) => q.length > 2).map((q) => q.map((v) => { let n = used.get(v); if (n === undefined) { n = keep.length; keep.push(pts[v]!); used.set(v, n); } return n; }))).filter((f) => f.length); return done.length > 3 ? { pts: keep, faces: done } : null;
}
function within(p: P3, l: P3[], n: P3): boolean { let t = 0; for (let i = 0; i < l.length; i++) { const a = sub(l[i]!, p), b = sub(l[(i + 1) % l.length]!, p); t += Math.atan2(dot(cross(a, b), n), dot(a, b)); } return Math.abs(t) > 3; }

/** Every edge with the faces either side of it. A solid that closes has exactly two for each. */
export function edgesOf(s: Shell): { a: number; b: number; f: number[] }[] { const m = new Map<string, { a: number; b: number; f: number[] }>(); s.faces.forEach((f, i) => { for (const l of f) l.forEach((a, j) => { const b = l[(j + 1) % l.length]!, k = a < b ? `${a},${b}` : `${b},${a}`, e = m.get(k); if (e) e.f.push(i); else m.set(k, { a, b, f: [i] }); }); }); return [...m.values()]; }
export function closes(s: Shell): boolean { const seen = new Set<string>(); for (const f of s.faces) for (const l of f) for (let j = 0; j < l.length; j++) { const k = `${l[j]},${l[(j + 1) % l.length]}`; if (seen.has(k)) return false; seen.add(k); } for (const k of seen) { const [a, b] = k.split(","); if (!seen.has(`${b},${a}`)) return false; } return seen.size > 5; }
/** The edges worth drawing: seams between the flats of a round side are left out. */
export function outline(s: Shell): [P3, P3][] { const N = s.faces.map((f) => normalOf(s, f)); return edgesOf(s).filter((e) => e.f.length !== 2 || dot(N[e.f[0]!]!, N[e.f[1]!]!) < 0.985).map((e) => [s.pts[e.a]!, s.pts[e.b]!]); }
/** Separate lumps, so two solids that don't touch stay two. */
function lumps(s: Shell): number[][] { const up = s.faces.map((_, i) => i), root = (i: number): number => { while (up[i] !== i) i = up[i] = up[up[i]!]!; return i; }; for (const e of edgesOf(s)) for (const f of e.f) up[root(f)] = root(e.f[0]!); const m = new Map<number, number[]>(); s.faces.forEach((_, i) => { const r = root(i); m.set(r, [...(m.get(r) ?? []), i]); }); return [...m.values()]; }

/** The solid as the text a CAD file holds (SAT, version 4). Only for one that closes. */
export function toSat(s: Shell, date = new Date()): string {
  const rec: string[] = [], N = (v: number) => { const r = Math.abs(v) < 1e-12 ? 0 : v; return String(+r.toPrecision(16)); }, V = (p: P3) => p.map(N).join(" "), add = (t = "") => rec.push(t) - 1, $ = (i: number) => `$${i}`, body = add(), parts = lumps(s), solids = parts.filter((p) => volumeOf({ pts: s.pts, faces: p.map((i) => s.faces[i]!) }) > 0), voids = parts.filter((p) => !solids.includes(p)), ls = solids.map(() => add()); rec[body] = `body $-1 ${$(ls[0] ?? -1)} $-1 $-1 #`;
  const pt = s.pts.map(() => -1), vx = s.pts.map(() => -1), ed = new Map<string, { id: number; a: number; b: number; co: number[] }>();
  ls.forEach((lump, li) => {
    const shells = [solids[li]!, ...(li === 0 ? voids : [])], sh = shells.map(() => add()); rec[lump] = `lump $-1 ${$(ls[li + 1] ?? -1)} ${$(sh[0]!)} $0 #`;
    shells.forEach((faces, si) => {
      const ids = faces.map(() => add()); rec[sh[si]!] = `shell $-1 ${$(sh[si + 1] ?? -1)} $-1 ${$(ids[0]!)} $-1 ${$(lump)} #`;
      faces.forEach((fi, k) => {
        const f = s.faces[fi]!, n = normalOf(s, f), o = s.pts[f[0]![0]!]!, u = unit(sub(s.pts[f[0]![1]!]!, o)), surf = add(`plane-surface $-1 ${V(o)} ${V(n)} ${V(u)} forward_v I I I I #`), lp = f.map(() => add()); rec[ids[k]!] = `face $-1 ${$(ids[k + 1] ?? -1)} ${$(lp[0]!)} ${$(sh[si]!)} $-1 ${$(surf)} forward single #`;
        f.forEach((l, li2) => { const co = l.map(() => add()); rec[lp[li2]!] = `loop $-1 ${$(lp[li2 + 1] ?? -1)} ${$(co[0]!)} ${$(ids[k]!)} #`; l.forEach((a, j) => { const b = l[(j + 1) % l.length]!, key = a < b ? `${a},${b}` : `${b},${a}`; let e = ed.get(key); if (!e) { e = { id: add(), a, b, co: [] }; ed.set(key, e); for (const v of [a, b]) if (vx[v]! < 0) { vx[v] = add(); pt[v] = add(`point $-1 ${V(s.pts[v]!)} #`); rec[vx[v]!] = `vertex $-1 ${$(e.id)} ${$(pt[v]!)} #`; } } e.co.push(co[j]!); rec[co[j]!] = `coedge $-1 ${$(co[(j + 1) % co.length]!)} ${$(co[(j + co.length - 1) % co.length]!)} @@ ${$(e.id)} ${e.a === a ? "forward" : "reversed"} ${$(lp[li2]!)} $-1 #`; }); });
      });
    });
  });
  for (const e of ed.values()) { e.co.forEach((c, i) => { rec[c] = rec[c]!.replace("@@", $(e.co[(i + 1) % e.co.length] ?? -1)); }); const A = s.pts[e.a]!, cv = add(`straight-curve $-1 ${V(A)} ${V(unit(sub(s.pts[e.b]!, A)))} I I #`); rec[e.id] = `edge $-1 ${$(vx[e.a]!)} ${$(vx[e.b]!)} ${$(e.co[0]!)} ${$(cv)} forward #`; }
  const T = (t: string) => `${t.length} ${t}`, d = date.toUTCString().replace(",", ""), when = `${d.slice(0, 3)} ${d.slice(7, 10)} ${d.slice(4, 6)} ${d.slice(16, 24)} ${d.slice(11, 15)}`; return `400 ${rec.length} 1 0          \r\n${T("Preconexa Takeoff")} ${T("Preconexa 1.0")} ${T(when)} \r\n25.399999999999999 9.9999999999999995e-007 1e-010 \r\n${rec.join("\r\n")}\r\n`;
}
/** Text in a CAD file is lightly scrambled: the same step scrambles and unscrambles. */
export const satCode = (t: string) => { let o = ""; for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); o += c <= 32 || c > 126 ? t[i] : String.fromCharCode(159 - c); } return o; };

/** The packed form of the same text (SAB), which files saved as 2007 or later use. */
export function sabText(b: Uint8Array): string | null {
  const sig = String.fromCharCode(...b.subarray(0, 15)); if (!/^(ACIS BinaryFile|ASM BinaryFile[48])$/.test(sig)) return null; const wide = sig.endsWith("8") ? 8 : 4, v = new DataView(b.buffer, b.byteOffset, b.byteLength), safe = (n: number, p: number) => "@" + Array.from(b.subarray(p, p + n), (c) => (c > 32 && c < 127 && c !== 35 && c !== 36 ? String.fromCharCode(c) : "_")).join(""); let p = 15 + 4 * wide, out = "", name = "", bools = 0, head = 0; const int = () => { const x = v.getInt32(p, true); p += wide; return x; };
  try {
    while (p < b.length) {
      const t = b[p++]!; let s = "";
      if (t === 2) { p++; s = "_"; } else if (t === 3) { s = String(v.getInt16(p, true)); p += 2; } else if (t === 4) s = String(int()); else if (t === 21) s = `e${int()}`; else if (t === 5) { s = String(v.getFloat32(p, true)); p += 4; } else if (t === 6) { s = String(v.getFloat64(p, true)); p += 8; } else if (t === 7) { const n = b[p]!; s = safe(n, p + 1); p += 1 + n; } else if (t === 8) { const n = v.getUint16(p, true); s = safe(n, p + 2); p += 2 + n; } else if (t === 9 || t === 18) { const n = v.getUint32(p, true); s = safe(n, p + 4); p += 4 + n; }
      else if (t === 10 || t === 11) s = bools++ ? (t === 10 ? "T" : "F") : t === 10 ? "reversed" : "forward"; else if (t === 12) s = `$${int()}`; else if (t === 13 || t === 14) { const n = b[p]!, w = safe(n, p + 1).slice(1); p += 1 + n; if (t === 14) { name += `${w}-`; continue; } s = name + w; name = ""; } else if (t === 15) s = "{"; else if (t === 16) s = "}"; else if (t === 17) { out += "#\n"; bools = 0; continue; } else if (t === 19 || t === 20) { s = [0, 8, 16].map((o) => v.getFloat64(p + o, true)).join(" "); p += 24; } else if (t === 23) { s = "0"; p += 8; } else return null;
      if (head < 6) { head++; continue; } if (/^End-of-/.test(s)) break; out += `${s} `;
    }
  } catch { return null; } return `0\n0\n0\n${out}`;
}

export type SatRead = { shell: Shell | null; /** what to draw when it can't be a flat-faced solid */ lines: P3[][] };
/** Reads the text form. Round edges and sides become flats; other curved sides are drawn by their edges only. */
export function fromSat(text: string): SatRead | null {
  const lines = text.split("\n"), body = lines.slice(3).join(" "), rec = body.split("#").map((r) => r.trim().split(/\s+/)).filter((r) => r[0]); const main = rec.find((r) => r[0] === "body"); if (!main) return null; const lead = /^\$/.test(main[2] ?? "") ? 1 : 3, ref = (r: string[]) => r.slice(1 + lead).filter((t) => /^\$-?\d+$/.test(t)).map((t) => Number(t.slice(1))), R = (i: number | undefined) => (i === undefined || i < 0 ? undefined : rec[i]), nums = (r: string[]) => r.slice(1 + lead).filter((t) => /^-?[\d.]+(e[-+]?\d+)?$/i.test(t)).map(Number), kind = (r: string[] | undefined) => r?.[0] ?? "";
  const pts: P3[] = [], keyOf = new Map<string, number>(), at = (p: P3) => { const k = p.map((v) => Math.round(v * 1e4)).join(); let i = keyOf.get(k); if (i === undefined) { i = pts.length; pts.push(p); keyOf.set(k, i); } return i; }, spot = (i: number | undefined): P3 | null => { const v = R(i), p = v && R(ref(v)[ref(v).length - 1]); if (!p || kind(p) !== "point") return null; const n = nums(p); return n.length >= 3 ? (n.slice(-3) as P3) : null; };
  // an edge as points, from its start to its end
  const memo = new Map<number, { p: P3[]; round: boolean } | null>(), edge = (i: number): { p: P3[]; round: boolean } | null => {
    if (memo.has(i)) return memo.get(i)!; let out: { p: P3[]; round: boolean } | null = null; const e = R(i); if (e && kind(e) === "edge") { const f = ref(e), a = spot(f[0]), b = spot(f[1]), c = R(f.find((q) => /-curve$/.test(kind(R(q))))), back = e.includes("reversed");
      if (a && b) { if (c && kind(c) === "ellipse-curve") { const n = nums(c), o = n.slice(0, 3) as P3, ax = unit(n.slice(3, 6) as P3), mj = n.slice(6, 9) as P3, ratio = n[9] ?? 1, mn = cross(ax, mj).map((v) => v * ratio) as P3, S = back ? -1 : 1, ang = (p: P3) => { const r = sub(p, o); return Math.atan2(dot(r, mn) / (dot(mn, mn) || 1), dot(r, mj) / (dot(mj, mj) || 1)) * S; }, t0 = ang(a), whole = len(sub(a, b)) < 1e-6; let t1 = whole ? t0 + 2 * Math.PI : ang(b); if (t1 <= t0 + 1e-9) t1 += 2 * Math.PI; const k = Math.max(2, Math.ceil(((t1 - t0) * SIDES) / (2 * Math.PI) - 1e-6)), p = Array.from({ length: k + 1 }, (_, j): P3 => { const t = (t0 + ((t1 - t0) * j) / k) * S; return [o[0] + mj[0] * Math.cos(t) + mn[0] * Math.sin(t), o[1] + mj[1] * Math.cos(t) + mn[1] * Math.sin(t), o[2] + mj[2] * Math.cos(t) + mn[2] * Math.sin(t)]; }); p[0] = a; p[k] = whole ? a : b; out = { p, round: true }; } else out = { p: [a, b], round: !!c && kind(c) !== "straight-curve" }; } } memo.set(i, out); return out; };
  const faces: number[][][] = [], drawn: P3[][] = []; let whole = true; const chain = (first: number | undefined, step: number): number[] => { const o: number[] = [], seen = new Set<number>(); for (let i = first; i !== undefined && i >= 0 && !seen.has(i) && o.length < 1e5; i = ref(rec[i]!)[step]) { seen.add(i); o.push(i); } return o; };
  rec.forEach((r, i) => { if (kind(r) === "edge") { const e = edge(i); if (e && e.p.length > 1 && !(e.p.length === 2 && len(sub(e.p[0]!, e.p[1]!)) < 1e-9)) drawn.push(e.p); } });
  for (const r of rec) {
    if (kind(r) !== "face") continue; const f = ref(r), sf = R(f.find((q) => /-surface$/.test(kind(R(q))))), lp = R(f.find((q) => kind(R(q)) === "loop")), first = rec.indexOf(lp as string[]); if (!sf || !lp) { whole = false; continue; }
    const loops: { run: P3[][] }[] = []; for (const li of chain(first, 0).filter((q) => kind(R(q)) === "loop")) { const l = ref(rec[li]!), co = l.find((q) => kind(R(q)) === "coedge"), run: P3[][] = []; for (const ci of chain(co, 0)) { const c = rec[ci]!, e = ref(c).find((q) => kind(R(q)) === "edge"), p = e === undefined ? null : edge(e); if (!p) { whole = false; continue; } run.push(c.includes("reversed") ? [...p.p].reverse() : p.p); } if (run.length) loops.push({ run }); }
    const flatLoop = (q: P3[][]) => { const o: number[] = []; for (const p of q) for (const v of p.slice(0, -1)) { const n = at(v); if (o[o.length - 1] !== n) o.push(n); } while (o.length > 1 && o[0] === o[o.length - 1]) o.pop(); return o; };
    if (kind(sf) === "plane-surface") { const n = nums(sf).slice(3, 6) as P3, S = r.includes("reversed") ? -1 : 1, l = loops.map((q) => flatLoop(q.run)).filter((q) => q.length > 2).map((q) => ({ q, a: dot(areaOf(q.map((v) => pts[v]!)), n) * S })), o = l.filter((q) => q.a > 0), h = l.filter((q) => q.a <= 0); if (o.length !== 1) { whole = false; continue; } faces.push([o[0]!.q, ...h.map((q) => q.q)]); continue; }
    if (kind(sf) === "cone-surface") {
      // a round side: flats between its two ends, whether it is one piece or cut into patches
      let A: number[] | null = null, B: number[] | null = null; if (loops.length === 2 && loops.every((q) => q.run.length === 1)) { A = flatLoop(loops[0]!.run); B = flatLoop(loops[1]!.run).reverse(); if (A.length !== B.length || A.length < 3) { whole = false; continue; } let k0 = 0, best = Infinity; const ax = unit(nums(sf).slice(3, 6) as P3), P = (v: number) => { const p = pts[v]!, d = dot(p, ax); return sub(p, [ax[0] * d, ax[1] * d, ax[2] * d]); }; B.forEach((v, k) => { const d = len(sub(P(v), P(A![0]!))); if (d < best) { best = d; k0 = k; } }); B = [...B.slice(k0), ...B.slice(0, k0)]; A = [...A, A[0]!]; B = [...B, B[0]!]; }
      else if (loops.length === 1) { const arcs = loops[0]!.run.filter((q) => q.length > 2), st = loops[0]!.run.filter((q) => q.length === 2); if (arcs.length === 2 && st.length <= 2 && arcs[0]!.length === arcs[1]!.length) { A = arcs[0]!.map(at); B = [...arcs[1]!].reverse().map(at); } }
      if (!A || !B) { whole = false; continue; } for (let j = 0; j + 1 < A.length; j++) { const q = [A[j]!, A[j + 1]!, B[j + 1]!, B[j]!].filter((v, k, l) => v !== l[(k + l.length - 1) % l.length]); if (q.length > 2) faces.push([q]); } continue;
    }
    whole = false;
  }
  const s: Shell = { pts, faces }; if (whole && faces.length > 3 && closes(s)) { if (volumeOf(s) < 0) s.faces = faces.map((f) => f.map((l) => [...l].reverse())); return { shell: s, lines: drawn }; } return drawn.length ? { shell: null, lines: drawn } : null;
}
