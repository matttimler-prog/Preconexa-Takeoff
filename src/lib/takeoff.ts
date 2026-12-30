import type { Pt } from "./measure";
import { dist, fmtFeetInches, polylineLength, toFeet, toSqFeet } from "./measure";
import type { SymbolDef } from "./toolchest";
import type { Shape } from "./shapes";
import { angleDeg, areaOf, circleFrom3, circleOf, outline, perimeterOf } from "./shapes";
import { centroid } from "./geom";
import type { Layout as ResiLayout } from "./resi/types";
import type { CLayout } from "./comm/types";
import type { StrutData } from "./strut";

/** What a markup measures. "markup" is a plain annotation with no quantity. */
export type Kind = "length" | "area" | "count" | "perimeter" | "volume" | "cutout" | "angle" | "radius" | "diameter" | "markup";
export const KINDS: Kind[] = ["length", "area", "count", "perimeter", "volume", "cutout", "angle", "radius", "diameter", "markup"];
export const UNITS: Record<Kind, string> = { length: "LF", perimeter: "LF", radius: "LF", diameter: "LF", area: "SF", cutout: "SF", volume: "CF", count: "EA", angle: "deg", markup: "" };
/** Default geometry for a kind when a markup has no explicit shape. */
export const DEFAULT_SHAPE: Record<Kind, Shape> = { length: "polyline", area: "polygon", count: "point", perimeter: "polygon", volume: "polygon", cutout: "polygon", angle: "angle", radius: "circle", diameter: "diameter", markup: "polyline" };
export const shapeOf = (m: { kind: Kind; shape?: Shape }): Shape => m.shape ?? DEFAULT_SHAPE[m.kind];
/** A layer can sit inside another layer (parentId), as deep as MAX_LAYER_DEPTH levels. A hidden parent hides everything inside it. */
export type Layer = { id: string; name: string; color: string; visible: boolean; parentId?: string; collapsed?: boolean };
export const MAX_LAYER_DEPTH = 12;
export type Measurement = {
  id: string; layerId: string; kind: Kind; page: number; label: string; pts: Pt[];
  color?: string; lineWidth?: number; symbol?: SymbolDef; locked?: boolean;
  shape?: Shape; text?: string; depth?: number; hideLabel?: boolean;
  /** Embedded picture (data URL) for image markups. */
  image?: string;
  /** Markups with the same groupId select, move and lock together. */
  groupId?: string;
  /** Workflow status and a note, shown in the Markups list. */
  status?: string; comment?: string;
  /** Item number within its layer (1, 2, 3 ...), kept and editable so counting can continue. */
  seq?: number;
  /** An area marked as a room or zone: items inside it are reported per space. */
  isSpace?: boolean;
  /** For viewport markups: the scale (feet per page unit) that applies inside the box. */
  vpScale?: number;
  /** A fixed quantity that replaces the measured one (used by the Residential layout for wire allowances and breaker counts). The drawn shape is only a marker. */
  qty?: number;
  /** A placed strut support: the assembly it is. */
  strutId?: string;
  /** A strut detail picture: the assembly it shows, so it can be redrawn after a change. */
  strutPic?: string;
  /** Degrees clockwise a count symbol is turned. */
  rot?: number;
};
export type Takeoff = { /** Strut assemblies designed for this set. */ strut?: StrutData; /** Lighting calculations and the arc flash study. */ photo?: import("./photo/project").Photo; arc?: import("./arc/study").Study; resi?: ResiLayout; comm?: Record<number, CLayout>; layers: Layer[]; measurements: Measurement[]; feetPerUnit: Record<number, number>; scaleNote?: Record<number, string>; bookmarks?: { id: string; name: string; page: number }[]; costs?: Record<string, number> };

/**
 * Quantity in the kind's unit (LF, SF, CF, EA, degrees). Null if the page is not calibrated.
 * Counts, angles and plain markups never need a scale. Cutouts are negative so they subtract from their area's total.
 */
