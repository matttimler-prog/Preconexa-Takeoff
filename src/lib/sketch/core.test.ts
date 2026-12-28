import { describe, expect, it } from "vitest";
import { assemble, type RawRead } from "./assemble";
import { fmtInches, parseBySize, parseInches } from "./feetinches";
import { buildPlan } from "./plan";
import { solve } from "./solve";

describe("feet and inches", () => {
  it("reads the ways people write them", () => {
    for (const [t, v] of [["12'-6\"", 150], ["12' 6 1/2\"", 150.5], ["12.5'", 150], ["150\"", 150], ["12’–6”", 150], ["12ft 6in", 150], ["12 ft", 144], ["12'", 144], ["12'6", 150], ["9'-0 3/4\"", 108.75], ["4 1/2\"", 4.5], ["12' 6½\"", 150.5], ["12'-6''", 150]] as const) expect(parseInches(t), t).toBe(v);
    for (const t of ["12", "KITCHEN", "12'-14\"", "12' 6 9/8\"", "", "0'", "A12'"]) expect(parseInches(t), t).toBeNull();
    expect(parseInches("14", true)).toBe(168); expect(parseBySize("12 x 14")).toEqual({ x: 144, y: 168 }); expect(parseBySize("12'-6\" X 10'")).toEqual({ x: 150, y: 120 }); expect(parseBySize("2x4 wall")).toBeNull();
    expect(fmtInches(150.5)).toBe("12'-6 1/2\""); expect(fmtInches(36.5)).toBe("3'-0 1/2\""); expect(fmtInches(144)).toBe("12'-0\""); expect(fmtInches(4.5)).toBe('4 1/2"'); expect(fmtInches(143.99)).toBe("12'-0\"");
  });
});

/** Two rooms side by side, wobbly, 12' and 10' by 14', drawn out of proportion. */
const two = (o: Partial<RawRead> = {}): RawRead => ({ w: 1000, h: 800, src: "read", sizes: [], openings: [], rooms: [{ name: "Bed", p: { x: 250, y: 300 } }, { name: "Den", p: { x: 700, y: 300 } }],
  walls: [[100, 100, 903, 108], [98, 104, 105, 603], [101, 598, 897, 605], [900, 102, 895, 600], [505, 112, 498, 596]].map(([a, b, c, d]) => ({ a: { x: a!, y: b! }, b: { x: c!, y: d! } })),
  dims: [{ text: "12'", inches: 144, at: { x: 300, y: 60 }, dir: "h" }, { text: "10'", inches: 120, at: { x: 700, y: 60 }, dir: "h" }, { text: "14'", inches: 168, at: { x: 50, y: 350 }, dir: "v" }], ...o });

