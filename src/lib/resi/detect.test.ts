import { edgePoint } from "./geom";
import { describe, expect, it } from "vitest";
import type { Raster } from "../rasterfill";
import { classify, detectRegions, inferOpenings, rectify, regionsToRooms, roomsFromPlan, sharedWalls } from "./detect";
import { area } from "./geom";
import type { Room } from "./types";

/** A synthetic 10 px per foot plan: walls are black boxes, doors are gaps. */
function plan(W: number, H: number, walls: [number, number, number, number][], gaps: [number, number, number, number][] = []): Raster {
  const data = new Uint8ClampedArray(W * H * 4).fill(255);
  const fill = (x0: number, y0: number, x1: number, y1: number, v: number) => { for (let y = Math.max(0, y0); y < Math.min(H, y1); y++) for (let x = Math.max(0, x0); x < Math.min(W, x1); x++) { const i = (y * W + x) * 4; data[i] = data[i + 1] = data[i + 2] = v; data[i + 3] = 255; } };
  for (const [x0, y0, x1, y1] of walls) fill(x0, y0, x1, y1, 0);
  for (const [x0, y0, x1, y1] of gaps) fill(x0, y0, x1, y1, 255);
  return { w: W, h: H, data };
}
const T = 5; // wall thickness in px
const box = (x0: number, y0: number, x1: number, y1: number): [number, number, number, number][] => [[x0, y0, x1, y0 + T], [x0, y1 - T, x1, y1], [x0, y0, x0 + T, y1], [x1 - T, y0, x1, y1]];
const house = () => {
  const walls: [number, number, number, number][] = [
    ...box(20, 20, 420, 320),
    [217, 20, 222, 320], [20, 167, 420, 172], [217, 167, 222, 320], [317, 170, 322, 320],
    [20, 267, 70, 272], [67, 267, 72, 320], // closet inside bed 1
  ];
  const gaps: [number, number, number, number][] = [
    [215, 60, 224, 90],   // living to kitchen
    [40, 165, 70, 174],   // living to bed 1
    [340, 165, 370, 174], // kitchen to bed 2
    [215, 230, 224, 260], // bed 1 to bath
    [65, 280, 74, 310],   // bed 1 to closet
    [100, 18, 130, 27],   // exterior door on living
  ];
  return plan(440, 340, walls, gaps);
};
const FT = 0.1;

describe("detectRegions", () => {
  const img = house();
  const regions = detectRegions(img, { radiiPx: [17, 10, 5, 1], minAreaPx: 8 * 100, maxAreaPx: 2500 * 100 });
  const at = (x: number, y: number) => regions.filter((r) => { let c = false; const p = r.poly; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i].y > y) !== (p[j].y > y) && x < ((p[j].x - p[i].x) * (y - p[i].y)) / (p[j].y - p[i].y) + p[i].x) c = !c; return c; });
  it("finds the five rooms and the closet", () => expect(regions.length).toBe(6));
  it("each room centre falls in exactly one region (no overlaps, nothing missed)", () => {
    for (const [x, y] of [[120, 90], [320, 90], [120, 220], [270, 245], [370, 245], [45, 295]]) expect(at(x, y).length).toBe(1);
  });
  it("areas are within 10% of the drawn rooms", () => {
    const sq = (r: (typeof regions)[number]) => area(r.poly) * FT * FT;
    const living = at(120, 90)[0], kitchen = at(320, 90)[0], bath = at(270, 245)[0], closet = at(45, 295)[0];
    expect(sq(living)).toBeGreaterThan(19.5 * 14.5 * 0.9); expect(sq(living)).toBeLessThan(19.5 * 14.5 * 1.1);
    expect(sq(kitchen)).toBeGreaterThan(19.5 * 14.5 * 0.9); expect(sq(kitchen)).toBeLessThan(19.5 * 14.5 * 1.1);
    expect(sq(bath)).toBeGreaterThan(9.5 * 14.5 * 0.9); expect(sq(bath)).toBeLessThan(9.5 * 14.5 * 1.1);
    expect(sq(closet)).toBeGreaterThan(4.5 * 4.5 * 0.85); expect(sq(closet)).toBeLessThan(4.5 * 4.5 * 1.15);
  });
  it("ignores the outside and tiny specks", () => {
    for (const r of regions) { expect(r.bbox.x1 - r.bbox.x0).toBeLessThan(440); expect(r.areaPx).toBeGreaterThan(800); }
  });
  it("a plan with no closed spaces finds nothing", () => expect(detectRegions(plan(100, 100, []), { radiiPx: [5], minAreaPx: 10, maxAreaPx: 1e6 })).toEqual([]));
});

