import type { Assumptions, Circuit, CircuitKind, Device, DeviceKind, Layout, Pt, Room, RoomType } from "./types";
import { defaultAssumptions } from "./types";
import { roomFlags } from "./review";
import { GFCI_ROOMS, NO_AFCI, generateAll } from "./rules";
import { attachDevice, autoCircuits, categoryOf, chainOrder, maxDevices, nextCircuitId, panelPoint, reconcileCircuits, refreshCircuit } from "./circuits";
import { area, centroid } from "./geom";
import { EDITIONS } from "./editions";
import { normDeg, orientToWall } from "./snap";

/** Every change to a layout, by a click or by a prompt, is one of these. The AI can only produce these, and each is validated. */
export type Op =
  | { op: "addDevice"; kind: DeviceKind; at: Pt; roomId?: string; label?: string; amps?: number; volts?: 120 | 240; rot?: number }
  | { op: "moveDevice"; id: string; at: Pt; rot?: number }
  | { op: "rotateDevice"; id: string; by?: number; to?: number }
  | { op: "deleteDevice"; id: string }
  | { op: "updateDevice"; id: string; patch: { kind?: DeviceKind; label?: string; amps?: number; volts?: 120 | 240; gfci?: boolean; afci?: boolean } }
  | { op: "setAssumption"; key: string; value: string | number | boolean }
  | { op: "setRoomType"; roomId: string; type: RoomType }
  | { op: "addRoom"; room: Room }
  | { op: "updateRoom"; roomId: string; patch: Partial<Pick<Room, "name" | "type" | "poly" | "openings" | "counters" | "islandFt" | "bays" | "sleeping" | "unit" | "confirmed">> }
  | { op: "deleteRoom"; roomId: string }
  | { op: "regenerate" }
  | { op: "autoCircuits" }
  | { op: "moveToCircuit"; deviceId: string; circuitId: string | "new" }
  | { op: "setHomeRun"; circuitId: string; deviceId: string }
  | { op: "reorder"; circuitId: string; deviceIds: string[] }
  | { op: "tieIn"; circuitId: string; deviceId: string; after: string }
  | { op: "setCircuit"; circuitId: string; patch: { name?: string; amps?: number; kind?: CircuitKind; volts?: 120 | 240 } }
  | { op: "addCircuit"; name?: string; amps?: number; kind?: CircuitKind; volts?: 120 | 240; deviceIds?: string[] }
  | { op: "wireArea"; deviceIds: string[] }
  | { op: "autoWirePlaced" }
  | { op: "addToCircuit"; circuitId: string; deviceIds: string[] }
  | { op: "removeFromCircuit"; circuitId: string; deviceId: string }
  | { op: "deleteCircuit"; circuitId: string };

export const DEVICE_KINDS: DeviceKind[] = ["receptacle", "receptacle-gfci", "receptacle-240", "receptacle-weatherproof", "receptacle-dedicated", "switch", "switch-3way", "switch-dimmer", "light", "light-recessed", "light-exterior", "fan-exhaust", "fan-ceiling", "smoke", "smoke-co", "co", "panel", "disconnect", "junction", "data", "tv", "thermostat", "doorbell"];
export const CIRCUIT_KINDS: CircuitKind[] = ["general", "lighting", "sabc", "bath", "laundry", "garage", "outdoor", "dedicated"];
export const ROOM_TYPES: RoomType[] = ["bedroom", "living", "family", "dining", "kitchen", "bath", "halfbath", "laundry", "hall", "foyer", "closet", "garage", "basement", "utility", "office", "porch", "stairs", "other"];

