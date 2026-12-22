import type { Device, DeviceKind, Pt, Room } from "./types";
import { pointInPoly } from "./geom";

/** Devices that mount on a wall (the rest hang from the ceiling or sit in a box, so they do not snap). */
export const WALL_KINDS: ReadonlySet<DeviceKind> = new Set<DeviceKind>([
  "receptacle", "receptacle-gfci", "receptacle-240", "receptacle-weatherproof", "receptacle-dedicated",
  "switch", "switch-3way", "switch-dimmer", "light-exterior", "co", "panel", "disconnect", "data", "tv", "thermostat", "doorbell",
]);
export const isWallKind = (k: DeviceKind) => WALL_KINDS.has(k);

export const normDeg = (d: number): number => { const v = Math.round(d) % 360; return (v < 0 ? v + 360 : v) + 0; };

export type WallHit = { at: Pt; rot: number; roomId: string; edge: number; d: number };

/**
 * The nearest wall to a point, within `tol` feet. Gives the spot on that wall pulled `inset` feet into the room, and the rotation
 * that points the symbol's tail (down the sheet at 0 degrees) at the wall. Doorways are skipped: nothing mounts in a door.
 */
export function wallSnap(rooms: Room[], p: Pt, tol: number, inset = 0.35): WallHit | null {
  let best: WallHit | null = null;
  for (const r of rooms) {
    const n = r.poly.length;
    for (let e = 0; e < n; e++) {
      const a = r.poly[e], b = r.poly[(e + 1) % n], dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy;
      if (L2 < 1e-9) continue;
      const L = Math.sqrt(L2), t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2));
      const q = { x: a.x + t * dx, y: a.y + t * dy }, d = Math.hypot(p.x - q.x, p.y - q.y);
      if (d > tol || (best && d >= best.d)) continue;
      const off = t * L;
      if (r.openings.some((o) => o.edge === e && off > o.offset - 0.25 && off < o.offset + o.width + 0.25)) continue;
      // inward normal: the side of the wall the room is on
      let nx = -dy / L, ny = dx / L;
      const probe = { x: q.x + nx * 0.05, y: q.y + ny * 0.05 };
      if (!pointInPoly(probe, r.poly)) { nx = -nx; ny = -ny; }
      const at = { x: q.x + nx * inset, y: q.y + ny * inset };
      // local +y (the tail) must point at the wall, which is -normal
      const rot = normDeg((Math.atan2(nx, -ny) * 180) / Math.PI);
      best = { at, rot, roomId: r.id, edge: e, d };
    }
  }
  return best;
}

/** Turn a wall device to face its wall without moving it (used for devices the rules placed). */
export function orientToWall(rooms: Room[], d: Device, tol = 1.6): number | undefined {
  if (!isWallKind(d.kind)) return undefined;
  const room = rooms.filter((r) => r.id === d.roomId);
  const hit = wallSnap(room.length ? room : rooms, d.at, tol, 0);
  return hit ? hit.rot : undefined;
}
