import { describe, expect, it } from "vitest";
import { bendDegrees, snapBend, turnAngles } from "./bends";
describe("bends", () => {
  it("counts a right-angle chain", () => { expect(bendDegrees([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 200, y: 100 }])).toBe(180); });
  it("ignores a straight run and small wobble", () => { expect(turnAngles([{ x: 0, y: 0 }, { x: 50, y: 1 }, { x: 100, y: 0 }])).toEqual([]); });
  it("snaps near-90s and 45s", () => { expect(snapBend(86)).toBe(90); expect(snapBend(47)).toBe(45); expect(snapBend(60)).toBe(60); });
});
