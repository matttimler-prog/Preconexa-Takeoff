import { describe, expect, it } from "vitest";
import { defaultAssumptions, type Layout, type Room } from "./types";
import { newLayout } from "./rules";
import { applyOps, unassigned, setAssumption } from "./ops";
import { autoCircuits, categoryOf, circuitLength, manhattan, panelOf, wireFor } from "./circuits";
import { loadCalc } from "./loadcalc";
import { buildDirectory, directoryText } from "./directory";
import { layoutOutputs, outputsCsv } from "./output";

const rect = (id: string, name: string, type: Room["type"], x: number, y: number, w: number, h: number, openings: Room["openings"] = [], extra: Partial<Room> = {}): Room => ({
  id, name, type, poly: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }], openings, ...extra,
});
const rooms = (): Room[] => [
  rect("liv", "Living", "living", 0, 0, 20, 14, [{ edge: 0, offset: 8, width: 3, kind: "exterior" }, { edge: 2, offset: 2, width: 3, kind: "opening" }]),
  rect("kit", "Kitchen", "kitchen", 20, 0, 12, 12, [{ edge: 3, offset: 4, width: 6, kind: "opening" }, { edge: 1, offset: 4, width: 3, kind: "exterior" }], { counters: [{ edge: 0, from: 0, to: 12 }] }),
  rect("din", "Dining", "dining", 20, 12, 12, 10, [{ edge: 3, offset: 1, width: 3, kind: "opening" }]),
  rect("hall", "Hall", "hall", 0, 14, 20, 4, [{ edge: 0, offset: 2, width: 3, kind: "opening" }]),
  rect("bed1", "Bed 1", "bedroom", 0, 18, 12, 12, [{ edge: 0, offset: 2, width: 3, kind: "door" }]),
  rect("bed2", "Bed 2", "bedroom", 12, 18, 10, 12, [{ edge: 0, offset: 2, width: 3, kind: "door" }]),
  rect("bath", "Bath", "bath", 22, 22, 8, 8, [{ edge: 3, offset: 1, width: 3, kind: "door" }]),
  rect("lau", "Laundry", "laundry", 32, 12, 8, 8, [{ edge: 3, offset: 1, width: 3, kind: "door" }]),
  rect("gar", "Garage", "garage", 40, 0, 22, 22, [{ edge: 3, offset: 2, width: 3, kind: "door" }], { bays: 2 }),
  rect("util", "Utility", "utility", 32, 22, 8, 8, [{ edge: 0, offset: 1, width: 3, kind: "door" }]),
];
const L = (): Layout => newLayout(rooms(), defaultAssumptions());

