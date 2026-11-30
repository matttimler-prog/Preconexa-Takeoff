import type { Pt } from "./measure";
import type { TBox } from "./textboxes";

/** Sheets that explain symbols instead of showing the building: legends, schedules, abbreviations. Their tags are not on the plan. */
export const looksLikeScheduleSheet = (boxes: TBox[]): boolean => {
  const txt = boxes.map((b) => b.str).join(" ").toUpperCase();
  return /FIXTURE SCHEDULE|ELECTRICAL LEGEND|SYMBOL LEGEND|ABBREVIATIONS|LIGHTING SCHEDULE|PANEL SCHEDULE/.test(txt);
};

const isTag = (s: string) => /^[A-Z][A-Z0-9]{0,4}(?:[-.][A-Z0-9]{1,3})?$/.test(s);

/**
 * Reads the tag column of a fixture/equipment schedule: the short codes listed under a "TYPE" (or "MARK"/"TAG") heading.
 * Returns codes in the order printed. Nothing is guessed if no such heading is found.
 */
export function guessTags(boxes: TBox[]): string[] {
  // The heading row must also say DESCRIPTION, so a circuit schedule's "MARK" column is not mistaken for fixture tags.
  const heads = boxes.filter((b) => /^(TYPE|MARK|TAG)$/i.test(b.str.trim()) && boxes.some((o) => /DESCRIPTION/i.test(o.str) && Math.abs(o.y - b.y) < 8 && o.x > b.x));
  const head = heads.find((b) => /^TYPE$/i.test(b.str.trim())) ?? heads[0];
  if (!head) return [];
  const col = boxes.filter((b) => b.y > head.y + head.h * 0.5 && b.y < head.y + 900 && Math.abs(b.x - head.x) < Math.max(18, head.w * 1.5) && isTag(b.str.trim().toUpperCase()));
  const seen = new Set<string>(), out: string[] = [];
  for (const b of col.sort((p, q) => p.y - q.y)) { const t = b.str.trim().toUpperCase(); if (!seen.has(t)) { seen.add(t); out.push(t); } }
  return out;
}

/** Centers of every text run that is exactly a tag (case-insensitive). Runs with extra words are not matched. */
export function findTags(boxes: TBox[], tags: string[]): Record<string, Pt[]> {
  const want = new Map(tags.map((t) => [t.trim().toUpperCase(), t.trim().toUpperCase()] as const).filter(([k]) => k));
  const out: Record<string, Pt[]> = {};
  for (const k of want.keys()) out[k] = [];
  for (const b of boxes) {
    const k = b.str.trim().toUpperCase();
    if (want.has(k)) out[k]!.push({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
  }
  return out;
}
