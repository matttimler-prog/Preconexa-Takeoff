/** A 2D drawing in inches, y up, the way DXF files hold it. Everything is plain data; edits return a new drawing. */
import type { Pt } from "../measure";
import { drawStd, type Op } from "../flatten";

export type { Pt };
export type LayerDef = { name: string; color: string; on: boolean; locked?: boolean };
type Base = { id: string; layer: string };
export type Line = Base & { t: "line"; a: Pt; b: Pt };
export type PLine = Base & { t: "pline"; pts: Pt[]; closed: boolean };
export type Circle = Base & { t: "circle"; c: Pt; r: number };
/** Counter-clockwise from a0 to a1, degrees. */
export type Arc = Base & { t: "arc"; c: Pt; r: number; a0: number; a1: number };
export type Text = Base & { t: "text"; at: Pt; s: string; h: number; rot: number };
/** Measures a to b. `at` is a point the dimension line passes through. dir: h and v measure straight across or up. */
export type Dim = Base & { t: "dim"; a: Pt; b: Pt; at: Pt; dir: "h" | "v" | "al"; h: number };
export type Sym = Base & { t: "sym"; name: string; spec: string; at: Pt; r: number; rot: number };
export type Ent = Line | PLine | Circle | Arc | Text | Dim | Sym;
export type Drawing = { layers: LayerDef[]; ents: Ent[]; current: string };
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

/** A dimension's drawn parts: two extension lines, the dimension line, and what it reads. */
export function dimParts(d: Pick<Dim, "a" | "b" | "at" | "dir">): { p: Pt; q: Pt; value: number; mid: Pt; rot: number } {
  if (d.dir === "h") { const p = { x: d.a.x, y: d.at.y }, q = { x: d.b.x, y: d.at.y }; return { p, q, value: Math.abs(q.x - p.x), mid: lerp(p, q, 0.5), rot: 0 }; }
  if (d.dir === "v") { const p = { x: d.at.x, y: d.a.y }, q = { x: d.at.x, y: d.b.y }; return { p, q, value: Math.abs(q.y - p.y), mid: lerp(p, q, 0.5), rot: 90 }; }
  const u = sub(d.b, d.a), L = len(u) || 1, nrm = { x: -u.y / L, y: u.x / L }, o = (d.at.x - d.a.x) * nrm.x + (d.at.y - d.a.y) * nrm.y, p = add(d.a, mul(nrm, o)), q = add(d.b, mul(nrm, o));
  let rot = deg(p, q); if (rot > 90 + 1e-6) rot -= 180; if (rot <= -90 + 1e-6) rot += 180; return { p, q, value: L, mid: lerp(p, q, 0.5), rot };
}

