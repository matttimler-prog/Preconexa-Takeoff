import { describe, expect, it } from "vitest";
import type { Room } from "./types";
import { transferRooms } from "./transfer";

const box = (id: string, name: string, type: Room["type"], x: number, y: number, w: number, h: number, extra: Partial<Room> = {}): Room =>
  ({ id, name, type, poly: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }], openings: [], ...extra });
describe("transferRooms", () => {
  it("names unnamed rooms on another drawing of the same house, wherever that drawing sits on its sheet", () => {
    const floor = [box("a", "Kitchen", "kitchen", 0, 0, 14, 12, { src: "KITCHEN", confirmed: true }), box("b", "Bath", "bath", 14, 0, 8, 9, { src: "BATH" }), box("c", "Bedroom", "bedroom", 0, 12, 14, 14, { src: "BEDROOM" })];
    const elec = [box("x", "Room 1", "other", 300, 400, 14.5, 12), box("y", "Room 2", "other", 314.5, 400, 8, 9), box("z", "Room 3", "other", 300, 412, 14, 14), box("w", "Junk", "other", 900, 900, 5, 5)];
    const r = transferRooms(floor, elec);
    expect(r.matched).toBe(3);
    expect(r.rooms.map((x) => x.type)).toEqual(["kitchen", "bath", "bedroom", "other"]);
    expect(r.rooms[0].confirmed).toBe(true);
    expect(r.rooms[1].confirmed).toBeFalsy();
  });
  it("does nothing when the pages do not line up", () => {
    const r = transferRooms([box("a", "K", "kitchen", 0, 0, 10, 10, { src: "K" })], [box("x", "Room 1", "other", 0, 0, 40, 40)]);
    expect(r.matched).toBe(0);
  });
});
