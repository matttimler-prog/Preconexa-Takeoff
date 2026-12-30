/**
 * An arc flash study: fault current at every panel, how long its breaker or fuse takes to clear an arc, and the energy that leaves at the worker.
 * Every point is run four ways (strong and weak utility, full and reduced arc) and keeps the worst, because a weaker fault often burns longer.
 */
import type { CLayout } from "../comm/types";
import { serviceCalc } from "../comm/engine";
import { arcing, energy, inRange, sizeFactor, type Config } from "./ieee1584";

export type DevKind = "breaker" | "lsi" | "fuse" | "unknown";
export type Device = { kind: DevKind; amps: number; maker: string; catalog: string; serial: string; /** instantaneous pickup, times the rating */ inst: number; /** short-time pickup, times the rating, and its delay in seconds; lsi only */ st: number; stDelay: number; instOn: boolean; /** amps and total clearing seconds read off the maker's curve */ curve: [number, number][]; checked: boolean; /** service equipment only: this device is in its own enclosure ahead of the equipment, not the main inside it */ ahead?: boolean };
export type Equip = "panel" | "board" | "gear" | "mcc" | "disc";
export const EQUIP: Record<Equip, { label: string; gap: number; dist: number; box: { h: number; w: number; d: number } }> = {
  panel: { label: "Panelboard", gap: 25, dist: 457.2, box: { h: 355.6, w: 304.8, d: 203.2 } }, mcc: { label: "Motor control center", gap: 25, dist: 457.2, box: { h: 355.6, w: 304.8, d: 228.6 } }, disc: { label: "Disconnect or enclosed breaker", gap: 25, dist: 457.2, box: { h: 355.6, w: 304.8, d: 203.2 } },
  board: { label: "Switchboard", gap: 32, dist: 457.2, box: { h: 508, w: 508, d: 508 } }, gear: { label: "Low-voltage switchgear", gap: 32, dist: 609.6, box: { h: 508, w: 508, d: 508 } },
};
export type Wire = { size: string; sets: number; ft: number; pipe: "steel" | "pvc"; metal: "cu" | "al" };
export type Bus = { id: string; name: string; volts: number; from: string; equip: Equip; config: Config | "worst"; dev: Device; wire: Wire; xfmr?: { kva: number; z: number; xr: number; fromVolts: number }; /** fault rating in kA, 0 when not entered */ aic: number; motorAmps: number; from2?: string };
export type Study = { v: 1; buses: Bus[]; util: { known: boolean; maxKA: number; minKA: number; xr: number; kva: number; z: number }; by: string; reviewer: string; license: string; date: string; siteChecked: boolean; cap: number };

export const newDevice = (amps: number, kind: DevKind = "breaker"): Device => ({ kind, amps, maker: "", catalog: "", serial: "", inst: 10, st: 6, stDelay: 0.3, instOn: true, curve: [], checked: false });
export const newStudy = (): Study => ({ v: 1, buses: [], util: { known: false, maxKA: 0, minKA: 0, xr: 6, kva: 0, z: 0 }, by: "", reviewer: "", license: "", date: "", siteChecked: false, cap: 2 });
export const newBus = (id: string, name: string, volts = 480, from = "service"): Bus => ({ id, name, volts, from, equip: "panel", config: "worst", dev: newDevice(200), wire: { size: "3/0", sets: 1, ft: 50, pipe: "steel", metal: "cu" }, aic: 0, motorAmps: 0 });

