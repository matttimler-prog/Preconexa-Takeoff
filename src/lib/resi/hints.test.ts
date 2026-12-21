import { describe, expect, it } from "vitest";
import type { Room } from "./types";
import { hintRooms } from "./hints";

const box = (id: string, x: number, w: number, h: number, extra: Partial<Room> = {}): Room => ({ id, name: "Room " + id, type: "other", poly: [{ x, y: 0 }, { x: x + w, y: 0 }, { x: x + w, y: h }, { x, y: h }], openings: [], ...extra });
describe("hintRooms", () => {
  it("names rooms from the symbols inside them and leaves labeled rooms alone", () => {
    const rooms = [box("1", 0, 8, 7), box("2", 10, 13, 13), box("3", 30, 12, 12, { src: "STUDY" })];
    const syms = [{ kind: "fan-exhaust" as const, at: { x: 4, y: 3 } }, { kind: "fan-ceiling" as const, at: { x: 16, y: 6 } }, { kind: "smoke" as const, at: { x: 15, y: 2 } }, { kind: "fan-exhaust" as const, at: { x: 35, y: 3 } }];
    const r = hintRooms(rooms, syms);
    expect(r.rooms.map((x) => x.type)).toEqual(["bath", "bedroom", "other"]);
    expect(r.named).toBe(2);
  });
});
