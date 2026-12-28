import { describe, expect, it } from "vitest";
import { defaultAssumptions, type Room } from "./types";
import { newLayout } from "./rules";
import { buildMessages, cleanOp, parseReply, previewOps, summarizeLayout, SYSTEM_PROMPT } from "./aiops";
import { applyToTakeoff, isResi, layoutToTakeoff, RESI_LAYERS } from "./takeoffmap";
import { layoutOutputs } from "./output";
import { quantity, summarize, type Takeoff } from "../takeoff";

const rect = (id: string, name: string, type: Room["type"], x: number, y: number, w: number, h: number, openings: Room["openings"] = [], extra: Partial<Room> = {}): Room => ({ id, name, type, poly: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }], openings, ...extra });
const rooms = (): Room[] => [
  rect("liv", "Living", "living", 0, 0, 20, 14, [{ edge: 0, offset: 8, width: 3, kind: "exterior" }, { edge: 2, offset: 2, width: 3, kind: "opening" }]),
  rect("kit", "Kitchen", "kitchen", 20, 0, 12, 12, [{ edge: 3, offset: 4, width: 6, kind: "opening" }, { edge: 1, offset: 4, width: 3, kind: "exterior" }], { counters: [{ edge: 0, from: 0, to: 12 }] }),
  rect("bed1", "Bed 1", "bedroom", 0, 18, 12, 12, [{ edge: 0, offset: 2, width: 3, kind: "door" }]),
  rect("bath", "Bath", "bath", 22, 22, 8, 8, [{ edge: 3, offset: 1, width: 3, kind: "door" }]),
  rect("util", "Utility", "utility", 32, 22, 8, 8, [{ edge: 0, offset: 1, width: 3, kind: "door" }]),
];
const L = () => newLayout(rooms(), defaultAssumptions());
const withGarage = () => newLayout([...rooms(), rect("gar", "Garage", "garage", 40, 0, 22, 22, [{ edge: 3, offset: 2, width: 3, kind: "door" }], { bays: 2 })], defaultAssumptions());

describe("parseReply", () => {
  it("reads plain JSON", () => { const r = parseReply('{"message":"ok","ops":[{"op":"setAssumption","key":"ev","value":true}]}'); expect(r.message).toBe("ok"); expect(r.ops).toEqual([{ op: "setAssumption", key: "ev", value: true }]); expect(r.dropped).toEqual([]); });
  it("reads JSON inside a code fence with chatter around it", () => {
    const r = parseReply('Sure!\n```json\n{"message":"Added.","ops":[{"op":"regenerate"}]}\n```\nAnything else?');
    expect(r.ops).toEqual([{ op: "regenerate" }]);
  });
  it("drops unknown operations and malformed ones, and says why", () => {
    const r = parseReply('{"message":"x","ops":[{"op":"dropDatabase"},{"op":"moveDevice","id":"a"},{"op":"deleteDevice","id":"a"},"junk",null]}');
    expect(r.ops).toEqual([{ op: "deleteDevice", id: "a" }]); expect(r.dropped.length).toBe(4);
  });
  it("a reply that is not JSON proposes nothing", () => { const r = parseReply("I think you need a bigger panel."); expect(r.ops).toEqual([]); expect(r.message).toMatch(/bigger panel/); expect(r.dropped.length).toBe(1); });
  it("caps the number of operations", () => { const ops = Array.from({ length: 80 }, () => ({ op: "regenerate" })); expect(parseReply(JSON.stringify({ message: "", ops })).ops.length).toBe(60); });
  it("cleanOp strips unknown fields", () => { const c = cleanOp({ op: "updateDevice", id: "a", patch: { kind: "switch", evil: 1 } }); expect(c).toEqual({ op: { op: "updateDevice", id: "a", patch: { kind: "switch" } } }); });
  it("an invalid value from the model is caught when applied, not just when parsed", () => {
    const r = parseReply('{"message":"","ops":[{"op":"setAssumption","key":"ceilingFt","value":500},{"op":"setAssumption","key":"loads.evil","value":1}]}');
    const p = previewOps(L(), r.ops); expect(p.errors.length).toBe(2); expect(p.applied).toBe(0);
  });
});

describe("prompt", () => {
  it("lists every operation and setting the validator accepts", () => { for (const k of ["addDevice", "tieIn", "setHomeRun", "ev", "loads.range", "generalAmps"]) expect(SYSTEM_PROMPT).toContain(k); });
  it("summary is compact and carries ids the model can use", () => {
    const s = summarizeLayout(L()); const j = JSON.stringify(s);
    expect(s.rooms.map((r) => r.id)).toContain("bed1"); expect(s.circuits.length).toBeGreaterThan(5); expect(j.length).toBeLessThan(40000);
    expect(s.devices.length).toBeLessThanOrEqual(260); expect(s.load.serviceAmps).toBeGreaterThan(0);
  });
  it("caps devices for a big house", () => { const l = L(); const big = { ...l, devices: Array.from({ length: 900 }, (_, i) => ({ ...l.devices[0], id: `d${i}` })) }; const s = summarizeLayout(big); expect(s.devices.length).toBe(260); expect(s.devicesTotal).toBe(900); });
  it("every message fits the provider's 20000 character cap even for a big house", () => {
    const l = L(); const big = { ...l, devices: Array.from({ length: 900 }, (_, i) => ({ ...l.devices[i % l.devices.length], id: `d${i}`, label: "Some long dedicated label" })) };
    for (const m of buildMessages(big, "x".repeat(5000))) expect(m.content.length).toBeLessThanOrEqual(20000);
  });
  it("history is trimmed and the user text is last", () => {
    const m = buildMessages(L(), "add an EV charger", Array.from({ length: 20 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: `m${i}` }) as const));
    expect(m[m.length - 1]).toEqual({ role: "user", content: "add an EV charger" }); expect(m.length).toBe(3 + 6 + 1); expect(m[0].role).toBe("system");
  });
});