describe("rooms from the plan", () => {
  const texts = [{ str: "LIVING ROOM", x: 100, y: 80 }, { str: "20'-0\" x 15'-0\"", x: 100, y: 100 }, { str: "KITCHEN", x: 300, y: 80 }, { str: "BEDROOM 1", x: 100, y: 200 }, { str: "BATH", x: 260, y: 230 }, { str: "BEDROOM 2", x: 360, y: 230 }, { str: "CL", x: 40, y: 290 }];
  const { rooms } = roomsFromPlan(house(), texts, FT);
  const byName = (n: string) => rooms.find((r) => r.name.toLowerCase() === n.toLowerCase())!;
  it("names and types rooms from the text inside them", () => {
    expect(byName("Living Room").type).toBe("living"); expect(byName("Kitchen").type).toBe("kitchen"); expect(byName("Bedroom 1").type).toBe("bedroom");
    expect(byName("Bath").type).toBe("bath"); expect(byName("Bedroom 2").type).toBe("bedroom"); expect(rooms.find((r) => r.type === "closet")).toBeTruthy();
  });
  it("bedrooms are marked sleeping", () => expect(byName("Bedroom 1").sleeping).toBe(true));
  it("rooms come back in feet and rectangular", () => {
    const k = byName("Kitchen"); expect(k.poly.length).toBe(4);
    expect(area(k.poly)).toBeGreaterThan(250); expect(area(k.poly)).toBeLessThan(320);
  });
  it("each interior room gets a doorway and ids are unique", () => {
    for (const r of rooms) expect(r.openings.filter((o) => o.kind === "door" || o.kind === "opening").length).toBeGreaterThanOrEqual(1);
    expect(new Set(rooms.map((r) => r.id)).size).toBe(rooms.length);
  });
  it("gives the living room a front door and the kitchen a rear door", () => {
    expect(byName("Living Room").openings.some((o) => o.kind === "exterior")).toBe(true);
    expect(byName("Kitchen").openings.some((o) => o.kind === "exterior")).toBe(true);
  });
  it("openings sit on their wall: offset plus width fits the edge", () => {
    for (const r of rooms) for (const o of r.openings) {
      const a = r.poly[o.edge], b = r.poly[(o.edge + 1) % r.poly.length];
      expect(o.offset).toBeGreaterThanOrEqual(0); expect(o.offset + o.width).toBeLessThanOrEqual(Math.hypot(b.x - a.x, b.y - a.y) + 0.05);
    }
  });
});

describe("classify", () => {
  it.each([["MASTER BEDROOM", "bedroom"], ["Powder", "halfbath"], ["W.I.C.", "closet"], ["PANTRY", "closet"], ["2-CAR GARAGE", "garage"], ["Great Room", "living"], ["MUD ROOM", "foyer"], ["LAUNDRY", "laundry"], ["MECH", "utility"], ["COVERED PORCH", "porch"], ["BATH 2", "bath"], ["DINING", "dining"], ["HALL", "hall"], ["OFFICE", "office"], ["SEWING ROOM", "office"], ["SHOP", "garage"], ["COVERED ENTRY", "porch"], ["BASEMENT LIFT", "closet"], ["BILLIARDS", "living"]])("%s", (t, ty) => expect(classify(t as string)?.type).toBe(ty));
  it("returns null for text that names nothing", () => { expect(classify("N")).toBeNull(); expect(classify("")).toBeNull(); expect(classify("SEE DETAIL 4")).toBeNull(); });
});

describe("rectify and shared walls", () => {
  it("snaps a slightly crooked rectangle flat", () => {
    const r = rectify([{ x: 0, y: 0 }, { x: 10, y: 0.2 }, { x: 10.1, y: 8 }, { x: 0.1, y: 8.1 }], 0.35);
    expect(r.length).toBe(4); expect(r[0].y).toBe(r[1].y); expect(r[1].x).toBe(r[2].x);
  });
  it("finds the wall two rooms share and none between rooms that only touch at a corner", () => {
    const a = { id: "a", name: "A", type: "other" as const, poly: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }], openings: [] };
    const b = { ...a, id: "b", poly: [{ x: 10.4, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 10 }, { x: 10.4, y: 10 }] };
    const c = { ...a, id: "c", poly: [{ x: 10.4, y: 10.4 }, { x: 20, y: 10.4 }, { x: 20, y: 20 }, { x: 10.4, y: 20 }] };
    expect(sharedWalls([a, b]).length).toBe(1);
    expect(sharedWalls([a, c]).length).toBe(0);
    expect(inferOpenings([a, b]).every((r) => r.openings.length >= 1)).toBe(true);
  });
});

