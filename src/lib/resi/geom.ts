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

/** The middle of a room's bounding box when that is inside the room, else the middle of its outline. A fan box goes here. */
export function centerOf(r: Room): Pt {
  const xs = r.poly.map((p) => p.x), ys = r.poly.map((p) => p.y);
  const m = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
  return pointInPoly(m, r.poly) ? m : centroid(r.poly);
}

/** Distance from a point to the nearest edge of a room. */
export function distToRoom(p: Pt, r: Room): number {
  let best = Infinity;
  for (let i = 0; i < r.poly.length; i++) {
    const a = r.poly[i], b = r.poly[(i + 1) % r.poly.length], dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L)) : 0;
    best = Math.min(best, Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy));
  }
  return best;
}

/** Unit vector pointing into the room from the middle of one of its edges. */
export function inwardNormal(r: Room, edge: number): Pt {
  const a = r.poly[edge], b = r.poly[(edge + 1) % r.poly.length], L = dist(a, b) || 1, ux = (b.x - a.x) / L, uy = (b.y - a.y) / L;
  const m = lerp(a, b, 0.5), n1 = { x: -uy, y: ux };
  return pointInPoly({ x: m.x + n1.x * 0.5, y: m.y + n1.y * 0.5 }, r.poly) ? n1 : { x: uy, y: -ux };
}

/**
 * Stretches of wall where two rooms run into each other with no wall between (their outlines touch): the kitchen into the great room,
 * the great room into the stair. Receptacles are not put on these, they are not walls. Returned per room as synthetic openings.
 */
export function openBoundaries(rooms: Room[], among: string[]): Map<string, NonNullable<Room["openings"]>> {
  const out = new Map<string, Room["openings"]>();
  const rs = rooms.filter((r) => among.includes(r.type));
  for (const A of rs) for (const B of rs) {
    if (A === B) continue;
    for (let e = 0; e < A.poly.length; e++) {
      const a0 = A.poly[e], a1 = A.poly[(e + 1) % A.poly.length], L = dist(a0, a1); if (L < 1) continue;
      const ux = (a1.x - a0.x) / L, uy = (a1.y - a0.y) / L;
      for (let f = 0; f < B.poly.length; f++) {
        const b0 = B.poly[f], b1 = B.poly[(f + 1) % B.poly.length], M = dist(b0, b1); if (M < 1) continue;
        if (Math.abs(((b1.x - b0.x) * uy - (b1.y - b0.y) * ux) / M) > 0.05) continue; // not parallel
        const off = Math.abs((b0.x - a0.x) * -uy + (b0.y - a0.y) * ux); if (off > 0.2) continue; // a wall is thicker than this: rooms that really meet run together
        const t0 = (b0.x - a0.x) * ux + (b0.y - a0.y) * uy, t1 = (b1.x - a0.x) * ux + (b1.y - a0.y) * uy;
        const lo = Math.max(0, Math.min(t0, t1)), hi = Math.min(L, Math.max(t0, t1));
        if (hi - lo < 1) continue;
        // a door or opening on that stretch means there is a wall there, with a way through it
        const hasWay = (R: Room, ed: number, x0: number, x1: number) => R.openings.some((o) => o.edge === ed && o.offset < x1 && o.offset + o.width > x0);
        const vx = (b1.x - b0.x) / M, vy = (b1.y - b0.y) / M, onB = (t: number) => (a0.x + ux * t - b0.x) * vx + (a0.y + uy * t - b0.y) * vy, q0 = Math.min(onB(lo), onB(hi)), q1 = Math.max(onB(lo), onB(hi));
        if (hasWay(A, e, lo, hi) || hasWay(B, f, q0, q1)) continue;
        const list = out.get(A.id) ?? []; list.push({ edge: e, offset: lo, width: hi - lo, kind: "opening", open: true }); out.set(A.id, list);
      }
    }
  }
  return out as Map<string, NonNullable<Room["openings"]>>;
}
