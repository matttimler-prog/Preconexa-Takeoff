import type { Assumptions, Circuit, CircuitKind, Device, Layout, Protection, Pt, Room } from "./types";
import { centroid } from "./geom";
import { unitOfRoom, unitsOf } from "./units";
import { isLowerLevel } from "./types";
import { editionOf, needsGfci, rulesFor } from "./editions";

/** Branch circuit rules of thumb. Paraphrased and editable; verify against the adopted code edition and the AHJ. */
export const manhattan = (a: Pt, b: Pt) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

export const panelOf = (l: Pick<Layout, "devices">): Device | undefined => l.devices.find((d) => d.kind === "panel");
/** Where cable starts. On a plan with dwelling units, a circuit starts at the panel of the unit its devices are in. */
export const panelPoint = (l: Pick<Layout, "devices" | "rooms">, unit?: number): Pt => {
  if (unit) {
    const rooms = new Map(l.rooms.map((r) => [r.id, r]));
    const p = l.devices.find((d) => d.kind === "panel" && rooms.has(d.roomId) && unitOfRoom(rooms.get(d.roomId)!, l.rooms) === unit);
    if (p) return p.at;
    const r = l.rooms.find((x) => unitOfRoom(x, l.rooms) === unit); if (r) return centroid(r.poly);
  }
  return panelOf(l)?.at ?? (l.rooms[0] ? centroid(l.rooms[0].poly) : { x: 0, y: 0 });
};
/** The dwelling unit a circuit serves: its own mark, or the unit of its first device's room. 0 on a single dwelling. */
export function circuitUnit(c: Pick<Circuit, "deviceIds" | "unit">, l: Pick<Layout, "devices" | "rooms">): number {
  if (!unitsOf(l.rooms).length) return 0;
  if (c.unit) return c.unit;
  const d = l.devices.find((x) => x.id === c.deviceIds[0]); const r = d && l.rooms.find((x) => x.id === d.roomId);
  return r ? unitOfRoom(r, l.rooms) : 0;
}

const AWG = (amps: number) => (amps <= 15 ? 14 : amps <= 20 ? 12 : amps <= 30 ? 10 : amps <= 40 ? 8 : 6);
export function wireFor(amps: number, volts: 120 | 240, neutral: boolean, method: "nm" | "mc"): string {
  const n = volts === 240 && !neutral ? 2 : volts === 240 ? 3 : 2;
  return `${AWG(amps)}/${n} ${method === "nm" ? "NM-B" : "MC"}`;
}

type Cat = { kind: CircuitKind; key: string; amps: number; volts: 120 | 240; neutral?: boolean; name: string };
const DEDICATED: Record<string, { amps: (a: Assumptions) => number; volts: 120 | 240; neutral?: boolean; name: string }> = {
  Range: { amps: () => 50, volts: 240, neutral: true, name: "Range" },
  Dryer: { amps: () => 30, volts: 240, neutral: true, name: "Dryer" },
  "Water htr": { amps: () => 30, volts: 240, name: "Water heater" },
  EV: { amps: (a) => a.evAmps, volts: 240, name: "EV charger" },
  "A/C disc.": { amps: () => 30, volts: 240, name: "A/C condenser" },
  Dishwasher: { amps: () => 20, volts: 120, name: "Dishwasher" },
  Disposal: { amps: () => 20, volts: 120, name: "Disposal" },
  Microwave: { amps: () => 20, volts: 120, name: "Microwave" },
  Fridge: { amps: () => 20, volts: 120, name: "Refrigerator" },
  Furnace: { amps: () => 15, volts: 120, name: "Furnace" },
  Sump: { amps: () => 20, volts: 120, name: "Sump pump" },
  Opener: { amps: () => 20, volts: 120, name: "Garage door opener" },
};
const LOADS_LIGHT = new Set(["light", "light-recessed", "light-exterior", "fan-exhaust", "fan-ceiling", "smoke", "smoke-co", "co"]);
const SWITCHES = new Set(["switch", "switch-3way", "switch-dimmer"]);
const NO_CIRCUIT = new Set(["panel", "thermostat", "doorbell", "data", "tv", "junction"]);

