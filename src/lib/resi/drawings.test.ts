import { describe, expect, it } from "vitest";
import { findDrawings } from "./drawings";

type Seg = [number, number, number, number];
const grid = (x0: number, y0: number, w: number, h: number, step = 20): Seg[] => {
  const out: Seg[] = [];
  for (let x = x0; x <= x0 + w; x += step) out.push([x, y0, x, y0 + h]);
  for (let y = y0; y <= y0 + h; y += step) out.push([x0, y, x0 + w, y]);
  return out;
};
describe("findDrawings", () => {
  it("separates two drawings on a sheet and ignores the page border", () => {
    const border: Seg[] = [[0, 0, 2592, 0], [2592, 0, 2592, 1728], [2592, 1728, 0, 1728], [0, 1728, 0, 0]];
    const segs = [...border, ...grid(100, 200, 600, 700), ...grid(1300, 200, 700, 740)];
    const d = findDrawings(segs, 2592, 1728, 28);
    expect(d.length).toBe(2);
    expect(d[0].x0).toBeGreaterThan(1200);
    expect(d[1].x1).toBeLessThan(900);
  });
});
