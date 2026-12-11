import type { Layout, Room } from "./types";
import { area, centroid, dist } from "./geom";

/**
 * Dwelling units. A plan with two or more kitchens that are not part of one room (a duplex, a twin home, a small multi-family)
 * is more than one dwelling: each gets its own panel, load calc and meter position. Each room goes with the nearest kitchen.
 * A person can change a room's unit; once any room has one, the plan is left as set.
 */
export function assignUnits(rooms: Room[]): Room[] {
  if (rooms.some((r) => r.unit)) return rooms;
  const groups: Room[][] = [];
  for (const k of rooms.filter((r) => r.type === "kitchen" && area(r.poly) >= 70)) {
    // two kitchen labels in one kitchen read as two pieces that touch; mirrored units put their kitchens back to back across a party wall
    const near = groups.filter((g) => g.some((x) => dist(centroid(x.poly), centroid(k.poly)) <= 22 && gap(x, k) < 0.4));
    near.forEach((g) => groups.splice(groups.indexOf(g), 1));
    groups.push([k, ...near.flat()]);
  }
  if (groups.length < 2) return rooms;
  const at = (g: Room[]) => centroid(g[0].poly);
  groups.sort((a, b) => at(a).x - at(b).x || at(a).y - at(b).y);
  const cuts = partyCuts(rooms, groups);
  if (cuts) return rooms.map((r) => { const v = cuts.pos(centroid(r.poly)); return { ...r, unit: 1 + cuts.at.filter((c) => c < v).length }; });
  return rooms.map((r) => ({ ...r, unit: unitNear(centroid(r.poly), groups) }));
}

/** Townhomes and side-by-side duplexes are split by party walls that no room crosses. Between each pair of neighbouring kitchens, find the
 *  widest strip that no living space crosses and cut there; a room then goes with the unit on its side of the cuts, which places a
 *  bedroom on the far side of its own unit right even when the next unit's kitchen is nearer. Garages, porches and leftover spaces are
 *  left out of the search (a row of garages need not line up with the units). Null when a pair of kitchens has no such strip between them. */
function partyCuts(rooms: Room[], groups: Room[][]): { at: number[]; pos: (p: { x: number; y: number }) => number } | null {
  const cs = groups.map((g) => centroid(g[0].poly));
  const sx = Math.max(...cs.map((c) => c.x)) - Math.min(...cs.map((c) => c.x)), sy = Math.max(...cs.map((c) => c.y)) - Math.min(...cs.map((c) => c.y));
  const pos = sx >= sy ? (p: { x: number; y: number }) => p.x : (p: { x: number; y: number }) => p.y;
  const spans = rooms.filter((r) => !["garage", "porch", "other"].includes(r.type) && area(r.poly) >= 20)
    .map((r) => { const v = r.poly.map(pos); return [Math.min(...v) + 0.25, Math.max(...v) - 0.25] as const; }).filter(([a, b]) => b > a);
  const c = cs.map(pos).sort((a, b) => a - b), at: number[] = [];
  for (let i = 0; i + 1 < c.length; i++) {
    const lo = c[i], hi = c[i + 1];
    const edges = [lo, hi, ...spans.flat().filter((e) => e > lo && e < hi)].sort((a, b) => a - b);
    let best: [number, number] | null = null;
    for (let j = 0; j + 1 < edges.length; j++) {
      const m = (edges[j] + edges[j + 1]) / 2;
      if (edges[j + 1] - edges[j] < 0.2 || spans.some(([a, b]) => a < m && b > m)) continue;
      if (!best || edges[j + 1] - edges[j] > best[1] - best[0]) best = [edges[j], edges[j + 1]];
    }
    if (!best) return null;
    at.push((best[0] + best[1]) / 2);
  }
  return { at, pos };
}

const segD = (p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) => { const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L)) : 0; return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy); };
/** Closest approach of two room outlines, in feet. */
const gap = (u: Room, v: Room) => Math.min(...u.poly.map((p) => Math.min(...v.poly.map((_, i) => segD(p, v.poly[i], v.poly[(i + 1) % v.poly.length])))), ...v.poly.map((p) => Math.min(...u.poly.map((_, i) => segD(p, u.poly[i], u.poly[(i + 1) % u.poly.length])))));

const unitNear = (c: { x: number; y: number }, groups: Room[][]): number => {
  let best = 0, bd = Infinity;
  groups.forEach((g, i) => { const d = Math.min(...g.map((k) => dist(centroid(k.poly), c))); if (d < bd) { bd = d; best = i; } });
  return best + 1;
};

/** The units on a plan, in order. Empty for a single dwelling. */
export const unitsOf = (rooms: Pick<Room, "unit">[]): number[] => { const u = [...new Set(rooms.map((r) => r.unit ?? 0).filter((x) => x > 0))].sort((a, b) => a - b); return u.length > 1 ? u : []; };

/** A room's unit: its own, or for a room added by hand, the unit of the nearest room that has one. */
export function unitOfRoom(r: Room, rooms: Room[]): number {
  if (r.unit) return r.unit;
  const c = centroid(r.poly);
  const near = rooms.filter((x) => x.unit).map((x) => ({ u: x.unit!, d: dist(centroid(x.poly), c) })).sort((a, b) => a.d - b.d)[0];
  return near?.u ?? 0;
}

/** Split a layout into one layout per dwelling unit (rooms, their devices, and circuits that serve them). One entry for a single dwelling. */
export function unitLayouts<L extends Pick<Layout, "rooms" | "devices" | "circuits">>(l: L): { unit: number; layout: L }[] {
  const us = unitsOf(l.rooms);
  if (!us.length) return [{ unit: 0, layout: l }];
  const unitOf = new Map(l.rooms.map((r) => [r.id, unitOfRoom(r, l.rooms)]));
  const unitOfDev = new Map(l.devices.map((d) => [d.id, unitOf.get(d.roomId) ?? 0]));
  return us.map((u) => {
    const rooms = l.rooms.filter((r) => unitOf.get(r.id) === u);
    const devices = l.devices.filter((d) => unitOf.get(d.roomId) === u);
    const circuits = l.circuits.filter((c) => (c.unit ?? (c.deviceIds.find((i) => unitOfDev.has(i)) ? unitOfDev.get(c.deviceIds.find((i) => unitOfDev.has(i))!) : us[0])) === u);
    return { unit: u, layout: { ...l, rooms, devices, circuits } };
  });
}