/** Which circuit family a device belongs to. Null means it has no branch circuit (panel, low voltage). */
export function categoryOf(d: Device, rooms: Room[], a: Assumptions): Cat | null {
  if (NO_CIRCUIT.has(d.kind)) return null;
  const room = rooms.find((r) => r.id === d.roomId);
  const ded = d.label ? DEDICATED[d.label] : undefined;
  if (ded) return { kind: "dedicated", key: `ded:${d.id}`, amps: ded.amps(a), volts: ded.volts, neutral: ded.neutral, name: ded.name };
  if (d.kind === "receptacle-240") return { kind: "dedicated", key: `ded:${d.id}`, amps: d.amps ?? 30, volts: 240, name: d.label ?? "240 V outlet" };
  if (d.kind === "receptacle-dedicated") return { kind: "dedicated", key: `ded:${d.id}`, amps: d.amps ?? 20, volts: 120, name: d.label ?? "Dedicated" };
  if (d.kind === "disconnect") return { kind: "dedicated", key: `ded:${d.id}`, amps: 30, volts: 240, name: d.label ?? "Disconnect" };
  if (d.kind === "receptacle-weatherproof") return { kind: "outdoor", key: "outdoor", amps: 20, volts: 120, name: "Outdoor receptacles" };
  if (LOADS_LIGHT.has(d.kind) || SWITCHES.has(d.kind)) return { kind: "lighting", key: "lighting", amps: 15, volts: 120, name: "Lighting" };
  if (d.kind.startsWith("receptacle")) {
    switch (room?.type) {
      case "kitchen": case "dining": return { kind: "sabc", key: "sabc", amps: 20, volts: 120, name: "Small appliance" };
      case "bath": case "halfbath": return { kind: "bath", key: `bath:${d.roomId}`, amps: 20, volts: 120, name: `${room.name} receptacles` };
      case "laundry": return { kind: "laundry", key: "laundry", amps: 20, volts: 120, name: "Laundry" };
      case "garage": return { kind: "garage", key: "garage", amps: 20, volts: 120, name: "Garage receptacles" };
      default: return { kind: "general", key: "general", amps: a.generalAmps, volts: 120, name: "Receptacles" };
    }
  }
  return null;
}

export const maxDevices = (c: Pick<Circuit, "kind" | "amps">, a?: { lightingPerCircuit?: number }): number =>
  c.kind === "lighting" ? (a?.lightingPerCircuit && a.lightingPerCircuit > 0 ? a.lightingPerCircuit : 12) : c.kind === "general" ? (c.amps >= 20 ? 10 : 8) : c.kind === "sabc" ? 99 : c.kind === "dedicated" ? 1 : 99;

const sumLoadsOnly = (ids: string[], devs: Map<string, Device>) => ids.filter((i) => { const k = devs.get(i)?.kind ?? ""; return !SWITCHES.has(k); }).length;

/** Nearest-neighbour order starting from `start`. */
export function chainOrder(ids: string[], devs: Map<string, Device>, start: Pt, first?: string): string[] {
  const left = ids.filter((i) => devs.has(i));
  const out: string[] = [];
  let at = start;
  if (first && left.includes(first)) { out.push(first); left.splice(left.indexOf(first), 1); at = devs.get(first)!.at; }
  while (left.length) {
    let bi = 0, bd = Infinity;
    left.forEach((id, i) => { const dd = manhattan(at, devs.get(id)!.at); if (dd < bd) { bd = dd; bi = i; } });
    const id = left.splice(bi, 1)[0]; out.push(id); at = devs.get(id)!.at;
  }
  return out;
}