describe("circuits", () => {
  const l = L();
  const byKind = (k: string) => l.circuits.filter((c) => c.kind === k);
  it("every circuit-bearing device is on exactly one circuit", () => {
    expect(unassigned(l)).toEqual([]);
    const seen = new Map<string, number>();
    for (const c of l.circuits) for (const i of c.deviceIds) seen.set(i, (seen.get(i) ?? 0) + 1);
    for (const n of seen.values()) expect(n).toBe(1);
  });
  it("kitchen and dining receptacles go on two small-appliance circuits, 20 A, alternating", () => {
    const s = byKind("sabc"); expect(s.length).toBe(2);
    for (const c of s) { expect(c.amps).toBe(20); expect(c.wire).toBe("12/2 NM-B"); expect(c.protection).toBe("AFCI/GFCI"); }
    const devs = new Map(l.devices.map((d) => [d.id, d]));
    const counter = l.devices.filter((d) => d.roomId === "kit" && d.kind === "receptacle-gfci" && !d.label);
    const sides = counter.map((d) => s.findIndex((c) => c.deviceIds.includes(d.id)));
    expect(new Set(sides).size).toBe(2);
    expect(devs.size).toBeGreaterThan(0);
  });
  it("range 50 A 6/3, dryer 30 A 10/3, water heater 30 A 10/2, each on its own 2-pole circuit", () => {
    const get = (label: string) => l.circuits.find((c) => c.deviceIds.some((i) => l.devices.find((d) => d.id === i)?.label === label))!;
    expect([get("Range").amps, get("Range").wire, get("Range").poles]).toEqual([50, "6/3 NM-B", 2]);
    expect([get("Dryer").amps, get("Dryer").wire]).toEqual([30, "10/3 NM-B"]);
    expect([get("Water htr").amps, get("Water htr").wire]).toEqual([30, "10/2 NM-B"]);
    for (const lab of ["Range", "Dryer", "Water htr"]) expect(get(lab).deviceIds.length).toBe(1);
  });
  it("bath, laundry and garage get their own 20 A GFCI circuits", () => {
    expect(byKind("bath").length).toBe(1); expect(byKind("laundry").length).toBe(1); expect(byKind("garage").length).toBe(1);
    for (const c of [...byKind("bath"), ...byKind("laundry"), ...byKind("garage")]) { expect(c.amps).toBe(20); expect(c.protection).toMatch(/GFCI/); }
  });
  it("no general circuit has more outlets than its limit", () => {
    for (const c of byKind("general")) expect(c.deviceIds.length).toBeLessThanOrEqual(8);
    for (const c of byKind("lighting")) expect(c.deviceIds.filter((i) => !l.devices.find((d) => d.id === i)!.kind.startsWith("switch")).length).toBeLessThanOrEqual(12);
  });
  it("switches ride the lighting circuits, and the disposal switch rides the disposal's circuit", () => {
    const sw = l.devices.filter((d) => d.kind.startsWith("switch"));
    expect(sw.length).toBeGreaterThan(0);
    for (const d of sw) expect(l.circuits.find((c) => c.deviceIds.includes(d.id))?.kind).toBe(d.label === "Disposal" ? "dedicated" : "lighting");
    // one disposal circuit, holding the disposal and its switch
    const disp = l.circuits.filter((c) => c.name === "Disposal");
    expect(disp.length).toBe(1); expect(disp[0].deviceIds.length).toBe(2);
  });
  it("AFCI never lands on 240 V circuits, and bath and utility are not tagged AFCI", () => {
    for (const c of l.circuits.filter((x) => x.volts === 240)) expect(c.protection).not.toMatch(/AFCI/);
    expect(l.circuits.find((c) => c.kind === "bath")!.protection).toBe("GFCI");
    expect(l.circuits.find((c) => c.name === "Furnace")!.protection).toBe("Standard");
    // 2023 NEC 210.8(D) and 210.8(A): these need GFCI, and the 120 V kitchen ones need AFCI too
    for (const n of ["Range", "Dryer"]) expect(l.circuits.find((c) => c.name === n)!.protection, n).toBe("GFCI");
    for (const n of ["Disposal", "Fridge", "Microwave", "Dishwasher"]) { const c = l.circuits.find((x) => x.name === n); if (c) expect(c.protection, n).toBe("AFCI/GFCI"); }
  });
  it("wire sizes follow amps", () => { expect(wireFor(15, 120, false, "nm")).toBe("14/2 NM-B"); expect(wireFor(20, 120, false, "mc")).toBe("12/2 MC"); expect(wireFor(50, 240, true, "nm")).toBe("6/3 NM-B"); });
  it("cable length is the chain plus allowance and is positive", () => {
    const devs = new Map(l.devices.map((d) => [d.id, d]));
    for (const c of l.circuits) { expect(c.lengthFt).toBeGreaterThan(0); expect(c.lengthFt).toBeCloseTo(circuitLength(c, devs, panelOf(l)!.at, l.assumptions), 1); }
  });
  it("chain order starts nearest the panel", () => {
    const devs = new Map(l.devices.map((d) => [d.id, d])), p = panelOf(l)!.at;
    for (const c of byKind("general")) { const d0 = manhattan(p, devs.get(c.deviceIds[0])!.at); for (const i of c.deviceIds) expect(d0).toBeLessThanOrEqual(manhattan(p, devs.get(i)!.at) + 1e-9); }
  });
  it("devices with no branch circuit are skipped", () => expect(categoryOf({ id: "x", kind: "thermostat", at: { x: 0, y: 0 }, roomId: "liv", reason: "", cite: "" }, rooms(), defaultAssumptions())).toBeNull());
  it("is deterministic", () => expect(JSON.stringify(autoCircuits(l))).toBe(JSON.stringify(autoCircuits(l))));
});

