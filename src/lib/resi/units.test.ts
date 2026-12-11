import { describe, expect, it } from "vitest";
import { defaultAssumptions, type Room } from "./types";
import { newLayout } from "./rules";
import { assignUnits, unitLayouts, unitsOf } from "./units";
import { layoutOutputs } from "./output";
import { applyOps } from "./ops";

const rect = (id: string, name: string, type: Room["type"], x: number, y: number, w: number, h: number, openings: Room["openings"] = []): Room => ({
  id, name, type, poly: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }], openings,
});
// one side of a duplex, shifted by dx: a kitchen with a split-off piece, living, bedroom, bath and garage
const side = (p: string, dx: number): Room[] => [
  rect(`${p}kit`, "Kitchen", "kitchen", dx, 0, 12, 12, [{ edge: 2, offset: 4, width: 3, kind: "exterior" }]),
  rect(`${p}kit2`, "Kitchen", "kitchen", dx + 12, 0, 6, 6),
  rect(`${p}liv`, "Great Room", "living", dx, 12, 18, 14, [{ edge: 3, offset: 4, width: 3, kind: "exterior" }]),
  rect(`${p}bed`, "Bedroom", "bedroom", dx, 26, 12, 12, [{ edge: 0, offset: 2, width: 3, kind: "door" }]),
  rect(`${p}bath`, "Bath", "bath", dx + 12, 26, 6, 8, [{ edge: 3, offset: 1, width: 3, kind: "door" }]),
  rect(`${p}gar`, "Garage", "garage", dx, -22, 22, 22, [{ edge: 0, offset: 2, width: 16, kind: "garage-overhead" }]),
];

describe("dwelling units", () => {
  it("a single house has no units", () => {
    expect(unitsOf(assignUnits(side("a", 0)))).toEqual([]);
  });
  it("a duplex is split into two units, each with its own panel, kitchen appliances and circuits", () => {
    const l = newLayout([...side("a", 0), ...side("b", 40)], defaultAssumptions());
    expect(unitsOf(l.rooms)).toEqual([1, 2]);
    expect(l.rooms.filter((r) => r.unit === 1).every((r) => r.id.startsWith("a"))).toBe(true);
    expect(l.devices.filter((d) => d.kind === "panel")).toHaveLength(2);
    // a kitchen split in two pieces still gets one range
    expect(l.devices.filter((d) => d.label === "Range")).toHaveLength(2);
    const parts = unitLayouts(l);
    expect(parts).toHaveLength(2);
    for (const p of parts) {
      const rooms = new Set(p.layout.rooms.map((r) => r.id));
      for (const c of p.layout.circuits) for (const id of c.deviceIds) expect(rooms.has(l.devices.find((d) => d.id === id)!.roomId)).toBe(true);
    }
    expect(parts.reduce((t, p) => t + p.layout.circuits.length, 0)).toBe(l.circuits.length);
    const out = layoutOutputs(l);
    expect(out.rows.some((r) => r.label === "Group meter pedestal, 2 positions")).toBe(true);
    expect(out.rows.filter((r) => /main breaker panel/.test(r.label)).reduce((t, r) => t + r.qty, 0)).toBe(2);
    expect(out.rows.find((r) => /Ground rod/.test(r.label))!.qty).toBe(4);
  });
  it("moving a room to the other unit re-circuits it from that unit's panel", () => {
    const l = newLayout([...side("a", 0), ...side("b", 40)], defaultAssumptions());
    const r = applyOps(l, [{ op: "updateRoom", roomId: "abed", patch: { unit: 2 } }]).layout;
    const u2 = unitLayouts(r).find((p) => p.unit === 2)!;
    expect(u2.layout.rooms.some((x) => x.id === "abed")).toBe(true);
    const bedDevs = new Set(r.devices.filter((d) => d.roomId === "abed").map((d) => d.id));
    for (const c of r.circuits) if (c.deviceIds.some((i) => bedDevs.has(i))) expect(c.unit).toBe(2);
  });
  it("mirrored townhomes: a bedroom at the far side of its unit stays in its unit though the next kitchen is nearer", () => {
    // unit A: kitchen at the left wall, bedroom against the party wall at x = 26; unit B mirrored, kitchen just past the party wall
    const a = [rect("akit", "Kitchen", "kitchen", 0, 0, 10, 10), rect("aliv", "Living", "living", 0, 10, 26, 14), rect("abed", "Bedroom #2", "bedroom", 16, 0, 10, 10)];
    const b = [rect("bkit", "Kitchen", "kitchen", 27, 0, 10, 10), rect("bliv", "Living", "living", 27, 10, 26, 14), rect("bbed", "Bedroom #2", "bedroom", 43, 0, 10, 10)];
    const r = assignUnits([...a, ...b]);
    expect(r.filter((x) => x.unit === 1).map((x) => x.id).sort()).toEqual(["abed", "akit", "aliv"]);
  });
});