function protectionOf(c: Pick<Circuit, "kind" | "deviceIds" | "volts" | "amps">, devs: Map<string, Device>, l: Pick<Layout, "rooms" | "assumptions">): Protection {
  const ds = c.deviceIds.map((i) => devs.get(i)).filter(Boolean) as Device[];
  const below = isLowerLevel(l.rooms);
  // AFCI protection applies to 120 V, 15 and 20 A branch circuits only.
  const afciPossible = c.volts === 120 && c.amps <= 20;
  const afci = afciPossible && (ds.some((d) => d.afci) || ds.some((d) => d.label === "Dishwasher"));
  const gfci = ds.some((d) => d.gfci || needsGfci(d, l.assumptions, below));
  return afci && gfci ? "AFCI/GFCI" : afci ? "AFCI" : gfci ? "GFCI" : "Standard";
}

/** Cable length for one circuit in the order its devices are tied together. Manhattan routing plus a vertical allowance per device. */
export function circuitLength(c: Pick<Circuit, "deviceIds">, devs: Map<string, Device>, panel: Pt, a: Assumptions): number {
  const ids = c.deviceIds.filter((i) => devs.has(i));
  if (!ids.length) return 0;
  const drop = a.dropAllowanceFt ?? a.ceilingFt / 2 + 1;
  let len = manhattan(panel, devs.get(ids[0])!.at) + a.ceilingFt + 2; // home run with a rise out of the panel
  for (let i = 1; i < ids.length; i++) len += manhattan(devs.get(ids[i - 1])!.at, devs.get(ids[i])!.at);
  return len + drop * ids.length;
}

/** Re-derive everything that follows from which devices are on a circuit: order, protection, wire, length, warnings. */
export function refreshCircuit(c: Circuit, l: Pick<Layout, "devices" | "rooms" | "assumptions">): Circuit {
  const devs = new Map(l.devices.map((d) => [d.id, d]));
  const panel = panelPoint(l, circuitUnit(c, l));
  const homeRun = c.homeRunDeviceId && c.deviceIds.includes(c.homeRunDeviceId) ? c.homeRunDeviceId : undefined;
  let deviceIds = c.kind === "dedicated" ? c.deviceIds.filter((i) => devs.has(i))
    : c.orderLocked ? c.deviceIds.filter((i) => devs.has(i)) : chainOrder(c.deviceIds, devs, panel, homeRun);
  if (c.orderLocked && homeRun && deviceIds[0] !== homeRun) deviceIds = [homeRun, ...deviceIds.filter((i) => i !== homeRun)];
  const first = deviceIds.length ? devs.get(deviceIds[0])! : undefined;
  const ded = first?.label ? DEDICATED[first.label] : undefined;
  const wire = wireFor(c.amps, c.volts, !!ded?.neutral, l.assumptions.wire);
  const next: Circuit = { ...c, deviceIds, homeRunDeviceId: homeRun, wire, protection: protectionOf({ kind: c.kind, deviceIds, volts: c.volts, amps: c.amps }, devs, l) };
  next.lengthFt = Math.round(circuitLength(next, devs, panel, l.assumptions) * 10) / 10;
  const w: string[] = [];
  const loads = sumLoadsOnly(deviceIds, devs);
  if (!c.custom && c.kind !== "dedicated" && c.kind !== "sabc" && loads > maxDevices(c, l.assumptions)) w.push(`${loads} outlets is more than the ${maxDevices(c, l.assumptions)} this tool uses on a ${c.amps} A circuit.`);
  if (c.kind === "sabc" && l.devices.length && deviceIds.length === 0) w.push("No devices.");
  // Voltage drop depends on the distance to the farthest device, not the whole cable. Advisory only.
  let far = 0, cum = deviceIds.length ? manhattan(panel, devs.get(deviceIds[0])!.at) + l.assumptions.ceilingFt : 0; far = cum;
  for (let i = 1; i < deviceIds.length; i++) { cum += manhattan(devs.get(deviceIds[i - 1])!.at, devs.get(deviceIds[i])!.at); far = Math.max(far, cum); }
  const vdLimit = c.volts === 240 ? 200 : c.amps >= 20 ? 150 : 100;
  if (far > vdLimit) w.push(`Farthest device is about ${Math.round(far)} ft of cable from the panel. Check voltage drop at the actual load; a larger wire may be needed.`);
  const outdoor = rulesFor(l.assumptions).outdoorOutletAmps;
  if (outdoor && !l.assumptions.acGfci && c.amps <= outdoor && /^a\/c/i.test(first?.label ?? "")) w.push(`The ${editionOf(l.assumptions)} NEC calls for GFCI on outdoor A/C circuits, and many states have amended that. Ask the inspector, then turn it on in Settings if it applies (210.8(F)).`);
  if (!panelOf(l)) w.push("No panel placed, so lengths use a guess for the panel location.");
  next.warnings = w;
  return next;
}

