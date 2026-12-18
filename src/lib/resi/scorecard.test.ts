import { describe, expect, it } from "vitest";
import type { Room } from "./types";
import { scoreRooms } from "./scorecard";

const box = (id: string, name: string, type: Room["type"], x: number, y: number, w: number, h: number): Room => ({ id, name, type, poly: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }], openings: [] });
describe("scoreRooms", () => {
  it("scores a good reading, a wrong type and a missed room", () => {
    const truth = [box("t1", "Kitchen", "kitchen", 0, 0, 12, 12), box("t2", "Bath", "bath", 12, 0, 8, 8), box("t3", "Bed", "bedroom", 0, 12, 12, 12)];
    const found = [box("f1", "Kitchen", "kitchen", 0, 0, 12, 12), box("f2", "Closet", "closet", 12, 0, 8, 8), box("f3", "Junk", "other", 30, 30, 5, 5)];
    const s = scoreRooms(found, truth);
    expect(s.recall).toBeCloseTo(2 / 3);
    expect(s.precision).toBeCloseTo(2 / 3);
    expect(s.typeAccuracy).toBe(0.5);
    expect(s.extra).toEqual(["Junk"]);
  });
});
