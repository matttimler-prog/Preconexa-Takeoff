import { area, dist } from "../resi/geom";
import { KINDS, isLight, isRecep, type CKind } from "./kinds";
import { generate, gearSpots } from "./rules";
import type { CAssumptions, CCircuit, CCircuitKind, CDevice, CLayout, CPanel, CRoom, CVolts, CXfmr, Poles, Pt, System } from "./types";
import { awg, nextStd, runFor, ssbjFor, upsizeSteps, vdrop } from "./wire";

export type Phase = "A" | "B" | "C";
export const phaseOf = (slot: number): Phase => (["A", "B", "C"] as Phase[])[(Math.ceil(slot / 2) - 1) % 3];
export const lineV = (s: System) => (s === "480Y/277" ? 480 : 208);
export const neutralV = (s: System): CVolts => (s === "480Y/277" ? 277 : 120);
const R3 = Math.sqrt(3), man = (a: Pt, b: Pt) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const idNum = (s: string) => Number(s.replace(/\D/g, "")) || 0;

/** The voltage and poles a device runs at in this building: lighting at the lighting voltage, three-phase equipment at the service voltage. */
export function supplyOf(d: CDevice, a: CAssumptions): { volts: CVolts; poles: Poles; high: boolean } | null {
  if (d.va <= 0) return null;
  const big = a.service === "480Y/277";
  if (isLight(d.kind)) return { volts: big ? 277 : 120, poles: 1, high: big };
  if (d.volts === 480) return { volts: big ? 480 : 208, poles: 3, high: big };
  return { volts: d.volts ?? 120, poles: d.poles ?? 1, high: false };
}
const DEDICATED = new Set<CKind>(["twist", "r208", "r3ph", "rtu", "ahu", "unitheater", "waterheater", "motor", "facp"]);
export const kindFor = (d: CDevice): CCircuitKind => (isLight(d.kind) ? (d.em ? "emergency" : "lighting") : ["rtu", "ahu", "unitheater"].includes(d.kind) ? "hvac" : ["motor", "waterheater", "exfan", "r3ph"].includes(d.kind) ? "equipment" : d.label || DEDICATED.has(d.kind) ? "dedicated" : isRecep(d.kind) ? "receptacle" : "equipment");
const alone = (d: CDevice) => DEDICATED.has(d.kind) || (!!d.label && isRecep(d.kind) && d.label !== "Roof");

export function chain<T extends { at: Pt }>(list: T[], start: Pt): T[] {
  const left = list.slice(), out: T[] = []; let at = start;
  while (left.length) { let bi = 0; for (let i = 1; i < left.length; i++) if (man(left[i].at, at) < man(left[bi].at, at)) bi = i; const x = left.splice(bi, 1)[0]; out.push(x); at = x.at; }
  return out;
}
const roomName = (l: Pick<CLayout, "rooms">, id: string) => l.rooms.find((r) => r.id === id)?.name ?? "";
const nameOf = (l: Pick<CLayout, "rooms">, kind: CCircuitKind, ds: CDevice[]): string => {
  if (ds.length === 1 && ds[0].label) return ds[0].label === "Rack" || ds[0].label === "UPS" ? `${ds[0].label}: ${roomName(l, ds[0].roomId)}` : ds[0].label;
  const rn = [...new Set(ds.map((d) => roomName(l, d.roomId)).filter(Boolean))], base = { lighting: "Lighting", emergency: "Egress lighting", receptacle: "Receptacles", dedicated: KINDS[ds[0]?.kind ?? "duplex"].label, hvac: "HVAC", equipment: ds[0] ? KINDS[ds[0].kind].label : "Equipment" }[kind];
  return `${base}${rn.length ? `: ${rn.slice(0, 2).join(", ")}${rn.length > 2 ? ` +${rn.length - 2}` : ""}` : ""}`.slice(0, 60);
};
const blankC = (id: string, panelId: string, kind: CCircuitKind, volts: CVolts, poles: Poles, amps: number, deviceIds: string[], name: string): CCircuit =>
  ({ id, panelId, name, kind, amps, volts, poles, deviceIds, va: 0, loadAmps: 0, wire: "", conduit: "", lengthFt: 0, vdPct: 0, warnings: [] });