const nameFor = (kind: CircuitKind, ids: string[], devs: Map<string, Device>, rooms: Room[], base: string): string => {
  const names: string[] = [];
  for (const i of ids) { const r = rooms.find((x) => x.id === devs.get(i)?.roomId); if (r && !names.includes(r.name)) names.push(r.name); }
  const rn = names.length <= 3 ? names.join(", ") : `${names.slice(0, 2).join(", ")} +${names.length - 2}`;
  if (kind === "dedicated" || kind === "bath" || kind === "laundry" || kind === "garage" || kind === "outdoor") return base;
  if (kind === "sabc") return `${base} (${rn || "kitchen"})`;
  return `${base}: ${rn}`;
};

const idFor = (n: number) => `C${n}`;

/** The labeled load a labeled switch controls (the disposal for the disposal switch), in the same room. */
function loadForSwitch(d: Device, all: Device[]): Device | undefined {
  if (!SWITCHES.has(d.kind) || !d.label) return undefined;
  return all.find((x) => x.id !== d.id && x.label === d.label && x.roomId === d.roomId && !SWITCHES.has(x.kind));
}

/** Build circuits from scratch. Dedicated loads get their own. Pools fill room by room so a room is not split unless it has to be. */
export function autoCircuits(l: Pick<Layout, "devices" | "rooms" | "assumptions">): Circuit[] {
  // A duplex or multi-unit plan: each unit is circuited on its own from its own panel, then numbered through.
  const us = unitsOf(l.rooms);
  if (us.length) {
    const out: Circuit[] = [];
    for (const u of us) {
      const rooms = l.rooms.filter((r) => unitOfRoom(r, l.rooms) === u), ids = new Set(rooms.map((r) => r.id));
      const sub = autoCircuits({ ...l, rooms: rooms.map((r) => ({ ...r, unit: undefined })), devices: l.devices.filter((d) => ids.has(d.roomId)) });
      for (const c of sub) out.push({ ...c, id: idFor(out.length + 1), unit: u, name: `Unit ${u} ${c.name}` });
    }
    return out;
  }
  const devs = new Map(l.devices.map((d) => [d.id, d]));
  const panel = panelPoint(l);
  const groups = new Map<string, { cat: Cat; ids: string[] }>();
  for (const d of l.devices) {
    let cat = categoryOf(d, l.rooms, l.assumptions);
    if (!cat) continue;
    // A switch for a dedicated load (the disposal) rides that load's circuit, not one of its own.
    const load = loadForSwitch(d, l.devices); if (load && cat.kind === "dedicated") cat = { ...cat, key: `ded:${load.id}` };
    // A switch rides with the lights in its room; if none are placed it still joins the lighting pool.
    const g = groups.get(cat.key) ?? { cat, ids: [] }; g.ids.push(d.id); groups.set(cat.key, g);
  }
  const out: Circuit[] = [];
  let n = 0;
  const mk = (cat: Cat, ids: string[], nameBase: string): Circuit => ({
    id: idFor(++n), name: nameFor(cat.kind, ids, devs, l.rooms, nameBase), kind: cat.kind, amps: cat.amps, volts: cat.volts,
    poles: cat.volts === 240 ? 2 : 1, wire: "", protection: "Standard", deviceIds: ids,
  });
  const orderedRooms = roomsByWalk(l.rooms, panel);
  const rank = (id: string) => orderedRooms.indexOf(devs.get(id)!.roomId);
  for (const { cat, ids } of groups.values()) {
    if (cat.kind === "dedicated" || cat.kind === "bath" || cat.kind === "laundry" || cat.kind === "garage" || cat.kind === "outdoor") { out.push(mk(cat, ids, cat.name)); continue; }
    if (cat.kind === "sabc") {
      const ordered = chainOrder(ids, devs, panel);
      const a: string[] = [], b: string[] = [];
      ordered.forEach((id, i) => (i % 2 ? b : a).push(id));
      out.push(mk(cat, a, "Small appliance 1"));
      if (b.length) out.push(mk(cat, b, "Small appliance 2")); else out.push(mk(cat, [], "Small appliance 2"));
      continue;
    }
    // general and lighting pools: group by room walk, then chunk
    const bedFirst = (id: string) => (cat.kind === "lighting" && l.assumptions.lightingBedroomsSeparate && l.rooms.find((r) => r.id === devs.get(id)!.roomId)?.type === "bedroom" ? 1 : 0);
    const byRoom = [...ids].sort((x, y) => bedFirst(x) - bedFirst(y) || rank(x) - rank(y));
    const cap = maxDevices({ kind: cat.kind, amps: cat.amps }, l.assumptions);
    const sleepRoom = (id: string) => !!l.rooms.find((r) => r.id === devs.get(id)!.roomId)?.sleeping || l.rooms.find((r) => r.id === devs.get(id)!.roomId)?.type === "bedroom";
    const split = cat.kind === "lighting" && !!l.assumptions.lightingBedroomsSeparate;
    let lastSleep: boolean | undefined;
    let cur: string[] = [], load = 0;
    const flush = () => { if (cur.length) { out.push(mk(cat, cur, cat.kind === "lighting" ? "Lighting" : "Receptacles")); cur = []; load = 0; } };
    let lastRoom = "";
    for (const id of byRoom) {
      const d = devs.get(id)!; const w = SWITCHES.has(d.kind) ? 0 : 1;
      if (split) { const sl = sleepRoom(id); if (lastSleep !== undefined && sl !== lastSleep) flush(); lastSleep = sl; }
      // start a new circuit at a room boundary when this room would not fit in what is left
      if (d.roomId !== lastRoom) {
        const roomLoad = byRoom.filter((x) => devs.get(x)!.roomId === d.roomId && !SWITCHES.has(devs.get(x)!.kind)).length;
        if (load > 0 && load + roomLoad > cap && roomLoad <= cap) flush();
        lastRoom = d.roomId;
      }
      if (load + w > cap) flush();
      cur.push(id); load += w;
    }
    flush();
  }
  // Number general, lighting, small-appliance first, then everything else, so the directory reads naturally.
  const order: CircuitKind[] = ["sabc", "general", "lighting", "bath", "laundry", "garage", "outdoor", "dedicated"];
  out.sort((x, y) => order.indexOf(x.kind) - order.indexOf(y.kind));
  const counts: Record<string, number> = {};
  out.forEach((c, i) => {
    c.id = idFor(i + 1);
    if (c.kind === "general" || c.kind === "lighting") {
      counts[c.kind] = (counts[c.kind] ?? 0) + 1; c.name = `${c.kind === "lighting" ? "Lighting" : "Receptacles"} ${counts[c.kind]}: ${nameFor(c.kind, c.deviceIds, devs, l.rooms, "").replace(/^: /, "")}`;
    }
  });
  return out.map((c) => refreshCircuit(c, l));
}

