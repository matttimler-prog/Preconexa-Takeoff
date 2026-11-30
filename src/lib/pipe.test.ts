import { describe, expect, it } from "vitest";
import { DEFAULT_PIPE, parsePipe, projectPipe, isPipe } from "./pipe";
import type { Takeoff } from "./takeoff";

const t = (ms: Takeoff["measurements"], visible = true): Takeoff => ({ layers: [{ id: "L", name: "Conduit", color: "#000", visible }, { id: "M", name: "Fixtures", color: "#000", visible: true }], measurements: ms, feetPerUnit: { 1: 0.1 } });
// 1000 page units at 0.1 ft/unit = 100 ft
const run = (id: string, label: string, len = 1000, layerId = "L") => ({ id, layerId, kind: "length" as const, page: 1, label, pts: [{ x: 0, y: 0 }, { x: len, y: 0 }] });

describe("parsePipe", () => {
  it("reads type and size from common labels", () => {
    expect(parsePipe('3/4" EMT')).toEqual({ type: "EMT", size: "3/4" });
    expect(parsePipe("EMT 1-1/4\"")).toEqual({ type: "EMT", size: "1-1/4" });
    expect(parsePipe('2" rigid')).toEqual({ type: "RMC", size: "2" });
    expect(parsePipe("Feeder to panel")).toEqual({ type: null, size: null });
  });
});
describe("projectPipe", () => {
  it("adds drops and waste and counts sticks, couplings, straps", () => {
    const rows = projectPipe(t([run("a", '3/4" EMT'), run("b", '3/4" EMT')]), DEFAULT_PIPE);
    expect(rows).toHaveLength(1);
    const r = rows[0]!;
    expect(r.runs).toBe(2); expect(r.measuredLf).toBeCloseTo(200);
    expect(r.dropLf).toBe(40); // 2 runs x 2 drops x 10 ft
    expect(r.projectedLf).toBeCloseTo((200 + 40) * 1.1);
    expect(r.sticks).toBe(Math.ceil(264 / 10)); expect(r.couplings).toBe(r.sticks - 2);
    expect(r.straps).toBe(2 * (10 + 2));
  });
  it("groups by type and size, sorted by size", () => {
    const rows = projectPipe(t([run("a", '1" EMT'), run("b", '1/2" EMT'), run("c", '2" PVC')]));
    expect(rows.map((r) => r.key)).toEqual(["EMT|1/2", "EMT|1", "PVC|2"]);
  });
  it("treats any length on a Conduit layer as pipe, but not other layers", () => {
    const m = t([run("a", "home run"), run("b", "wall tape", 1000, "M")]);
    expect(isPipe(m.measurements[0]!, m)).toBe(true); expect(isPipe(m.measurements[1]!, m)).toBe(false);
  });
  it("leaves unscaled pages out of the footage and says so", () => {
    const m = t([{ ...run("a", '1" EMT'), page: 2 }]);
    const r = projectPipe(m)[0]!; expect(r.unscaled).toBe(1); expect(r.measuredLf).toBe(0);
  });
  it("skips hidden layers", () => { expect(projectPipe(t([run("a", '1" EMT')], false))).toHaveLength(0); });
});
