/**
 * The outside of a DWG saved in the AutoCAD 2007 format (AC1021): its own page layout, error-correction bytes and compression, used by that one release.
 * Written from the published Open Design Specification. The error-correction bytes are skipped, not used to repair a damaged file.
 */
import { DxfError } from "./dxf";

const u32 = (b: Uint8Array, p: number) => { if (p < 0 || p + 4 > b.length) throw new RangeError("past the end"); return (b[p]! | (b[p + 1]! << 8) | (b[p + 2]! << 16) | (b[p + 3]! << 24)) >>> 0; };
/** A 64-bit whole number; anything a real file holds fits in a normal number. */
const u64 = (b: Uint8Array, p: number) => u32(b, p) + u32(b, p + 4) * 2 ** 32;
const i64 = (b: Uint8Array, p: number) => u32(b, p) + (u32(b, p + 4) | 0) * 2 ** 32;

/** Literal runs are stored shuffled. For each leftover length: which pieces, as [from, how many], are laid down in order. Pieces of 2 and 3 are stored backwards. */
const LEFT: [number, number][][] = [[], [[0, 1]], [[0, 2]], [[0, 3]], [[0, 4]], [[4, 1], [0, 4]], [[5, 1], [1, 4], [0, 1]], [[5, 2], [1, 4], [0, 1]], [[0, 8]], [[8, 1], [0, 8]], [[9, 1], [1, 8], [0, 1]], [[9, 2], [1, 8], [0, 1]], [[8, 4], [0, 8]], [[12, 1], [8, 4], [0, 8]], [[13, 1], [9, 4], [1, 8], [0, 1]], [[13, 2], [9, 4], [1, 8], [0, 1]],
  [[8, 8], [0, 8]], [[9, 8], [8, 1], [0, 8]], [[17, 1], [9, 8], [1, 8], [0, 1]], [[16, 3], [8, 8], [0, 8]], [[16, 4], [8, 8], [0, 8]], [[20, 1], [16, 4], [8, 8], [0, 8]], [[20, 2], [16, 4], [8, 8], [0, 8]], [[20, 3], [16, 4], [8, 8], [0, 8]], [[16, 8], [8, 8], [0, 8]], [[17, 8], [16, 1], [8, 8], [0, 8]], [[25, 1], [17, 8], [16, 1], [8, 8], [0, 8]], [[25, 2], [17, 8], [16, 1], [8, 8], [0, 8]],
  [[24, 4], [16, 8], [8, 8], [0, 8]], [[28, 1], [24, 4], [16, 8], [8, 8], [0, 8]], [[28, 2], [24, 4], [16, 8], [8, 8], [0, 8]], [[30, 1], [26, 4], [18, 8], [10, 8], [2, 8], [0, 2]]];

