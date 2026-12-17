import type { Opening, Pt, Room } from "./types";
import { dist, edgeLen, pointInPoly } from "./geom";

type Seg = [number, number, number, number];
/** A door the drawing shows: where it is, how wide, and which way its closed leaf runs. Page units, or feet after `toFeet`. */
export type Door = { x: number; y: number; w: number; ux: number; uy: number };

/**
 * Doors drawn as a swing: a quarter-circle arc plus the straight leaf from the hinge to one end of the arc. `arcs` are the arc pieces as
 * chords (start to end of each curve) and `segs` the straight lines, both in page units; `ft` is feet per page unit. A door is 2 to 4.5 ft wide.
 */
export function findDoors(arcs: Seg[], segs: Seg[], ft: number): Door[] {
  if (!arcs.length || !ft) return [];
  const tol = 0.6 / ft * 0.1 + 0.4; // a little slack in page units for drawing error
  // 1. join arc pieces that meet end to end into chains
  const used = new Array(arcs.length).fill(false), chains: { s: Pt; e: Pt }[] = [];
  const near = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y) <= tol;
  for (let i = 0; i < arcs.length; i++) {
    if (used[i]) continue; used[i] = true;
    let s: Pt = { x: arcs[i][0], y: arcs[i][1] }, e: Pt = { x: arcs[i][2], y: arcs[i][3] }, grew = true, n = 1;
    while (grew && n < 60) {
      grew = false;
      for (let j = 0; j < arcs.length; j++) {
        if (used[j]) continue;
        const a: Pt = { x: arcs[j][0], y: arcs[j][1] }, b: Pt = { x: arcs[j][2], y: arcs[j][3] };
        if (near(e, a)) { e = b; used[j] = true; grew = true; n++; }
        else if (near(e, b)) { e = a; used[j] = true; grew = true; n++; }
        else if (near(s, b)) { s = a; used[j] = true; grew = true; n++; }
        else if (near(s, a)) { s = b; used[j] = true; grew = true; n++; }
      }
    }
    chains.push({ s, e });
  }
  // 2. the straight lines, by where they start and end
  const cell = 8, key = (x: number, y: number) => `${Math.floor(x / cell)},${Math.floor(y / cell)}`;
  const grid = new Map<string, number[]>();
  const put = (x: number, y: number, i: number) => { const k = key(x, y); const l = grid.get(k); if (l) l.push(i); else grid.set(k, [i]); };
  const shortSegs: Seg[] = segs.filter((s) => Math.hypot(s[2] - s[0], s[3] - s[1]) * ft <= 4.8);
  shortSegs.forEach((s, i) => { put(s[0], s[1], i); put(s[2], s[3], i); });
  const leafFrom = (c: Pt, tip: Pt, r: number): boolean => {
    for (const [dx, dy] of [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]]) for (const i of grid.get(key(c.x + dx * cell, c.y + dy * cell)) ?? []) {
      const s = shortSegs[i], a: Pt = { x: s[0], y: s[1] }, b: Pt = { x: s[2], y: s[3] }, L = Math.hypot(b.x - a.x, b.y - a.y);
      if (Math.abs(L - r) > r * 0.15 + tol) continue;
      if ((near(a, c) && near(b, tip)) || (near(b, c) && near(a, tip))) return true;
    }
    return false;
  };
  // 3. a chain that is a quarter circle with a leaf is a door
  const doors: Door[] = [];
  for (const { s, e } of chains) {
    const c = Math.hypot(e.x - s.x, e.y - s.y), r = c / Math.SQRT2, w = r * ft;
    if (w < 2 || w > 4.5) continue;
    const m = { x: (s.x + e.x) / 2, y: (s.y + e.y) / 2 }, px = -(e.y - s.y) / c, py = (e.x - s.x) / c;
    for (const sign of [1, -1]) {
      const C: Pt = { x: m.x + px * (c / 2) * sign, y: m.y + py * (c / 2) * sign };
      for (const [tip, closed] of [[s, e], [e, s]] as [Pt, Pt][]) {
        if (!leafFrom(C, tip, r)) continue;
        // hinge C, the leaf drawn open at `tip`, so the door shut lies from C along to `closed`
        const dx = closed.x - C.x, dy = closed.y - C.y, L = Math.hypot(dx, dy) || 1;
        doors.push({ x: (C.x + closed.x) / 2, y: (C.y + closed.y) / 2, w, ux: dx / L, uy: dy / L });
      }
    }
  }
  // the same door found twice (both ends, or a double arc)
  const out: Door[] = [];
  for (const d of doors) if (!out.some((o) => Math.hypot(o.x - d.x, o.y - d.y) * ft < 0.6)) out.push(d);
  return out;
}

export const toFeet = (d: Door, ft: number): Door => ({ x: d.x * ft, y: d.y * ft, w: d.w, ux: d.ux, uy: d.uy });

/**
 * Put drawn doors on the rooms they sit between. Rooms that get a drawn door lose their guessed ones, since the drawing is better than a guess.
 * A door with a room on only one side is an outside door.
 */
export function applyDoors(rooms: Room[], doors: Door[]): Room[] {
  const out = rooms.map((r) => ({ ...r, openings: [...r.openings] })), got = new Set<number>(), add: { room: number; o: Opening }[] = [];
  for (const d of doors) {
    const hits: { i: number; edge: number; off: number; len: number }[] = [];
    out.forEach((r, i) => {
      let best: { edge: number; off: number; len: number; gap: number } | null = null;
      for (let e = 0; e < r.poly.length; e++) {
        const a = r.poly[e], b = r.poly[(e + 1) % r.poly.length], L = dist(a, b); if (L < 1) continue;
        const ex = (b.x - a.x) / L, ey = (b.y - a.y) / L;
        if (Math.abs(ex * d.ux + ey * d.uy) < 0.9) continue; // the door runs along this wall
        const t = (d.x - a.x) * ex + (d.y - a.y) * ey, gap = Math.abs((d.x - a.x) * -ey + (d.y - a.y) * ex);
        if (gap > 1.3 || t < -0.6 || t > L + 0.6) continue;
        if (!best || gap < best.gap) best = { edge: e, off: t, len: L, gap };
      }
      if (best) hits.push({ i, ...best });
    });
    if (!hits.length) continue;
    for (const h of hits) {
      const r = out[h.i], start = Math.max(0, Math.min(edgeLen(r, h.edge) - 1, h.off - d.w / 2)), width = Math.min(d.w, edgeLen(r, h.edge) - start);
      const other = hits.find((x) => x !== h);
      const exterior = hits.length === 1 && !pointInPoly({ x: d.x + (d.x - centerOfPoly(r.poly).x) * 0.001, y: d.y }, r.poly) ? true : hits.length === 1;
      const o: Opening = { edge: h.edge, offset: start, width, kind: exterior ? "exterior" : "door" };
      if (other && out[other.i].type === "closet") o.toCloset = true;
      add.push({ room: h.i, o }); got.add(h.i);
    }
  }
  for (const i of got) out[i].openings = out[i].openings.filter((o) => o.kind !== "door");
  for (const a of add) {
    const r = out[a.room];
    if (r.openings.some((o) => o.edge === a.o.edge && Math.abs(o.offset - a.o.offset) < 1 && o.kind === a.o.kind)) continue;
    r.openings.push(a.o);
  }
  return out;
}
const centerOfPoly = (p: Pt[]): Pt => ({ x: p.reduce((t, q) => t + q.x, 0) / p.length, y: p.reduce((t, q) => t + q.y, 0) / p.length });
