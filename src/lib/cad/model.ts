/** A 2D drawing in inches, y up, the way DXF files hold it. Everything is plain data; edits return a new drawing. */
import type { Pt } from "../measure";
import { drawStd, type Op } from "../flatten";
import { normalOf, outline, volumeOf, type P3, type Shell } from "./brep";
import { hatchLines, insideLoops, PATTERNS, type Pat } from "./hatch";

export type { Pt };
export type LayerDef = { name: string; color: string; on: boolean; locked?: boolean; lt?: LType };
/** Dash patterns, in inches at scale 1. Minus is a gap and 0 is a dot. */
export const LTYPES = { HIDDEN: { label: "Hidden", d: [0.25, -0.125] }, DASHED: { label: "Dashed", d: [0.5, -0.25] }, CENTER: { label: "Center", d: [1.25, -0.25, 0.25, -0.25] }, PHANTOM: { label: "Phantom", d: [1.25, -0.25, 0.25, -0.25, 0.25, -0.25] }, DASHDOT: { label: "Dash dot", d: [0.5, -0.25, 0, -0.25] }, DOT: { label: "Dotted", d: [0, -0.25] } } as const;
export type LType = keyof typeof LTYPES;
/** lt overrides the layer's linetype ("" is solid). z is how far off the floor and ht how tall, for the 3D view. */
type Base = { id: string; layer: string; lt?: LType | ""; z?: number; ht?: number };
export type Line = Base & { t: "line"; a: Pt; b: Pt };
export type PLine = Base & { t: "pline"; pts: Pt[]; closed: boolean };
export type Circle = Base & { t: "circle"; c: Pt; r: number };
/** Counter-clockwise from a0 to a1, degrees. */
export type Arc = Base & { t: "arc"; c: Pt; r: number; a0: number; a1: number };
export type Text = Base & { t: "text"; at: Pt; s: string; h: number; rot: number };
/** Measures a to b. `at` is a point the dimension line passes through. dir: h and v measure straight across or up. */
export type Dim = Base & { t: "dim"; a: Pt; b: Pt; at: Pt; dir: "h" | "v" | "al"; h: number };
export type Sym = Base & { t: "sym"; name: string; spec: string; at: Pt; r: number; rot: number };
/** Loops are closed; a loop inside another is a hole. */
export type Hatch = Base & { t: "hatch"; loops: Pt[][]; pat: Pat; sc: number; ang: number };
/** The arrow is at the first point and the note at the last. */
export type Leader = Base & { t: "leader"; pts: Pt[]; s: string; h: number };
/** `at` is the top left corner. */
export type Table = Base & { t: "table"; at: Pt; cols: number[]; rowH: number; rows: string[][]; h: number };
/** A drawing used as one piece. `file` marks one that came from another drawing and can be loaded again. */
export type Block = { name: string; ents: Ent[]; file?: string };
export type Ins = Base & { t: "ins"; b: Block; at: Pt; sx: number; sy: number; rot: number };
/** A real solid with flat faces. `wire` is what to draw for one read from a file that has other curved sides, so it has no faces here. */
export type Solid = Base & { t: "solid"; pts: P3[]; faces: number[][][]; wire?: P3[][] };
export type Ent = Solid | Line | PLine | Circle | Arc | Text | Dim | Sym | Hatch | Leader | Table | Ins;
/** A window onto the drawing, on a sheet. Place and size in paper inches from the bottom left; c is the drawing point in its middle. */
export type View = { id: string; x: number; y: number; w: number; h: number; c: Pt; fpi: number; note: string };
export type SheetDef = { id: string; size: string; number: string; title: string; views: View[] };
/** lts sizes every dash pattern: 48 suits a 1/4" = 1'-0" plan. */
export type Drawing = { layers: LayerDef[]; ents: Ent[]; current: string; blocks?: Block[]; sheets?: SheetDef[]; lts?: number };
export const LTS = 24;
export type Draft<T extends Ent = Ent> = T extends Ent ? Omit<T, "id" | "layer"> : never;

