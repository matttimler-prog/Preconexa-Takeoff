import { describe, expect, it } from "vitest";
import { eraseLongRuns, mergeWords, wordsToBoxes } from "./ocr";

describe("ocr words to boxes", () => {
  it("scales to page units and drops weak, empty and flat words", () => {
    const b = wordsToBoxes([
      { text: "PANEL", x0: 30, y0: 60, x1: 90, y1: 90, conf: 91 },
      { text: "  ", x0: 0, y0: 0, x1: 10, y1: 10, conf: 99 },
      { text: "xq", x0: 0, y0: 0, x1: 10, y1: 10, conf: 20 },
      { text: "flat", x0: 5, y0: 5, x1: 5, y1: 9, conf: 99 },
    ], 3);
    expect(b.length).toBe(1);
    expect(b[0]).toEqual({ x: 10, y: 20, w: 20, h: 10, str: "PANEL" });
  });
  it("keeps a garbled room word read at low confidence, cleaned up", () => {
    const b = wordsToBoxes([{ text: "Roo™M", x0: 0, y0: 0, x1: 30, y1: 10, conf: 34 }, { text: "Rxo™M", x0: 0, y0: 0, x1: 30, y1: 10, conf: 34 }], 1);
    expect(b.map((x) => x.str)).toEqual(["ROOM"]);
  });
});

describe("second reading with drawn lines erased", () => {
  it("erases long lines across and down and keeps short strokes", () => {
    const w = 60, h = 10, d = new Uint8ClampedArray(w * h * 4).fill(255);
    const ink = (x: number, y: number) => { const i = (y * w + x) * 4; d[i] = d[i + 1] = d[i + 2] = 0; };
    for (let x = 0; x < 50; x++) ink(x, 8);   // an underline 50 px long
    for (let x = 5; x < 12; x++) ink(x, 2);   // a letter stroke 7 px long
    eraseLongRuns(d, w, h, 40);
    expect(d[(8 * w + 10) * 4]).toBe(255);
    expect(d[(2 * w + 8) * 4]).toBe(0);
  });
  it("a confident room name replaces the fragments the first reading made of it, and adds nothing else", () => {
    const first = [{ text: "BH", conf: 35, x0: 100, y0: 100, x1: 130, y1: 120 }, { text: "KITCHEN", conf: 95, x0: 300, y0: 100, x1: 380, y1: 120 }];
    const second = [{ text: "BATH", conf: 84, x0: 98, y0: 100, x1: 150, y1: 120 }, { text: "KITCHEN", conf: 96, x0: 301, y0: 100, x1: 380, y1: 120 }, { text: "NOTE", conf: 96, x0: 500, y0: 100, x1: 540, y1: 120 }, { text: "CLOSET", conf: 40, x0: 600, y0: 100, x1: 660, y1: 120 }];
    expect(mergeWords(first, second).map((w) => w.text).sort()).toEqual(["BATH", "KITCHEN"]);
  });
});