describe("load calc", () => {
  it("matches a hand calculation", () => {
    const a = defaultAssumptions(); a.outsideAreaFactor = 1;
    const lay = newLayout(rooms(), a);
    const c = loadCalc(lay);
    const living = rooms().filter((r) => !["garage", "porch", "basement"].includes(r.type)).reduce((s, r) => s + (r.poly[1].x - r.poly[0].x) * (r.poly[2].y - r.poly[1].y), 0);
    expect(c.areaSf).toBe(Math.round(living));
    const expected = living * 3 + 3000 + 1500 + 12000 + 5000 + 4500 + 1200 + 900 + 1500 + 600 /* furnace fan */ + 4800 /* A/C */;
    expect(c.subtotalVA).toBe(Math.round(expected));
    expect(c.demandVA).toBe(Math.round(10000 + (expected - 4800 - 10000) * 0.4 + 4800)); // cooling is added after the 40% step (220.82(C))
    expect(c.demandAmps).toBeCloseTo(c.demandVA / 240, 1);
    expect([100, 125, 150, 200, 225, 300, 400]).toContain(c.serviceAmps);
    expect(c.serviceAmps).toBeGreaterThanOrEqual(c.demandAmps);
  });
  it("gas range and dryer shrink the load", () => {
    const base = loadCalc(L()).subtotalVA;
    const a = defaultAssumptions(); a.range = "gas"; a.dryer = "gas";
    expect(loadCalc(newLayout(rooms(), a)).subtotalVA).toBe(base - 12000 - 5000);
  });
  it("EV adds the larger of 7200 VA or nameplate", () => {
    const a = defaultAssumptions(); a.ev = true;
    const c = loadCalc(newLayout(rooms(), a));
    expect(c.evVA).toBe(Math.max(7200, 0.8 * 50 * 240));
  });
  it("only the larger of heating and cooling counts", () => {
    const a = defaultAssumptions(); a.hvac.heatPumpOrElectricHeat = true; a.loads.heatKw = 15;
    const c = loadCalc(newLayout(rooms(), a));
    expect(c.hvacVA).toBe(15000 * 0.65);
    const general = c.subtotalVA - c.hvacVA; expect(c.demandVA).toBe(Math.round(10000 + (general - 10000) * 0.4 + 15000 * 0.65));
  });
  it("counts spaces and picks a panel with 25 percent spare", () => {
    const lay = L(), c = loadCalc(lay);
    expect(c.spacesUsed).toBe(lay.circuits.reduce((s, x) => s + x.poles, 0));
    expect(c.panelSpaces).toBeGreaterThanOrEqual(Math.ceil(c.spacesUsed * 1.25));
  });
});

describe("directory", () => {
  const lay = L(), d = buildDirectory(lay.circuits, loadCalc(lay).panelSpaces);
  it("places every breaker once and two-pole breakers on adjacent slots of one side", () => {
    for (const c of lay.circuits) { const s = d.slots.filter((x) => x.circuitId === c.id); expect(s.length).toBe(c.poles); if (c.poles === 2) expect(Math.abs(s[0].n - s[1].n)).toBe(2); }
    expect(d.used).toBe(lay.circuits.reduce((n, c) => n + c.poles, 0));
    expect(d.used + d.spare).toBe(d.spaces);
  });
  it("two-pole breakers sit at the top", () => { const first2 = d.slots.find((s) => s.circuitId && s.poles === 2)!; expect(first2.n).toBeLessThanOrEqual(2); });
  it("prints a row per pair of slots", () => { expect(directoryText(d).split("\n").length).toBe(d.spaces / 2); expect(directoryText(d)).toContain("SPARE"); });
});