type Rule = { t: "enum"; v: string[] } | { t: "bool" } | { t: "num"; min: number; max: number } | { t: "room" };
const ASSUMPTION_KEYS: Record<string, Rule> = {
  nec: { t: "enum", v: [...EDITIONS] }, acGfci: { t: "bool" }, panelRoomId: { t: "room" },
  range: { t: "enum", v: ["electric", "gas", "none"] }, dryer: { t: "enum", v: ["electric", "gas", "none"] }, waterHeater: { t: "enum", v: ["electric", "gas", "heat-pump"] },
  "hvac.condenser": { t: "bool" }, "hvac.furnace": { t: "bool" }, "hvac.heatPumpOrElectricHeat": { t: "bool" },
  ev: { t: "bool" }, dishwasher: { t: "bool" }, disposal: { t: "bool" }, microwave: { t: "bool" }, sumpPump: { t: "bool" }, recessedKitchen: { t: "bool" }, canLights: { t: "bool" }, allCans: { t: "bool" }, ceilingFans: { t: "bool" }, bedroomFans: { t: "bool" }, lowVoltage: { t: "bool" },
  ceilingFt: { t: "num", min: 7, max: 20 }, receptacleGapFt: { t: "num", min: 4, max: 12 }, "outdoorReceptacles.front": { t: "bool" }, "outdoorReceptacles.rear": { t: "bool" },
  lightingPerCircuit: { t: "num", min: 4, max: 20 }, lightingBedroomsSeparate: { t: "bool" }, onlyCheckedRooms: { t: "bool" },
  generalAmps: { t: "enum", v: ["15", "20"] }, wire: { t: "enum", v: ["nm", "mc"] }, wasteFraction: { t: "num", min: 0, max: 0.5 },
  outsideAreaFactor: { t: "num", min: 1, max: 1.3 }, dropAllowanceFt: { t: "num", min: 0, max: 20 }, evAmps: { t: "num", min: 30, max: 100 },
  "loads.range": { t: "num", min: 0, max: 30000 }, "loads.dryer": { t: "num", min: 0, max: 10000 }, "loads.waterHeater": { t: "num", min: 0, max: 12000 },
  "loads.dishwasher": { t: "num", min: 0, max: 3000 }, "loads.disposal": { t: "num", min: 0, max: 3000 }, "loads.microwave": { t: "num", min: 0, max: 3000 },
  "loads.furnaceFan": { t: "num", min: 0, max: 3000 }, "loads.acVA": { t: "num", min: 0, max: 20000 }, "loads.heatKw": { t: "num", min: 0, max: 40 }, "loads.sump": { t: "num", min: 0, max: 3000 },
};
export const ASSUMPTION_PATHS = Object.keys(ASSUMPTION_KEYS);

export function setAssumption(a: Assumptions, key: string, value: unknown, rooms: Room[]): { a: Assumptions; error?: string } {
  const rule = ASSUMPTION_KEYS[key];
  if (!rule) return { a, error: `Unknown setting "${key}".` };
  let v: unknown = value;
  if (rule.t === "bool") { if (typeof v === "string") v = v === "true"; if (typeof v !== "boolean") return { a, error: `${key} must be true or false.` }; }
  else if (rule.t === "num") { const n = Number(v); if (!Number.isFinite(n) || n < rule.min || n > rule.max) return { a, error: `${key} must be between ${rule.min} and ${rule.max}.` }; v = n; }
  else if (rule.t === "enum") { const s = String(v); if (!rule.v.includes(s)) return { a, error: `${key} must be one of ${rule.v.join(", ")}.` }; v = key === "generalAmps" ? Number(s) : s; }
  else if (rule.t === "room") { if (v === "" || v == null) v = undefined; else if (!rooms.some((r) => r.id === v)) return { a, error: `No room with id "${String(v)}".` }; }
  const out = JSON.parse(JSON.stringify(a)) as Record<string, any>;
  const parts = key.split("."); let o = out;
  for (const p of parts.slice(0, -1)) o = o[p];
  o[parts[parts.length - 1]] = v;
  return { a: out as unknown as Assumptions };
}

const inPoly = (p: Pt, poly: Pt[]) => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++)
    if ((poly[i].y > p.y) !== (poly[j].y > p.y) && p.x < ((poly[j].x - poly[i].x) * (p.y - poly[i].y)) / (poly[j].y - poly[i].y) + poly[i].x) c = !c;
  return c;
};
export function roomAt(rooms: Room[], p: Pt): Room | undefined {
  const inside = rooms.filter((r) => inPoly(p, r.poly)).sort((a, b) => area(a.poly) - area(b.poly))[0];
  if (inside) return inside;
  let best: Room | undefined, bd = Infinity;
  for (const r of rooms) { const c = centroid(r.poly); const d = Math.hypot(c.x - p.x, c.y - p.y); if (d < bd) { bd = d; best = r; } }
  return best;
}

