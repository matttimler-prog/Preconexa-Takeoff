/**
 * Reads DWG drawings saved by AutoCAD 2000, 2004, 2007, 2010, 2013 and 2018 and everything between that uses those formats. Runs in the browser; nothing is uploaded.
 * Written from the published Open Design Specification for .dwg files. Each object is turned into the same numbered values a DXF holds, so both kinds of file are drawn by the same code.
 */
import { buildDrawing, unitOf, DxfError, fromAci, ltNamed, type DxfRead, type G, type Raw, type RawFile } from "./dxf";
import type { LayerDef, Pt } from "./model";
import { sabText } from "./brep";
import { parts2007 } from "./dwg2007";
import { sheetsFrom, WINDOWS, type RawLayout, type RawPane } from "./layout";

const cp1252 = new TextDecoder("windows-1252"), DEG = 180 / Math.PI;
type P3 = [number, number, number];
class Bits {
  p: number; strings: Bits | null = null; constructor(readonly b: Uint8Array, start = 0, readonly end = b.length * 8, readonly ver = 2000) { this.p = start; }
  bit() { if (this.p >= this.end) throw new RangeError("past the end"); const v = (this.b[this.p >> 3]! >> (7 - (this.p & 7))) & 1; this.p++; return v; }
  bb() { return (this.bit() << 1) | this.bit(); }
  rc() { const o = this.p & 7, i = this.p >> 3; if (this.p + 8 > this.end) throw new RangeError("past the end"); this.p += 8; return o ? ((this.b[i]! << o) | (this.b[i + 1]! >> (8 - o))) & 255 : this.b[i]!; }
  rs() { return this.rc() | (this.rc() << 8); }
  rl() { return (this.rs() | (this.rs() << 16)) >>> 0; }
  rd() { const v = new DataView(new ArrayBuffer(8)); for (let i = 0; i < 8; i++) v.setUint8(i, this.rc()); return v.getFloat64(0, true); }
  bs() { switch (this.bb()) { case 0: return this.rs(); case 1: return this.rc(); case 2: return 0; default: return 256; } }
  bl() { switch (this.bb()) { case 0: return this.rl(); case 1: return this.rc(); default: return 0; } }
  bll() { const n = (this.bb() << 1) | this.bit(); let v = 0; for (let i = 0; i < n; i++) v += this.rc() * 2 ** (8 * i); return v; }
  bd() { switch (this.bb()) { case 0: return this.rd(); case 1: return 1; default: return 0; } }
  dd(was: number) { const k = this.bb(); if (k === 0) return was; if (k === 3) return this.rd(); const v = new DataView(new ArrayBuffer(8)); v.setFloat64(0, was, true); if (k === 2) { v.setUint8(4, this.rc()); v.setUint8(5, this.rc()); } for (let i = 0; i < 4; i++) v.setUint8(i, this.rc()); return v.getFloat64(0, true); }
  bd3(): P3 { return [this.bd(), this.bd(), this.bd()]; } rd2(): Pt { return { x: this.rd(), y: this.rd() }; }
  bt() { return this.bit() ? 0 : this.bd(); } be(): P3 { return this.bit() ? [0, 0, 1] : this.bd3(); }
  h(own = 0) { const c = this.rc(), code = c >> 4, n = c & 15; let v = 0; for (let i = 0; i < n; i++) v = v * 256 + this.rc(); return code === 6 ? own + 1 : code === 8 ? own - 1 : code === 10 ? own + v : code === 12 ? own - v : v; }
  tv() { const n = this.bs(), a = new Uint8Array(n); for (let i = 0; i < n; i++) a[i] = this.rc(); return cp1252.decode(a).replace(/\0.*$/s, ""); }
  tu() { const n = this.bs(); let s = ""; for (let i = 0; i < n; i++) s += String.fromCharCode(this.rs()); return s.replace(/\0.*$/s, ""); }
  t() { return this.ver >= 2007 ? (this.strings ? this.strings.tu() : "") : this.tv(); }
  /** A color as an AutoCAD number, or true color as text. */
  cmc(): number | string { const i = this.bs(); if (this.ver < 2004) return i; const v = this.bl(), f = this.rc(); if (f & 1) this.t(); if (f & 2) this.t(); return v >>> 24 === 0xc2 ? `#${(v & 0xffffff).toString(16).padStart(6, "0")}` : v >>> 24 === 0xc3 ? v & 255 : i; }
}
/** Where the text of a 2007 or later record sits: at the end of its data, with its length just before the last bit. */
function textAt(b: Uint8Array, start: number, end: number, ver: number): Bits | null { const q = new Bits(b, end - 1, b.length * 8, ver); if (!q.bit()) return null; let p = end - 17; q.p = p; let n = q.rs(); if (n & 0x8000) { p -= 16; q.p = p; n = (n & 0x7fff) | (q.rs() << 15); } const s = p - n; return s < start ? null : new Bits(b, s, p, ver); }

