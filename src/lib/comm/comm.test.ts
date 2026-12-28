import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { emptyLetterhead } from "../resi/directorypdf";
import { feeders, applyC, autoPower, looseDevices, newCLayout, phaseOf, quantities, schedule, serviceCalc, supplyOf } from "./engine";
import { KINDS } from "./kinds";
import { commClassify } from "./names";
import { oneLineSvg } from "./oneline";
import { commPdf } from "./pdf";
import { readCommRooms } from "./read";
import { defaultCAssumptions, type CRoom } from "./types";
import { runFor, vdrop } from "./wire";

const rect = (id: string, name: string, type: CRoom["type"], x: number, y: number, w: number, h: number, openings: CRoom["openings"] = []): CRoom => ({ id, name, type, poly: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }], openings });
const door = (edge: number, offset: number, kind: "door" | "exterior" = "door") => ({ edge, offset, width: 3, kind });
const office = (): CRoom[] => [
  rect("r1", "Office 101", "office", 0, 0, 12, 25, [door(2, 2)]), rect("r2", "Conference 104", "conference", 12, 0, 20, 25, [door(2, 2)]), rect("r3", "IT Room", "itroom", 32, 0, 12, 25, [door(2, 2)]), rect("r4", "Break Room", "breakroom", 44, 0, 16, 25, [door(2, 2)]),
  rect("r5", "Electrical Room", "electrical", 60, 0, 16, 25, [door(2, 2)]), rect("r6", "Corridor", "corridor", 0, 25, 76, 7, [door(3, 2, "exterior"), door(1, 2, "exterior")]), rect("r7", "Open Office", "openoffice", 0, 32, 46, 30, [door(0, 10)]),
  rect("r8", "Men", "restroom", 46, 32, 10, 20, [door(0, 3)]), rect("r9", "Janitor", "janitor", 56, 32, 8, 12, [door(0, 3)]), rect("r10", "Storage", "storage", 64, 32, 12, 20, [door(0, 3)]),
];
const make = (service: "480Y/277" | "208Y/120" = "480Y/277") => newCLayout(office(), { ...defaultCAssumptions(), service });

describe("commercial names", () => {
  it("types rooms by their names and leaves notes and tags alone", () => {
    const t = (s: string) => commClassify(s)?.type ?? null;
    expect([t("CORRIDOR 108"), t("ELEC RM 107"), t("MEN 111"), t("OPEN OFFICE"), t("CONF RM"), t("STAIR A"), t("IDF"), t("JAN"), t("BOILER ROOM")]).toEqual(["corridor", "electrical", "restroom", "openoffice", "conference", "stair", "itroom", "janitor", "process"]);
    expect(t("SEE DETAIL 4 FOR OFFICE")).toBeNull(); expect(t("OFFICE - SURFACE: PROVIDE CONDUIT")).toBeNull();
    expect(commClassify("ELECTRICAL ROOM A 210 LP-UPS-2")?.name).toBe("Electrical Room A 210");
  });
});

