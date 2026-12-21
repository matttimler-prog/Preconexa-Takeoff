import type { Pt, Room } from "./types";
import { area, centroid, pointInPoly } from "./geom";
import { iou } from "./scorecard";

const shift = (r: Room, d: Pt): Room => ({ ...r, poly: r.poly.map((p) => ({ x: p.x + d.x, y: p.y + d.y })) });
const ratioOk = (a: number, b: number) => a > 0 && b > 0 && Math.max(a, b) / Math.min(a, b) <= 2.2;

/**
 * Finds how far room set `src` (another page of the same house) must move to lie on room set `dst`. Every pairing of a large source room
 * with a destination room proposes a shift; the shift that lands the most source area inside similar-sized destination rooms wins.
 */
export function alignRooms(src: Room[], dst: Room[]): { d: Pt; score: number } | null {
  if (!src.length || !dst.length) return null;
  const big = [...src].sort((a, b) => area(b.poly) - area(a.poly)).slice(0, 5);
  let best: { d: Pt; score: number } | null = null;
  for (const s of big) for (const t of dst) {
    if (!ratioOk(area(s.poly), area(t.poly))) continue;
    const cs = centroid(s.poly), ct = centroid(t.poly), d = { x: ct.x - cs.x, y: ct.y - cs.y };
    let score = 0;
    for (const r of src) {
      const c = centroid(r.poly), at = { x: c.x + d.x, y: c.y + d.y };
      const hit = dst.find((o) => pointInPoly(at, o.poly));
      if (hit && ratioOk(area(r.poly), area(hit.poly))) score += area(r.poly);
    }
    if (!best || score > best.score) best = { d, score };
  }
  const total = src.reduce((n, r) => n + area(r.poly), 0);
  return best && best.score >= total * 0.4 ? best : null;
}

/**
 * Carries what is known about the house from one page to another: when a room on the other page lines up with a room here, this room takes
 * its name and type if it had none of its own, and takes its confirmed mark when the two shapes agree closely. Rooms that match nothing are
 * left alone, and `matched` says how many lined up so the caller can tell the person.
 */
export function transferRooms(src: Room[], dst: Room[]): { rooms: Room[]; matched: number; named: number; confirmed: number } {
  const al = alignRooms(src, dst);
  if (!al) return { rooms: dst, matched: 0, named: 0, confirmed: 0 };
  const moved = src.map((r) => shift(r, al.d)), used = new Set<string>();
  let matched = 0, named = 0, confirmed = 0;
  const rooms = dst.map((r) => {
    const cand = moved.filter((m) => !used.has(m.id)).map((m) => ({ m, v: iou(m, r) })).sort((a, b) => b.v - a.v)[0];
    if (!cand || cand.v < 0.35) return r;
    used.add(cand.m.id); matched++;
    const known = !!cand.m.src || !!cand.m.confirmed, mine = !!r.src && r.type !== "other";
    let out = r;
    if (known && !mine && cand.m.type !== "other") { out = { ...out, name: cand.m.name.replace(/\s*\(assumed\)$/, ""), type: cand.m.type, src: cand.m.src ?? out.src }; named++; }
    if (cand.m.confirmed && cand.v >= 0.6) { out = { ...out, confirmed: true }; confirmed++; }
    return out;
  });
  return { rooms, matched, named, confirmed };
}
