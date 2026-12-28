import { describe, expect, it } from "vitest";
import { newDrawing, type Drawing, type Ent } from "./model";
import { crc16, writeDwg } from "./dwg";
import { START } from "./dwgstart";

const make = (list: object[]): Drawing => ({ ...newDrawing(), ents: list.map((e, i) => ({ id: `${i}`, layer: "E-POWR", ...e }) as Ent) }), fmt = (n: number) => `${n}"`, line = (x: number) => ({ t: "line", a: { x, y: 0 }, b: { x, y: 12 } });
/** Walks the finished file the way a reader does: header, sections, the index, then every record. Any bad length or checksum throws. */
function walk(f: Uint8Array) {
  const v = new DataView(f.buffer, f.byteOffset), sec = Array.from({ length: v.getUint32(21, true) }, (_, i) => ({ at: v.getUint32(26 + 9 * i, true), size: v.getUint32(30 + 9 * i, true) })), end = 25 + 9 * sec.length;
  expect(new TextDecoder().decode(f.slice(0, 6))).toBe("AC1015"); expect(v.getUint16(end, true)).toBe(crc16(f, 0, 0, end) ^ 0x8461);
  const s = sec[0]!, n = v.getUint32(s.at + 16, true); expect(s.size).toBe(n + 38); expect(v.getUint16(s.at + 20 + n, true)).toBe(crc16(f, 0xc0c1, s.at + 16, s.at + 20 + n));
  const c = sec[1]!, k = v.getUint32(c.at + 16, true); expect(v.getUint16(c.at + 20 + k, true)).toBe(crc16(f, 0xc0c1, c.at + 16, c.at + 20 + k));
  const out = new Map<number, { type: number; at: number }>(); let p = sec[2]!.at;
  for (;;) {
    const z = v.getUint16(p); expect(z).toBeLessThanOrEqual(2032); expect(v.getUint16(p + z)).toBe(crc16(f, 0xc0c1, p, p + z)); if (z === 2) { p += 4; break; }
    let q = p + 2, h = 0, l = 0; while (q < p + z) { let a = 0, m = 1, b; do { b = f[q++]!; a += (b & 127) * m; m *= 128; } while (b & 128); h += a; a = 0; m = 1; while ((b = f[q++]!) & 128) { a += (b & 127) * m; m *= 128; } a += (b & 63) * m; l += b & 64 ? -a : a;
      let len = v.getUint16(l, true), lead = 2; if (len & 0x8000) { len = (len & 0x7fff) + v.getUint16(l + 2, true) * 0x8000; lead = 4; } expect(v.getUint16(l + lead + len, true)).toBe(crc16(f, 0xc0c1, l, l + lead + len)); const x = f[l + lead]!, y = f[l + lead + 1]!; expect(out.has(h)).toBe(false); out.set(h, { type: x >> 6 === 1 ? ((x & 63) << 2) | (y >> 6) : x >> 6 === 0 ? (((x & 63) << 2) | (y >> 6)) + ((((y & 63) << 2) | (f[l + lead + 2]! >> 6)) << 8) : 0, at: l }); }
    p += z + 2;
  }
  expect(p).toBe(sec[2]!.at + sec[2]!.size); expect(f.length).toBe(sec[5]!.at + sec[5]!.size); return out;
}
const count = (m: Map<number, { type: number }>, t: number) => [...m.values()].filter((r) => r.type === t).length;
describe("DWG", () => {
  it("writes an empty drawing with every starter record", () => { const m = walk(writeDwg(newDrawing(), fmt)); for (const [h] of START.objs) expect(m.has(h)).toBe(true); expect(count(m, 51)).toBe(8); expect(count(m, 19)).toBe(0); });
  it("writes each kind of object once", () => {
    const m = walk(writeDwg(make([line(0), { t: "circle", c: { x: 1, y: 1 }, r: 2 }, { t: "arc", c: { x: 1, y: 1 }, r: 2, a0: 10, a1: 90 }, { t: "pline", closed: true, pts: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }] }, { t: "text", at: { x: 0, y: 0 }, s: "20'-0\" ± ½", h: 6, rot: 0 }, { t: "sym", name: "Duplex receptacle", spec: "duplex", at: { x: 0, y: 0 }, r: 6, rot: 90 }, { t: "sym", name: "Duplex receptacle", spec: "duplex", at: { x: 9, y: 0 }, r: 6, rot: 0 }]), fmt));
    expect([19, 17, 77, 1, 7].map((t) => count(m, t))).toEqual([1, 1, 1, 1, 2]); expect(count(m, 49)).toBe(3); // two spaces and one symbol
  });
  it("splits the index of a big drawing and keeps every line", () => { expect(count(walk(writeDwg(make(Array.from({ length: 9000 }, (_, i) => line(i))), fmt)), 19)).toBe(9000); });
  it("handles a polyline too long for a short record", () => { expect(count(walk(writeDwg(make([{ t: "pline", closed: false, pts: Array.from({ length: 5000 }, (_, i) => ({ x: i + 0.123, y: Math.sin(i) })) }]), fmt)), 77)).toBe(1); });
  it("leaves out what can't be drawn, and merges layers that differ only in capitals", () => {
    const d = make([line(NaN), { t: "circle", c: { x: 0, y: 0 }, r: 0 }, { t: "text", at: { x: 0, y: 0 }, s: " ", h: 6, rot: 0 }, line(3)]); d.layers.push({ name: "e-powr", color: "#ff0000", on: true }, { name: "DEFPOINTS", color: "#ff0000", on: true }, { name: "Bad/Name*", color: "#ff0000", on: false, locked: true }); d.ents.push({ id: "z", t: "line", a: { x: 0, y: 0 }, b: { x: 1, y: 1 }, layer: "e-powr" });
    const m = walk(writeDwg(d, fmt)); expect(count(m, 19)).toBe(2); expect(count(m, 18)).toBe(0); expect(count(m, 1)).toBe(0); expect(count(m, 51)).toBe(9);
  });
});
