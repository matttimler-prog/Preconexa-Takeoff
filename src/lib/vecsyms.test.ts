import { describe, expect, it } from "vitest";
import { groupName, roundSymbols } from "./vecsyms";
import type { TBox } from "./textboxes";

describe("roundSymbols", () => {
  it("groups circles by size and the letter inside, once per place", () => {
    const circles = [
      { x: 10, y: 10, r: 4.5 }, { x: 10, y: 10, r: 4.5 }, { x: 200, y: 40, r: 4.5 }, { x: 400, y: 90, r: 4.5 },
      { x: 50, y: 300, r: 8 }, { x: 250, y: 300, r: 8 }, { x: 450, y: 300, r: 8 },
    ];
    const boxes: TBox[] = [{ str: "A", x: 47, y: 296, w: 6, h: 8 }, { str: "A", x: 247, y: 296, w: 6, h: 8 }, { str: "S", x: 447, y: 296, w: 6, h: 8 }];
    const g = roundSymbols(circles, boxes, { min: 1 });
    expect(g.map((x) => [x.r, x.label, x.pts.length])).toEqual([[4.5, "", 3], [8, "A", 2], [8, "S", 1]]);
    expect(groupName(g[1]!)).toBe('Round symbol "A", 0.222" across');
  });
  it("leaves out circles packed in a grid", () => {
    const grid = [0, 1, 2, 3].flatMap((i) => [0, 1, 2].map((j) => ({ x: 100 + i * 8, y: 100 + j * 8, r: 3.8 })));
    expect(roundSymbols([...grid, { x: 500, y: 500, r: 3.8 }, { x: 600, y: 500, r: 3.8 }], [])).toEqual([{ key: "4|", r: 4, label: "", pts: [{ x: 500, y: 500 }, { x: 600, y: 500 }] }]);
  });
});
