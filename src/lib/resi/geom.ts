import type { Pt, Room } from "./types";

export const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
export const lerp = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

export function area(poly: Pt[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; s += a.x * b.y - b.x * a.y; }
  return Math.abs(s) / 2;
}
export function centroid(poly: Pt[]): Pt {
  let x = 0, y = 0; for (const p of poly) { x += p.x; y += p.y; }
  return { x: x / poly.length, y: y / poly.length };
}
export const edgeLen = (r: Room, i: number) => dist(r.poly[i], r.poly[(i + 1) % r.poly.length]);
export const edgePoint = (r: Room, i: number, d: number): Pt => {
  const a = r.poly[i], b = r.poly[(i + 1) % r.poly.length], L = dist(a, b) || 1;
  return lerp(a, b, Math.min(1, Math.max(0, d / L)));
};
/** Move a point from a wall toward the room's centre by `inset` feet, so markers sit inside the room. */
export function inset(r: Room, p: Pt, inset = 0.6): Pt {
  const c = centroid(r.poly), d = dist(p, c) || 1;
  return { x: p.x + ((c.x - p.x) / d) * inset, y: p.y + ((c.y - p.y) / d) * inset };
}

/** Pieces of a wall edge that are not taken up by doors or openings, as [from, to] distances along the edge. */
export function wallRuns(r: Room, edge: number): [number, number][] {
  const L = edgeLen(r, edge);
  const cuts = r.openings.filter((o) => o.edge === edge).map((o) => [Math.max(0, o.offset), Math.min(L, o.offset + o.width)] as [number, number]).sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = []; let cur = 0;
  for (const [a, b] of cuts) { if (a > cur) out.push([cur, a]); cur = Math.max(cur, b); }
  if (cur < L) out.push([cur, L]);
  return out;
}

/** Even-odd test: is the point inside the polygon. */
export function pointInPoly(p: Pt, poly: Pt[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c; }
  return c;
}
