import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { along, check, cleanAssemblies, costOf, elevation, fmtIn, layoutOf, maxSpacingFt, nest, newAssembly, orderCsv, orderFor, partsOf, pipeLbFt, type StrutAssembly } from "./strut";
import { strutPdf } from "./strutpdf";
import { appendPdf } from "./pageops";
import { emptyLetterhead } from "./resi/directorypdf";
import { flattenPage } from "./flatten";
import type { Takeoff } from "./takeoff";

const A = (p: Partial<StrutAssembly> = {}): StrutAssembly => ({ ...newAssembly("a", "S1 Trapeze", p.kind ?? "trapeze"), ...p });
const T = (a: StrutAssembly[], n: Record<string, number>): Takeoff => ({ layers: [{ id: "l", name: "Strut supports", color: "#000", visible: true }], feetPerUnit: { 1: 0.1 }, strut: { assemblies: a },
  measurements: a.flatMap((x) => Array.from({ length: n[x.id] ?? 0 }, (_, i) => ({ id: `${x.id}${i}`, layerId: "l", kind: "count" as const, page: 1, label: x.name, pts: [{ x: 50 + i * 20, y: 100 }], strutId: x.id, symbol: { shape: "circle" as const, std: "strut", size: 20 }, rot: 90 }))) });

describe("strut layout", () => {
  it("cuts channel for four 2 inch EMT, centered between the rods", () => {
    const l = layoutOf(A()); // 4 x 2.197 + 3 x 1.5 = 13.288, plus 1.5 to each rod and 1.5 past it = 19.288
    expect(l.channelIn).toBe(20); expect(l.hold).toEqual([1.5, 18.5]); const at = l.tiers[0]!.at.map((c) => c.x);
    expect(at).toHaveLength(4); expect(at[0]! + at[3]!).toBeCloseTo(20, 6); expect(at[1]! - at[0]!).toBeCloseTo(3.697, 3); expect(at[0]! - 2.197 / 2 - l.hold[0]).toBeGreaterThanOrEqual(1.5);
  });
  it("sizes every level to the widest one", () => { const l = layoutOf(A({ tiers: [[{ type: "EMT", size: "1", qty: 2 }], [{ type: "RMC", size: "4", qty: 3 }]] })); expect(l.levels).toBe(2); expect(l.channelIn).toBe(Math.ceil(3 * 4.5 + 3 + 6)); expect(l.tiers[0]!.at[0]!.x + l.tiers[0]!.at[1]!.x).toBeCloseTo(l.channelIn, 6); });
});

describe("strut loads", () => {
  it("weighs conduit at or above the published full weights", () => { expect(pipeLbFt({ type: "EMT", size: "4" })).toBeGreaterThanOrEqual(13.64); expect(pipeLbFt({ type: "EMT", size: "1/2" })).toBeGreaterThanOrEqual(0.506); });
  it("splits a balanced load between the rods and picks the rod", () => {
    const c = check(A()), w = 4 * 10 * pipeLbFt({ type: "EMT", size: "2" }) + (1.85 * 20) / 12; expect(c.totalLb).toBeCloseTo(w, 6); expect(c.rodLb).toBeCloseTo(w / 2, 6); expect(c.rod).toBe("3/8"); expect(c.warnings).toEqual([]);
  });
  it("matches a hand check: one load at midspan is WL/4", () => {
    const c = check(A({ tiers: [[{ type: "RMC", size: "4", qty: 1 }]] })), span = 8.0 - 0 + 3 - 3, W = 10 * pipeLbFt({ type: "RMC", size: "4" }), L = layoutOf(A({ tiers: [[{ type: "RMC", size: "4", qty: 1 }]] })), s = L.hold[1] - L.hold[0], own = (1.85 * L.channelIn) / 12;
    void span; expect(c.channelPct).toBe(Math.round((100 * ((W * s) / 4 + (own * s) / 4 - ((own / L.channelIn) * (s / 2) ** 2) / 2)) / 4311));
  });
  it("puts more on the rod nearer the heavy conduit", () => { const c = check(A({ tiers: [[{ type: "RMC", size: "4", qty: 1 }, { type: "EMT", size: "1/2", qty: 4 }]] })); expect(c.rodLb).toBeGreaterThan(c.totalLb / 2); });
  it("warns on overloaded rod and channel, tight spacing and wide spacing", () => {
    const heavy = check(A({ rod: "3/8", tiers: [Array(1).fill({ type: "RMC", size: "4", qty: 6 })] })); expect(heavy.warnings.join()).toMatch(/rod is rated 610/); expect(heavy.warnings.join()).toMatch(/channel is overloaded/);
    expect(check(A({ rod: "auto", tiers: [[{ type: "RMC", size: "4", qty: 6 }]] })).rod).not.toBe("3/8");
    expect(check(A({ spacingFt: 12 })).warnings.join()).toMatch(/at least every 10 ft/); expect(check(A({ tiers: [[{ type: "PVC", size: "1", qty: 1 }]] })).warnings.join()).toMatch(/every 3 ft/); expect(check(A({ tiers: [[{ type: "RMC", size: "3", qty: 1 }]], spacingFt: 20 })).warnings.join()).toMatch(/threaded couplings/);
  });
  it("knows the longest code spacing", () => { expect(maxSpacingFt({ type: "EMT", size: "4" })).toBe(10); expect(maxSpacingFt({ type: "RMC", size: "1" })).toBe(12); expect(maxSpacingFt({ type: "IMC", size: "3" })).toBe(20); expect(maxSpacingFt({ type: "PVC", size: "2" })).toBe(5); expect(maxSpacingFt({ type: "PVC", size: "4" })).toBe(7); });
});