/** Group devices into circuits. `panelId` is only "H" (lighting-voltage side) or "L" (120/208 side) here; real panels are given out afterwards. */
export function groupCircuits(l: Pick<CLayout, "rooms" | "assumptions">, devices: CDevice[], start: Pt, firstId: number): CCircuit[] {
  const a = l.assumptions, out: CCircuit[] = []; let n = firstId;
  const push = (kind: CCircuitKind, ds: CDevice[], s: { volts: CVolts; poles: Poles; high: boolean }, amps = 20) => out.push(blankC(`C${n++}`, s.high ? "H" : "L", kind, s.volts, s.poles, amps, chain(ds, start).map((d) => d.id), nameOf(l, kind, ds)));
  const on = devices.map((d) => ({ d, s: supplyOf(d, a) })).filter((x): x is { d: CDevice; s: { volts: CVolts; poles: Poles; high: boolean } } => !!x.s);
  // rooms in walking order from the gear, so a circuit covers neighbours and a room is not split when it can be avoided
  const cent = l.rooms.map((r) => ({ id: r.id, at: { x: r.poly.reduce((s, p) => s + p.x, 0) / r.poly.length, y: r.poly.reduce((s, p) => s + p.y, 0) / r.poly.length } }));
  const rank = new Map(chain(cent, start).map((c, i) => [c.id, i]));
  const pack = (kind: CCircuitKind, list: { d: CDevice; s: { volts: CVolts; poles: Poles; high: boolean } }[], maxVA: number, maxN: number) => {
    const rooms = new Map<string, typeof list>(); for (const x of list) (rooms.get(x.d.roomId) ?? rooms.set(x.d.roomId, []).get(x.d.roomId)!).push(x);
    let cur: typeof list = [], va = 0;
    const flush = () => { if (cur.length) push(kind, cur.map((x) => x.d), cur[0].s); cur = []; va = 0; };
    for (const [, g0] of [...rooms].sort((x, y) => (rank.get(x[0]) ?? 0) - (rank.get(y[0]) ?? 0))) {
      const g = chain(g0.map((x) => ({ ...x, at: x.d.at })), start), gva = g.reduce((s, x) => s + x.d.va, 0);
      if (cur.length && (va + gva > maxVA || cur.length + g.length > maxN)) flush();
      for (const x of g) { if (cur.length && (va + x.d.va > maxVA || cur.length + 1 > maxN)) flush(); cur.push(x); va += x.d.va; }
    }
    flush();
  };
  for (const kind of ["emergency", "lighting"] as const) { const li = on.filter((x) => kindFor(x.d) === kind); if (li.length) pack(kind, li, 20 * li[0].s.volts * a.lightsPerCircuitVA, 24); }
  pack("receptacle", on.filter((x) => isRecep(x.d.kind) && !alone(x.d) && x.d.kind !== "whip"), 1920, a.recepsPerCircuit);
  pack("receptacle", on.filter((x) => x.d.kind === "whip"), 1920, 2);
  pack("equipment", on.filter((x) => x.d.kind === "exfan"), 1920, 6);
  for (const x of on) if (alone(x.d) || (!isLight(x.d.kind) && !isRecep(x.d.kind) && x.d.kind !== "exfan")) {
    const amps = x.d.va / (x.s.volts * (x.s.poles === 3 ? R3 : 1)), motor = ["rtu", "ahu", "motor"].includes(x.d.kind);
    push(kindFor(x.d), [x.d], x.s, Math.max(20, x.d.kind === "twist" ? 30 : nextStd(amps * (motor ? 1.5 : 1.25))));
  }
  return out;
}

const DEMAND_BUS = [100, 125, 200, 225, 400, 600, 800, 1200, 1600, 2000, 2500, 3000];
export const XFMR_KVA = [15, 30, 45, 75, 112.5, 150, 225, 300, 500, 750];
export type Demand = { lighting: number; receptacle: number; hvac: number; other: number; motor25: number; connected: number; total: number };
/** Feeder demand for a set of circuits: lighting as continuous, receptacles 100% of the first 10 kVA and half of the rest, 25% extra on the largest motor. */
export function demandOf(cs: CCircuit[]): Demand {
  const s = (f: (c: CCircuit) => boolean) => cs.filter(f).reduce((t, c) => t + c.va, 0);
  const lt = s((c) => c.kind === "lighting" || c.kind === "emergency"), rc = s((c) => c.kind === "receptacle"), hv = s((c) => c.kind === "hvac"), ot = s((c) => c.kind === "dedicated" || c.kind === "equipment");
  const big = Math.max(0, ...cs.filter((c) => c.kind === "hvac" || c.name === "Elevator").map((c) => c.va));
  const lighting = lt * 1.25, receptacle = Math.min(rc, 10000) + Math.max(0, rc - 10000) * 0.5, motor25 = big * 0.25;
  return { lighting, receptacle, hvac: hv, other: ot, motor25, connected: lt + rc + hv + ot, total: lighting + receptacle + hv + ot + motor25 };
}

export type PSlot = { n: number; phase: Phase; circuitId: string | null; cont: boolean; va: number };
export type PSchedule = { panel: CPanel; slots: PSlot[]; phases: Record<Phase, number>; demand: Demand; demandAmps: number; imbalancePct: number; used: number; circuits: CCircuit[]; warnings: string[] };

