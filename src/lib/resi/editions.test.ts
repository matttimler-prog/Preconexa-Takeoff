import { describe, expect, it } from "vitest";
import { applyOps } from "./ops";
import { buildMessages } from "./aiops";
import { defaultEstSettings, quickEstimate } from "./estimate";
import { EDITIONS, editionOf, islandCount, RULES, type Edition } from "./editions";
import { layoutOutputs } from "./output";
import { loadCalc } from "./loadcalc";
import { newLayout } from "./rules";
import { defaultAssumptions, type Assumptions, type Layout, type Room } from "./types";

const rect = (id: string, name: string, type: Room["type"], x: number, y: number, w: number, h: number, extra: Partial<Room> = {}): Room => ({ id, name, type, poly: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }], openings: [], ...extra } as Room);
const house = () => [rect("l", "Living", "living", 0, 0, 24, 20, { openings: [{ edge: 0, offset: 8, width: 3, kind: "exterior" }] }), rect("k", "Kitchen", "kitchen", 24, 0, 20, 16, { islandFt: 8 }), rect("b", "Bedroom", "bedroom", 0, 20, 14, 12), rect("w", "Laundry", "laundry", 24, 16, 8, 8), rect("g", "Garage", "garage", 44, 0, 22, 22), rect("u", "Mech", "utility", 32, 16, 12, 10)];
const make = (nec: Edition, more: Partial<Assumptions> = {}, rooms = house()) => newLayout(rooms, { ...defaultAssumptions(), nec, sumpPump: true, ...more });
const prot = (l: Layout, label: string) => l.circuits.find((c) => c.deviceIds.some((i) => { const d = l.devices.find((x) => x.id === i)!; return d.label === label && !d.kind.startsWith("switch"); }))!.protection;
const gear = (l: Layout) => layoutOutputs(l).rows.filter((r) => r.section === "Panel").map((r) => r.label).join("|");

