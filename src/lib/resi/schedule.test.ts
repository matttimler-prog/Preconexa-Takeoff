import { describe, expect, it } from "vitest";
import { defaultAssumptions, type Room } from "./types";
import { newLayout } from "./rules";
import { loadCalc } from "./loadcalc";
import { buildSchedule, circuitVA, legOf, scheduleCsv, scheduleText } from "./schedule";
import { circuitSchematicSvg } from "./schematic";

const rect = (id: string, name: string, type: Room["type"], x: number, y: number, w: number, h: number, openings: Room["openings"] = [], extra: Partial<Room> = {}): Room => ({
  id, name, type, poly: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }], openings, ...extra,
});
const rooms = (): Room[] => [
  rect("liv", "Living", "living", 0, 0, 20, 14, [{ edge: 0, offset: 8, width: 3, kind: "exterior" }, { edge: 2, offset: 2, width: 3, kind: "opening" }]),
  rect("kit", "Kitchen", "kitchen", 20, 0, 12, 12, [{ edge: 3, offset: 4, width: 6, kind: "opening" }], { counters: [{ edge: 0, from: 0, to: 12 }] }),
  rect("bed1", "Bed 1", "bedroom", 0, 18, 12, 12, [{ edge: 0, offset: 2, width: 3, kind: "door" }]),
  rect("bath", "Bath", "bath", 22, 22, 8, 8, [{ edge: 3, offset: 1, width: 3, kind: "door" }]),
  rect("lau", "Laundry", "laundry", 32, 12, 8, 8, [{ edge: 3, offset: 1, width: 3, kind: "door" }]),
  rect("gar", "Garage", "garage", 40, 0, 22, 22, [{ edge: 3, offset: 2, width: 3, kind: "door" }], { bays: 2 }),
];

describe("panel schedule", () => {
  const l = newLayout(rooms(), defaultAssumptions());
  const s = buildSchedule(l, loadCalc(l).panelSpaces);
  it("alternates legs by row", () => {
    expect([1, 2, 3, 4, 5, 6].map(legOf)).toEqual(["A", "A", "B", "B", "A", "A"]);
  });
  it("puts every circuit in the panel once, two-pole breakers on both legs", () => {
    for (const c of l.circuits) {
      const mine = s.slots.filter((x) => x.circuitId === c.id);
      expect(mine.length).toBe(c.poles);
      if (c.poles === 2) expect(new Set(mine.map((x) => x.leg)).size).toBe(2);
    }
  });
  it("balances the legs within 20%", () => {
    expect(s.legA + s.legB).toBe(s.totalVA);
    expect(s.imbalancePct).toBeLessThanOrEqual(20);
  });
  it("uses the range nameplate and 1500 VA for small-appliance circuits", () => {
    const devs = new Map(l.devices.map((d) => [d.id, d]));
    const range = l.circuits.find((c) => c.name === "Range");
    expect(range && circuitVA(range, devs, l.assumptions)).toBe(12000);
    for (const c of l.circuits.filter((x) => x.kind === "sabc" && x.deviceIds.length)) expect(circuitVA(c, devs, l.assumptions)).toBe(1500);
  });
  it("exports text and CSV", () => {
    expect(scheduleText(s)).toMatch(/Leg A .* VA · Leg B/);
    const csv = scheduleCsv(s).split("\n");
    expect(csv[0]).toBe("Slot,Leg,Circuit,Breaker A,Poles,Protection,Load VA,Load A");
    expect(csv.length).toBeGreaterThan(s.spaces);
  });
  it("draws a schematic with one breaker per circuit", () => {
    const svg = circuitSchematicSvg(l, s, { title: "Test & <house>" });
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain("Test &amp; &lt;house&gt;");
    expect((svg.match(/rx="3"/g) ?? []).length).toBe(l.circuits.length);
  });
});

import { layoutOutputs } from "./output";
import { defaultEstSettings, estimateCsv, quickEstimate, starterUnit } from "./estimate";
describe("budget estimate", () => {
  const l = newLayout(rooms(), defaultAssumptions());
  const out = layoutOutputs(l);
  it("prices every takeoff row with a starter unit", () => {
    const e = quickEstimate(out, defaultEstSettings());
    expect(e.unpriced).toEqual([]);
    expect(e.material).toBeGreaterThan(0);
    expect(e.total).toBe(e.subtotal + e.overhead + e.profit);
  });
  it("reads wire, breaker and panel prices from their labels", () => {
    expect(starterUnit({ section: "Wire", label: "12/2 NM-B" })?.mat).toBe(0.85);
    expect(starterUnit({ section: "Breakers", label: "20A 1-pole AFCI/GFCI breaker" })?.mat).toBe(58);
    expect(starterUnit({ section: "Panel", label: "200 A main breaker panel, 40 space" })?.hrs).toBe(8);
  });
  it("uses a person's own unit price over the starter one", () => {
    const s = { ...defaultEstSettings(), book: { "Duplex receptacle": { mat: 10, hrs: 1 } } };
    const line = quickEstimate(out, s).lines.find((x) => x.label === "Duplex receptacle")!;
    expect(line.mat).toBe(10); expect(line.hrsTotal).toBe(line.qty);
    expect(estimateCsv(quickEstimate(out, s), s)).toMatch(/Total,,,,,\d+/);
  });
});
