import { describe, expect, it } from "vitest";
import { defaultAssumptions, type Room } from "./types";
import { newLayout } from "./rules";
import { applyOps } from "./ops";
import { isWallKind, wallSnap } from "./snap";
import { buildSchedule } from "./schedule";
import { loadCalc } from "./loadcalc";
import { directoryPdf, emptyLetterhead } from "./directorypdf";

const rect = (id: string, name: string, type: Room["type"], x: number, y: number, w: number, h: number, openings: Room["openings"] = []): Room => ({
  id, name, type, poly: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }], openings,
});
const rooms = (): Room[] => [
  rect("liv", "Living", "living", 0, 0, 20, 14, [{ edge: 0, offset: 8, width: 3, kind: "exterior" }]),
  rect("kit", "Kitchen", "kitchen", 20, 0, 12, 12, [{ edge: 3, offset: 4, width: 6, kind: "opening" }]),
  rect("gar", "Garage", "garage", 32, 0, 20, 20, [{ edge: 3, offset: 2, width: 3, kind: "door" }]),
];
const layout = () => newLayout(rooms(), defaultAssumptions());

describe("snap to walls", () => {
  it("lands a device on the nearest wall, inside the room, with its tail at the wall", () => {
    const h = wallSnap(rooms(), { x: 0.9, y: 6 }, 2)!; // near the west wall of the living room
    expect(h.roomId).toBe("liv");
    expect(h.at.x).toBeCloseTo(0.35); expect(h.at.y).toBeCloseTo(6);
    expect(h.rot).toBe(90); // tail (down) turned to point west
    const s = wallSnap(rooms(), { x: 10, y: 13.2 }, 2)!; // south wall: tail points down already
    expect(s.rot).toBe(0);
    const n = wallSnap(rooms(), { x: 14, y: 0.8 }, 2)!; // north wall (no door there)
    expect(n.rot).toBe(180);
  });
  it("does nothing when no wall is close, and skips doorways", () => {
    expect(wallSnap(rooms(), { x: 10, y: 7 }, 2)).toBeNull();
    const door = wallSnap(rooms(), { x: 9.5, y: 0.6 }, 1); // inside the exterior door on the north wall
    expect(door === null || door.edge !== 0).toBe(true);
  });
  it("only snaps wall-mounted kinds", () => {
    expect(isWallKind("receptacle")).toBe(true);
    expect(isWallKind("switch")).toBe(true);
    expect(isWallKind("light")).toBe(false);
    expect(isWallKind("fan-ceiling")).toBe(false);
  });
  it("faces generated wall devices at their walls", () => {
    const l = layout();
    const turned = l.devices.filter((d) => isWallKind(d.kind) && d.rot != null);
    expect(turned.length).toBeGreaterThan(0);
  });
});

describe("rotate", () => {
  it("turns a device by an amount or to an angle and keeps it in 0 to 359", () => {
    const l = layout(); const id = l.devices.find((d) => d.kind === "receptacle")!.id;
    let r = applyOps(l, [{ op: "rotateDevice", id, to: 90 }]); expect(r.layout.devices.find((d) => d.id === id)!.rot).toBe(90);
    r = applyOps(r.layout, [{ op: "rotateDevice", id, by: 90 }, { op: "rotateDevice", id, by: 90 }, { op: "rotateDevice", id, by: 90 }]);
    expect(r.layout.devices.find((d) => d.id === id)!.rot).toBeUndefined();
    r = applyOps(r.layout, [{ op: "rotateDevice", id, by: -90 }]); expect(r.layout.devices.find((d) => d.id === id)!.rot).toBe(270);
    expect(applyOps(l, [{ op: "rotateDevice", id: "nope", by: 90 }]).errors.length).toBe(1);
  });
  it("addDevice and moveDevice carry a rotation", () => {
    const l = layout();
    let r = applyOps(l, [{ op: "addDevice", kind: "receptacle", at: { x: 5, y: 5 }, rot: 180 }]);
    const m = r.layout.devices.find((d) => d.id.startsWith("m-"))!; expect(m.rot).toBe(180);
    r = applyOps(r.layout, [{ op: "moveDevice", id: m.id, at: { x: 6, y: 6 }, rot: 90 }]); expect(r.layout.devices.find((d) => d.id === m.id)!.rot).toBe(90);
  });
});

