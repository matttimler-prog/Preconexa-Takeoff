import { describe, expect, it } from "vitest";
import { boxesInRect, findUrls, lineRects, parseLinkTarget, safeUrl, searchBoxes, sideTextBoxes, textBoxes, tiltedTextBoxes, joinSlantedRuns } from "./textboxes";

const VT = [1, 0, 0, -1, 0, 792]; // PDF y-up to page y-down
const item = (str: string, x: number, y: number, w: number, fs = 10) => ({ str, transform: [fs, 0, 0, fs, x, y], width: w });
describe("text boxes", () => {
  it("places boxes in page coordinates and skips blanks and rotated text", () => {
    const b = textBoxes([item("Hello", 100, 700, 30), item("  ", 0, 0, 5), { str: "up", transform: [0, 10, -10, 0, 50, 50], width: 20 }], VT);
    expect(b.length).toBe(1);
    expect(b[0].x).toBe(100); expect(b[0].w).toBe(30);
    expect(b[0].y).toBeCloseTo(92 - 8.2, 6); expect(b[0].h).toBeCloseTo(10.2, 6);
  });
  it("picks the boxes a drag touches", () => {
    const b = textBoxes([item("one", 100, 700, 30), item("two", 100, 650, 30)], VT);
    expect(boxesInRect(b, { x: 90, y: 80 }, { x: 140, y: 95 }).length).toBe(1);
    expect(boxesInRect(b, { x: 90, y: 80 }, { x: 140, y: 150 }).length).toBe(2);
    expect(boxesInRect(b, { x: 300, y: 300 }, { x: 310, y: 310 }).length).toBe(0);
  });
  it("merges boxes on one line and separates lines", () => {
    const b = textBoxes([item("alpha", 100, 700, 30), item("beta", 140, 700, 25), item("gamma", 100, 680, 35)], VT);
    const r = lineRects(b);
    expect(r.length).toBe(2); expect(r[0].x).toBe(100); expect(r[0].w).toBe(65); expect(r[1].w).toBe(35);
  });
  it("finds search matches inside a run", () => {
    const b = textBoxes([item("PANEL LP-1 SCHEDULE", 100, 700, 190)], VT);
    const r = searchBoxes(b, "lp-1");
    expect(r.length).toBe(1); expect(r[0].x).toBeCloseTo(100 + (190 * 6) / 19, 6); expect(r[0].w).toBeCloseTo((190 * 4) / 19, 6);
    expect(searchBoxes(b, "").length).toBe(0); expect(searchBoxes(b, "zzz").length).toBe(0);
  });
  it("finds printed web addresses", () => {
    const b = textBoxes([item("See www.example.com/specs, or https://a.b/c.", 100, 700, 200)], VT);
    const u = findUrls(b);
    expect(u.length).toBe(2); expect(u[0].url).toBe("https://www.example.com/specs"); expect(u[1].url).toBe("https://a.b/c");
  });
  it("only opens web addresses and page numbers", () => {
    expect(safeUrl("javascript:alert(1)")).toBeNull(); expect(safeUrl("file:///c:/x")).toBeNull();
    expect(safeUrl("https://x.com")).toBe("https://x.com"); expect(safeUrl("www.x.com")).toBe("https://www.x.com");
    expect(parseLinkTarget("5")).toEqual({ page: 5 }); expect(parseLinkTarget("Page 12")).toEqual({ page: 12 });
    expect(parseLinkTarget("https://x.com")).toEqual({ url: "https://x.com" }); expect(parseLinkTarget("nope")).toBeNull();
  });
});

describe("sideways text", () => {
  it("boxes text set at 90 degrees and skips level text", () => {
    const b = sideTextBoxes([item("Hello", 100, 700, 30), { str: "TILE SHOWER", transform: [0, 10, -10, 0, 50, 50], width: 20 }], VT);
    expect(b.length).toBe(1);
    expect(b[0].str).toBe("TILE SHOWER");
    expect(b[0].x).toBeCloseTo(41.8, 6); expect(b[0].w).toBeCloseTo(8.2, 6);
    expect(b[0].y).toBeCloseTo(722, 6); expect(b[0].h).toBeCloseTo(20, 6);
  });
});

describe("tiltedTextBoxes", () => {
  it("keeps text set at a slant and leaves level and sideways text to the other readers", () => {
    const slant = { str: "GFI", transform: [2.23, -7.76, 7.78, 2.23, 696, 900], width: 15 };
    const b = tiltedTextBoxes([slant, { str: "level", transform: [10, 0, 0, 10, 0, 0], width: 20 }, { str: "up", transform: [0, 10, -10, 0, 50, 50], width: 20 }], VT);
    expect(b.map((x) => x.str)).toEqual(["GFI"]);
    expect(b[0]!.w).toBeGreaterThan(0); expect(b[0]!.h).toBeGreaterThan(0);
  });
});

describe("joinSlantedRuns", () => {
  const T = (str: string, x: number, y: number, width: number) => ({ str, transform: [9.16, 2.62, -2.63, 9.16, x, y], width });
  it("joins a slanted tag split into pieces, keeps separate tags apart and leaves level text alone", () => {
    const r = joinSlantedRuns([T("LF", 378.48, 455.88, 10.68), T("-", 388.8, 458.88, 2.97), T("3", 391.66, 459.7, 5.3), T(" ", 397, 461, 60), T("LF", 449.28, 476.16, 10.68),
      { str: "A", transform: [10, 0, 0, 10, 0, 0], width: 6 }, { str: "B", transform: [10, 0, 0, 10, 6, 0], width: 6 }]);
    expect(r.map((x) => x.str)).toEqual(["LF-3", "LF", "A", "B"]);
  });
});
