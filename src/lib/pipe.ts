import type { Takeoff, Measurement } from "./takeoff";
import { layerVisible, quantity, scaleFor } from "./takeoff";

/** Editable allowances. The defaults are common estimating habits, not code requirements, so show them to the user. */
export type PipeSettings = { wastePct: number; dropsPerRun: number; dropFt: number; stickFt: number; strapSpacingFt: number; strapsPerEnd: number };
export const DEFAULT_PIPE: PipeSettings = { wastePct: 10, dropsPerRun: 2, dropFt: 10, stickFt: 10, strapSpacingFt: 10, strapsPerEnd: 1 };

export type PipeRow = {
  key: string; type: string; size: string; runs: number;
  measuredLf: number; dropLf: number; wasteLf: number; projectedLf: number;
  sticks: number; couplings: number; straps: number;
  /** Runs that sit on a page with no scale; they are left out of the footage. */
  unscaled: number;
};

const TYPES = ["EMT", "RMC", "IMC", "PVC", "LFMC", "FMC", "RIGID", "FLEX", "MC", "ENT"] as const;
const SIZE = /(\d+-\d\/\d|\d\/\d|\d+(?:\.\d+)?)\s*(?:"|in\b|inch)/i;

/** "3/4\" EMT", "EMT 1-1/4", "2\" PVC" -> type + size. Anything not found comes back null. */
export function parsePipe(label: string): { type: string | null; size: string | null } {
  const up = label.toUpperCase();
  let type: string | null = null;
  for (const t of TYPES) if (new RegExp(`\\b${t}\\b`).test(up)) { type = t === "RIGID" ? "RMC" : t === "FLEX" ? "FMC" : t; break; }
  let size = SIZE.exec(label)?.[1] ?? null;
  if (!size) { const m = /\b(\d+-\d\/\d|\d\/\d)\s*(?:C|CONDUIT)?\b/i.exec(label); size = m?.[1] ?? null; }
  return { type, size };
}

const PIPE_LAYER = /conduit|pipe|raceway|feeder|branch|duct/i;
/** A length markup counts as pipe when its label names a conduit type or size, or it sits on a layer named like one. */
export function isPipe(m: Measurement, t: Takeoff): boolean {
  if (m.kind !== "length" || m.pts.length < 2) return false;
  const p = parsePipe(m.label);
  if (p.type || p.size) return true;
  const layer = t.layers.find((l) => l.id === m.layerId);
  return !!layer && PIPE_LAYER.test(layer.name);
}

export function projectPipe(t: Takeoff, s: PipeSettings = DEFAULT_PIPE): PipeRow[] {
  const map = new Map<string, PipeRow>();
  for (const m of t.measurements) {
    if (!isPipe(m, t)) continue;
    const layer = t.layers.find((l) => l.id === m.layerId);
    if (layer && !layerVisible(t, layer.id)) continue; // hidden layers are not part of what the user is looking at
    const p = parsePipe(m.label);
    const type = p.type ?? "Conduit", size = p.size ?? "size not set";
    const key = `${type}|${size}`;
    const row = map.get(key) ?? { key, type, size, runs: 0, measuredLf: 0, dropLf: 0, wasteLf: 0, projectedLf: 0, sticks: 0, couplings: 0, straps: 0, unscaled: 0 };
    const q = quantity(m, scaleFor(t, m));
    if (q == null) { row.unscaled += 1; map.set(key, row); continue; }
    row.runs += 1;
    row.measuredLf += q;
    row.dropLf += s.dropsPerRun * s.dropFt;
    row.straps += Math.ceil(q / s.strapSpacingFt) + s.strapsPerEnd * 2;
    map.set(key, row);
  }
  const rows = [...map.values()];
  for (const r of rows) {
    r.wasteLf = (r.measuredLf + r.dropLf) * (s.wastePct / 100);
    r.projectedLf = r.measuredLf + r.dropLf + r.wasteLf;
    r.sticks = Math.ceil(r.projectedLf / s.stickFt);
    r.couplings = Math.max(0, r.sticks - r.runs);
  }
  return rows.sort((a, b) => a.type.localeCompare(b.type) || sizeNum(a.size) - sizeNum(b.size));
}

export function sizeNum(size: string): number {
  const m = /^(?:(\d+)-)?(?:(\d+)\/(\d+)|(\d+(?:\.\d+)?))$/.exec(size);
  if (!m) return 999;
  return (m[1] ? Number(m[1]) : 0) + (m[2] ? Number(m[2]) / Number(m[3]) : m[4] ? Number(m[4]) : 0);
}

export function pipeCsv(rows: PipeRow[], s: PipeSettings): string {
  const L = [`# waste ${s.wastePct}%, ${s.dropsPerRun} drops/run x ${s.dropFt} ft, stick ${s.stickFt} ft, strap every ${s.strapSpacingFt} ft + ${s.strapsPerEnd}/end`, "type,size,runs,measured_lf,drops_lf,waste_lf,projected_lf,sticks,couplings,straps,runs_without_scale"];
  for (const r of rows) L.push([r.type, `"${r.size}"`, r.runs, r.measuredLf.toFixed(1), r.dropLf.toFixed(1), r.wasteLf.toFixed(1), r.projectedLf.toFixed(1), r.sticks, r.couplings, r.straps, r.unscaled].join(","));
  return L.join("\n");
}
