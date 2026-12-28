import type { Assumptions, Circuit, Device, DeviceKind, Layout } from "./types";
import type { Directory, Slot } from "./directory";

/**
 * Panel schedule: the directory with a load on every slot and the two legs balanced.
 * Residential split-phase panel: the bus alternates by row, so row 1 (slots 1 and 2) is leg A, row 2 is leg B, and so on.
 * A two-pole breaker takes two rows on one side, so it always spans A and B.
 * Loads are planning estimates (nameplate assumptions from Settings, 180 VA per receptacle, 1500 VA per small-appliance,
 * laundry and bath circuit); they are for balancing and the schedule, not the service calculation.
 */
const FIXTURE_VA: Partial<Record<DeviceKind, number>> = {
  light: 60, "light-exterior": 60, "light-recessed": 15, "fan-ceiling": 100, "fan-exhaust": 50, smoke: 5, "smoke-co": 5, co: 5,
};

export function deviceVA(d: Device, a: Assumptions): number {
  const ld = a.loads;
  if (d.kind.startsWith("switch")) return 0; // the disposal's switch carries its name, not its load
  switch (d.label) {
    case "Range": return ld.range;
    case "Dryer": return ld.dryer;
    case "Water htr": return ld.waterHeater;
    case "EV": return Math.round(0.8 * a.evAmps * 240);
    case "A/C disc.": return ld.acVA;
    case "Dishwasher": return ld.dishwasher;
    case "Disposal": return ld.disposal;
    case "Microwave": return ld.microwave;
    case "Fridge": return 800;
    case "Furnace": return ld.furnaceFan;
    case "Sump": return ld.sump;
    case "Opener": return 600;
  }
  if (d.kind.startsWith("receptacle")) return d.kind === "receptacle-240" ? Math.round(0.8 * (d.amps ?? 30) * 240) : d.kind === "receptacle-dedicated" ? 1000 : 180;
  if (d.kind === "disconnect") return Math.round(0.8 * (d.amps ?? 30) * 240);
  return FIXTURE_VA[d.kind] ?? 0;
}

export function circuitVA(c: Circuit, devs: Map<string, Device>, a: Assumptions): number {
  if (c.kind === "sabc" || c.kind === "laundry" || c.kind === "bath") return c.deviceIds.length ? 1500 : 0;
  return c.deviceIds.reduce((s, i) => { const d = devs.get(i); return s + (d ? deviceVA(d, a) : 0); }, 0);
}

export type Leg = "A" | "B";
export type SchedSlot = Slot & { va: number; leg: Leg; loadAmps: number };
export type ScheduleRow = { row: number; leg: Leg; left: SchedSlot; right: SchedSlot };
export type Schedule = Omit<Directory, "slots" | "rows"> & {
  rows: ScheduleRow[]; slots: SchedSlot[];
  legA: number; legB: number; totalVA: number; imbalancePct: number; warnings: string[];
};

export const legOf = (slot: number): Leg => (Math.ceil(slot / 2) % 2 === 1 ? "A" : "B");

