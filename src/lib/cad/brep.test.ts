import { describe, expect, it } from "vitest";
import { closes, combine, cylinder, edgesOf, fromSat, outline, prism, satCode, SIDES, toSat, triangles, volumeOf, type Shell } from "./brep";

const box = (x: number, y: number, z: number, w: number, d: number, h: number) => prism([{ x, y }, { x: x + w, y }, { x: x + w, y: y + d }, { x, y: y + d }], z, h)!, vol = (s: Shell | null) => { expect(s).not.toBeNull(); expect(closes(s!)).toBe(true); return volumeOf(s!); }, back = (s: Shell) => { const r = fromSat(toSat(s)); expect(r?.shell).toBeTruthy(); expect(r!.shell!.faces).toHaveLength(s.faces.length); return vol(r!.shell); };
const tri = (s: Shell) => s.faces.flatMap((f) => triangles(s, f)).reduce((v, [a, b, c]) => v + (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6, 0);
describe("solids", () => {
  const a = box(0, 0, 0, 10, 10, 10);
  it("makes boxes, cylinders and odd outlines", () => {
    expect(vol(a)).toBeCloseTo(1000); expect(outline(a)).toHaveLength(12); expect(vol(prism([{ x: 0, y: 0 }, { x: 0, y: 10 }, { x: 4, y: 10 }, { x: 4, y: 4 }, { x: 10, y: 4 }, { x: 10, y: 0 }], 5, -3))).toBeCloseTo(192); const c = cylinder({ x: 0, y: 0 }, 5, 0, 10)!; expect(vol(c)).toBeCloseTo((SIDES / 2) * 25 * Math.sin((2 * Math.PI) / SIDES) * 10, 6); expect(outline(c)).toHaveLength(2 * SIDES);
    expect(prism([{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 10, y: 0 }, { x: 0, y: 10 }], 0, 5)).toBeNull(); expect(prism([{ x: 0, y: 0 }, { x: 1, y: 0 }], 0, 5)).toBeNull();
  });
  it("joins, cuts and overlaps, with whole faces left", () => {
    const b = box(5, 5, 5, 10, 10, 10), j = combine(a, b, "join")!, c = combine(a, b, "cut")!, o = combine(a, b, "overlap")!; expect(vol(j)).toBeCloseTo(1875, 4); expect(vol(c)).toBeCloseTo(875, 4); expect(vol(o)).toBeCloseTo(125, 4); expect([j, c, o].map((s) => s.faces.length)).toEqual([12, 9, 6]); expect(combine(a, box(20, 0, 0, 5, 5, 5), "overlap")).toBeNull();
    const side = combine(a, box(10, 0, 0, 10, 10, 10), "join")!; expect(vol(side)).toBeCloseTo(2000, 4); expect(side.faces).toHaveLength(6); expect(side.pts).toHaveLength(8); // two boxes face to face become one
  });
  it("cuts holes through and pockets into", () => {
    const hole = combine(a, box(3, 3, -1, 4, 4, 12), "cut")!; expect(vol(hole)).toBeCloseTo(840, 4); expect(hole.faces.filter((f) => f.length === 2)).toHaveLength(2); expect(tri(hole)).toBeCloseTo(840, 4); expect(hole.faces).toHaveLength(10);
    const pipe = combine(a, cylinder({ x: 5, y: 5 }, 3, 2, 20)!, "cut")!, area = (SIDES / 2) * 9 * Math.sin((2 * Math.PI) / SIDES); expect(vol(pipe)).toBeCloseTo(1000 - area * 8, 3); expect(tri(pipe)).toBeCloseTo(1000 - area * 8, 3); let many: Shell = box(0, 0, 0, 60, 20, 6); for (let i = 0; i < 6; i++) many = combine(many, cylinder({ x: 5 + i * 10, y: 10 }, 2, -1, 8)!, "cut")!; expect(vol(many)).toBeCloseTo(7200 - 6 * 6 * (SIDES / 2) * 4 * Math.sin((2 * Math.PI) / SIDES), 2); expect(many.faces[0]!.length + many.faces.reduce((m, f) => Math.max(m, f.length), 0)).toBeGreaterThan(6);
  });
  it("writes and reads the CAD text form", () => {
    const h = combine(a, cylinder({ x: 5, y: 5 }, 3, -1, 20)!, "cut")!; expect(back(a)).toBeCloseTo(1000, 6); expect(back(h)).toBeCloseTo(volumeOf(h), 4); const t = toSat(a); expect(t.split("\n")[0]).toMatch(/^400 85 1 0/); expect(edgesOf(a)).toHaveLength(12); expect(satCode(satCode(t))).toBe(t);
    const two = { pts: [...a.pts, ...box(30, 0, 0, 5, 5, 5).pts], faces: [...a.faces, ...a.faces.map((f) => f.map((l) => l.map((i) => i + 8)))] }; expect((toSat(two).match(/^lump /gm) ?? []).length).toBe(2); const hollow = combine(a, box(2, 2, 2, 6, 6, 6), "cut")!; expect(vol(hollow)).toBeCloseTo(784, 4); expect((toSat(hollow).match(/^shell /gm) ?? []).length).toBe(2);
  });
});
