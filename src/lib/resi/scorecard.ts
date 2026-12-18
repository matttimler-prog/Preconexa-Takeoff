import type { Room } from "./types";
import { area, pointInPoly } from "./geom";

export type RoomScore = { truth: string; found?: string; iou: number; typeOk: boolean; areaErrPct: number };
export type Scorecard = { rooms: RoomScore[]; recall: number; precision: number; meanIou: number; typeAccuracy: number; areaErrPct: number; extra: string[] };

/** Intersection over union of two rooms (feet), by sampling a 1 ft grid. */
export function iou(a: Room, b: Room): number {
  const xs = [...a.poly, ...b.poly].map((p) => p.x), ys = [...a.poly, ...b.poly].map((p) => p.y);
  let i = 0, u = 0;
  for (let x = Math.min(...xs) + 0.5; x < Math.max(...xs); x += 1) for (let y = Math.min(...ys) + 0.5; y < Math.max(...ys); y += 1) {
    const p = { x, y }, ia = pointInPoly(p, a.poly), ib = pointInPoly(p, b.poly);
    if (ia && ib) i++; if (ia || ib) u++;
  }
  return u ? i / u : 0;
}

/**
 * Scores the rooms the reader found against a house a person has checked room by room. Each true room takes the found room that covers
 * it best; a match counts when they overlap by at least 50%. Found rooms that matched nothing are listed as extra.
 */
export function scoreRooms(found: Room[], truth: Room[]): Scorecard {
  const used = new Set<string>(), rooms: RoomScore[] = [];
  for (const t of truth) {
    const best = found.filter((f) => !used.has(f.id)).map((f) => ({ f, v: iou(f, t) })).sort((x, y) => y.v - x.v)[0];
    if (best && best.v >= 0.5) { used.add(best.f.id); rooms.push({ truth: t.name, found: best.f.name, iou: best.v, typeOk: best.f.type === t.type, areaErrPct: Math.round(100 * Math.abs(area(best.f.poly) - area(t.poly)) / Math.max(1, area(t.poly))) }); }
    else rooms.push({ truth: t.name, iou: best?.v ?? 0, typeOk: false, areaErrPct: 100 });
  }
  const hit = rooms.filter((r) => r.found), n = Math.max(1, truth.length);
  return {
    rooms, recall: hit.length / n, precision: found.length ? hit.length / found.length : 0,
    meanIou: rooms.reduce((s, r) => s + r.iou, 0) / n, typeAccuracy: hit.length ? hit.filter((r) => r.typeOk).length / hit.length : 0,
    areaErrPct: Math.round(rooms.reduce((s, r) => s + r.areaErrPct, 0) / n), extra: found.filter((f) => !used.has(f.id)).map((f) => f.name),
  };
}