describe("previewOps", () => {
  it("says what would change and does not touch the original", () => {
    const l = withGarage(), before = JSON.stringify(l);
    const p = previewOps(l, [{ op: "setAssumption", key: "ev", value: true }]);
    expect(p.summary.join(" ")).toMatch(/added/); expect(JSON.stringify(l)).toBe(before); expect(p.layout.circuits.length).toBe(l.circuits.length + 1);
  });
  it("an EV with no garage drawn asks where it goes instead of silently adding load", () => {
    const l = L(), p = previewOps(l, [{ op: "setAssumption", key: "ev", value: true }]);
    expect(p.layout.questions.some((q) => q.id === "ev-place")).toBe(true); expect(p.layout.circuits.length).toBe(l.circuits.length);
  });
  it("reports a service change", () => { const a = defaultAssumptions(); a.ev = true; a.loads.range = 30000; const l = newLayout(rooms(), a); const p = previewOps(l, [{ op: "setAssumption", key: "ev", value: false }]); expect(p.summary.join(" ")).toMatch(/demand|service/); });
});

describe("layoutToTakeoff", () => {
  const l = L(), FPU = 0.0625, t = layoutToTakeoff(l, 1, FPU);
  const take = (): Takeoff => ({ layers: t.layers, measurements: t.measurements, feetPerUnit: { 1: FPU } });
  it("device counts in the takeoff equal the layout's device list", () => {
    const rows = summarize(take()).filter((r) => r.layer === "Residential – Devices");
    expect(rows.reduce((s, r) => s + (r.qty ?? 0), 0)).toBe(l.devices.length);
  });
  it("wire footage in the takeoff matches the outputs for every cable type", () => {
    const o = layoutOutputs(l), rows = summarize(take()).filter((r) => r.layer === "Residential – Wire");
    for (const w of o.wire) { const r = rows.find((x) => x.label === w.spec)!; expect(Math.abs((r.qty ?? 0) - (w.planFt + w.allowanceFt + w.wasteFt))).toBeLessThanOrEqual(l.circuits.length + 2); }
  });
  it("breaker counts match the circuits", () => {
    const rows = summarize(take()).filter((r) => r.layer === "Residential – Panel" && /pole/.test(r.label));
    expect(rows.reduce((s, r) => s + (r.qty ?? 0), 0)).toBe(l.circuits.length);
  });
  it("the panel, meter, service cable and grounding go along with their quantities", () => {
    const rows = summarize(take()).filter((r) => r.layer === "Residential – Panel"), want = layoutOutputs(l).rows.filter((r) => r.section === "Panel");
    expect(want.length).toBeGreaterThan(4);
    for (const w of want) expect(rows.find((r) => r.label === w.label)?.qty, w.label).toBe(w.qty);
  });
  it("a fixed quantity overrides the measured one", () => expect(quantity({ id: "x", layerId: "l", kind: "length", page: 1, label: "w", pts: [{ x: 0, y: 0 }, { x: 1, y: 0 }], qty: 123 }, FPU)).toBe(123));
  it("every generated markup is tagged so a refresh replaces it", () => { expect(t.measurements.every(isResi)).toBe(true); expect(t.layers.every((x) => x.id.startsWith("resi-"))).toBe(true); });
  it("applyToTakeoff keeps other markups and replaces its own, keeping layer visibility", () => {
    const base: Takeoff = { layers: [{ id: "l1", name: "Mine", color: "#000", visible: true }], measurements: [{ id: "m1", layerId: "l1", kind: "count", page: 1, label: "Mine", pts: [{ x: 1, y: 1 }] }], feetPerUnit: { 1: FPU } };
    const once = applyToTakeoff(base, l, 1, FPU);
    const hidden = { ...once, layers: once.layers.map((x) => (x.id === RESI_LAYERS.devices ? { ...x, visible: false } : x)) };
    const twice = applyToTakeoff(hidden, l, 1, FPU);
    expect(twice.measurements.filter((m) => !isResi(m)).length).toBe(1); expect(twice.measurements.length).toBe(once.measurements.length);
    expect(twice.layers.find((x) => x.id === RESI_LAYERS.devices)!.visible).toBe(false); expect(twice.layers.filter((x) => x.id === "l1").length).toBe(1);
  });
  it("wire runs are traced across then down so their length is the counted length", () => {
    const run = t.measurements.find((m) => m.kind === "length" && m.qty == null)!;
    for (let i = 1; i < run.pts.length; i++) expect(run.pts[i].x === run.pts[i - 1].x || run.pts[i].y === run.pts[i - 1].y).toBe(true);
  });
});
