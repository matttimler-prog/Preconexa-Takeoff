/** DXF in and out. Writes the AutoCAD R12 text format, which every CAD program opens. Reads text DXF of any release. */
import { add, boxOf, eid, extents, norm, polar, shapes, type Draft, type Drawing, type Ent, type LayerDef, type Pt, type Shape, LTS, LTYPES, type LType, type Block, type Ins, edges3, type P3 } from "./model";
import { fromSat, satCode } from "./brep";
import { fillPieces, patNamed } from "./hatch";

const ACI: [number, string][] = [[1, "#ff0000"], [2, "#ffff00"], [3, "#00ff00"], [4, "#00ffff"], [5, "#0000ff"], [6, "#ff00ff"], [7, "#111827"], [8, "#808080"], [9, "#c0c0c0"], [30, "#ff7f00"], [34, "#994c00"], [40, "#ffbf00"], [94, "#009900"], [96, "#007f00"], [140, "#00bfff"], [150, "#007fff"], [160, "#003fff"], [172, "#000099"], [190, "#7f00ff"], [200, "#bf00ff"], [210, "#ff00ff"], [240, "#ff003f"], [250, "#333333"], [251, "#505050"], [252, "#696969"], [253, "#828282"]];
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
export const toAci = (hex: string) => { const a = rgb(hex); let b = 7, d = Infinity; for (const [n, h] of ACI) { const c = rgb(h), k = c.reduce((s, v, i) => s + (v - a[i]!) ** 2, 0); if (k < d) { d = k; b = n; } } return b; };
/** The nearest of our dash patterns to a linetype named in a file. */
export function ltNamed(s: string): LType | "" { const k = s.trim().toUpperCase(); if (!k || k === "CONTINUOUS" || k === "BYLAYER" || k === "BYBLOCK") return ""; if (k in LTYPES) return k as LType; return /PHANTOM|DIVIDE/.test(k) ? "PHANTOM" : /CENTER|CENTRE/.test(k) ? "CENTER" : /HIDDEN/.test(k) ? "HIDDEN" : /DASHDOT|DASH_DOT|DOT_DASH|W100|BORDER/.test(k) ? "DASHDOT" : /DOT/.test(k) ? "DOT" : /DASH|W0[0-9]0/.test(k) ? "DASHED" : ""; }
/** A color that shows on white. */
export function fromAci(n: number): string {
  const k = Math.abs(n); const hit = ACI.find((c) => c[0] === k); if (hit) return k === 2 ? "#a16207" : k === 3 ? "#15803d" : k === 4 ? "#0e7490" : k === 9 ? "#808080" : hit[1]; if (k < 10 || k > 249) return "#111827";
  const hue = ((k - 10) - ((k - 10) % 10)) * 1.5, v = [0.85, 0.85, 0.6, 0.6, 0.5, 0.5, 0.4, 0.4, 0.25, 0.25][k % 10]!, f = (q: number) => { const t = (q + hue / 60) % 6; return Math.round(255 * v * (1 - Math.max(0, Math.min(1, Math.min(t, 4 - t))))); }; return `#${[f(5), f(3), f(1)].map((x) => x.toString(16).padStart(2, "0")).join("")}`;
}
export const cleanName = (s: string) => (s.replace(/[<>/\\":;?*|=,`]/g, "-").replace(/[^\x20-\x7e]/g, "").trim() || "0").slice(0, 120);
export const cadText = (s: string) => [...s.replace(/%/g, "%%%")].map((c) => { const k = c.codePointAt(0)!; return c === "°" ? "%%d" : c === "±" ? "%%p" : c === "Ø" || c === "⌀" ? "%%c" : k < 32 ? " " : k > 126 ? `\\U+${k.toString(16).toUpperCase().padStart(4, "0")}` : c; }).join("");

/** Everything drawn, and everything inside the blocks it uses, each block once. */
export function deep(ents: Ent[]): Ent[] { const seen = new Set<Block>(), out: Ent[] = [], go = (l: Ent[]) => { for (const e of l) { out.push(e); if (e.t === "ins" && !seen.has(e.b)) { seen.add(e.b); go(e.b.ents); } } }; go(ents); return out; }
/** Blocks in use, inner ones first, each with a name no other block or symbol has. */
export function namedBlocks(ents: Ent[], taken: Iterable<string>): Map<Block, string> {
  const used = new Set([...taken].map((s) => s.toUpperCase())), out = new Map<Block, string>(), go = (l: Ent[]) => { for (const e of l) if (e.t === "ins" && !out.has(e.b)) { go(e.b.ents); if (out.has(e.b)) continue; const base = cleanName(e.b.name).toUpperCase().replace(/^\*/, "").replace(/[^A-Z0-9_-]+/g, "_").slice(0, 26) || "BLOCK"; let n = base, i = 2; while (used.has(n)) n = `${base}_${i++}`; used.add(n); out.set(e.b, n); } }; go(ents); return out;
}
/** Each electrical symbol is a real block, one unit in radius, so it can be edited or swapped once in CAD. Keyed by name and shape. */
export function symbolBlocks(ents: Ent[]): Map<string, string> {
  const blocks = new Map<string, string>(); for (const e of deep(ents)) if (e.t === "sym" && !blocks.has(`${e.name}|${e.spec}`)) { const base = cleanName(e.name).toUpperCase().replace(/[^A-Z0-9_-]+/g, "_").slice(0, 26) || "SYMBOL"; let n = base, i = 2; while ([...blocks.values()].includes(n)) n = `${base}_${i++}`; blocks.set(`${e.name}|${e.spec}`, n); }
  return blocks;
}
/** What one symbol block draws. */
export const symbolShapes = (key: string, fmt: (n: number) => string) => shapes({ id: "", layer: "0", t: "sym", name: "", spec: key.slice(key.lastIndexOf("|") + 1), at: { x: 0, y: 0 }, r: 1, rot: 0 }, fmt);

export function writeDxf(d: Drawing, fmt: (n: number) => string): string {
  const o: string[] = [], g = (c: number, v: string | number) => { o.push(String(c), typeof v === "number" ? (Number.isInteger(v) ? String(v) : String(+v.toFixed(8))) : v); }, pt = (p: Pt, c = 10) => { g(c, p.x + 0); g(c + 10, p.y + 0); g(c + 20, 0); };
  const real = (c: number, v: number) => o.push(String(c), Number.isInteger(v) ? `${v}.0` : String(+v.toFixed(8)));
  const nameOf = new Map(d.layers.map((l) => [l.name, cleanName(l.name)])), lts = d.lts ?? LTS;
  type Extra = { lt?: LType | ""; z?: number; ht?: number };
  const put = (s: Shape, on: string, x: Extra = {}) => {
    const layer = s.on ? nameOf.get(s.on) ?? cleanName(s.on) : on, lt = s.lt ?? x.lt, pt = (p: Pt, c = 10) => { g(c, p.x + 0); g(c + 10, p.y + 0); g(c + 20, x.z ?? 0); }, g = (c: number, v: string | number) => { g0(c, v); if (c === 8 && !inner) { if (lt !== undefined) g0(6, lt || "CONTINUOUS"); if (x.ht) real(39, x.ht); } }; let inner = false;
    if (s.k === "fill") { for (const q of fillPieces(s.loops)) { g(0, "SOLID"); g(8, layer); pt(q[0]!); pt(q[1]!, 11); pt(q[3]!, 12); pt(q[2]!, 13); } return; }
    if ((s.k === "path" || s.k === "circle") && s.solid) put({ k: "fill", loops: [s.k === "path" ? s.pts : Array.from({ length: 24 }, (_, i) => polar(s.c, s.r, i * 15))] }, on, x);
    if (s.k === "circle") { g(0, "CIRCLE"); g(8, layer); pt(s.c); real(40, s.r); }
    else if (s.k === "arc") { g(0, "ARC"); g(8, layer); pt(s.c); real(40, s.r); real(50, norm(s.a0)); real(51, norm(s.a1)); }
    else if (s.k === "text") { g(0, "TEXT"); g(8, layer); pt(s.at); real(40, s.h); g(1, cadText(s.s)); if (s.rot) real(50, s.rot); g(7, "STANDARD"); if (s.mid) { g(72, 1); pt(s.at, 11); g(73, 2); } }
    else if (s.pts.length === 2 && !s.closed) { g(0, "LINE"); g(8, layer); pt(s.pts[0]!); pt(s.pts[1]!, 11); }
    else { g(0, "POLYLINE"); g(8, layer); g(66, 1); pt({ x: 0, y: 0 }); g(70, s.closed ? 1 : 0); inner = true; for (const p of s.pts) { g(0, "VERTEX"); g(8, layer); pt(p); } g(0, "SEQEND"); g(8, layer); }
  };
  const g0 = g;
  const b = extents(d.ents) ?? { x0: 0, y0: 0, x1: 120, y1: 120 }, layers = d.layers.map((l) => ({ ...l, dxf: cleanName(l.name) }));
  const blocks = symbolBlocks(d.ents), own = namedBlocks(d.ents, blocks.values());
  const one = (e: Ent, on: string) => { const x = { lt: e.lt, z: e.z, ht: e.ht }; if (e.t === "solid") { for (const l of edges3(e)) for (let i = 1; i < l.length; i++) { g(0, "LINE"); g(8, on); if (e.lt !== undefined) g(6, e.lt || "CONTINUOUS"); l.slice(i - 1, i + 1).forEach((p, j) => { g(10 + j, p[0]); g(20 + j, p[1]); g(30 + j, p[2]); }); } return; } if (e.t !== "sym" && e.t !== "ins") { for (const s of shapes(e, fmt)) put(s, on, x); return; } g(0, "INSERT"); g(8, on); if (e.lt !== undefined) g(6, e.lt || "CONTINUOUS"); g(2, e.t === "sym" ? blocks.get(`${e.name}|${e.spec}`)! : own.get(e.b)!); g(10, e.at.x); g(20, e.at.y); g(30, e.z ?? 0); const sx = e.t === "sym" ? e.r : e.sx, sy = e.t === "sym" ? e.r : e.sy; real(41, sx); real(42, sy); real(43, Math.abs(sx)); real(50, norm(e.rot)); };
  g(0, "SECTION"); g(2, "HEADER"); g(9, "$ACADVER"); g(1, "AC1009"); g(9, "$EXTMIN"); pt({ x: b.x0, y: b.y0 }); g(9, "$EXTMAX"); pt({ x: b.x1, y: b.y1 }); g(9, "$LUNITS"); g(70, 4); g(9, "$LUPREC"); g(70, 4); g(9, "$LTSCALE"); real(40, lts); g(0, "ENDSEC");
  g(0, "SECTION"); g(2, "TABLES"); g(0, "TABLE"); g(2, "LTYPE"); g(70, 7); g(0, "LTYPE"); g(2, "CONTINUOUS"); g(70, 0); g(3, "Solid line"); g(72, 65); g(73, 0); real(40, 0); for (const [n, t] of Object.entries(LTYPES)) { g(0, "LTYPE"); g(2, n); g(70, 0); g(3, t.label); g(72, 65); g(73, t.d.length); real(40, t.d.reduce((q: number, v) => q + Math.abs(v), 0)); for (const v of t.d) real(49, v); } g(0, "ENDTAB");
  const all = layers.some((l) => l.dxf === "0") ? layers : [{ dxf: "0", color: "#111827", on: true, locked: false, lt: undefined }, ...layers]; g(0, "TABLE"); g(2, "LAYER"); g(70, all.length); for (const l of all) { g(0, "LAYER"); g(2, l.dxf); g(70, l.locked ? 4 : 0); g(62, l.on ? toAci(l.color) : -toAci(l.color)); g(6, l.lt ?? "CONTINUOUS"); } g(0, "ENDTAB");
  g(0, "TABLE"); g(2, "STYLE"); g(70, 1); g(0, "STYLE"); g(2, "STANDARD"); g(70, 0); real(40, 0); real(41, 1); real(50, 0); g(71, 0); real(42, 6); g(3, "arial.ttf"); g(4, ""); g(0, "ENDTAB"); g(0, "ENDSEC");
  g(0, "SECTION"); g(2, "BLOCKS"); for (const [key, n] of blocks) { g(0, "BLOCK"); g(8, "0"); g(2, n); g(70, 0); pt({ x: 0, y: 0 }); g(3, n); for (const s of symbolShapes(key, fmt)) put(s, "0"); g(0, "ENDBLK"); g(8, "0"); } for (const [q, n] of own) { g(0, "BLOCK"); g(8, "0"); g(2, n); g(70, 0); pt({ x: 0, y: 0 }); g(3, n); for (const e of q.ents) one(e, nameOf.get(e.layer) ?? cleanName(e.layer)); g(0, "ENDBLK"); g(8, "0"); } g(0, "ENDSEC");
  g(0, "SECTION"); g(2, "ENTITIES"); for (const e of d.ents) one(e, nameOf.get(e.layer) ?? "0"); g(0, "ENDSEC"); g(0, "EOF");
  return o.join("\r\n") + "\r\n";
}

export type G = [number, string];
/** What either kind of file comes down to before it is drawn: records of numbered values, the way DXF writes them. */
export type RawFile = { vars: Map<string, string>; layers: LayerDef[]; blocks: Map<string, { base: Pt; ents: Raw[] }>; main: Raw[]; skipped: Record<string, number> };
export type Raw = { type: string; g: G[]; kids: Raw[] };
type M = { a: number; b: number; c: number; d: number; e: number; f: number };
const I: M = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }, ap = (m: M, p: Pt): Pt => ({ x: m.a * p.x + m.c * p.y + m.e, y: m.b * p.x + m.d * p.y + m.f }), by = (m: M, n: M): M => ({ a: m.a * n.a + m.c * n.b, b: m.b * n.a + m.d * n.b, c: m.a * n.c + m.c * n.d, d: m.b * n.c + m.d * n.d, e: m.a * n.e + m.c * n.f + m.e, f: m.b * n.e + m.d * n.f + m.f });
const UNIT: Record<number, number> = { 1: 1, 2: 12, 4: 1 / 25.4, 5: 1 / 2.54, 6: 1000 / 25.4, 8: 1e-6, 9: 0.001, 10: 36, 14: 10 / 2.54 };
/** Inches in one unit of the drawing. */
export const unitOf = (vars: Map<string, string>) => UNIT[Number(vars.get("$INSUNITS") ?? "0")] ?? 1;
export type DxfRead = { drawing: Drawing; skipped: Record<string, number>; units: string; count: number };
export class DxfError extends Error {}

export function readDxf(text: string): DxfRead {
  if (/^AC10\d\d/.test(text)) throw new DxfError("That is a DWG file. Save it as DXF in your CAD program, then open the DXF here.");
  if (text.startsWith("AutoCAD Binary DXF")) throw new DxfError("That is a binary DXF. Save it again as a text (ASCII) DXF.");
  const L = text.split(/\r\n|\n|\r/), gs: G[] = []; for (let i = 0; i + 1 < L.length; i += 2) { const c = Number(L[i]!.trim()); if (!Number.isInteger(c)) { if (gs.length) break; throw new DxfError("That file isn't a DXF drawing."); } gs.push([c, L[i + 1]!]); }
  if (!gs.some(([c, v]) => c === 0 && v.trim() === "SECTION")) throw new DxfError("That file isn't a DXF drawing.");
  const vars = new Map<string, string>(), layers: LayerDef[] = [], blocks = new Map<string, { base: Pt; ents: Raw[] }>(), main: Raw[] = [], skipped: Record<string, number> = {};
  let sec = "", i = 0, blk: { base: Pt; ents: Raw[] } | null = null, open: Raw | null = null;
  while (i < gs.length) {
    const [c, v0] = gs[i]!, v = v0.trim();
    if (c === 9 && sec === "HEADER") { vars.set(v, gs[i + 1]?.[1].trim() ?? ""); i += 2; continue; }
    if (c !== 0) { i++; continue; }
    if (v === "SECTION") { sec = gs[i + 1]?.[1].trim() ?? ""; i += 2; continue; } if (v === "ENDSEC") { sec = ""; i++; continue; } if (v === "EOF") break;
    const g: G[] = []; i++; while (i < gs.length && gs[i]![0] !== 0) { if (sec === "HEADER" && gs[i]![0] === 9) break; g.push(gs[i]!); i++; }
    if (sec === "TABLES" && v === "LAYER") { const n = get(g, 2).trim(), ci = num(g, 62, 7), tc = g.find((x) => x[0] === 420); if (n && !layers.some((l) => l.name === n)) layers.push({ name: n, color: tc ? `#${(Number(tc[1]) & 0xffffff).toString(16).padStart(6, "0")}` : fromAci(ci), on: ci >= 0 && !(num(g, 70) & 1), ...(num(g, 70) & 4 ? { locked: true } : {}), ...(ltNamed(get(g, 6)) ? { lt: ltNamed(get(g, 6)) as LType } : {}) }); }
    else if (sec === "BLOCKS" && v === "BLOCK") { blk = { base: { x: num(g, 10), y: num(g, 20) }, ents: [] }; blocks.set(get(g, 2).trim().toUpperCase(), blk); open = null; } else if (sec === "BLOCKS" && v === "ENDBLK") { blk = null; open = null; }
    else if (sec === "ENTITIES" || (sec === "BLOCKS" && blk)) { const r: Raw = { type: v, g, kids: [] }; if (v === "SEQEND") { open = null; continue; } if ((v === "VERTEX" || v === "ATTRIB") && open) { open.kids.push(r); continue; } open = v === "POLYLINE" || (v === "INSERT" && num(g, 66) === 1) ? r : null; if (num(g, 67) === 1) continue; (sec === "ENTITIES" ? main : blk!.ents).push(r); }
  }
  return buildDrawing({ vars, layers, blocks, main, skipped });
}
const get = (g: G[], c: number, d = "") => g.find((x) => x[0] === c)?.[1] ?? d, num = (g: G[], c: number, d = 0) => { const v = Number(get(g, c, "").trim() || d); return Number.isFinite(v) ? v : d; };
/** The edges of a hatch, each loop as points. */
function hatchLoops(g: G[]): Pt[][] {
  const out: Pt[][] = []; let i = g.findIndex((x) => x[0] === 91); if (i < 0) return out; const n = Number(g[i]![1]); i++; const val = (c: number, d = 0) => { if (g[i]?.[0] === c) return Number(g[i++]![1]); return d; }, xy = (c: number): Pt => ({ x: val(c), y: val(c + 10) });
  for (let p = 0; p < n && i < g.length; p++) {
    while (i < g.length && g[i]![0] !== 92) i++; const flag = val(92), l: Pt[] = [];
    if (flag & 2) { const bul = val(72), closed = val(73, 1), k = val(93), V: { p: Pt; b: number }[] = []; for (let q = 0; q < k && i < g.length; q++) { const z = xy(10); V.push({ p: z, b: bul ? val(42) : 0 }); } l.push(...bulged(V, closed !== 0)); }
    else { const k = val(93); for (let q = 0; q < k && i < g.length; q++) { const t = val(72); if (t === 1) { const a = xy(10), b = xy(11); l.push(a, b); } else if (t === 2) { const c = xy(10), r = val(40); let a0 = val(50), a1 = val(51); const cc = val(73, 1), sw = norm(a1 - a0) || 360, m = Math.max(4, Math.ceil(sw / 7.5)); if (!cc) { a0 = -a0; a1 = -a1; } for (let z = 0; z <= m; z++) l.push(polar(c, r, a0 + ((cc ? sw : -sw) * z) / m)); } else if (t === 3) { const c = xy(10), mj = xy(11), k2 = val(40, 1); let a0 = (val(50) * Math.PI) / 180, a1 = (val(51) * Math.PI) / 180; const cc = val(73, 1); if (a1 <= a0) a1 += 2 * Math.PI; if (!cc) { a0 = -a0; a1 = -a1; } for (let z = 0; z <= 32; z++) { const w = a0 + ((a1 - a0) * z) / 32; l.push({ x: c.x + mj.x * Math.cos(w) - mj.y * k2 * Math.sin(w), y: c.y + mj.y * Math.cos(w) + mj.x * k2 * Math.sin(w) }); } } else { const deg4 = val(94, 3); val(73); val(74); const nk = val(95), nc = val(96), K: number[] = [], C: Pt[] = []; for (let z = 0; z < nk; z++) K.push(val(40)); for (let z = 0; z < nc; z++) { C.push(xy(10)); val(42); } if (g[i]?.[0] === 97 && Number(g[i]![1]) > 0 && g[i + 1]?.[0] === 11) { const nf = val(97); for (let z = 0; z < nf; z++) xy(11); val(12); val(22); val(13); val(23); } l.push(...spline(C, K, deg4)); } } }
    const c = l.filter((q, z) => Number.isFinite(q.x + q.y) && (z === 0 || Math.hypot(q.x - l[z - 1]!.x, q.y - l[z - 1]!.y) > 1e-9)); if (c.length > 2 && Math.hypot(c[0]!.x - c[c.length - 1]!.x, c[0]!.y - c[c.length - 1]!.y) < 1e-9) c.pop(); if (c.length > 2 && !(flag & 8)) out.push(c);
  } return out;
}
function bulged(V: { p: Pt; b: number }[], closed: boolean): Pt[] { const out: Pt[] = [], ok = V.filter((q) => Number.isFinite(q.p.x) && Number.isFinite(q.p.y)); ok.forEach((q, j) => { out.push(q.p); const n = ok[j + 1] ?? (closed ? ok[0] : undefined); if (n && Math.abs(q.b) > 1e-9) { const th = 4 * Math.atan(q.b), dx = n.p.x - q.p.x, dy = n.p.y - q.p.y, chord = Math.hypot(dx, dy); if (chord < 1e-9) return; const h = (1 - q.b * q.b) / (4 * q.b), c = { x: (q.p.x + n.p.x) / 2 - dy * h, y: (q.p.y + n.p.y) / 2 + dx * h }, R = Math.hypot(q.p.x - c.x, q.p.y - c.y), s0 = (Math.atan2(q.p.y - c.y, q.p.x - c.x) * 180) / Math.PI, steps = Math.max(2, Math.ceil(Math.abs((th * 180) / Math.PI) / 7.5)); for (let z = 1; z < steps; z++) out.push(polar(c, R, s0 + ((th * 180) / Math.PI) * (z / steps))); } }); return out; }
/** A smooth curve through points, for splines saved without their control points. */
function through(P: Pt[]): Pt[] {
  if (P.length < 3) return P; const n = P.length, t = [0]; for (let i = 1; i < n; i++) t.push(t[i - 1]! + Math.max(1e-9, Math.sqrt(Math.hypot(P[i]!.x - P[i - 1]!.x, P[i]!.y - P[i - 1]!.y))));
  const solve = (v: number[]) => { const a = new Array<number>(n).fill(0), c = new Array<number>(n).fill(0), d = new Array<number>(n).fill(0); for (let i = 1; i < n - 1; i++) { const h0 = t[i]! - t[i - 1]!, h1 = t[i + 1]! - t[i]!, w = 2 * (h0 + h1) - h0 * c[i - 1]!; c[i] = h1 / w; d[i] = (6 * ((v[i + 1]! - v[i]!) / h1 - (v[i]! - v[i - 1]!) / h0) - h0 * d[i - 1]!) / w; } for (let i = n - 2; i > 0; i--) a[i] = d[i]! - c[i]! * a[i + 1]!; return a; }, X = P.map((p) => p.x), Y = P.map((p) => p.y), A = solve(X), B = solve(Y), out: Pt[] = [P[0]!];
  for (let i = 0; i < n - 1; i++) { const h = t[i + 1]! - t[i]!, at = (v: number[], m: number[], s: number) => (m[i]! * (h - s) ** 3 + m[i + 1]! * s ** 3) / (6 * h) + (v[i]! / h - (m[i]! * h) / 6) * (h - s) + (v[i + 1]! / h - (m[i + 1]! * h) / 6) * s; for (let k = 1; k <= 12; k++) out.push({ x: at(X, A, (h * k) / 12), y: at(Y, B, (h * k) / 12) }); } return out;
}
function spline(C: Pt[], K: number[], p: number): Pt[] { if (!(C.length > p && K.length >= C.length + p + 1)) return []; const lo = K[p]!, hi = K[C.length]!, n = Math.min(400, C.length * 8); return Array.from({ length: n + 1 }, (_, j) => { const t = Math.min(hi - 1e-9 * Math.max(1, Math.abs(hi)), lo + ((hi - lo) * j) / n); let s = p; while (s < C.length - 1 && t >= K[s + 1]!) s++; const D = Array.from({ length: p + 1 }, (_, q) => ({ ...C[q + s - p]! })); for (let a = 1; a <= p; a++) for (let q = p; q >= a; q--) { const w = K[q + 1 + s - a]! - K[q + s - p]!, u = w ? (t - K[q + s - p]!) / w : 0; D[q] = { x: (1 - u) * D[q - 1]!.x + u * D[q]!.x, y: (1 - u) * D[q - 1]!.y + u * D[q]!.y }; } return D[p]!; }); }

export function buildDrawing({ vars, layers, blocks, main, skipped }: RawFile): DxfRead {
  const iu = Number(vars.get("$INSUNITS") ?? "0"), k = UNIT[iu] ?? 1, units = iu === 0 && /^[34]$/.test(vars.get("$LUNITS") ?? "") ? "inches" : iu === 0 || !UNIT[iu] ? "no units set, so read as inches" : ({ 1: "inches", 2: "feet", 4: "millimeters", 5: "centimeters", 6: "meters" } as Record<number, string>)[iu] ?? "converted to inches", top: Ent[] = [], MAX = 150_000, made = new Map<string, Block>(), making = new Set<string>(); let ents = top, count = 0;
  const blockOf = (name: string, depth: number): Block | null => { const have = made.get(name); if (have) return have; const b = blocks.get(name); if (!b || making.has(name)) return null; making.add(name); const was = ents, mine: Ent[] = []; ents = mine; walk(b.ents, by({ ...I, a: k, d: k }, { ...I, e: -b.base.x, f: -b.base.y }), "", depth + 1); ents = was; making.delete(name); const out: Block = { name: name.replace(/^\*/, ""), ents: mine }; made.set(name, out); return out; };
  const layerOf = (g: G[], up: string) => { const n = get(g, 8, "0").trim() || "0", use = n === "0" && up ? up : n; if (!layers.some((l) => l.name === use)) layers.push({ name: use, color: "#111827", on: true }); return use; };
  const say = (t: string) => { skipped[t] = (skipped[t] ?? 0) + 1; };
  const curve = (c: Pt, r: number, a0: number, a1: number) => { const s = norm(a1 - a0) || 360, n = Math.max(4, Math.ceil(s / 7.5)); return Array.from({ length: n + 1 }, (_, j) => polar(c, r, a0 + (s * j) / n)); };
  const plain = (s: string) => s.replace(/%%[dD]/g, "°").replace(/%%[pP]/g, "±").replace(/%%[cC]/g, "Ø").replace(/%%[uUoOkK]/g, "").replace(/%%%/g, "%").replace(/\\U\+([0-9A-Fa-f]{4})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
  const mtext = (s: string) => plain(s.replace(/\\P/g, "\n").replace(/\\~/g, " ").replace(/\\S([^;^/#]*)[\^/#]([^;]*);/g, "$1/$2").replace(/\\[ACcFfHhQTWpKkLlOo][^;\\{}]*;/g, "").replace(/\\[LlOoKk]/g, "").replace(/\\([\\{}])/g, "\u0001$1").replace(/(?<!\u0001)[{}]/g, "").replace(/\u0001/g, "")).trim();
  const walk = (list: Raw[], m: M, up: string, depth: number) => {
    for (const r of list) {
      if (count >= MAX) { say("over the size limit"); return; }
      const g = r.g, flip = num(g, 230, 1) < 0, m1 = flip ? by(m, { ...I, a: -1 }) : m, layer = layerOf(g, up), P = (c = 10): Pt => ({ x: num(g, c), y: num(g, c + 10) }), sx = Math.hypot(m1.a, m1.b), sy = Math.hypot(m1.c, m1.d), det = m1.a * m1.d - m1.b * m1.c, even = Math.abs(sx - sy) < 1e-6 * Math.max(sx, sy) && Math.abs(m1.a * m1.c + m1.b * m1.d) < 1e-6 * sx * sy, turn = (Math.atan2(m1.b, m1.a) * 180) / Math.PI;
      const own = g.find((x) => x[0] === 6), lt = own && !/^BY/i.test(own[1].trim()) ? ltNamed(own[1]) : undefined, z = num(g, 38) || num(g, 30), ht = num(g, 39), more = { ...(lt !== undefined ? { lt } : {}), ...(z ? { z: z * k } : {}), ...(ht ? { ht: ht * k } : {}) }, put = (e: Draft) => { count++; ents.push({ ...e, ...more, id: eid(), layer } as Ent); }, path = (pts: Pt[], closed: boolean, mm = m1) => { const q = pts.map((p) => ap(mm, p)); if (q.length > 1) put(q.length === 2 && !closed ? { t: "line", a: q[0]!, b: q[1]! } : { t: "pline", pts: q, closed }); };
      const text = (s: string, at: Pt, h: number, rot: number) => { if (s.trim() && h > 0) put({ t: "text", at: ap(m1, at), s, h: h * sy, rot: norm(det < 0 ? turn - rot : turn + rot) }); };
      switch (r.type) {
        case "LINE": path([P(), P(11)], false, m); break;
        case "CIRCLE": case "ARC": { const c = P(), q = num(g, 40), arc = r.type === "ARC", a0 = num(g, 50), a1 = num(g, 51); if (!(q > 0)) break; if (!even) { const z = curve(c, q, arc ? a0 : 0, arc ? a1 : 360); path(arc ? z : z.slice(0, -1), !arc); } else if (!arc) put({ t: "circle", c: ap(m1, c), r: q * sx }); else { const t = (a: number) => { const z = ap(m1, polar(c, q, a)), o = ap(m1, c); return norm((Math.atan2(z.y - o.y, z.x - o.x) * 180) / Math.PI); }; put({ t: "arc", c: ap(m1, c), r: q * sx, a0: t(det < 0 ? a1 : a0), a1: t(det < 0 ? a0 : a1) }); } break; }
        case "LWPOLYLINE": case "POLYLINE": {
          const V: { p: Pt; b: number }[] = []; if (r.type === "LWPOLYLINE") { for (const [c, v] of g) { if (c === 10) V.push({ p: { x: Number(v), y: 0 }, b: 0 }); else if (c === 20 && V.length) V[V.length - 1]!.p.y = Number(v); else if (c === 42 && V.length) V[V.length - 1]!.b = Number(v) || 0; } } else { if (num(g, 70) & 0x50) { say("mesh"); break; } for (const q of r.kids) if (q.type === "VERTEX" && !(num(q.g, 70) & 16)) V.push({ p: { x: num(q.g, 10), y: num(q.g, 20) }, b: num(q.g, 42) }); }
          const closed = (num(g, 70) & 1) === 1, out = bulged(V, closed); path(out, closed); break; }
        case "ELLIPSE": { const c = P(), mj = P(11), k2 = num(g, 40, 1), a = num(g, 41, 0), b0 = num(g, 42, 2 * Math.PI), b = b0 <= a ? b0 + 2 * Math.PI : b0, n = Math.max(8, Math.ceil((b - a) / 0.13)), whole = b - a > 2 * Math.PI - 1e-6; path(Array.from({ length: whole ? n : n + 1 }, (_, j) => { const t = a + ((b - a) * j) / n; return { x: c.x + mj.x * Math.cos(t) - mj.y * k2 * Math.sin(t), y: c.y + mj.y * Math.cos(t) + mj.x * k2 * Math.sin(t) }; }), whole); break; }
        case "SPLINE": { const C: Pt[] = [], F: Pt[] = [], K: number[] = []; for (const [c, v] of g) { const x = Number(v); if (c === 40) K.push(x); else if (c === 10) C.push({ x, y: 0 }); else if (c === 20 && C.length) C[C.length - 1]!.y = x; else if (c === 11) F.push({ x, y: 0 }); else if (c === 21 && F.length) F[F.length - 1]!.y = x; } const p = num(g, 71, 3); if (C.length > p && K.length >= C.length + p + 1) { const lo = K[p]!, hi = K[C.length]!, n = Math.min(400, C.length * 8); path(Array.from({ length: n + 1 }, (_, j) => { const t = Math.min(hi - 1e-9 * Math.max(1, Math.abs(hi)), lo + ((hi - lo) * j) / n); let s = p; while (s < C.length - 1 && t >= K[s + 1]!) s++; const D = Array.from({ length: p + 1 }, (_, q) => ({ ...C[q + s - p]! })); for (let a = 1; a <= p; a++) for (let q = p; q >= a; q--) { const w = K[q + 1 + s - a]! - K[q + s - p]!, u = w ? (t - K[q + s - p]!) / w : 0; D[q] = { x: (1 - u) * D[q - 1]!.x + u * D[q]!.x, y: (1 - u) * D[q - 1]!.y + u * D[q]!.y }; } return D[p]!; }), false, m); } else if (F.length > 1) path(through(F), false, m); break; }
        case "SOLID": case "TRACE": { const q = [P(10), P(11), P(13), P(12)].map((p) => ap(m1, p)).filter((p, j, l) => !j || Math.hypot(p.x - l[j - 1]!.x, p.y - l[j - 1]!.y) > 1e-9); if (q.length > 2) put({ t: "hatch", loops: [q], pat: "SOLID", sc: 1, ang: 0 }); break; }
        case "HATCH": { const l = hatchLoops(g).map((q) => q.map((p) => ap(m1, p))), pat = num(g, 70) === 1 ? "SOLID" : patNamed(get(g, 2, "ANSI31")); if (l.length) put({ t: "hatch", loops: l, pat, sc: Math.max(1e-6, num(g, 41, 1) * sx), ang: pat === "SOLID" ? 0 : norm(num(g, 52) + turn) }); else say("hatch"); break; }
        case "GROUP": walk(r.kids, m, layer, depth + 1); break;
        case "ACAD_TABLE": case "INSERT_TABLE": { const b = get(g, 2).trim(); if (blocks.has(b.toUpperCase())) walk([{ type: "INSERT", g: [[8, layer], [2, b], [10, get(g, 10)], [20, get(g, 20)], [50, String((Math.atan2(num(g, 21), num(g, 11, 1)) * 180) / Math.PI)]], kids: [] }], m, layer, depth + 1); else say("table"); break; }
        case "MULTILEADER": case "MLEADER": {
          // arrows sit in LEADER_LINE{ } groups, the note and its place in the group around them
          let P: Pt[] | null = null, note = "", at: Pt | null = null, h = 0, join: Pt | null = null, inRoot = false; const lines: Pt[][] = [], ends: Pt[] = []; for (let j = 0; j < g.length; j++) { const [c, v0] = g[j]!, v = v0.trim(); if (v.endsWith("LEADER_LINE{")) { P = []; lines.push(P); continue; } if (v === "LEADER{") { inRoot = true; continue; } if (v === "}") { if (P) P = null; else if (inRoot) { for (; ends.length < lines.length; ) ends.push(join ?? { x: NaN, y: NaN }); inRoot = false; } continue; } if (c === 10) { const z = { x: Number(v), y: Number(g[j + 1]?.[1]) }; if (P) P.push(z); else if (inRoot) join = z; } else if (c === 304 && !P && !inRoot && !v.endsWith("{")) note = v0; else if (c === 12 && !at) at = { x: Number(v), y: Number(g[j + 1]?.[1]) }; else if (c === 41 && !h && !inRoot) h = Number(v); }
          lines.forEach((l, j) => { const z = [...l, ...(ends[j] && Number.isFinite(ends[j]!.x) ? [ends[j]!] : [])]; if (z.length > 1) walk([{ type: "LEADER", g: [[8, layer], ...z.flatMap((p): G[] => [[10, String(p.x)], [20, String(p.y)]])], kids: [] }], m, layer, depth + 1); }); if (note && at) walk([{ type: "MTEXT", g: [[8, layer], [10, String(at.x)], [20, String(at.y)], [40, String(h || 0.18)], [1, note]], kids: [] }], m, layer, depth + 1); if (!lines.length && !note) say("multileader"); break;
        }
        case "LEADER": { const V: Pt[] = []; for (const [c, v] of g) { if (c === 10) V.push({ x: Number(v), y: 0 }); else if (c === 20 && V.length) V[V.length - 1]!.y = Number(v); } if (V.length > 1) { if (num(g, 71, 1)) put({ t: "leader", pts: V.map((p) => ap(m, p)), s: "", h: (Number(vars.get("$DIMTXT")) || 0.18) * (Number(vars.get("$DIMSCALE")) || 1) * sx }); else path(V, false, m); } break; }
        case "TEXT": case "ATTRIB": { if (r.type === "ATTRIB" && num(g, 70) & 1) break; const h = num(g, 40, 1), rot = num(g, 50), s = plain(get(g, 1)), ha = num(g, 72), va = num(g, r.type === "TEXT" ? 73 : 74), al = g.some((x) => x[0] === 11) && (ha || va), at = al && ha !== 3 && ha !== 5 ? P(11) : P(), w = s.length * h * 0.62; text(s, add(at, add(polar({ x: 0, y: 0 }, ha === 1 || ha === 4 ? -w / 2 : ha === 2 && al ? -w : 0, rot), polar({ x: 0, y: 0 }, va === 3 && al ? -h : (va === 2 || ha === 4) && al ? -h / 2 : 0, rot + 90))), h, rot); break; }
        case "MTEXT": { const s = mtext(g.filter((x) => x[0] === 3 || x[0] === 1).map((x) => x[1]).join("")), h = num(g, 40, 1), n = num(g, 71, 1), dir = g.find((x) => x[0] === 11), rot = dir ? (Math.atan2(num(g, 21), num(g, 11)) * 180) / Math.PI : num(g, 50), L2 = s.split("\n"), w = Math.max(...L2.map((q) => q.length)) * h * 0.62, tall = h + (L2.length - 1) * h * 1.5, col = (n - 1) % 3, rowN = Math.floor((n - 1) / 3); text(s, add(P(), add(polar({ x: 0, y: 0 }, (-w * col) / 2, rot), polar({ x: 0, y: 0 }, rowN === 0 ? -h : rowN === 1 ? tall / 2 - h : tall - h, rot + 90))), h, rot); break; }
        case "INSERT": case "DIMENSION": {
          const b = blocks.get(get(g, 2).trim().toUpperCase()); if (!b || depth > 8) { say(b ? "block nested too deep" : r.type.toLowerCase()); break; }
          if (r.type === "DIMENSION") { walk(b.ents, m, layer, depth + 1); break; }
          const X = num(g, 41, 1) || 1, Y = num(g, 42, 1) || 1, t = (num(g, 50) * Math.PI) / 180, at = P(), cs = Math.cos(t), sn = Math.sin(t), nc = Math.min(200, Math.max(1, num(g, 70, 1))), nr = Math.min(200, Math.max(1, num(g, 71, 1))), dx = num(g, 44), dy = num(g, 45);
          // a block at an even turn and scale stays one piece
          if (even && nc * nr <= 400) { const B = blockOf(get(g, 2).trim().toUpperCase(), depth); if (!B) { say("block that holds itself"); break; } if (B.ents.length) for (let q = 0; q < nc; q++) for (let z = 0; z < nr; z++) put({ t: "ins", b: B, at: ap(m1, { x: at.x + cs * q * dx - sn * z * dy, y: at.y + sn * q * dx + cs * z * dy }), sx: (X * sx) / k * (det < 0 ? -1 : 1), sy: (Y * sx) / k, rot: norm(det < 0 ? turn + 180 - num(g, 50) : turn + num(g, 50)) }); walk(r.kids.filter((q) => q.type === "ATTRIB"), m, layer, depth + 1); break; }
          for (let q = 0; q < nc; q++) for (let z = 0; z < nr; z++) { const ox = at.x + cs * q * dx - sn * z * dy, oy = at.y + sn * q * dx + cs * z * dy; walk(b.ents, by(m1, by({ a: cs * X, b: sn * X, c: -sn * Y, d: cs * Y, e: ox, f: oy }, { ...I, e: -b.base.x, f: -b.base.y })), layer, depth + 1); }
          walk(r.kids.filter((q) => q.type === "ATTRIB"), m, layer, depth + 1); break; }
        case "3DSOLID": case "BODY": case "REGION": {
          // text form only: files saved as 2013 or later keep solids in a packed form
          let s = ""; for (const [c, v] of g) if (c === 1) s += (s ? "\n" : "") + v; else if (c === 3) s += v; const q = s ? fromSat(s.startsWith("0\n0\n0\n") ? s : satCode(s.replace(/\^ /g, "^"))) : null; if (!q) { say(r.type === "REGION" ? "region" : "3d solid"); break; }
          const T = (p: P3): P3 => { const w = ap(m1, { x: p[0], y: p[1] }); return [w.x, w.y, p[2] * sx]; }; if (q.shell) put({ t: "solid", pts: q.shell.pts.map(T), faces: det < 0 ? q.shell.faces.map((f) => f.map((l) => [...l].reverse())) : q.shell.faces }); else put({ t: "solid", pts: [], faces: [], wire: q.lines.map((l) => l.map(T)) }); break; }
        case "POINT": case "VIEWPORT": case "ATTDEF": break;
        default: say(r.type.toLowerCase());
      }
    }
  };
  walk(main, { ...I, a: k, d: k }, "", 0);
  const good = top.filter((e) => { const b = boxOf(e); return Number.isFinite(b.x0 + b.x1 + b.y0 + b.y1) && Math.max(Math.abs(b.x0), Math.abs(b.x1), Math.abs(b.y0), Math.abs(b.y1)) < 1e9; }), used = new Set(deep(good).map((e) => e.layer)), keep = layers.filter((l, j) => used.has(l.name) || j < 60); if (!keep.length) keep.push({ name: "0", color: "#111827", on: true });
  const named = [...made.entries()].filter(([n, b]) => !n.startsWith("*") && b.ents.length).map(([, b]) => b), lts = Number(vars.get("$LTSCALE")) || 1; return { drawing: { layers: keep, ents: good, current: (keep.find((l) => l.on && !l.locked) ?? keep[0]!).name, lts: lts * k, ...(named.length ? { blocks: named } : {}) }, skipped, units, count: good.length };
}
