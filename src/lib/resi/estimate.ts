import type { OutRow, Outputs } from "./output";

/**
 * Quick budget estimate from the takeoff quantities. Starter unit prices and labor hours only, for a first number on site;
 * the real price comes from the contractor's own pricebook in Preconexa (Send to Preconexa). Every unit is editable.
 */
export type Unit = { mat: number; hrs: number };
export type PriceBook = Record<string, Unit>;
export type EstLine = { section: OutRow["section"]; label: string; qty: number; unit: string; mat: number; hrs: number; matTotal: number; hrsTotal: number; priced: boolean };
export type Estimate = { lines: EstLine[]; material: number; hours: number; labor: number; subtotal: number; overhead: number; profit: number; total: number; unpriced: string[] };
export type EstSettings = { laborRate: number; overheadPct: number; profitPct: number; book: PriceBook };

const DEVICES: PriceBook = {
  "Duplex receptacle": { mat: 3, hrs: 0.3 }, "GFCI receptacle": { mat: 22, hrs: 0.4 }, "Weatherproof GFCI receptacle": { mat: 35, hrs: 0.6 },
  "240V receptacle": { mat: 15, hrs: 0.75 }, "Dedicated receptacle": { mat: 4, hrs: 0.3 }, Switch: { mat: 3, hrs: 0.3 }, "3-way switch": { mat: 6, hrs: 0.4 },
  "Dimmer switch": { mat: 25, hrs: 0.4 }, "Light outlet": { mat: 0, hrs: 0.5 }, "Recessed light": { mat: 25, hrs: 0.6 }, "Exterior light outlet": { mat: 0, hrs: 0.6 },
  "Exhaust fan": { mat: 60, hrs: 1 }, "Ceiling fan outlet": { mat: 15, hrs: 1 }, "Smoke alarm": { mat: 25, hrs: 0.4 }, "Smoke/CO alarm": { mat: 45, hrs: 0.4 },
  "CO alarm": { mat: 35, hrs: 0.3 }, Disconnect: { mat: 40, hrs: 1 }, "Junction box": { mat: 3, hrs: 0.25 }, "Data outlet": { mat: 8, hrs: 0.4 },
  "TV outlet": { mat: 8, hrs: 0.4 }, Thermostat: { mat: 0, hrs: 0.25 }, Doorbell: { mat: 25, hrs: 0.5 },
  Panel: { mat: 0, hrs: 0 }, // priced on the Panel row
  "Device box": { mat: 1, hrs: 0 }, "Cover plate": { mat: 0.6, hrs: 0.05 }, "Fixture box": { mat: 3, hrs: 0 },
};
const WIRE_PER_FT: Record<string, number> = { "14/2": 0.55, "12/2": 0.85, "14/3": 0.8, "12/3": 1.2, "10/2": 1.4, "10/3": 2.1, "8/2": 2.4, "8/3": 3.2, "6/2": 3.8, "6/3": 5 };
const WIRE_HRS_PER_FT = 0.01;

export const defaultEstSettings = (): EstSettings => ({ laborRate: 85, overheadPct: 10, profitPct: 15, book: {} });

