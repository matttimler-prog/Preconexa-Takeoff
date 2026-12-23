import { expect, it } from "vitest";
import { mountsOnWall, turn, wallPlace } from "./markwall";
import type { Seg } from "./snapindex";
it("lands a marker beside the nearest wall, on the cursor's side, facing it", () => {
  const segs: Seg[] = [[0, 100, 300, 100], [0, 0, 0, 300], [50, 96, 58, 96]];
  const a = wallPlace({ x: 150, y: 94 }, segs, 40, 15, 8)!; expect(a.at.y).toBeCloseTo(92); expect(a.rot).toBeUndefined(); // wall below: tail already points down
  const b = wallPlace({ x: 150, y: 106 }, segs, 40, 15, 8)!; expect(b.at.y).toBeCloseTo(108); expect(b.rot).toBe(180);
  const c = wallPlace({ x: 6, y: 200 }, segs, 40, 15, 8)!; expect(c.at.x).toBeCloseTo(8); expect(c.rot).toBe(90); // wall to the left
  expect(wallPlace({ x: 150, y: 150 }, segs, 40, 15, 8)).toBeNull();
});
it("knows which symbols go on walls, and turns in whole circles", () => {
  expect([mountsOnWall("circle/2"), mountsOnWall("none/dollar/3"), mountsOnWall("circle/x"), mountsOnWall("troffer24"), mountsOnWall(undefined)]).toEqual([true, true, false, false, false]);
  expect([turn(270, 90), turn(undefined, -90), turn(90, 15)]).toEqual([undefined, 270, 105]);
});
