import { describe, expect, it } from "vitest";
import { findLegendTable } from "./legendtable";

type Seg = [number, number, number, number];
describe("findLegendTable", () => {
  it("finds the rows and columns of a ruled table", () => {
    const segs: Seg[] = [];
    for (const y of [100, 120, 135, 160, 175, 200]) segs.push([50, y, 200, y]);
    for (const x of [50, 120, 150, 200]) segs.push([x, 100, x, 200]);
    segs.push([300, 10, 400, 10]); // some other long line
    const t = findLegendTable(segs)!;
    expect(t.cols).toEqual([50, 120, 150, 200]);
    expect(t.rows.length).toBe(5);
    expect(t.rows[1]).toEqual({ y0: 120, y1: 135 });
  });
  it("returns null when there is no table", () => {
    expect(findLegendTable([[0, 0, 100, 0], [0, 10, 100, 10]])).toBeNull();
  });
});
