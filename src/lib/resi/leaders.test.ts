import { describe, expect, it } from "vitest";
import { findLeaders, tipFor } from "./leaders";

// a leader from (100,100) to (160,100) with an arrowhead at (160,100): strokes back to (152,96) and (152,104)
const arrow: [number, number, number, number][] = [[100, 100, 160, 100], [160, 100, 152, 96], [160, 100, 152, 104]];
// a curved leader: one bezier from the label at (1731,779) to a filled-triangle arrowhead at (1690,788)
const head: [number, number, number, number][] = [[1693, 785, 1690, 788], [1694, 787, 1690, 788], [1693, 785, 1694, 787]];
const bezier: [number, number, number, number][] = [[1690, 788, 1731, 779]];

describe("leader arrows", () => {
  it("finds a line ending in an arrowhead and says where it points", () => {
    const l = findLeaders(arrow, 8, 200, 14);
    expect(l.length).toBe(1);
    expect(l[0].tip).toEqual({ x: 160, y: 100 });
    expect(l[0].tail).toEqual({ x: 100, y: 100 });
  });
  it("finds a curved leader (a bezier chord) with a triangle arrowhead", () => {
    const l = findLeaders(head, 8, 200, 14, bezier);
    expect(l.length).toBe(1);
    expect(l[0].tip).toEqual({ x: 1690, y: 788 });
    expect(l[0].tail).toEqual({ x: 1731, y: 779 });
  });
  it("ignores walls, which meet other lines at both ends", () => {
    const wall: [number, number, number, number][] = [[0, 0, 100, 0], [0, 0, 0, 100], [100, 0, 100, 100], [100, 100, 0, 100]];
    expect(findLeaders(wall, 8, 200, 14)).toEqual([]);
  });
  it("picks the leader that starts at the label and nudges the point into the room", () => {
    const l = findLeaders(arrow, 8, 200, 14);
    expect(tipFor(l, { x: 88, y: 100 }, 14, 5)).toEqual({ x: 160, y: 100 });
    expect(tipFor(l, { x: 88, y: 100 }, 14, 5, 6)).toEqual({ x: 166, y: 100 });
    expect(tipFor(l, { x: 300, y: 300 }, 14, 5)).toBeNull();
  });
});
