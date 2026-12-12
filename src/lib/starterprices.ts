import type { Kind } from "./takeoff";

/**
 * Starter installed prices for a commercial takeoff's items, so the Quantities table shows a budget number before the
 * contractor's own pricebook is applied. Each price is material plus labor hours at the labor rate, per item (EA) or per foot (LF).
 * Fixture tags (LF-1, L3E, B8…) are install labor only: the fixture's own price comes from the lighting quote.
 */
export type Starter = { mat: number; hrs: number; note: string };

const RULES: { re: RegExp; kinds: Kind[]; u: Starter }[] = [
  { re: /weather ?proof|\bWP\b/i, kinds: ["count"], u: { mat: 35, hrs: 0.6, note: "WP GFI receptacle, in-use cover" } },
  { re: /\bGFC?I\b|ground fault/i, kinds: ["count"], u: { mat: 22, hrs: 0.45, note: "GFI receptacle, box, ring, plate" } },
  { re: /double duplex|quad(plex)?\b/i, kinds: ["count"], u: { mat: 12, hrs: 0.55, note: "two duplexes, 2-gang box, plate" } },
  { re: /floor (box|core)|poke.?thru/i, kinds: ["count"], u: { mat: 140, hrs: 2, note: "floor box with power and data" } },
  { re: /\bdata\b|telephone|phone|voice|\bTV\b|rough.?in/i, kinds: ["count"], u: { mat: 6, hrs: 0.3, note: "box, ring, pull string" } },
  { re: /duplex|receptacle|outlet\b(?!.*data)/i, kinds: ["count"], u: { mat: 6, hrs: 0.35, note: "20 A duplex, box, ring, plate" } },
  { re: /junction|\bJ.?box\b|^J$/i, kinds: ["count"], u: { mat: 4, hrs: 0.25, note: "4\" box and cover" } },
  { re: /^EXIT|exit sign|^EX-?[A-Z]?\d/i, kinds: ["count"], u: { mat: 55, hrs: 0.75, note: "LED exit sign with battery" } },
  { re: /occupancy|vacancy|^OC-?\d|sensor/i, kinds: ["count"], u: { mat: 65, hrs: 0.6, note: "occupancy sensor" } },
  { re: /dimmer|^DIM-?\d|^DM-?\d/i, kinds: ["count"], u: { mat: 30, hrs: 0.4, note: "0-10 V dimmer" } },
  { re: /3.?way/i, kinds: ["count"], u: { mat: 8, hrs: 0.4, note: "3-way switch" } },
  { re: /switch|^SW-?\d|^\$$/i, kinds: ["count"], u: { mat: 4, hrs: 0.3, note: "20 A switch, box, plate" } },
  { re: /disconnect/i, kinds: ["count"], u: { mat: 120, hrs: 1.5, note: "30 A disconnect" } },
  { re: /\bEMT\b|conduit/i, kinds: ["length"], u: { mat: 1.1, hrs: 0.045, note: "3/4\" EMT with fittings, per foot" } },
  { re: /\bMC\b/i, kinds: ["length"], u: { mat: 1.3, hrs: 0.03, note: "12/2 MC, per foot" } },
  { re: /\bTHHN\b|wire/i, kinds: ["length"], u: { mat: 0.25, hrs: 0.006, note: "#12 THHN, per foot" } },
];
/** A fixture schedule tag: one to three letters, a number, maybe a suffix (LF-1, L3E, B8, D6LE, EX-B1 is an exit). */
const FIXTURE_TAG = /^[A-Z]{1,3}-?\d{1,3}[A-Z]{0,3}$/;

/** A panel schedule's breakers ("Breaker 20A 1-pole") and panelboards ("Panelboard 225A MCB, 42 circuits"), priced by size. */
function gearPrice(l: string): Starter | null {
  const b = l.match(/^Breaker (\d+)A (\d)-pole/i);
  if (b) {
    const a = +b[1]!, p = +b[2]!;
    if (p === 1) return { mat: a > 30 ? 25 : 14, hrs: 0.25, note: "1-pole bolt-on breaker" };
    if (p === 2) return { mat: a > 60 ? 160 : a > 30 ? 70 : 45, hrs: 0.4, note: "2-pole bolt-on breaker" };
    return { mat: a > 400 ? 4200 : a > 225 ? 1800 : a > 100 ? 650 : a > 60 ? 260 : 150, hrs: a > 225 ? 3 : a > 100 ? 1.5 : 0.6, note: "3-pole breaker" };
  }
  const pb = l.match(/^Panelboard\b\s*(\d{2,4})?.*?(\d+) circuits/i);
  if (pb) {
    const a = +(pb[1] ?? 225), n = +pb[2]!;
    if (a >= 800) return { mat: 14000, hrs: 40, note: "switchboard section, set and terminated" };
    return { mat: (a > 225 ? 2600 : a > 125 ? 1400 : 900) + (n > 42 ? 900 : 0), hrs: (a > 225 ? 14 : 10) + (n > 42 ? 6 : 0), note: "panelboard, set and terminated, breakers priced on their own rows" };
  }
  return null;
}

export function starterPrice(label: string, kind: Kind): Starter | null {
  const l = label.trim();
  if (kind === "count") { const g = gearPrice(l); if (g) return g; }
  for (const r of RULES) if (r.kinds.includes(kind) && r.re.test(l)) return r.u;
  if (kind === "count" && FIXTURE_TAG.test(l.toUpperCase())) return { mat: 0, hrs: 0.8, note: "fixture install labor; fixture from the lighting quote" };
  return null;
}

/** Installed unit cost at a labor rate, rounded to cents. */
export const starterCost = (s: Starter, laborRate: number) => Math.round((s.mat + s.hrs * laborRate) * 100) / 100;
