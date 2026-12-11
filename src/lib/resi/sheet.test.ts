import { describe, expect, it } from "vitest";
import { planScale, readSheet, widenFor, MAX_PIXELS } from "./sheet";

describe("plan area scale", () => {
  it("draws a small plan at 54 px per foot", () => expect(planScale({ x0: 0, y0: 0, x1: 500, y1: 400 }, 4 / 72)).toBeCloseTo(3, 5));
  it("keeps a big plan area under the pixel budget", () => {
    const b = { x0: 0, y0: 0, x1: 2400, y1: 1700 }, s = planScale(b, 4 / 72);
    expect(2400 * 1700 * s * s).toBeLessThanOrEqual(MAX_PIXELS * 1.0001);
  });
});

describe("widening the plan area", () => {
  const page = { w: 2592, h: 1728 }, ft = 4 / 72, box = { x0: 100, y0: 300, x1: 1300, y1: 1400 };
  it("grows the side a missed label sits near, by 8 ft", () => {
    const w = widenFor([{ x: 1150, y: 1200 }], box, page, ft)!;
    expect(w.x1).toBeCloseTo(1300 + 8 / ft, 5); expect(w.y1).toBeCloseTo(1400 + 8 / ft, 5);
    expect(w.x0).toBe(100); expect(w.y0).toBe(300);
  });
  it("leaves the area alone when the missed label is far from every edge, or there is none", () => {
    expect(widenFor([{ x: 700, y: 900 }], { x0: 100, y0: 100, x1: 1300, y1: 1700 }, page, ft)).toBeNull();
    expect(widenFor([], box, page, ft)).toBeNull();
  });
  it("never goes past the page", () => {
    const w = widenFor([{ x: 2550, y: 1700 }], { x0: 100, y0: 300, x1: 2592, y1: 1720 }, page, ft)!;
    expect(w.x1).toBe(2592); expect(w.y1).toBe(1728);
  });
});

describe("readSheet", () => {
  it("returns nothing when the page has no room labels", async () => {
    const r = await readSheet({ boxes: [{ str: "NOTES", x: 10, y: 10, w: 40, h: 10 }], page: { w: 1000, h: 800 }, ft: 4 / 72, render: async () => ({ w: 1, h: 1, data: new Uint8ClampedArray(4).fill(255) }) });
    expect(r).toBeNull();
  });
});