// ---- the file: which bytes are which part ----
type Parts = { objects: Uint8Array; handles: Uint8Array; header: Uint8Array | null; classes: Uint8Array | null; base: number; store?: Uint8Array };
const u32 = (b: Uint8Array, p: number) => { if (p < 0 || p + 4 > b.length) throw new RangeError("past the end"); return (b[p]! | (b[p + 1]! << 8) | (b[p + 2]! << 16) | (b[p + 3]! << 24)) >>> 0; }, u16 = (b: Uint8Array, p: number) => b[p]! | (b[p + 1]! << 8);
function parts2000(f: Uint8Array): Parts { const n = u32(f, 21), at = new Map<number, [number, number]>(); for (let i = 0; i < Math.min(n, 12); i++) at.set(f[25 + 9 * i]!, [u32(f, 26 + 9 * i), u32(f, 30 + 9 * i)]); const cut = (k: number) => { const s = at.get(k); return s ? f.subarray(s[0], s[0] + s[1]) : null; }, h = cut(2); if (!h) throw new DxfError("That DWG is damaged: its list of objects is missing."); return { objects: f, handles: h, header: cut(0), classes: cut(1), base: 0 }; }
/** Unpacks a compressed part. */
function unpack(s: Uint8Array, size: number): Uint8Array {
  const o = new Uint8Array(size); let i = 0, n = 0, op = 0; const by = () => { if (i >= s.length) throw new RangeError("past the end"); return s[i++]!; }, long = () => { let v = 0, b = by(); while (b === 0) { v += 255; b = by(); } return v + b; };
  const lits = () => { const b = by(); if (b & 0xf0) { op = b; return 0; } op = 0; return b === 0 ? long() + 18 : b + 3; }, take = (k: number) => { for (; k > 0 && n < size; k--) o[n++] = by(); };
  let k = lits(); take(k); if (!op) op = by();
  while (op !== 0x11 && n < size) {
    let len: number, off: number; const two = () => { const a = by(), b = by(); k = a & 3; return (a >> 2) | (b << 6); };
    if (op >= 0x40) { len = (op >> 4) - 1; const b = by(); off = (((op >> 2) & 3) | (b << 2)) + 1; k = op & 3; } else if (op >= 0x20) { len = op === 0x20 ? long() + 0x21 : op - 0x1e; off = two() + 1; } else { len = op & 7 ? (op & 7) + 2 : long() + 9; const hi = (op & 8) << 11; off = two() + hi + 0x4000; }
    if (off > n) throw new RangeError("bad copy"); for (; len > 0 && n < size; len--, n++) o[n] = o[n - off]!;
    if (k) { take(k); op = by(); } else { k = lits(); take(k); if (!op) { if (n >= size) break; op = by(); } }
  } return o;
}
function parts2004(f: Uint8Array): Parts {
  const hd = f.slice(0x80, 0x80 + 0x6c); let seed = 1; for (let i = 0; i < hd.length; i++) { seed = (Math.imul(seed, 0x343fd) + 0x269ec3) | 0; hd[i]! ^= (seed >> 16) & 255; } if (String.fromCharCode(...hd.slice(0, 11)) !== "AcFssFcAJMB") throw new DxfError("That DWG is damaged or locked with a password.");
  const system = (at: number) => unpack(f.subarray(at + 20, at + 20 + u32(f, at + 8)), u32(f, at + 4)), map = system(u32(hd, 0x54) + 0x100), page = new Map<number, number>(); let addr = 0x100;
  for (let p = 0; p + 8 <= map.length; ) { const id = u32(map, p) | 0, z = u32(map, p + 4); if (id > 0) page.set(id, addr); addr += z; p += id < 0 ? 24 : 8; }
  const smAt = page.get(u32(hd, 0x5c)); if (smAt === undefined) throw new DxfError("That DWG is damaged: its list of parts is missing."); const sm = system(smAt), out = new Map<string, Uint8Array>(); let p = 20;
  for (let i = 0, n = u32(sm, 0); i < n && p + 96 <= sm.length; i++) {
    const size = u32(sm, p), count = u32(sm, p + 8), max = u32(sm, p + 12), packed = u32(sm, p + 20) === 2, name = String.fromCharCode(...sm.subarray(p + 32, p + 96)).replace(/\0.*$/s, ""); p += 96; const want = /^AcDb:(Handles|AcDbObjects|Header|Classes|AcDsPrototype_1b)$/.test(name); if (size > 6e8) throw new DxfError("That drawing is too big to open here."); const o = want ? new Uint8Array(size) : null;
    for (let k = 0; k < count; k++, p += 16) { if (!o) continue; const at = page.get(u32(sm, p)), start = u32(sm, p + 8); if (at === undefined) continue; const mask = (0x4164536b ^ at) >>> 0, z = (u32(f, at + 8) ^ mask) >>> 0, raw = f.subarray(at + 32, at + 32 + z), d = packed ? unpack(raw, max) : raw; o.set(d.subarray(0, Math.max(0, Math.min(d.length, size - start))), start); } if (o) out.set(name, o);
  }
  return named(out);
}
function named(out: Map<string, Uint8Array>): Parts {
  const objects = out.get("AcDb:AcDbObjects"), handles = out.get("AcDb:Handles"); if (!objects || !handles) throw new DxfError("That DWG is damaged: its objects are missing."); return { objects, handles, header: out.get("AcDb:Header") ?? null, classes: out.get("AcDb:Classes") ?? null, base: 0, store: out.get("AcDb:AcDsPrototype_1b") };
}
/** Files saved as 2013 or later keep solids in a store of their own, each under its object's handle. */
function stored(b: Uint8Array | undefined): Map<number, Uint8Array> {
  const m = new Map<number, Uint8Array>(); if (!b) return m; const mark = [0xac, 0xd5, 0x5f, 0x64, 0x61, 0x74, 0x61, 0x5f];
  for (let i = b.indexOf(0xac); i >= 0 && i + 48 < b.length; i = b.indexOf(0xac, i + 1)) { if (!mark.every((c, j) => b[i + j] === c)) continue; const list: [number, number][] = []; let p = i + 48; while (p + 20 <= b.length && u32(b, p) === 20 && u32(b, p + 4) === 1) { list.push([u32(b, p + 8) + u32(b, p + 12) * 2 ** 32, u32(b, p + 16)]); p += 20; } for (const [h, o] of list) { if (p + o + 4 > b.length) continue; const n = u32(b, p + o), d = b.subarray(p + o + 4, p + o + 4 + n); if (d.length === n && n > 60 && /BinaryFile/.test(String.fromCharCode(...d.subarray(0, 15)))) m.set(h, d); } } return m;
}
function index(h: Uint8Array): Map<number, number> {
  const m = new Map<number, number>(); let p = 0; while (p + 2 <= h.length) { const z = (h[p]! << 8) | h[p + 1]!; if (z <= 2) break; let q = p + 2, a = 0, l = 0; const e = p + z; while (q < e) { let v = 0, s = 1, b; do { b = h[q++]!; v += (b & 127) * s; s *= 128; } while (b & 128); a += v; v = 0; s = 1; while ((b = h[q++]!) & 128) { v += (b & 127) * s; s *= 128; } v += (b & 63) * s; l += b & 64 ? -v : v; m.set(a, l); } p = e + 2; } return m;
}
/** Units and sizes from the drawing's settings. */
function settings(b: Uint8Array, ver: number): Map<string, string> {
  const m = new Map<string, string>(); try {
    let p = 16; const bytes = u32(b, p); p += 4; if (ver >= 2010 && u32(b, p) === 0) p += 4; let q = new Bits(b, p * 8, undefined, ver); const late = ver >= 2007; if (late) { const start = p * 8, bits = q.rl(); q = new Bits(b, start + 32, undefined, ver); q.strings = textAt(b, start, start + bits, ver); } void bytes;
    const B = (n: number) => { for (let i = 0; i < n; i++) q.bit(); }, S = (n: number) => { for (let i = 0; i < n; i++) q.bs(); }, L = (n: number) => { for (let i = 0; i < n; i++) q.bl(); }, D = (n: number) => { for (let i = 0; i < n; i++) q.bd(); }, T = (n: number) => { for (let i = 0; i < n; i++) q.t(); }, H = (n: number) => { if (!late) for (let i = 0; i < n; i++) q.h(); };
    if (ver >= 2013) q.bll(); D(4); T(4); L(2); if (ver < 2004) H(1); B(9); if (ver >= 2004) B(1); B(4); B(2); B(3); B(2); S(2); m.set("$LUNITS", String(q.bs())); S(3); S(2); if (ver >= 2004) L(3); S(5); S(14); m.set("$LTSCALE", String(q.bd())); D(8); D(5); D(4); D(3); if (ver < 2007) T(1); L(4); if (ver >= 2004) L(3); L(4); q.cmc(); q.h(); H(5); D(1);
    for (let i = 0; i < 2; i++) { D(9); for (let k = 0; k < 4; k++) q.rd(); D(10); H(2); S(1); H(1); D(18); } T(2); m.set("$DIMSCALE", String(q.bd())); D(8); if (late) { D(2); S(1); q.cmc(); } B(6); S(3); if (late) S(1); m.set("$DIMTXT", String(q.bd())); D(8); B(1); S(1); B(4); q.cmc(); q.cmc(); q.cmc(); S(11); B(2); S(4); B(1); S(1); if (late) B(1); if (ver >= 2010) { B(1); D(1); T(1); D(1); T(1); } H(5); S(2); H(9); if (ver < 2004) H(1); H(3); S(2); T(2); H(3); if (ver >= 2004) H(2); L(1); const u = q.bs(); if (u <= 24) m.set("$INSUNITS", String(u));
  } catch { /* the drawing still opens, read as inches */ } return m;
}
function classNames(b: Uint8Array | null, ver: number): Map<number, string> {
  const m = new Map<number, string>(); if (!b) return m; try { const size = u32(b, 16); let p = 20; if (ver >= 2010 && u32(b, p) === 0) p += 4; let q = new Bits(b, p * 8, undefined, ver), end = p * 8 + size * 8 - 40; if (ver >= 2007) { const start = p * 8, bits = q.rl(); end = start + bits; q.strings = textAt(b, start, end, ver); q.bl(); q.bit(); end = q.strings ? q.strings.p : end; } else if (ver >= 2004) { q.bs(); q.rc(); q.rc(); q.bit(); } void (q = q);
    while (q.p < end && m.size < 5000) { const n = q.bs(); if (n < 500 || n > 20000) break; q.bs(); q.t(); q.t(); const d = q.t(); q.bit(); q.bs(); if (ver >= 2004) { q.bl(); q.bs(); q.bs(); q.bl(); q.bl(); } m.set(n, d); } } catch { /* names are only for the list of what was left out */ } return m;
}

