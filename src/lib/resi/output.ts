import type { Circuit, Device, DeviceKind, Layout, Pt } from "./types";
import { loadCalc } from "./loadcalc";
import { buildDirectory } from "./directory";
import { circuitUnit, manhattan, panelOf, panelPoint } from "./circuits";
import { unitLayouts } from "./units";
import { rulesFor } from "./editions";

/** Labels match the Takeoff tool chest where one exists, so rows land on the same pricebook items. */
export const DEVICE_LABEL: Record<DeviceKind, string> = {
  receptacle: "Duplex receptacle", "receptacle-gfci": "GFCI receptacle", "receptacle-240": "240V receptacle", "receptacle-weatherproof": "Weatherproof GFCI receptacle",
  "receptacle-dedicated": "Dedicated receptacle", switch: "Switch", "switch-3way": "3-way switch", "switch-dimmer": "Dimmer switch",
  light: "Light outlet", "light-recessed": "Recessed light", "light-exterior": "Exterior light outlet", "fan-exhaust": "Exhaust fan", "fan-ceiling": "Ceiling fan outlet",
  smoke: "Smoke alarm", "smoke-co": "Smoke/CO alarm", co: "CO alarm", panel: "Panel", disconnect: "Disconnect", junction: "Junction box",
  data: "Data outlet", tv: "TV outlet", thermostat: "Thermostat", doorbell: "Doorbell",
};
export const SWITCHLIKE = new Set<DeviceKind>(["receptacle", "receptacle-gfci", "receptacle-240", "receptacle-weatherproof", "receptacle-dedicated", "switch", "switch-3way", "switch-dimmer", "data", "tv", "thermostat", "doorbell"]);
export const FIXTURE = new Set<DeviceKind>(["light", "light-recessed", "light-exterior", "fan-exhaust", "fan-ceiling", "smoke", "smoke-co", "co"]);

export const hasDeviceBox = (d: { kind: DeviceKind }) => SWITCHLIKE.has(d.kind) && d.kind !== "thermostat";

export type OutRow = { section: "Devices" | "Boxes and plates" | "Wire" | "Breakers" | "Panel"; label: string; qty: number; unit: string; note?: string };

export type Outputs = {
  rows: OutRow[];
  wire: { spec: string; planFt: number; allowanceFt: number; wasteFt: number; totalFt: number }[];
  breakers: { label: string; qty: number; poles: 1 | 2; amps: number; type: string }[];
  panel: { spaces: number; mainAmps: number; used: number; spare: number };
  warnings: string[];
};

/** Service entrance cable (aluminum SER) and grounding electrode conductor (copper) by service size, the common residential picks. */
const SERVICE_GEAR: Record<number, { ser: string; gec: string }> = {
  100: { ser: "2-2-2-4 Al SER", gec: "#8 Cu" }, 125: { ser: "1/0-1/0-1/0-2 Al SER", gec: "#6 Cu" }, 150: { ser: "2/0-2/0-2/0-1 Al SER", gec: "#6 Cu" },
  200: { ser: "4/0-4/0-4/0-2/0 Al SER", gec: "#4 Cu" }, 225: { ser: "250 kcmil Al SER", gec: "#4 Cu" }, 300: { ser: "350 kcmil Al SER", gec: "#2 Cu" }, 400: { ser: "600 kcmil Al SER", gec: "1/0 Cu" },
};

const breakerLabel = (c: Circuit) => `${c.amps}A ${c.poles}-pole ${c.protection === "Standard" ? "breaker" : `${c.protection} breaker`}`;

