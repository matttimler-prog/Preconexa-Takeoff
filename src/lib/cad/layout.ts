/** What sits on a sheet besides its views: the border, the title block and each view's name. Paper inches from the bottom left. */
import { eid, type Ent, type Pt, type SheetDef, type View } from "./model";
import { SCALES, SHEETS } from "../sketch/pdf";
import type { Letterhead } from "../resi/directorypdf";

export type SheetInfo = { head: Letterhead | null; name: string; scaleOf: (fpi: number) => string; date?: Date };
export const MARGIN = 0.4, STRIP = 0.75, NOTE = 0.32;
/** The layer our viewport edges sit on; it marks a DWG as one of ours. */
export const WINDOWS = "PRECONEXA-VIEWPORTS";
type T = Extract<Ent, { t: "text" }>;
export function sheetParts(def: SheetDef, paper: { w: number; h: number }, o: SheetInfo): Ent[] {
  const out: Ent[] = [], layer = "0", on = { id: "", layer }, box = (x0: number, y0: number, x1: number, y1: number) => out.push({ ...on, t: "pline", closed: true, pts: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }] });
  // lettering in the standard AutoCAD font runs about 0.9 of its height per letter at most
  const text = (s: string, at: Pt, h: number, room: number) => { const t = s.trim(); if (!t) return; const w = (n: number, k: number) => n * k * 0.86; let k = h, q = t; if (w(q.length, k) > room) { k = Math.max(h * 0.6, room / (q.length * 0.86)); q = q.slice(0, Math.max(1, Math.floor(room / (k * 0.86)))); } const e: T = { ...on, t: "text", at, s: q, h: k, rot: 0 }; out.push(e); };
  // the same title block the PDF has
  const x0 = MARGIN, x1 = paper.w - MARGIN, y0 = MARGIN, top = MARGIN + STRIP, W = x1 - x0, c1 = x0 + W * 0.36, c2 = x0 + W * 0.8, g = 0.11, line = (p: Pt, q: Pt) => out.push({ ...on, t: "line", a: p, b: q }), h = o.head, fpis = [...new Set(def.views.map((v) => v.fpi))];
  box(x0, y0, x1, paper.h - MARGIN); line({ x: x0, y: top }, { x: x1, y: top }); for (const x of [c1, c2]) line({ x, y: y0 }, { x, y: top });
  text(h?.company || "Company", { x: x0 + g, y: top - 0.25 }, 0.13, c1 - x0 - 2 * g); text([h?.address, h?.phone].filter(Boolean).join("  ").replace(/\n/g, ", "), { x: x0 + g, y: top - 0.43 }, 0.075, c1 - x0 - 2 * g); text(h?.license ? `License ${h.license}` : "", { x: x0 + g, y: y0 + g }, 0.075, c1 - x0 - 2 * g);
  text(def.title || o.name || "Drawing", { x: c1 + g, y: top - 0.28 }, 0.15, c2 - c1 - 2 * g); text(`Scale: ${fpis.length === 1 ? o.scaleOf(fpis[0]!) : fpis.length ? "as noted" : "none"}`, { x: c1 + g, y: y0 + 0.25 }, 0.09, c2 - c1 - 2 * g); text((o.date ?? new Date()).toLocaleDateString("en-US"), { x: c1 + g, y: y0 + 0.09 }, 0.085, c2 - c1 - 2 * g);
  text("SHEET", { x: c2 + g, y: top - 0.16 }, 0.065, x1 - c2 - 2 * g); text(def.number || "E-1", { x: c2 + g, y: y0 + 0.18 }, 0.24, x1 - c2 - 2 * g);
  for (const v of def.views) { if (v.note.trim()) text(v.note, { x: v.x, y: v.y - 0.18 }, 0.12, v.w); text(o.scaleOf(v.fpi), { x: v.x, y: v.y - 0.3 }, 0.08, v.w); }
  return out;
}
/** A tab name AutoCAD takes: no banned characters, none twice, and never "Model". */
export function tabNames(sheets: SheetDef[]): string[] {
  const used = new Set(["model"]); return sheets.map((s, i) => { const base = `${s.number} ${s.title}`.replace(/[<>/\\":;?*|,=`]/g, "-").replace(/[^\x20-\x7e]/g, "").replace(/\s+/g, " ").trim().slice(0, 60) || `Sheet ${i + 1}`; let n = base; for (let k = 2; used.has(n.toLowerCase()); k++) n = `${base} (${k})`; used.add(n.toLowerCase()); return n; });
}
/** The plotter's own names for each size, printed to the edge. */
export const MEDIA: Record<string, string> = { letter: "ANSI_full_bleed_A_(11.00_x_8.50_Inches)", tabloid: "ANSI_full_bleed_B_(17.00_x_11.00_Inches)", archb: "ARCH_full_bleed_B_(18.00_x_12.00_Inches)", archc: "ARCH_full_bleed_C_(24.00_x_18.00_Inches)", archd: "ARCH_full_bleed_D_(36.00_x_24.00_Inches)", ansid: "ANSI_full_bleed_D_(34.00_x_22.00_Inches)", arche1: "ARCH_full_bleed_E1_(42.00_x_30.00_Inches)", arche: "ARCH_full_bleed_E_(48.00_x_36.00_Inches)" };

export type RawLayout = { name: string; order: number; w: number; h: number; left: number; low: number; mm: boolean; block: number };
export type RawPane = { h: number; block: number; c: Pt; w: number; hh: number; at: Pt; tall: number; flat: boolean };
/** The layout tabs of a drawing opened from a file, as sheets. `unit` is inches per drawing unit; `current` holds the tab whose windows name no block of their own. Slanted and turned windows are left out. */
export function sheetsFrom(tabs: RawLayout[], panes: RawPane[], unit: number, current: Set<number>, notes?: { block: number; at: Pt; s: string }[]): SheetDef[] {
  const out: SheetDef[] = []; let loose = panes.filter((p) => p.block === -1);
  for (const t of [...tabs].sort((a, b) => a.order - b.order)) {
    if (/^model$/i.test(t.name) || !(t.w > 1 && t.h > 1)) continue; if (notes && current.has(t.block) && /^Layout1-*$/.test(t.name) && !tabs.some((q) => q !== t && /^model$/i.test(q.name) && tabs.length === 2)) continue; let own = panes.filter((p) => p.block === t.block); if (!own.length && current.has(t.block)) { own = loose; loose = []; }
    const u = t.mm ? 1 / 25.4 : 1, first = Math.min(...own.map((p) => p.h)), size = SHEETS.find((s) => Math.abs(s.w - t.w) < 0.6 && Math.abs(s.h - t.h) < 0.6) ?? SHEETS.reduce((m, s) => (Math.hypot(s.w - t.w, s.h - t.h) < Math.hypot(m.w - t.w, m.h - t.h) ? s : m)), fit = Math.min(size.w / t.w, size.h / t.h, 1);
    const views = own.filter((p) => p.h !== first && p.flat && p.w > 0 && p.hh > 0 && p.tall > 0).map((p): View => ({ id: eid(), x: ((p.c.x - p.w / 2) * u + t.left) * fit, y: ((p.c.y - p.hh / 2) * u + t.low) * fit, w: p.w * u * fit, h: p.hh * u * fit, c: { x: p.at.x * unit, y: p.at.y * unit }, fpi: Math.round(((p.tall * unit) / (p.hh * u * fit) / 12) * 1e4) / 1e4, note: notes?.find((q) => (q.block === t.block || (q.block === -1 && current.has(t.block))) && Math.abs(q.at.x - p.c.x + p.w / 2) < 0.02 && Math.abs(q.at.y - p.c.y + p.hh / 2 + 0.18) < 0.02)?.s ?? "" }));
    if (!views.length) continue; const m = /^(\S*\d\S*)\s+(.+)$/.exec(t.name); out.push({ id: eid(), size: size.id, number: (m ? m[1]! : t.name).slice(0, 20), title: m ? m[2]! : "", views });
  }
  return out;
}
export const scaleName = (f: number) => SCALES.find((s) => Math.abs(s.feetPerPaperInch - f) < 1e-3)?.label ?? `1" = ${+f.toFixed(2)}'`;
