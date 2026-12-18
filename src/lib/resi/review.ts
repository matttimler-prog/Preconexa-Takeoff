import type { Pt, Room, RoomType } from "./types";
import { area, dist, edgeLen, pointInPoly } from "./geom";

/** A distinct, soft color for each room on the sheet. Stable by position in the list so a room keeps its color while you edit. */
export const ROOM_COLORS = ["#ef4444", "#3b82f6", "#22c55e", "#f59e0b", "#a855f7", "#14b8a6", "#ec4899", "#84cc16", "#f97316", "#6366f1", "#06b6d4", "#d946ef"];
export const roomColor = (rooms: Room[], id: string): string => ROOM_COLORS[Math.max(0, rooms.findIndex((r) => r.id === id)) % ROOM_COLORS.length];

/** Typical size limits (sq ft, inside) by room type. Outside them a room is probably merged with its neighbor or cut short, so it is flagged for a look. */
const LIMITS: Partial<Record<RoomType, [number, number]>> = {
  bedroom: [60, 450], bath: [18, 220], halfbath: [10, 60], kitchen: [60, 600], laundry: [20, 160], closet: [3, 120], hall: [8, 200], foyer: [15, 160],
  garage: [150, 1000], office: [50, 300], dining: [60, 400], living: [100, 900], family: [100, 900], utility: [10, 200],
};

export type RoomFlag = { room: string; why: string };
/** Why a room needs a person's eye, or an empty list. */
export function roomFlags(r: Room, all: Room[] = []): string[] {
  const out: string[] = [], sf = area(r.poly), lim = LIMITS[r.type];
  if (lim && sf < lim[0]) out.push(`only ${Math.round(sf)} sq ft for ${/^[aeiou]/i.test(r.type) ? "an" : "a"} ${r.type}: cut short?`);
  if (lim && sf > lim[1]) out.push(`${Math.round(sf)} sq ft is large for ${/^[aeiou]/i.test(r.type) ? "an" : "a"} ${r.type}: merged with a neighbor?`);
  if (r.merged?.length) out.push(`more than one name inside it (${r.merged.join(", ")})`);
  if (/^room$/i.test(r.name.trim()) || !r.name.trim()) out.push("no name read");
  const xs = r.poly.map((p) => p.x), ys = r.poly.map((p) => p.y), w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
  if (Math.min(w, h) > 0 && Math.max(w, h) / Math.min(w, h) > 5 && !["hall", "closet", "stairs"].includes(r.type)) out.push("a long thin shape: a strip of another room?");
  if (r.type === "bedroom" && r.openings.filter((o) => !o.toCloset).length === 0) out.push("no door read");
  if (r.poly.length >= 5 && !["hall", "stairs", "closet"].includes(r.type)) { const hull = hullArea(r.poly); if (hull > 0 && sf / hull < 0.72) out.push(`ragged shape (fills ${Math.round((100 * sf) / hull)}% of its outline): leaked into a neighbor?`); }
  const over = all.filter((o) => o.id !== r.id).map((o) => ({ o, f: overlapShare(r, o) })).filter((x) => x.f >= 0.2).sort((a, b) => b.f - a.f)[0];
  if (over) out.push(`${Math.round(over.f * 100)}% of it overlaps ${over.o.name}: the shapes cross`);
  return out;
}

/** The living area the sheet prints (like "MAIN FLOOR AREA - 1620 S.F."), from the sheet's words. Returns null when none is found. */
export function printedArea(strs: string[]): { sf: number; text: string } | null {
  const joined = strs.map((s) => s.trim()).filter(Boolean);
  const re = /(\d{1,2},\d{3}|\d{3,5})\s*(?:S\.?\s*F\.?|SQ\.?\s*FT\.?|SQUARE\s*F)/i;
  const labelled = /(FLOOR|LIVING|HEATED|TOTAL|MAIN|AREA)/i;
  // a line that holds both the label and the number, then a number on the label's neighbor
  for (let i = 0; i < joined.length; i++) {
    const m = joined[i].match(re);
    if (m && (labelled.test(joined[i]) || (i > 0 && labelled.test(joined[i - 1])))) return { sf: Number(m[1].replace(/,/g, "")), text: joined[i] };
  }
  return null;
}