export function unpack2007(s: Uint8Array, size: number): Uint8Array {
  const o = new Uint8Array(size); let i = 0, n = 0, len = 0, off = 0; const by = () => { if (i >= s.length) throw new RangeError("past the end"); return s[i++]!; };
  const piece = (from: number, k: number) => { if (from + k > s.length || n + k > size) throw new RangeError("past the end"); if (k === 2 || k === 3) for (let j = k - 1; j >= 0; j--) o[n++] = s[from + j]!; else for (let j = 0; j < k; j++) o[n++] = s[from + j]!; };
  const literal = (k: number) => { for (; k >= 32; k -= 32, i += 32) for (const f of [24, 16, 8, 0]) piece(i + f, 8); for (const [f, m] of LEFT[k]!) piece(i + f, m); i += k; };
  let op = by(); if ((op & 0xf0) === 0x20) { i += 2; len = by() & 7; }
  const order = () => {
    switch (op >> 4) {
      case 0: len = (op & 15) + 0x13; off = by(); op = by(); len += (op >> 3) & 0x10; off += ((op & 0x78) << 5) + 1; break;
      case 1: len = (op & 15) + 3; off = by(); op = by(); off += ((op & 0xf8) << 5) + 1; break;
      case 2: off = by(); off |= by() << 8; len = op & 7; if (!(op & 8)) { op = by(); len += op & 0xf8; } else { off++; len += by() << 3; op = by(); len += ((op & 0xf8) << 8) + 0x100; } break;
      default: len = op >> 4; off = op & 15; op = by(); off += ((op & 0xf8) << 1) + 1;
    }
  };
  while (i < s.length && n < size) {
    if (!len) { len = op + 8; if (len === 0x17) { let m = by(); len += m; if (m === 0xff) do { m = by(); m |= by() << 8; len += m; } while (m === 0xffff); } }
    literal(len); if (i >= s.length || n >= size) break; op = by(); order();
    for (;;) {
      if (off > n) throw new RangeError("bad copy"); for (; len > 0 && n < size; len--, n++) o[n] = o[n - off]!;
      len = op & 7; if (len || i >= s.length) break; op = by(); if (op >> 4 === 0) break; if (op >> 4 === 15) op &= 15; order();
    }
  }
  return o;
}
/** Drops the error-correction bytes: each block is 255 bytes with `k` of them real, and the blocks are usually dealt out like cards. */
function blocks(f: Uint8Array, at: number, count: number, k: number, dealt: boolean): Uint8Array {
  if (at < 0 || count < 1 || at + count * 255 > f.length + 255 * 2) throw new RangeError("past the end"); const o = new Uint8Array(count * k); let n = 0; for (let b = 0; b < count; b++) for (let j = 0; j < k; j++) o[n++] = f[at + (dealt ? b + j * count : b * 255 + j)] ?? 0; return o;
}
const TOP = 0x480;
export function parts2007(f: Uint8Array): Map<string, Uint8Array> {
  const first = blocks(f, 0x80, 3, 239, true), hz = u32(first, 24) | 0, hd = hz > 0 ? unpack2007(first.subarray(32, 32 + hz), 0x110) : first.slice(32, 32 + 0x110); if (u64(hd, 0) !== 0x70) throw new DxfError("That DWG is damaged or locked with a password.");
  const system = (at: number, packed: number, size: number, repeat: number) => { if (size > 1e8) throw new RangeError("too big"); const z = ((packed + 7) & ~7) * repeat, d = blocks(f, TOP + at, Math.ceil(z / 239), 239, true); return packed < size ? unpack2007(d.subarray(0, packed), size) : d.subarray(0, size); };
  const pm = system(u64(hd, 0x38), u64(hd, 0x50), u64(hd, 0x58), u64(hd, 0x18)), page = new Map<number, number>(); let addr = 0; for (let p = 0; p + 16 <= pm.length; p += 16) { const z = u64(pm, p), id = i64(pm, p + 8); if (id > 0) page.set(id, addr); addr += z; }
  const smAt = page.get(u64(hd, 0xc0)); if (smAt === undefined) throw new DxfError("That DWG is damaged: its list of parts is missing."); const sm = system(smAt, u64(hd, 0xb0), u64(hd, 0xc8), u64(hd, 0xd8)), out = new Map<string, Uint8Array>();
  for (let p = 0; p + 64 <= sm.length; ) {
    const size = u64(sm, p), nameLen = u64(sm, p + 32), how = u64(sm, p + 48), count = u64(sm, p + 56); p += 64; let name = ""; for (let j = 0; j + 1 < nameLen; j += 2) name += String.fromCharCode(sm[p + j]! | (sm[p + j + 1]! << 8)); name = name.replace(/\0.*$/s, ""); p += nameLen;
    const want = /^AcDb:(Handles|AcDbObjects|Header|Classes)$/.test(name); if (want && size > 6e8) throw new DxfError("That drawing is too big to open here."); const o = want ? new Uint8Array(size) : null;
    for (let k = 0; k < count && p + 56 <= sm.length; k++, p += 56) {
      if (!o) continue; const start = u64(sm, p), id = u64(sm, p + 16), full = u64(sm, p + 24), packed = u64(sm, p + 32), at = page.get(id); if (at === undefined) continue;
      const d = blocks(f, TOP + at, Math.ceil(((packed + 7) & ~7) / 251), 251, how === 4), v = packed < full ? unpack2007(d.subarray(0, packed), full) : d.subarray(0, full); o.set(v.subarray(0, Math.max(0, Math.min(v.length, size - start))), start);
    }
    if (o) out.set(name, o);
  }
  return out;
}
