/**
 * Back-test for auto measuring: compares the lengths the software measured on its own against lengths a person
 * measured by hand (for example the F-numbered feeders marked up in Bluebeam) and reports how close it got.
 */
export type Ref = { id: string; ft: number };
export type RunResult = { id: string; autoFt: number | null; refFt: number; errFt: number | null; errPct: number | null; pass: boolean };
export type Report = {
  runs: RunResult[]; matched: number; missing: string[]; extra: string[];
  passRate: number; meanAbsPct: number; medianAbsPct: number; worst: RunResult | null; totalAutoFt: number; totalRefFt: number; totalErrPct: number;
};
const norm = (s: string) => s.replace(/\s+/g, " ").trim().toUpperCase();

/** A run passes when it is within tolPct percent or tolFt feet of the hand measurement, whichever is larger. */
export function compareLengths(auto: Ref[], ref: Ref[], tolPct = 2, tolFt = 2): Report {
  const a = new Map(auto.map((r) => [norm(r.id), r.ft]));
  const runs: RunResult[] = ref.map((r) => {
    const v = a.get(norm(r.id));
    if (v === undefined) return { id: r.id, autoFt: null, refFt: r.ft, errFt: null, errPct: null, pass: false };
    const e = v - r.ft, pct = r.ft ? (e / r.ft) * 100 : 0;
    return { id: r.id, autoFt: v, refFt: r.ft, errFt: e, errPct: pct, pass: Math.abs(e) <= Math.max(tolFt, (Math.abs(r.ft) * tolPct) / 100) };
  });
  const got = runs.filter((r) => r.autoFt !== null);
  const abs = got.map((r) => Math.abs(r.errPct!)).sort((x, y) => x - y);
  const refIds = new Set(ref.map((r) => norm(r.id)));
  const totalAuto = got.reduce((s, r) => s + r.autoFt!, 0), totalRef = got.reduce((s, r) => s + r.refFt, 0);
  return {
    runs, matched: got.length,
    missing: runs.filter((r) => r.autoFt === null).map((r) => r.id),
    extra: auto.filter((r) => !refIds.has(norm(r.id))).map((r) => r.id),
    passRate: ref.length ? runs.filter((r) => r.pass).length / ref.length : 0,
    meanAbsPct: abs.length ? abs.reduce((s, x) => s + x, 0) / abs.length : 0,
    medianAbsPct: abs.length ? abs[Math.floor(abs.length / 2)]! : 0,
    worst: got.length ? got.reduce((w, r) => (Math.abs(r.errPct!) > Math.abs(w.errPct!) ? r : w)) : null,
    totalAutoFt: totalAuto, totalRefFt: totalRef, totalErrPct: totalRef ? ((totalAuto - totalRef) / totalRef) * 100 : 0,
  };
}

/** Plain-text summary for the console or a report. */
export function reportText(r: Report): string {
  const f = (n: number) => n.toFixed(1);
  const lines = [`${r.matched} of ${r.runs.length} runs found, ${(r.passRate * 100).toFixed(0)}% within tolerance`, `Average error ${f(r.meanAbsPct)}%, median ${f(r.medianAbsPct)}%, total length off by ${f(r.totalErrPct)}%`];
  if (r.worst && r.worst.errPct !== null) lines.push(`Worst: ${r.worst.id} (${f(r.worst.errPct)}%, ${r.worst.autoFt} vs ${r.worst.refFt} ft)`);
  if (r.missing.length) lines.push(`Not found: ${r.missing.join(", ")}`);
  if (r.extra.length) lines.push(`Extra runs with no hand measurement: ${r.extra.join(", ")}`);
  return lines.join("\n");
}
