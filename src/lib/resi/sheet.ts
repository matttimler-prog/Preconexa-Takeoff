import { shutDoors, type Door } from "./doors";
import type { Raster } from "../rasterfill";
import { readBands } from "./bands";
import { eraseBoxes, type TextBit } from "./detect";
import { planArea, roomsFromSheet } from "./grow";
import { area as polyArea } from "./geom";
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
  /** Where a label's leader arrow points, in page units (label centre, half width, half height, push past the tip), or null. */
  anchor?: (c: { x: number; y: number }, hw: number, hh: number, push: number) => { x: number; y: number } | null;
  /** Room labels read off the whole page another way (OCR), in page units: asked for only when the page's own text names no rooms,
   *  as on a sheet whose notes are real text but whose room names are drawn as lines. Used to find the plan area. */
  locate?: () => Promise<PageText[]>;
  /** Doors drawn on the page (findDoors): shut on the picture before the rooms are read. */
  doors?: Door[];
  /** Skip the solid-wall reader (back-tests). */
  noBands?: boolean;
}): Promise<SheetRead | null> {
  const { ft } = o;
  const asText = (b: PageText) => ({ str: b.str, x: b.x + b.w / 2, y: b.y + b.h / 2, w: b.w, h: b.h });
  let area = o.area ?? planArea(o.boxes.map(asText), 12 / ft, 32 / ft);
  if (!area && o.locate) { const found = await o.locate(); if (found.length) area = planArea([...o.boxes, ...found].map(asText), 12 / ft, 32 / ft); }
  if (!area) return null;
  const tries = o.area ? 1 : o.maxTries ?? 3;
  let best: SheetRead | null = null, bestCut = Infinity;
  for (let t = 1; t <= tries; t++) {
    const x0 = Math.max(0, area.x0), y0 = Math.max(0, area.y0), x1 = Math.min(o.page.w, area.x1), y1 = Math.min(o.page.h, area.y1);
    const box = { x0, y0, x1, y1 }, s = planScale(box, ft);
    const im = await o.render(box, s);
    const inside = o.boxes.filter((b) => b.x + b.w > x0 && b.x < x1 && b.y + b.h > y0 && b.y < y1);
    const rects: Rect[] = inside.map((b) => ({ x: (b.x - x0) * s, y: (b.y - y0) * s, w: b.w * s, h: b.h * s }));
    const texts: TextBit[] = inside.map((b) => ({ str: b.str, x: (b.x + b.w / 2 - x0) * s, y: (b.y + b.h / 2 - y0) * s, w: b.w * s, h: b.h * s }));
    if (o.extra) await o.extra(im, texts, rects, s);
    // walls drawn as solid bands: read them straight off the picture, lettering and all. Quicker and squarer than growing from the labels.
    if (!o.noBands) {
      const shut = { w: im.w, h: im.h, data: new Uint8ClampedArray(im.data) }; if (o.doors?.length) shutDoors(shut, o.doors, x0, y0, s, ft);
      const b = readBands(shut, texts, ft / s, { origin: { x: x0 * ft, y: y0 * ft }, prefs: o.prefs, doors: o.doors?.map((d) => ({ x: d.x * ft, y: d.y * ft })) }); if (b) return { rooms: b.rooms, labelled: b.labelled, area: box, s, im, texts, tries: t };
    }
    const clean = eraseBoxes(im, rects); if (o.doors?.length) shutDoors(clean, o.doors, x0, y0, s, ft);
    const hints: TextBit[] = (o.hints ?? []).filter((b) => b.x + b.w > x0 && b.x < x1 && b.y + b.h > y0 && b.y < y1)
      .map((b) => ({ str: b.str, x: (b.x + b.w / 2 - x0) * s, y: (b.y + b.h / 2 - y0) * s, w: b.w * s, h: b.h * s }));
    const r = roomsFromSheet(clean, texts, ft / s, { origin: { x: x0 * ft, y: y0 * ft }, prefs: o.prefs, hints, paperPx: 72 * s, anchor: o.anchor ? (c, hw, hh, push) => { const t = o.anchor!({ x: c.x / s + x0, y: c.y / s + y0 }, hw / s, hh / s, push / s); return t ? { x: (t.x - x0) * s, y: (t.y - y0) * s } : null; } : undefined });
    const read: SheetRead = { rooms: r.rooms, labelled: r.labelled, area: box, s, im, texts, tries: t };
    // a room that runs into the edge of the area was cut off there (a deep garage at the side of the plan). A flood that leaked out of the
    // house runs into the edge too, so only rooms of a believable size count, and a wider read wins a tie only if it cuts fewer rooms.
    const edge = 1.5 / ft, at: { x: number; y: number }[] = [];
    const cutRooms = r.rooms.filter((m) => polyArea(m.poly) <= 1200).map((m) => m.poly.map((p) => ({ x: p.x / ft, y: p.y / ft })));
    const touches = (f: (p: { x: number; y: number }) => boolean) => cutRooms.filter((ps) => ps.some(f)).length;
    const right = touches((p) => p.x >= x1 - edge), left = touches((p) => p.x <= x0 + edge), bottom = touches((p) => p.y >= y1 - edge), top = touches((p) => p.y <= y0 + edge);
    const cutN = (x1 < o.page.w ? right : 0) + (x0 > 0 ? left : 0) + (y1 < o.page.h ? bottom : 0) + (y0 > 0 ? top : 0);
    // a wider read drawn at a coarser scale can leak walls and flood rooms together. It shows as more huge rooms than before, or as the
    // rooms' total area growing much faster than the count of named rooms. Then the earlier read stands. A named basement is big by nature, and a read that named nothing has nothing to lose.
    const total = (rs: SheetRead["rooms"]) => rs.reduce((a, m) => a + polyArea(m.poly), 0), huge = (rs: SheetRead["rooms"]) => rs.filter((m) => polyArea(m.poly) > 1200 && m.type !== "basement").length;
    // a labeled room the earlier read missed (the garage it was widened to reach) brings its own area: that growth is no flood
    const seen = new Map<string, number>(); for (const m of best?.rooms ?? []) if (m.src) seen.set(m.src, (seen.get(m.src) ?? 0) + 1);
    const gained = r.rooms.reduce((a, m) => { if (!m.src || polyArea(m.poly) > 1200) return a; const k = seen.get(m.src) ?? 0; if (k > 0) { seen.set(m.src, k - 1); return a; } return a + polyArea(m.poly); }, 0);
    const flooded = !!best && best.labelled > 0 && (huge(r.rooms) > huge(best.rooms) || (total(r.rooms) > 1.35 * total(best.rooms) * Math.max(1, r.labelled) / Math.max(1, best.labelled) && total(r.rooms) - gained > 1.35 * total(best.rooms)));
    if (!best || (!flooded && (r.labelled > best.labelled || (r.labelled === best.labelled && cutN < bestCut)))) { best = read; bestCut = cutN; }
    if (right && x1 < o.page.w) at.push({ x: x1 - 1e-6, y: (y0 + y1) / 2 });
    if (left && x0 > 0) at.push({ x: x0 + 1e-6, y: (y0 + y1) / 2 });
    if (bottom && y1 < o.page.h) at.push({ x: (x0 + x1) / 2, y: y1 - 1e-6 });
    if (top && y0 > 0) at.push({ x: (x0 + x1) / 2, y: y0 + 1e-6 });
    const wider = t < tries ? widenFor([...r.missed.map((m) => ({ x: m.x / s + x0, y: m.y / s + y0 })), ...at], box, o.page, ft) : null;
    if (!wider) break;
    area = wider;
  }
  return best;
}