/** Ohms per 1000 ft at 75 C: copper, aluminum, and reactance in steel and PVC conduit. */
export const OHMS: Record<string, [number, number, number, number]> = {
  "12": [2, 3.2, 0.068, 0.054], "10": [1.2, 2, 0.063, 0.05], "8": [0.78, 1.3, 0.065, 0.052], "6": [0.49, 0.81, 0.064, 0.051], "4": [0.31, 0.51, 0.06, 0.048], "3": [0.25, 0.4, 0.059, 0.047], "2": [0.2, 0.32, 0.057, 0.045], "1": [0.16, 0.25, 0.057, 0.046],
  "1/0": [0.12, 0.2, 0.055, 0.044], "2/0": [0.1, 0.16, 0.054, 0.043], "3/0": [0.079, 0.13, 0.052, 0.042], "4/0": [0.063, 0.1, 0.051, 0.041], "250": [0.054, 0.086, 0.052, 0.041], "300": [0.045, 0.072, 0.051, 0.041], "350": [0.039, 0.063, 0.05, 0.04], "400": [0.035, 0.055, 0.049, 0.04], "500": [0.029, 0.045, 0.048, 0.039], "600": [0.025, 0.038, 0.048, 0.039], "750": [0.021, 0.031, 0.048, 0.038],
};
/** Usual impedance and X/R when a transformer's nameplate isn't in yet. */
export const usualZ = (kva: number) => (kva <= 75 ? { z: 3.5, xr: 1 } : kva <= 150 ? { z: 4, xr: 1.5 } : kva <= 300 ? { z: 4.5, xr: 2 } : kva <= 500 ? { z: 5, xr: 3.5 } : { z: 5.75, xr: 5.5 });
const R3 = Math.sqrt(3), COLD = 0.82; // conductors at room temperature carry more fault current than hot ones
type Z = { r: number; x: number };
const split = (z: number, xr: number): Z => { const r = z / Math.sqrt(1 + xr * xr); return { r, x: r * xr }; }, add = (a: Z, b: Z): Z => ({ r: a.r + b.r, x: a.x + b.x }), mag = (z: Z) => Math.hypot(z.r, z.x);
export const wireZ = (w: Wire, cold: boolean): Z => { const o = OHMS[w.size] ?? OHMS["3/0"]!, k = w.ft / 1000 / Math.max(1, w.sets); return { r: o[w.metal === "al" ? 1 : 0] * k * (cold ? COLD : 1), x: o[w.pipe === "steel" ? 2 : 3] * k }; };

/** Total clearing time in seconds at a current through the device. `sure` is false when it leans on a typical value. */
export function clearing(d: Device, amps: number, cap: number): { s: number; sure: boolean; how: string } {
  const lim = (s: number, sure: boolean, how: string) => ({ s: Math.min(cap, s), sure, how }), slow = `Held at ${cap} s`;
  const c = [...d.curve].filter(([a, s]) => a > 0 && s > 0).sort((p, q) => p[0] - q[0]);
  if (c.length) {
    if (amps < c[0]![0]) return lim(cap, true, `${slow}: below the curve points`); const z = c[c.length - 1]!; if (amps >= z[0]) return lim(z[1], true, "Maker's curve");
    const i = c.findIndex((p) => p[0] > amps), [a0, s0] = c[i - 1]!, [a1, s1] = c[i]!, k = Math.log(amps / a0) / Math.log(a1 / a0); return lim(Math.max(s1, s0 * (s1 / s0) ** k), true, "Maker's curve");
  }
  if (d.kind === "breaker" || d.kind === "lsi") {
    const trip = d.amps <= 250 && d.kind === "breaker" ? 0.025 : 0.05, inst = d.inst * d.amps * 1.2; // 20% slack on the pickup setting
    if (d.instOn && d.inst > 0 && amps >= inst) return lim(trip, d.checked, `Instantaneous trip, over ${Math.round(inst).toLocaleString("en-US")} A`);
    if (d.kind === "lsi" && d.st > 0 && amps >= d.st * d.amps * 1.1) return lim(d.stDelay + 0.08, d.checked, `Short-time trip, ${d.stDelay} s delay`);
    return lim(cap, d.checked, `${slow}: under the fast trip setting`);
  }
  return lim(cap, false, d.kind === "fuse" ? `${slow}: needs the fuse curve` : `${slow}: device not known`);
}

export type Case = { config: Config; util: "strong" | "weak"; bolted: number; arc: number; ms: number; how: string; sure: boolean; cal: number; boundary: number; reduced: boolean };
export type Result = { bus: Bus; maxKA: number; minKA: number; worst: Case | null; cases: Case[]; notes: string[]; ready: boolean };

