import type { Pt, Room, RoomType } from "./types";
import { area, dist, edgeLen } from "./geom";

/** A distinct, soft color for each room on the sheet. Stable by position in the list so a room keeps its color while you edit. */
export const ROOM_COLORS = ["#ef4444", "#3b82f6", "#22c55e", "#f59e0b", "#a855f7", "#14b8a6", "#ec4899", "#84cc16", "#f97316", "#6366f1", "#06b6d4", "#d946ef"];
export const roomColor = (rooms: Room[], id: string): string => ROOM_COLORS[Math.max(0, rooms.findIndex((r) => r.id === id)) % ROOM_COLORS.length];

/** Typical size limits (sq ft, inside) by room type. Outside them a room is probably merged with its neighbor or cut short, so it is flagged for a look. */
const LIMITS: Partial<Record<RoomType, [number, number]>> = {
  bedroom: [60, 450], bath: [18, 220], halfbath: [10, 60], kitchen: [60, 600], laundry: [20, 160], closet: [3, 120], hall: [8, 200], foyer: [15, 250],
  garage: [150, 1000], office: [50, 300], dining: [60, 400], living: [100, 900], family: [100, 900], utility: [10, 200],
};

export type RoomFlag = { room: string; why: string };
/** Why a room needs a person's eye, or an empty list. */
export function roomFlags(r: Room): string[] {
  const out: string[] = [], sf = area(r.poly), lim = LIMITS[r.type];
  if (lim && sf < lim[0]) out.push(`only ${Math.round(sf)} sq ft for ${/^[aeiou]/i.test(r.type) ? "an" : "a"} ${r.type}: cut short?`);
  if (lim && sf > lim[1]) out.push(`${Math.round(sf)} sq ft is large for ${/^[aeiou]/i.test(r.type) ? "an" : "a"} ${r.type}: merged with a neighbor?`);
  if (r.merged?.length) out.push(`more than one name inside it (${r.merged.join(", ")})`);
  if (/^room$/i.test(r.name.trim()) || !r.name.trim()) out.push("no name read");
  const xs = r.poly.map((p) => p.x), ys = r.poly.map((p) => p.y), w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
  if (Math.min(w, h) > 0 && Math.max(w, h) / Math.min(w, h) > 5 && !["hall", "closet", "stairs"].includes(r.type)) out.push("a long thin shape: a strip of another room?");
  if (r.type === "bedroom" && r.openings.filter((o) => !o.toCloset).length === 0) out.push("no door read");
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