const flagsFor = (kind: DeviceKind, room?: Room): Pick<Device, "gfci" | "afci"> => {
  const t = room?.type;
  const gfci = kind === "receptacle-weatherproof" || kind === "receptacle-gfci" || ((kind === "receptacle") && !!t && GFCI_ROOMS.includes(t));
  const afci = (kind.startsWith("receptacle") || kind.startsWith("light") || kind.startsWith("switch")) && kind !== "receptacle-weatherproof" && !(t && NO_AFCI.includes(t));
  return { gfci: gfci || undefined, afci: afci || undefined };
};

const manualId = (devs: Device[]) => `m-${Math.max(0, ...devs.map((d) => (d.id.startsWith("m-") ? Number(d.id.slice(2)) || 0 : 0))) + 1}`;

/** Rebuild the generated devices from the rules, keeping what a person added or edited and honouring what they deleted. */
export function regenerate(l: Layout): Layout {
  const g = generateAll(l.rooms, l.assumptions);
  const suppressed = new Set(l.suppressed);
  const mine = l.devices.filter((d) => d.id.startsWith("m-") || d.edited);
  const mineIds = new Set(mine.map((d) => d.id));
  const roomIds = new Set(l.rooms.map((r) => r.id));
  const held = l.assumptions.onlyCheckedRooms === false ? new Set<string>() : new Set(l.rooms.filter((r) => !r.confirmed && roomFlags(r, l.rooms).length).map((r) => r.id));
  const fresh = g.devices.filter((d) => !suppressed.has(d.id) && !mineIds.has(d.id) && !held.has(d.roomId)).map((d) => { const rot = orientToWall(l.rooms, d); return rot ? { ...d, rot } : d; });
  const devices = [...fresh, ...mine].filter((d) => roomIds.has(d.roomId));
  const assumptions = { ...l.assumptions, kitchenCountersAssumed: g.assumptions.kitchenCountersAssumed };
  const circuits = l.circuits.map((c) => (c.kind === "general" ? { ...c, amps: assumptions.generalAmps } : c));
  const notes = held.size ? [...g.notes, `${held.size} room${held.size > 1 ? "s" : ""} with a warning (${l.rooms.filter((r) => held.has(r.id)).map((r) => r.name).join(", ")}) got no devices. Check or confirm them, then rebuild.`] : g.notes;
  return attachAll({ ...l, devices, assumptions, questions: g.questions, notes, circuits: reconcileCircuits({ ...l, devices, assumptions, circuits }) });
}

export function unassigned(l: Pick<Layout, "devices" | "rooms" | "assumptions" | "circuits">): Device[] {
  const on = new Set(l.circuits.flatMap((c) => c.deviceIds));
  return l.devices.filter((d) => !on.has(d.id) && categoryOf(d, l.rooms, l.assumptions));
}
export function attachAll(l: Layout): Layout {
  let cur = l;
  for (const d of unassigned(l)) cur = { ...cur, circuits: attachDevice(cur, d.id) };
  return cur;
}

const refreshAll = (l: Layout): Layout => ({ ...l, circuits: l.circuits.map((c) => refreshCircuit(c, l)) });

export type ApplyResult = { layout: Layout; errors: string[]; applied: number };

