import { describe, expect, it } from "vitest";
import { assemble, type RawRead } from "./assemble";
import { writeDxf } from "./dxf";
import { findLines } from "./findlines";
import { bestScale, bestSheet, fits, SHEETS, writePdf } from "./pdf";
import { buildPlan } from "./plan";
import { solve } from "./solve";
import { findPaper, fullQuad, homography } from "./straighten";
import { parseVision } from "./vision";
import { sortWords } from "./words";

const L = (a: number, b: number, c: number, d: number) => ({ a: { x: a, y: b }, b: { x: c, y: d } });
const raw: RawRead = { w: 1000, h: 800, src: "read", sizes: [], walls: [L(100, 100, 900, 100), L(900, 100, 900, 600), L(900, 600, 100, 600), L(100, 600, 100, 100), L(500, 100, 500, 600)], openings: [{ p: { x: 500, y: 300 }, kind: "door", inches: 32 }, { p: { x: 300, y: 600 }, kind: "window", px: 90 }], rooms: [{ name: "Bed 1", p: { x: 300, y: 300 } }],
  dims: [{ text: "12'", inches: 144, at: { x: 300, y: 60 }, dir: "h" }, { text: "10'", inches: 120, at: { x: 700, y: 60 }, dir: "h" }, { text: "14'", inches: 168, at: { x: 50, y: 350 }, dir: "v" }] };
const made = () => { const s = assemble(raw), v = solve(s), p = buildPlan(s, v); return { s, v, p }; };

describe("DXF", () => {
  const { s, v, p } = made(), t = writeDxf(s, v, p, 48), l = t.split("\r\n"), pairs: [string, string][] = []; for (let i = 0; i + 1 < l.length; i += 2) pairs.push([l[i]!.trim(), l[i + 1]!]);
  it("is inches, at full size, on the five layers", () => {
    const at = (n: string) => pairs.findIndex((q) => q[1] === n); expect(pairs[at("$ACADVER") + 1]![1]).toBe("AC1015"); expect(pairs[at("$INSUNITS") + 1]![1]).toBe("1"); expect(t).not.toMatch(/@[A-Z]/);
    const ents = new Set<string>(); let on = false, wx: number[] = [], layer = ""; for (const [c, x] of pairs) { if (c === "2" && x === "ENTITIES") on = true; if (on && c === "0" && x === "ENDSEC") break; if (!on) continue; if (c === "8") { layer = x; ents.add(x); } if (layer === "A-WALL" && (c === "10" || c === "11")) wx.push(Number(x)); }
    expect([...ents].sort()).toEqual(["A-ANNO-DIMS", "A-ANNO-TEXT", "A-DOOR", "A-GLAZ", "A-WALL"]); expect(Math.min(...wx)).toBeCloseTo(0); expect(Math.max(...wx)).toBeCloseTo(144 + 120 + 4.5 + 13);
  });
  it("gives every object its own handle below the next free one", () => { const h = pairs.filter((q) => q[0] === "5").map((q) => q[1]); expect(new Set(h.slice(1)).size).toBe(h.length - 1); expect(Math.max(...h.slice(1).map((x) => parseInt(x, 16)))).toBeLessThan(parseInt(pairs[pairs.findIndex((q) => q[1] === "$HANDSEED") + 1]![1], 16)); });
});
describe("PDF", () => {
  it("picks a sheet and scale the plan fits, and writes a file", async () => { const { s, v, p } = made(), b = bestSheet(p); expect(fits(p, b.sheet, b.fpi)).toBe(true); expect(bestScale(p, SHEETS[4])).toBeLessThanOrEqual(4); const f = await writePdf(s, v, p, { ...b, title: { project: "Test “job”", address: "", drawn: "", date: "" }, head: null }); expect(new TextDecoder().decode(f.slice(0, 5))).toBe("%PDF-"); });
});
describe("AI answer", () => {
  it("keeps what makes sense and drops the rest", () => {
    const r = parseVision({ walls: [{ a: [100, 100], b: [900, 100] }, { a: [0, "x"], b: [1, 2] }, { a: [5000, 0], b: [0, 0] }, { a: [900, 100], b: [900, 1010] }], openings: [{ kind: "portal", at: [1, 1] }, { kind: "door", at: [300, 100], width: "3'-0\"" }], rooms: [{ name: "<b>Bed</b>", at: [500, 500] }], dimensions: [{ text: "20'-0\"", from: [100, 50], to: [900, 50] }, { text: "about twenty", from: [1, 1], to: [2, 2] }], roomSizes: [{ text: "12 x 14", at: [400, 400] }], scale: "1/4\" = 1'-0\"" }, 2000, 1000);
    expect(r.walls).toEqual([L(200, 100, 1800, 100), L(1800, 100, 1800, 1000)]); expect(r.openings).toEqual([{ p: { x: 600, y: 100 }, kind: "door", px: 0, inches: 36 }]); expect(r.dims[0]!.inches).toBe(240); expect(r.rooms[0]!.name).not.toContain("<"); expect(r.sizes[0]!.x).toBe(144); expect(r.scale!.feetPerPaperInch).toBe(4); expect(r.dropped).toBe(4);
  });
  it("refuses an answer with no walls", () => { for (const j of [null, "hi", {}, { walls: [] }, { walls: "none" }, []]) expect(() => parseVision(j, 10, 10)).toThrow(); });
  it("goes on to a true-scale plan", () => { const r = parseVision({ walls: [[100, 100, 900, 110], [900, 100, 890, 800], [900, 800, 100, 795], [100, 800, 108, 100]].map(([a, b, c, d]) => ({ a: [a, b], b: [c, d] })), rooms: [{ name: "Shop", at: [500, 500] }], dimensions: [{ text: "30'", from: [100, 50], to: [900, 50] }, { text: "20'", from: [50, 100], to: [50, 800] }] }, 1500, 1200), s = assemble(r), v = solve(s), p = buildPlan(s, v); expect(v.issues).toEqual([]); expect(p.rooms.map((q) => [q.name, Math.round(q.sqft)])).toEqual([["Shop", 600]]); });
});
describe("lettering", () => {
  const w = (text: string, x: number, y: number, dir: "h" | "v" = "h", n = text.length * 14) => (dir === "h" ? { text, dir, conf: 90, x0: x, x1: x + n, y0: y, y1: y + 24 } : { text, dir, conf: 90, x0: x, x1: x + 24, y0: y, y1: y + n });
  it("sorts sizes, room sizes, names and the scale", () => { const r = sortWords([w("12'", 300, 50), w("6\"", 350, 50), w("BED", 300, 300), w("ROOM", 350, 300), w("12", 300, 340), w("x", 340, 340), w("14", 360, 340), w("22'-0\"", 40, 300, "v"), w("SCALE:", 700, 900), w("1/4\"", 800, 900), w("=", 870, 900), w("1'-0\"", 900, 900)], [L(100, 80, 600, 82)], { x0: 100, y0: 100, x1: 900, y1: 700 }, 1000); expect(r.dims.map((d) => [d.inches, d.dir, !!d.from])).toEqual([[150, "h", true], [264, "v", false]]); expect(r.sizes.map((z) => [z.x, z.y])).toEqual([[144, 168]]); expect(r.rooms.map((q) => q.name)).toEqual(["BED ROOM"]); expect(r.scale?.feetPerPaperInch).toBe(4); });
});