describe("true scale", () => {
  it("written sizes win over how it is drawn", () => {
    const s = assemble(two()), v = solve(s), p = buildPlan(s, v); expect(s.walls).toHaveLength(7); expect(v.issues).toEqual([]); expect(v.assumed.size).toBe(0);
    expect(p.rooms.map((r) => [r.name, Math.round(r.sqft * 100) / 100]).sort()).toEqual([["Bed", 168], ["Den", 140]]);
    expect(p.box.x1 - p.box.x0).toBeCloseTo(144 + 120 + 4.5 + 13); expect(p.rooms.every((r) => r.size)).toBe(true);
  });
  it("lists a string that doesn't add up with the exact difference, and lets the person choose", () => {
    const s = assemble(two({ dims: [...two().dims, { text: "23'", inches: 276, at: { x: 500, y: 15 }, from: { x: 100, y: 15 }, to: { x: 900, y: 15 } }] })); s.measure = "center"; let v = solve(s); const c = v.issues.filter((i) => i.kind === "conflict"); expect(c).toHaveLength(1); expect(c[0]!.off).toBeCloseTo(-12); expect(c[0]!.text).toContain("12'-0\" + 10'-0\"");  expect(c[0]!.text).toContain("Off by 1'-0\"");
    s.dims.find((d) => d.inches === 276)!.prefer = true; v = solve(s); expect(v.issues.filter((i) => i.kind === "conflict")).toHaveLength(1); expect(Math.max(...[...v.pos.values()].map((p) => p.x))).toBe(276);
  });
  it("shares one long dimension line between the sizes written on it", () => { const line = { from: { x: 100, y: 60 }, to: { x: 900, y: 60 } }, s = assemble(two({ dims: [{ text: "12'", inches: 144, at: { x: 300, y: 45 }, ...line }, { text: "10'", inches: 120, at: { x: 700, y: 45 }, ...line }] })), v = solve(s); expect(v.issues.filter((i) => i.kind === "conflict")).toEqual([]); expect(s.dims).toHaveLength(2); expect(v.used.size).toBe(2); });
  it("says so when an overall size only leaves out the wall between", () => { const s = assemble(two({ dims: [...two().dims, { text: "22'", inches: 264, at: { x: 500, y: 15 }, from: { x: 100, y: 15 }, to: { x: 900, y: 15 } }] })), v = solve(s); expect(v.issues.map((i) => i.kind)).toEqual(["thickness"]); });
  it("marks what no size reaches", () => { const s = assemble(two({ dims: two().dims.filter((d) => d.inches !== 120) })), v = solve(s); expect(v.issues.filter((i) => i.kind === "assumed")).toHaveLength(1); expect(v.assumed.size).toBe(2); expect(buildPlan(s, v).rooms.find((r) => r.name === "Den")!.assumed).toBe(true); });
  it("admits when there is no size at all", () => { const s = assemble(two({ dims: [] })), v = solve(s); expect(v.scaleFrom).toBe("none"); expect(v.issues[0]!.kind).toBe("nosize"); });
  it("reads a size written in the room", () => { const s = assemble(two({ dims: [], sizes: [{ text: "12x14", x: 144, y: 168, at: { x: 300, y: 350 } }, { text: "10x14", x: 120, y: 168, at: { x: 700, y: 350 } }] })), v = solve(s); expect(v.issues).toEqual([]); expect(buildPlan(s, v).rooms.map((r) => Math.round(r.sqft)).sort()).toEqual([140, 168]); });
  it("checks a stated scale against the sizes", () => { const s = assemble(two()); s.stated = { inPerPx: 0.36, text: "1/4\" = 1'-0\"" }; const v = solve(s); expect(v.issues.some((i) => i.kind === "scale")).toBe(true); expect(buildPlan(s, v).rooms.map((r) => Math.round(r.sqft)).sort()).toEqual([140, 168]); });
  it("keeps an L shape and an angled wall", () => {
    const L = two({ rooms: [{ name: "L", p: { x: 200, y: 200 } }], walls: [[100, 100, 900, 100], [900, 100, 900, 350], [900, 350, 500, 350], [500, 350, 500, 700], [500, 700, 200, 700], [200, 700, 100, 600], [100, 600, 100, 100]].map(([a, b, c, d]) => ({ a: { x: a!, y: b! }, b: { x: c!, y: d! } })),
      dims: [{ text: "20'", inches: 240, at: { x: 500, y: 60 }, dir: "h" }, { text: "10'", inches: 120, at: { x: 700, y: 390 }, from: { x: 500, y: 390 }, to: { x: 900, y: 390 } }, { text: "6'", inches: 72, at: { x: 940, y: 220 }, dir: "v" }, { text: "15'", inches: 180, at: { x: 40, y: 400 }, from: { x: 40, y: 100 }, to: { x: 40, y: 700 } }, { text: "3'-6\"", inches: 42, at: { x: 130, y: 670 } }] });
    const s = assemble(L); s.measure = "center"; const v = solve(s), p = buildPlan(s, v), a = s.walls.filter((w) => w.dir === "a"); expect(a).toHaveLength(1); const q = v.pos.get(a[0]!.a)!, r = v.pos.get(a[0]!.b)!; expect(Math.hypot(q.x - r.x, q.y - r.y)).toBeCloseTo(42); expect(v.issues.map((i) => i.kind)).toEqual(["assumed", "assumed"]); expect(v.assumed.has(a[0]!.id)).toBe(false); expect(p.rooms).toHaveLength(1);
    const gross = 240 * 72 + 120 * 108 - (42 * 42) / 4; expect(p.rooms[0]!.sqft * 144).toBeLessThan(gross); expect(p.rooms[0]!.sqft * 144).toBeGreaterThan(gross * 0.88);
  });
  it("cuts walls at openings and keeps the solid pieces whole", () => {
    const s = assemble(two({ openings: [{ p: { x: 500, y: 300 }, kind: "door", inches: 32 }, { p: { x: 300, y: 603 }, kind: "window", px: 100 }] })), v = solve(s), p = buildPlan(s, v), solid = p.pieces.reduce((t, x) => t + Math.abs(polyA(x.poly)), 0), b = p.box, rooms = p.rooms.reduce((t, r) => t + r.sqft * 144, 0);
    expect(p.openings).toHaveLength(2); expect(solid).toBeCloseTo((b.x1 - b.x0) * (b.y1 - b.y0) - rooms - p.openings.reduce((t, o) => t + o.width * o.thick, 0), 3); expect(p.openings.find((o) => o.kind === "window")!.assumed).toBe(true);
  });
});
const polyA = (p: { x: number; y: number }[]) => p.reduce((s, a, i) => s + a.x * p[(i + 1) % p.length]!.y - p[(i + 1) % p.length]!.x * a.y, 0) / 2;
