import { describe, expect, it } from "vitest";
import type { Room } from "./types";
import { areaCheck, printedArea, removeVertex, roomFlags, splitEdge } from "./review";
import { area } from "./geom";

const rect = (id: string, type: Room["type"], w: number, h: number, extra: Partial<Room> = {}): Room => ({ id, name: id, type, poly: [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }], openings: [], ...extra });

describe("room flags", () => {
  it("passes a normal bedroom with a door", () => expect(roomFlags(rect("Bedroom 2", "bedroom", 12, 12, { openings: [{ edge: 0, offset: 1, width: 3, kind: "door" }] }))).toEqual([]));
  it("flags a bedroom that is too small, merged, or unnamed", () => {
    expect(roomFlags(rect("Bedroom", "bedroom", 6, 6, { openings: [{ edge: 0, offset: 1, width: 3, kind: "door" }] })).join()).toMatch(/only 36/);
    expect(roomFlags(rect("Room", "other", 12, 12)).join()).toMatch(/no name/);
    expect(roomFlags(rect("Kitchen", "kitchen", 12, 12, { merged: ["Dining"] })).join()).toMatch(/more than one name/);
  });
  it("flags a long thin strip", () => expect(roomFlags(rect("Den", "office", 30, 4)).join()).toMatch(/thin/));
});

describe("printed area", () => {
  it("reads a main floor area from the sheet's words", () => expect(printedArea(["MAIN FLOOR AREA - 1620 S.F."])?.sf).toBe(1620));
  it("reads a number split from its label", () => expect(printedArea(["LIVING AREA", "1,436 SQ FT"])?.sf).toBe(1436));
  it("returns null when none is printed", () => expect(printedArea(["PLANS", "NOTES"])).toBeNull());
});

describe("area check", () => {
  it("scales inside area to outside and leaves out the garage", () => {
    const c = areaCheck([rect("a", "living", 30, 30), rect("g", "garage", 20, 20)], 1000, 1.1);
    expect(Math.round(c.found)).toBe(900);
    expect(c.ok).toBe(true);
    expect(areaCheck([rect("a", "living", 20, 20)], 1000, 1.1).ok).toBe(false);
  });
});

describe("corner editing", () => {
  it("adds a corner without changing the shape and keeps a door on its wall", () => {
    const r = rect("r", "bedroom", 10, 10, { openings: [{ edge: 1, offset: 7, width: 2, kind: "door" }, { edge: 0, offset: 1, width: 2, kind: "door" }] });
    const s = splitEdge(r, 1);
    expect(s.poly.length).toBe(5);
    expect(area(s.poly)).toBeCloseTo(100);
    expect(s.openings.find((o) => o.edge === 2)?.offset).toBeCloseTo(2); // door center 8 on a 10 ft wall is 3 ft past the new corner, so it starts at 2 ft
  });
  it("removes a corner and keeps at least three", () => {
    const r = splitEdge(rect("r", "bedroom", 10, 10), 0);
    expect(removeVertex(r, 1).poly.length).toBe(4);
    const tri: Room = { id: "t", name: "t", type: "other", poly: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 0, y: 4 }], openings: [] };
    expect(removeVertex(tri, 0).poly.length).toBe(3);
  });
});

describe("overlap flag", () => {
  const door = [{ edge: 0, offset: 1, width: 3, kind: "door" as const }];
  const at = (r: Room, dx: number): Room => ({ ...r, id: r.id + dx, poly: r.poly.map((p) => ({ x: p.x + dx, y: p.y })) });
  it("flags rooms whose shapes cross and passes rooms that only touch", () => {
    const a = rect("A", "bedroom", 12, 12, { openings: door });
    expect(roomFlags(a, [a, at(a, 6)]).join()).toMatch(/overlaps/);
    expect(roomFlags(a, [a, at(a, 12)])).toEqual([]);
  });
});

describe("ragged shape flag", () => {
  it("flags a room that is mostly notch and passes an L-shaped room", () => {
    const P = (pts: [number, number][]): Room => ({ id: "r", name: "Great Room", type: "living", poly: pts.map(([x, y]) => ({ x, y })), openings: [] });
    const spiky = P([[0, 0], [20, 0], [20, 3], [3, 3], [3, 12], [20, 12], [20, 15], [0, 15]]);
    const ell = P([[0, 0], [20, 0], [20, 10], [12, 10], [12, 18], [0, 18]]);
    expect(roomFlags(spiky).join()).toMatch(/ragged/);
    expect(roomFlags(ell).join()).not.toMatch(/ragged/);
  });
});
