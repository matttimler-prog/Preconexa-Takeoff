import { describe, expect, it } from "vitest";
import { planFromRooms, roomsFromText } from "./roomtext";
import { solve } from "./sketch/solve";
import { buildPlan } from "./sketch/plan";
import { sayText, spotsIn, type Thing } from "./saytext";
import { cleanHand, handPdf, near, newHand, scaleOf, thin } from "./handpdf";
import type { Room } from "./resi/types";
describe("typed rooms", () => {
  it("reads names and sizes in any order", () => {
    expect(roomsFromText("Kitchen 12x14, 2 offices 10 x 12, Hall 4 by 20 and 8'-6\" x 5' bath")).toEqual([{ name: "Kitchen", w: 144, h: 168 }, { name: "Office 1", w: 120, h: 144 }, { name: "Office 2", w: 120, h: 144 }, { name: "Hall", w: 48, h: 240 }, { name: "Bath", w: 102, h: 60 }]); expect(roomsFromText("draw a 20' x 12' electrical room")).toEqual([{ name: "Electrical Room", w: 240, h: 144 }]); expect(roomsFromText("hello")).toEqual([]);
  });
  it("draws every room at its typed size with nothing that disagrees", () => {
    for (const t of ["Kitchen 12x14, Living 16x18, Bath 8x6, Bedroom 12x12, Hall 4x20, Garage 24x24", "A 10x10, B 10x10, C 10x10, D 10x10", "Shop 40x60", "3 bedrooms 11x12, 2 baths 8x5, kitchen 14x12, living room 20x15"]) {
      const said = roomsFromText(t), p = planFromRooms(said)!, v = solve(p.sketch), plan = buildPlan(p.sketch, v); expect(v.issues.filter((i) => ["conflict", "flipped", "nosize"].includes(i.kind)).map((i) => i.text)).toEqual([]); expect(plan.rooms.length).toBeGreaterThanOrEqual(said.length);
      for (const r of said) { const q = plan.rooms.find((x) => x.name === r.name)!; expect(q, r.name).toBeTruthy(); if (!p.notes.join().includes(r.name)) { expect(Math.abs(q.size!.x - r.w)).toBeLessThan(5.1); expect(Math.abs(q.size!.y - r.h)).toBeLessThan(0.6); } }
    }
  });
});
const T: Thing[] = [{ key: "duplex", wall: true, names: ["receptacle", "outlet", "duplex receptacle"] }, { key: "gfci", wall: true, names: ["gfci receptacle", "gfci"] }, { key: "smoke", wall: false, names: ["smoke detector", "smoke"] }, { key: "troffer24", wall: false, names: ["2x4 troffer", "troffer", "light"] }], RM = [{ id: "1", name: "Break Room" }, { id: "2", name: "Office 1" }, { id: "3", name: "Office 2" }, { id: "4", name: "Kitchen" }, { id: "5", name: "Bedroom 1" }, { id: "6", name: "Bedroom 2" }];
describe("typed layout changes", () => {
  it("adds, removes and renames", () => {
    expect(sayText("add 4 receptacles in the break room", T, RM, null)).toEqual([{ do: "add", key: "duplex", n: 4, rooms: ["1"] }]); expect(sayText("put a smoke detector in every bedroom", T, RM, null)).toEqual([{ do: "add", key: "smoke", n: 1, rooms: ["5", "6"] }]); expect(sayText("two gfci receptacles and 6 lights in kitchen", T, RM, null)).toEqual(expect.arrayContaining([{ do: "add", key: "gfci", n: 2, rooms: ["4"] }, { do: "add", key: "troffer24", n: 6, rooms: ["4"] }]));
    expect(sayText("remove the smoke detector from Office 2", T, RM, null)).toEqual([{ do: "remove", key: "smoke", rooms: ["3"], n: null }]); expect(sayText("rename office 1 to Manager", T, RM, null)).toEqual([{ do: "rename", room: "2", to: "Manager" }]); expect(sayText("add 2 outlets", T, RM, "4")).toEqual([{ do: "add", key: "duplex", n: 2, rooms: ["4"] }]);
  });
  it("asks instead of guessing", () => { expect(sayText("add 2 outlets", T, RM, null)).toHaveProperty("error"); expect(sayText("add an outlet in the office", T, RM, null)).toMatchObject({ error: expect.stringContaining("Office 1, Office 2") }); expect(sayText("add an outlet in the ballroom", T, RM, null)).toHaveProperty("error"); expect(sayText("make it nice", T, RM, "1")).toHaveProperty("error"); });
  it("spreads devices out inside the room", () => {
    const room = { id: "1", name: "x", type: "office", openings: [], poly: [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 10 }, { x: 10, y: 10 }, { x: 10, y: 20 }, { x: 0, y: 20 }] } as Room; const w = spotsIn(room, 6, true, []); expect(w.length).toBe(6); for (let i = 0; i < 6; i++) for (let j = 0; j < i; j++) expect(Math.hypot(w[i]!.at.x - w[j]!.at.x, w[i]!.at.y - w[j]!.at.y)).toBeGreaterThan(5);
    for (const n of [1, 2, 5, 6, 12]) { const c = spotsIn(room, n, false, []); expect(c.length).toBe(n); expect(c.every((p) => !(p.at.x > 10 && p.at.y > 10))).toBe(true); }
  });
});
describe("handwriting pad", () => {
  it("saves every page and reads back what it saved", async () => {
    const h = newHand(); h.pages[0]!.ink.push({ k: "pen", c: "#111827", w: 1.6, pts: thin(Array.from({ length: 400 }, (_, i) => (i % 2 ? 100 + Math.sin(i / 9) * 30 : i))) }, { k: "text", c: "#1d4ed8", w: 14, x: 40, y: 60, s: "Panel “LP-1” ✓" }, { k: "mark", c: "#facc15", w: 14, pts: [40, 60, 160, 62] }, { k: "line", c: "#dc2626", w: 2, pts: [10, 10, 200, 10] }); h.pages.push({ ink: [] });
    const b = await handPdf(h, { lines: true }), { PDFDocument } = await import("pdf-lib"); expect((await PDFDocument.load(b)).getPageCount()).toBe(2); expect(cleanHand(JSON.parse(JSON.stringify(h)))).toEqual(h); expect(scaleOf(h)).toBe(4); expect(near(h.pages[0]!.ink[3]!, 100, 12, 3)).toBe(true); expect(near(h.pages[0]!.ink[3]!, 100, 40, 3)).toBe(false); expect(cleanHand({ pages: [{ ink: [{ k: "pen", pts: [1, NaN] }, null, 5] }] })!.pages[0]!.ink).toEqual([]); expect(cleanHand("x")).toBeNull();
  });
});
