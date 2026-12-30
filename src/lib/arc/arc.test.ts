import { describe, expect, it } from "vitest";
import { arcing, energy, sizeFactor, type Config } from "./ieee1584";
const run = (c: Config, kA: number, box: { h: number; w: number; d: number }, ms: number, low = false) => { const a = arcing(c, 480, kA, 32), r = energy(c, { kA, i600: a.i600, arc: low ? a.low : a.i, gap: 32, dist: 609.6, ms, cf: sizeFactor(c, 480, box) }); return { ...a, ...r }; };
describe("IEEE 1584-2018 against published results", () => {
  it("matches the standard's 480 V sample as ETAP published it", () => {
    const b = { h: 610, w: 610, d: 254 }, f = run("VCB", 45, b, 61.3), l = run("VCB", 45, b, 319, true); console.log(f, l);
    expect(f.i).toBeCloseTo(28.793, 2); expect(l.low).toBeCloseTo(25.244, 2); expect(f.cal).toBeCloseTo(2.769, 2); expect(f.boundary / 304.8).toBeCloseTo(3.376, 2); expect(l.cal).toBeCloseTo(12.705, 1); expect(l.boundary / 304.8).toBeCloseTo(8.757, 1);
  });
  it("matches Eaton's three bar arrangements", () => {
    const b = { h: 508, w: 508, d: 508 }; for (const [c, i, e, ft] of [["VCB", 30.6, 105.0, 394.1], ["VCBB", 35.0, 145.3, 340.2], ["HCB", 30.1, 188.6, 289.9]] as const) { const r = run(c, 50, b, 2000); console.log(c, r.i, r.cal, r.boundary / 25.4); expect(r.i).toBeCloseTo(i, 0); expect(Math.abs(r.cal / e - 1)).toBeLessThan(0.02); expect(Math.abs(r.boundary / 25.4 / ft - 1)).toBeLessThan(0.02); }
  });
});
import { cleanStudy, clearing, fromDesign, impedances, newBus, newDevice, newStudy, openItems, runStudy, type Study } from "./study";
import { newCLayout } from "../comm/engine";
import { defaultCAssumptions } from "../comm/types";
describe("fault current and clearing", () => {
  const S = (): Study => ({ ...newStudy(), util: { known: true, maxKA: 30, minKA: 15, xr: 6, kva: 0, z: 0 } });
  it("agrees with a hand calculation through a feeder and a transformer", () => {
    const s = S(); s.buses = [{ ...newBus("a", "MDP"), wire: { size: "500", sets: 1, ft: 0, pipe: "steel", metal: "cu" } }, { ...newBus("b", "HP1", 480, "a"), wire: { size: "3/0", sets: 1, ft: 100, pipe: "steel", metal: "cu" } }, { ...newBus("c", "LP1", 208, "a"), xfmr: { kva: 75, z: 3.5, xr: 1, fromVolts: 480 }, wire: { size: "250", sets: 1, ft: 0, pipe: "steel", metal: "cu" } }];
    const z = impedances(s, false, true), k = (id: string, v: number) => v / Math.sqrt(3) / Math.hypot(z.get(id)!.r, z.get(id)!.x) / 1000; expect(k("a", 480)).toBeCloseTo(30, 3);
    // by hand: source 0.009238 ohm at X/R 6 = 0.001519 + j0.009112; 100 ft of 3/0 = 0.0079 + j0.0052
    expect(k("b", 480)).toBeCloseTo(480 / Math.sqrt(3) / Math.hypot(0.001519 + 0.0079, 0.009112 + 0.0052) / 1000, 2);
    // 75 kVA at 3.5% behind an endless source is 5.95 kA, so a real source gives a little less
    expect(k("c", 208)).toBeLessThan(5.95); expect(k("c", 208)).toBeGreaterThan(5.4);
  });
  it("clears fast over the trip setting, slow under it, and follows a curve", () => {
    const d = newDevice(200); expect(clearing(d, 3000, 2).s).toBe(0.025); expect(clearing(d, 2300, 2).s).toBe(2); expect(clearing({ ...d, kind: "fuse" }, 9000, 2)).toMatchObject({ s: 2, sure: false }); const c = { ...d, curve: [[1000, 10], [10000, 0.01]] as [number, number][] };
    expect(clearing(c, 500, 2).s).toBe(2); expect(clearing(c, 20000, 2).s).toBe(0.01); expect(clearing(c, 3162.3, 2).s).toBeCloseTo(0.316, 2); expect(clearing({ ...d, kind: "lsi", instOn: false }, 5000, 2).s).toBeCloseTo(0.38, 5);
  });
  it("keeps the worst case, even when the weak utility is worse", () => {
    const s = S(); s.util.minKA = 4; s.buses = [{ ...newBus("a", "MDP"), dev: { ...newDevice(400), ahead: true }, from: "service", wire: { size: "500", sets: 1, ft: 0, pipe: "steel", metal: "cu" } }]; const r = runStudy(s)[0]!; expect(r.worst!.util).toBe("weak"); expect(r.worst!.cal).toBe(Math.max(...r.cases.map((c) => c.cal))); expect(r.cases.length).toBe(12);
  });
  it("builds itself from a commercial design and never calls it final on its own", () => {
    const rm = (id: string, type: "openoffice" | "electrical" | "warehouse", x: number, w: number, h: number) => ({ id, name: id, type, openings: [], poly: [{ x, y: 0 }, { x: x + w, y: 0 }, { x: x + w, y: h }, { x, y: h }] }) as never; const l = newCLayout([rm("Office", "openoffice", 0, 80, 60), rm("Elec", "electrical", 80, 12, 12), rm("Whse", "warehouse", 92, 150, 120)], defaultCAssumptions()), s = fromDesign(l), r = runStudy(s);
    expect(r.length).toBe(l.panels.length); expect(r.every((x) => x.worst)).toBe(true); expect(openItems(s, r).length).toBeGreaterThan(3);
    s.buses[1]!.aic = 1; expect(runStudy(s)[1]!.notes[0]).toMatch(/over/); expect(fromDesign(l, s).buses[1]!.aic).toBe(1); expect(cleanStudy(JSON.parse(JSON.stringify(s)))).toEqual(s);
  });
  it("doesn't let a main breaker protect its own line side", () => { const s = newStudy(), b = newBus("a", "MDP", 480); b.dev = { ...newDevice(800, "breaker"), checked: true }; s.buses = [b]; const e = runStudy(s)[0]!.worst!; expect(e.ms).toBe(s.cap * 1000); b.dev.ahead = true; expect(runStudy(s)[0]!.worst!.cal).toBeLessThan(e.cal); expect(cleanStudy(JSON.parse(JSON.stringify(s)))).toEqual(s); b.aic = 1; expect(openItems(s, runStudy(s)).join()).toMatch(/over the rating/); });
  it("survives loops, orphans and junk", () => { const s = S(); s.buses = [newBus("a", "A", 480, "b"), newBus("b", "B", 480, "a"), newBus("c", "C", 480, "zz"), newBus("d", "D", 120)]; expect(runStudy(s).every((r) => !r.worst)).toBe(true); expect(cleanStudy("x")).toBeNull(); expect(cleanStudy({ buses: [null, { id: "q", volts: NaN }] })!.buses[0]!.volts).toBe(480); });
});