/** A multileader: its arrows and its note. */
function noteWithLeaders(q: Bits, H: Bits, own: number, ver: number): Raw[] {
  const out: Raw[] = [], xy = (g: G[], [x, y]: P3, c = 10) => { g.push([c, String(x)], [c + 10, String(y)]); }, few = (n: number) => { if (n > 5000) throw new RangeError("too many"); return n; }; void H; void own; if (ver >= 2010) q.bs();
  for (let i = 0, n = few(q.bl()); i < n; i++) { q.bit(); q.bit(); const join = q.bd3(), dir = q.bd3(); for (let k = few(q.bl()); k > 0; k--) { q.bd3(); q.bd3(); } q.bl(); const land = q.bd(); for (let k = 0, m = few(q.bl()); k < m; k++) { const P: P3[] = []; for (let j = few(q.bl()); j > 0; j--) P.push(q.bd3()); const nb = few(q.bl()); for (let j = 0; j < nb; j++) { q.bl(); q.bd3(); q.bd3(); } q.bl(); if (ver >= 2010) { q.bs(); q.cmc(); q.bl(); q.bd(); q.bl(); } if (P.length) { const g: G[] = []; for (const p of [...P, join, [join[0] + dir[0] * land, join[1] + dir[1] * land, 0] as P3]) xy(g, p); g.push([71, "1"]); out.push({ type: "LEADER", g, kids: [] }); } } if (ver >= 2010) q.bs(); }
  q.bd(); q.bd3(); const ht = q.bd(); q.bd(); q.bd(); q.bs(); q.bs(); q.bs(); q.bs(); if (q.bit()) { const t = q.t(); q.bd3(); const at = q.bd3(), dir = q.bd3(), g: G[] = [[40, String(ht)], [71, "1"], [1, t]]; xy(g, at); xy(g, dir, 11); out.push({ type: "MTEXT", g, kids: [] }); } return out;
}