/** Lay a panel's circuits into breaker spaces: three-pole first, then two-pole, then single-pole largest first on the lightest phase. */
export function schedule(p: CPanel, all: CCircuit[], through: CCircuit[] = []): PSchedule {
  const cs = all.filter((c) => c.panelId === p.id), need = cs.reduce((s, c) => s + c.poles, 0), total = Math.max(p.spaces, Math.ceil(need / 2) * 2);
  const slots: PSlot[] = Array.from({ length: total }, (_, i) => ({ n: i + 1, phase: phaseOf(i + 1), circuitId: null, cont: false, va: 0 }));
  const ph: Record<Phase, number> = { A: 0, B: 0, C: 0 };
  const free = (n: number, k: number) => { for (let i = 0; i < k; i++) if (n + 2 * i > total || slots[n + 2 * i - 1].circuitId) return false; return true; };
  const put = (c: CCircuit, n: number) => { for (let i = 0; i < c.poles; i++) { const s = slots[n + 2 * i - 1]; s.circuitId = c.id; s.cont = i > 0; s.va = Math.round(c.va / c.poles); ph[s.phase] += s.va; } };
  const spots = (c: CCircuit) => slots.map((s) => s.n).filter((n) => free(n, c.poles));
  // a breaker a person placed stays where it was put
  for (const c of cs) if (c.slot && c.orderLocked && free(c.slot, c.poles)) put(c, c.slot);
  const done = () => new Set(slots.map((s) => s.circuitId));
  for (const poles of [3, 2, 1]) for (const c of cs.filter((x) => x.poles === poles && !done().has(x.id)).sort((x, y) => y.va - x.va || idNum(x.id) - idNum(y.id))) {
    const sp = spots(c); if (!sp.length) continue;
    const load = (n: number) => Math.max(...Array.from({ length: poles }, (_, i) => ph[phaseOf(n + 2 * i)]));
    const n = poles === 3 ? sp[0] : sp.reduce((b, x) => (load(x) < load(b) ? x : b), sp[0]);
    put(c, n);
  }
  const vals = [ph.A, ph.B, ph.C], hi = Math.max(...vals), lo = Math.min(...vals), demand = demandOf([...cs, ...through]);
  const demandAmps = demand.total / (lineV(p.system) * R3), warnings: string[] = [];
  const imbalancePct = hi ? Math.round(((hi - lo) / hi) * 100) : 0;
  if (need > p.spaces) warnings.push(`${need} spaces are needed and the panel has ${p.spaces}. Move circuits to another panel or add one.`);
  if (imbalancePct > 20 && hi > 5000) warnings.push(`Phases are ${imbalancePct}% apart.`);
  if (demandAmps > p.mainAmps) warnings.push(`Demand of ${Math.round(demandAmps)} A is over the ${p.mainAmps} A main.`);
  return { panel: p, slots, phases: ph, demand, demandAmps, imbalancePct, used: need, circuits: cs, warnings };
}

/** Everything a panel feeds, itself and the panels and transformers below it. */
export function downstream(l: Pick<CLayout, "panels" | "xfmrs">, id: string): string[] {
  const out: string[] = [], seen = new Set([id]); const walk = (x: string) => { for (const p of l.panels) if (p.fedFrom === x && !seen.has(p.id)) { seen.add(p.id); out.push(p.id); walk(p.id); } for (const t of l.xfmrs) if (t.fedFrom === x && !seen.has(t.id)) { seen.add(t.id); walk(t.id); } };
  walk(id); return out;
}