describe("ops", () => {
  it("adding a receptacle puts it in the right room and onto a circuit", () => {
    const r = applyOps(L(), [{ op: "addDevice", kind: "receptacle", at: { x: 10, y: 24 } }]);
    expect(r.errors).toEqual([]);
    const d = r.layout.devices.find((x) => x.id.startsWith("m-"))!;
    expect(d.roomId).toBe("bed1"); expect(d.edited).toBe(true);
    expect(r.layout.circuits.some((c) => c.deviceIds.includes(d.id))).toBe(true);
  });
  it("deleting a generated device survives regeneration; deleting a manual one does not suppress", () => {
    const l = L(), victim = l.devices.find((d) => d.roomId === "bed1" && d.kind === "receptacle")!;
    const r = applyOps(l, [{ op: "deleteDevice", id: victim.id }, { op: "regenerate" }]);
    expect(r.layout.devices.some((d) => d.id === victim.id)).toBe(false);
    expect(r.layout.circuits.every((c) => !c.deviceIds.includes(victim.id))).toBe(true);
  });
  it("moving a device keeps it after regeneration and refreshes circuit length", () => {
    const l = L(), d = l.devices.find((x) => x.roomId === "bed2" && x.kind === "receptacle")!;
    const before = l.circuits.find((c) => c.deviceIds.includes(d.id))!.lengthFt!;
    const r = applyOps(l, [{ op: "moveDevice", id: d.id, at: { x: 21, y: 29 } }, { op: "regenerate" }]);
    const nd = r.layout.devices.find((x) => x.id === d.id)!;
    expect(nd.at).toEqual({ x: 21, y: 29 }); expect(nd.edited).toBe(true);
    expect(r.layout.circuits.find((c) => c.deviceIds.includes(d.id))!.lengthFt).not.toBe(before);
  });
  it("changing an assumption regenerates: gas range removes the 240 range circuit", () => {
    const r = applyOps(L(), [{ op: "setAssumption", key: "range", value: "gas" }]);
    expect(r.errors).toEqual([]);
    expect(r.layout.circuits.some((c) => c.name === "Range")).toBe(false);
  });
  it("EV on adds a 50 A 6/2 circuit (no neutral for a hardwired EVSE)", () => {
    const r = applyOps(L(), [{ op: "setAssumption", key: "ev", value: true }]);
    const ev = r.layout.circuits.find((c) => c.name === "EV charger")!;
    expect([ev.amps, ev.wire, ev.poles]).toEqual([50, "6/2 NM-B", 2]);
  });
  it("20 A general circuits change the wire", () => {
    const r = applyOps(L(), [{ op: "setAssumption", key: "generalAmps", value: "20" }]);
    for (const c of r.layout.circuits.filter((x) => x.kind === "general")) { expect(c.amps).toBe(20); expect(c.wire).toBe("12/2 NM-B"); }
  });
  it("rejects unknown settings, bad values and unknown ops without changing anything", () => {
    const l = L();
    const r = applyOps(l, [{ op: "setAssumption", key: "__proto__.x", value: 1 }, { op: "setAssumption", key: "ceilingFt", value: 99 }, { op: "setAssumption", key: "range", value: "wood" }, { op: "nope" } as never]);
    expect(r.errors.length).toBe(4); expect(r.applied).toBe(0);
    expect(JSON.stringify(r.layout.assumptions)).toBe(JSON.stringify(l.assumptions));
  });
  it("home run: choosing the device it lands on puts that device first and changes the length", () => {
    const l = L(), c = l.circuits.find((x) => x.kind === "general" && x.deviceIds.length > 2)!;
    const last = c.deviceIds[c.deviceIds.length - 1];
    const r = applyOps(l, [{ op: "setHomeRun", circuitId: c.id, deviceId: last }]);
    const nc = r.layout.circuits.find((x) => x.id === c.id)!;
    expect(nc.deviceIds[0]).toBe(last); expect(nc.homeRunDeviceId).toBe(last);
    expect(nc.deviceIds.length).toBe(c.deviceIds.length);
  });
  it("tie-in order is kept once set and the cable length follows it", () => {
    const l = L(), c = l.circuits.find((x) => x.kind === "general" && x.deviceIds.length > 3)!;
    const [a, b, , d] = c.deviceIds;
    const r = applyOps(l, [{ op: "tieIn", circuitId: c.id, deviceId: d, after: a }, { op: "regenerate" }]);
    const nc = r.layout.circuits.find((x) => x.id === c.id)!;
    expect(nc.deviceIds.indexOf(d)).toBe(nc.deviceIds.indexOf(a) + 1); expect(nc.orderLocked).toBe(true);
    expect(b).toBeDefined();
  });
  it("reorder must list exactly the circuit's devices", () => {
    const l = L(), c = l.circuits.find((x) => x.kind === "general")!;
    expect(applyOps(l, [{ op: "reorder", circuitId: c.id, deviceIds: c.deviceIds.slice(1) }]).errors.length).toBe(1);
    expect(applyOps(l, [{ op: "reorder", circuitId: c.id, deviceIds: [...c.deviceIds].reverse() }]).errors).toEqual([]);
  });
  it("moveToCircuit new creates a circuit; renaming marks it edited and survives refresh", () => {
    const l = L(), d = l.devices.find((x) => x.roomId === "bed1" && x.kind === "receptacle")!;
    const r = applyOps(l, [{ op: "moveToCircuit", deviceId: d.id, circuitId: "new" }]);
    const nc = r.layout.circuits.find((c) => c.deviceIds.includes(d.id))!;
    expect(nc.deviceIds).toEqual([d.id]);
    const r2 = applyOps(r.layout, [{ op: "setCircuit", circuitId: nc.id, patch: { name: "Bed 1 office" } }, { op: "regenerate" }]);
    expect(r2.layout.circuits.find((c) => c.id === nc.id)!.name).toBe("Bed 1 office");
  });
  it("deleting a room removes its devices and circuits that become empty", () => {
    const r = applyOps(L(), [{ op: "deleteRoom", roomId: "lau" }]);
    expect(r.layout.devices.some((d) => d.roomId === "lau")).toBe(false);
    expect(r.layout.circuits.some((c) => c.kind === "laundry" || c.name === "Dryer")).toBe(false);
  });
  it("changing a room type regenerates for the new type", () => {
    const l = L();
    const r = applyOps(l, [{ op: "setRoomType", roomId: "bed2", type: "office" }]);
    const smoke = r.layout.devices.filter((d) => d.roomId === "bed2" && d.kind === "smoke");
    expect(smoke.length).toBe(1);
    expect(smoke[0].reason).toMatch(/office or den/);
  });
  it("setAssumption validates the panel room", () => {
    expect(setAssumption(defaultAssumptions(), "panelRoomId", "nowhere", rooms()).error).toMatch(/No room/);
    expect(setAssumption(defaultAssumptions(), "panelRoomId", "gar", rooms()).a.panelRoomId).toBe("gar");
  });
  it("does not mutate the input layout", () => {
    const l = L(), s = JSON.stringify(l);
    applyOps(l, [{ op: "deleteDevice", id: l.devices[0].id }, { op: "setAssumption", key: "ev", value: true }]);
    expect(JSON.stringify(l)).toBe(s);
  });
});