/** Lay the circuits into a panel of `spaces` slots: two-pole breakers at the top, then single-pole ones placed largest first on the lighter leg. */
export function buildSchedule(l: Pick<Layout, "circuits" | "devices" | "assumptions">, spaces: number): Schedule {
  const devs = new Map(l.devices.map((d) => [d.id, d]));
  const va = new Map(l.circuits.map((c) => [c.id, circuitVA(c, devs, l.assumptions)]));
  const total = Math.max(spaces, 2 * Math.ceil(l.circuits.reduce((s, c) => s + c.poles, 0) / 2));
  const blank = (n: number): SchedSlot => ({ n, circuitId: null, label: "", amps: null, protection: "", poles: 1, continued: false, va: 0, leg: legOf(n), loadAmps: 0 });
  const slots: SchedSlot[] = Array.from({ length: total }, (_, i) => blank(i + 1));
  const free = (n: number) => n >= 1 && n <= total && slots[n - 1].circuitId === null;
  const take = (c: Circuit, ns: number[]) => {
    const v = va.get(c.id) ?? 0, per = v / ns.length;
    ns.forEach((n, i) => { slots[n - 1] = { n, circuitId: c.id, label: c.name, amps: c.amps, protection: c.protection, poles: c.poles, continued: i > 0, va: Math.round(per), leg: legOf(n), loadAmps: Math.round((v / c.volts) * 10) / 10 }; });
  };
  const legs = { A: 0, B: 0 };
  const two = l.circuits.filter((c) => c.poles === 2).sort((x, y) => (va.get(y.id) ?? 0) - (va.get(x.id) ?? 0) || y.amps - x.amps);
  for (const c of two) {
    for (let r = 1; r < total / 2; r++) {
      const lft = 2 * r - 1, rt = 2 * r;
      const pick = free(lft) && free(lft + 2) ? lft : free(rt) && free(rt + 2) ? rt : 0;
      if (pick) { take(c, [pick, pick + 2]); const h = (va.get(c.id) ?? 0) / 2; legs.A += h; legs.B += h; break; }
    }
  }
  // Single-pole: biggest load first onto the lighter leg; within a leg take the lowest free slot so the panel fills from the top.
  const one = l.circuits.filter((c) => c.poles === 1).map((c, i) => ({ c, i, v: va.get(c.id) ?? 0 }))
    .sort((x, y) => y.v - x.v || x.i - y.i);
  const placed: { c: Circuit; n: number; i: number }[] = [];
  for (const { c, i, v } of one) {
    const order: Leg[] = legs.A <= legs.B ? ["A", "B"] : ["B", "A"];
    let n = 0;
    for (const leg of order) { n = slots.find((s) => s.circuitId === null && s.leg === leg && !placed.some((p) => p.n === s.n))?.n ?? 0; if (n) { legs[leg] += v; break; } }
    if (n) placed.push({ c, n, i });
  }
  // Keep circuit order within each leg so the directory still reads top to bottom roughly in circuit number order.
  for (const leg of ["A", "B"] as Leg[]) {
    const mine = placed.filter((p) => legOf(p.n) === leg);
    const ns = mine.map((p) => p.n).sort((a, b) => a - b);
    mine.sort((a, b) => a.i - b.i).forEach((p, k) => take(p.c, [ns[k]]));
  }
  const rows = [] as Schedule["rows"];
  for (let r = 1; r <= total / 2; r++) rows.push({ row: r, leg: legOf(2 * r - 1), left: slots[2 * r - 2], right: slots[2 * r - 1] });
  const used = slots.filter((s) => s.circuitId).length;
  const legA = Math.round(slots.filter((s) => s.leg === "A").reduce((s, x) => s + x.va, 0));
  const legB = Math.round(slots.filter((s) => s.leg === "B").reduce((s, x) => s + x.va, 0));
  const totalVA = legA + legB;
  const imbalancePct = totalVA ? Math.round((Math.abs(legA - legB) / Math.max(legA, legB)) * 100) : 0;
  const warnings: string[] = [];
  // Continuous loads (water heater, EV, furnace) are held to 80% of the breaker; everything else only flags an overload.
  const CONTINUOUS = new Set(["Water htr", "EV", "Furnace"]);
  for (const c of l.circuits) {
    const amps = (va.get(c.id) ?? 0) / c.volts;
    const cont = c.deviceIds.some((i) => CONTINUOUS.has(devs.get(i)?.label ?? ""));
    if (c.kind === "sabc" || c.kind === "laundry" || c.kind === "bath") continue;
    if (amps > c.amps * (cont ? 0.8 : 1)) warnings.push(`${c.name}: estimated ${Math.round(amps)} A on a ${c.amps} A breaker is over ${cont ? "80% for a continuous load" : "its rating"}. Check the nameplate.`);
  }
  if (used > spaces) warnings.push(`${used} spaces needed; the ${spaces}-space panel is too small.`);
  if (imbalancePct > 20) warnings.push(`Legs are ${imbalancePct}% apart. Move a large single-pole circuit to the lighter leg.`);
  return { slots, rows, spaces: total, used, spare: total - used, legA, legB, totalVA, imbalancePct, warnings };
}

const cell = (s: SchedSlot) => (s.circuitId ? (s.continued ? "(2-pole, cont.)" : `${s.amps}A ${s.label}${s.protection && s.protection !== "Standard" ? ` [${s.protection}]` : ""}`) : "SPARE");
const q = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;

export function scheduleCsv(s: Schedule): string {
  const head = ["Slot", "Leg", "Circuit", "Breaker A", "Poles", "Protection", "Load VA", "Load A"];
  const lines = [head.join(",")];
  for (const x of s.slots) lines.push([x.n, x.leg, q(x.circuitId ? (x.continued ? `${x.label} (cont.)` : x.label) : "SPARE"), x.amps ?? "", x.circuitId ? x.poles : "", q(x.protection), x.va || "", x.circuitId && !x.continued ? x.loadAmps : ""].join(","));
  lines.push("", `Leg A VA,${s.legA}`, `Leg B VA,${s.legB}`, `Total VA,${s.totalVA}`, `Imbalance %,${s.imbalancePct}`, `Spaces used,${s.used} of ${s.spaces}`);
  return lines.join("\n");
}

export function scheduleText(s: Schedule): string {
  const rows = s.rows.map((r) => `${r.leg}  ${String(r.left.n).padStart(2)}  ${cell(r.left).padEnd(44)} ${String(r.left.va || "").padStart(6)} | ${String(r.right.n).padStart(2)}  ${cell(r.right).padEnd(44)} ${String(r.right.va || "").padStart(6)}`);
  return [...rows, "", `Leg A ${s.legA.toLocaleString()} VA · Leg B ${s.legB.toLocaleString()} VA · ${s.imbalancePct}% apart · ${s.used} of ${s.spaces} spaces`].join("\n");
}
