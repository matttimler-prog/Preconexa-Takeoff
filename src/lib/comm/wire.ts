/** Conductor, conduit and breaker tables for commercial work. Copper THHN/THWN-2, 75 °C terminations, EMT. Paraphrased from NEC 310.16, 250.122 and Chapter 9. */
export const STD_OCP = [15, 20, 25, 30, 35, 40, 45, 50, 60, 70, 80, 90, 100, 110, 125, 150, 175, 200, 225, 250, 300, 350, 400, 450, 500, 600, 700, 800, 1000, 1200, 1600, 2000, 2500, 3000, 4000];
export const nextStd = (a: number) => STD_OCP.find((s) => s >= a - 1e-6) ?? 4000;

type Row = { s: string; amp: number; cm: number; area: number };
export const CU: Row[] = [
  { s: "12", amp: 25, cm: 6530, area: 0.0133 }, { s: "10", amp: 35, cm: 10380, area: 0.0211 }, { s: "8", amp: 50, cm: 16510, area: 0.0366 }, { s: "6", amp: 65, cm: 26240, area: 0.0507 },
  { s: "4", amp: 85, cm: 41740, area: 0.0824 }, { s: "3", amp: 100, cm: 52620, area: 0.0973 }, { s: "2", amp: 115, cm: 66360, area: 0.1158 }, { s: "1", amp: 130, cm: 83690, area: 0.1562 },
  { s: "1/0", amp: 150, cm: 105600, area: 0.1855 }, { s: "2/0", amp: 175, cm: 133100, area: 0.2223 }, { s: "3/0", amp: 200, cm: 167800, area: 0.2679 }, { s: "4/0", amp: 230, cm: 211600, area: 0.3237 },
  { s: "250", amp: 255, cm: 250000, area: 0.397 }, { s: "300", amp: 285, cm: 300000, area: 0.4608 }, { s: "350", amp: 310, cm: 350000, area: 0.5242 }, { s: "400", amp: 335, cm: 400000, area: 0.5863 },
  { s: "500", amp: 380, cm: 500000, area: 0.7073 }, { s: "600", amp: 420, cm: 600000, area: 0.8676 },
];
/** Small conductors are held to 20 A (#12) and 30 A (#10) by 240.4(D). */
const usable = (r: Row) => (r.s === "12" ? 20 : r.s === "10" ? 30 : r.amp);
const EGC: [number, string][] = [[20, "12"], [60, "10"], [100, "8"], [200, "6"], [300, "4"], [400, "3"], [500, "2"], [600, "1"], [800, "1/0"], [1000, "2/0"], [1200, "3/0"], [1600, "4/0"], [2000, "250"], [2500, "350"], [3000, "400"], [4000, "500"]];
export const egcFor = (ocp: number) => EGC.find(([a]) => ocp <= a)?.[1] ?? "500";
const EMT: [string, number][] = [["1/2\"", 0.122], ["3/4\"", 0.213], ["1\"", 0.346], ["1-1/4\"", 0.598], ["1-1/2\"", 0.814], ["2\"", 1.342], ["2-1/2\"", 2.343], ["3\"", 3.538], ["3-1/2\"", 4.618], ["4\"", 5.901]];
const rowOf = (s: string) => CU.find((r) => r.s === s)!;
export const awg = (s: string) => (Number(s) >= 250 ? `${s} kcmil` : `#${s}`);

export type Run = { sets: number; size: string; n: number; egc: string; wire: string; conduit: string };
/** Conductors for an overcurrent device: `n` current-carrying-or-neutral conductors plus an equipment ground, in EMT at 40% fill. `up` raises the size for voltage drop. */
export function runFor(ocp: number, n: number, up = 0): Run {
  const sets = Math.max(1, Math.ceil(ocp / 400));
  const each = ocp / sets;
  // next standard size up is allowed over the conductor's ampacity at 800 A and below (240.4(B)); used only at 400 A sets, as 500 kcmil on a 400 A breaker
  let i = CU.findIndex((r) => usable(r) >= each || (each >= 380 && ocp <= 800 && r.amp >= 380));
  if (i < 0) i = CU.length - 1;
  const r = CU[Math.min(CU.length - 1, i + up)];
  let egc = egcFor(ocp);
  if (up) { const k = CU.findIndex((x) => x.s === egc); if (k >= 0) egc = CU[Math.min(CU.length - 1, k + up)].s; } // grounds grow with upsized conductors, 250.122(B)
  if (rowOf(egc).cm > r.cm) egc = r.s;
  const fill = n * r.area + rowOf(egc).area;
  const conduit = EMT.find(([size, a]) => a >= fill && !(size === "1/2\"" && each > 20))?.[0] ?? "4\"";
  const body = `${n}${awg(r.s)} + 1${awg(egc)} G`;
  return { sets, size: r.s, n, egc, wire: sets > 1 ? `${sets} sets of ${body}` : body, conduit };
}
/** Voltage drop in percent. `ft` is the one-way length to the middle of the load. */
export function vdrop(amps: number, ft: number, size: string, volts: number, three: boolean): number {
  return (((three ? Math.sqrt(3) : 2) * 12.9 * amps * ft) / rowOf(size).cm / volts) * 100;
}
export const upsizeSteps = 3;
/** Supply-side bonding jumper for a transformer secondary, by the size of its ungrounded conductors (NEC 250.102(C)(1)). */
export function ssbjFor(size: string): string {
  const cm = rowOf(size).cm;
  return cm <= 66360 ? "8" : cm <= 105600 ? "6" : cm <= 167800 ? "4" : cm <= 350000 ? "2" : "1/0";
}