let n = 0;
export const eid = () => `e${Date.now().toString(36)}${(n++).toString(36)}`;
export const LAYERS: LayerDef[] = [{ name: "0", color: "#111827", on: true }, { name: "E-POWR", color: "#1d4ed8", on: true }, { name: "E-LITE", color: "#b45309", on: true }, { name: "E-LTG-CTRL", color: "#15803d", on: true }, { name: "E-CNDT", color: "#7c3aed", on: true }, { name: "E-ANNO", color: "#374151", on: true }, { name: "A-WALL", color: "#4b5563", on: true }];
export const newDrawing = (): Drawing => ({ layers: LAYERS.map((l) => ({ ...l })), ents: [], current: "E-POWR" });

export const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
export const add = (a: Pt, b: Pt): Pt => ({ x: a.x + b.x, y: a.y + b.y });
export const mul = (a: Pt, k: number): Pt => ({ x: a.x * k, y: a.y * k });
export const len = (a: Pt) => Math.hypot(a.x, a.y);
export const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
export const lerp = (a: Pt, b: Pt, u: number): Pt => ({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u });
export const deg = (a: Pt, b: Pt) => (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
export const polar = (c: Pt, r: number, d: number): Pt => ({ x: c.x + r * Math.cos((d * Math.PI) / 180), y: c.y + r * Math.sin((d * Math.PI) / 180) });
export const norm = (d: number) => ((d % 360) + 360) % 360;
/** How far counter-clockwise from a0 to a1, 0 to 360. */
export const sweep = (a: { a0: number; a1: number }) => norm(a.a1 - a.a0) || 360;
export const onArc = (a: { a0: number; a1: number }, d: number, tol = 1e-7) => { const v = norm(d - a.a0); return v <= sweep(a) + tol || v >= 360 - tol; };

/** Lettering for a new dimension: the height set for the drawing, but never out of proportion to a small drawing. */
export function dimText(ents: Ent[], a: Pt, b: Pt, set: number): number { const x = extents(ents.filter((e) => e.t !== "dim" && e.t !== "text" && e.t !== "leader")), size = Math.max(dist(a, b), x ? Math.max(x.x1 - x.x0, x.y1 - x.y0) : 0); return size > 0 ? Math.min(set, size / 24) : set; }
/** A dimension's drawn parts: two extension lines, the dimension line, and what it reads. */
export function dimParts(d: Pick<Dim, "a" | "b" | "at" | "dir">): { p: Pt; q: Pt; value: number; mid: Pt; rot: number } {
  if (d.dir === "h") { const p = { x: d.a.x, y: d.at.y }, q = { x: d.b.x, y: d.at.y }; return { p, q, value: Math.abs(q.x - p.x), mid: lerp(p, q, 0.5), rot: 0 }; }
  if (d.dir === "v") { const p = { x: d.at.x, y: d.a.y }, q = { x: d.at.x, y: d.b.y }; return { p, q, value: Math.abs(q.y - p.y), mid: lerp(p, q, 0.5), rot: 90 }; }
  const u = sub(d.b, d.a), L = len(u) || 1, nrm = { x: -u.y / L, y: u.x / L }, o = (d.at.x - d.a.x) * nrm.x + (d.at.y - d.a.y) * nrm.y, p = add(d.a, mul(nrm, o)), q = add(d.b, mul(nrm, o));
  let rot = deg(p, q); if (rot > 90 + 1e-6) rot -= 180; if (rot <= -90 + 1e-6) rot += 180; return { p, q, value: L, mid: lerp(p, q, 0.5), rot };
}

/** `on` and `lt` are set on pieces of a block that keep a layer or linetype of their own. */
type From = { on?: string; lt?: LType | "" };
export type Shape = From & ({ k: "path"; pts: Pt[]; closed: boolean; fill?: boolean; solid?: boolean } | { k: "circle"; c: Pt; r: number; fill?: boolean; solid?: boolean } | { k: "arc"; c: Pt; r: number; a0: number; a1: number } | { k: "text"; at: Pt; s: string; h: number; rot: number; mid?: boolean } | { k: "fill"; loops: Pt[][] });
/** Where a point of a block lands. */
export const insPt = (e: Pick<Ins, "at" | "sx" | "sy" | "rot">) => { const r = (e.rot * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r); return (p: Pt): Pt => ({ x: e.at.x + p.x * e.sx * c - p.y * e.sy * s, y: e.at.y + p.x * e.sx * s + p.y * e.sy * c }); };
const kept = new WeakMap<Ent, Shape[]>();
function insShapes(e: Ins, fmt: (n: number) => string): Shape[] {
  const P = insPt(e), k = Math.abs(e.sx), even = Math.abs(k - Math.abs(e.sy)) < 1e-9 * k, flip = e.sx * e.sy < 0, dir = (d: number) => { const o = P({ x: 0, y: 0 }); return norm(deg(o, P(polar({ x: 0, y: 0 }, 1, d)))); };
  return e.b.ents.flatMap((q) => shapes(q, fmt).map((s): Shape => {
    const from: From = { ...(s.on ? { on: s.on } : q.layer !== "0" ? { on: q.layer } : {}), ...(s.lt !== undefined ? { lt: s.lt } : q.lt !== undefined ? { lt: q.lt } : {}) };
    switch (s.k) {
      case "path": return { ...s, ...from, pts: s.pts.map(P) }; case "fill": return { ...s, ...from, loops: s.loops.map((l) => l.map(P)) };
      case "circle": return even ? { ...s, ...from, c: P(s.c), r: s.r * k } : { k: "path", ...from, closed: true, fill: s.fill, solid: s.solid, pts: Array.from({ length: 48 }, (_, i) => P(polar(s.c, s.r, i * 7.5))) };
      case "arc": { if (even) { const a = dir(s.a0), b = dir(s.a1); return { ...s, ...from, c: P(s.c), r: s.r * k, a0: flip ? b : a, a1: flip ? a : b }; } const w = norm(s.a1 - s.a0) || 360, n = Math.max(6, Math.ceil(w / 7.5)); return { k: "path", ...from, closed: false, pts: Array.from({ length: n + 1 }, (_, i) => P(polar(s.c, s.r, s.a0 + (w * i) / n))) }; }
      case "text": { const h = s.h * Math.abs(e.sy); let r = dir(s.rot), at = P(s.at); if (flip && !s.mid && r > 90.001 && r <= 270.001) { at = polar(at, width(s.s, s.h) * k, r); r = norm(r + 180); } return { ...s, ...from, at, h, rot: r }; }
    }
  }));
}
const width = (s: string, h: number) => s.length * h * 0.62;
const keep = (e: Ent, f: () => Shape[]) => { let s = kept.get(e); if (!s) { s = f(); kept.set(e, s); } return s; };
/** Everything reduced to lines, arcs and lettering. The screen, the PDF and the DXF all draw from this. */
export function shapes(e: Ent, fmt: (n: number) => string): Shape[] {
  switch (e.t) {
    case "line": return [{ k: "path", pts: [e.a, e.b], closed: false }];
    case "pline": return [{ k: "path", pts: e.pts, closed: e.closed }];
    case "circle": return [{ k: "circle", c: e.c, r: e.r }];
    case "arc": return [{ k: "arc", c: e.c, r: e.r, a0: e.a0, a1: e.a1 }];
    case "text": return e.s.split("\n").map((s, i) => ({ k: "text" as const, at: add(e.at, polar({ x: 0, y: 0 }, i * e.h * 1.5, e.rot - 90)), s, h: e.h, rot: e.rot }));
    case "dim": {
      const d = dimParts(e), out: Shape[] = [], tick = Math.min(e.h * 0.5, Math.max(d.value, e.h * 0.4) * 0.5), r = (d.rot * Math.PI) / 180;
      for (const [o, p] of [[e.a, d.p], [e.b, d.q]] as const) { const L = dist(o, p); if (L > e.h * 0.4) out.push({ k: "path", pts: [lerp(o, p, (e.h * 0.4) / L), lerp(o, p, 1 + (e.h * 0.5) / L)], closed: false }); out.push({ k: "path", pts: [polar(p, tick, d.rot + 90), polar(p, tick, d.rot + 270)], closed: false }); }
      return [...out, { k: "path", pts: [d.p, d.q], closed: false }, { k: "text", at: { x: d.mid.x - Math.sin(r) * e.h * 0.9, y: d.mid.y + Math.cos(r) * e.h * 0.9 }, s: fmt(d.value), h: e.h, rot: d.rot, mid: true }];
    }
    case "hatch": return e.pat === "SOLID" ? [{ k: "fill", loops: e.loops }] : keep(e, () => hatchLines(e.loops, e.pat, e.sc, e.ang).map(([a, b]) => ({ k: "path", pts: [a, b], closed: false, lt: "" })));
    case "leader": {
      const [a, b] = e.pts as [Pt, Pt], z = e.pts[e.pts.length - 1]!, y = e.pts[e.pts.length - 2]!, back = z.x < y.x - 1e-9, d = deg(a, b), L = Math.min(e.h * 1.1, dist(a, b)), tail = { x: z.x + (back ? -1 : 1) * e.h, y: z.y }, lines = e.s.split("\n"), w = Math.max(...lines.map((q) => width(q, e.h)));
      if (!e.s.trim()) return [{ k: "path", pts: [a, polar(a, L, d + 10), polar(a, L, d - 10)], closed: true, fill: true, solid: true }, { k: "path", pts: e.pts, closed: false }];
      return [{ k: "path", pts: [a, polar(a, L, d + 10), polar(a, L, d - 10)], closed: true, fill: true, solid: true }, { k: "path", pts: [...e.pts, tail], closed: false }, ...lines.map((s, i): Shape => ({ k: "text", at: { x: back ? tail.x - e.h * 0.4 - w : tail.x + e.h * 0.4, y: tail.y - e.h / 2 - i * e.h * 1.5 }, s, h: e.h, rot: 0 }))];
    }
    case "table": {
      const W = e.cols.reduce((q, c) => q + c, 0), H = e.rows.length * e.rowH, x0 = e.at.x, y0 = e.at.y, L = (a: Pt, b: Pt): Shape => ({ k: "path", pts: [a, b], closed: false }), out: Shape[] = []; for (let i = 0; i <= e.rows.length; i++) out.push(L({ x: x0, y: y0 - i * e.rowH }, { x: x0 + W, y: y0 - i * e.rowH })); let x = x0; out.push(L({ x, y: y0 }, { x, y: y0 - H }));
      e.cols.forEach((c, j) => { e.rows.forEach((row, i) => { let s = row[j] ?? ""; const room = Math.max(0, Math.floor((c - e.h * 0.8) / (e.h * 0.62))); if (s.length > room) s = s.slice(0, room); if (s.trim()) out.push({ k: "text", at: { x: x + e.h * 0.4, y: y0 - (i + 0.5) * e.rowH - e.h / 2 }, s, h: e.h, rot: 0 }); }); x += c; out.push(L({ x, y: y0 }, { x, y: y0 - H })); }); return out;
    }
    case "ins": return keep(e, () => insShapes(e, fmt));
    // seen from above: each edge once, and the ones standing straight up not at all
    case "solid": return keep(e, () => { const seen = new Set<string>(), k = (p: P3) => `${Math.round(p[0] * 1000)},${Math.round(p[1] * 1000)}`; return edges3(e).flatMap((l): Shape[] => { const q = l.filter((p, i) => !i || k(p) !== k(l[i - 1]!)); if (q.length < 2) return []; const a = q.map(k).join(" "), b = q.map(k).reverse().join(" "); if (seen.has(a) || seen.has(b)) return []; seen.add(a); return [{ k: "path", pts: q.map((p) => ({ x: p[0], y: p[1] })), closed: false }]; }); });
    case "sym": {
      const ops: Op[] = []; drawStd(ops, e.spec, { x: 0, y: 0 }, e.r, -e.rot, "#000000"); const at = (x: number, y: number): Pt => ({ x: e.at.x + x, y: e.at.y - y }); // symbols are drawn y down
      return ops.flatMap((o): Shape[] => o.t === "poly" ? [{ k: "path", pts: o.pts.map((p) => at(p.x, p.y)), closed: o.closed, fill: o.closed, solid: o.closed && o.fill === "#000000" }] : o.t === "ellipse" ? [{ k: "circle", c: at(o.cx, o.cy), r: o.rx, fill: true, solid: o.fill === "#000000" }] : o.t === "text" ? [{ k: "text", at: at(o.x, o.y - o.size * 0.35), s: o.text, h: o.size * 0.72, rot: 0, mid: true }] : []);
    }
  }
}
/** The edges of a solid, in three dimensions. */
export const edges3 = (e: Solid): P3[][] => (e.faces.length ? outline(e) : e.wire ?? []);
/** How big a solid is: its three sizes, how far it is off the floor and what it holds. */
export function sizeOfSolid(e: Solid): { w: number; d: number; h: number; z: number; vol: number } { const P = e.faces.length ? e.pts : (e.wire ?? []).flat(), r = [0, 1, 2].map((i) => P.reduce(([a, b], p) => [Math.min(a!, p[i]!), Math.max(b!, p[i]!)], [Infinity, -Infinity])) as [number, number][]; return { w: r[0]![1] - r[0]![0], d: r[1]![1] - r[1]![0], h: r[2]![1] - r[2]![0], z: r[2]![0], vol: e.faces.length ? volumeOf(e) : 0 }; }
const mapSolid = (e: Solid, f: (p: P3) => P3, flip = false): Solid => ({ ...e, pts: e.pts.map(f), faces: flip ? e.faces.map((q) => q.map((l) => [...l].reverse())) : e.faces, ...(e.wire ? { wire: e.wire.map((l) => l.map(f)) } : {}) });
/** Raised, lowered or made taller, from its own bottom. */
export const liftSolid = (e: Solid, z: number, h: number): Solid => { const s = sizeOfSolid(e), k = s.h > 1e-9 ? h / s.h : 1; return mapSolid(e, (p) => [p[0], p[1], z + (p[2] - s.z) * k]); };
export type { P3, Shell }; export { normalOf };
export type Box = { x0: number; y0: number; x1: number; y1: number };
const grow = (b: Box, p: Pt, r = 0) => { b.x0 = Math.min(b.x0, p.x - r); b.y0 = Math.min(b.y0, p.y - r); b.x1 = Math.max(b.x1, p.x + r); b.y1 = Math.max(b.y1, p.y + r); };
const boxes = new WeakMap<Ent, Box>();
export function boxOf(e: Ent): Box {
  const hit = boxes.get(e); if (hit) return hit; const b: Box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const s of shapes(e, (v) => String(Math.round(v)) + "0000")) {
    if (s.k === "path") s.pts.forEach((p) => grow(b, p)); else if (s.k === "fill") s.loops.forEach((l) => l.forEach((p) => grow(b, p))); else if (s.k === "circle") grow(b, s.c, s.r);
    else if (s.k === "arc") { grow(b, polar(s.c, s.r, s.a0)); grow(b, polar(s.c, s.r, s.a1)); for (const q of [0, 90, 180, 270]) if (onArc(s, q)) grow(b, polar(s.c, s.r, q)); }
    else { const w = width(s.s, s.h), a = s.mid ? polar(s.at, w / 2, s.rot + 180) : s.at, z = polar(a, w, s.rot); for (const p of [a, z]) { grow(b, p); grow(b, polar(p, s.h * (s.mid ? 0.5 : 1), s.rot + 90)); if (s.mid) grow(b, polar(p, s.h * 0.5, s.rot - 90)); } }
  }
  if (e.t === "hatch") e.loops.forEach((l) => l.forEach((p) => grow(b, p))); boxes.set(e, b); return b;
}
export function extents(ents: Ent[]): Box | null { if (!ents.length) return null; const b: Box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }; for (const e of ents) { const q = boxOf(e); if (!Number.isFinite(q.x0)) continue; grow(b, { x: q.x0, y: q.y0 }); grow(b, { x: q.x1, y: q.y1 }); } return Number.isFinite(b.x0) ? b : null; }

