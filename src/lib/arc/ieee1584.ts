/**
 * Arc flash energy for three-phase equipment from 208 to 600 V, by the IEEE 1584-2018 model.
 * Checked in arc.test.ts against the published sample results. Gap and distances in mm, current in kA, time in ms, energy in cal/cm2.
 */
export type Config = "VCB" | "VCBB" | "HCB";
export const CONFIG_LABEL: Record<Config, string> = { VCB: "Vertical bars in a box", VCBB: "Vertical bars ending at a barrier", HCB: "Bars pointing at the worker" };
type Set = { ia: number[]; vary: number[]; e: number[]; box: number[]; shallow: number[]; ab: [number, number] };
const K: Record<Config, Set> = {
  VCB: { ia: [-0.04287, 1.035, -0.083, 0, 0, -4.783e-9, 1.962e-6, -0.000229, 0.003141, 1.092], vary: [0, -1.4269e-6, 8.3137e-5, -0.0019382, 0.022366, -0.12645, 0.30226], e: [0.753364, 0.566, 1.752636, 0, 0, -4.783e-9, 1.962e-6, -0.000229, 0.003141, 1.092, 0, -1.598, 0.957], box: [-0.000302, 0.03441, 0.4325], shallow: [0.002222, -0.02556, 0.6222], ab: [4, 20] },
  VCBB: { ia: [-0.017432, 0.98, -0.05, 0, 0, -5.767e-9, 2.524e-6, -0.00034, 0.01187, 1.013], vary: [1.138e-6, -6.0287e-5, 0.0012758, -0.013778, 0.080217, -0.24066, 0.33524], e: [3.068459, 0.26, -0.098107, 0, 0, -5.767e-9, 2.524e-6, -0.00034, 0.01187, 1.013, -0.06, -1.809, 1.19], box: [-0.0002976, 0.032, 0.479], shallow: [-0.002778, 0.1194, -0.2778], ab: [10, 24] },
  HCB: { ia: [0.054922, 0.988, -0.11, 0, 0, -5.382e-9, 2.316e-6, -0.000302, 0.0091, 0.9725], vary: [0, -3.097e-6, 0.00016405, -0.0033609, 0.033308, -0.16182, 0.34627], e: [4.073745, 0.344, -0.370259, 0, 0, -5.382e-9, 2.316e-6, -0.000302, 0.0091, 0.9725, 0, -2.03, 1.036], box: [-0.0001923, 0.01935, 0.6899], shallow: [-0.0005556, 0.03722, 0.4778], ab: [10, 22] },
};
const lg = Math.log10, poly = (k: number[], x: number) => k.reduce((s, c) => s * x + c, 0);
export type Box = { h: number; w: number; d: number }; // enclosure, mm
export type Limits = { ok: boolean; why: string };
/** The model was tested only inside these limits. */
export function inRange(volts: number, kA: number, gap: number, dist: number): Limits {
  if (volts < 208 || volts > 600) return { ok: false, why: "The voltage is outside 208 to 600 V." };
  if (kA < 0.5 || kA > 106) return { ok: false, why: "The fault current is outside 500 to 106,000 A." };
  if (gap < 6.35 || gap > 76.2) return { ok: false, why: "The gap is outside 1/4 to 3 inches." };
  if (dist < 305) return { ok: false, why: "The working distance is under 12 inches." };
  return { ok: true, why: "" };
}
const ia600 = (c: Config, kA: number, gap: number) => { const k = K[c].ia; return 10 ** (k[0]! + k[1]! * lg(kA) + k[2]! * lg(gap)) * poly(k.slice(3), kA); };
/** Arcing current, and the lower one that must also be checked because a weaker arc can take the breaker longer. */
export function arcing(c: Config, volts: number, kA: number, gap: number): { i: number; low: number; i600: number } {
  const v = volts / 1000, i600 = ia600(c, kA, gap), i = 1 / Math.sqrt((0.6 / v) ** 2 * (1 / i600 ** 2 - (0.36 - v * v) / (0.36 * kA * kA)));
  return { i, low: i * (1 - 0.5 * poly(K[c].vary, v)), i600 };
}
export function sizeFactor(c: Config, volts: number, b: Box): number {
  const v = volts / 1000, k = K[c], [A, B] = k.ab, big = (x: number) => 0.03937 * (660.4 + ((Math.min(x, 1244.6) - 660.4) * (v + A)) / B);
  if (volts < 600 && b.h < 508 && b.w < 508 && b.d <= 203.2) { const s = (0.03937 * b.h + 0.03937 * b.w) / 2; return 1 / poly(k.shallow, s); }
  const w = b.w < 508 ? 20 : b.w <= 660.4 ? 0.03937 * b.w : big(b.w), h = b.h < 508 ? 20 : c === "VCB" ? Math.min(49, 0.03937 * b.h) : b.h <= 660.4 ? 0.03937 * b.h : big(b.h);
  return poly(k.box, (w + h) / 2);
}
/** Energy at the working distance (cal/cm2) and the distance where it falls to 1.2 (mm). `arc` is the current the clearing time belongs to. */
export function energy(c: Config, o: { kA: number; i600: number; arc: number; gap: number; dist: number; ms: number; cf: number }): { cal: number; boundary: number } {
  const k = K[c].e, sum = k[0]! + k[1]! * lg(o.gap) + (k[2]! * o.i600) / (poly(k.slice(3, 10), o.kA) * o.kA) + k[10]! * lg(o.kA) + k[12]! * lg(o.arc) + lg(1 / o.cf);
  const j = (12.552 / 50) * o.ms * 10 ** (sum + k[11]! * lg(o.dist)); return { cal: j / 4.184, boundary: 10 ** ((sum - lg(20 / o.ms)) / -k[11]!) };
}