export function quantity(m: Measurement, feetPerUnit: number | undefined): number | null {
  if (typeof m.qty === "number" && Number.isFinite(m.qty)) return m.qty;
  if (m.kind === "count") return m.pts.length;
  if (m.kind === "angle") return m.pts.length >= 3 ? angleDeg(m.pts[0], m.pts[1], m.pts[2]) : null;
  if (m.kind === "markup") return null;
  if (!feetPerUnit) return null;
  const sh = shapeOf(m);
  switch (m.kind) {
    case "length": { const o = outline(sh, m.pts); return toFeet(polylineLength(o.pts), feetPerUnit); }
    case "perimeter": return toFeet(perimeterOf(sh, m.pts), feetPerUnit);
    case "area": return toSqFeet(areaOf(sh, m.pts), feetPerUnit);
    case "cutout": return -toSqFeet(areaOf(sh, m.pts), feetPerUnit);
    case "volume": return m.depth == null ? null : toSqFeet(areaOf(sh, m.pts), feetPerUnit) * m.depth;
    case "diameter": return m.pts.length >= 2 ? toFeet(dist(m.pts[0], m.pts[1]), feetPerUnit) : null;
    case "radius": {
      if (sh === "arc" && m.pts.length >= 3) { const k = circleFrom3(m.pts[0], m.pts[1], m.pts[2]); return k ? toFeet(k.r, feetPerUnit) : null; }
      const k = circleOf("circle", m.pts); return k ? toFeet(k.r, feetPerUnit) : null;
    }
  }
  return null;
}

/** Text shown on the drawing for a measurement, or null when it shows nothing (counts, plain markups). */
export function measureLabel(m: Measurement, feetPerUnit: number | undefined): string | null {
  if (m.kind === "count" || m.kind === "markup") return null;
  const q = quantity(m, feetPerUnit);
  if (m.kind === "angle") return q == null ? null : `${q.toFixed(1)}°`;
  if (q == null) return m.kind === "volume" && !m.depth ? "needs depth" : "set scale";
  const pre = m.kind === "perimeter" ? "P: " : m.kind === "diameter" ? "Ø " : m.kind === "radius" ? "R " : "";
  if (UNITS[m.kind] === "LF") return pre + fmtFeetInches(q);
  return `${m.kind === "cutout" ? "−" : ""}${Math.abs(q).toFixed(1)} ${UNITS[m.kind]}`;
}

/**
 * The scale that applies to a markup: the smallest viewport box on its page that contains the markup's center
 * (a detail drawn at another scale), otherwise the page's scale.
 */
export function scaleFor(t: Takeoff, m: Measurement): number | undefined {
  const o = outline(shapeOf(m), m.pts);
  if (!o.pts.length) return t.feetPerUnit[m.page];
  const c = centroid(o.pts);
  let best: Measurement | null = null, bestA = Infinity;
  for (const v of t.measurements) {
    if (v.shape !== "viewport" || v.page !== m.page || v.vpScale == null || v.pts.length < 2 || v.id === m.id) continue;
    const [a, b] = v.pts, x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
    if (c.x < x0 || c.x > x1 || c.y < y0 || c.y > y1) continue;
    const area = (x1 - x0) * (y1 - y0);
    if (area < bestA) { best = v; bestA = area; }
  }
  return best?.vpScale ?? t.feetPerUnit[m.page];
}

export function totalsByLayer(t: Takeoff) {
  const rows: { layer: string; kind: Kind; label: string; qty: number | null; unit: string }[] = [];
  for (const m of t.measurements) {
    if (m.kind === "markup") continue;
    const layer = t.layers.find((l) => l.id === m.layerId);
    rows.push({ layer: layer?.name ?? "?", kind: m.kind, label: m.label, qty: quantity(m, scaleFor(t, m)),
      unit: UNITS[m.kind] });
  }
  return rows;
}

