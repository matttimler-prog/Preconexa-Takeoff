import { describe, expect, it } from "vitest";
import { readBands } from "./bands";
import { area } from "./geom";
import { findDoors } from "./doors";

/** A 40 x 30 ft house drawn at 20 px per foot: gray 5 in walls, dimension lines and scribble across the rooms. */
const P = 20;
function house(o: { solid?: boolean } = {}) {
  const w = 60 * P, h = 50 * P, data = new Uint8ClampedArray(w * h * 4).fill(255), ox = 10, oy = 10;
  const box = (x0: number, y0: number, x1: number, y1: number, v: number) => { for (let y = Math.round((y0 + oy) * P); y < Math.round((y1 + oy) * P); y++) for (let x = Math.round((x0 + ox) * P); x < Math.round((x1 + ox) * P); x++) for (let c = 0; c < 3; c++) data[(y * w + x) * 4 + c] = v; };
  const wall = (x0: number, y0: number, x1: number, y1: number) => { if (o.solid !== false) box(x0, y0, x1, y1, 150); else { box(x0, y0, x1, y0 + 0.05, 0); box(x0, y1 - 0.05, x1, y1, 0); box(x0, y0, x0 + 0.05, y1, 0); box(x1 - 0.05, y0, x1, y1, 0); } };
  wall(0, 0, 10, 0.45); wall(14, 0, 40, 0.45); wall(0, 29.55, 40, 30); wall(0, 0, 0.45, 30); wall(39.55, 0, 40, 30); // a 4 ft window in the top wall
  wall(20, 0, 20.4, 10); wall(20, 14, 20.4, 30); // a 4 ft cased opening
  wall(20, 16, 30, 16.4); wall(33, 16, 40, 16.4); // a 3 ft opening
  for (const y of [5, 8, 22]) box(0.5, y, 39, y + 0.05, 0); for (const x of [5, 26, 34]) box(x, 1, x + 0.05, 29, 0); // dimension lines
  return { img: { w, h, data }, at: (x: number, y: number) => ({ x: (x + ox) * P, y: (y + oy) * P }) };
}
const label = (h: ReturnType<typeof house>, str: string, x: number, y: number) => ({ str, ...h.at(x, y), w: 60, h: 14 });

describe("solid-wall reader", () => {
  it("reads three rooms, ignoring dimension lines, and closes windows and openings", () => {
    const h = house(), r = readBands(h.img, [label(h, "GREAT ROOM", 10, 15), label(h, "BEDROOM #2", 30, 8), label(h, "KITCHEN", 30, 24)], 1 / P)!;
    expect(r).not.toBeNull(); const sf = (n: RegExp) => area(r.rooms.find((x) => n.test(x.name))!.poly);
    expect(r.rooms.length).toBe(3); expect(Math.abs(sf(/great/i) - 19.55 * 29.1)).toBeLessThan(25); expect(Math.abs(sf(/bed/i) - 19.15 * 15.55)).toBeLessThan(15); expect(Math.abs(sf(/kitchen/i) - 19.15 * 13.15)).toBeLessThan(15);
    for (const x of r.rooms) expect(x.poly.length).toBeLessThanOrEqual(6);
  });
  it("cuts an open space with two names in it", () => {
    const h = house(), r = readBands(h.img, [label(h, "LIVING ROOM", 10, 22), label(h, "DINING", 10, 6), label(h, "BEDROOM #2", 30, 8), label(h, "KITCHEN", 30, 24)], 1 / P)!;
    expect(r.rooms.map((x) => x.type).sort()).toEqual(["bedroom", "dining", "kitchen", "living"]);
  });
  it("leaves plans with hollow walls to the other reader", () => { const h = house({ solid: false }); expect(readBands(h.img, [label(h, "GREAT ROOM", 10, 15), label(h, "BEDROOM #2", 30, 8), label(h, "KITCHEN", 30, 24)], 1 / P)).toBeNull(); });
});
describe("door arcs", () => {
  it("stays quick on a sheet with tens of thousands of curved strokes", () => {
    const arcs = Array.from({ length: 40000 }, (_, i) => { const x = (i % 400) * 6, y = Math.floor(i / 400) * 12; return [x, y, x + 2, y + 2] as [number, number, number, number]; }), t = Date.now();
    findDoors(arcs, [], 1 / 18); expect(Date.now() - t).toBeLessThan(3000);
  });
});