import { regionsToRooms as r2r } from "./detect";
import { generate as gen2 } from "./rules";
import { defaultAssumptions as da2 } from "./types";
describe("open plan", () => {
  const poly = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 50 }, { x: 0, y: 50 }];
  const region = { poly, areaPx: 5000, bbox: { x0: 0, y0: 0, x1: 100, y1: 50 }, radiusPx: 2 };
  it("two room names in one space become one kitchen, named for both, with a question", () => {
    const rooms = r2r([region], [{ str: "LIVING ROOM", x: 20, y: 25 }, { str: "KITCHEN", x: 80, y: 25 }], 0.2);
    expect(rooms).toHaveLength(1);
    expect(rooms[0].type).toBe("kitchen");
    expect(rooms[0].name).toBe("Living Room / Kitchen");
    expect(rooms[0].merged).toEqual(["Living Room", "Kitchen"]);
    expect(gen2(rooms, da2()).questions.some((q) => q.id === "r1-merged")).toBe(true);
  });
  it("a single name is unchanged and raises no merge question", () => {
    const rooms = r2r([region], [{ str: "MASTER", x: 20, y: 20 }, { str: "BEDROOM", x: 20, y: 30 }], 0.2);
    expect(rooms[0].type).toBe("bedroom");
    expect(rooms[0].merged).toBeUndefined();
  });
});

import { eraseBoxes } from "./detect";
describe("eraseBoxes", () => {
  it("whitens only the boxes and leaves the input untouched", () => {
    const w = 10, h = 10, data = new Uint8ClampedArray(w * h * 4).fill(0); for (let i = 3; i < data.length; i += 4) data[i] = 255;
    const out = eraseBoxes({ w, h, data }, [{ x: 2, y: 2, w: 3, h: 3 }], 0);
    const px = (img: { data: Uint8ClampedArray }, x: number, y: number) => img.data[(y * w + x) * 4];
    expect(px(out, 3, 3)).toBe(255); expect(px(out, 8, 8)).toBe(0); expect(px({ data }, 3, 3)).toBe(0);
  });
});
describe("classify OCR text", () => {
  it("snaps a misread room word one letter off", () => {
    expect(classify("BEDRQOM #2")).toEqual({ type: "bedroom", name: "Bedroom #2" });
    expect(classify("KITCHFN")?.type).toBe("kitchen");
    expect(classify("LAUND.")?.type).toBe("laundry");
    expect(classify("PWD.")?.type).toBe("halfbath");
    expect(classify("CANTILEVER")).toBeNull();
    expect(classify("HEADER")).toBeNull();
  });
});

describe("floors without an entry", () => {
  const sq = (id: string, name: string, type: import("./types").RoomType, x: number, w: number) => ({ id, name, type, poly: [{ x, y: 0 }, { x: x + w, y: 0 }, { x: x + w, y: 20 }, { x, y: 20 }], openings: [] });
  it("a basement or upper floor gets no guessed outside doors", () => {
    const out = inferOpenings([sq("rec", "Rec Room", "living", 0, 24), sq("mech", "Mechanical", "utility", 24, 16)]);
    expect(out.some((r) => r.openings.some((o) => o.kind === "exterior"))).toBe(false);
  });
  it("a three-car garage gets two overhead doors and four coach lights on one switch; a two-car garage one door", () => {
    const rect = (id: string, name: string, type: import("./types").RoomType, x: number, w: number, h: number) => ({ id, name, type, poly: [{ x, y: 0 }, { x: x + w, y: 0 }, { x: x + w, y: h }, { x, y: h }], openings: [] });
    const doors = (g: Room[]) => g.find((r) => r.type === "garage")!.openings.filter((o) => o.kind === "garage-overhead").length;
    const three = inferOpenings([rect("k", "Kitchen", "kitchen", 0, 20, 20), rect("e", "Entry", "foyer", 20, 10, 20), rect("g", "Garage", "garage", 30, 34, 24)]);
    const named = inferOpenings([rect("k", "Kitchen", "kitchen", 0, 20, 20), rect("g", "3 Car Garage", "garage", 20, 30, 22)]);
    const two = inferOpenings([rect("k", "Kitchen", "kitchen", 0, 20, 20), rect("g", "Garage", "garage", 20, 22, 24)]);
    expect([doors(three), doors(named), doors(two)]).toEqual([2, 2, 1]);
    const g = gen2(three, da2()), gar = g.devices.filter((d) => d.roomId === "g");
    expect(gar.filter((d) => d.kind === "light-exterior").length).toBe(4);
    expect(gar.filter((d) => /garage door lights/.test(d.reason)).length).toBe(1);
  });
  it("a basement rec room gets no ceiling fan and fewer cans than a main-floor living room", () => {
    const rooms = [sq("rec", "Rec Room", "living", 0, 24), sq("mech", "Mechanical", "utility", 24, 16)];
    const g = gen2(rooms, { ...da2(), canLights: true, ceilingFans: true });
    expect(g.devices.some((d) => d.kind === "fan-ceiling")).toBe(false);
    expect(g.devices.filter((d) => d.kind === "light-recessed").length).toBe(3);
  });
});

