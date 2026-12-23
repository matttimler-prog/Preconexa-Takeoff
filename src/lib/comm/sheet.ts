import { commLabels } from "./read";
export type Box = { x0: number; y0: number; x1: number; y1: number };
type Word = { str: string; x: number; y: number; w: number; h: number };
/** Pixels per page unit for a commercial plan area: about 9 pixels a foot, less on a very large floor. */
export const commScale = (b: Box, ft: number) => Math.min(9 * ft, 5, Math.sqrt(9e6 / ((b.x1 - b.x0) * (b.y1 - b.y0))), 5000 / Math.max(b.x1 - b.x0, b.y1 - b.y0));
/** The part of the sheet that holds the plan: around the largest group of room names, else the sheet without its title block. */
export function commArea(words: Word[], ft: number, page: { w: number; h: number }): Box {
  const seeds = commLabels(words.map((b) => ({ str: b.str, x: b.x + b.w / 2, y: b.y + b.h / 2, w: b.w, h: b.h }))).filter((s) => s.x > page.w * 0.03 && s.x < page.w * 0.9);
  const whole = { x0: page.w * 0.02, y0: page.h * 0.02, x1: page.w * 0.88, y1: page.h * 0.95 }; if (seeds.length < 2) return whole;
  const link = 110 / ft, left = new Set(seeds); let best: typeof seeds = [];
  while (left.size) { const g = [[...left][0]]; left.delete(g[0]); for (let i = 0; i < g.length; i++) for (const s of [...left]) if (Math.hypot(s.x - g[i].x, s.y - g[i].y) < link) { left.delete(s); g.push(s); } if (g.length > best.length) best = g; }
  const pad = 70 / ft, xs = best.map((s) => s.x), ys = best.map((s) => s.y);
  return { x0: Math.max(0, Math.min(...xs) - pad), y0: Math.max(0, Math.min(...ys) - pad), x1: Math.min(page.w * 0.93, Math.max(...xs) + pad), y1: Math.min(page.h, Math.max(...ys) + pad) };
}
