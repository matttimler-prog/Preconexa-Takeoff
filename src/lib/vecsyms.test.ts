import { describe, expect, it } from "vitest";
import { groupName, legendRow, receptacleKind, roundSymbols, triangles } from "./vecsyms";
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
  it("counts a GFI double duplex as a GFI and a double duplex", () => {
    const dbl = [...duplex, S(-1.5, 4.2, -1.5, -8.6), S(1.5, 4.2, 1.5, -8.6)];
    const g = roundSymbols([c, { x: 300, y: 100, r: 4.5 }], [{ str: "G", x: 88, y: 104, w: 5, h: 8 }, { str: "G", x: 288, y: 104, w: 5, h: 8 }], { segs: [...dbl, ...dbl.map(([a, b, d, e]) => [a + 200, b, d + 200, e] as [number, number, number, number])] });
    expect(g.map((x) => [x.kind, x.pts.length])).toEqual([["gfi", 2], ["double", 2]]);
  });
  it("names the groups for the takeoff", () => {
    const g = roundSymbols([c, { x: 300, y: 100, r: 4.5 }], [], { segs: [...duplex, ...duplex.map(([a, b, d, e]) => [a + 200, b, d + 200, e] as [number, number, number, number])] });
    expect(g.map(groupName)).toEqual(["Duplex receptacle"]);
  });
});

describe("triangles, floor boxes and data rough-ins", () => {
  type S4 = [number, number, number, number];
  // an equilateral triangle drawn as three separate lines, side 10, centred near (x, y)
  const tri = (x: number, y: number, s = 10): S4[] => {
    const h = (s * Math.sqrt(3)) / 2, A = [x - s / 2, y + h / 3], B = [x + s / 2, y + h / 3], C = [x, y - (2 * h) / 3];
    return [[A[0]!, A[1]!, B[0]!, B[1]!], [B[0]!, B[1]!, C[0]!, C[1]!], [C[0]!, C[1]!, A[0]!, A[1]!]];
  };
  it("finds near-equilateral triangles drawn side by side and skips thin arrowheads", () => {
    expect(triangles(tri(50, 50)).length).toBe(1);
    expect(triangles([[0, 0, 9, 1], [9, 1, 9, -1.4], [9, -1.4, 0, 0]])).toEqual([]);
  });
  it("leaves out the pointed end of a box (a camera) but keeps a triangle sitting on a wall line", () => {
    const t = tri(50, 50), y = 50 + (10 * Math.sqrt(3)) / 6;
    const body: S4[] = [[42, y, 58, y], [42, y, 42, y + 20], [58, y, 58, y + 20]];
    expect(triangles([...t, ...body])).toEqual([]);
    expect(triangles([...t, [0, y, 200, y]]).length).toBe(1);
  });
  it("a circle around a triangle is a floor box; triangles alone are data; a solid triangle is an arrowhead", () => {
    const c = { x: 100, y: 100, r: 6 }, c2 = { x: 300, y: 100, r: 6 };
    const segs = [...tri(100, 100, 9), ...tri(300, 100, 9), ...tri(500, 100), ...tri(600, 100), ...tri(700, 100)];
    const solid = [{ pts: [{ x: 695, y: 103 }, { x: 705, y: 103 }, { x: 700, y: 94 }] as [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }], filled: true }];
    const g = roundSymbols([c, c2], [], { segs, solid });
    expect(g.map((x) => [groupName(x), x.pts.length])).toEqual([["Floor box (power/data)", 2], ["Data rough-in (box, pull string, conduit)", 2]]);
  });
  it("WP beside a receptacle makes it weatherproof; a legend row and a detail bubble are not devices", () => {
    const c = { x: 100, y: 100, r: 4.5 };
    const duplex: S4[] = [[104.1, 101.9, 90.6, 101.9], [104.1, 98.1, 90.6, 98.1]];
    expect(receptacleKind(c, duplex, [{ str: "WP", x: 106, y: 104, w: 8, h: 7 }])).toBe("wp");
    expect(legendRow(100, 100, 4.5, [{ str: "NEW DUPLEX OUTLET", x: 140, y: 96, w: 80, h: 8 }])).toBe(true);
    expect(legendRow(100, 100, 4.5, [{ str: "4' - 8\"", x: 110, y: 96, w: 20, h: 8 }])).toBe(false);
    expect(roundSymbols([c, { x: 300, y: 100, r: 4.5 }], [{ str: "A4.3", x: 296, y: 97, w: 8, h: 6 }], { segs: [...duplex, ...duplex.map(([a, b, d, e]) => [a + 200, b, d + 200, e] as S4)], min: 1 })
      .map((x) => groupName(x))).toEqual(["Duplex receptacle", 'Round symbol, 0.125" across']);
  });
});
