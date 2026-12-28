import type { Raster } from "../rasterfill";
import { readSheet, type SheetRead } from "../resi/sheet";
import { pointInPoly } from "../resi/geom";
import { normLabel } from "../resi/labelmemory";
import type { Room, RoomType } from "../resi/types";
import type { Box } from "./pages";
import { combine, plantNames, type AiLabel, type AiText, type Combined, type VisionRoom } from "./rooms";

/** One AI look at one plan, as it came back. Saved so the same plan is not paid for twice, and so a test can replay it exactly. */
export type SavedAnswer = {
  kind: "preconexa-vision-answer"; v: 1;
  /** "app": a real answer. "hand-written": made up by a person for tests, says nothing about how well an AI reads. */
  source: "app" | "hand-written";
  file: string; page: number;
  /** The part of the page in the picture, in page units, and feet per page unit when it was read. */
  area: Box; ft: number;
  model: string | null; costUsd: number | null; at: string; text: string;
  /** The rooms after a person checked them, in feet: the truth to score against. */
  confirmed?: { name: string; type: RoomType; sqft: number; poly: { x: number; y: number }[] }[];
};

export function readAnswerFile(text: string): SavedAnswer | null {
  try {
    const a = JSON.parse(text) as SavedAnswer; const b = a?.area;
    return a?.kind === "preconexa-vision-answer" && a.v === 1 && typeof a.text === "string" && Number.isInteger(a.page) && a.ft > 0 && b && [b.x0, b.y0, b.x1, b.y1].every(Number.isFinite) && b.x1 > b.x0 && b.y1 > b.y0 ? a : null;
  } catch { return null; }
}

export type AiRead = Combined & { sheet: SheetRead; labels: AiLabel[] };

/**
 * Read a plan with the AI's room list in hand: the names go to the same wall reader the app always uses, then what it found and what the AI
 * saw are put together. Shared by the app and the back-test. `extra` runs first (saved label pictures), so a known label needs no AI name.
 */
export async function readWithAi(o: Omit<Parameters<typeof readSheet>[0], "locate" | "maxTries"> & { area: Box }, seen: VisionRoom[]): Promise<AiRead | null> {
  let labels: AiLabel[] = [];
  const sheet = await readSheet({ ...o, locate: undefined, extra: async (im: Raster, texts: AiText[], rects, s) => { await o.extra?.(im, texts, rects, s); labels = plantNames(im, seen, texts, rects, s / o.ft); } });
  if (!sheet) return null;
  const { area: b, s, im } = sheet, w = b.x1 - b.x0, h = b.y1 - b.y0, ft = o.ft;
  // a name planted for the AI is not a printed label: forget it as the room's source, so later corrections never teach the reader about a word that isn't on the plan
  const inside = (r: Room, t: { x: number; y: number }) => pointInPoly({ x: (b.x0 + t.x / s) * ft, y: (b.y0 + t.y / s) * ft }, r.poly), ai = (sheet.texts as AiText[]).filter((t) => t.ai);
  for (const r of sheet.rooms) if (r.src && ai.some((t) => normLabel(t.str) === normLabel(r.src!)) && !(sheet.texts as AiText[]).some((t) => !t.ai && inside(r, t) && normLabel(r.src!).includes(normLabel(t.str)) && normLabel(t.str))) delete r.src;
  const c = combine(sheet.rooms as Room[], seen, { im, pxPerFt: s / ft, toFeet: (p) => ({ x: (b.x0 + p.x * w) * ft, y: (b.y0 + p.y * h) * ft }), toPx: (p) => ({ x: (p.x / ft - b.x0) * s, y: (p.y / ft - b.y0) * s }) });
  return { ...c, sheet, labels };
}
