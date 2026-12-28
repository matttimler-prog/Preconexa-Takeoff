/**
 * Writes a DWG file in the AutoCAD 2000 format, which AutoCAD and most other CAD programs open. Runs in the browser; nothing is uploaded.
 * Written from the published Open Design Specification for .dwg files. The settings and page setup come from `dwgstart.ts`; this adds the layers, blocks and drawing.
 */
import { edges3, extents, LTS, LTYPES, norm, polar, shapes, type Block, type Drawing, type Ent, type LType, type Pt, type Shape } from "./model";
import { cadText, cleanName, deep, namedBlocks, symbolBlocks, symbolShapes, toAci } from "./dxf";
import { PATTERNS, type Pat } from "./hatch";
import { closes, satCode, toSat } from "./brep";
import { START } from "./dwgstart";
import { MEDIA, WINDOWS, sheetParts, tabNames, type SheetInfo } from "./layout";
import { SHEETS } from "../sketch/pdf";

const un64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const TAB = Uint16Array.from({ length: 256 }, (_, i) => { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? (c >> 1) ^ 0xa001 : c >> 1; return c; });
export const crc16 = (b: Uint8Array, seed: number, from = 0, to = b.length) => { let c = seed; for (let i = from; i < to; i++) c = (c >> 8) ^ TAB[(c ^ b[i]!) & 255]!; return c; };
const f64 = new DataView(new ArrayBuffer(8)), SEED = 0xc0c1;

/** Bits, most significant first, in the packed number forms the format uses. */
class Bits {
  b = new Uint8Array(64); n = 0;
  bit(v: number) { if (this.n >> 3 >= this.b.length) { const g = new Uint8Array(this.b.length * 2); g.set(this.b); this.b = g; } if (v) this.b[this.n >> 3]! |= 128 >> (this.n & 7); this.n++; }
  bits(v: number, k: number) { for (let i = k - 1; i >= 0; i--) this.bit((v >> i) & 1); }
  rc(v: number) { this.bits(v & 255, 8); }
  rs(v: number) { this.rc(v); this.rc(v >> 8); }
  rl(v: number) { this.rs(v); this.rs(v >>> 16); }
  rd(v: number) { f64.setFloat64(0, v, true); for (let i = 0; i < 8; i++) this.rc(f64.getUint8(i)); }
  bs(v: number) { if (v === 0) this.bits(2, 2); else if (v === 256) this.bits(3, 2); else if (v > 0 && v < 256) { this.bits(1, 2); this.rc(v); } else { this.bits(0, 2); this.rs(v); } }
  bl(v: number) { if (v === 0) this.bits(2, 2); else if (v < 256) { this.bits(1, 2); this.rc(v); } else { this.bits(0, 2); this.rl(v); } }
  bd(v: number) { if (v === 0) this.bits(2, 2); else if (v === 1) this.bits(1, 2); else { this.bits(0, 2); this.rd(v); } }
  /** A number that often equals the one before it. */
  dd(v: number, was: number) { if (v === was) this.bits(0, 2); else { this.bits(3, 2); this.rd(v); } }
  tv(s: string) { this.bs(s.length); for (let i = 0; i < s.length; i++) this.rc(s.charCodeAt(i)); }
  h(code: number, v: number) { const k = v === 0 ? 0 : v < 0x100 ? 1 : v < 0x10000 ? 2 : v < 0x1000000 ? 3 : 4; this.rc((code << 4) | k); for (let i = k - 1; i >= 0; i--) this.rc((v >>> (8 * i)) & 255); }
  done() { return this.b.slice(0, (this.n + 7) >> 3); }
}
/** One record: its kind and handle, the data, then the handles it points to. The size in front counts the bits before those handles. */
function record(type: number, handle: number, data: (w: Bits) => void, links: (w: Bits) => void): Uint8Array {
  const w = new Bits(); w.bs(type); const at = w.n; w.rl(0); w.h(0, handle); w.bs(0); data(w); const size = w.n; links(w); const out = w.done(), p = new Bits(); p.rl(size); put(out, at, p.done(), 32); return out;
}
/** Overwrites bits in place. */
function put(b: Uint8Array, at: number, v: Uint8Array, k: number) { for (let i = 0; i < k; i++) { const m = 128 >> ((at + i) & 7), q = (at + i) >> 3; if (v[i >> 3]! & (128 >> (i & 7))) b[q]! |= m; else b[q]! &= ~m; } }