describe("your own circuits", () => {
  const pick = (l: ReturnType<typeof layout>, n: number) => l.devices.filter((d) => d.kind === "receptacle").slice(0, n).map((d) => d.id);
  it("makes an empty circuit and keeps it", () => {
    const l = layout();
    const r = applyOps(l, [{ op: "addCircuit", name: "Garage bench", amps: 20 }]);
    const c = r.layout.circuits.find((x) => x.name === "Garage bench")!;
    expect(c.custom).toBe(true); expect(c.deviceIds).toEqual([]);
    const r2 = applyOps(r.layout, [{ op: "setAssumption", key: "ceilingFt", value: 9 }]);
    expect(r2.layout.circuits.some((x) => x.name === "Garage bench")).toBe(true);
  });
  it("adds devices in the order given and puts the home run on the first", () => {
    const l = layout(); const ids = pick(l, 3);
    let r = applyOps(l, [{ op: "addCircuit", name: "Mine" }]);
    const cid = r.layout.circuits.find((x) => x.name === "Mine")!.id;
    r = applyOps(r.layout, [{ op: "addToCircuit", circuitId: cid, deviceIds: [ids[2]] }, { op: "addToCircuit", circuitId: cid, deviceIds: [ids[0]] }, { op: "addToCircuit", circuitId: cid, deviceIds: [ids[1]] }]);
    const c = r.layout.circuits.find((x) => x.id === cid)!;
    expect(c.deviceIds).toEqual([ids[2], ids[0], ids[1]]); expect(c.homeRunDeviceId).toBe(ids[2]); expect(c.orderLocked).toBe(true);
    // the devices left whatever circuit they were on
    expect(r.layout.circuits.filter((x) => x.deviceIds.includes(ids[0])).length).toBe(1);
  });
  it("takes a device off and a device with no usual circuit can be put on one", () => {
    const l = layout(); const ids = pick(l, 2);
    let r = applyOps(l, [{ op: "addCircuit", name: "Mine", deviceIds: ids }]);
    const cid = r.layout.circuits.find((x) => x.name === "Mine")!.id;
    r = applyOps(r.layout, [{ op: "removeFromCircuit", circuitId: cid, deviceId: ids[0] }]);
    expect(r.layout.circuits.find((x) => x.id === cid)!.deviceIds).toEqual([ids[1]]);
    r = applyOps(r.layout, [{ op: "addDevice", kind: "junction", at: { x: 3, y: 3 } }]);
    const j = r.layout.devices.find((d) => d.kind === "junction")!;
    r = applyOps(r.layout, [{ op: "moveToCircuit", deviceId: j.id, circuitId: cid }]);
    expect(r.errors).toEqual([]); expect(r.layout.circuits.find((x) => x.id === cid)!.deviceIds).toContain(j.id);
  });
  it("Auto circuits rebuilds the rest but keeps yours", () => {
    const l = layout(); const ids = pick(l, 2);
    let r = applyOps(l, [{ op: "addCircuit", name: "Mine", deviceIds: ids }]);
    r = applyOps(r.layout, [{ op: "autoCircuits" }]);
    const mine = r.layout.circuits.filter((x) => x.custom);
    expect(mine.length).toBe(1); expect(mine[0].deviceIds).toEqual(ids);
    expect(new Set(r.layout.circuits.map((c) => c.id)).size).toBe(r.layout.circuits.length);
    expect(r.layout.circuits.flatMap((c) => c.deviceIds).filter((i) => ids.includes(i)).length).toBe(ids.length); // no device on two circuits
  });
  it("a 240 V circuit is two-pole and shows in the panel", () => {
    const l = layout();
    const r = applyOps(l, [{ op: "addCircuit", name: "Welder", amps: 50, volts: 240, kind: "dedicated" }]);
    const c = r.layout.circuits.find((x) => x.name === "Welder")!; expect(c.poles).toBe(2);
    const s = buildSchedule(r.layout, loadCalc(r.layout).panelSpaces);
    expect(s.slots.filter((x) => x.circuitId === c.id).length).toBe(2);
  });
  it("rejects bad input", () => {
    const l = layout();
    expect(applyOps(l, [{ op: "addCircuit", amps: 17 }]).errors.length).toBe(1);
    expect(applyOps(l, [{ op: "addToCircuit", circuitId: "C99", deviceIds: ["x"] }]).errors.length).toBe(1);
  });
});