describe("commercial layout", () => {
  it("puts every powered device on exactly one circuit, at its own voltage", () => {
    for (const s of ["480Y/277", "208Y/120"] as const) {
      const l = make(s), on = l.circuits.flatMap((c) => c.deviceIds); expect(looseDevices(l)).toEqual([]); expect(new Set(on).size).toBe(on.length);
      for (const c of l.circuits) for (const id of c.deviceIds) { const v = supplyOf(l.devices.find((d) => d.id === id)!, l.assumptions)!; expect([v.volts, v.poles]).toEqual([c.volts, c.poles]); }
      expect(l.circuits.flatMap((c) => c.warnings).filter((w) => /over|voltage\.|does not/.test(w))).toEqual([]);
    }
  });
  it("builds a 480 V service with a transformer, and a 208 V one without", () => {
    const h = make(); expect(h.panels.map((p) => p.name)).toEqual(expect.arrayContaining(["MDP", "HP1", "LP1"])); expect(h.xfmrs.length).toBeGreaterThan(0);
    const t = h.xfmrs[0]; expect(t.kva * 1000).toBeGreaterThanOrEqual(t.loadVA); expect(h.circuits.filter((c) => c.kind === "lighting").every((c) => c.volts === 277)).toBe(true);
    const lo = make("208Y/120"); expect(lo.xfmrs).toEqual([]); expect(lo.circuits.some((c) => c.volts > 208)).toBe(false);
  });
  it("lays breakers out on three phases without overlap and close to even", () => {
    const l = make(); expect([1, 2, 3, 4, 5, 6, 7].map(phaseOf)).toEqual(["A", "A", "B", "B", "C", "C", "A"]);
    for (const p of l.panels.filter((q) => q.role !== "main")) { const s = schedule(p, l.circuits); expect(s.slots.filter((x) => x.circuitId).length).toBe(s.used); expect(s.warnings.filter((w) => /spaces/.test(w))).toEqual([]); if (p.name === "LP1") expect(s.imbalancePct).toBeLessThan(35); }
  });
  it("counts panel feeders and transformer conductors with the rest of the wire", () => {
    const h = make(), f = feeders(h), q = quantities(h);
    expect(f.length).toBe(h.panels.filter((p) => h.panels.some((x) => x.id === p.fedFrom)).length + h.xfmrs.length * 2);
    for (const x of f) { expect(x.lengthFt).toBeGreaterThan(20); expect(q.some((r) => r.section === "Wire" && r.label === `${x.size} THHN copper`)).toBe(true); expect(q.some((r) => r.label === `EMT ${x.conduit}`)).toBe(true); }
    const big = f.reduce((a, b) => (b.sets * b.hots * b.lengthFt > a.sets * a.hots * a.lengthFt ? b : a)), row = q.find((r) => r.section === "Wire" && r.label === `${big.size} THHN copper`)!;
    expect(row.qty).toBeGreaterThanOrEqual(Math.floor(big.sets * big.hots * big.lengthFt));
  });
  it("sizes wire, transformer protection and voltage drop from the tables", () => {
    expect(runFor(20, 2)).toMatchObject({ size: "12", egc: "12" }); expect(runFor(100, 4)).toMatchObject({ size: "3", egc: "8" }); expect(runFor(200, 4)).toMatchObject({ size: "3/0", egc: "6" }); expect(runFor(400, 4)).toMatchObject({ size: "500", sets: 1, egc: "3" }); expect(runFor(800, 4)).toMatchObject({ size: "500", sets: 2 });
    expect(vdrop(16, 100, "12", 120, false)).toBeCloseTo(5.27, 1);
  });
  it("keeps a person's own circuit through a rebuild, and wires an area by kind of load", () => {
    let l = make(); const ids = l.devices.filter((d) => d.roomId === "r1" && d.kind === "duplex").map((d) => d.id);
    let r = applyC(l, { op: "addCircuit", name: "My office", deviceIds: ids }); l = autoPower(r.layout);
    expect(l.circuits.find((c) => c.name === "My office")!.deviceIds).toEqual(ids); expect(looseDevices(l)).toEqual([]);
    r = applyC(l, { op: "wireArea", deviceIds: l.devices.filter((d) => d.roomId === "r7").map((d) => d.id) }); expect(looseDevices(r.layout)).toEqual([]);
    const kinds = r.layout.circuits.filter((c) => c.custom && c.name !== "My office").map((c) => c.kind); expect(new Set(kinds).size).toBeGreaterThan(1);
  });
  it("a deleted device stays gone when a setting changes, and an added one stays", () => {
    let l = make(); const gone = l.devices.find((d) => d.kind === "duplex")!.id; l = applyC(l, { op: "deleteDevice", id: gone }).layout; l = applyC(l, { op: "addDevice", kind: "motor", at: { x: 70, y: 10 } }).layout; l = applyC(l, { op: "assume", patch: { recepsPerCircuit: 8 } }).layout;
    expect(l.devices.some((d) => d.id === gone)).toBe(false); expect(l.devices.some((d) => d.kind === "motor" && d.id.startsWith("m-"))).toBe(true); expect(looseDevices(l)).toEqual([]);
  });
  it("carries downstream load up to the service", () => {
    const l = make(), sc = serviceCalc(l), mdp = l.panels.find((p) => p.role === "main")!; expect(mdp.demandVA).toBeGreaterThan(l.panels.find((p) => p.name === "HP1")!.demandVA); expect(sc.serviceAmps).toBeGreaterThanOrEqual(sc.amps); expect(mdp.mainAmps).toBe(sc.serviceAmps);
    expect(quantities(l).find((q) => q.section === "Lighting")!.qty).toBeGreaterThan(0); expect(quantities(l).some((q) => q.section === "Wire" && q.label.startsWith("#12"))).toBe(true);
  });
  it("draws the one-line and a page for every panel", async () => {
    const l = make(); const svg = oneLineSvg(l, "Test"); for (const p of l.panels) expect(svg).toContain(`>${p.name}<`);
    expect((await PDFDocument.load(await commPdf(l, emptyLetterhead(), "Test"))).getPageCount()).toBeGreaterThanOrEqual(l.panels.length + 1);
  });
  it("gives every kind a drawn symbol", () => { for (const k of Object.values(KINDS)) expect(k.std.length).toBeGreaterThan(2); });
});

describe("commercial room reading", () => {
  it("splits rooms at their doors and names them", () => {
    const k = 9, w = 60 * k, h = 40 * k, data = new Uint8ClampedArray(w * h * 4).fill(255);
    const bar = (x0: number, y0: number, x1: number, y1: number) => { for (let y = Math.round(y0 * k); y < y1 * k; y++) for (let x = Math.round(x0 * k); x < x1 * k; x++) { const i = (y * w + x) * 4; data[i] = data[i + 1] = data[i + 2] = 0; } };
    bar(6, 6, 54, 6.5); bar(6, 33.5, 54, 34); bar(6, 6, 6.5, 34); bar(53.5, 6, 54, 34); bar(30, 6, 30.5, 14); bar(30, 17, 30.5, 34); // one wall with a 3 ft door
    for (let x = 0; x < w; x++) { const i = (Math.round(20 * k) * w + x) * 4; data[i] = data[i + 1] = data[i + 2] = 0; } // a gridline across everything
    const r = readCommRooms({ w, h, data }, [{ str: "OFFICE", x: 18 * k, y: 24 * k, w: 40, h: 9 }, { str: "101", x: 18 * k, y: 24 * k + 12, w: 20, h: 9 }, { str: "STORAGE", x: 42 * k, y: 24 * k, w: 50, h: 9 }], 1 / k);
    expect(r.rooms.map((x) => x.name).sort()).toEqual(["Office 101", "Storage"]); expect(r.rooms.every((x) => x.openings.some((o) => o.kind === "door" && o.width > 2 && o.width < 4))).toBe(true);
  });
});
