import type { Pt } from "./measure";

/**
 * Rules for conduit / feeder ID labels, taken from how the Block 3 E202 sheet was marked up:
 *  - one label per run, "F1220 - 473 ft" (ID, then length rounded to whole feet)
 *  - parallel runs with the same base ID and the same length share one label: "F1228 A / B - 628 ft"
 *  - runs with different lengths stay on one line, separated by "  |  "
 *  - labels never sit on the run: a box set at least 30 pt away with a leader line that ends on the run,
 *    text the same size as the sheet's own text, kept clear of existing text and of other labels.
 */
export type FeederRun = { id: string; ft: number; source?: string; load?: string; pts?: Pt[] };

export const roundFt = (ft: number) => Math.round(ft);

/** "F1228 A" -> base "F1228", suffix "A". */
export function splitId(id: string): { base: string; suffix: string } {
  const m = id.trim().match(/^(\S+?)(?:[\s-]*([A-Z]))?$/);
  return { base: m?.[1] ?? id.trim(), suffix: m?.[2] ?? "" };
}

export function labelText(group: FeederRun[]): string {
  const g = [...group].sort((a, b) => a.id.localeCompare(b.id));
  if (g.length === 2) {
    const a = splitId(g[0]!.id), b = splitId(g[1]!.id);
    if (a.base === b.base && a.suffix && b.suffix && roundFt(g[0]!.ft) === roundFt(g[1]!.ft)) return `${a.base} ${a.suffix} / ${b.suffix} - ${roundFt(g[0]!.ft)} ft`;
  }
  return g.map((r) => `${r.id} - ${roundFt(r.ft)} ft`).join("  |  ");
}

/** Groups runs that share the same source and load so their labels can sit together under the callout. */
export function groupBySourceLoad(runs: FeederRun[]): FeederRun[][] {
  const m = new Map<string, FeederRun[]>();
  for (const r of runs) { const k = `${r.source ?? ""}\u0000${r.load ?? ""}`; m.set(k, [...(m.get(k) ?? []), r]); }
  return [...m.values()];
}

/** Next free ID: continues the highest number with the same prefix, e.g. F1398 -> F1399. */
export function nextId(existing: string[], prefix = "F", start = 1000): string {
  let hi = start - 1;
  for (const id of existing) { const m = id.trim().match(new RegExp(`^${prefix}(\\d+)`)); if (m) hi = Math.max(hi, Number(m[1])); }
  return `${prefix}${hi + 1}`;
}

/** Gives parallel runs between the same source and load the suffixes A, B, C ... on a shared base ID. */
export function assignParallel(runs: { source?: string; load?: string }[], baseOf: (i: number) => string): string[] {
  const groups = new Map<string, number[]>();
  runs.forEach((r, i) => { const k = `${r.source ?? ""}\u0000${r.load ?? ""}`; groups.set(k, [...(groups.get(k) ?? []), i]); });
  const out: string[] = new Array(runs.length);
  for (const idx of groups.values()) idx.forEach((i, n) => { out[i] = idx.length > 1 ? `${baseOf(idx[0]!)} ${String.fromCharCode(65 + n)}` : baseOf(i); });
  return out;
}

export type Box = { x0: number; y0: number; x1: number; y1: number };
export type PlacedLabel = { text: string; box: Box; tip: Pt; end: Pt };
const hit = (a: Box, b: Box) => !(a.x1 < b.x0 || a.x0 > b.x1 || a.y1 < b.y0 || a.y0 > b.y1);

export type PlaceOpts = { fontSize: number; minOffset?: number; pad?: number; bounds?: Box; charWidth?: number };

/** Puts each run's label away from the run with a leader that touches it. Returns null for a run that has no free spot. */
export function placeLabels(runs: { text: string; pts: Pt[] }[], obstacles: Box[], o: PlaceOpts): (PlacedLabel | null)[] {
  const taken: Box[] = [...obstacles];
  const minOff = o.minOffset ?? 30, pad = o.pad ?? 2, cw = o.charWidth ?? 0.5;
  return runs.map((r) => {
    let best: { len: number; a: Pt; b: Pt } | null = null;
    for (let i = 0; i + 1 < r.pts.length; i++) {
      const a = r.pts[i]!, b = r.pts[i + 1]!, len = Math.hypot(b.x - a.x, b.y - a.y);
      if (!best || len > best.len) best = { len, a, b };
    }
    if (!best || best.len < 20) return null;
    const ux = (best.b.x - best.a.x) / best.len, uy = (best.b.y - best.a.y) / best.len;
    const w = r.text.length * o.fontSize * cw + 8, h = o.fontSize * 1.2 + 4;
    for (const f of [0.5, 0.35, 0.65, 0.2, 0.8, 0.1, 0.9]) {
      const tip: Pt = { x: best.a.x + ux * best.len * f, y: best.a.y + uy * best.len * f };
      for (let d = minOff; d < minOff + 270; d += 12) for (const sg of [1, -1]) {
        const nx = -uy * sg, ny = ux * sg, half = Math.abs(nx) * w / 2 + Math.abs(ny) * h / 2;
        const cx = tip.x + nx * (d + half), cy = tip.y + ny * (d + half);
        const box: Box = { x0: cx - w / 2, y0: cy - h / 2, x1: cx + w / 2, y1: cy + h / 2 };
        const padded = { x0: box.x0 - pad, y0: box.y0 - pad, x1: box.x1 + pad, y1: box.y1 + pad };
        const bd = o.bounds;
        if (bd && (box.x0 < bd.x0 || box.x1 > bd.x1 || box.y0 < bd.y0 || box.y1 > bd.y1)) continue;
        if (taken.some((t) => hit(padded, t))) continue;
        taken.push(padded);
        return { text: r.text, box, tip, end: { x: tip.x + nx * d, y: tip.y + ny * d } };
      }
    }
    return null;
  });
}
