import { describe, expect, it } from "vitest";
import { groupName, receptacleKind, roundSymbols } from "./vecsyms";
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

describe("receptacleKind", () => {
  const c = { x: 100, y: 100, r: 4.5 };
  const S = (x1: number, y1: number, x2: number, y2: number): [number, number, number, number] => [100 + x1, 100 + y1, 100 + x2, 100 + y2];
  const duplex = [S(4.1, 1.9, -9.4, 1.9), S(4.1, -1.9, -9.4, -1.9)];
  it("reads a pair of lines as a duplex, a crossing pair as a double duplex, and a G beside it as a GFI", () => {
    expect(receptacleKind(c, duplex, [])).toBe("duplex");
    expect(receptacleKind(c, [...duplex, S(-1.5, 4.2, -1.5, -8.6), S(1.5, 4.2, 1.5, -8.6)], [])).toBe("double");
    expect(receptacleKind(c, duplex, [{ str: "G", x: 88, y: 104, w: 5, h: 8 }])).toBe("gfi");
  });
  it("ignores a plain circle, a thick wire through it and diagonal linework", () => {
    expect(receptacleKind(c, [], [])).toBe("");
    expect(receptacleKind(c, [S(-0.7, -20, -0.7, 20), S(0.7, -20, 0.7, 20)], [])).toBe("");
    expect(receptacleKind(c, [...duplex, S(-2.5, -0.4, -0.5, -2.4), S(-0.5, -2.4, 4, 2.1), S(4, 6.2, -2.5, -0.4)], [])).toBe("duplex");
  });
  it("names the groups for the takeoff", () => {
    const g = roundSymbols([c, { x: 300, y: 100, r: 4.5 }], [], { segs: [...duplex, ...duplex.map(([a, b, d, e]) => [a + 200, b, d + 200, e] as [number, number, number, number])] });
    expect(g.map(groupName)).toEqual(["Duplex receptacle"]);
  });
});