/**
 * Compare the rooms found with the area the sheet prints. Rooms are measured inside the walls; the printed area is usually to the outside
 * of the framing, so the rooms' total is scaled by `outsideFactor` before comparing. Garages and porches are left out of living area.
 */
export function areaCheck(rooms: Room[], printed: number, outsideFactor: number): { found: number; outside: number; pct: number; ok: boolean } {
  const living = rooms.filter((r) => !["garage", "porch", "basement"].includes(r.type));
  const found = living.reduce((t, r) => t + area(r.poly), 0), outside = found * outsideFactor, pct = (outside - printed) / printed * 100;
  return { found, outside, pct, ok: Math.abs(pct) <= 12 };
}

/** Put a corner into the middle of an edge, keeping every opening and counter on the same stretch of wall. */
export function splitEdge(r: Room, e: number): Room {
  const n = r.poly.length, a = r.poly[e], b = r.poly[(e + 1) % n], L = dist(a, b), mid = L / 2, m: Pt = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const poly = [...r.poly.slice(0, e + 1), m, ...r.poly.slice(e + 1)];
  const re = (edge: number, from: number, to?: number) => {
    if (edge < e) return { edge, from, to };
    if (edge > e) return { edge: edge + 1, from, to };
    return from >= mid ? { edge: e + 1, from: from - mid, to: to === undefined ? undefined : to - mid } : { edge: e, from, to: to === undefined ? undefined : Math.min(to, mid) };
  };
  return {
    ...r, poly,
    openings: r.openings.map((o) => { const x = re(o.edge, o.offset + o.width / 2); return { ...o, edge: x.edge, offset: Math.max(0, x.from - o.width / 2) }; }),
    counters: r.counters?.map((c) => { const x = re(c.edge, c.from, c.to); return { edge: x.edge, from: x.from, to: x.to ?? c.to }; }),
  };
}

/** Take a corner out (at least 3 remain). Openings on the two edges that meet there stay on the joined wall. */
export function removeVertex(r: Room, v: number): Room {
  const n = r.poly.length; if (n <= 3) return r;
  const prev = (v + n - 1) % n, lenPrev = edgeLen(r, prev);
  const poly = r.poly.filter((_, i) => i !== v);
  const map = (edge: number, off: number) => {
    // edges: prev (ends at v) and v (starts at v) join into one
    let ne = edge, no = off;
    if (edge === v) { ne = prev; no = off + lenPrev; }
    if (ne > v) ne -= 1;
    if (edge === prev && prev > v) ne = prev - 1;
    return { edge: ne, off: no };
  };
  return {
    ...r, poly,
    openings: r.openings.map((o) => { const x = map(o.edge, o.offset); return { ...o, edge: x.edge, offset: x.off }; }),
    counters: r.counters?.map((c) => { const f = map(c.edge, c.from), t = map(c.edge, c.to); return { edge: f.edge, from: f.off, to: t.off }; }),
  };
}

/** The share of room a that lies inside room b, by sampling a on a 1 ft grid (rooms are in feet). */
export function overlapShare(a: Room, b: Room): number {
  const ax = a.poly.map((p) => p.x), ay = a.poly.map((p) => p.y), bx = b.poly.map((p) => p.x), by = b.poly.map((p) => p.y);
  if (Math.max(...ax) < Math.min(...bx) || Math.min(...ax) > Math.max(...bx) || Math.max(...ay) < Math.min(...by) || Math.min(...ay) > Math.max(...by)) return 0;
  let n = 0, k = 0;
  for (let x = Math.min(...ax) + 0.5; x < Math.max(...ax); x += 1) for (let y = Math.min(...ay) + 0.5; y < Math.max(...ay); y += 1) {
    const p = { x, y }; if (!pointInPoly(p, a.poly)) continue; n++; if (pointInPoly(p, b.poly)) k++;
  }
  return n ? k / n : 0;
}

/** Area of the convex hull of a polygon's corners. */
export function hullArea(poly: Pt[]): number {
  const pts = [...poly].sort((a, b) => a.x - b.x || a.y - b.y), cr = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (list: Pt[]) => { const h: Pt[] = []; for (const p of list) { while (h.length >= 2 && cr(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop(); h.push(p); } h.pop(); return h; };
  return area([...half(pts), ...half([...pts].reverse())]);
}