/** Recompute everything that follows from who is on what: loads, wire, conduit, voltage drop, panel demand, feeders and transformer sizes. */
export function settle(l0: CLayout): CLayout {
  const a = l0.assumptions, devs = new Map(l0.devices.map((d) => [d.id, d])), seen = new Set<string>();
  const panels = l0.panels.map((p) => ({ ...p })), byId = new Map(panels.map((p) => [p.id, p]));
  let circuits = l0.circuits.map((c) => ({ ...c, deviceIds: c.deviceIds.filter((i) => { if (!devs.has(i) || seen.has(i)) return false; seen.add(i); return true; }) })).filter((c) => c.deviceIds.length || c.custom);
  const drop = a.ceilingFt * 0.7;
  circuits = circuits.map((c) => {
    const p = byId.get(c.panelId) ?? panels[0], ds = c.deviceIds.map((i) => devs.get(i)!), va = ds.reduce((s, d) => s + d.va, 0);
    const loadAmps = va / (c.volts * (c.poles === 3 ? R3 : 1));
    let len = 0, mid = 0, at = p?.at ?? ds[0]?.at ?? { x: 0, y: 0 };
    ds.forEach((d, i) => { len += man(at, d.at); if (i === Math.floor((ds.length - 1) / 2)) mid = len; at = d.at; });
    const riser = a.ceilingFt + 2, lengthFt = ds.length ? Math.round(len + riser + drop * ds.filter((d) => !isLight(d.kind) || KINDS[d.kind].wall).length) : 0;
    // hot conductors, plus a neutral on circuits loaded phase to neutral
    const n = c.poles === 1 ? 2 : c.poles; let up = 0, run = runFor(c.amps, n), vd = vdrop(loadAmps, mid + riser, run.size, c.volts, c.poles === 3);
    while (vd > 3 && up < upsizeSteps && c.amps <= 100) { up++; run = runFor(c.amps, n, up); vd = vdrop(loadAmps, mid + riser, run.size, c.volts, c.poles === 3); }
    const warnings: string[] = [];
    const cont = c.kind === "lighting" || c.kind === "emergency";
    if (loadAmps > c.amps * (cont ? 0.8 : 1) + 0.01) warnings.push(`${loadAmps.toFixed(1)} A on a ${c.amps} A breaker is over ${cont ? "80% for continuous lighting" : "its rating"}.`);
    if (up) warnings.push(`Wire raised to ${run.size.length > 2 ? run.size : `#${run.size}`} to hold voltage drop to 3%.`);
    if (vd > 3) warnings.push(`Voltage drop is ${vd.toFixed(1)}%.`);
    const mixed = ds.filter((d) => { const s = supplyOf(d, a); return s && (s.volts !== c.volts || s.poles !== c.poles); });
    if (mixed.length) warnings.push(`${mixed.length} device${mixed.length > 1 ? "s" : ""} on this circuit run${mixed.length > 1 ? "" : "s"} at a different voltage.`);
    if (p && c.volts > lineV(p.system)) warnings.push(`${p.name} does not have ${c.volts} V.`);
    else if (p && c.poles === 1 && c.volts !== neutralV(p.system)) warnings.push(`A single-pole breaker in ${p.name} gives ${neutralV(p.system)} V, not ${c.volts} V.`);
    return { ...c, name: c.nameEdited || !ds.length ? c.name : c.custom ? c.name : nameOf(l0, c.kind, ds), va: Math.round(va), loadAmps: Math.round(loadAmps * 10) / 10, wire: run.wire, conduit: a.wiring === "mc" && c.amps <= 30 ? "MC cable" : run.conduit, lengthFt, vdPct: Math.round(vd * 10) / 10, warnings };
  });
  const grow = 1 + a.sparePct / 100;
  const xfmrs: CXfmr[] = l0.xfmrs.map((t) => ({ ...t }));
  for (const p of panels) {
    const below = downstream({ panels, xfmrs }, p.id), dm = demandOf(circuits.filter((c) => c.panelId === p.id || below.includes(c.panelId)));
    const amps = dm.total / (lineV(p.system) * R3);
    p.demandVA = Math.round(dm.total); p.feederAmps = Math.round(amps * 10) / 10;
    if (!p.edited) { p.mainAmps = Math.max(p.role === "main" ? 200 : 100, nextStd(amps * grow)); p.busAmps = DEMAND_BUS.find((b) => b >= p.mainAmps) ?? 3000; }
  }
  for (const t of xfmrs) {
    const sec = byId.get(t.feeds), load = sec ? sec.demandVA : 0, kva = XFMR_KVA.find((k) => k * 1000 >= load * grow) ?? 750;
    t.loadVA = load; t.kva = kva;
    // protected on both sides: 125% each, next standard size up allowed (NEC 450.3(B))
    t.primaryOcp = nextStd(((kva * 1000) / (480 * R3)) * 1.25); t.secondaryOcp = nextStd(((kva * 1000) / (208 * R3)) * 1.25);
    const pr = runFor(t.primaryOcp, 3), se = runFor(t.secondaryOcp, 4);
    t.primaryWire = `${pr.wire}, ${pr.conduit} C`; t.secondaryWire = `${se.wire.replace(/ \+ 1\S+( kcmil)? G$/, ` + 1${awg(ssbjFor(se.size))} SSBJ`)}, ${se.conduit} C`;
    if (sec && !sec.edited) { sec.mainAmps = t.secondaryOcp; sec.busAmps = DEMAND_BUS.find((b) => b >= sec.mainAmps) ?? 3000; }
  }
  for (const p of panels) { // a panel on another panel's feed-through lugs is protected by that panel's main
    const up = byId.get(p.fedFrom); p.mlo = p.role !== "main" && !!up && up.role !== "main" && up.system === p.system;
    if (p.mlo && up && !p.edited) { p.mainAmps = up.mainAmps; p.busAmps = up.busAmps; }
    if (p.fedFrom === "service" && !p.edited) { p.mainAmps = serviceCalc({ ...l0, circuits }).serviceAmps; p.busAmps = DEMAND_BUS.find((b) => b >= p.mainAmps) ?? p.mainAmps; }
    const r = runFor(p.mainAmps, 4); p.feeder = `${r.wire}, ${r.conduit} C`;
  }
  return { ...l0, circuits, panels, xfmrs };
}

const usableSpaces = (a: CAssumptions) => Math.floor(42 / (1 + a.sparePct / 100));

/** Rebuild circuits, panels and transformers from the devices. Circuits a person made are kept; everything else is worked out again. */
export function autoPower(l: CLayout): CLayout {
  const a = l.assumptions, keep = l.circuits.filter((c) => c.custom), taken = new Set(keep.flatMap((c) => c.deviceIds));
  const start = l.panels[0]?.at ?? gearSpots(l.rooms, 1)[0].at;
  let cs = groupCircuits(l, l.devices.filter((d) => !taken.has(d.id)), start, 1);
  const kept = keep.map((c, i) => ({ ...c, id: `C${cs.length + i + 1}`, slot: undefined, orderLocked: c.orderLocked, panelId: a.service === "480Y/277" && (c.volts === 277 || c.volts === 480) ? "H" : "L" }));
  cs = [...cs, ...kept];
  const max = usableSpaces(a);
  // split each side into as many panels as its breaker spaces need, keeping circuits in order
  const split = (side: string) => { const mine = cs.filter((c) => c.panelId === side).sort((x, y) => (x.poles === 3 ? 0 : 1) - (y.poles === 3 ? 0 : 1)); const bins: CCircuit[][] = []; let n = 0; for (const c of mine) { if (!bins.length || n + c.poles > max) { bins.push([]); n = 0; } bins[bins.length - 1].push(c); n += c.poles; } return bins; };
  const H = split("H"), L = split("L"), big = a.service === "480Y/277";
  const plan: { name: string; system: System; cs: CCircuit[]; role: CPanel["role"]; from: string }[] = [];
  const lone = !big && L.length <= 1; // one small panel can be the service equipment itself
  if (!lone) plan.push({ name: "MDP", system: a.service, cs: [], role: "main", from: "service" });
  H.forEach((c, i) => plan.push({ name: `HP${i + 1}`, system: "480Y/277", cs: c, role: "lighting", from: "MDP" }));
  // transformers carry up to two 208Y/120 panels each: the second hangs on the first one's feed-through lugs
  L.forEach((c, i) => plan.push({ name: `LP${i + 1}`, system: "208Y/120", cs: c, role: big ? "receptacle" : "mixed", from: lone ? "service" : big ? (i % 2 ? `LP${i}` : `T${i / 2 + 1}`) : "MDP" }));
  const nT = big ? Math.ceil(L.length / 2) : 0, old = new Map([...l.panels.map((p) => [p.name, p.at] as const), ...l.xfmrs.map((t) => [t.name, t.at] as const)]);
  const order = [...plan.filter((p) => p.role === "main").map((p) => p.name), ...Array.from({ length: nT }, (_, i) => `T${i + 1}`), ...plan.filter((p) => p.role !== "main").map((p) => p.name)];
  const spots = gearSpots(l.rooms, order.length), at = new Map(order.map((n, i) => [n, { at: old.get(n) ?? spots[i].at, roomId: spots[i].roomId }]));
  const id = (n: string) => (n === "service" ? "service" : n.startsWith("T") ? `x-${n}` : `p-${n}`);
  const panels: CPanel[] = plan.map((p) => { const poles = p.cs.reduce((s, c) => s + c.poles, 0), was = l.panels.find((q) => q.name === p.name && q.edited);
    return { id: id(p.name), name: p.name, system: p.system, ...at.get(p.name)!, spaces: p.role === "main" ? 0 : [18, 30, 42].find((s) => s >= poles * (1 + a.sparePct / 100)) ?? 42, busAmps: was?.busAmps ?? 0, mainAmps: was?.mainAmps ?? 0, edited: !!was || undefined, mlo: false, fedFrom: id(p.from), role: p.role, feeder: "", feederAmps: 0, demandVA: 0 }; });
  const xfmrs: CXfmr[] = Array.from({ length: nT }, (_, i) => ({ id: `x-T${i + 1}`, name: `T${i + 1}`, kva: 0, at: at.get(`T${i + 1}`)!.at, fedFrom: "p-MDP", feeds: `p-LP${i * 2 + 1}`, primaryOcp: 0, secondaryOcp: 0, primaryWire: "", secondaryWire: "", loadVA: 0 }));
  const circuits = plan.flatMap((p) => p.cs.map((c) => ({ ...c, panelId: id(p.name) })));
  return settle({ ...l, circuits, panels, xfmrs });
}

/** A new layout from rooms: devices by rule, then circuits, panels and transformers. */
export function newCLayout(rooms: CRoom[], assumptions: CAssumptions): CLayout {
  const g = generate(rooms, assumptions);
  return autoPower({ rooms, devices: g.devices, circuits: [], panels: [], xfmrs: [], assumptions, suppressed: [], notes: g.notes });
}
/** Work the devices out again after a room or a setting changed. Devices a person placed, moved or deleted stay that way. */
export function regenerate(l: CLayout): CLayout {
  const g = generate(l.rooms, l.assumptions), mine = l.devices.filter((d) => d.edited && l.rooms.some((r) => r.id === d.roomId)), ids = new Set(mine.map((d) => d.id)), gone = new Set(l.suppressed);
  return autoPower({ ...l, notes: g.notes, devices: [...g.devices.filter((d) => !ids.has(d.id) && !gone.has(d.id)), ...mine] });
}

// ---------------------------------------------------------------- edits a person makes
export type COp =
  | { op: "addDevice"; kind: CKind; at: Pt; roomId?: string; rot?: number; label?: string }
  | { op: "updateDevice"; id: string; patch: Partial<Pick<CDevice, "at" | "rot" | "label" | "va" | "volts" | "poles" | "em" | "kind" | "roomId">> }
  | { op: "deleteDevice"; id: string }
  | { op: "addCircuit"; panelId?: string; name?: string; kind?: CCircuitKind; amps?: number; volts?: CVolts; poles?: Poles; deviceIds?: string[] }
  | { op: "putOn"; circuitId: string; deviceIds: string[] } | { op: "takeOff"; deviceId: string }
  | { op: "updateCircuit"; id: string; patch: Partial<Pick<CCircuit, "name" | "amps" | "volts" | "poles" | "panelId" | "kind" | "slot">> }
  | { op: "moveInCircuit"; id: string; from: number; to: number } | { op: "deleteCircuit"; id: string }
  | { op: "wireArea"; deviceIds: string[] } | { op: "autoWire"; only?: "loose" } | { op: "moveGear"; id: string; at: Pt }
  | { op: "updatePanel"; id: string; patch: Partial<Pick<CPanel, "name" | "mainAmps" | "busAmps" | "spaces" | "fedFrom">> } | { op: "addPanel"; name: string; system: System; at: Pt }
  | { op: "setRooms"; rooms: CRoom[]; regen?: boolean } | { op: "assume"; patch: Partial<CAssumptions> };

const loose = (l: CLayout) => { const on = new Set(l.circuits.flatMap((c) => c.deviceIds)); return l.devices.filter((d) => supplyOf(d, l.assumptions) && !on.has(d.id)); };
export { loose as looseDevices };
const roomAt = (rooms: CRoom[], p: Pt): string => { let best = "", bd = Infinity; for (const r of rooms) { let c = false; for (let i = 0, j = r.poly.length - 1; i < r.poly.length; j = i++) { const u = r.poly[i], v = r.poly[j]; if ((u.y > p.y) !== (v.y > p.y) && p.x < ((v.x - u.x) * (p.y - u.y)) / (v.y - u.y) + u.x) c = !c; } if (c) return r.id; const d = Math.min(...r.poly.map((q) => dist(q, p))); if (d < bd) { bd = d; best = r.id; } } return best; };
const nextC = (l: CLayout) => Math.max(0, ...l.circuits.map((c) => idNum(c.id))) + 1;
/** The panel a new circuit goes in: right voltage, then the one with room to spare, then the nearest. */
const panelFor = (l: CLayout, volts: CVolts, poles: Poles, at: Pt): string => {
  const fits = l.panels.filter((p) => p.spaces > 0 && (poles === 1 ? neutralV(p.system) === volts : lineV(p.system) === volts)), used = (p: CPanel) => l.circuits.filter((c) => c.panelId === p.id).reduce((s, c) => s + c.poles, 0);
  const room = fits.filter((p) => used(p) + poles <= p.spaces);
  return (room.length ? room : fits.length ? fits : l.panels).slice().sort((x, y) => man(x.at, at) - man(y.at, at))[0]?.id ?? "";
};

export function applyC(l: CLayout, o: COp): { layout: CLayout; made?: string; error?: string } {
  const strip = (ids: string[]) => l.circuits.map((c) => (c.deviceIds.some((i) => ids.includes(i)) ? { ...c, deviceIds: c.deviceIds.filter((i) => !ids.includes(i)) } : c));
  const ok = (n: CLayout, made?: string) => ({ layout: settle(n), made });
  switch (o.op) {
    case "addDevice": { const k = KINDS[o.kind], id = `m-${Math.max(0, ...l.devices.filter((d) => d.id.startsWith("m-")).map((d) => idNum(d.id))) + 1}`;
      return ok({ ...l, devices: [...l.devices, { id, kind: o.kind, at: o.at, roomId: o.roomId ?? roomAt(l.rooms, o.at), rot: o.rot, label: o.label, va: o.kind === "troffer24" ? l.assumptions.fixtureVA : k.va, volts: k.volts, poles: k.poles, edited: true, reason: "Added by you.", cite: "" }] }, id); }
    case "updateDevice": return ok({ ...l, devices: l.devices.map((d) => (d.id === o.id ? { ...d, ...o.patch, ...(o.patch.at ? { roomId: o.patch.roomId ?? roomAt(l.rooms, o.patch.at) } : {}), ...(o.patch.kind && o.patch.va == null ? { va: KINDS[o.patch.kind].va, volts: KINDS[o.patch.kind].volts, poles: KINDS[o.patch.kind].poles } : {}), edited: true } : d)) });
    case "deleteDevice": return ok({ ...l, devices: l.devices.filter((d) => d.id !== o.id), suppressed: o.id.startsWith("m-") ? l.suppressed : [...l.suppressed, o.id] });
    case "addCircuit": { const ds = (o.deviceIds ?? []).map((i) => l.devices.find((d) => d.id === i)).filter((d): d is CDevice => !!d), s = ds[0] ? supplyOf(ds[0], l.assumptions) : null, volts = o.volts ?? s?.volts ?? 120, poles = o.poles ?? s?.poles ?? 1, kind = o.kind ?? (ds[0] ? kindFor(ds[0]) : "receptacle");
      const load = ds.reduce((t, d) => t + d.va, 0) / (volts * (poles === 3 ? R3 : 1));
      const c = { ...blankC(`C${nextC(l)}`, o.panelId || panelFor(l, volts, poles, ds[0]?.at ?? l.panels[0]?.at ?? { x: 0, y: 0 }), kind, volts, poles, o.amps ?? Math.max(20, nextStd(load * 1.25)), ds.map((d) => d.id), o.name?.trim() || (ds.length ? nameOf(l, kind, ds) : `Circuit ${nextC(l)}`)), custom: true, nameEdited: !!o.name?.trim() };
      return ok({ ...l, circuits: [...strip(c.deviceIds), c] }, c.id); }
    case "putOn": { const c = l.circuits.find((x) => x.id === o.circuitId); if (!c) return { layout: l, error: "No such circuit." };
      return ok({ ...l, circuits: strip(o.deviceIds).map((x) => (x.id === c.id ? { ...x, custom: true, deviceIds: [...x.deviceIds, ...o.deviceIds] } : x)) }); }
    case "takeOff": return ok({ ...l, circuits: strip([o.deviceId]) });
    case "updateCircuit": return ok({ ...l, circuits: l.circuits.map((c) => (c.id === o.id ? { ...c, ...o.patch, custom: true, ...(o.patch.name != null ? { nameEdited: true } : {}), ...(o.patch.slot != null ? { orderLocked: true } : {}), ...(o.patch.panelId ? { slot: undefined, orderLocked: undefined } : {}) } : c)) });
    case "moveInCircuit": return ok({ ...l, circuits: l.circuits.map((c) => { if (c.id !== o.id) return c; const ids = c.deviceIds.slice(), [x] = ids.splice(o.from, 1); if (x) ids.splice(o.to, 0, x); return { ...c, deviceIds: ids, custom: true }; }) });
    case "deleteCircuit": return ok({ ...l, circuits: l.circuits.filter((c) => c.id !== o.id) });
    case "wireArea": case "autoWire": {
      const ids = o.op === "wireArea" ? o.deviceIds : loose(l).map((d) => d.id), ds = l.devices.filter((d) => ids.includes(d.id));
      if (o.op === "autoWire" && !o.only) return { layout: autoPower(l) };
      if (!ds.some((d) => supplyOf(d, l.assumptions))) return { layout: l, error: "Nothing there needs a circuit." };
      let n: CLayout = { ...l, circuits: strip(ids) };
      for (const g of groupCircuits(l, ds, l.panels[0]?.at ?? ds[0].at, nextC(l))) { const at = ds.find((d) => d.id === g.deviceIds[0])!.at; n = { ...n, circuits: [...n.circuits, { ...g, panelId: panelFor(n, g.volts, g.poles, at), custom: o.op === "wireArea" || undefined }] }; }
      return ok(n); }
    case "moveGear": return ok({ ...l, panels: l.panels.map((p) => (p.id === o.id ? { ...p, at: o.at, roomId: roomAt(l.rooms, o.at) } : p)), xfmrs: l.xfmrs.map((t) => (t.id === o.id ? { ...t, at: o.at } : t)) });
    case "updatePanel": return ok({ ...l, panels: l.panels.map((p) => (p.id === o.id ? { ...p, ...o.patch, ...(o.patch.mainAmps || o.patch.busAmps ? { edited: true } : {}) } : p)) });
    case "addPanel": { const id = `p-u${l.panels.length + 1}`, main = l.panels.find((p) => p.system === o.system && p.role === "main") ?? l.panels.find((p) => p.system === o.system);
      return ok({ ...l, panels: [...l.panels, { id, name: o.name || `P${l.panels.length + 1}`, system: o.system, at: o.at, roomId: roomAt(l.rooms, o.at), spaces: 42, busAmps: 225, mainAmps: 225, mlo: false, fedFrom: main?.id ?? "service", role: "mixed", feeder: "", feederAmps: 0, demandVA: 0 }] }, id); }
    case "setRooms": { const n = { ...l, rooms: o.rooms }; return { layout: o.regen === false ? settle(n) : regenerate(n) }; }
    case "assume": return { layout: regenerate({ ...l, assumptions: { ...l.assumptions, ...o.patch } }) };
  }
}

// ---------------------------------------------------------------- service calculation
export type CalcLine = { label: string; va: number; note: string };
const SERVICE = [100, 200, 400, 600, 800, 1000, 1200, 1600, 2000, 2500, 3000, 4000];
export function serviceCalc(l: CLayout): { lines: CalcLine[]; totalVA: number; amps: number; serviceAmps: number; sf: number; wire: string } {
  const a = l.assumptions, d = demandOf(l.circuits), sf = Math.round(l.rooms.filter((r) => r.type !== "exterior").reduce((s, r) => s + area(r.poly), 0));
  const conn = d.lighting / 1.25, byArea = sf * a.occupancyVA, light = Math.max(conn, byArea);
  const lines: CalcLine[] = [
    { label: "Lighting, continuous at 125%", va: Math.round(light * 1.25), note: `Larger of ${sf.toLocaleString("en-US")} sq ft at ${a.occupancyVA} VA (${Math.round(byArea).toLocaleString("en-US")}) and connected (${Math.round(conn).toLocaleString("en-US")}).` },
    { label: "Receptacles", va: Math.round(d.receptacle), note: "First 10 kVA at 100%, the rest at 50%." }, { label: "HVAC", va: Math.round(d.hvac), note: "Placeholder sizes until you enter the mechanical schedule." },
    { label: "Dedicated and equipment", va: Math.round(d.other), note: "At 100%." }, { label: "Largest motor, extra 25%", va: Math.round(d.motor25), note: "" }].filter((x) => x.va > 0);
  const totalVA = lines.reduce((s, x) => s + x.va, 0), amps = totalVA / (lineV(a.service) * R3), serviceAmps = SERVICE.find((s) => s >= amps * (1 + a.sparePct / 100)) ?? 4000, r = runFor(serviceAmps, 4);
  return { lines, totalVA, amps, serviceAmps, sf, wire: `${r.wire}, ${r.conduit} C` };
}

// ---------------------------------------------------------------- quantities
/** Panel feeders and transformer conductors, with a length along the building lines plus a rise and drop at each end. */
export function feeders(l: CLayout): { name: string; sets: number; hots: number; size: string; ground: string; conduit: string; lengthFt: number }[] {
  const riser = l.assumptions.ceilingFt + 2, out: ReturnType<typeof feeders> = [];
  const add = (name: string, a: Pt, b: Pt, amps: number, n: number, bond = false) => { const r = runFor(amps, n); out.push({ name, sets: r.sets, hots: n, size: awg(r.size), ground: awg(bond ? ssbjFor(r.size) : r.egc), conduit: r.conduit, lengthFt: Math.round(man(a, b) + 2 * riser) }); };
  for (const p of l.panels) { const up = l.panels.find((x) => x.id === p.fedFrom); if (up) add(`${up.name} to ${p.name}`, up.at, p.at, p.mainAmps, 4); }
  for (const t of l.xfmrs) {
    const up = l.panels.find((x) => x.id === t.fedFrom), sec = l.panels.find((x) => x.id === t.feeds);
    if (up) add(`${up.name} to ${t.name}`, up.at, t.at, t.primaryOcp, 3);
    if (sec) add(`${t.name} to ${sec.name}`, t.at, sec.at, t.secondaryOcp, 4, true);
  }
  return out;
}

export type CQty = { section: string; label: string; qty: number; unit: string };
export function quantities(l: CLayout): CQty[] {
  const out: CQty[] = [], w = 1 + l.assumptions.wasteFraction, tally = (section: string, unit: string, items: [string, number][]) => { const m = new Map<string, number>(); for (const [k, n] of items) m.set(k, (m.get(k) ?? 0) + n); [...m].sort((x, y) => x[0].localeCompare(y[0], undefined, { numeric: true })).forEach(([label, q]) => out.push({ section, label, qty: Math.round(q), unit })); };
  for (const g of [...new Set(l.devices.map((d) => KINDS[d.kind].group))]) tally(g, "ea", l.devices.filter((d) => KINDS[d.kind].group === g).map((d) => [KINDS[d.kind].label, 1]));
  const fd = feeders(l), emt = (size: string) => `EMT ${size}`;
  tally(l.assumptions.wiring === "mc" ? "Raceway and cable" : "Conduit", "ft", [
    ...l.circuits.filter((c) => c.lengthFt).map((c): [string, number] => [c.conduit === "MC cable" ? `MC cable ${c.wire}` : emt(c.conduit), c.lengthFt * w]),
    ...fd.map((f): [string, number] => [emt(f.conduit), f.sets * f.lengthFt * w])]);
  tally("Wire", "ft", [
    ...l.circuits.filter((c) => c.lengthFt && c.conduit !== "MC cable").flatMap((c): [string, number][] => { const m = /^(\d)(\S+(?: kcmil)?) \+ 1(\S+(?: kcmil)?) G/.exec(c.wire); return m ? [[`${m[2]} THHN copper`, Number(m[1]) * c.lengthFt * w], [`${m[3]} THHN copper`, c.lengthFt * w]] : []; }),
    ...fd.flatMap((f): [string, number][] => [[`${f.size} THHN copper`, f.hots * f.sets * f.lengthFt * w], [`${f.ground} THHN copper`, f.sets * f.lengthFt * w]])]);
  tally("Breakers", "ea", l.circuits.map((c) => [`${c.amps} A ${c.poles}-pole, ${c.volts === 277 || c.volts === 480 ? "480Y/277 V" : "208Y/120 V"}`, 1]));
  tally("Gear", "ea", [...l.panels.map((p): [string, number] => [p.role === "main" ? `${p.busAmps} A ${p.system} switchboard` : `${p.busAmps} A ${p.system} panelboard, ${p.spaces} spaces, ${p.mlo ? "main lugs" : "main breaker"}`, 1]), ...l.xfmrs.map((t): [string, number] => [`${t.kva} kVA transformer, 480 V to 208Y/120 V`, 1])]);
  return out;
}
export const quantitiesCsv = (q: CQty[]) => ["Section,Item,Qty,Unit", ...q.map((r) => `"${r.section}","${r.label.replace(/"/g, '""')}",${r.qty},${r.unit}`)].join("\n");
