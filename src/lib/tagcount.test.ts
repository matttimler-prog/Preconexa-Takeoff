import { describe, expect, it } from "vitest";
import type { Raster } from "./rasterfill";
import type { TBox } from "./textboxes";
import { boxFrame, countTags, discoverTags, inBubble, listedTagRuns } from "./tagcount";

const box = (str: string, x: number, y: number, w = 15, h = 10): TBox => ({ str, x, y, w, h });
const blank = (w: number, h: number): Raster => ({ w, h, data: new Uint8ClampedArray(w * h * 4).fill(255) });
const dot = (r: Raster, x: number, y: number) => { const xi = Math.round(x), yi = Math.round(y); if (xi < 0 || yi < 0 || xi >= r.w || yi >= r.h) return; const j = (yi * r.w + xi) * 4; r.data[j] = r.data[j + 1] = r.data[j + 2] = 0; };
/** an ellipse outline around a centre */
const oval = (r: Raster, cx: number, cy: number, rx: number, ry: number) => { for (let a = 0; a < 2 * Math.PI; a += 0.004) dot(r, cx + rx * Math.cos(a), cy + ry * Math.sin(a)); };
const fill = (r: Raster, x0: number, y0: number, x1: number, y1: number) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) dot(r, x, y); };

describe("listedTagRuns", () => {
  it("leaves out a stacked list but keeps tags spread over the plan", () => {
    const list = ["B8", "B8E", "D4", "D8"].map((t, i) => box(t, 50, 100 + i * 14));
    const plan = [box("B8", 300, 200), box("B8", 420, 260), box("D4", 300, 400)];
    const out = listedTagRuns([...list, ...plan], (s) => /^[A-Z]\d/.test(s));
    expect([...out].sort()).toEqual([0, 1, 2, 3]);
  });
});

describe("inBubble", () => {
  it("finds a keynote oval drawn tight around the text", () => {
    const r = blank(200, 200), b = box("L7", 90, 95, 18, 10);
    oval(r, 99, 100, 17, 9);
    expect(inBubble(r, b, 1)).toBe(true);
  });
  it("is false for a tag standing free on the plan", () => {
    const r = blank(200, 200), b = box("B8", 90, 95, 18, 10);
    fill(r, 40, 120, 160, 123); // a fixture line under the tag, not around it
    expect(inBubble(r, b, 1)).toBe(false);
  });
  it("is false for a tag inside a filled fixture block", () => {
    const r = blank(200, 200), b = box("L4E", 90, 95, 18, 10);
    fill(r, 80, 88, 118, 93); fill(r, 80, 107, 118, 112); fill(r, 80, 88, 86, 112); fill(r, 112, 88, 118, 112);
    expect(inBubble(r, b, 1)).toBe(false);
  });
});

describe("countTags", () => {
  it("counts exact runs only, so a circuit number like L1-19 is not an L1", () => {
    const r = countTags([box("L1", 10, 10), box("L1-19", 40, 10), box("l1", 80, 10)], ["L1"]);
    expect(r[0]!.pts.length).toBe(2);
  });
  it("treats a text size that is mostly bubbled as keynotes and keeps the fixture size", () => {
    const r = blank(900, 300), boxes: TBox[] = [];
    for (let i = 0; i < 5; i++) { const b = box("L7", 40 + i * 120, 40, 18, 12); boxes.push(b); oval(r, b.x + 9, b.y + 6, 17, 10); }
    // fixture tags in the 10-high size; one of them sits inside a round fixture symbol
    for (let i = 0; i < 5; i++) boxes.push(box("L7", 40 + i * 120, 200, 18, 10));
    oval(r, 49, 205, 17, 9);
    const c = countTags(boxes, ["L7"], r, 1)[0]!;
    expect(c.pts.length).toBe(5);
    expect(c.bubbled).toBe(5);
  });
});

describe("discoverTags", () => {
  it("picks repeated short codes and skips words, circuits and lists", () => {
    const boxes = [box("B8", 100, 100), box("B8", 200, 150), box("EX-B1", 300, 300), box("EX-B1", 400, 300), box("TO", 10, 10), box("TO", 20, 10), box("L1-19", 5, 5), box("L1-19", 9, 9), box("W4", 50, 50)];
    expect(discoverTags(boxes)).toEqual(["B8", "EX-B1"]);
  });
});

describe("zoned tags", () => {
  it("counts A-H and OC2-E as types A and OC2, but not a circuit L1-19 as L1", () => {
    const boxes = [box("A-H", 10, 10), box("A-NL", 60, 10), box("A", 110, 10), box("OC2-E", 160, 60), box("L1-19", 210, 60), box("L1", 260, 60)];
    const r = Object.fromEntries(countTags(boxes, ["A", "OC2", "L1"]).map((c) => [c.tag, c.pts.length]));
    expect(r).toEqual({ A: 3, OC2: 1, L1: 1 });
  });
  it("suggests the type, not each zone", () => {
    const boxes = [box("A-H", 10, 10), box("A-C", 60, 80), box("OC2-E", 160, 60), box("OC2-A", 300, 300)];
    expect(discoverTags(boxes).sort()).toEqual(["A", "OC2"]);
  });
});

describe("boxFrame", () => {
  const rect = (r: Raster, x0: number, y0: number, x1: number, y1: number) => { for (let x = x0; x <= x1; x++) { dot(r, x, y0); dot(r, x, y1); } for (let y = y0; y <= y1; y++) { dot(r, x0, y); dot(r, x1, y); } };
  it("tells a tag box from an oval keynote bubble", () => {
    const b = box("LF-1", 40, 40, 20, 10);
    const r1 = blank(120, 100); rect(r1, 36, 36, 64, 54);
    expect(boxFrame(r1, b, 1)).toBe(true);
    const r2 = blank(120, 100); oval(r2, 50, 45, 15, 8);
    expect(boxFrame(r2, b, 1)).toBe(false);
  });
});