describe("strut parts", () => {
  it("lists hardware for a two-level trapeze", () => {
    const p = partsOf(A({ tiers: [[{ type: "EMT", size: "2", qty: 4 }], [{ type: "EMT", size: "2", qty: 4 }]] })), q = (n: RegExp) => p.parts.find((x) => n.test(x.name))?.qty;
    expect(q(/Strut clamp 2"/)).toBe(8); expect(q(/Hex nut/)).toBe(8); expect(q(/washer/)).toBe(8); expect(q(/Beam clamp/)).toBe(2); expect(q(/End cap/)).toBe(4);
    expect(p.cuts).toEqual([expect.objectContaining({ lenIn: 20, qty: 2 }), expect.objectContaining({ lenIn: 51.75, qty: 2 })]); // 36 + 12 + 1.625 + 2, up to the next quarter inch
  });
  it("couples rods past ten feet, and builds stands, racks and frames", () => {
    expect(partsOf(A({ heightIn: 130 })).parts.find((x) => /coupling/.test(x.name))?.qty).toBe(2); expect(partsOf(A({ kind: "wall" })).parts.find((x) => /Wall anchor/.test(x.name))?.qty).toBe(2);
    const f = partsOf(A({ kind: "frame", tiers: [], rails: 3 })); expect(f.cuts).toEqual([expect.objectContaining({ lenIn: 48, qty: 3 }), expect.objectContaining({ lenIn: 72, qty: 2 })]); expect(f.parts.find((x) => /Post base/.test(x.name))?.qty).toBe(2);
  });
  it("prices with starter figures until the person types their own", () => { const a = A(), c = costOf(a, 85); expect(c.total).toBeCloseTo(c.material + c.hours * 85, 2); expect(costOf({ ...a, material: 50, hours: 1 }, 85).total).toBe(135); });
  it("fits cuts to sticks with the saw cut", () => {
    const n = nest([{ lenIn: 20, qty: 6 }], 120); expect(n.sticks.map((s) => s.cuts.length)).toEqual([5, 1]); // six 20s need 120 plus five saw cuts
    expect(nest([{ lenIn: 60, qty: 2 }], 120).sticks).toHaveLength(2); expect(nest([{ lenIn: 130, qty: 1 }], 120).tooLong).toEqual([130]); expect(nest([{ lenIn: 120, qty: 1 }], 120).sticks).toHaveLength(1);
  });
  it("adds up only what is placed", () => {
    const o = orderFor(T([A(), A({ id: "b", name: "S2" })], { a: 6 })); expect(o.rows.map((r) => r.count)).toEqual([6, 0]); expect(o.stock.find((s) => /Strut/.test(s.what))!.sticks).toBe(2); expect(o.stock.find((s) => /rod/i.test(s.what))!.sticks).toBe(4); expect(o.parts.find((p) => /Hex nut/.test(p.name))!.qty).toBe(24);
    expect(orderFor(T([A({ heightIn: 130 })], { a: 1 })).stock.find((s) => /rod/i.test(s.what))!.tooLong).toEqual([]); expect(orderCsv(T([A()], { a: 6 }))).toMatch(/Hardware,"Hex nut 3\/8""",24/);
  });
});

describe("supports along a route", () => {
  const gaps = (n: { at: { x: number; y: number } }[]) => n.slice(1).map((s, i) => Math.hypot(s.at.x - n[i]!.at.x, s.at.y - n[i]!.at.y));
  it("starts within three feet of each end and never exceeds the spacing", () => { const s = along([{ x: 0, y: 0 }, { x: 100, y: 0 }], 10); expect(s[0]!.at.x).toBe(3); expect(s[s.length - 1]!.at.x).toBeCloseTo(97, 6); expect(Math.max(...gaps(s))).toBeLessThanOrEqual(10); expect(s).toHaveLength(11); });
  it("holds both sides of a turn, skips offsets, and handles short runs", () => {
    const s = along([{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 20 }], 10); expect(s.some((q) => q.at.x === 17 && q.deg === 0)).toBe(true); expect(s.some((q) => q.at.y === 3 && q.deg === 90)).toBe(true);
    expect(along([{ x: 0, y: 0 }, { x: 5, y: 0 }], 10)).toHaveLength(1); expect(along([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 1 }, { x: 20, y: 1 }], 10).every((q) => q.deg === 0)).toBe(true); expect(along([{ x: 1, y: 1 }], 10)).toEqual([]);
    const p = along([{ x: 0, y: 0 }, { x: 12, y: 0 }], 3); expect(Math.max(...gaps(p))).toBeLessThanOrEqual(3);
  });
});

describe("strut drawings and files", () => {
  it("draws every kind inside its frame", () => { for (const kind of ["trapeze", "wall", "floor", "frame"] as const) { const e = elevation(A({ kind, ...(kind === "frame" ? { tiers: [] } : {}) })); expect(e.w).toBeGreaterThan(0); for (const p of e.prims) if (p.t === "rect") { expect(p.y).toBeGreaterThanOrEqual(e.y0 - 0.01); expect(p.y + p.h).toBeLessThanOrEqual(e.y0 + e.h + 0.01); expect(p.x + p.w).toBeLessThanOrEqual(e.x0 + e.w); } } });
  it("makes the PDF and adds it after a print", async () => {
    const t = T([A(), A({ id: "b", name: "S2 “Wall”", kind: "wall" }), A({ id: "c", name: "S3", kind: "frame", tiers: [] })], { a: 9, b: 2, c: 1 }), b = await strutPdf(t, { letterhead: emptyLetterhead(), project: "Job" }), n = (await PDFDocument.load(b)).getPageCount(); expect(n).toBeGreaterThanOrEqual(3);
    const base = await PDFDocument.create(); base.addPage([200, 200]); expect((await PDFDocument.load(await appendPdf(await base.save(), b))).getPageCount()).toBe(n + 1); expect((await PDFDocument.load(await strutPdf({ ...t, measurements: [] }, { letterhead: emptyLetterhead(), project: "" }))).getPageCount()).toBe(1);
  });
  it("draws the placed symbol into an exported PDF", () => { expect(flattenPage(T([A()], { a: 1 }), 1).filter((o) => o.t === "poly" || o.t === "ellipse")).toHaveLength(3); });
  it("reads fractions and cleans a bad file", () => {
    expect([20, 0.8125, 3.5, 12.25].map(fmtIn)).toEqual(['20"', '13/16"', '3-1/2"', '12-1/4"']); expect(cleanAssemblies("x")).toEqual([]);
    const [c] = cleanAssemblies([{ id: "a", name: "S", kind: "bogus", spacingFt: 1e9, tiers: [[{ type: "EMT", size: "9", qty: 1 }, { type: "EMT", size: "1", qty: 1e6 }]] }, { id: 4 }]); expect(c).toMatchObject({ kind: "trapeze", spacingFt: 20, tiers: [[{ type: "EMT", size: "1", qty: 40 }]] }); expect(cleanAssemblies([A()])[0]).toEqual(A());
  });
});
