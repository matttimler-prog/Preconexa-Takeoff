import type { Takeoff } from "./takeoff";
import type { TitleBlock } from "./titleblock";
import type { JobLink } from "./library";
import { bendDegrees } from "./bends";
import { UNITS, costKey, extended, quantity, scaleFor, summarize } from "./takeoff";

/**
 * A plain JSON file with the takeoff's quantities, for loading into Preconexa estimates (or any other system).
 * Nothing is guessed: a quantity on an uncalibrated sheet is null, and the file says which pages are uncalibrated.
 */
export type PreconexaExport = {
  schema: "preconexa-takeoff/1";
  exportedAt: string;
  project: string;
  pages: { page: number; feetPerUnit: number | null; scaleNote: string | null }[];
  warnings: string[];
  summary: { layer: string; kind: string; label: string; items: number; quantity: number | null; unit: string; unitCost: number | null; extendedCost: number | null; bendDegrees?: number; longestRunFt?: number }[];
  items: { id: string; page: number; layer: string; kind: string; label: string; quantity: number | null; unit: string; status: string | null; comment: string | null; bendDegrees?: number }[];
  /** What the print's title block seems to say (job name, number, address). Preconexa asks before using it. */
  titleBlock?: TitleBlock | null;
  /** The print this came from, so the same PDF can be matched when the takeoff is reopened. */
  source?: { file: string; size: number } | null;
  /** The Preconexa job this takeoff was last saved to. */
  job?: JobLink | null;
  /** The whole takeoff (markups, layers, scales), so it can be reopened later from Preconexa. */
  takeoff?: Takeoff;
};

export type ExportExtras = { titleBlock?: TitleBlock | null; source?: { file: string; size: number } | null; job?: JobLink | null; includeTakeoff?: boolean };

/** Leave the full markups out when the file would be too big to hand over (pictures pasted on the drawing, mostly). */
export const MAX_HANDOFF_CHARS = 4_500_000;

export function toPreconexaJson(t: Takeoff, project: string, now: Date = new Date(), extras: ExportExtras = {}): PreconexaExport {
  const pagesUsed = [...new Set(t.measurements.filter((m) => m.kind !== "markup").map((m) => m.page))].sort((a, b) => a - b);
  const pages = pagesUsed.map((p) => ({ page: p, feetPerUnit: t.feetPerUnit[p] ?? null, scaleNote: t.scaleNote?.[p] ?? null }));
  const warnings: string[] = [];
  const noScale = pages.filter((p) => p.feetPerUnit == null).map((p) => p.page);
  if (noScale.length) warnings.push(`Page(s) ${noScale.join(", ")} have no scale set, so their lengths and areas are null.`);
  const noDepth = t.measurements.filter((m) => m.kind === "volume" && m.depth == null).length;
  if (noDepth) warnings.push(`${noDepth} volume item(s) have no depth, so their quantity is null.`);
  const round = (n: number | null) => (n == null ? null : Math.round(n * 100) / 100);
  const summary: PreconexaExport["summary"] = summarize(t).map((r) => ({
    layer: r.layer, kind: r.kind, label: r.label, items: r.items, quantity: round(r.qty), unit: r.unit,
    unitCost: t.costs?.[costKey(r.label)] ?? null, extendedCost: round(extended(t, r)),
  }));
  const items: PreconexaExport["items"] = t.measurements.filter((m) => m.kind !== "markup").map((m) => ({
    id: m.id, page: m.page, layer: t.layers.find((l) => l.id === m.layerId)?.name ?? "?", kind: m.kind, label: m.label,
    quantity: round(quantity(m, scaleFor(t, m))), unit: UNITS[m.kind], status: m.status ?? null, comment: m.comment ?? null,
  }));
  // Bends and the longest single run per row, so Preconexa can place pull points and price bends.
  // Rows of another kind that share the label, and markers that only carry a fixed footage, say nothing about real runs.
  for (const row of summary) {
    if (row.kind !== "length") continue;
    const ms = t.measurements.filter((m) => m.kind === "length" && m.qty == null && m.label === row.label && (t.layers.find((l) => l.id === m.layerId)?.name ?? "?") === row.layer);
    if (!ms.length) continue;
    row.bendDegrees = ms.reduce((n, m) => n + bendDegrees(m.pts), 0);
    row.longestRunFt = Math.max(...ms.map((m) => round(quantity(m, scaleFor(t, m))) ?? 0));
  }
  items.forEach((it, i) => { const m = t.measurements.filter((x) => x.kind !== "markup")[i]!; if (m.kind === "length" && m.qty == null) it.bendDegrees = bendDegrees(m.pts); });
  const out: PreconexaExport = { schema: "preconexa-takeoff/1", exportedAt: now.toISOString(), project, pages, warnings, summary, items };
  if (extras.titleBlock !== undefined) out.titleBlock = extras.titleBlock;
  if (extras.source !== undefined) out.source = extras.source;
  if (extras.job !== undefined) out.job = extras.job;
  if (extras.includeTakeoff) {
    out.takeoff = t;
    if (JSON.stringify(out).length > MAX_HANDOFF_CHARS) {
      delete out.takeoff;
      out.warnings = [...warnings, "The markups are too big to keep with this file (usually pictures on the drawing), so it can't be reopened from Preconexa. Keep the takeoff saved in the takeoff tool."];
    }
  }
  return out;
}
