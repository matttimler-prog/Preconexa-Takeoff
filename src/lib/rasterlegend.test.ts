import { describe, expect, it } from "vitest";
import { crossWays, letterKinds, nameKinds, shapeDist, type LegendPic, type Shape, type SymbolKind } from "./rasterlegend";

type Pt = { x: number; y: number };
const line = (a: Pt, b: Pt, n = 12): Pt[] => Array.from({ length: n + 1 }, (_, i) => ({ x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n }));
// duplex: two short parallel bars inside the ring
const duplex: Shape = { lines: [...line({ x: -0.3, y: -0.5 }, { x: -0.3, y: 0.5 }), ...line({ x: 0.3, y: -0.5 }, { x: 0.3, y: 0.5 })], solid: [], outer: [] };
// switch-like: one diagonal bar and a tail leaving the ring
const tailed: Shape = { lines: line({ x: -0.6, y: -0.6 }, { x: 0.6, y: 0.6 }), solid: [], outer: line({ x: 1.1, y: 0 }, { x: 1.8, y: 0 }) };
const solidDot: Shape = { lines: [], solid: Array.from({ length: 30 }, (_, i) => ({ x: Math.cos(i) * 0.4 * ((i % 5) / 5), y: Math.sin(i) * 0.4 * ((i % 5) / 5) })), outer: [] };
const rot = (s: Shape, a: number): Shape => {
  const f = (p: Pt) => ({ x: p.x * Math.cos(a) - p.y * Math.sin(a), y: p.x * Math.sin(a) + p.y * Math.cos(a) });
  return { lines: s.lines.map(f), solid: s.solid.map(f), outer: s.outer.map(f) };
};
const kind = (shape: Shape, r: number, n: number, boxed = false): SymbolKind => ({ r, at: Array.from({ length: n }, (_, i) => ({ x: i * 50, y: 0 })), look: new Uint8Array(0), boxed, shape });

describe("shapeDist", () => {
  it("is near zero for the same shape turned any way", () => {
    expect(shapeDist(duplex, duplex).d).toBeLessThan(0.02);
    expect(shapeDist(rot(duplex, 1.1), duplex).d).toBeLessThan(0.08);
    expect(shapeDist(rot(tailed, 2.6), tailed).d).toBeLessThan(0.08);
  });
  it("keeps different symbols apart", () => {
    expect(shapeDist(duplex, tailed).d).toBeGreaterThan(0.3);
    expect(shapeDist(duplex, solidDot).d).toBeGreaterThan(0.3);
  });
});

describe("nameKinds", () => {
  const legs: LegendPic[] = [
    { key: 0, shape: duplex, boxed: false, r: 6 },
    { key: 1, shape: tailed, boxed: false, r: 6 },
    { key: 2, shape: duplex, boxed: true, r: 6 },
  ];
  it("names plan kinds from legend pictures at the plan's scale", () => {
    const out = nameKinds([kind(rot(duplex, 0.7), 3, 40), kind(tailed, 3.1, 12)], legs);
    expect(out.map((n) => [n.key, n.kind.at.length])).toEqual([[0, 40], [1, 12]]);
  });
  it("tells boxed from plain", () => {
    expect(nameKinds([kind(duplex, 3, 5, true), kind(tailed, 3, 9)], legs).find((n) => n.kind.at.length === 5)?.key).toBe(2);
  });
  it("drops a kind far off the scale most copies agree on", () => {
    const out = nameKinds([kind(duplex, 3, 40), kind(tailed, 3, 20), kind(duplex, 9, 4)], legs);
    expect(out.map((n) => n.kind.at.length)).toEqual([40, 20]);
  });
  it("takes a looser match only when no other picture comes close", () => {
    const wide: Shape = { ...duplex, lines: [...duplex.lines, ...line({ x: -0.5, y: 0 }, { x: 0.5, y: 0 }, 6)] };
    const d = shapeDist(wide, duplex).d, maxD = d / 1.2;
    const named = nameKinds([kind(duplex, 3, 30), kind(wide, 3, 6)], legs, { maxD });
    expect(named.find((n) => n.kind.at.length === 6)?.key).toBe(0);
    const shifted: Shape = { ...duplex, lines: duplex.lines.map((q) => ({ x: q.x * 1.1, y: q.y })) };
    const two: LegendPic[] = [{ key: 0, shape: duplex, boxed: false, r: 6 }, { key: 1, shape: shifted, boxed: false, r: 6 }];
    const d2 = Math.min(shapeDist(wide, duplex).d, shapeDist(wide, shifted).d);
    expect(Math.abs(shapeDist(wide, duplex).d - shapeDist(wide, shifted).d)).toBeLessThan(0.1);
    expect(nameKinds([kind(duplex, 3, 30), kind(wide, 3, 6)], two, { maxD: d2 / 1.2 }).find((n) => n.kind.at.length === 6)).toBeUndefined();
  });
  it("names nothing when no picture fits", () => {
    expect(nameKinds([kind(solidDot, 3, 10)], legs)).toEqual([]);
    expect(nameKinds([kind(duplex, 3, 10)], [])).toEqual([]);
  });
});

