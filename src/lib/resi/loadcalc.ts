import type { Layout } from "./types";
import { area } from "./geom";
import { panelOf } from "./circuits";
import { editionOf, loadCite, rulesFor } from "./editions";

/**
 * Dwelling service load by the optional method (NEC 220.82, or 120.82 in the 2026 edition), paraphrased. Every number comes from the assumptions so a person can change it.
 * This is an estimating aid. A licensed electrician must confirm the calculation against the adopted code edition and the utility's requirements.
 */
export type LoadLine = { label: string; va: number; note: string; cite: string };
export type LoadCalc = {
  areaSf: number; lines: LoadLine[];
  generalVA: number; applianceVA: number; hvacVA: number; evVA: number;
  subtotalVA: number; firstKva: number; firstVA: number; remainderVA: number; demandVA: number;
  demandAmps: number; serviceAmps: number; panelSpaces: number; spacesUsed: number; notes: string[];
};

const SERVICES = [100, 125, 150, 200, 225, 300, 400];
const SPACES = [12, 16, 20, 24, 30, 32, 40, 42];
const NOT_LIVING = new Set(["garage", "porch", "basement"]);

/** `unit` is set when this is one dwelling of a duplex or multi-unit building: its service is sized from its own demand, with no single-family 200 A floor. */
export function loadCalc(l: Pick<Layout, "rooms" | "assumptions" | "circuits" | "devices">, o: { unit?: boolean } = {}): LoadCalc {
  const a = l.assumptions, ld = a.loads, ed = rulesFor(a);
  const notes: string[] = [];
  const inside = l.rooms.filter((r) => !NOT_LIVING.has(r.type)).reduce((s, r) => s + area(r.poly), 0);
  const areaSf = Math.round(inside * a.outsideAreaFactor);
  const lines: LoadLine[] = [];
  const add = (label: string, va: number, note: string, cite: string) => { if (va > 0) lines.push({ label, va: Math.round(va), note, cite: loadCite(cite, a) }); };

  add("General lighting and receptacles", areaSf * ed.lightingVaPerSf, `${areaSf} sq ft at ${ed.lightingVaPerSf} VA. Drawn rooms are inside dimensions, scaled by ${a.outsideAreaFactor}.`, "220.82(B)(1)");
  add("Small-appliance circuits (2)", 3000, "Two 20 A circuits at 1500 VA each.", "220.82(B)(2)");
  add("Laundry circuit", 1500, "One 20 A circuit.", "220.82(B)(2)");
  const generalVA = lines.reduce((s, x) => s + x.va, 0);

  const has = (label: string) => l.devices.some((d) => d.label === label);
  const app: [string, number, boolean][] = [
    ["Range", ld.range, a.range === "electric" && has("Range")], ["Dryer", ld.dryer, a.dryer === "electric" && has("Dryer")],
    ["Water heater", ld.waterHeater, a.waterHeater !== "gas" && has("Water htr")], ["Dishwasher", ld.dishwasher, a.dishwasher],
    ["Disposal", ld.disposal, a.disposal], ["Microwave or hood", ld.microwave, a.microwave],
    ["Furnace blower", ld.furnaceFan, a.hvac.furnace && !a.hvac.heatPumpOrElectricHeat], ["Sump pump", ld.sump, a.sumpPump],
  ];
  for (const [n, va, on] of app) if (on) add(n, va, "Nameplate (assumed, editable).", "220.82(B)(3)");
  const applianceVA = lines.reduce((s, x) => s + x.va, 0) - generalVA;

  // Heating or cooling: only the larger counts (220.60). Electric heat at 65% when fewer than four separately controlled units (220.82(C)).
  const cool = a.hvac.condenser ? ld.acVA : 0;
  const heat = a.hvac.heatPumpOrElectricHeat ? ld.heatKw * 1000 * 0.65 : 0;
  const hvacVA = Math.max(cool, heat);
  if (hvacVA > 0) add(heat > cool ? "Electric heat (65%)" : "Air conditioning", hvacVA, `Larger of cooling (${Math.round(cool)} VA) and heating (${Math.round(heat)} VA); the smaller is omitted.`, "220.60, 220.82(C)");
  let evVA = 0;
  if (a.ev) { evVA = Math.max(ed.evAfter ? 0 : 7200, 0.8 * a.evAmps * 240); add("EV charger", evVA, ed.evAfter ? "Nameplate at 100% (80% of the breaker size assumed), added after the 40% step." : "Larger of 7200 VA or nameplate (80% of the breaker size assumed).", ed.evAfter ? "220.82(D)" : editionOf(a) === "2023" ? "220.57" : "220.82(B)"); }

  const subtotalVA = lines.reduce((s, x) => s + x.va, 0);
  // 220.82(B): the first 10 kVA at 100% and the rest at 40% covers the general loads only. Heating or cooling is added after, at its own
  // percentage from 220.82(C) (cooling 100%, electric heat 65%), and never takes the 40%.
  // From 2026 the first step is 8 kVA and an EV charger is also added after, in full (120.82(B) and (D)).
  const after = hvacVA + (ed.evAfter ? evVA : 0), first = ed.firstKva * 1000;
  const general = subtotalVA - Math.round(hvacVA) - (ed.evAfter ? Math.round(evVA) : 0), firstVA = Math.min(general, first);
  const remainderVA = Math.max(0, general - first) * 0.4;
  const demandVA = Math.round(firstVA + remainderVA + after);
  const demandAmps = Math.round((demandVA / 240) * 10) / 10;
  // The code minimum is the smallest service at or above the demand. Contractors leave room to grow: demand at no more than 80% of the
  // service, and 200 A for a new house of any size (as the contractor takeoffs price them).
  const codeMin = SERVICES.find((s) => s >= demandAmps) ?? 400;
  // A unit of a duplex or multi-unit building is priced at the code minimum, as rental units usually are.
  const serviceAmps = o.unit ? codeMin : Math.max(SERVICES.find((s) => s >= demandAmps / 0.8) ?? 400, areaSf >= 1500 ? 200 : 0);
  if (demandAmps > 400) notes.push("Demand is above a 400 A service. This needs an engineered calculation.");
  if (serviceAmps > codeMin) notes.push(`The calculated demand needs at least a ${codeMin} A service. Priced at ${serviceAmps} A, leaving room to grow${o.unit ? "" : ", as most new homes are built"}. Change it if the job calls for less.`);
  if (evVA > 0 && !ed.evAfter) notes.push("The EV charger is counted with the general loads, so it takes the 40% step. The optional method does not name EV chargers, and some inspectors want them at 100%: ask before you size the service.");
  notes.push(`Worked out by the ${editionOf(a)} NEC. Verify against the adopted edition, local amendments, and the utility's rules. Existing-load and demand rules differ for service upgrades.`);

  const spacesUsed = l.circuits.reduce((s, c) => s + c.poles, 0);
  const need = Math.ceil(spacesUsed * (o.unit ? 1.15 : 1.25)); // a few spare spaces; a rental unit is usually built with fewer
  const panelSpaces = SPACES.find((s) => s >= need) ?? 42;
  if (need > 42) notes.push(`${spacesUsed} breaker spaces are needed. That is more than one 42-space panel; plan a subpanel.`);
  if (!panelOf(l)) notes.push("No panel has been placed on the plan.");
  return { areaSf, lines, generalVA, applianceVA, hvacVA, evVA, subtotalVA, firstKva: ed.firstKva, firstVA, remainderVA, demandVA, demandAmps, serviceAmps, panelSpaces, spacesUsed, notes };
}