/** Starter price for a row, by label. Wire, breakers and panels are priced from what the label says. */
export function starterUnit(r: Pick<OutRow, "section" | "label">): Unit | null {
  if (DEVICES[r.label]) return DEVICES[r.label];
  if (r.section === "Wire") {
    const m = r.label.match(/^(\d+\/\d)/); const per = m ? WIRE_PER_FT[m[1]] : undefined;
    return per === undefined ? null : { mat: /MC/.test(r.label) ? per * 1.6 : per, hrs: WIRE_HRS_PER_FT };
  }
  if (r.section === "Breakers") {
    const two = /2-pole/.test(r.label), amps = +(r.label.match(/^(\d+)A/)?.[1] ?? 20);
    const mat = /AFCI\/GFCI/.test(r.label) ? 58 : /AFCI|GFCI/.test(r.label) ? (two ? 110 : 46) : two ? (amps >= 50 ? 28 : 18) : 8;
    return { mat, hrs: two ? 0.3 : 0.2 };
  }
  if (r.section === "Panel" && /meter socket/.test(r.label)) { const amps = +(r.label.match(/^(\d+)/)?.[1] ?? 200); return { mat: amps > 200 ? 450 : amps >= 200 ? 120 : 80, hrs: 2 }; }
  if (r.section === "Panel" && /meter pedestal/.test(r.label)) { const n = +(r.label.match(/(\d+) positions/)?.[1] ?? 2); return { mat: 250 + 160 * n, hrs: 2 + 1.5 * n }; }
  if (r.section === "Panel" && /entrance cable/.test(r.label)) { const big = /kcmil/.test(r.label), mid = /4\/0/.test(r.label); return { mat: big ? 12 : mid ? 6 : 3, hrs: 0.06 }; }
  if (r.section === "Panel" && /outdoor (service|emergency) disconnect/.test(r.label)) return +(r.label.match(/^(\d+)/)?.[1] ?? 200) > 200 ? { mat: 650, hrs: 3 } : { mat: 220, hrs: 2 };
  if (r.section === "Panel" && /surge protector/.test(r.label)) return { mat: 90, hrs: 0.75 };
  if (r.section === "Panel" && /ground rod/i.test(r.label)) return { mat: 25, hrs: 0.75 };
  if (r.section === "Panel" && /electrode conductor/.test(r.label)) { const m = r.label.match(/#(\d)/); return { mat: m ? ({ 2: 4.5, 4: 3, 6: 1.8, 8: 1.1 } as Record<string, number>)[m[1]] ?? 3 : 7, hrs: 0.02 }; }
  if (r.section === "Panel" && /bonding/.test(r.label)) return { mat: 30, hrs: 1 };
  if (r.section === "Panel") {
    const amps = +(r.label.match(/^(\d+) A/)?.[1] ?? 200);
    return { mat: amps >= 400 ? 1500 : amps >= 200 ? 420 : amps >= 150 ? 330 : 260, hrs: amps >= 200 ? 8 : 6 };
  }
  return null;
}

export function quickEstimate(out: Pick<Outputs, "rows">, s: EstSettings): Estimate {
  const lines: EstLine[] = []; const unpriced: string[] = [];
  for (const r of out.rows) {
    const u = s.book[r.label] ?? starterUnit(r);
    if (!u) unpriced.push(r.label);
    const mat = u?.mat ?? 0, hrs = u?.hrs ?? 0;
    lines.push({ section: r.section, label: r.label, qty: r.qty, unit: r.unit, mat, hrs, matTotal: Math.round(mat * r.qty * 100) / 100, hrsTotal: Math.round(hrs * r.qty * 100) / 100, priced: !!u });
  }
  const material = Math.round(lines.reduce((t, l) => t + l.matTotal, 0));
  const hours = Math.round(lines.reduce((t, l) => t + l.hrsTotal, 0) * 10) / 10;
  const labor = Math.round(hours * s.laborRate);
  const subtotal = material + labor;
  const overhead = Math.round((subtotal * s.overheadPct) / 100);
  const profit = Math.round(((subtotal + overhead) * s.profitPct) / 100);
  return { lines, material, hours, labor, subtotal, overhead, profit, total: subtotal + overhead + profit, unpriced };
}

const q = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
export function estimateCsv(e: Estimate, s: EstSettings): string {
  const out = ["section,item,quantity,unit,unit material,material,unit hours,hours"];
  for (const l of e.lines) out.push([q(l.section), q(l.label), l.qty, l.unit, l.mat, l.matTotal, l.hrs, l.hrsTotal].join(","));
  out.push("", `Material,,,,,${e.material}`, `Labor hours,,,,,,,${e.hours}`, `Labor at $${s.laborRate}/hr,,,,,${e.labor}`,
    `Overhead ${s.overheadPct}%,,,,,${e.overhead}`, `Profit ${s.profitPct}%,,,,,${e.profit}`, `Total,,,,,${e.total}`,
    "", q("Starter prices for a budget number. Fixtures by owner. Use Send to Preconexa to price from your own pricebook."));
  return out.join("\n");
}
