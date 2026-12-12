import { describe, expect, it } from "vitest";
import { isExitTag, xRings } from "./exitsigns";
import type { Seg } from "./snapindex";

const ring = (cx: number, cy: number, r: number, n = 24): Seg[] => Array.from({ length: n }, (_, i) => { const a = (2 * Math.PI * i) / n, b = (2 * Math.PI * (i + 1)) / n; return [cx + r * Math.cos(a), cy + r * Math.sin(a), cx + r * Math.cos(b), cy + r * Math.sin(b)] as Seg; });
const bar = (cx: number, cy: number, r: number, deg: number): Seg => { const a = (deg * Math.PI) / 180, k = 0.98 * r; return [cx - k * Math.cos(a), cy - k * Math.sin(a), cx + k * Math.cos(a), cy + k * Math.sin(a)]; };

describe("xRings", () => {
  it("finds a ringed X, even with a wall running behind it", () => {
    const segs = [...ring(100, 100, 7), bar(100, 100, 7, 45), bar(100, 100, 7, 135), [60, 102, 140, 102] as Seg];
    expect(xRings({ segs, circles: [] }).map((c) => [Math.round(c.x), Math.round(c.y)])).toEqual([[100, 100]]);
  });
  it("leaves out a plus, a one-bar ring, a lettered ring and a sample beside legend text", () => {
    const plus = [...ring(100, 100, 7), bar(100, 100, 7, 0), bar(100, 100, 7, 90)];
    const one = [...ring(200, 100, 7), bar(200, 100, 7, 45)];
    const key = [...ring(300, 100, 7), bar(300, 100, 7, 45), bar(300, 100, 7, 135)];
    const lettered = [...ring(400, 100, 7), bar(400, 100, 7, 45), bar(400, 100, 7, 135)];
    const texts = [{ str: "EXIT SIGN, SINGLE FACE, WITH ARROWS", x: 315, y: 95, w: 150, h: 9 }, { str: "F", x: 397, y: 96, w: 5, h: 8 }];
    expect(xRings({ segs: [...plus, ...one, ...key, ...lettered], circles: [] }, texts as never)).toEqual([]);
  });
  it("leaves out an X'd ring inside a box (equipment)", () => {
    const b = 16, sq: Seg[] = [[100 - b, 100 - b, 100 + b, 100 - b], [100 + b, 100 - b, 100 + b, 100 + b], [100 + b, 100 + b, 100 - b, 100 + b], [100 - b, 100 + b, 100 - b, 100 - b]];
    expect(xRings({ segs: [...ring(100, 100, 8), bar(100, 100, 8, 45), bar(100, 100, 8, 135), ...sq], circles: [] })).toEqual([]);
  });
  it("knows exit tags", () => { expect(["EX-B1", "X1", "EXIT"].every(isExitTag)).toBe(true); expect(isExitTag("LF-1")).toBe(false); });
});