/** Every measurement, in drawing order (page, then top to bottom, left to right), with its position on the sheet in inches. */
export function toCsv(t: Takeoff): string {
  const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const lines = ["page,x_in,y_in,layer,type,label,quantity,unit"];
  const ms = t.measurements.filter((m) => m.kind !== "markup" && m.pts.length).map((m) => ({ m, at: { x: Math.min(...m.pts.map((p) => p.x)), y: Math.min(...m.pts.map((p) => p.y)) } }));
  ms.sort((a, b) => a.m.page - b.m.page || Math.round(a.at.y / 36) - Math.round(b.at.y / 36) || a.at.x - b.at.x);
  for (const { m, at } of ms) {
    const q = quantity(m, scaleFor(t, m));
    lines.push([m.page, (at.x / 72).toFixed(2), (at.y / 72).toFixed(2), esc(t.layers.find((l) => l.id === m.layerId)?.name ?? "?"), m.kind, esc(m.label),
      q == null ? (m.kind === "volume" && m.depth == null ? "NEEDS DEPTH" : "UNCALIBRATED") : q.toFixed(2), UNITS[m.kind]].join(","));
  }
  return lines.join("\n");
}

/** Deleting a layer deletes its measurements (nothing else is touched). */
export function deleteLayer(t: Takeoff, layerId: string): Takeoff {
  const gone = new Set([layerId, ...layerDescendants(t, layerId)]);
  return { ...t, layers: t.layers.filter((l) => !gone.has(l.id)), measurements: t.measurements.filter((m) => !gone.has(m.layerId)) };
}

/** Ids of every layer inside this one, at any depth. */
export function layerDescendants(t: Takeoff, id: string): string[] {
  const out: string[] = [], seen = new Set<string>([id]), q = [id];
  while (q.length) { const cur = q.shift()!; for (const l of t.layers) if (l.parentId === cur && !seen.has(l.id)) { seen.add(l.id); out.push(l.id); q.push(l.id); } }
  return out;
}

/** 0 for a top-level layer, 1 for a layer inside it, and so on. */
export function layerDepth(t: Takeoff, id: string): number {
  let d = 0, cur = t.layers.find((l) => l.id === id);
  while (cur?.parentId && d < 50) { cur = t.layers.find((l) => l.id === cur!.parentId); d++; }
  return d;
}

/** Shown only if the layer and every layer around it are switched on. */
export function layerVisible(t: Takeoff, id: string): boolean {
  let cur = t.layers.find((l) => l.id === id), n = 0;
  if (!cur) return false;
  while (cur && n++ < 50) { if (!cur.visible) return false; cur = cur.parentId ? t.layers.find((l) => l.id === cur!.parentId) : undefined; }
  return true;
}

/** "Lighting > LF > LF1": the layer's name with the names around it. */
export function layerPath(t: Takeoff, id: string): string {
  const names: string[] = []; let cur = t.layers.find((l) => l.id === id), n = 0;
  while (cur && n++ < 50) { names.unshift(cur.name); cur = cur.parentId ? t.layers.find((l) => l.id === cur!.parentId) : undefined; }
  return names.join(" > ");
}

/** Layers in tree order (each one followed by what is inside it), with depth. Collapsed layers hide their contents unless `all`. */
export function layerTree(t: Takeoff, all = false): { layer: Layer; depth: number; hasKids: boolean }[] {
  const ids = new Set(t.layers.map((l) => l.id)), out: { layer: Layer; depth: number; hasKids: boolean }[] = [], seen = new Set<string>();
  const walk = (parent: string | undefined, depth: number) => {
    for (const l of t.layers) {
      if ((l.parentId && ids.has(l.parentId) ? l.parentId : undefined) !== parent || seen.has(l.id)) continue;
      seen.add(l.id);
      const hasKids = t.layers.some((k) => k.parentId === l.id);
      out.push({ layer: l, depth, hasKids });
      if (all || !l.collapsed) walk(l.id, depth + 1);
    }
  };
  walk(undefined, 0);
  return out;
}