type Rec = { raw: Raw | null; owner: number; mode: number; layer: number; lt: number | "solid" | null; block?: number; hidden: boolean; name: string };
export function readDwg(f: Uint8Array): DxfRead {
  const tag = String.fromCharCode(...f.slice(0, 6)), ver = ({ AC1015: 2000, AC1018: 2004, AC1021: 2007, AC1024: 2010, AC1027: 2013, AC1032: 2018 } as Record<string, number>)[tag];
  if (!ver) throw new DxfError(/^AC10/.test(tag) ? "That DWG is from before AutoCAD 2000. Save it again in a newer format, then open it here." : "That file isn't a DWG drawing.");
  let part: Parts; try { part = ver === 2000 ? parts2000(f) : ver === 2007 ? named(parts2007(f)) : parts2004(f); } catch (e) { throw e instanceof DxfError ? e : new DxfError("That DWG is damaged and couldn't be read."); }
  const store = stored(part.store), b = part.objects, at = index(part.handles), cls = classNames(part.classes, ver), vars = part.header ? settings(part.header, ver) : new Map<string, string>(), skipped: Record<string, number> = {}, recs = new Map<number, Rec>(), layers = new Map<number, LayerDef>(), layerLt = new Map<number, number>(), ltypes = new Map<number, string>(), heads = new Map<number, { name: string; base: Pt }>(), tabs: RawLayout[] = [], panes: RawPane[] = []; let bad = 0;
  const say = (n: string) => { skipped[n] = (skipped[n] ?? 0) + 1; };
  for (const [h, pos] of at) {
    try {
      let p = pos, size = 0, s = 1, w; do { w = u16(b, p); p += 2; size += (w & 0x7fff) * s; s *= 32768; } while (w & 0x8000); let hs = 0; if (ver >= 2010) { let x; s = 1; do { x = b[p++]!; hs += (x & 127) * s; s *= 128; } while (x & 128); }
      const start = p * 8, q = new Bits(b, start, start + size * 8, ver); let type: number; if (ver >= 2010) { const k = q.bb(); type = k === 0 ? q.rc() : k === 1 ? q.rc() + 0x1f0 : q.rs(); } else type = q.bs(); const end = ver >= 2010 ? start + size * 8 - hs : start + q.rl(), H = new Bits(b, end, start + size * 8, ver); if (ver >= 2007) q.strings = textAt(b, start, end, ver);
      const own = q.h(); for (let n = q.bs(); n; n = q.bs()) { q.h(); q.p += n * 8; }
      if (type === 51 || type === 57 || type === 49) {
        const nr = q.bl(), nox = ver >= 2004 ? q.bit() : 0; if (ver >= 2013) q.bit(); const name = q.t(); if (ver >= 2007) q.bs(); else { q.bit(); q.bs(); q.bit(); } H.h(own); for (let i = 0; i < nr; i++) H.h(own); if (!nox) H.h(own); H.h(own);
        if (type === 57) ltypes.set(h, name); else if (type === 49) { q.bit(); q.bit(); q.bit(); q.bit(); q.bit(); if (ver >= 2004) q.bl(); const [x, y] = q.bd3(); heads.set(h, { name, base: { x, y } }); }
        else { const v = q.bs(), c = q.cmc(), hex = typeof c === "string" ? c : fromAci(c); H.h(own); if (ver >= 2007) H.h(own); layerLt.set(h, H.h(own)); layers.set(h, { name: name || "0", color: hex, on: !(v & 3), ...(v & 8 ? { locked: true } : {}) }); }
        continue;
      }
      const cn = type >= 500 ? cls.get(type) ?? "" : "";
      if (cn === "LAYOUT" || type === 82) {
        try { // a layout tab: its paper, its name and which block holds what is on it
          const nr = q.bl(), nox = ver >= 2004 ? q.bit() : 0; if (ver >= 2013) q.bit(); q.t(); q.t(); q.bs(); const left = q.bd(), low = q.bd(); q.bd(); q.bd(); const pw = q.bd(), ph = q.bd(); q.t(); q.bd(); q.bd(); const mm = q.bs() === 1, turn = q.bs(); q.bs(); for (let i = 0; i < 4; i++) q.bd(); if (ver < 2004) q.t(); q.bd(); q.bd(); q.t(); q.bs(); q.bd(); q.bd(); q.bd(); if (ver >= 2004) { q.bs(); q.bs(); q.bs(); }
          const name = q.t(), order = q.bl(); H.h(own); for (let i = 0; i < nr; i++) H.h(own); if (!nox) H.h(own); if (ver >= 2004) H.h(own); if (ver >= 2007) H.h(own); tabs.push({ name, order, w: (turn & 1 ? ph : pw) / 25.4, h: (turn & 1 ? pw : ph) / 25.4, left: left / 25.4, low: low / 25.4, mm, block: H.h(own) });
        } catch { /* the drawing itself still opens */ } continue;
      }
      const drawn = (type >= 1 && type <= 41) || (type >= 44 && type <= 47) || type === 77 || type === 78 || /^(MULTILEADER|IMAGE|WIPEOUT|ACAD_TABLE|MESH|HELIX|PDFUNDERLAY|DGNUNDERLAY|DWFUNDERLAY|OLE2FRAME|ACAD_PROXY_ENTITY|SURFACE|.*SURFACE)$/.test(cn) || type === 74; if (!drawn) continue;
      if (q.bit()) { const n = ver >= 2010 ? q.bll() : q.rl(); q.p += n * 8; } const mode = q.bb(), nr = q.bl(), nox = ver >= 2004 ? q.bit() : 0; if (ver >= 2013) q.bit(); const nolinks = ver < 2004 ? q.bit() : 1; let ch = false; const ci = q.bs(); if (ver >= 2004) { if (ci & 0x8000) q.bl(); if (ci & 0x4000) ch = true; if (ci & 0x2000) q.bl(); } q.bd(); const lf = q.bb(); q.bb(); if (ver >= 2007) { q.bb(); q.rc(); } if (ver >= 2010) { q.bit(); q.bit(); q.bit(); } const hidden = (q.bs() & 1) === 1; q.rc();
      const owner = mode === 0 ? H.h(own) : 0; for (let i = 0; i < nr; i++) H.h(own); if (!nox) H.h(own); if (!nolinks) { H.h(own); H.h(own); } if (ch) H.h(own); const layer = H.h(own), lt = lf === 3 ? H.h(own) : lf === 2 ? "solid" : null;
      const g: G[] = [], n = (c: number, v: number) => { g.push([c, String(v)]); }, pt = (v: P3 | Pt, c = 10) => { const [x, y, z] = Array.isArray(v) ? v : [v.x, v.y, 0]; n(c, x); n(c + 10, y); if (z) n(c + 20, z); }, ext = (e: P3) => { if (e[2] < 0) n(230, -1); }, out = (name: string, block?: number): Rec => ({ raw: { type: name, g, kids: [] }, owner, mode, layer, lt, block, hidden, name });
      const text = () => { const k = q.rc(); if (!(k & 1)) q.rd(); const a = q.rd2(); let c = a; if (!(k & 2)) c = { x: q.dd(a.x), y: q.dd(a.y) }; const e = q.be(); q.bt(); if (!(k & 4)) q.rd(); const r = k & 8 ? 0 : q.rd(), ht = q.rd(); if (!(k & 16)) q.rd(); const s2 = q.t(); if (!(k & 32)) q.bs(); const ha = k & 64 ? 0 : q.bs(), va = k & 128 ? 0 : q.bs(); pt(a); if (ha || va) pt(c, 11); n(40, ht); g.push([1, s2]); n(50, r * DEG); n(72, ha); return { e, va }; };
      let r: Rec | null = null;
      switch (type) {
        case 1: { const { e, va } = text(); n(73, va); ext(e); r = out("TEXT"); break; }
        case 2: { const { e, va } = text(); n(74, va); ext(e); if (ver >= 2010) q.rc(); let plain2 = true; if (ver >= 2018) plain2 = q.rc() === 1; if (plain2) { q.t(); q.bs(); n(70, q.rc()); } r = out("ATTRIB"); break; }
        case 3: r = out("ATTDEF"); break; case 4: case 5: case 6: case 14: case 9: break;
        case 7: case 8: { pt(q.bd3()); const k = q.bb(); let x = 1, y = 1; if (k === 0) { x = q.rd(); y = q.dd(x); q.dd(x); } else if (k === 1) { y = q.dd(1); q.dd(1); } else if (k === 2) x = y = q.rd(); n(41, x); n(42, y); n(50, q.bd() * DEG); ext(q.bd3()); const has = q.bit(); if (has && ver >= 2004) q.bl(); if (type === 8) { n(70, q.bs()); n(71, q.bs()); n(44, q.bd()); n(45, q.bd()); } r = out("INSERT", H.h(own)); break; }
        case 10: { const k = q.rc(); pt(q.bd3()); if (q.bd() >= 0) q.bd(); if (ver >= 2010) q.bl(); n(42, q.bd()); n(70, k); r = out("VERTEX"); break; } case 11: { const k = q.rc(); pt(q.bd3()); n(70, k); r = out("VERTEX"); break; } case 12: case 13: r = out("MESHVERTEX"); break;
        case 15: { const k = q.bs(); q.bs(); q.bd(); q.bd(); const th = q.bt(), z = q.bd(); ext(q.be()); n(70, k); if (th) n(39, th); if (z) n(30, z); r = out("POLYLINE"); break; } case 16: { q.rc(); n(70, q.rc() & 1); r = out("POLYLINE"); break; }
        case 17: case 18: { pt(q.bd3()); n(40, q.bd()); const th = q.bt(); if (th) n(39, th); ext(q.be()); if (type === 17) { n(50, q.bd() * DEG); n(51, q.bd() * DEG); } r = out(type === 17 ? "ARC" : "CIRCLE"); break; }
        case 19: { const fl = q.bit(), x0 = q.rd(), x1 = q.dd(x0), y0 = q.rd(), y1 = q.dd(y0); let z0 = 0, z1 = 0; if (!fl) { z0 = q.rd(); z1 = q.dd(z0); } const th = q.bt(); pt([x0, y0, z0]); pt([x1, y1, z1], 11); if (th) n(39, th); r = out("LINE"); break; }
        case 20: case 21: case 22: case 23: case 24: case 25: case 26: { H.h(own); r = out("DIMENSION", H.h(own)); break; }
        case 34: { const c = q.bd3(), w2 = q.bd(), h2 = q.bd(), to = q.bd3(), dir = q.bd3(), twist = q.bd(), tall = q.bd(); for (let i = 0; i < 4; i++) q.bd(); const at = q.rd2(); panes.push({ h, block: mode === 0 ? owner : -1, c: { x: c[0], y: c[1] }, w: w2, hh: h2, at: { x: at.x + to[0], y: at.y + to[1] }, tall, flat: Math.abs(dir[0]) + Math.abs(dir[1]) < 1e-9 && dir[2] > 0 && Math.abs(twist) < 1e-9 }); break; }
        case 27: case 40: case 41: break; // points and endless lines
        case 28: { const flag = q.bit(), zz = q.bit(), a: P3 = [q.rd(), q.rd(), zz ? 0 : q.rd()], P = [a]; for (let i = 0; i < 3; i++) { const w2 = P[P.length - 1]!; P.push([q.dd(w2[0]), q.dd(w2[1]), q.dd(w2[2])]); } void flag; n(70, 1); P.forEach((v) => { n(10, v[0]); n(20, v[1]); }); r = out("LWPOLYLINE"); break; }
        case 31: case 32: { q.bt(); q.bd(); const P = [q.rd2(), q.rd2(), q.rd2(), q.rd2()]; P.forEach((v, i) => pt(v, 10 + i)); ext(q.be()); r = out("SOLID"); break; }
        case 35: { pt(q.bd3()); pt(q.bd3(), 11); const e = q.bd3(); n(40, q.bd()); n(41, q.bd()); n(42, q.bd()); ext(e); r = out("ELLIPSE"); break; }
        case 36: { let sc = q.bl(); if (ver >= 2013) { const f1 = q.bl(), kp = q.bl(); if (f1 & 1) sc = 2; if (kp === 15) sc = 1; } n(71, q.bl()); let nk = 0, nc = 0, nf = 0, wt = 0; if (sc === 2) { q.bd(); q.bd3(); q.bd3(); nf = q.bl(); } else { q.bit(); q.bit(); q.bit(); q.bd(); q.bd(); nk = q.bl(); nc = q.bl(); wt = q.bit(); } if (nk + nc + nf > 200000) throw new RangeError("too many"); for (let i = 0; i < nk; i++) n(40, q.bd()); for (let i = 0; i < nc; i++) { pt(q.bd3()); if (wt) q.bd(); } for (let i = 0; i < nf; i++) pt(q.bd3(), 11); r = out("SPLINE"); break; }
        case 37: case 38: case 39: { const empty = q.bit(), far = store.get(h); let s = ""; if (far) s = sabText(far) ?? ""; else if (!empty) { q.bit(); const form = q.bs(); if (form === 2 && ver < 2013) { const a: number[] = [], left = end - q.p; if (left > 8 * 3e7) throw new RangeError("too much"); while (q.p + 8 <= end) a.push(q.rc()); s = sabText(Uint8Array.from(a)) ?? ""; } else if (form === 1) for (let k = q.bl(); k; k = q.bl()) { if (s.length > 3e7) throw new RangeError("too much"); const a = new Uint8Array(k); for (let i = 0; i < k; i++) a[i] = q.rc(); s += cp1252.decode(a); } } g.push([1, s]); r = out(type === 37 ? "REGION" : type === 38 ? "3DSOLID" : "BODY"); break; }
        case 44: { pt(q.bd3()); const e = q.bd3(); pt(q.bd3(), 11); q.bd(); if (ver >= 2007) q.bd(); n(40, q.bd()); n(71, q.bs()); q.bs(); q.bd(); q.bd(); g.push([1, q.t()]); if (!g.some((x) => x[0] === 21)) n(21, 0); ext(e); r = out("MTEXT"); break; }
        case 45: { q.bit(); q.bs(); q.bs(); const k = q.bl(); if (k > 100000) throw new RangeError("too many"); for (let i = 0; i < k; i++) pt(q.bd3()); let tip = 1; try { for (let i = 0; i < 5; i++) q.bd3(); if (ver < 2010) { q.bd(); q.bd(); } q.bit(); tip = q.bit(); } catch { /* most have one */ } n(71, tip); r = out("LEADER"); break; }
        case 77: { const k = q.bs(); if (k & 4) q.bd(); if (k & 8) n(38, q.bd()); if (k & 2) n(39, q.bd()); if (k & 1) ext(q.bd3()); const np = q.bl(), nb = k & 16 ? q.bl() : 0; if (k & 1024) q.bl(); if (k & 32) q.bl(); if (np > 1e6) throw new RangeError("too many"); const P: Pt[] = []; for (let i = 0; i < np; i++) { const w2 = P[i - 1]; P.push(w2 ? { x: q.dd(w2.x), y: q.dd(w2.y) } : q.rd2()); } const bu: number[] = []; for (let i = 0; i < nb; i++) bu.push(q.bd()); n(70, k & 512 ? 1 : 0); P.forEach((v, i) => { n(10, v.x); n(20, v.y); if (bu[i]) n(42, bu[i]!); }); r = out("LWPOLYLINE"); break; }
        case 78: {
          if (ver >= 2004) { q.bl(); q.bl(); q.bd(); q.bd(); q.bl(); q.bd(); const nc = q.bl(); if (nc > 1000) throw new RangeError("too many"); for (let i = 0; i < nc; i++) { q.bd(); q.bs(); q.bl(); q.rc(); } q.t(); } q.bd(); const e = q.bd3(); g.push([2, q.t()]); const solid = q.bit(); n(70, solid); q.bit(); const np = q.bl(); n(91, np); if (np > 100000) throw new RangeError("too many");
          for (let i = 0; i < np; i++) { const fl = q.bl(); n(92, fl); if (fl & 2) { const bul = q.bit(); n(72, bul); n(73, q.bit()); const k = q.bl(); n(93, k); for (let j = 0; j < k; j++) { pt(q.rd2()); if (bul) n(42, q.bd()); } } else { const k = q.bl(); n(93, k); for (let j = 0; j < k; j++) { const t = q.rc(); n(72, t); if (t === 1) { pt(q.rd2()); pt(q.rd2(), 11); } else if (t === 2) { pt(q.rd2()); n(40, q.bd()); n(50, q.bd() * DEG); n(51, q.bd() * DEG); n(73, q.bit()); } else if (t === 3) { pt(q.rd2()); pt(q.rd2(), 11); n(40, q.bd()); n(50, q.bd() * DEG); n(51, q.bd() * DEG); n(73, q.bit()); } else if (t === 4) { n(94, q.bl()); const ra = q.bit(); n(73, ra); n(74, q.bit()); const nk = q.bl(), nc = q.bl(); if (nk + nc > 100000) throw new RangeError("too many"); n(95, nk); n(96, nc); for (let z = 0; z < nk; z++) n(40, q.bd()); for (let z = 0; z < nc; z++) { pt(q.rd2()); if (ra) n(42, q.bd()); } if (ver >= 2010) { const nf = q.bl(); for (let z = 0; z < nf; z++) q.rd2(); if (nf) { q.rd2(); q.rd2(); } } } else throw new RangeError("bad edge"); } } q.bl(); }
          q.bs(); q.bs(); if (!solid) { n(52, q.bd() * DEG); n(41, q.bd()); } ext(e); r = out("HATCH"); break;
        }
        case 29: case 30: r = out("POLYMESH"); break;
        default: if (cn === "MULTILEADER") { r = out("GROUP"); r.raw!.kids = noteWithLeaders(q, H, own, ver); break; } if (cn === "ACAD_TABLE") { pt(q.bd3()); const k = q.bb(); if (k === 0) { const x = q.rd(); q.dd(x); q.dd(x); } else if (k === 1) { q.dd(1); q.dd(1); } else if (k === 2) q.rd(); n(50, q.bd() * DEG); r = out("INSERT", H.h(own)); break; }
          r = out(({ 33: "shape", 46: "tolerance", 47: "multiline", 74: "embedded object" } as Record<number, string>)[type] ?? ({ MULTILEADER: "multileader", ACAD_TABLE: "table", IMAGE: "picture" } as Record<string, string>)[cn] ?? (cn.toLowerCase().replace(/_/g, " ") || "other object"));
      }
      if (r) recs.set(h, r);
    } catch { bad++; }
  }
  if (!recs.size && bad) throw new DxfError("That DWG couldn't be read. Save it as DXF in your CAD program, then open the DXF.");
  for (const [h, l] of layers) { const k = ltNamed(ltypes.get(layerLt.get(h) ?? 0) ?? ""); if (k) l.lt = k; }
  const main: Raw[] = [], blocks: RawFile["blocks"] = new Map(), nameOf = new Map<number, string>(), used = new Set<string>(); for (const [h, k] of heads) { let nm = k.name.toUpperCase(); if (used.has(nm)) nm = `${nm}#${h}`; used.add(nm); nameOf.set(h, nm); if (!/^\*(MODEL|PAPER)_SPACE/i.test(k.name)) blocks.set(nm, { base: k.base, ents: [] }); }
  for (const [h, r] of recs) {
    if (!r.raw || r.hidden) continue; const { raw } = r; raw.g.push([8, layers.get(r.layer)?.name ?? "0"]); if (r.lt === "solid") raw.g.push([6, "CONTINUOUS"]); else if (r.lt !== null) { const k = ltypes.get(r.lt); if (k) raw.g.push([6, k]); } for (const k of raw.type === "GROUP" ? raw.kids : []) k.g.push([8, layers.get(r.layer)?.name ?? "0"]); if (r.block !== undefined) raw.g.push([2, nameOf.get(r.block) ?? ""]); void h;
    if (r.mode === 2) { main.push(raw); continue; } if (r.mode === 1) continue; const up = recs.get(r.owner); if (up?.raw && up.raw !== raw) { up.raw.kids.push(raw); continue; } const hd = heads.get(r.owner); if (!hd) continue; if (/^\*MODEL_SPACE$/i.test(hd.name)) main.push(raw); else blocks.get(nameOf.get(r.owner)!)?.ents.push(raw);
  }
  if (bad) skipped["damaged or unknown"] = bad; void say; const ours = [...layers].find(([, l]) => l.name === WINDOWS); if (ours) layers.delete(ours[0]); const papers = new Set(tabs.map((t) => t.block)), notes = !ours ? undefined : [...recs.values()].filter((r) => r.name === "TEXT" && r.raw && (r.mode === 1 || papers.has(r.owner))).map((r) => { const v = (c: number) => r.raw!.g.find((x) => x[0] === c)?.[1] ?? "0"; return { block: r.mode === 1 ? -1 : r.owner, at: { x: Number(v(10)), y: Number(v(20)) }, s: v(1) }; }); const done = buildDrawing({ vars, layers: [...layers.values()], blocks, main, skipped }), sheets = sheetsFrom(tabs, panes, unitOf(vars), new Set(tabs.map((t) => t.block).filter((k) => !panes.some((q) => q.block === k))), notes); if (sheets.length) done.drawing.sheets = sheets; return done;
}