describe("crossWays", () => {
  const c = { x: 100, y: 100 }, r = 4;
  type S = [number, number, number, number];
  const bar = (y: number): S => [c.x - 9, c.y + y, c.x + Math.sqrt(r * r - y * y), c.y + y]; // a duplex bar: from the stem, stopping at the far side
  const geo = (segs: S[]) => ({ segs, circles: [{ ...c, r }] });
  it("reads a duplex's bars as one way", () => {
    expect(crossWays(geo([bar(-1.25), bar(1.25)]), c, r)).toBe(1);
  });
  it("reads a grid as two ways", () => {
    const cross = (x: number): S => [c.x + x, c.y - Math.sqrt(r * r - x * x), c.x + x, c.y + Math.sqrt(r * r - x * x)];
    expect(crossWays(geo([bar(-1.25), bar(1.25), cross(-1), cross(1)]), c, r)).toBe(2);
  });
  it("leaves out a wall line behind the symbol and a wire ending at its centre", () => {
    const wall: S = [c.x - 30, c.y + 0.4, c.x + 30, c.y + 0.4], wire: S = [c.x, c.y, c.x, c.y + 20];
    expect(crossWays(geo([bar(-1.25), bar(1.25), [c.x - 1, c.y - 30, c.x - 1, c.y + 30], wire, wall]), c, r)).toBe(1);
    expect(crossWays(geo([wire]), c, r)).toBe(0);
  });
});

describe("letterKinds", () => {
  const descs = [{ key: 0, desc: "DUPLEX RECEPTACLE" }, { key: 5, desc: "JUNCTION BOX FOR ELECTRICAL DEVICE INSTALLATION" }];
  const tb = (str: string, x: number, y: number) => ({ str, x: x - 1, y: y - 1.5, w: 2, h: 3 });
  it("names a ring by the letter written in most of its copies", () => {
    const k = kind(duplex, 4, 3), boxes = k.at.map((a, i) => tb(i < 2 ? "J" : "", a.x, a.y));
    expect(letterKinds([k], () => boxes, descs).map((l) => [l.key, l.letter])).toEqual([[5, "J"]]);
  });
  it("leaves rings alone when the letter is elsewhere, rare, or has no legend row", () => {
    const k = kind(duplex, 4, 4);
    expect(letterKinds([k], () => k.at.map((a) => tb("J", a.x + 10, a.y)), descs)).toEqual([]);
    expect(letterKinds([k], () => [tb("J", k.at[0]!.x, k.at[0]!.y)], descs)).toEqual([]);
    expect(letterKinds([k], () => k.at.map((a) => tb("T", a.x, a.y)), descs)).toEqual([]);
    const bubble = kind(duplex, 14, 2), small = kind(duplex, 4, 20);
    expect(letterKinds([small, bubble], (x) => x.at.map((a) => tb(x === bubble ? "J" : "", a.x, a.y)), descs)).toEqual([]);
  });
});