export function utilityOf(s: Study, volts: number): { max: number; min: number; xr: number; note: string } {
  const u = s.util; if (u.known && u.maxKA > 0) return { max: u.maxKA, min: u.minKA > 0 ? Math.min(u.minKA, u.maxKA) : u.maxKA * 0.5, xr: u.xr || 6, note: u.minKA > 0 ? "" : "The utility's low fault current isn't in, so half the high one was used." };
  const kva = u.kva || 1000, z = u.z || usualZ(kva).z, full = (kva * 1000) / (R3 * volts) / (z / 100) / 1000; return { max: full, min: full * 0.5, xr: u.xr || 6, note: `The utility's fault current isn't in. A ${kva} kVA transformer at ${z}% was used.` };
}
/** Impedance from the source to each bus, in ohms at that bus's voltage. */
export function impedances(s: Study, cold: boolean, strong: boolean): Map<string, Z> {
  const out = new Map<string, Z>(), by = new Map(s.buses.map((b) => [b.id, b]));
  const walk = (b: Bus, path: Set<string>): Z | null => {
    const had = out.get(b.id); if (had) return had; if (path.has(b.id)) return null; path.add(b.id); let z: Z | null; const up = b.from === "service" ? null : by.get(b.from);
    if (b.from === "service") { const at = b.xfmr?.fromVolts ?? b.volts, u = utilityOf(s, at); z = split(at / R3 / ((strong ? u.max : u.min) * 1000), u.xr); } else { z = up ? walk(up, path) : null; }
    if (!z) return null; const w = wireZ(b.wire, cold);
    if (b.xfmr) { const k = (b.volts / b.xfmr.fromVolts) ** 2, zb = split(((b.volts * b.volts) / (b.xfmr.kva * 1000)) * (b.xfmr.z / 100), b.xfmr.xr); z = add({ r: z.r * k, x: z.x * k }, zb); } z = add(z, w); out.set(b.id, z); return z;
  };
  for (const b of s.buses) walk(b, new Set()); return out;
}
/** A main inside the service equipment does nothing for an arc on its own line side, so it only counts when it sits in a separate box ahead. */
export const guard = (b: Bus): Device => (b.from === "service" && b.dev.kind !== "unknown" && !b.dev.ahead ? { ...b.dev, kind: "unknown", curve: [] } : b.dev);
export function runStudy(s: Study): Result[] {
  const hi = impedances(s, true, true), lo = impedances(s, false, false), motors = (b: Bus): number => { const seen = new Set<string>(); const sum = (x: Bus): number => { if (seen.has(x.id)) return 0; seen.add(x.id); return x.motorAmps + s.buses.filter((q) => q.from === x.id && !q.xfmr && q.volts === x.volts).reduce((n, q) => n + sum(q), 0); }; return sum(b); };
  return s.buses.map((bus): Result => {
    const notes: string[] = [], zh = hi.get(bus.id), zl = lo.get(bus.id), e = EQUIP[bus.equip]; if (!zh || !zl) return { bus, maxKA: 0, minKA: 0, worst: null, cases: [], notes: ["This isn't fed from anything. Pick what feeds it."], ready: false };
    const maxKA = bus.volts / R3 / mag(zh) / 1000 + (motors(bus) * 4) / 1000, minKA = bus.volts / R3 / mag(zl) / 1000, cases: Case[] = [];
    for (const [util, kA, thru] of [["strong", maxKA, bus.volts / R3 / mag(zh) / 1000], ["weak", minKA, minKA]] as const) {
      const lim = inRange(bus.volts, kA, e.gap, e.dist); if (!lim.ok) { notes.push(lim.why); continue; }
      for (const config of bus.config === "worst" ? (["VCB", "VCBB", "HCB"] as Config[]) : [bus.config]) { const a = arcing(config, bus.volts, kA, e.gap), cf = sizeFactor(config, bus.volts, e.box);
        for (const reduced of [false, true]) { const arc = reduced ? a.low : a.i, side = bus.xfmr ? bus.volts / bus.xfmr.fromVolts : 1, c = clearing(guard(bus), arc * 1000 * side * (thru / kA), s.cap), r = energy(config, { kA, i600: a.i600, arc, gap: e.gap, dist: e.dist, ms: c.s * 1000, cf }); cases.push({ config, util, bolted: kA, arc, ms: c.s * 1000, how: c.how, sure: c.sure, cal: r.cal, boundary: r.boundary, reduced }); } }
    }
    const worst = cases.reduce<Case | null>((b, c) => (!b || c.cal > b.cal ? c : b), null);
    if (bus.aic > 0 && maxKA > bus.aic) notes.unshift(`Fault current of ${maxKA.toFixed(1)} kA is over this equipment's ${bus.aic} kA rating.`); if (!bus.aic) notes.push("Its fault rating (kAIC) isn't in.");
    if (guard(bus).kind === "unknown" && bus.from === "service") notes.push("Protected only by the utility, so the line side of the main has no fast trip."); if (bus.volts <= 240 && maxKA < 2) notes.push("Under 2,000 A at 240 V or less, an arc is less likely to keep going.");
    if (worst && !worst.sure && !(bus.from === "service" && guard(bus).kind === "unknown")) notes.push(bus.dev.kind === "breaker" || bus.dev.kind === "lsi" ? "Breaker trip settings are typical, not confirmed." : "The device's clearing time isn't known.");
    if (bus.xfmr && !(bus.xfmr.z > 0)) notes.push("The transformer's impedance is missing.");
    return { bus, maxKA, minKA, worst, cases, notes, ready: !!worst && cases.every((c) => c.sure) };
  });
}
/** What stops the labels from being final. */
export function openItems(s: Study, r: Result[]): string[] {
  const o: string[] = []; if (!s.buses.length) o.push("Add the equipment."); if (!s.util.known) o.push("Enter the fault current from the utility's letter."); const dev = r.filter((x) => !(x.bus.from === "service" && guard(x.bus).kind === "unknown") && !x.ready).map((x) => x.bus.name); if (dev.length) o.push(`Confirm the breaker or fuse for ${dev.slice(0, 6).join(", ")}${dev.length > 6 ? ` and ${dev.length - 6} more` : ""}.`);
  if (r.some((x) => !x.worst)) o.push("Fix the equipment with no result."); const weak = r.filter((x) => x.bus.aic > 0 && x.maxKA > x.bus.aic).map((x) => x.bus.name), blank = r.filter((x) => !x.bus.aic).length; if (weak.length) o.push(`The fault current is over the rating of ${weak.slice(0, 6).join(", ")}. That has to be corrected first.`); if (blank) o.push(`Enter the fault rating (kAIC) for ${blank} piece${blank === 1 ? "" : "s"} of equipment.`); if (!s.siteChecked) o.push("Check wire, lengths and nameplates against the installed equipment."); if (!s.reviewer.trim() || !s.license.trim() || !s.date) o.push("A qualified person reviews it and enters name, license and date."); return o;
}
export const shock = (v: number) => (v <= 150 ? { limited: `3'-6"`, restricted: "Avoid contact" } : { limited: `3'-6"`, restricted: `1'-0"` });
export const ftIn = (mm: number) => { const i = Math.ceil(mm / 25.4 - 1e-6); return i < 24 ? `${i}"` : `${Math.floor(i / 12)}'-${i % 12}"`; };
/** Rounded up, never down, so a label can't read lower than the study. */
export const calText = (c: number) => (Math.ceil(c * 10 - 1e-6) / 10).toFixed(1);

