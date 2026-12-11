// End-to-end back-test: read a plan page, find rooms, lay out devices and circuits, then write the load calc,
// panel schedule, quantities and circuiting schematic. Usage:
//   [BT_DRAWN=1] BT_LIB=1 npx vite-node tools/backtest/estimate.ts <plan.pdf> <page> <feetPerPaperInch> <outDir>
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { detect } from "./rooms";
import { defaultAssumptions } from "../../src/lib/resi/types";
import { newLayout } from "../../src/lib/resi/rules";
import { loadCalc } from "../../src/lib/resi/loadcalc";
import { buildSchedule, scheduleCsv, scheduleText } from "../../src/lib/resi/schedule";
import { circuitSchematicSvg } from "../../src/lib/resi/schematic";
import { layoutOutputs, outputsCsv } from "../../src/lib/resi/output";
import { defaultEstSettings, estimateCsv, quickEstimate } from "../../src/lib/resi/estimate";
import { layoutFromDrawn } from "../../src/lib/resi/drawn";
import { readDrawn } from "./drawn";
import { unitLayouts } from "../../src/lib/resi/units";

const [file, pg, fpi, outDir] = process.argv.slice(2).filter((a) => a !== "--");
const t0 = Date.now();
const d = await detect(file, +pg, +fpi);
mkdirSync(outDir, { recursive: true });
const asm = { ...defaultAssumptions(), canLights: !!process.env.BT_CANS || !!process.env.BT_ALLCANS, allCans: !!process.env.BT_ALLCANS, ceilingFans: !!process.env.BT_FANS, lowVoltage: !!process.env.BT_LV, ...(process.env.BT_GAP ? { receptacleGapFt: +process.env.BT_GAP } : {}) };
// BT_DRAWN=1 takes the devices the designer drew (stamps matched to the sheet's legend) instead of generating them.
const drawn = process.env.BT_DRAWN ? await readDrawn(file, +pg) : null;
if (drawn) console.log(`drawn: ${drawn.stamps} stamps, ${drawn.result.samples.length} legend rows, ${drawn.result.symbols.filter((x) => x.kind).length} matched, ${drawn.result.symbols.filter((x) => !x.kind).length} unmatched`);
const l = drawn && drawn.result.samples.length ? layoutFromDrawn(d.rooms, drawn.result, d.ft, asm) : newLayout(d.rooms, asm);
const lc = loadCalc(l);
const s = buildSchedule(l, lc.panelSpaces);
const out = layoutOutputs(l);
writeFileSync(join(outDir, "schedule.txt"), scheduleText(s));
writeFileSync(join(outDir, "schedule.csv"), scheduleCsv(s));
writeFileSync(join(outDir, "quantities.csv"), outputsCsv(out));
const est = quickEstimate(out, defaultEstSettings());
writeFileSync(join(outDir, "budget.csv"), estimateCsv(est, defaultEstSettings()));
writeFileSync(join(outDir, "schematic.svg"), circuitSchematicSvg(l, s, { title: file.split("/").pop() }));
if (process.env.BT_JSON) writeFileSync(join(outDir, "layout.json"), JSON.stringify({ ft: d.ft, rooms: l.rooms, devices: l.devices }));
const count = (k: string) => l.devices.filter((x) => x.kind === k).length;
console.log(`${d.rooms.length} rooms, ${l.devices.length} devices, ${l.circuits.length} circuits in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
console.log(Object.entries(l.devices.reduce((m: Record<string, number>, x) => ((m[x.kind] = (m[x.kind] ?? 0) + 1), m), {})).map(([k, v]) => `${k} ${v}`).join(", "));
console.log(`cans ${count("light-recessed")}, fans ${count("fan-ceiling")}, exhaust ${count("fan-exhaust")}`);
console.log(`receptacles ${l.devices.filter((x) => x.kind.startsWith("receptacle")).length}, switches ${count("switch") + count("switch-3way") + count("switch-dimmer")}, lights ${count("light") + count("light-recessed") + count("light-exterior")}, smoke ${count("smoke") + count("smoke-co")}`);
const parts = unitLayouts(l);
if (parts.length > 1) for (const p of parts) {
  const ulc = loadCalc(p.layout, { unit: true }), us = buildSchedule(p.layout, ulc.panelSpaces);
  writeFileSync(join(outDir, `schedule-unit${p.unit}.txt`), scheduleText(us));
  writeFileSync(join(outDir, `schematic-unit${p.unit}.svg`), circuitSchematicSvg(p.layout, us, { title: `${file.split("/").pop()} unit ${p.unit}` }));
  console.log(`unit ${p.unit}: ${p.layout.rooms.length} rooms (${p.layout.rooms.filter((r) => /kitchen|garage|bed/.test(r.type)).map((r) => r.name).join(", ")}), ${p.layout.devices.length} devices, service ${ulc.serviceAmps} A, panel ${us.used}/${us.spaces}`);
}
console.log(`service ${lc.serviceAmps} A, demand ${lc.demandAmps} A, panel ${s.used}/${s.spaces}, legs A ${s.legA} B ${s.legB} (${s.imbalancePct}% apart)`);
console.log(`budget: material $${est.material}, ${est.hours} hrs, total $${est.total}`);
for (const w of [...s.warnings, ...out.warnings].slice(0, 8)) console.log("warn:", w);
if (process.env.BT_ROOMS) for (const r of d.rooms) {
  const ds = l.devices.filter((x) => x.roomId === r.id);
  const m: Record<string, number> = {};
  for (const x of ds) m[x.kind] = (m[x.kind] ?? 0) + 1;
  console.log(`  ${r.name} (${r.type}, ${Math.round(Math.abs(r.poly.reduce((s, p, i, a) => s + p.x * a[(i + 1) % a.length].y - a[(i + 1) % a.length].x * p.y, 0) / 2))} sf, ${r.openings.length} openings): ${Object.entries(m).map(([k, v]) => `${k} ${v}`).join(", ")}`);
}
