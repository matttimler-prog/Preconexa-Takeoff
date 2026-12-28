import type { Assumptions, Device } from "./types";

/**
 * What differs between NEC editions, in one place. Everything that depends on the edition (breaker protection, devices, service gear,
 * load calculation, citations, the assistant's rules, the directory PDF) reads this table.
 * Paraphrased from public summaries of the code (IAEI, EC&M, Electrical Contractor, state change lists), not code text.
 * Only differences found in those sources are here. States amend these rules: check the adopted code and the inspector.
 */
export type Edition = "2017" | "2020" | "2023" | "2026";
export const EDITIONS: Edition[] = ["2026", "2023", "2020", "2017"];

export type EditionRules = {
  /** Loads (by device label) whose circuit needs GFCI. */
  gfciLoads: RegExp;
  /** 2020 on: every receptacle in a basement, finished or not (210.8(A)(5)). Earlier: unfinished basements only. */
  finishedBasementGfci: boolean;
  /** 2020 on: outlets outdoors on circuits up to this size need GFCI, which reaches an A/C unit (210.8(F)). 0 = no such rule. */
  outdoorOutletAmps: number;
  /** Island and peninsula receptacles: one is enough, sized by area, or none required but provisions for one. */
  island: "one" | "by-area" | "provisions";
  surge: boolean; // 230.67
  disconnect: "none" | "emergency" | "service"; // 230.85 (2020, 2023); 230.70(A)(1) in 2026
  lightingVaPerSf: number; firstKva: number; evAfter: boolean; // optional method, 220.82 or 120.82
  loadArticle: 220 | 120;
  dishwasherCite: string;
  changes: string[];
};

const BASE_2023 = /^(dishwasher|sump|range|oven|wall oven|cooktop|dryer|microwave|disposal|fridge|refrigerator|opener|ev)\b/i;
const HVAC = "Outdoor A/C: GFCI is called for on its circuit. The break for A/C equipment ran out September 1, 2026, and many states have amended this rule, so it is a switch below, off until you turn it on.";
const SERVICE = "Service: a whole-house surge protector and an outdoor emergency disconnect are required and are in the quantities.";

export const RULES: Record<Edition, EditionRules> = {
  "2017": {
    gfciLoads: /^(dishwasher|sump|opener|ev)\b/i, finishedBasementGfci: false, outdoorOutletAmps: 0, island: "one", surge: false, disconnect: "none",
    lightingVaPerSf: 3, firstKva: 10, evAfter: false, loadArticle: 220, dishwasherCite: "210.8(D)",
    changes: [
      "GFCI covers 120 V, 15 and 20 A receptacles only: baths, garage, outdoors, unfinished basement, kitchen counters, laundry, and within 6 ft of a sink. The dishwasher is included; the dryer, range, microwave and refrigerator are not.",
      "Island: one receptacle.",
      "Service: no surge protector or outdoor emergency disconnect required, so neither is priced.",
      "Load: first 10 kVA at 100%, the rest at 40%, lighting at 3 VA per sq ft.",
    ],
  },
  "2020": {
    gfciLoads: /^(dishwasher|sump|dryer|disposal|opener|ev)\b/i, finishedBasementGfci: true, outdoorOutletAmps: 50, island: "by-area", surge: true, disconnect: "emergency",
    lightingVaPerSf: 3, firstKva: 10, evAfter: false, loadArticle: 220, dishwasherCite: "422.5(A)",
    changes: [
      "GFCI reaches 240 V receptacles too, so the dryer in a laundry area needs it, and every basement receptacle, finished or not.",
      "The range, microwave and refrigerator need GFCI only within 6 ft of the sink. The plan can't tell, so they are not marked: check them.",
      "Island: one receptacle for the first 9 sq ft of top and one more for each 18 sq ft after that.",
      HVAC, SERVICE,
      "Load: first 10 kVA at 100%, the rest at 40%, lighting at 3 VA per sq ft.",
    ],
  },
  "2023": {
    gfciLoads: BASE_2023, finishedBasementGfci: true, outdoorOutletAmps: 50, island: "provisions", surge: true, disconnect: "emergency",
    lightingVaPerSf: 3, firstKva: 10, evAfter: false, loadArticle: 220, dishwasherCite: "210.8(D)",
    changes: [
      "GFCI on every kitchen receptacle and on ranges, ovens, cooktops, dryers, microwaves, dishwashers and sump pumps, plus every basement receptacle.",
      "Island: a receptacle is no longer required, but you must leave provisions to add one. One is still drawn; delete it if you won't install it.",
      HVAC, SERVICE,
      "Load: first 10 kVA at 100%, the rest at 40%, lighting at 3 VA per sq ft.",
    ],
  },
  "2026": {
    gfciLoads: BASE_2023, finishedBasementGfci: true, outdoorOutletAmps: 60, island: "provisions", surge: true, disconnect: "service",
    lightingVaPerSf: 2, firstKva: 8, evAfter: true, loadArticle: 120, dishwasherCite: "210.8(D)",
    changes: [
      "Load rules moved to Article 120: lighting at 2 VA per sq ft, first 8 kVA at 100% and the rest at 40%, and an EV charger at its full rating on top.",
      "GFCI indoors and islands follow the 2023 rules. No receptacles in the 24 in below a countertop.",
      "Outdoor A/C: GFCI up to 60 A, or the new Class C type made for HVAC. Many states have amended this rule, so it is a switch below, off until you turn it on.",
      "Service: the outdoor service disconnect replaces the separate emergency disconnect. It and a whole-house surge protector are in the quantities.",
    ],
  },
};

/** The job's edition. Layouts saved before the setting worked carry an old `edition` value that never did anything; they stay on 2023. */
export const editionOf = (a: Pick<Assumptions, "nec">): Edition => (a.nec && RULES[a.nec] ? a.nec : "2023");
export const rulesFor = (a: Pick<Assumptions, "nec">): EditionRules => RULES[editionOf(a)];

/** A load section number in the job's edition: 220.82 became 120.82 in 2026. */
export const loadCite = (cite: string, a: Pick<Assumptions, "nec">): string => (rulesFor(a).loadArticle === 120 ? cite.replace(/\b220\./g, "120.") : cite);

const HARDWIRED = /^(furnace|water htr|a\/c)/i;
/** Does this device's circuit need GFCI for what it is or where it is, beyond the flag its room gave it? `basement` = its room is below grade. */
export function needsGfci(d: Device, a: Pick<Assumptions, "nec" | "acGfci">, basement: boolean): boolean {
  if (d.kind.startsWith("switch")) return false;
  const r = rulesFor(a), label = d.label ?? "";
  if (r.gfciLoads.test(label) && (d.amps ?? 20) <= 60) return true;
  if (d.kind === "disconnect") return !!a.acGfci && r.outdoorOutletAmps > 0 && /^a\/c/i.test(label) && (d.amps ?? 30) <= r.outdoorOutletAmps;
  return basement && r.finishedBasementGfci && d.kind.startsWith("receptacle") && !HARDWIRED.test(label);
}

/** Island receptacles for a top of `sf` square feet. */
export const islandCount = (sf: number, r: EditionRules): number => (r.island === "by-area" ? 1 + Math.max(0, Math.ceil((sf - 9) / 18)) : 1);