/** A study built from the commercial design: its panels, transformers, feeders and breakers. */
export function fromDesign(l: CLayout, was?: Study | null): Study {
  const man = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y), V = (s: string) => (s === "480Y/277" ? 480 : 208), rise = l.assumptions.ceilingFt * 2 + 6, svc = serviceCalc(l);
  const wire = (text: string, ft: number): Wire => { const sets = Number(/^(\d+) sets/.exec(text)?.[1] ?? 1), m = /(\d+) ?(?:#(\d+(?:\/0)?)|(\d{3}) kcmil)/.exec(text.replace(/^\d+ sets of /, "")); const size = m?.[2] ?? m?.[3] ?? "3/0"; return { size: OHMS[size] ? size : "3/0", sets, ft: Math.max(5, Math.round(ft)), pipe: "steel", metal: "cu" }; };
  const buses = l.panels.map((p): Bus => {
    const x = l.xfmrs.find((t) => t.id === p.fedFrom), up = l.panels.find((q) => q.id === (x ? x.fedFrom : p.fedFrom)), old = was?.buses.find((b) => b.id === p.id), volts = V(p.system), amps = p.fedFrom === "service" ? p.mainAmps : x ? x.primaryOcp : p.mlo && up ? up.mainAmps : p.mainAmps;
    const motorAmps = l.circuits.filter((c) => c.panelId === p.id && c.poles === 3 && (c.kind === "hvac" || c.kind === "equipment")).reduce((n, c) => n + c.loadAmps, 0), b: Bus = { ...newBus(p.id, p.name, volts, p.fedFrom === "service" ? "service" : up?.id ?? "service"), equip: p.role === "main" ? "board" : "panel", dev: p.fedFrom === "service" ? newDevice(amps, "unknown") : newDevice(amps), wire: wire(x ? x.secondaryWire : p.feeder, (p.fedFrom === "service" ? 25 : x ? man(x.at, p.at) + 10 : up ? man(up.at, p.at) + rise : 25)), motorAmps, ...(x ? { xfmr: { kva: x.kva, ...usualZ(x.kva), fromVolts: 480 } } : {}) };
    if (old) { b.dev = old.dev.amps === amps || old.dev.checked || old.dev.curve.length ? old.dev : { ...old.dev, amps }; b.aic = old.aic; b.equip = old.equip; b.config = old.config; if (old.xfmr && b.xfmr && old.xfmr.kva === b.xfmr.kva) b.xfmr = old.xfmr; } return b;
  });
  const mine = was?.buses.filter((b) => b.id.startsWith("own")) ?? [], s = { ...(was ?? newStudy()), buses: [...buses, ...mine] }; if (!s.util.kva) s.util = { ...s.util, kva: [75, 112.5, 150, 225, 300, 500, 750, 1000, 1500, 2000, 2500].find((k) => k * 1000 >= svc.totalVA * 1.25) ?? 2500 }; return s;
}
const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d), str = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : "");
export function cleanStudy(v: unknown): Study | null {
  const o = v as Study | null; if (!o || typeof o !== "object" || !Array.isArray(o.buses)) return null; const n = newStudy(), u = (o.util ?? {}) as Study["util"], ids = new Set<string>();
  const buses = o.buses.slice(0, 300).flatMap((b): Bus[] => { if (!b || typeof b.id !== "string" || ids.has(b.id)) return []; ids.add(b.id); const z = newBus(b.id, str(b.name, 60) || "Panel", num(b.volts, 120, 600, 480), str(b.from, 80) || "service"), d = (b.dev ?? {}) as Device, w = (b.wire ?? {}) as Wire;
    return [{ ...z, equip: b.equip in EQUIP ? b.equip : "panel", config: ["VCB", "VCBB", "HCB"].includes(b.config) ? b.config : "worst", aic: num(b.aic, 0, 200, 0), motorAmps: num(b.motorAmps, 0, 5000, 0), dev: { kind: (["breaker", "lsi", "fuse", "unknown"] as const).find((k) => k === d.kind) ?? "unknown", amps: num(d.amps, 1, 6000, 200), maker: str(d.maker, 60), catalog: str(d.catalog, 80), serial: str(d.serial, 80), inst: num(d.inst, 0, 20, 10), st: num(d.st, 0, 12, 6), stDelay: num(d.stDelay, 0, 1, 0.3), instOn: d.instOn !== false, checked: d.checked === true, ...(d.ahead === true ? { ahead: true } : {}), curve: (Array.isArray(d.curve) ? d.curve : []).filter((p) => Array.isArray(p) && num(p[0], 1, 1e6, 0) && num(p[1], 0.001, 1000, 0)).slice(0, 30).map((p) => [p[0], p[1]] as [number, number]) }, wire: { size: w.size in OHMS ? w.size : "3/0", sets: Math.round(num(w.sets, 1, 12, 1)), ft: num(w.ft, 0, 5000, 50), pipe: w.pipe === "pvc" ? "pvc" : "steel", metal: w.metal === "al" ? "al" : "cu" }, ...(b.xfmr ? { xfmr: { kva: num(b.xfmr.kva, 1, 5000, 75), z: num(b.xfmr.z, 0.5, 15, 3.5), xr: num(b.xfmr.xr, 0.1, 30, 1), fromVolts: num(b.xfmr.fromVolts, 120, 35000, 480) } } : {}) }]; });
  return { v: 1, buses, util: { known: u.known === true, maxKA: num(u.maxKA, 0, 200, 0), minKA: num(u.minKA, 0, 200, 0), xr: num(u.xr, 0.1, 50, 6), kva: num(u.kva, 0, 10000, 0), z: num(u.z, 0, 15, 0) }, by: str(o.by, 80), reviewer: str(o.reviewer, 80), license: str(o.license, 60), date: str(o.date, 10), siteChecked: o.siteChecked === true, cap: num(o.cap, 0.5, 10, n.cap) };
}