/** Cable length split into plan length (what a person could trace on the drawing) and the vertical allowance, so a takeoff can show both. */
export function circuitFootage(c: Circuit, devs: Map<string, Device>, panel: Pt, ceilingFt: number, dropFt?: number): { planFt: number; allowanceFt: number } {
  const ids = c.deviceIds.filter((i) => devs.has(i));
  if (!ids.length) return { planFt: 0, allowanceFt: 0 };
  let plan = manhattan(panel, devs.get(ids[0])!.at);
  for (let i = 1; i < ids.length; i++) plan += manhattan(devs.get(ids[i - 1])!.at, devs.get(ids[i])!.at);
  return { planFt: plan, allowanceFt: ceilingFt + 2 + (dropFt ?? ceilingFt / 2 + 1) * ids.length };
}

export function layoutOutputs(l: Layout): Outputs {
  const a = l.assumptions, warnings: string[] = [];
  const rows: OutRow[] = [];
  const counts = new Map<string, number>();
  for (const d of l.devices) counts.set(DEVICE_LABEL[d.kind], (counts.get(DEVICE_LABEL[d.kind]) ?? 0) + 1);
  for (const [label, qty] of [...counts].sort((x, y) => x[0].localeCompare(y[0]))) rows.push({ section: "Devices", label, qty, unit: "EA" });
  const boxes = l.devices.filter(hasDeviceBox).length;
  const fixtures = l.devices.filter((d) => FIXTURE.has(d.kind)).length;
  if (boxes) rows.push({ section: "Boxes and plates", label: "Device box", qty: boxes, unit: "EA", note: "One per switch, receptacle or low-voltage outlet. Ganging not applied." });
  if (boxes) rows.push({ section: "Boxes and plates", label: "Cover plate", qty: boxes, unit: "EA" });
  if (fixtures) rows.push({ section: "Boxes and plates", label: "Fixture box", qty: fixtures, unit: "EA" });

  const devs = new Map(l.devices.map((d) => [d.id, d]));
  if (!panelOf(l)) warnings.push("No panel on the plan: cable lengths use a guess for where the panel is.");
  const bySpec = new Map<string, { plan: number; allow: number }>();
  for (const c of l.circuits) {
    const f = circuitFootage(c, devs, panelPoint(l, circuitUnit(c, l)), a.ceilingFt, a.dropAllowanceFt);
    const cur = bySpec.get(c.wire) ?? { plan: 0, allow: 0 };
    cur.plan += f.planFt; cur.allow += f.allowanceFt; bySpec.set(c.wire, cur);
    for (const w of c.warnings ?? []) warnings.push(`${c.id} ${c.name}: ${w}`);
  }
  const wire = [...bySpec].sort((x, y) => x[0].localeCompare(y[0])).map(([spec, v]) => {
    const base = v.plan + v.allow, waste = base * a.wasteFraction;
    return { spec, planFt: Math.round(v.plan), allowanceFt: Math.round(v.allow), wasteFt: Math.round(waste), totalFt: Math.round(base + waste) };
  });
  for (const w of wire) rows.push({ section: "Wire", label: w.spec, qty: w.totalFt, unit: "LF", note: `${w.planFt} ft along the plan + ${w.allowanceFt} ft vertical and home-run allowance + ${Math.round(a.wasteFraction * 100)}% waste` });

  const bk = new Map<string, { qty: number; poles: 1 | 2; amps: number; type: string }>();
  for (const c of l.circuits) { const k = breakerLabel(c); const cur = bk.get(k) ?? { qty: 0, poles: c.poles, amps: c.amps, type: c.protection }; cur.qty++; bk.set(k, cur); }
  const breakers = [...bk].sort((x, y) => x[1].poles - y[1].poles || x[1].amps - y[1].amps || x[0].localeCompare(y[0])).map(([label, v]) => ({ label, ...v }));
  for (const b of breakers) rows.push({ section: "Breakers", label: b.label, qty: b.qty, unit: "EA" });

  // One service per dwelling unit. A duplex or multi-unit building gets a panel per unit and one group meter with a position for each.
  const parts = unitLayouts(l), multi = parts.length > 1;
  const svcs = parts.map((p) => { const lc = loadCalc(p.layout, { unit: multi }); return { unit: p.unit, lc, dir: buildDirectory(p.layout.circuits, lc.panelSpaces) }; });
  const panelRows = new Map<string, { qty: number; notes: string[] }>();
  for (const x of svcs) {
    const k = `${x.lc.serviceAmps} A main breaker panel, ${x.dir.spaces} space`, cur = panelRows.get(k) ?? { qty: 0, notes: [] };
    cur.qty++; cur.notes.push(`${multi ? `Unit ${x.unit}: d` : "D"}emand ${x.lc.demandAmps} A. ${x.dir.spare} spare spaces.`); panelRows.set(k, cur);
  }
  for (const [label, v] of panelRows) rows.push({ section: "Panel", label, qty: v.qty, unit: "EA", note: v.notes.join(" ") });
  // The service itself: meter, entrance cable, grounding and bonding. Sizes follow the service; lengths are a starting allowance.
  const top = Math.max(...svcs.map((x) => x.lc.serviceAmps)), svc = SERVICE_GEAR[top] ?? SERVICE_GEAR[200], n = svcs.length;
  if (multi) rows.push({ section: "Panel", label: `Group meter pedestal, ${n} positions`, qty: 1, unit: "EA", note: `One meter per unit (${svcs.map((x) => `unit ${x.unit} ${x.lc.serviceAmps} A`).join(", ")}). The house service and who supplies the pedestal go by the utility's rules.` });
  else rows.push({ section: "Panel", label: `${top} A meter socket`, qty: 1, unit: "EA", note: "Overhead or underground and who supplies it go by the utility's rules (assumed contractor-furnished)." });
  const ed = rulesFor(a);
  // One- and two-family dwellings only; a bigger building's service disconnects follow its own rules.
  if (ed.disconnect !== "none" && n <= 2) rows.push({ section: "Panel", label: `${top} A outdoor ${ed.disconnect === "service" ? "service" : "emergency"} disconnect`, qty: n, unit: "EA", note: `Readily accessible outside, marked as the emergency disconnect (${ed.disconnect === "service" ? "230.70(A)(1)" : "230.85"}). A meter-main covers it: delete the price here if you use one.` });
  if (ed.surge) rows.push({ section: "Panel", label: "Whole-house surge protector", qty: n, unit: "EA", note: "Type 1 or 2, in or next to the service equipment (230.67)." });
  rows.push({ section: "Panel", label: `Service entrance cable ${svc.ser}`, qty: 25 * n, unit: "LF", note: `Meter to panel, 25 ft allowance${multi ? " per unit" : ""}. Change it to the actual run.` });
  rows.push({ section: "Panel", label: "Ground rod 5/8 in x 8 ft with clamp", qty: 2 * n, unit: "EA", note: `Two rods${multi ? " per unit" : ""} unless one tests at 25 ohms or less (250.53(A)(2)).` });
  rows.push({ section: "Panel", label: `Grounding electrode conductor ${svc.gec}`, qty: 30 * n, unit: "LF", note: "Sized from the service conductors (250.66). 30 ft allowance each." });
  rows.push({ section: "Panel", label: "Water and gas pipe bonding", qty: n, unit: "LOT", note: "Bond the metal water piping and gas piping (250.104)." });
  const dirAll = { spaces: svcs.reduce((t, x) => t + x.dir.spaces, 0), used: svcs.reduce((t, x) => t + x.dir.used, 0), spare: svcs.reduce((t, x) => t + x.dir.spare, 0) };
  return { rows, wire, breakers, panel: { spaces: dirAll.spaces, mainAmps: top, used: dirAll.used, spare: dirAll.spare }, warnings };
}

export function outputsCsv(o: Outputs): string {
  const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
  return ["section,item,quantity,unit,note", ...o.rows.map((r) => [esc(r.section), esc(r.label), r.qty, r.unit, esc(r.note ?? "")].join(","))].join("\n");
}