/** A move, turn, scale or mirror. */
export type Xf = { k: "move"; d: Pt } | { k: "rotate"; c: Pt; deg: number } | { k: "scale"; c: Pt; f: number } | { k: "mirror"; a: Pt; b: Pt };
export function xform<T extends Ent>(e: T, x: Xf): T {
  const ma = x.k === "mirror" ? deg(x.a, x.b) : 0;
  const p = (q: Pt): Pt => { if (x.k === "move") return add(q, x.d); if (x.k === "scale") return add(x.c, mul(sub(q, x.c), x.f)); if (x.k === "rotate") return polar(x.c, dist(q, x.c), deg(x.c, q) + x.deg); return polar(x.a, dist(q, x.a), 2 * ma - deg(x.a, q)); };
  const f = x.k === "scale" ? x.f : 1, turn = (d: number) => (x.k === "rotate" ? d + x.deg : x.k === "mirror" ? 2 * ma - d : d), E = e as Ent;
  switch (E.t) {
    case "line": return { ...E, a: p(E.a), b: p(E.b) } as unknown as T;
    case "pline": return { ...E, pts: E.pts.map(p) } as unknown as T;
    case "circle": return { ...E, c: p(E.c), r: E.r * f } as unknown as T;
    case "arc": return { ...E, c: p(E.c), r: E.r * f, a0: norm(x.k === "mirror" ? turn(E.a1) : turn(E.a0)), a1: norm(x.k === "mirror" ? turn(E.a0) : turn(E.a1)) } as unknown as T;
    // lettering stays readable when mirrored: it moves but does not flip
    case "text": { if (x.k !== "mirror") return { ...E, at: p(E.at), h: E.h * f, rot: norm(turn(E.rot)) } as unknown as T; const w = width(E.s, E.h), z = p(polar(E.at, w, E.rot)), a = p(E.at), r = norm(turn(E.rot)), back = r > 90.001 && r <= 270.001; return { ...E, at: back ? z : a, rot: back ? norm(r + 180) : r } as unknown as T; }
    case "dim": { const dir = E.dir === "al" || x.k === "move" || x.k === "scale" ? E.dir : ((q) => (q % 180 === 0 ? E.dir : q % 90 === 0 ? (E.dir === "h" ? "v" : "h") : "al"))(Math.round(norm(x.k === "rotate" ? x.deg : 2 * ma) * 1000) / 1000); return { ...E, a: p(E.a), b: p(E.b), at: p(E.at), h: E.h * f, dir } as unknown as T; }
    case "sym": return { ...E, at: p(E.at), r: E.r * f, rot: norm(turn(E.rot)) } as unknown as T;
    case "hatch": return { ...E, loops: E.loops.map((l) => l.map(p)), sc: E.sc * f, ang: norm(x.k === "mirror" ? 2 * ma - E.ang : turn(E.ang)) } as unknown as T;
    case "leader": return { ...E, pts: E.pts.map(p), h: E.h * f } as unknown as T;
    // a table stays level: turning or mirroring moves its middle
    case "table": { const W = E.cols.reduce((q, c) => q + c, 0), H = E.rows.length * E.rowH, m = p({ x: E.at.x + W / 2, y: E.at.y - H / 2 }); return { ...E, at: { x: m.x - (W * f) / 2, y: m.y + (H * f) / 2 }, cols: E.cols.map((c) => c * f), rowH: E.rowH * f, h: E.h * f } as unknown as T; }
    case "solid": return mapSolid(E, (q) => { const w = p({ x: q[0], y: q[1] }); return [w.x, w.y, q[2] * f]; }, x.k === "mirror") as unknown as T;
    case "ins": return { ...E, at: p(E.at), sx: E.sx * f, sy: E.sy * f * (x.k === "mirror" ? -1 : 1), rot: norm(turn(E.rot)) } as unknown as T;
  }
}
export const visible = (d: Drawing): Ent[] => { const on = new Set(d.layers.filter((l) => l.on).map((l) => l.name)); return d.ents.filter((e) => on.has(e.layer)); };
export const editable = (d: Drawing): Ent[] => { const ok = new Set(d.layers.filter((l) => l.on && !l.locked).map((l) => l.name)); return d.ents.filter((e) => ok.has(e.layer)); };
export const colorOf = (d: Drawing, e: Ent) => d.layers.find((l) => l.name === e.layer)?.color ?? "#111827";