export type Shape = { k: "path"; pts: Pt[]; closed: boolean; fill?: boolean; solid?: boolean } | { k: "circle"; c: Pt; r: number; fill?: boolean; solid?: boolean } | { k: "arc"; c: Pt; r: number; a0: number; a1: number } | { k: "text"; at: Pt; s: string; h: number; rot: number; mid?: boolean };
const width = (s: string, h: number) => s.length * h * 0.62;
/** Everything reduced to lines, arcs and lettering. The screen, the PDF and the DXF all draw from this. */
export function shapes(e: Ent, fmt: (n: number) => string): Shape[] {
  switch (e.t) {
    case "line": return [{ k: "path", pts: [e.a, e.b], closed: false }];
    case "pline": return [{ k: "path", pts: e.pts, closed: e.closed }];
    case "circle": return [{ k: "circle", c: e.c, r: e.r }];
    case "arc": return [{ k: "arc", c: e.c, r: e.r, a0: e.a0, a1: e.a1 }];
    case "text": return e.s.split("\n").map((s, i) => ({ k: "text" as const, at: add(e.at, polar({ x: 0, y: 0 }, i * e.h * 1.5, e.rot - 90)), s, h: e.h, rot: e.rot }));
    case "dim": {
      const d = dimParts(e), out: Shape[] = [], tick = e.h * 0.5, r = (d.rot * Math.PI) / 180;
      for (const [o, p] of [[e.a, d.p], [e.b, d.q]] as const) { const L = dist(o, p); if (L > e.h * 0.4) out.push({ k: "path", pts: [lerp(o, p, (e.h * 0.4) / L), lerp(o, p, 1 + (e.h * 0.5) / L)], closed: false }); out.push({ k: "path", pts: [polar(p, tick, d.rot + 45), polar(p, tick, d.rot + 225)], closed: false }); }
      return [...out, { k: "path", pts: [d.p, d.q], closed: false }, { k: "text", at: { x: d.mid.x - Math.sin(r) * e.h * 0.9, y: d.mid.y + Math.cos(r) * e.h * 0.9 }, s: fmt(d.value), h: e.h, rot: d.rot, mid: true }];
    }
    case "sym": {
      const ops: Op[] = []; drawStd(ops, e.spec, { x: 0, y: 0 }, e.r, -e.rot, "#000000"); const at = (x: number, y: number): Pt => ({ x: e.at.x + x, y: e.at.y - y }); // symbols are drawn y down
      return ops.flatMap((o): Shape[] => o.t === "poly" ? [{ k: "path", pts: o.pts.map((p) => at(p.x, p.y)), closed: o.closed, fill: o.closed, solid: o.closed && o.fill === "#000000" }] : o.t === "ellipse" ? [{ k: "circle", c: at(o.cx, o.cy), r: o.rx, fill: true, solid: o.fill === "#000000" }] : o.t === "text" ? [{ k: "text", at: at(o.x, o.y - o.size * 0.35), s: o.text, h: o.size * 0.72, rot: 0, mid: true }] : []);
    }
  }
}
export type Box = { x0: number; y0: number; x1: number; y1: number };
const grow = (b: Box, p: Pt, r = 0) => { b.x0 = Math.min(b.x0, p.x - r); b.y0 = Math.min(b.y0, p.y - r); b.x1 = Math.max(b.x1, p.x + r); b.y1 = Math.max(b.y1, p.y + r); };
const boxes = new WeakMap<Ent, Box>();
export function boxOf(e: Ent): Box {
  const hit = boxes.get(e); if (hit) return hit; const b: Box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const s of shapes(e, (v) => String(Math.round(v)) + "0000")) {
    if (s.k === "path") s.pts.forEach((p) => grow(b, p)); else if (s.k === "circle") grow(b, s.c, s.r);
    else if (s.k === "arc") { grow(b, polar(s.c, s.r, s.a0)); grow(b, polar(s.c, s.r, s.a1)); for (const q of [0, 90, 180, 270]) if (onArc(s, q)) grow(b, polar(s.c, s.r, q)); }
    else { const w = width(s.s, s.h), a = s.mid ? polar(s.at, w / 2, s.rot + 180) : s.at, z = polar(a, w, s.rot); for (const p of [a, z]) { grow(b, p); grow(b, polar(p, s.h * (s.mid ? 0.5 : 1), s.rot + 90)); if (s.mid) grow(b, polar(p, s.h * 0.5, s.rot - 90)); } }
  }
  boxes.set(e, b); return b;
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
  }
}
export const visible = (d: Drawing): Ent[] => { const on = new Set(d.layers.filter((l) => l.on).map((l) => l.name)); return d.ents.filter((e) => on.has(e.layer)); };
export const editable = (d: Drawing): Ent[] => { const ok = new Set(d.layers.filter((l) => l.on && !l.locked).map((l) => l.name)); return d.ents.filter((e) => ok.has(e.layer)); };
export const colorOf = (d: Drawing, e: Ent) => d.layers.find((l) => l.name === e.layer)?.color ?? "#111827";

const okPt = (p: unknown): p is Pt => !!p && typeof p === "object" && [(p as Pt).x, (p as Pt).y].every((v) => typeof v === "number" && Number.isFinite(v) && Math.abs(v) < 1e9);
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
/** A drawing read back from storage or a file: anything malformed is dropped. */
export function cleanDrawing(v: unknown): Drawing | null {
  const o = v as Drawing | null; if (!o || typeof o !== "object" || !Array.isArray(o.layers) || !Array.isArray(o.ents)) return null;
  const layers = o.layers.filter((l) => l && typeof l.name === "string" && l.name).map((l) => ({ name: l.name.slice(0, 120), color: /^#[0-9a-f]{6}$/i.test(l.color) ? l.color : "#111827", on: l.on !== false, ...(l.locked ? { locked: true } : {}) })); if (!layers.length) return null;
  const names = new Set(layers.map((l) => l.name)), ents = o.ents.filter((e) => {
    if (!e || typeof e !== "object" || !names.has(e.layer)) return false;
    switch (e.t) { case "line": return okPt(e.a) && okPt(e.b); case "pline": return Array.isArray(e.pts) && e.pts.length > 1 && e.pts.every(okPt); case "circle": return okPt(e.c) && num(e.r) && e.r > 0; case "arc": return okPt(e.c) && num(e.r) && e.r > 0 && num(e.a0) && num(e.a1);
      case "text": return okPt(e.at) && typeof e.s === "string" && num(e.h) && e.h > 0 && num(e.rot); case "dim": return okPt(e.a) && okPt(e.b) && okPt(e.at) && ["h", "v", "al"].includes(e.dir) && num(e.h) && e.h > 0; case "sym": return okPt(e.at) && typeof e.spec === "string" && num(e.r) && e.r > 0 && num(e.rot); default: return false; } }).map((e) => ({ ...e, id: eid() }));
  return { layers, ents, current: names.has(o.current) ? o.current : layers[0]!.name };
}
