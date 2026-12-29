import { describe, expect, it } from "vitest";
import { directions, lockAngle, readOwn, square } from "./angles";
const O = { x: 0, y: 0 }, at = (d: number, r = 100) => ({ x: r * Math.cos((d * Math.PI) / 180), y: r * Math.sin((d * Math.PI) / 180) });
describe("angle locks", () => {
  it("holds a line dead level or plumb", () => { const s = directions("straight", "")!; expect(lockAngle(O, { x: 100, y: 7 }, s)).toEqual({ p: { x: 100, y: 0 }, deg: 0 }); expect(lockAngle({ x: 5, y: 5 }, { x: 9, y: -80 }, s).p).toEqual({ x: 5, y: -80 }); });
  it("goes to the nearest allowed angle all the way round", () => { const s = directions("15", "")!; expect(s).toHaveLength(24); for (let a = 0; a < 360; a += 3.7) { const d = lockAngle(O, at(a), s).deg, o = Math.abs(((a - d + 540) % 360) - 180); expect(o).toBeLessThanOrEqual(7.5 + 1e-6); } expect(lockAngle(O, at(358), s).deg).toBe(0); expect(lockAngle(O, at(23), directions("22.5", "")!).deg).toBe(22.5); });
  it("takes your own angles both ways and keeps level and plumb", () => { expect(readOwn("10, 22.5° 90; x 200 -5 10")).toEqual([10, 22.5, 90]); const s = directions("own", "10")!; expect(s).toEqual([0, 10, 90, 170, 180, 190, 270, 350]); expect(lockAngle(O, at(168), s).deg).toBe(170); });
  it("any angle means no lock, and Shift squares a rectangle", () => { expect(directions("any", "")).toBeNull(); expect(square(O, { x: -30, y: 12 })).toEqual({ x: -30, y: 30 }); });
});
