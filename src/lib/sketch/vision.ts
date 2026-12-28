import type { RawDim, RawRead, RawSize } from "./assemble";
import { parseBySize, parseInches } from "./feetinches";
import type { OpeningKind, Pt } from "./model";
import { parseScaleText } from "../scaledetect";

/** The AI reading. Its answer is never trusted: every number is checked, held inside the picture, and sizes are re-read here from the words it copied. */
export const SKETCH_PROMPT = `This picture is a hand-drawn building floor plan. Read it and answer with JSON only.
Positions are [x, y] from 0 to 1000: x across the picture from the left edge, y down from the top edge.
{
 "walls": [{"a":[x,y],"b":[x,y]}],
 "openings": [{"kind":"door"|"window"|"opening","at":[x,y],"width":"the width if it is written, else null"}],
 "rooms": [{"name":"as written","at":[x,y]}],
 "dimensions": [{"text":"exactly as written","from":[x,y],"to":[x,y]}],
 "roomSizes": [{"text":"12 x 14 as written inside a room","at":[x,y]}],
 "scale": "the scale note exactly as written, else null"
}
Rules:
- One entry per straight wall, running through its doors and windows without a break. A wall drawn as two lines is one wall down the middle.
- Dimension lines, furniture, fixtures, stairs, arrows and notes are not walls.
- "from" and "to" are the two walls or corners the written size measures between, not the ends of the lettering.
- Copy writing exactly. Leave out anything you cannot read. Never work out, round or invent a size that is not written.`;

export type VisionRead = RawRead & { scale: { text: string; feetPerPaperInch: number } | null; dropped: number };
const rec = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null), list = (v: unknown, max: number): Record<string, unknown>[] => (Array.isArray(v) ? v.slice(0, max).map(rec).filter((x): x is Record<string, unknown> => !!x) : []), str = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");

export function parseVision(json: unknown, w: number, h: number): VisionRead {
  const o = rec(json); if (!o || !Array.isArray(o["walls"])) throw new Error("No walls in the answer."); let dropped = 0;
  const pt = (v: unknown): Pt | null => { if (!Array.isArray(v) || v.length !== 2 || !v.every((n) => typeof n === "number" && Number.isFinite(n))) return null; const [x, y] = v as [number, number]; if (x < -50 || y < -50 || x > 1050 || y > 1050) return null; return { x: (Math.max(0, Math.min(1000, x)) * w) / 1000, y: (Math.max(0, Math.min(1000, y)) * h) / 1000 }; };
  const walls = list(o["walls"], 300).flatMap((e) => { const a = pt(e["a"]), b = pt(e["b"]); if (!a || !b || Math.hypot(a.x - b.x, a.y - b.y) < Math.max(w, h) * 0.01) { dropped++; return []; } return [{ a, b }]; }); if (!walls.length) throw new Error("No usable walls in the answer.");
  const openings = list(o["openings"], 200).flatMap((e) => { const p = pt(e["at"]), kind = e["kind"]; if (!p || (kind !== "door" && kind !== "window" && kind !== "opening")) { dropped++; return []; } const i = parseInches(str(e["width"], 30)); return [{ p, kind: kind as OpeningKind, px: 0, ...(i && i >= 12 && i <= 360 ? { inches: i } : {}) }]; });
  const dims: RawDim[] = [], sizes: RawSize[] = [];
  for (const e of list(o["dimensions"], 200)) { const text = str(e["text"], 40), from = pt(e["from"]), to = pt(e["to"]), inches = parseInches(text); if (!inches || !from || !to || Math.hypot(from.x - to.x, from.y - to.y) < 2) { dropped++; continue; } dims.push({ text, inches, from, to, at: { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 } }); }
  for (const e of list(o["roomSizes"], 100)) { const text = str(e["text"], 40), at = pt(e["at"]), z = parseBySize(text); if (!z || !at) { dropped++; continue; } sizes.push({ text, ...z, at }); }
  const rooms = list(o["rooms"], 100).flatMap((e) => { const p = pt(e["at"]), name = str(e["name"], 40); if (!p || !name) { dropped++; return []; } return [{ name, p }]; }), st = str(o["scale"], 40), f = st ? parseScaleText(st) : null;
  return { w, h, src: "ai", walls, openings, dims, sizes, rooms, scale: f ? { text: st, feetPerPaperInch: f } : null, dropped };
}