describe("doors for rooms read apart from their neighbours", () => {
  it("a bedroom set back from the hall by a thick wall still gets a door", () => {
    const box = (id: string, name: string, type: Room["type"], x: number, y: number, w: number, h: number): Room =>
      ({ id, name, type, poly: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }], openings: [] });
    const rooms = inferOpenings([box("h", "Hall", "hall", 0, 0, 20, 4), box("b", "Bedroom", "bedroom", 0, 6.5, 12, 12), box("p", "Porch", "porch", 40, 40, 8, 8)]);
    expect(rooms.find((r) => r.id === "b")!.openings.some((o) => o.kind === "door" && o.edge === 0)).toBe(true);
    expect(rooms.find((r) => r.id === "p")!.openings.length).toBe(0);
  });
  it("a ragged entry finds its front door at the porch, and one with no porch on the side facing out", () => {
    // an 8 x 8 entry traced as 1 ft steps along its bottom (no piece 3 ft long there), a porch 1.5 ft below its bottom right corner
    const steps = [{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 8 }];
    for (let k = 7; k >= 1; k--) steps.push({ x: k + 0.5, y: 8 - (k % 2) * 0.4 }, { x: k, y: 8 - (k % 2) * 0.4 });
    steps.push({ x: 0, y: 8 });
    const entry: Room = { id: "f", name: "Foyer", type: "foyer", poly: steps, openings: [] };
    const liv: Room = { id: "l", name: "Living", type: "living", poly: [{ x: -14, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 14 }, { x: -14, y: 14 }], openings: [] };
    const porch: Room = { id: "p", name: "Porch", type: "porch", poly: [{ x: 6, y: 9.5 }, { x: 14, y: 9.5 }, { x: 14, y: 15 }, { x: 6, y: 15 }], openings: [] };
    const ext = (rs: Room[]) => rs.find((r) => r.id === "f")!.openings.filter((o) => o.kind === "exterior");
    const a = ext(inferOpenings([entry, liv, porch]));
    expect(a.length).toBe(1);
    expect(edgePoint(entry, a[0].edge, a[0].offset).x).toBeGreaterThan(4);
    expect(ext(inferOpenings([entry, liv])).length).toBe(1);
  });
});

describe("an all-can spec", () => {
  it("puts cans in every bedroom, the office and the closets", () => {
    const sq2 = (id: string, name: string, type: Room["type"], x: number, s: number): Room => ({ id, name, type, poly: [{ x, y: 0 }, { x: x + s, y: 0 }, { x: x + s, y: s }, { x, y: s }], openings: [] });
    const rooms = inferOpenings([sq2("b", "Bedroom", "bedroom", 0, 11), sq2("h", "Hall", "hall", 11, 4), sq2("c", "Closet", "closet", 15, 4), sq2("o", "Office", "office", 19, 9)]);
    const plain = gen2(rooms, { ...da2(), canLights: true }), all = gen2(rooms, { ...da2(), canLights: true, allCans: true });
    const cans = (g: ReturnType<typeof gen2>, id: string) => g.devices.filter((d) => d.roomId === id && d.kind === "light-recessed").length;
    expect([cans(plain, "b"), cans(plain, "c"), cans(plain, "o")]).toEqual([0, 0, 0]);
    expect([cans(all, "b"), cans(all, "c"), cans(all, "o")]).toEqual([4, 1, 2]);
  });
});

describe("3-way switches", () => {
  const rect = (id: string, name: string, type: Room["type"], x: number, y: number, w: number, h: number, openings: Room["openings"] = []): Room => ({ id, name, type, poly: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }], openings });
  const kinds = (g: ReturnType<typeof gen2>, id: string) => g.devices.filter((d) => d.roomId === id && d.kind.startsWith("switch")).map((d) => d.kind).sort();
  it("switches a garage at the house door and at the overhead door", () => {
    const g = gen2([rect("g", "Garage", "garage", 0, 0, 22, 22, [{ edge: 2, offset: 3, width: 16, kind: "garage-overhead" }, { edge: 0, offset: 4, width: 3, kind: "door" }])], da2());
    expect(kinds(g, "g").filter((k) => k === "switch-3way").length).toBe(2);
  });
  it("switches a long hall at both ends even when the rooms off it hold the doors", () => {
    const g = gen2([rect("h", "Hall", "hall", 0, 0, 16, 4, [{ edge: 0, offset: 1, width: 6, kind: "opening" }])], da2());
    expect(kinds(g, "h")).toEqual(["switch-3way", "switch-3way"]);
    const s = gen2([rect("h", "Hall", "hall", 0, 0, 6, 4, [{ edge: 0, offset: 1, width: 3, kind: "opening" }])], da2());
    expect(kinds(s, "h")).toEqual(["switch"]);
  });
});