function roomsByWalk(rooms: Room[], from: Pt): string[] {
  const left = rooms.map((r) => ({ id: r.id, c: centroid(r.poly) }));
  const out: string[] = []; let at = from;
  while (left.length) {
    let bi = 0, bd = Infinity;
    left.forEach((r, i) => { const d = manhattan(at, r.c); if (d < bd) { bd = d; bi = i; } });
    const r = left.splice(bi, 1)[0]; out.push(r.id); at = r.c;
  }
  return out;
}

/** Put one new device on a circuit: the nearest compatible circuit with room, or a new one. Returns the updated circuit list. */
export function attachDevice(l: Pick<Layout, "devices" | "rooms" | "assumptions" | "circuits">, deviceId: string): Circuit[] {
  const d = l.devices.find((x) => x.id === deviceId); if (!d) return l.circuits;
  if (l.circuits.some((c) => c.deviceIds.includes(deviceId))) return l.circuits;
  const cat = categoryOf(d, l.rooms, l.assumptions); if (!cat) return l.circuits;
  const load = cat.kind === "dedicated" ? loadForSwitch(d, l.devices) : undefined;
  const home = load && l.circuits.find((c) => c.deviceIds.includes(load.id));
  if (home) return l.circuits.map((c) => (c.id === home.id ? refreshCircuit({ ...c, deviceIds: [...c.deviceIds, deviceId] }, l) : c));
  const devs = new Map(l.devices.map((x) => [x.id, x]));
  // on a duplex, a device only joins a circuit fed from its own unit's panel
  const room = l.rooms.find((r) => r.id === d.roomId), unit = room && unitsOf(l.rooms).length ? unitOfRoom(room, l.rooms) : 0;
  const same = l.circuits.filter((c) => !c.custom && c.kind === cat.kind && c.kind !== "dedicated" && (!unit || circuitUnit(c, l) === unit) && (cat.kind !== "bath" || c.name.replace(/^Unit \d+ /, "").startsWith(room?.name ?? "\u0000")));
  let best: Circuit | undefined, bd = Infinity;
  for (const c of same) {
    if (sumLoadsOnly(c.deviceIds, devs) + (SWITCHES.has(d.kind) ? 0 : 1) > maxDevices(c, l.assumptions)) continue;
    const near = Math.min(...c.deviceIds.map((i) => (devs.get(i) ? manhattan(devs.get(i)!.at, d.at) : Infinity)), Infinity);
    if (near < bd) { bd = near; best = c; }
  }
  if (best) return l.circuits.map((c) => (c.id === best!.id ? refreshCircuit({ ...c, deviceIds: [...c.deviceIds, deviceId] }, l) : c));
  const id = nextCircuitId(l.circuits);
  const fresh: Circuit = { id, name: unit ? `Unit ${unit} ${cat.name}` : cat.name, unit: unit || undefined, kind: cat.kind, amps: cat.amps, volts: cat.volts, poles: cat.volts === 240 ? 2 : 1, wire: "", protection: "Standard", deviceIds: [deviceId] };
  return [...l.circuits, refreshCircuit(fresh, l)];
}

export const nextCircuitId = (cs: Circuit[]) => `C${Math.max(0, ...cs.map((c) => Number(c.id.slice(1)) || 0)) + 1}`;

/** Drop devices that no longer exist, remove circuits left empty (except a small-appliance pair), and refresh the rest. */
export function reconcileCircuits(l: Pick<Layout, "devices" | "rooms" | "assumptions" | "circuits">): Circuit[] {
  const ids = new Set(l.devices.map((d) => d.id));
  return l.circuits.map((c) => ({ ...c, deviceIds: c.deviceIds.filter((i) => ids.has(i)) }))
    .filter((c) => c.deviceIds.length > 0 || c.kind === "sabc" || c.custom)
    .map((c) => refreshCircuit(c, l));
}
