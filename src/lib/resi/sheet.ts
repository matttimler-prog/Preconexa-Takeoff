import type { Raster } from "../rasterfill";
import { eraseBoxes, type TextBit } from "./detect";
import { planArea, roomsFromSheet } from "./grow";
import type { LabelPrefs } from "./labelmemory";
import type { Room } from "./types";

/**
 * Reading one floor plan sheet into rooms, shared by the app (pdf.js) and the back-test (poppler) so both run the same steps:
 * find the plan area from the room labels, draw it at a sharp scale, read the rooms, and widen the area when a room label found no room
 * because the plan area cut that room off (a garage label sits in the middle of the garage, so the label cluster can stop well short of its far wall).
 */
export type Box = { x0: number; y0: number; x1: number; y1: number };
export type PageText = { str: string; x: number; y: number; w: number; h: number }; // page units, top-left corner
export type Rect = { x: number; y: number; w: number; h: number };

/** Most pixels drawn for one plan area. Thin interior walls need about 3 pixels per point to survive; this keeps a 24x36 sheet's floor plan near that. */
export const MAX_PIXELS = 20e6;
export const MAX_SIDE = 6000;

/** Pixels per page unit for a plan area at `ft` feet per page unit. */
export function planScale(b: Box, ft: number): number {
  const w = Math.max(1, b.x1 - b.x0), h = Math.max(1, b.y1 - b.y0);
  return Math.min(54 * ft, 4, Math.sqrt(MAX_PIXELS / (w * h)), MAX_SIDE / Math.max(w, h));
}

/** Widen the plan area toward labels that found no room, when the label sits within `reachFt` of that edge. Null when nothing changes. */
export function widenFor(missed: { x: number; y: number }[], b: Box, page: { w: number; h: number }, ft: number, reachFt = 32, stepFt = 8): Box | null {
  const reach = reachFt / ft, step = stepFt / ft; const n = { ...b }; let moved = false;
  for (const m of missed) {
    if (m.x - b.x0 < reach && b.x0 > 0) { n.x0 = Math.max(0, Math.min(n.x0, b.x0 - step)); moved = true; }
    if (b.x1 - m.x < reach && b.x1 < page.w) { n.x1 = Math.min(page.w, Math.max(n.x1, b.x1 + step)); moved = true; }
    if (m.y - b.y0 < reach && b.y0 > 0) { n.y0 = Math.max(0, Math.min(n.y0, b.y0 - step)); moved = true; }
    if (b.y1 - m.y < reach && b.y1 < page.h) { n.y1 = Math.min(page.h, Math.max(n.y1, b.y1 + step)); moved = true; }
  }
  return moved ? n : null;
}

export type SheetRead = { rooms: Room[]; labelled: number; area: Box; s: number; im: Raster; texts: TextBit[]; tries: number };

export async function readSheet(o: {
  boxes: PageText[]; page: { w: number; h: number }; ft: number; area?: Box; prefs?: LabelPrefs;
  /** Sideways text: used only to name rooms that have no label (TILE SHOWER, RANGE), never as a label or erased. */
  hints?: PageText[];
  render: (b: Box, s: number) => Promise<Raster>;
  /** Add labels found another way (saved label pictures, reading drawn lettering). Push onto texts and rects. */
  extra?: (im: Raster, texts: TextBit[], rects: Rect[], s: number) => Promise<void>;
  maxTries?: number;
}): Promise<SheetRead | null> {
  const { ft } = o;
  const asText = (b: PageText) => ({ str: b.str, x: b.x + b.w / 2, y: b.y + b.h / 2, w: b.w, h: b.h });
  let area = o.area ?? planArea(o.boxes.map(asText), 12 / ft, 32 / ft);
  if (!area) return null;
  const tries = o.area ? 1 : o.maxTries ?? 3;
  let best: SheetRead | null = null;
  for (let t = 1; t <= tries; t++) {
    const x0 = Math.max(0, area.x0), y0 = Math.max(0, area.y0), x1 = Math.min(o.page.w, area.x1), y1 = Math.min(o.page.h, area.y1);
    const box = { x0, y0, x1, y1 }, s = planScale(box, ft);
    const im = await o.render(box, s);
    const inside = o.boxes.filter((b) => b.x + b.w > x0 && b.x < x1 && b.y + b.h > y0 && b.y < y1);
    const rects: Rect[] = inside.map((b) => ({ x: (b.x - x0) * s, y: (b.y - y0) * s, w: b.w * s, h: b.h * s }));
    const texts: TextBit[] = inside.map((b) => ({ str: b.str, x: (b.x + b.w / 2 - x0) * s, y: (b.y + b.h / 2 - y0) * s, w: b.w * s, h: b.h * s }));
    if (o.extra) await o.extra(im, texts, rects, s);
    const clean = eraseBoxes(im, rects);
    const hints: TextBit[] = (o.hints ?? []).filter((b) => b.x + b.w > x0 && b.x < x1 && b.y + b.h > y0 && b.y < y1)
      .map((b) => ({ str: b.str, x: (b.x + b.w / 2 - x0) * s, y: (b.y + b.h / 2 - y0) * s, w: b.w * s, h: b.h * s }));
    const r = roomsFromSheet(clean, texts, ft / s, { origin: { x: x0 * ft, y: y0 * ft }, prefs: o.prefs, hints });
    const read: SheetRead = { rooms: r.rooms, labelled: r.labelled, area: box, s, im, texts, tries: t };
    if (!best || r.labelled > best.labelled) best = read;
    const wider = t < tries ? widenFor(r.missed.map((m) => ({ x: m.x / s + x0, y: m.y / s + y0 })), box, o.page, ft) : null;
    if (!wider) break;
    area = wider;
  }
  return best;
}
