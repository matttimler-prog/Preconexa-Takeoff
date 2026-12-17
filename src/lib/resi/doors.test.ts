import { describe, expect, it } from "vitest";
import type { Room } from "./types";
import { applyDoors, findDoors, toFeet } from "./doors";

// a 3 ft door at 0.1 ft per page unit: radius 30 units. Hinge at (100,100), door shut along +x to (130,100), leaf drawn open straight down to (100,130)
const FT = 0.1;
const quarter = (cx: number, cy: number, r: number): [number, number, number, number][] => [[cx + r, cy, cx, cy + r]]; // chord of the arc from the shut tip to the open tip
const leaf = [[100, 100, 100, 130] as [number, number, number, number]];

describe("door arcs", () => {
  it("finds a swing door: where it is and how wide", () => {
    const d = findDoors(quarter(100, 100, 30), leaf, FT);
    expect(d.length).toBe(1);
    expect(d[0].w).toBeCloseTo(3, 0);
    expect(d[0].x).toBeCloseTo(115, 0); // middle of the shut door
    expect(d[0].y).toBeCloseTo(100, 0);
    expect(Math.abs(d[0].ux)).toBeCloseTo(1, 1);
  });
  it("ignores an arc with no leaf (a round tub, a cove)", () => expect(findDoors(quarter(100, 100, 30), [], FT).length).toBe(0));
  it("ignores arcs that are not door sized", () => expect(findDoors(quarter(100, 100, 80), [[100, 100, 100, 180]], FT).length).toBe(0));
});

const room = (id: string, type: Room["type"], x: number, y: number, w: number, h: number): Room => ({ id, name: id, type, poly: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }], openings: [] });

describe("drawn doors on rooms", () => {
  it("puts a door on both rooms it sits between and replaces guessed doors", () => {
    const bed = room("bed", "bedroom", 0, 0, 12, 10), hall = room("hall", "hall", 0, 10.4, 12, 4);
    bed.openings.push({ edge: 3, offset: 0, width: 3, kind: "door" }); // a guess on the wrong wall
    const d = toFeet({ x: 115, y: 102, w: 3, ux: 1, uy: 0 }, 0.1); // (11.5, 10.2) ft
    const out = applyDoors([bed, hall], [{ ...d, x: 6, y: 10.2 }]);
    const b = out[0].openings.filter((o) => o.kind === "door"), h = out[1].openings.filter((o) => o.kind === "door");
    expect(b.length).toBe(1); expect(h.length).toBe(1);
    expect(b[0].edge).toBe(2);
    expect(b[0].offset).toBeCloseTo(4.5, 0);
  });
  it("a door with a room on one side only is an outside door", () => {
    const out = applyDoors([room("liv", "living", 0, 0, 12, 10)], [{ x: 6, y: 0.1, w: 3, ux: 1, uy: 0 }]);
    expect(out[0].openings[0].kind).toBe("exterior");
  });
  it("marks the closet side of a closet door", () => {
    const out = applyDoors([room("bed", "bedroom", 0, 0, 12, 10), room("cl", "closet", 0, 10.3, 6, 3)], [{ x: 3, y: 10.15, w: 2.5, ux: 1, uy: 0 }]);
    expect(out[0].openings.some((o) => o.toCloset)).toBe(true);
  });
});
