import type { Pt } from "./measure";
import type { Circle } from "./pdfgeom";
import type { TBox } from "./textboxes";

/**
 * Round device symbols on a vector (CAD) sheet: receptacles, junction boxes, door and security rough-ins and the like are
 * drawn as small circles, often with a letter inside. Grouping every small circle by its size and the letter inside gives a
 * symbol inventory the estimator only has to name, with no legend and no example box.
 */
export type SymGroup = { key: string; r: number; label: string; pts: Pt[] };

const LETTERS = /^[A-Z]{1,3}\d?$/;

export function roundSymbols(circles: Circle[], boxes: TBox[], opt: { minR?: number; maxR?: number; min?: number } = {}): SymGroup[] {
  const minR = opt.minR ?? 2.5, maxR = opt.maxR ?? 12, min = opt.min ?? 2;
  // one circle per place (a symbol is often drawn twice: a white fill and its outline)
  const uniq: Circle[] = [];
  for (const c of circles) if (c.r >= minR && c.r <= maxR && !uniq.some((u) => Math.hypot(u.x - c.x, u.y - c.y) < Math.max(0.6, 0.15 * c.r) && Math.abs(u.r - c.r) < 0.15 * c.r)) uniq.push(c);
  // circles packed in a lattice (a coil, a rack face, a hatch) are drawing detail, not devices
  const same = (a: Circle, b: Circle) => a !== b && Math.abs(a.r - b.r) < 0.1 * a.r && Math.hypot(a.x - b.x, a.y - b.y) < 3 * a.r;
  const kept = uniq.filter((c) => uniq.filter((d) => same(c, d)).length < 3);
  const groups = new Map<string, SymGroup>();
  for (const c of kept) {
    const inside = boxes.filter((b) => b.w < 2 * c.r && Math.hypot(b.x + b.w / 2 - c.x, b.y + b.h / 2 - c.y) < 0.7 * c.r);
    const t = inside.length === 1 ? inside[0]!.str.trim().toUpperCase() : "";
    const label = LETTERS.test(t) ? t : "";
    const r = Math.round(c.r * 2) / 2, key = `${r}|${label}`;
    const g = groups.get(key) ?? { key, r, label, pts: [] };
    g.pts.push({ x: c.x, y: c.y }); groups.set(key, g);
  }
  return [...groups.values()].filter((g) => g.pts.length >= min).sort((a, b) => b.pts.length - a.pts.length);
}

/** Plain name for a group: its letter if it has one, and its size across in inches at the sheet's paper size (page units are points). */
export const groupName = (g: SymGroup) => `Round symbol${g.label ? ` "${g.label}"` : ""}, ${(2 * g.r / 72 * 1000 | 0) / 1000}" across`;
