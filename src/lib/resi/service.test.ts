import { describe, expect, it } from "vitest";
import { defaultAssumptions, type Room } from "./types";
import { newLayout } from "./rules";
import { layoutOutputs } from "./output";
import { quickEstimate, defaultEstSettings } from "./estimate";
import { loadCalc } from "./loadcalc";

const rect = (id: string, name: string, type: Room["type"], x: number, y: number, w: number, h: number): Room => ({
  id, name, type, poly: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }], openings: [],
} as Room);

describe("service sizing and gear", () => {
  const rooms = [rect("l", "Living", "living", 0, 0, 30, 30), rect("k", "Kitchen", "kitchen", 30, 0, 20, 20), rect("b", "Bedroom", "bedroom", 0, 30, 30, 30), rect("u", "Mech", "utility", 30, 20, 20, 20)];
  const l = newLayout(rooms, defaultAssumptions());
  it("a new house of 1500 sq ft or more is priced at 200 A, with the code minimum noted", () => {
    const lc = loadCalc(l);
    expect(lc.serviceAmps).toBe(200);
    expect(lc.serviceAmps).toBeGreaterThanOrEqual(lc.demandAmps / 0.8);
  });
  it("lists and prices the meter socket, entrance cable, ground rods, electrode conductor and bonding", () => {
    const o = layoutOutputs(l);
    const panel = o.rows.filter((r) => r.section === "Panel").map((r) => r.label);
    expect(panel).toEqual(expect.arrayContaining(["200 A meter socket", "Service entrance cable 4/0-4/0-4/0-2/0 Al SER", "Ground rod 5/8 in x 8 ft with clamp", "Grounding electrode conductor #4 Cu", "Water and gas pipe bonding"]));
    const e = quickEstimate(o, defaultEstSettings());
    expect(e.unpriced).toEqual([]);
    expect(e.lines.find((x) => x.label === "200 A meter socket")!.mat).toBe(120);
  });
});