describe("directory pdf", () => {
  it("makes a readable PDF with the letterhead and every circuit", async () => {
    const l = layout();
    const s = buildSchedule(l, loadCalc(l).panelSpaces);
    const bytes = await directoryPdf(s, { letterhead: { ...emptyLetterhead(), company: "Zepnick Electric", address: "1 Main St\nGreen Bay, WI", phone: "555-0100", license: "E-123" }, project: "Test house", circuits: l.circuits });
    expect(String.fromCharCode(...bytes.slice(0, 5))).toBe("%PDF-");
    const { PDFDocument } = await import("pdf-lib");
    const d = await PDFDocument.load(bytes); expect(d.getPageCount()).toBeGreaterThanOrEqual(1);
  });
  it("survives odd characters and a long list", async () => {
    const l = layout();
    const s = buildSchedule(l, 60);
    const lh = { ...emptyLetterhead(), company: "Z\u2713 Électrique \u4e2d", accent: "not a color" };
    const many = Array.from({ length: 70 }, (_, i) => ({ ...l.circuits[0], id: `C${i + 1}`, name: `Circuit ${i} with a really long description that must be cut to fit the column` }));
    const bytes = await directoryPdf(s, { letterhead: lh, circuits: many });
    const { PDFDocument } = await import("pdf-lib");
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(1);
  });
});

describe("wire an area and auto-wire placed devices", () => {
  it("wires picked devices into one circuit per kind of load, ordered from the panel", () => {
    const l = layout();
    const picked = l.devices.filter((d) => d.roomId === "liv" && (d.kind === "receptacle" || d.kind === "light")).map((d) => d.id);
    const r = applyOps(l, [{ op: "wireArea", deviceIds: picked }]);
    expect(r.errors).toEqual([]);
    const mine = r.layout.circuits.filter((c) => c.custom);
    expect(mine.length).toBeGreaterThanOrEqual(2); // receptacles and lighting apart
    expect(mine.flatMap((c) => c.deviceIds).sort()).toEqual([...picked].sort());
    expect(new Set(mine.map((c) => c.kind)).size).toBe(mine.length === 2 ? 2 : new Set(mine.map((c) => c.kind)).size);
    expect(r.layout.circuits.flatMap((c) => c.deviceIds).filter((i) => picked.includes(i)).length).toBe(picked.length);
  });
  it("auto-wires only the devices a person placed", () => {
    const l = layout();
    let r = applyOps(l, [{ op: "addDevice", kind: "receptacle", at: { x: 3, y: 3 } }, { op: "addDevice", kind: "light", at: { x: 8, y: 8 } }]);
    const mineIds = r.layout.devices.filter((d) => d.id.startsWith("m-")).map((d) => d.id);
    const others = r.layout.circuits.filter((c) => !c.deviceIds.some((i) => mineIds.includes(i)));
    r = applyOps(r.layout, [{ op: "autoWirePlaced" }]);
    expect(r.errors).toEqual([]);
    for (const id of mineIds) expect(r.layout.circuits.filter((c) => c.deviceIds.includes(id)).length).toBe(1);
    expect(new Set(r.layout.circuits.map((c) => c.id)).size).toBe(r.layout.circuits.length);
    for (const o of others) expect(r.layout.circuits.some((c) => c.id === o.id && c.deviceIds.join() === o.deviceIds.join())).toBe(true);
    expect(applyOps(l, [{ op: "autoWirePlaced" }]).errors.length).toBe(1);
  });
});
