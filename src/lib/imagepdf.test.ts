import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { pdfFromImage, tintInk, tintMatrix } from "./imagepdf";

// a 1x1 red PNG
const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));

describe("image import", () => {
  it("wraps a PNG in a one-page PDF sized at 96 dpi", async () => {
    const out = await pdfFromImage(PNG, "png");
    const d = await PDFDocument.load(out);
    expect(d.getPageCount()).toBe(1);
    expect(d.getPage(0).getSize()).toEqual({ width: 0.75, height: 0.75 });
  });
});

describe("overlay tint", () => {
  it("turns black ink into the color and white paper into nothing", () => {
    const d = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255]);
    tintInk(d, [10, 20, 30]);
    expect([...d.slice(0, 4)]).toEqual([10, 20, 30, 255]);
    expect(d[7]).toBe(0);
  });
  it("keeps the original colors when no tint is set", () => {
    const d = new Uint8ClampedArray([5, 6, 7, 0]);
    tintInk(d, null);
    expect([...d]).toEqual([5, 6, 7, 255]);
  });
  it("matrix maps white to white and black to the color", () => {
    const v = tintMatrix([255, 0, 0]).split(" ").map(Number);
    expect(v).toHaveLength(20);
    // red row: black -> offset 1, white -> 1; green row: black -> 0, white -> 1
    expect(v[4]).toBeCloseTo(1); expect(v[0] + v[1] + v[2]).toBeCloseTo(0);
    expect(v[5 + 4]).toBeCloseTo(0); expect(v[5] + v[6] + v[7]).toBeCloseTo(1);
  });
});
