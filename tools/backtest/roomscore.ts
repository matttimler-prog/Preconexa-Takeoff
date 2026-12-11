// Scoring for the room back-test: how many of the rooms on a plan the reader found, at what size, and what it made up.
import { area } from "../../src/lib/resi/geom";
import type { Room, RoomType } from "../../src/lib/resi/types";

export type TruthRoom = { name: string; type: RoomType; sqft?: number };
export type Truth = { rooms: TruthRoom[] };

/** Same test the app uses to accept an automatic scale (Resi.tsx). */
export function looksLikeHouse(rooms: Room[]): boolean {
  const sizes = rooms.map((r) => area(r.poly)), total = sizes.reduce((t, v) => t + v, 0);
  return sizes.filter((v) => v >= 15 && v <= 900).length >= 3 && total >= 500 && total <= 9000;
}

const norm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
const words = (s: string) => s.toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);

/**
 * Match each truth room to one found room: same name first, then same type with the closest area.
 * A found room counts once. `areaOk` counts matches whose area is within 15% of the truth (when the truth gives one).
 */
export function scoreRooms(found: Room[], truth: Truth) {
  const used = new Set<number>();
  const misses: string[] = [];
  let hit = 0, areaOk = 0, areaN = 0, typeOk = 0;
  const pick = (t: TruthRoom): number => {
    const n = norm(t.name), tw = words(t.name);
    let i = found.findIndex((r, k) => !used.has(k) && norm(r.name) === n);
    if (i >= 0) return i;
    i = found.findIndex((r, k) => !used.has(k) && tw.length > 0 && tw.every((w) => words(r.name).includes(w)));
    if (i >= 0) return i;
    let best = -1, bd = Infinity;
    found.forEach((r, k) => {
      if (used.has(k) || r.type !== t.type) return;
      const d = t.sqft ? Math.abs(area(r.poly) - t.sqft) : 0;
      if (d < bd) { bd = d; best = k; }
    });
    return best;
  };
  for (const t of truth.rooms) {
    const i = pick(t);
    if (i < 0) { misses.push(`${t.name} (${t.type}${t.sqft ? `, ${t.sqft} sf` : ""})`); continue; }
    used.add(i); hit++;
    const r = found[i];
    if (r.type === t.type) typeOk++;
    if (t.sqft) {
      areaN++;
      const a = area(r.poly);
      if (Math.abs(a - t.sqft) <= 0.15 * t.sqft) areaOk++;
      else misses.push(`${t.name}: size ${Math.round(a)} sf, plan says ${t.sqft} sf`);
    }
  }
  const total = truth.rooms.length;
  return { total, found: hit, recall: total ? hit / total : 0, typeOk, areaOk, areaN, extra: found.length - used.size, misses };
}