const RAD = Math.PI / 180, ok = (s: Shape) => { if (s.k === "fill") return s.loops.length > 0 && s.loops.every((l) => l.length > 2 && l.every((q) => Number.isFinite(q.x + q.y))); const p = s.k === "path" ? s.pts : s.k === "text" ? [s.at] : [s.c]; return p.every((q) => Number.isFinite(q.x) && Number.isFinite(q.y)) && (s.k === "path" ? s.pts.length > 1 : s.k === "text" ? s.h > 0 && s.s.trim() !== "" : s.r > 0); };
/** Blue that reads on AutoCAD's dark screen. */
const color = (hex: string) => { const c = toAci(hex); return c === 160 ? 140 : c; };

/** `info` fills the title blocks of the sheets, which become layout tabs. */
/** Off in the app: AutoCAD LT stops with "INTERNAL ERROR: VPORT 31" when a tab made here is opened (Dec 28). Tests turn it on. Don't switch it on until a tab has opened cleanly in AutoCAD. */
export const TABS = { on: false };
export function writeDwg(d: Drawing, fmt: (n: number) => string, info?: SheetInfo): Uint8Array {
  const id = START.ids, objs = new Map<number, Uint8Array>(START.objs.filter(([h]) => h !== id.layer0).map(([h, b]) => [h, un64(b)])); let next = id.next;
  // dash patterns: the starter drawing has only the solid one. 2 is their list; 36 and 37 are its "by block" and "by layer".
  const ltAt = new Map<LType | "", number>([["", id.ltype]]), lts = d.lts ?? LTS, wanted = new Set<LType>(); for (const l of d.layers) if (l.lt) wanted.add(l.lt); const everything = deep(d.ents); for (const e of everything) if (e.lt) wanted.add(e.lt);
  for (const n of wanted) { const t = LTYPES[n], h = next++; ltAt.set(n, h); objs.set(h, record(57, h, (w) => { w.bl(0); w.tv(n); w.bit(1); w.bs(0); w.bit(0); w.tv(t.label); w.bd(t.d.reduce((q: number, v) => q + Math.abs(v), 0)); w.rc(65); w.rc(t.d.length); for (const v of t.d) { w.bd(v); w.bs(0); w.rd(0); w.rd(0); w.bd(1); w.bd(0); w.bs(0); } for (let i = 0; i < 256; i++) w.rc(0); }, (w) => { w.h(4, 2); w.h(3, 0); w.h(5, 0); for (let i = 0; i < t.d.length; i++) w.h(5, 0); })); }
  if (wanted.size) objs.set(2, record(56, 2, (w) => { w.bl(0); w.bl(1 + wanted.size); }, (w) => { w.h(4, 0); w.h(3, 0); w.h(2, id.ltype); for (const n of wanted) w.h(2, ltAt.get(n)!); w.h(3, 36); w.h(3, 37); }));
  // layers: AutoCAD treats names that differ only in capitals as one
  const byKey = new Map<string, number>([["0", id.layer0], ["defpoints", id.defpoints]]), layerAt = new Map<string, number>(), extra: number[] = [];
  const layer = (h: number, name: string, c: number, on: boolean, locked: boolean, lt: LType | "" = "") => objs.set(h, record(51, h, (w) => { w.bl(0); w.tv(name); w.bit(1); w.bs(0); w.bit(0); w.bs((31 << 5) | 16 | (on ? 0 : 2) | (locked ? 8 : 0)); w.bs(c); }, (w) => { w.h(4, id.layers); w.h(3, 0); w.h(5, 0); w.h(5, id.plot); w.h(5, ltAt.get(lt)!); }));
  layer(id.layer0, "0", 7, true, false);
  const known = new Set(d.layers.map((l) => l.name)), more = [...new Set(everything.map((e) => e.layer))].filter((n) => !known.has(n)).map((name) => ({ name, color: "#111827", on: true, locked: false, lt: undefined }));
  for (const l of [...d.layers, ...more]) { const name = cleanName(l.name), k = name.toLowerCase(), have = byKey.get(k), h = have ?? next++; if (have === undefined) { byKey.set(k, h); extra.push(h); } layerAt.set(l.name, h); if (h !== id.defpoints && (have === undefined || h === id.layer0)) layer(h, h === id.layer0 ? "0" : name, color(l.color), l.on, !!l.locked, l.lt ?? ""); }
  objs.set(id.layers, record(50, id.layers, (w) => { w.bl(0); w.bl(2 + extra.length); }, (w) => { w.h(4, 0); w.h(3, 0); for (const h of [id.layer0, id.defpoints, ...extra]) w.h(2, h); }));

  // drawing records in one block of consecutive handles, so each one's neighbors are simply the handles either side
  type Maker = { type: number; on: number; data: (w: Bits) => void; ref?: number; lt?: LType | "" };
  const entity = (h: number, m: Maker, owner: number, first: boolean, last: boolean) => { const alone = first || last; objs.set(h, record(m.type, h, (w) => { w.bit(0); w.bits(owner === id.model ? 2 : 0, 2); w.bl(0); w.bit(alone ? 0 : 1); w.bs(256); w.bd(lts); w.bits(m.lt === undefined ? 0 : m.lt === "" ? 2 : 3, 2); w.bits(0, 2); w.bs(0); w.rc(29); m.data(w); }, (w) => { if (owner !== id.model) w.h(4, owner); w.h(3, 0); if (alone) { w.h(4, first ? 0 : h - 1); w.h(4, last ? 0 : h + 1); } w.h(5, m.on); if (m.lt) w.h(5, ltAt.get(m.lt)!); if (m.ref) w.h(5, m.ref); })); };
  type Tall = { z?: number; ht?: number };
  const flat = (w: Bits, t = 0) => { if (t) { w.bit(0); w.bd(t); } else w.bit(1); w.bit(1); }, p3 = (w: Bits, p: Pt, z = 0) => { w.bd(p.x); w.bd(p.y); w.bd(z); };
  const hatch = (loops: Pt[][], pat: Pat, sc: number, ang: number, on: number, z = 0): Maker => ({ type: 78, on, data: (w) => {
    const solid = pat === "SOLID"; w.bd(z); w.bd(0); w.bd(0); w.bd(1); w.tv(pat); w.bit(solid ? 1 : 0); w.bit(0); w.bl(loops.length); loops.forEach((l, i) => { w.bl(i ? 2 : 3); w.bit(0); w.bit(1); w.bl(l.length); for (const p of l) { w.rd(p.x); w.rd(p.y); } w.bl(0); }); w.bs(0); w.bs(pat === "CONCRETE" ? 2 : 1);
    if (!solid) { const f = PATTERNS[pat].fams, t = ang * RAD, c = Math.cos(t), s = Math.sin(t); w.bd(norm(ang) * RAD); w.bd(sc); w.bit(0); w.bs(f.length); for (const m of f) { const a = norm(m.a + ang) * RAD, C = Math.cos(a), S = Math.sin(a); w.bd(a); w.bd((m.x * c - m.y * s) * sc); w.bd((m.x * s + m.y * c) * sc); w.bd((m.dx * C - m.dy * S) * sc); w.bd((m.dx * S + m.dy * C) * sc); w.bs(m.d.length); for (const v of m.d) w.bd(v * sc); } } w.bl(0); } });
  const draw = (s: Shape, on: number, e: Tall = {}): Maker => { const z = e.z ?? 0, tall = e.ht ?? 0;
    if (s.k === "fill") return hatch(s.loops, "SOLID", 1, 0, on, z);
    if (s.k === "circle") return { type: 18, on, data: (w) => { p3(w, s.c, z); w.bd(s.r); flat(w, tall); } };
    if (s.k === "arc") return { type: 17, on, data: (w) => { p3(w, s.c, z); w.bd(s.r); flat(w, tall); w.bd(norm(s.a0) * RAD); w.bd(norm(s.a1) * RAD); } };
    if (s.k === "text") return { type: 1, on, ref: id.style, data: (w) => { w.rc(1 | 4 | (s.rot ? 0 : 8) | 16 | 32 | (s.mid ? 0 : 2 | 64 | 128)); w.rd(s.at.x); w.rd(s.at.y); if (s.mid) { w.dd(s.at.x, s.at.x); w.dd(s.at.y, s.at.y); } flat(w); if (s.rot) w.rd(norm(s.rot) * RAD); w.rd(s.h); w.tv(cadText(s.s)); if (s.mid) { w.bs(1); w.bs(2); } } };
    if (s.pts.length === 2 && !s.closed) return { type: 19, on, data: (w) => { const [a, b] = s.pts as [Pt, Pt]; w.bit(z ? 0 : 1); w.rd(a.x); w.dd(b.x, a.x); w.rd(a.y); w.dd(b.y, a.y); if (z) { w.rd(z); w.dd(z, z); } flat(w, tall); } };
    return { type: 77, on, data: (w) => { w.bs((s.closed ? 512 : 0) | (z ? 8 : 0) | (tall ? 2 : 0)); if (z) w.bd(z); if (tall) w.bd(tall); w.bl(s.pts.length); s.pts.forEach((p, i) => { const q = s.pts[i - 1]; if (!q) { w.rd(p.x); w.rd(p.y); } else { w.dd(p.x, q.x); w.dd(p.y, q.y); } }); } };
  };
  const header = (h: number, name: string, first: number, last: number, begin: number, end: number, inserts: number[], layout: number) => objs.set(h, record(49, h, (w) => { w.bl(0); w.tv(name); w.bit(1); w.bs(0); w.bit(0); w.bit(0); w.bit(0); w.bit(0); w.bit(0); w.bit(0); w.bd(0); w.bd(0); w.bd(0); w.tv(""); for (let i = 0; i < inserts.length; i++) w.rc(1); w.rc(0); w.tv(""); w.bl(0); }, (w) => { w.h(4, id.blocks); w.h(3, 0); w.h(5, 0); w.h(3, begin); w.h(4, first); w.h(4, last); w.h(3, end); for (const i of inserts) w.h(4, i); w.h(5, layout); }));
  const fills = (s: Shape): Shape[] => (s.k === "path" || s.k === "circle") && s.solid ? [{ k: "fill", loops: [s.k === "path" ? s.pts : Array.from({ length: 24 }, (_, i) => polar(s.c, s.r, i * 15))], ...(s.on ? { on: s.on } : {}) }, s] : [s];
  const blockAt = new Map<string | Block, { h: number; name: string; first: number; last: number; begin: number; end: number; used: number[] }>();
  for (const [key, name] of symbolBlocks(d.ents)) {
    const h = next++, begin = next++, list = symbolShapes(key, fmt).flatMap(fills).filter(ok), first = next; next += list.length; const end = next++, edge = (type: number, q: number, s: string | null) => objs.set(q, record(type, q, (w) => { w.bit(0); w.bits(0, 2); w.bl(0); w.bit(0); w.bs(256); w.bd(1); w.bits(0, 2); w.bits(0, 2); w.bs(0); w.rc(29); if (s !== null) w.tv(s); }, (w) => { w.h(4, h); w.h(3, 0); w.h(4, 0); w.h(4, 0); w.h(5, id.layer0); }));
    edge(4, begin, name); edge(5, end, null); list.forEach((s, i) => entity(first + i, draw(s, id.layer0), h, i === 0, i === list.length - 1)); blockAt.set(key, { h, name, first: list.length ? first : 0, last: list.length ? first + list.length - 1 : 0, begin, end, used: [] });
  }
  /** The records one object becomes. `h` is where its first one will sit. */
  const makers = (e: Ent, h: number): Maker[] => {
    const on = layerAt.get(e.layer) ?? id.layer0, lt = e.lt === undefined ? {} : { lt: e.lt };
    if (e.t === "solid") {
      if (!e.faces.length || !closes(e)) return edges3(e).flatMap((l) => l.slice(1).map((b, i): Maker => { const a = l[i]!; return { type: 19, on, ...lt, data: (w) => { w.bit(0); w.rd(a[0]); w.dd(b[0], a[0]); w.rd(a[1]); w.dd(b[1], a[1]); w.rd(a[2]); w.dd(b[2], a[2]); flat(w); } }; }));
      const text = satCode(toSat(e)), c = e.pts[0]!; return [{ type: 38, on, ...lt, data: (w) => { w.bit(0); w.bit(1); w.bs(1); for (let i = 0; i < text.length; i += 4096) { const part = text.slice(i, i + 4096); w.bl(part.length); for (let j = 0; j < part.length; j++) w.rc(part.charCodeAt(j)); } w.bl(0); w.bit(1); w.bit(1); w.bd(c[0]); w.bd(c[1]); w.bd(c[2]); w.bl(4); w.bit(1); w.bl(0); w.bl(0); w.bit(1); } }];
    }
    if (e.t === "hatch") return [hatch(e.loops, e.pat, e.sc, e.ang, on, e.z)];
    if (e.t !== "sym" && e.t !== "ins") return shapes(e, fmt).flatMap(fills).filter(ok).map((s) => ({ ...draw(s, on, e), ...lt }));
    const sx = e.t === "sym" ? e.r : e.sx, sy = e.t === "sym" ? e.r : e.sy, sz = Math.abs(sx); if (!Number.isFinite(e.at.x + e.at.y + sx + sy) || !sx || !sy) return []; const b = blockAt.get(e.t === "sym" ? `${e.name}|${e.spec}` : e.b); if (!b) return []; b.used.push(h);
    return [{ type: 7, on, ref: b.h, ...lt, data: (w) => { p3(w, e.at, e.z ?? 0); if (sx === 1 && sy === 1) w.bits(3, 2); else if (sx === sy && sx === sz) { w.bits(2, 2); w.rd(sx); } else { w.bits(0, 2); w.rd(sx); w.dd(sy, sx); w.dd(sz, sx); } w.bd(norm(e.rot) * RAD); w.bd(0); w.bd(0); w.bd(1); w.bit(0); } }];
  };
  const run = (list: Ent[], from: number) => { const out: Maker[] = []; for (const e of list) out.push(...makers(e, from + out.length)); return out; };
  // drawn blocks, inner ones first so the ones that use them can point back
  for (const [q, name] of namedBlocks(d.ents, symbolBlocks(d.ents).values())) {
    const h = next++, begin = next++, first = next, list = run(q.ents, first); next += list.length; const end = next++, edge = (type: number, x: number, s: string | null) => objs.set(x, record(type, x, (w) => { w.bit(0); w.bits(0, 2); w.bl(0); w.bit(0); w.bs(256); w.bd(1); w.bits(0, 2); w.bits(0, 2); w.bs(0); w.rc(29); if (s !== null) w.tv(s); }, (w) => { w.h(4, h); w.h(3, 0); w.h(4, 0); w.h(4, 0); w.h(5, id.layer0); }));
    edge(4, begin, name); edge(5, end, null); list.forEach((m, i) => entity(first + i, m, h, i === 0, i === list.length - 1)); blockAt.set(q, { h, name, first: list.length ? first : 0, last: list.length ? first + list.length - 1 : 0, begin, end, used: [] });
  }
  const start = next, all = run(d.ents, start);
  next += all.length; all.forEach((m, i) => entity(start + i, m, id.model, i === 0, i === all.length - 1));
  for (const b of blockAt.values()) header(b.h, b.name, b.first, b.last, b.begin, b.end, b.used, 0);
  header(id.model, "*Model_Space", all.length ? start : 0, all.length ? start + all.length - 1 : 0, id.msBlock, id.msEnd, [], id.msLayout);
  // sheets: each is a layout tab with its own paper, title block and scaled windows. The tab AutoCAD thinks of as current keeps the starter's records, whose window links
  // are known good for one window; so it holds a sheet with one view, or stays as the plain Layout1 when no sheet has just one.
  const extraPapers: number[] = [], fresh = new Set<number>(), sheets = TABS.on ? d.sheets ?? [] : [];
  if (sheets.length) {
    const PAPER = { layout: 0x1e, begin: 0x1c, end: 0x1d, main: 0x31, view: 0x32, list: 0x0d, vxMain: 0x37, vxView: 0x38 }, names = tabNames(sheets), home = sheets.findIndex((q) => q.views.length === 1), tabs: [string, number][] = [["Model", id.msLayout]], about: SheetInfo = info ?? { head: null, name: "", scaleOf: (f) => `1" = ${+f.toFixed(2)}'` };
    const windows = next++; extra.push(windows); objs.set(windows, record(51, windows, (w) => { w.bl(0); w.tv(WINDOWS); w.bit(1); w.bs(0); w.bit(0); w.bs(31 << 5); w.bs(8); }, (w) => { w.h(4, id.layers); w.h(3, 0); w.h(5, 0); w.h(5, id.plot); w.h(5, id.ltype); })); // window edges show on screen but don't plot
    objs.set(id.layers, record(50, id.layers, (w) => { w.bl(0); w.bl(2 + extra.length); }, (w) => { w.h(4, 0); w.h(3, 0); for (const h of [id.layer0, id.defpoints, ...extra]) w.h(2, h); }));
    const tab = (h: number, name: string, order: number, block: number, main: number, pw: number, ph: number, media: string) => { fresh.add(h); objs.set(h, record(514, h, (w) => {
      w.bl(1); w.tv(""); w.tv("DWG To PDF.pc3"); w.bs(688); for (let k = 0; k < 4; k++) w.bd(0); w.bd(pw * 25.4); w.bd(ph * 25.4); w.tv(media); w.bd(0); w.bd(0); w.bs(0); w.bs(0); w.bs(5); for (let k = 0; k < 4; k++) w.bd(0); w.tv(""); w.bd(1); w.bd(1); w.tv(""); w.bs(16); w.bd(1 / 25.4); w.bd(0); w.bd(0);
      w.tv(name); w.bl(order); w.bs(1); for (let k = 0; k < 3; k++) w.bd(0); w.rd(0); w.rd(0); w.rd(pw); w.rd(ph); for (const v of [0, 0, 0, 1, 0, 0, 0, 1, 0, 0]) w.bd(v); w.bs(0); for (const v of [0, 0, 0, pw, ph, 0]) w.bd(v);
    }, (w) => { w.h(4, PAPER.list); w.h(4, PAPER.list); w.h(3, 0); w.h(4, block); w.h(4, main); w.h(5, 0); w.h(5, 0); })); };
    sheets.forEach((q, i) => {
      const size = SHEETS.find((z) => z.id === q.size) ?? SHEETS[4]!, here = i === home, block = here ? id.paper : next++, layout = here ? PAPER.layout : next++, begin = here ? PAPER.begin : next++, parts = sheetParts(q, size, about).flatMap((e) => shapes(e, fmt)).filter(ok).map((x) => draw(x, id.layer0)), n = 1 + q.views.length + parts.length, first = next; next += n; const end = here ? PAPER.end : next++;
      const put1 = (h: number, k: number, type: number, on: number, data: (w: Bits) => void, more: number[], vx: number) => { const alone = k === 0 || k === n - 1; fresh.add(h); objs.set(h, record(type, h, (w) => { w.bit(0); w.bits(here ? 1 : 0, 2); w.bl(0); w.bit(alone ? 0 : 1); w.bs(256); w.bd(1); w.bits(0, 2); w.bits(0, 2); w.bs(0); w.rc(29); data(w); }, (w) => { if (!here) w.h(4, block); w.h(3, 0); if (alone) { w.h(4, k === 0 ? 0 : h - 1); w.h(4, k === n - 1 ? 0 : h + 1); } w.h(5, on); for (const m of more) w.h(5, m); if (type === 34) { w.h(5, 0); w.h(5, vx); w.h(5, 0); w.h(5, 0); } })); };
      const pane = (h: number, k: number, c: Pt, ww: number, hh: number, at: Pt, tall: number, flags: number, vx: number) => put1(h, k, 34, windows, (w) => {
        w.bd(c.x); w.bd(c.y); w.bd(0); w.bd(ww); w.bd(hh); for (const v of [0, 0, 0, 0, 0, 1, 0, tall, 50, 0, 0, 0]) w.bd(v); for (const v of [at.x, at.y, 0, 0, 0.5, 0.5, 0.5, 0.5]) w.rd(v); w.bs(1000); w.bl(0); w.bl(flags); w.tv(""); w.rc(0); w.bit(0); w.bit(1); for (const v of [0, 0, 0, 1, 0, 0, 0, 1, 0, 0]) w.bd(v); w.bs(0); }, [], vx);
      const mid = { x: size.w / 2, y: size.h / 2 }; pane(first, 0, mid, size.w * 1.2, size.h * 1.2, mid, size.h * 1.2, 0x88020, here ? PAPER.vxMain : 0);
      q.views.forEach((v, j) => pane(first + 1 + j, 1 + j, { x: v.x + v.w / 2, y: v.y + v.h / 2 }, v.w, v.h, v.c, v.h * v.fpi * 12, 0xc020, here ? PAPER.vxView : 0)); // locked, so zooming inside one can't change its scale
      parts.forEach((m, j) => put1(first + 1 + q.views.length + j, 1 + q.views.length + j, m.type, m.on, m.data, m.ref ? [m.ref] : [], 0));
      if (here) { for (const h of [PAPER.main, PAPER.view]) objs.delete(h); objs.set(PAPER.vxView, record(71, PAPER.vxView, (w) => { w.bl(0); w.tv("1"); w.bit(1); w.bs(0); w.bit(0); w.bit(1); }, (w) => { w.h(4, 0x36); w.h(3, 0); w.h(5, 0); w.h(4, first); w.h(5, 0); })); }
      else { extraPapers.push(block); const edge = (type: number, h: number, t: string | null) => objs.set(h, record(type, h, (w) => { w.bit(0); w.bits(0, 2); w.bl(0); w.bit(0); w.bs(256); w.bd(1); w.bits(0, 2); w.bits(0, 2); w.bs(0); w.rc(29); if (t !== null) w.tv(t); }, (w) => { w.h(4, block); w.h(3, 0); w.h(4, 0); w.h(4, 0); w.h(5, id.layer0); })); edge(4, begin, `*Paper_Space${extraPapers.length - 1}`); edge(5, end, null); }
      header(block, "*Paper_Space", first, first + n - 1, begin, end, [], layout); tabs.push([names[i]!, layout]);
      tab(layout, names[i]!, i + 1, block, first, size.w, size.h, MEDIA[size.id] ?? "");
    });
    if (home < 0) { let spare = "Layout1"; while (names.some((q) => q.toLowerCase() === spare.toLowerCase())) spare += "-"; tab(PAPER.layout, spare, sheets.length + 1, id.paper, PAPER.main, 11, 8.5, MEDIA.letter!); tabs.push([spare, PAPER.layout]); }
    objs.set(PAPER.list, record(42, PAPER.list, (w) => { w.bl(1); w.bl(tabs.length); w.bs(1); w.rc(0); for (const [q] of tabs) w.tv(q); }, (w) => { w.h(4, 0x0a); w.h(4, 0x0a); w.h(3, 0); for (const [, h] of tabs) w.h(2, h); }));
  }
  objs.set(id.blocks, record(48, id.blocks, (w) => { w.bl(0); w.bl(blockAt.size + extraPapers.length); }, (w) => { w.h(4, 0); w.h(3, 0); for (const b of blockAt.values()) w.h(2, b.h); for (const h of extraPapers) w.h(2, h); w.h(3, id.model); w.h(3, id.paper); }));

  // where the drawing is, so it opens zoomed to it on both tabs
  const z = extents(d.ents) ?? { x0: 0, y0: 0, x1: 120, y1: 120 }, W = Math.max(1, z.x1 - z.x0), H = Math.max(1, z.y1 - z.y0), vh = Math.max(H, W / 1.8) * 1.1, val: Record<string, number> = { ...z, cx: (z.x0 + z.x1) / 2, cy: (z.y0 + z.y1) / 2, vh, vw: vh * 1.34, sh: Math.max(H, W * 0.75) * 1.08 }, vars = un64(START.vars); vars[131 >> 3]! &= ~(128 >> (131 & 7)); // PSLTSCALE off: dashes are sized for the drawing, so windows must not size them again
  for (const [h, at, k] of START.patch) { if (h !== "H" && (fresh.has(h) || !objs.has(h))) continue; const p = new Bits(); if (k === "seed") for (let i = 3; i >= 0; i--) p.rc((next >>> (8 * i)) & 255); else p.rd(val[k]!); put(h === "H" ? vars : objs.get(h)!, at, p.done(), p.n); }

  // the file: header, settings, classes, records, the index of where each record is, then the odds and ends
  const parts: Uint8Array[] = [], size = (b: Uint8Array[]) => b.reduce((s, x) => s + x.length, 0), le = (v: number, k: number) => Uint8Array.from({ length: k }, (_, i) => (v >>> (8 * i)) & 255), join = (b: Uint8Array[]) => { const o = new Uint8Array(size(b)); let q = 0; for (const x of b) { o.set(x, q); q += x.length; } return o; };
  const HEAD = 21 + 4 + 6 * 9 + 2 + 16, A = un64(START.varsA), sized = join([le(vars.length, 4), vars]), settings = join([A, sized, le(crc16(sized, SEED), 2), un64(START.varsZ)]), classes = un64(START.classes), handles = [...objs.keys()].sort((a, b) => a - b), at = new Map<number, number>(); let pos = HEAD;
  const push = (b: Uint8Array) => { parts.push(b); pos += b.length; return pos - b.length; };
  const aSet = push(settings), aCls = push(classes); push(le(0x0dca, 4));
  for (const h of handles) { const b = objs.get(h)!, n = b.length, lead = n < 0x8000 ? le(n, 2) : join([le((n & 0x7fff) | 0x8000, 2), le(n >>> 15, 2)]), body = join([lead, b]); at.set(h, push(body)); push(le(crc16(body, SEED), 2)); }
  const aMap = pos; let cur: number[] = [], ph = 0, pl = 0; const close = () => { const n = cur.length + 2, b = Uint8Array.from([n >> 8, n & 255, ...cur]), c = crc16(b, SEED); push(b); push(Uint8Array.from([c >> 8, c & 255])); cur = []; ph = 0; pl = 0; };
  for (const h of handles) { if (cur.length > 2016) close(); let v = h - ph; do { cur.push((v & 127) | (v > 127 ? 128 : 0)); v >>>= 7; } while (v); const dl = at.get(h)! - pl; v = Math.abs(dl); while (v > 63) { cur.push((v & 127) | 128); v >>>= 7; } cur.push(v | (dl < 0 ? 64 : 0)); ph = h; pl = at.get(h)!; }
  if (cur.length) close(); close(); const mapSize = pos - aMap, measure = un64(START.measure), aux = un64(START.aux), aMea = push(measure), aAux = push(aux);
  const rec = (n: number, a: number, s: number) => join([le(n, 1), le(a, 4), le(s, 4)]), head = join([un64(START.head), le(6, 4), rec(0, aSet, settings.length), rec(1, aCls, classes.length), rec(2, aMap, mapSize), rec(3, 0, 0), rec(4, aMea, measure.length), rec(5, aAux, aux.length)]);
  return join([head, le(crc16(head, 0) ^ 0x8461, 2), Uint8Array.from([0x95, 0xa0, 0x4e, 0x28, 0x99, 0x82, 0x1a, 0xe5, 0x5e, 0x41, 0xe0, 0x5f, 0x9d, 0x3a, 0x4d, 0x00]), ...parts]);
}