describe("NEC editions", () => {
  it.each([
    //        Range       Dryer       Microwave    Fridge       Disposal     Dishwasher   Opener
    ["2017", "Standard", "Standard", "AFCI", "AFCI", "AFCI", "AFCI/GFCI", "GFCI"],
    ["2020", "Standard", "GFCI", "AFCI", "AFCI", "AFCI/GFCI", "AFCI/GFCI", "GFCI"],
    ["2023", "GFCI", "GFCI", "AFCI/GFCI", "AFCI/GFCI", "AFCI/GFCI", "AFCI/GFCI", "GFCI"],
    ["2026", "GFCI", "GFCI", "AFCI/GFCI", "AFCI/GFCI", "AFCI/GFCI", "AFCI/GFCI", "GFCI"],
  ] as [Edition, ...string[]][])("%s breaker protection", (ed, ...want) => {
    const l = make(ed);
    expect(["Range", "Dryer", "Microwave", "Fridge", "Disposal", "Dishwasher", "Opener"].map((n) => prot(l, n))).toEqual(want);
    expect(prot(l, "Sump")).toMatch(/GFCI/);
  });
  it("finished basement receptacles need GFCI from 2020", () => {
    const lower = [rect("f", "Rec room", "family", 0, 0, 24, 20), rect("u", "Mech", "utility", 24, 0, 14, 14)];
    const p = (ed: Edition) => make(ed, {}, lower).circuits.filter((c) => c.kind === "general" && c.deviceIds.some((i) => i.startsWith("f-"))).map((c) => c.protection);
    expect(new Set(p("2017"))).toEqual(new Set(["AFCI"]));
    for (const ed of ["2020", "2023", "2026"] as const) expect(new Set(p(ed)), ed).toEqual(new Set(["AFCI/GFCI"]));
    expect(prot(make("2023", {}, lower), "Furnace")).toBe("Standard");
  });
  it("island receptacles: one, by area, then one kept by choice", () => {
    const n = (ed: Edition) => make(ed).devices.filter((d) => d.cite === "210.52(C)(2)");
    expect([n("2017").length, n("2020").length, n("2023").length, n("2026").length]).toEqual([1, 2, 1, 1]); // 8 ft x 3 ft = 24 sq ft
    expect(n("2023")[0].reason).toMatch(/not required/);
    expect([9, 9.1, 27, 28].map((sf) => islandCount(sf, RULES["2020"]))).toEqual([1, 2, 2, 3]);
  });
  it("service gear and its price follow the edition", () => {
    expect(gear(make("2017"))).not.toMatch(/surge|disconnect/i);
    for (const ed of ["2020", "2023"] as const) expect(gear(make(ed))).toMatch(/outdoor emergency disconnect\|Whole-house surge/);
    expect(gear(make("2026"))).toMatch(/outdoor service disconnect\|Whole-house surge/);
    const totals = EDITIONS.map((ed) => { const e = quickEstimate(layoutOutputs(make(ed)), defaultEstSettings()); expect(e.unpriced, ed).toEqual([]); return [ed, e.total] as const; });
    const t = Object.fromEntries(totals); expect(t["2017"]).toBeLessThan(t["2020"]); expect(t["2020"]).toBeLessThan(t["2023"]);
  });
  it("load calculation: 10 kVA and 3 VA to 2023, 8 kVA and 2 VA with the EV on top in 2026", () => {
    const old = loadCalc(make("2017", { ev: true })), now = loadCalc(make("2026", { ev: true }));
    expect(loadCalc(make("2023", { ev: true })).demandVA).toBe(old.demandVA);
    const g = (c: typeof old, late: number) => c.subtotalVA - Math.round(c.hvacVA) - late;
    expect(old.demandVA).toBe(Math.round(10000 + (g(old, 0) - 10000) * 0.4 + old.hvacVA));
    expect(now.demandVA).toBe(Math.round(8000 + (g(now, now.evVA) - 8000) * 0.4 + now.hvacVA + now.evVA));
    expect(now.lines[0].va).toBe(now.areaSf * 2); expect(old.lines[0].va).toBe(old.areaSf * 3);
    expect(now.lines.every((x) => !/\b220\./.test(x.cite))).toBe(true); expect(now.lines[0].cite).toBe("120.82(B)(1)"); expect(old.lines[0].cite).toBe("220.82(B)(1)");
  });
  it("outdoor A/C: a warning until it is turned on, nothing in 2017", () => {
    const ac = (ed: Edition, on: boolean) => make(ed, { acGfci: on }).circuits.find((c) => /A\/C/.test(c.name))!;
    expect(ac("2017", true).protection).toBe("Standard"); expect(ac("2017", false).warnings!.join()).not.toMatch(/210\.8\(F\)/);
    for (const ed of ["2020", "2023", "2026"] as const) { expect(ac(ed, false).protection).toBe("Standard"); expect(ac(ed, false).warnings!.join()).toMatch(/210\.8\(F\)/); expect(ac(ed, true).protection).toBe("GFCI"); expect(ac(ed, true).warnings!.join()).not.toMatch(/210\.8\(F\)/); }
  });
  it("dishwasher citation moves with the edition", () => { for (const [ed, c] of [["2017", "210.8(D)"], ["2020", "422.5(A)"], ["2023", "210.8(D)"]] as const) expect(make(ed).devices.find((d) => d.label === "Dishwasher")!.cite).toContain(c); });
  it("old layouts stay on 2023, whatever the dead menu had stored", () => {
    const { nec: _drop, ...a } = defaultAssumptions(); expect(editionOf({ ...a, edition: "2017" } as Assumptions)).toBe("2023");
    expect(editionOf({ nec: "1999" as Edition })).toBe("2023");
  });
  it("switching the edition redoes the job both ways, and the assistant is told which one", () => {
    const l = make("2023"), to = (x: Layout, v: string) => applyOps(x, [{ op: "setAssumption", key: "nec", value: v }]);
    const b = to(l, "2017"); expect(b.errors).toEqual([]); expect(prot(b.layout, "Range")).toBe("Standard"); expect(gear(b.layout)).not.toMatch(/surge/);
    const c = to(b.layout, "2023").layout; expect(prot(c, "Range")).toBe("GFCI"); expect(layoutOutputs(c).rows).toEqual(layoutOutputs(to(l, "2023").layout).rows);
    expect(buildMessages(b.layout, "hi")[0].content).toMatch(/follows the 2017 NEC/); expect(to(l, "2011").errors.length).toBe(1);
  });
});
