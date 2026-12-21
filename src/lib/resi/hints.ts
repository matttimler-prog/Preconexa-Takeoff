import type { DeviceKind, Pt, Room } from "./types";
import { area, pointInPoly } from "./geom";

/**
 * Names unnamed rooms from the symbols drawn inside them, the way a person reads an electrical plan: an exhaust fan in a small room is a
 * bath, a ceiling fan with a smoke alarm in a mid-size room is a bedroom, a ceiling fan in a big room is the living area. Only rooms with
 * no label of their own change, and each is named "(from symbols)" so it shows for a check. `symbols` are in feet like the rooms.
 */
export function hintRooms(rooms: Room[], symbols: { kind: DeviceKind; at: Pt }[]): { rooms: Room[]; named: number } {
  let named = 0;
  const out = rooms.map((r) => {
    if (r.src || r.type !== "other") return r;
    const inside = symbols.filter((s) => pointInPoly(s.at, r.poly)).map((s) => s.kind), a = area(r.poly), has = (k: DeviceKind) => inside.includes(k);
    const set = (type: Room["type"], name: string): Room => { named++; return { ...r, type, name: `${name} (from symbols)` }; };
    if (has("fan-exhaust") && a <= 110) return set("bath", "Bath");
    if (has("fan-ceiling") && (has("smoke") || has("smoke-co")) && a >= 90 && a <= 260) return set("bedroom", "Bedroom");
    if (has("fan-ceiling") && a > 260) return set("living", "Living");
    return r;
  });
  return { rooms: out, named };
}
