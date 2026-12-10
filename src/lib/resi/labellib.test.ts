import { describe, expect, it } from "vitest";
import { addEntries, encodeEntry, exportLib, findLabels, importLib } from "./labellib";

// a fake "drawn label": a few bars, painted at two places on a white sheet, once larger
function sheet(w: number, h: number, marks: { x: number; y: number; k: number }[]) {
  const data = new Uint8ClampedArray(w * h * 4).fill(255);
  const bar = (x: number, y: number, bw: number, bh: number) => { for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++) { const p = ((y + j) * w + x + i) * 4; data[p] = data[p + 1] = data[p + 2] = 0; } };
  for (const m of marks) { const k = m.k; bar(m.x, m.y, 3 * k, 14 * k); bar(m.x + 6 * k, m.y, 3 * k, 14 * k); bar(m.x, m.y + 5 * k, 24 * k, 3 * k); bar(m.x + 18 * k, m.y, 3 * k, 8 * k); bar(m.x + 12 * k, m.y + 10 * k, 12 * k, 3 * k); }
  return { w, h, data };
}

describe("label library", () => {
  const a = sheet(400, 300, [{ x: 40, y: 50, k: 2 }]);
  const e = encodeEntry(a, { x: 34, y: 44, w: 62, h: 40 }, 4, "Kitchen", "kitchen")!;
  it("saves and refinds a label on another sheet, at another size", () => {
    expect(e.name).toBe("Kitchen");
    const b = sheet(500, 400, [{ x: 200, y: 120, k: 2 }, { x: 60, y: 300, k: 2 }]);
    const found = findLabels(b, [e], 4);
    expect(found.length).toBe(2);
    expect(found.every((f) => f.str === "Kitchen")).toBe(true);
    const big = sheet(700, 500, [{ x: 150, y: 150, k: 3 }]);
    expect(findLabels(big, [e], 6).length).toBe(1); // sheet rendered 1.5x larger
  });
  it("finds nothing on a sheet without the label, and skips blank crops", () => {
    expect(findLabels(sheet(300, 200, []), [e], 4).length).toBe(0);
    expect(encodeEntry(sheet(100, 100, []), { x: 10, y: 10, w: 40, h: 30 }, 4, "X", "other")).toBeNull();
  });
  it("counts look-alikes instead of storing twice, and exports/imports", () => {
    const lib = addEntries(addEntries([], [e]), [e]);
    expect(lib.length).toBe(1); expect(lib[0]!.n).toBe(2);
    expect(importLib(exportLib(lib))?.length).toBe(1);
    expect(importLib("nope")).toBeNull();
  });
});