/** Every item on this layer or inside it, in page then reading order. */
export function layerItems(t: Takeoff, id: string): Measurement[] {
  const ids = new Set([id, ...layerDescendants(t, id)]);
  const pos = (m: Measurement) => m.pts[0] ?? { x: 0, y: 0 };
  return t.measurements.filter((m) => ids.has(m.layerId)).sort((a, b) => a.page - b.page || (a.seq ?? 1e9) - (b.seq ?? 1e9) || pos(a).y - pos(b).y || pos(a).x - pos(b).x);
}

/** The next free item number on a layer (one more than the highest used). */
export const nextSeq = (t: Takeoff, layerId: string): number => t.measurements.reduce((n, m) => (m.layerId === layerId && m.seq && m.seq > n ? m.seq : n), 0) + 1;

export type Summary = { layer: string; kind: Kind; label: string; items: number; qty: number | null; unit: string };

/** Subtotals by layer + label + kind. qty is null if any contributing item sits on an uncalibrated page. */
export function summarize(t: Takeoff): Summary[] {
  const map = new Map<string, Summary>();
  for (const m of t.measurements) {
    if (m.kind === "markup") continue;
    const layer = t.layers.find((l) => l.id === m.layerId)?.name ?? "?";
    const kind: Kind = m.kind === "cutout" ? "area" : m.kind; // cutouts subtract inside their area's row
    const key = `${layer}\u0000${kind}\u0000${m.label}`;
    const q = quantity(m, scaleFor(t, m));
    const cur = map.get(key) ?? { layer, kind, label: m.label, items: 0, qty: 0, unit: UNITS[kind] };
    cur.items += 1;
    cur.qty = cur.qty == null || q == null ? null : cur.qty + q;
    map.set(key, cur);
  }
  return [...map.values()].sort((a, b) => a.layer.localeCompare(b.layer) || a.label.localeCompare(b.label));
}

/** Find a layer by name (case-insensitive) or add it. */
export function ensureLayer(t: Takeoff, name: string, color: string, parentId?: string): { takeoff: Takeoff; layerId: string } {
  const hit = t.layers.find((l) => l.name.toLowerCase() === name.toLowerCase() && (l.parentId ?? "") === (parentId ?? ""));
  if (hit) return { takeoff: t, layerId: hit.id };
  const id = `l_${Math.random().toString(36).slice(2, 8)}`;
  return { takeoff: { ...t, layers: [...t.layers, { id, name, color, visible: true, ...(parentId ? { parentId } : {}) }] }, layerId: id };
}

/** Apply one calibration to a set of pages (e.g. all pages of a same-scale set). */
export function setScale(t: Takeoff, pages: number[], feetPerUnit: number, note?: string): Takeoff {
  const next = { ...t.feetPerUnit }, notes = { ...(t.scaleNote ?? {}) };
  for (const p of pages) { next[p] = feetPerUnit; if (note) notes[p] = note; else delete notes[p]; }
  return { ...t, feetPerUnit: next, scaleNote: notes };
}

/** Cost key for a label: costs are entered once per item name, whatever layer it is on. */
export const costKey = (label: string) => label.trim().toLowerCase();
export const extended = (t: Takeoff, r: Summary): number | null => { const c = t.costs?.[costKey(r.label)]; return c == null || r.qty == null ? null : c * r.qty; };

export function summaryCsv(t: Takeoff): string {
  const esc = (s: string) => `"${s.replace(/"/g, '""')}"`, costed = !!t.costs && Object.keys(t.costs).length > 0;
  const lines = ["layer,type,label,items,quantity,unit" + (costed ? ",unit_cost,extended_cost" : "")];
  let total = 0;
  for (const r of summarize(t)) {
    const c = t.costs?.[costKey(r.label)], e = extended(t, r); if (e != null) total += e;
    lines.push([esc(r.layer), r.kind, esc(r.label), r.items, r.qty == null ? "UNCALIBRATED" : r.qty.toFixed(2), r.unit, ...(costed ? [c == null ? "" : c.toFixed(2), e == null ? "" : e.toFixed(2)] : [])].join(","));
  }
  if (costed) lines.push(["", "", esc("TOTAL"), "", "", "", "", total.toFixed(2)].join(","));
  return lines.join("\n");
}