/** A small drawing made of straight strokes and arcs, for the line finder. */
function draw(w: number, h: number) { const g = new Uint8Array(w * h).fill(255), dot = (x: number, y: number, r: number) => { for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) if (i * i + j * j <= r * r) { const X = Math.round(x + i), Y = Math.round(y + j); if (X >= 0 && Y >= 0 && X < w && Y < h) g[Y * w + X] = 30; } }; return { g: { w, h, g }, line: (a: number, b: number, c: number, d: number, r = 2) => { const n = Math.hypot(c - a, d - b); for (let t = 0; t <= n; t++) dot(a + ((c - a) * t) / n, b + ((d - b) * t) / n + 2 * Math.sin(t / 60), r); }, arc: (x: number, y: number, R: number, a0: number, a1: number) => { for (let a = a0; a <= a1; a += 0.5 / R) dot(x + R * Math.cos(a), y + R * Math.sin(a), 1); } }; }
describe("line finding", () => {
  it("finds two rooms, the door between, and leaves the dimension line out", () => {
    const d = draw(1100, 900); d.line(150, 200, 950, 200); d.line(950, 200, 950, 750); d.line(950, 750, 150, 750); d.line(150, 750, 150, 200); d.line(550, 200, 550, 400); d.line(550, 490, 550, 750); d.line(550, 400, 640, 400); d.arc(550, 400, 90, 0, Math.PI / 2); d.line(150, 100, 950, 100, 1);
    const r = findLines(d.g), s = assemble({ w: 1100, h: 900, src: "read", walls: r.walls, openings: r.openings, dims: [], sizes: [], rooms: [] }); expect(r.dimLines).toHaveLength(1); expect(s.walls).toHaveLength(7); expect(s.openings.map((o) => o.kind)).toEqual(["door"]); expect(buildPlan(s, solve(s)).rooms).toHaveLength(2);
  });
  it("makes double lines one wall down the middle", () => { const d = draw(1400, 1000); for (const k of [-7, 7]) { d.line(200 - k, 200 - k, 1200 + k, 200 - k, 1); d.line(1200 + k, 200 - k, 1200 + k, 800 + k, 1); d.line(1200 + k, 800 + k, 200 - k, 800 + k, 1); d.line(200 - k, 800 + k, 200 - k, 200 - k, 1); } const r = findLines(d.g, 1400); expect(r.walls).toHaveLength(4); for (const w of r.walls) for (const p of [w.a, w.b]) expect(Math.min(Math.abs(p.x - 200), Math.abs(p.x - 1200), Math.abs(p.y - 200), Math.abs(p.y - 800))).toBeLessThan(4); });
});
describe("paper", () => {
  it("finds a tilted sheet on a dark table, and gives up when there is none", () => {
    const w = 800, h = 600, q = [{ x: 90, y: 60 }, { x: 700, y: 40 }, { x: 750, y: 560 }, { x: 40, y: 530 }], g = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) g[y * w + x] = q.every((p, i) => { const n = q[(i + 1) % 4]!; return (n.x - p.x) * (y - p.y) - (n.y - p.y) * (x - p.x) > 0; }) ? 225 : 50; const r = findPaper({ w, h, g }); expect(r.found).toBe(true); r.quad.forEach((p, i) => expect(Math.hypot(p.x - q[i]!.x, p.y - q[i]!.y)).toBeLessThan(6));
    expect(findPaper({ w, h, g: new Uint8Array(w * h).fill(230) })).toEqual({ quad: fullQuad(w, h), found: false }); const H = homography(q as never), z = H[6]! + H[7]! + 1; expect((H[0]! + H[1]! + H[2]!) / z).toBeCloseTo(750); expect((H[3]! + H[4]! + H[5]!) / z).toBeCloseTo(560);
  });
});