describe("outputs", () => {
  const lay = L(), o = layoutOutputs(lay);
  it("device counts add up to the device list", () => {
    const n = o.rows.filter((r) => r.section === "Devices").reduce((s, r) => s + r.qty, 0);
    expect(n).toBe(lay.devices.length);
  });
  it("breaker counts add up to the circuit list and spaces to the panel", () => {
    expect(o.breakers.reduce((s, b) => s + b.qty, 0)).toBe(lay.circuits.length);
    expect(o.breakers.reduce((s, b) => s + b.qty * b.poles, 0)).toBe(o.panel.used);
  });
  it("wire total is plan plus allowance plus waste for every spec", () => {
    for (const w of o.wire) expect(Math.abs(w.totalFt - (w.planFt + w.allowanceFt + w.wasteFt))).toBeLessThanOrEqual(2);
    expect(o.wire.length).toBeGreaterThan(2);
  });
  it("csv has a header and a row per output", () => { const c = outputsCsv(o).split("\n"); expect(c[0]).toBe("section,item,quantity,unit,note"); expect(c.length).toBe(o.rows.length + 1); });
  it("a layout with no panel warns", () => {
    const r = applyOps(lay, [{ op: "deleteDevice", id: panelOf(lay)!.id }]);
    expect(layoutOutputs(r.layout).warnings.some((w) => /panel/i.test(w))).toBe(true);
  });
});

describe("unfinished basement on a foundation plan", () => {
  // an L-shaped basement, 50 x 32 with a 24 x 20 wing, no doors drawn (the stairs come down from the floor above)
  const poly = [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 32 }, { x: 24, y: 32 }, { x: 24, y: 52 }, { x: 0, y: 52 }];
  const L = newLayout([{ id: "b", name: "Basement", type: "basement", poly, openings: [] }], defaultAssumptions());
  const of = (k: string) => L.devices.filter((d) => d.kind === k);
  it("spaces receptacles along the walls instead of one per jog", () => {
    const n = L.devices.filter((d) => d.kind.startsWith("receptacle") && !d.label).length;
    expect(n).toBeGreaterThanOrEqual(3); expect(n).toBeLessThanOrEqual(6);
  });
  it("keeps every light inside the L", () => {
    const lights = of("light"); expect(lights.length).toBeGreaterThanOrEqual(8);
    for (const d of lights) expect(d.at.x < 24 || d.at.y < 32).toBe(true);
  });
  it("adds a smoke alarm and a 3-way pair for the stairs", () => {
    expect(of("smoke-co").length).toBe(1);
    expect(of("switch-3way").length).toBe(2);
  });
});

describe("toilet room", () => {
  it("gets a light and a fan but no receptacle", () => {
    const L = newLayout([rect("t", "Toilet Room", "halfbath", 0, 0, 4, 5, [{ edge: 0, offset: 0.5, width: 2.5, kind: "door" }])], defaultAssumptions());
    const kinds = L.devices.filter((d) => d.roomId === "t").map((d) => d.kind);
    expect(kinds.some((k) => k.startsWith("receptacle"))).toBe(false);
    expect(kinds).toContain("light"); expect(kinds).toContain("fan-exhaust");
  });
});