const okPt = (p: unknown): p is Pt => !!p && typeof p === "object" && [(p as Pt).x, (p as Pt).y].every((v) => typeof v === "number" && Number.isFinite(v) && Math.abs(v) < 1e9);
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const okLt = (v: unknown): v is LType => typeof v === "string" && Object.hasOwn(LTYPES, v), pos = (v: unknown): v is number => num(v) && v > 0;
/** For keeping on the device: each block is written once, and pieces that use it point to it by number. */
export function packDrawing(d: Drawing): unknown {
  const blocks: Block[] = [], at = new Map<Block, number>(), out: object[] = [], add = (b: Block): number => { const h = at.get(b); if (h !== undefined) return h; const ents = b.ents.map(one), n = blocks.length; blocks.push(b); at.set(b, n); out.push({ ...b, ents }); return n; }, one = (e: Ent): object => (e.t === "ins" ? { ...e, b: add(e.b) } : e);
  const ents = d.ents.map(one); (d.blocks ?? []).forEach(add); return { ...d, ents, blocks: out, named: (d.blocks ?? []).map((b) => at.get(b)) };
}
/** A drawing read back from storage or a file: anything malformed is dropped. */
export function cleanDrawing(v: unknown): Drawing | null {
  const o = v as (Drawing & { named?: unknown }) | null; if (!o || typeof o !== "object" || !Array.isArray(o.layers) || !Array.isArray(o.ents)) return null;
  const layers = o.layers.filter((l) => l && typeof l.name === "string" && l.name).map((l) => ({ name: l.name.slice(0, 120), color: /^#[0-9a-f]{6}$/i.test(l.color) ? l.color : "#111827", on: l.on !== false, ...(l.locked ? { locked: true } : {}), ...(okLt(l.lt) ? { lt: l.lt } : {}) })); if (!layers.length) return null;
  const names = new Set(layers.map((l) => l.name)), blocks: (Block | null)[] = [];
  const good = (e: Ent, inBlock: boolean): Ent | null => {
    if (!e || typeof e !== "object" || typeof e.layer !== "string" || (!inBlock && !names.has(e.layer))) return null; let ok = false, b: Block | undefined;
    switch (e.t) { case "line": ok = okPt(e.a) && okPt(e.b); break; case "pline": ok = Array.isArray(e.pts) && e.pts.length > 1 && e.pts.every(okPt); break; case "circle": ok = okPt(e.c) && pos(e.r); break; case "arc": ok = okPt(e.c) && pos(e.r) && num(e.a0) && num(e.a1); break;
      case "text": ok = okPt(e.at) && typeof e.s === "string" && pos(e.h) && num(e.rot); break; case "dim": ok = okPt(e.a) && okPt(e.b) && okPt(e.at) && ["h", "v", "al"].includes(e.dir) && pos(e.h); break; case "sym": ok = okPt(e.at) && typeof e.spec === "string" && pos(e.r) && num(e.rot); break;
      case "hatch": ok = Array.isArray(e.loops) && e.loops.length > 0 && e.loops.every((l) => Array.isArray(l) && l.length > 2 && l.every(okPt)) && Object.hasOwn(PATTERNS, e.pat) && pos(e.sc) && num(e.ang); break; case "leader": ok = Array.isArray(e.pts) && e.pts.length > 1 && e.pts.every(okPt) && typeof e.s === "string" && pos(e.h); break;
      case "table": ok = okPt(e.at) && Array.isArray(e.cols) && e.cols.length > 0 && e.cols.every(pos) && pos(e.rowH) && pos(e.h) && Array.isArray(e.rows) && e.rows.every((r) => Array.isArray(r) && r.every((c) => typeof c === "string")); break;
      case "solid": { const p3 = (p: unknown) => Array.isArray(p) && p.length === 3 && p.every((v) => num(v) && Math.abs(v) < 1e9), n = Array.isArray(e.pts) ? e.pts.length : 0, wire = Array.isArray(e.wire) ? e.wire.filter((l) => Array.isArray(l) && l.length > 1 && l.every(p3)) : []; ok = Array.isArray(e.pts) && e.pts.every(p3) && Array.isArray(e.faces) && e.faces.every((f) => Array.isArray(f) && f.length > 0 && f.every((l) => Array.isArray(l) && l.length > 2 && l.every((i) => Number.isInteger(i) && i >= 0 && i < n))) && (e.faces.length > 3 || wire.length > 0); break; }
      case "ins": { const n = e.b as unknown; b = typeof n === "number" ? blocks[n] ?? undefined : undefined; ok = !!b && okPt(e.at) && num(e.sx) && num(e.sy) && e.sx !== 0 && e.sy !== 0 && num(e.rot); break; } }
    if (!ok) return null; const c = { ...e, id: eid(), ...(b ? { b } : {}) } as Ent; if (c.lt !== undefined && c.lt !== "" && !okLt(c.lt)) delete c.lt; if (c.z !== undefined && !num(c.z)) delete c.z; if (c.ht !== undefined && !num(c.ht)) delete c.ht; return c;
  };
  // a block is written before anything that uses it, so one pass is enough and nothing can hold itself
  for (const b of Array.isArray(o.blocks) ? (o.blocks as Block[]) : []) blocks.push(b && typeof b.name === "string" && Array.isArray(b.ents) ? { name: b.name.slice(0, 120), ents: b.ents.map((e) => good(e, true)).filter((e): e is Ent => !!e), ...(typeof b.file === "string" ? { file: b.file.slice(0, 200) } : {}) } : null);
  const ents = o.ents.map((e) => good(e, false)).filter((e): e is Ent => !!e), named = (Array.isArray(o.named) ? o.named : []).map((n) => blocks[n as number]).filter((b): b is Block => !!b);
  const sheets = (Array.isArray(o.sheets) ? o.sheets : []).filter((s) => s && typeof s.size === "string" && Array.isArray(s.views)).map((s) => ({ id: eid(), size: s.size, number: String(s.number ?? "").slice(0, 20), title: String(s.title ?? "").slice(0, 120), views: s.views.filter((w) => w && num(w.x) && num(w.y) && pos(w.w) && pos(w.h) && okPt(w.c) && pos(w.fpi)).map((w) => ({ id: eid(), x: w.x, y: w.y, w: w.w, h: w.h, c: w.c, fpi: w.fpi, note: String(w.note ?? "").slice(0, 80) })) }));
  return { layers, ents, current: names.has(o.current) ? o.current : layers[0]!.name, ...(named.length ? { blocks: named } : {}), ...(sheets.length ? { sheets } : {}), ...(pos(o.lts) ? { lts: o.lts } : {}) };
}
export { insideLoops };
