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
    const near = groups.filter((g) => g.some((x) => dist(centroid(x.poly), centroid(k.poly)) <= 22));
    near.forEach((g) => groups.splice(groups.indexOf(g), 1));
    groups.push([k, ...near.flat()]);
  }
  if (groups.length < 2) return rooms;
  const at = (g: Room[]) => centroid(g[0].poly);
  groups.sort((a, b) => at(a).x - at(b).x || at(a).y - at(b).y);
  return rooms.map((r) => ({ ...r, unit: unitNear(centroid(r.poly), groups) }));
}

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