export function applyOps(start: Layout, ops: Op[]): ApplyResult {
  let l: Layout = start;
  const errors: string[] = [];
  let applied = 0, regen = false, reauto = false;
  const dev = (id: string) => l.devices.find((d) => d.id === id);
  const circ = (id: string) => l.circuits.find((c) => c.id === id);
  const setC = (id: string, f: (c: Circuit) => Circuit) => { l = { ...l, circuits: l.circuits.map((c) => (c.id === id ? refreshCircuit(f(c), l) : c)) }; };
  for (const o of ops) {
    const fail = (m: string) => errors.push(`${o.op}: ${m}`);
    switch (o.op) {
      case "addDevice": {
        if (!DEVICE_KINDS.includes(o.kind)) { fail(`unknown device kind "${o.kind}".`); break; }
        if (!o.at || !Number.isFinite(o.at.x) || !Number.isFinite(o.at.y)) { fail("needs a position."); break; }
        const room = (o.roomId && l.rooms.find((r) => r.id === o.roomId)) || roomAt(l.rooms, o.at);
        if (!room) { fail("there are no rooms yet, so there is nowhere to add it."); break; }
        const d: Device = { id: manualId(l.devices), kind: o.kind, at: o.at, roomId: room.id, label: o.label, reason: "Added by you.", cite: "", amps: o.amps, volts: o.volts, ...flagsFor(o.kind, room), ...(o.rot != null && Number.isFinite(o.rot) ? { rot: normDeg(o.rot) } : {}), edited: true };
        l = { ...l, devices: [...l.devices, d] }; l = { ...l, circuits: attachDevice(l, d.id) }; applied++; break;
      }
      case "moveDevice": {
        const d = dev(o.id); if (!d) { fail(`no device ${o.id}.`); break; }
        const room = roomAt(l.rooms, o.at) ?? l.rooms.find((r) => r.id === d.roomId);
        l = { ...l, devices: l.devices.map((x) => (x.id === o.id ? { ...x, at: o.at, roomId: room?.id ?? x.roomId, ...(o.rot != null && Number.isFinite(o.rot) ? { rot: normDeg(o.rot) } : {}), edited: true } : x)) };
        l = refreshAll(l); applied++; break;
      }
      case "rotateDevice": {
        const d = dev(o.id); if (!d) { fail(`no device ${o.id}.`); break; }
        const next = o.to != null ? o.to : (d.rot ?? 0) + (o.by ?? 90);
        if (!Number.isFinite(next)) { fail("needs an angle."); break; }
        l = { ...l, devices: l.devices.map((x) => (x.id === o.id ? { ...x, rot: normDeg(next) || undefined, edited: true } : x)) }; applied++; break;
      }
      case "deleteDevice": {
        const d = dev(o.id); if (!d) { fail(`no device ${o.id}.`); break; }
        l = { ...l, devices: l.devices.filter((x) => x.id !== o.id), suppressed: o.id.startsWith("m-") ? l.suppressed : [...new Set([...l.suppressed, o.id])] };
        l = { ...l, circuits: reconcileCircuits(l) }; applied++; break;
      }
      case "updateDevice": {
        const d = dev(o.id); if (!d) { fail(`no device ${o.id}.`); break; }
        if (o.patch.kind && !DEVICE_KINDS.includes(o.patch.kind)) { fail(`unknown device kind "${o.patch.kind}".`); break; }
        const room = l.rooms.find((r) => r.id === d.roomId);
        const kindChanged = o.patch.kind && o.patch.kind !== d.kind;
        const nd: Device = { ...d, ...o.patch, ...(kindChanged ? flagsFor(o.patch.kind!, room) : {}), edited: true };
        l = { ...l, devices: l.devices.map((x) => (x.id === o.id ? nd : x)) };
        if (kindChanged) l = { ...l, circuits: l.circuits.map((c) => ({ ...c, deviceIds: c.deviceIds.filter((i) => i !== o.id) })) };
        l = { ...l, circuits: reconcileCircuits(l) }; l = attachAll(l); applied++; break;
      }
      case "setAssumption": {
        const r = setAssumption(l.assumptions, o.key, o.value, l.rooms);
        if (r.error) { fail(r.error); break; }
        l = { ...l, assumptions: r.a }; regen = true; applied++; break;
      }
      case "setRoomType": {
        if (!ROOM_TYPES.includes(o.type)) { fail(`unknown room type "${o.type}".`); break; }
        if (!l.rooms.some((r) => r.id === o.roomId)) { fail(`no room ${o.roomId}.`); break; }
        l = { ...l, rooms: l.rooms.map((r) => (r.id === o.roomId ? { ...r, type: o.type, sleeping: o.type === "bedroom" ? true : r.sleeping } : r)) }; regen = true; applied++; break;
      }
      case "addRoom": {
        if (!o.room?.id || !Array.isArray(o.room.poly) || o.room.poly.length < 3) { fail("needs an id and at least 3 corners."); break; }
        if (l.rooms.some((r) => r.id === o.room.id)) { fail(`room ${o.room.id} already exists.`); break; }
        l = { ...l, rooms: [...l.rooms, { ...o.room, openings: o.room.openings ?? [] }] }; regen = true; applied++; break;
      }
      case "updateRoom": {
        if (!l.rooms.some((r) => r.id === o.roomId)) { fail(`no room ${o.roomId}.`); break; }
        if (o.patch.type && !ROOM_TYPES.includes(o.patch.type)) { fail(`unknown room type "${o.patch.type}".`); break; }
        l = { ...l, rooms: l.rooms.map((r) => (r.id === o.roomId ? { ...r, ...o.patch } : r)) }; regen = Object.keys(o.patch).some((k) => k !== "confirmed"); applied++;
        if (o.patch.unit !== undefined) reauto = true; // a room moved to another unit is fed from that unit's panel
        break;
      }
      case "deleteRoom": {
        if (!l.rooms.some((r) => r.id === o.roomId)) { fail(`no room ${o.roomId}.`); break; }
        l = { ...l, rooms: l.rooms.filter((r) => r.id !== o.roomId), devices: l.devices.filter((d) => d.roomId !== o.roomId) }; regen = true; applied++; break;
      }
      case "regenerate": regen = true; applied++; break;
      case "autoCircuits": reauto = true; applied++; break;
      case "moveToCircuit": {
        const d = dev(o.deviceId); if (!d) { fail(`no device ${o.deviceId}.`); break; }
        const cat = categoryOf(d, l.rooms, l.assumptions);
        if (!cat && o.circuitId !== "new" && !circ(o.circuitId)) { fail("that device has no branch circuit."); break; }
        const from = l.circuits.map((c) => ({ ...c, deviceIds: c.deviceIds.filter((i) => i !== o.deviceId) }));
        if (o.circuitId === "new") {
          const id = nextCircuitId(from);
          const c0 = cat ?? { name: "Circuit", kind: "general" as CircuitKind, amps: 20, volts: 120 as const };
          const nc: Circuit = { id, name: c0.name, kind: c0.kind, amps: c0.amps, volts: c0.volts, poles: c0.volts === 240 ? 2 : 1, wire: "", protection: "Standard", deviceIds: [o.deviceId], ...(cat ? {} : { custom: true }) };
          l = { ...l, circuits: reconcileCircuits({ ...l, circuits: [...from, nc] }) };
        } else {
          const to = from.find((c) => c.id === o.circuitId); if (!to) { fail(`no circuit ${o.circuitId}.`); break; }
          l = { ...l, circuits: reconcileCircuits({ ...l, circuits: from.map((c) => (c.id === o.circuitId ? { ...c, deviceIds: [...c.deviceIds, o.deviceId] } : c)) }) };
        }
        applied++; break;
      }
      case "setHomeRun": {
        const c = circ(o.circuitId); if (!c) { fail(`no circuit ${o.circuitId}.`); break; }
        if (!c.deviceIds.includes(o.deviceId)) { fail("that device is not on this circuit."); break; }
        setC(o.circuitId, (x) => ({ ...x, homeRunDeviceId: o.deviceId })); applied++; break;
      }
      case "reorder": {
        const c = circ(o.circuitId); if (!c) { fail(`no circuit ${o.circuitId}.`); break; }
        const same = o.deviceIds.length === c.deviceIds.length && o.deviceIds.every((i) => c.deviceIds.includes(i)) && new Set(o.deviceIds).size === o.deviceIds.length;
        if (!same) { fail("the new order must list exactly the devices on the circuit."); break; }
        setC(o.circuitId, (x) => ({ ...x, deviceIds: o.deviceIds, orderLocked: true, homeRunDeviceId: o.deviceIds[0] })); applied++; break;
      }
      case "tieIn": {
        const c = circ(o.circuitId); if (!c) { fail(`no circuit ${o.circuitId}.`); break; }
        if (!c.deviceIds.includes(o.deviceId) || !c.deviceIds.includes(o.after) || o.deviceId === o.after) { fail("both devices must be different devices on this circuit."); break; }
        const rest = c.deviceIds.filter((i) => i !== o.deviceId); const at = rest.indexOf(o.after);
        const order = [...rest.slice(0, at + 1), o.deviceId, ...rest.slice(at + 1)];
        setC(o.circuitId, (x) => ({ ...x, deviceIds: order, orderLocked: true })); applied++; break;
      }
      case "setCircuit": {
        const c = circ(o.circuitId); if (!c) { fail(`no circuit ${o.circuitId}.`); break; }
        if (o.patch.amps != null && ![15, 20, 30, 40, 50, 60].includes(o.patch.amps)) { fail("amps must be 15, 20, 30, 40, 50 or 60."); break; }
        if (o.patch.kind != null && !CIRCUIT_KINDS.includes(o.patch.kind)) { fail(`unknown circuit type "${o.patch.kind}".`); break; }
        if (o.patch.volts != null && o.patch.volts !== 120 && o.patch.volts !== 240) { fail("volts must be 120 or 240."); break; }
        setC(o.circuitId, (x) => ({ ...x, ...(o.patch.name != null ? { name: String(o.patch.name).slice(0, 60), nameEdited: true } : {}), ...(o.patch.amps != null ? { amps: o.patch.amps } : {}),
          ...(o.patch.kind != null ? { kind: o.patch.kind, custom: true } : {}), ...(o.patch.volts != null ? { volts: o.patch.volts, poles: o.patch.volts === 240 ? 2 as const : 1 as const } : {}) })); applied++; break;
      }
      case "addCircuit": {
        const amps = o.amps ?? 20, volts = o.volts ?? 120, kind = o.kind ?? (volts === 240 ? "dedicated" : "general");
        if (![15, 20, 30, 40, 50, 60].includes(amps)) { fail("amps must be 15, 20, 30, 40, 50 or 60."); break; }
        if (!CIRCUIT_KINDS.includes(kind)) { fail(`unknown circuit type "${kind}".`); break; }
        if (volts !== 120 && volts !== 240) { fail("volts must be 120 or 240."); break; }
        const ids = (o.deviceIds ?? []).filter((i) => dev(i));
        const id = nextCircuitId(l.circuits);
        const from = l.circuits.map((c) => ({ ...c, deviceIds: c.deviceIds.filter((i) => !ids.includes(i)) }));
        const rn = [...new Set(ids.map((i) => l.rooms.find((r) => r.id === dev(i)?.roomId)?.name).filter(Boolean))] as string[];
        const base = kind === "lighting" ? "Lighting" : kind === "dedicated" ? "Dedicated" : kind === "general" ? "Receptacles" : kind === "sabc" ? "Small appliance" : kind === "bath" ? "Bath" : kind === "laundry" ? "Laundry" : kind === "garage" ? "Garage" : "Outdoor";
        const nc: Circuit = { id, name: (o.name?.trim() || (rn.length ? `${base}: ${rn.slice(0, 2).join(", ")}${rn.length > 2 ? ` +${rn.length - 2}` : ""}` : `${base} ${id.slice(1)}`)).slice(0, 60), nameEdited: !!o.name?.trim(), kind, amps, volts, poles: volts === 240 ? 2 : 1, wire: "", protection: "Standard",
          deviceIds: ids, homeRunDeviceId: ids[0], orderLocked: true, custom: true };
        l = { ...l, circuits: reconcileCircuits({ ...l, circuits: [...from, nc] }) }; applied++; break;
      }
      case "wireArea": {
        // Devices picked by an area: one circuit per kind of load (receptacles, lighting, each dedicated load), cable running nearest to nearest from the panel.
        const picked = [...new Set(o.deviceIds)].map(dev).filter((d): d is Device => !!d && categoryOf(d, l.rooms, l.assumptions) !== null); // TV, data and thermostats have no branch circuit
        if (!picked.length) { fail("no devices to wire."); break; }
        const groups = new Map<string, { cat: ReturnType<typeof categoryOf>; ids: string[] }>();
        for (const d of picked) { const cat = categoryOf(d, l.rooms, l.assumptions); const key = !cat ? "other" : cat.kind === "dedicated" ? `ded:${d.id}` : `${cat.kind}:${cat.volts}`; const g = groups.get(key) ?? { cat, ids: [] }; g.ids.push(d.id); groups.set(key, g); }
        const devs = new Map(l.devices.map((d) => [d.id, d]));
        let made = 0;
        for (const { cat, ids } of groups.values()) {
          const ordered = chainOrder(ids, devs, panelPoint(l));
          const kind = cat?.kind ?? "general", volts = cat?.volts ?? 120, amps = cat?.amps ?? 20;
          const cap = kind === "dedicated" ? ordered.length : maxDevices({ kind, amps }, l.assumptions);
          for (let i = 0; i < ordered.length; i += cap) {
            const chunk = ordered.slice(i, i + cap), id = nextCircuitId(l.circuits);
            const from = l.circuits.map((c) => ({ ...c, deviceIds: c.deviceIds.filter((x) => !chunk.includes(x)) }));
            const rn = [...new Set(chunk.map((x) => l.rooms.find((r) => r.id === devs.get(x)?.roomId)?.name).filter(Boolean))] as string[];
            const base = cat?.name ?? "Circuit";
            const nc: Circuit = { id, name: `${base}: ${rn.slice(0, 2).join(", ")}${rn.length > 2 ? ` +${rn.length - 2}` : ""}`.slice(0, 60), kind, amps, volts, poles: volts === 240 ? 2 : 1, wire: "", protection: "Standard", deviceIds: chunk, homeRunDeviceId: chunk[0], orderLocked: true, custom: true };
            l = { ...l, circuits: reconcileCircuits({ ...l, circuits: [...from, nc] }) }; made++;
          }
        }
        applied++; break;
      }
      case "autoWirePlaced": {
        // The devices a person placed (not the ones the rules made) are taken off their circuits and circuited again on their own, as the rules would.
        const mine = l.devices.filter((d) => d.id.startsWith("m-"));
        if (!mine.length) { fail("you have not placed any devices."); break; }
        const ids = new Set(mine.map((d) => d.id));
        const kept = l.circuits.map((c) => ({ ...c, deviceIds: c.deviceIds.filter((i) => !ids.has(i)) }));
        const fresh = autoCircuits({ ...l, devices: mine }).map((c, i) => ({ ...c, id: `C${Math.max(0, ...kept.map((k) => Number(k.id.slice(1)) || 0)) + i + 1}` }));
        l = { ...l, circuits: reconcileCircuits({ ...l, circuits: [...kept, ...fresh] }) }; applied++; break;
      }
      case "addToCircuit": {
        const c = circ(o.circuitId); if (!c) { fail(`no circuit ${o.circuitId}.`); break; }
        const ids = o.deviceIds.filter((i, k) => dev(i) && o.deviceIds.indexOf(i) === k);
        if (!ids.length) { fail("no such devices."); break; }
        const from = l.circuits.map((x) => ({ ...x, deviceIds: x.id === o.circuitId ? x.deviceIds : x.deviceIds.filter((i) => !ids.includes(i)) }));
        l = { ...l, circuits: reconcileCircuits({ ...l, circuits: from.map((x) => {
          if (x.id !== o.circuitId) return x;
          const rest = x.deviceIds.filter((i) => !ids.includes(i));
          return { ...x, deviceIds: [...rest, ...ids], orderLocked: true, custom: true, homeRunDeviceId: x.homeRunDeviceId && rest.includes(x.homeRunDeviceId) ? x.homeRunDeviceId : (rest[0] ?? ids[0]) };
        }) }) }; applied++; break;
      }
      case "removeFromCircuit": {
        const c = circ(o.circuitId); if (!c) { fail(`no circuit ${o.circuitId}.`); break; }
        if (!c.deviceIds.includes(o.deviceId)) { fail("that device is not on this circuit."); break; }
        l = { ...l, circuits: reconcileCircuits({ ...l, circuits: l.circuits.map((x) => (x.id === o.circuitId ? { ...x, deviceIds: x.deviceIds.filter((i) => i !== o.deviceId), homeRunDeviceId: x.homeRunDeviceId === o.deviceId ? undefined : x.homeRunDeviceId } : x)) }) }; applied++; break;
      }
      case "deleteCircuit": {
        if (!circ(o.circuitId)) { fail(`no circuit ${o.circuitId}.`); break; }
        l = { ...l, circuits: l.circuits.filter((c) => c.id !== o.circuitId) }; applied++; break;
      }
      default: errors.push(`Unknown operation "${(o as { op?: string }).op}".`);
    }
  }
  if (regen) l = regenerate(l);
  if (reauto) {
    const keep = l.circuits.filter((c) => c.custom && c.deviceIds.length);
    const taken = new Set(keep.flatMap((c) => c.deviceIds));
    const auto = autoCircuits({ ...l, devices: l.devices.filter((d) => !taken.has(d.id)) });
    l = { ...l, circuits: [...auto, ...keep.map((c, i) => ({ ...c, id: `C${auto.length + i + 1}` }))] };
  }
  l = attachAll(l);
  l = { ...l, circuits: reconcileCircuits(l) };
  return { layout: l, errors, applied };
}

export { defaultAssumptions };
