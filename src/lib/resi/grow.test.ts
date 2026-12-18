import { describe, expect, it } from "vitest";
import type { Raster } from "../rasterfill";
import { area } from "./geom";
import { dropBorderLines, dropDimLines, dropFrame, fillHatch, growRooms, guessLaundry, inferRooms, siblingNames, isAreaList, labelClusters, planArea, roomSeeds, roomsFromSheet } from "./grow";
import type { Room } from "./types";
import type { TextBit } from "./detect";

/** 10 px per foot. Walls are 5 px black bars, thin lines are 1 px, doors and windows are gaps. */
function plan(W: number, H: number, ink: [number, number, number, number][], gaps: [number, number, number, number][] = []): Raster {
  const data = new Uint8ClampedArray(W * H * 4).fill(255);
  const fill = (x0: number, y0: number, x1: number, y1: number, v: number) => { for (let y = Math.max(0, y0); y < Math.min(H, y1); y++) for (let x = Math.max(0, x0); x < Math.min(W, x1); x++) { const i = (y * W + x) * 4; data[i] = data[i + 1] = data[i + 2] = v; } };
  for (const r of ink) fill(...r, 0);
  for (const r of gaps) fill(...r, 255);
  return { w: W, h: H, data };
}
const T = 5;
const box = (x0: number, y0: number, x1: number, y1: number): [number, number, number, number][] => [[x0, y0, x1, y0 + T], [x0, y1 - T, x1, y1], [x0, y0, x0 + T, y1], [x1 - T, y0, x1, y1]];
const word = (str: string, x: number, y: number): TextBit => ({ str, x, y, w: str.length * 7, h: 10 });

// living (left top), kitchen (right top), bedroom 1 (left bottom), bath, bedroom 2, and a 5 ft closet inside bedroom 1
const walls: [number, number, number, number][] = [
  ...box(20, 20, 420, 320),
  [217, 20, 222, 320], [20, 167, 420, 172], [317, 170, 322, 320],
  [20, 267, 70, 272], [67, 267, 72, 320],
];
const gaps: [number, number, number, number][] = [
  [215, 60, 224, 90], [40, 165, 70, 174], [340, 165, 370, 174], [215, 230, 224, 260], [65, 280, 74, 310],
  [150, 18, 200, 27], // a 5 ft window gap in the outside wall of the living room
];
// things that are not walls: a dimension line through the living room, dimension digits, a note in the kitchen
const noise: [number, number, number, number][] = [[25, 100, 215, 101], [100, 95, 106, 101], [300, 60, 304, 64]];
const texts: TextBit[] = [word("LIVING", 120, 120), word("KITCHEN", 320, 120), word("BEDROOM", 80, 200), word("1", 120, 200), word("BATH", 270, 245), word("BEDROOM", 370, 245), word("2", 410, 245), word("CLOSET", 45, 295)];
const img = plan(440, 340, [...walls, ...noise], gaps);
const sf = (poly: { x: number; y: number }[]) => area(poly.map((p) => ({ x: p.x * 0.1, y: p.y * 0.1 })));

describe("labels", () => {
  it("joins the words of one label and keeps the number", () => {
    const c = labelClusters(texts).map((x) => x.str);
    expect(c).toContain("BEDROOM 1"); expect(c).toContain("BEDROOM 2"); expect(c).toContain("LIVING");
  });
  it("keeps the label when its text run also carries the dimension", () => {
    const c = labelClusters([word("GREAT ROOM 19'-8\" x 21'-0\"", 100, 100), word("1/ 10'-6 Bedroom #3 $", 300, 300), word("1/2 BATH", 50, 50)]).map((x) => x.str);
    expect(c).toContain("GREAT ROOM"); expect(c).toContain("Bedroom #3"); expect(c).toContain("1/2 BATH");
  });
  it("joins a scanned two-line label when OCR drew one word's box too tall and read a stray mark beside it", () => {
    // Hidden Hollow: GREAT boxed 46 px tall over ROOM at 29 px, with a stray "3" read to its right
    const c = labelClusters([{ str: "GREAT", x: 3347, y: 1126, w: 142, h: 46 }, { str: "3", x: 3445, y: 1130, w: 14, h: 30 }, { str: "ROOM", x: 3347, y: 1184, w: 129, h: 29 }]).map((x) => x.str);
    expect(c).toEqual(["GREAT ROOM"]);
  });
  it("keeps a big room name apart from the smaller note lines under it", () => {
    // Richland foundation: BASEMENT at 16 units over notes at 10 whose dimensions are dropped from the label, not from the box's width
    const c = labelClusters([{ str: "BASEMENT", x: 911, y: 643, w: 86, h: 16 }, { str: "4\" CONCRETE SLAB", x: 904, y: 662, w: 94, h: 10 },
      { str: "8\" CONCRETE WALLS 8'", x: 883, y: 673, w: 114, h: 10 }]).map((x) => x.str);
    expect(c).toContain("BASEMENT");
  });
  it("ignores fixture and note text", () => {
    const s = roomSeeds([word("SHOWER", 50, 10), word("WASHER", 10, 80), word("PRIMARY", 10, 150), word("BATH", 55, 150), word("W/C", 10, 220)]);
    expect(s.map((x) => x.type).sort()).toEqual(["bath", "halfbath"]);
  });
  it("ignores structural notes that name a room (porch headers, garage beam)", () => {
    expect(roomSeeds([word("1 LVL PORCH HEADERS", 10, 10), word("GARAGE BEAM", 10, 200)])).toEqual([]);
  });
  it("takes both units of a side-by-side duplex foundation into the plan area, but not a second floor plan beside the first", () => {
    const duplex = planArea([word("BASEMENT", 100, 300), word("BEDROOM", 150, 100), word("BASEMENT", 1300, 250), word("BEDROOM", 1500, 100)], 50, 600);
    expect(duplex!.x0).toBeLessThan(100); expect(duplex!.x1).toBeGreaterThan(1500);
    const twoFloors = planArea([word("KITCHEN", 100, 100), word("LIVING", 300, 100), word("BATH", 200, 300), word("BEDROOM", 1300, 100), word("BATH", 1500, 300)], 50, 600);
    expect(twoFloors!.x1).toBeLessThan(1000);
  });
  it("picks the cluster with most rooms as the plan area, not a lone label far away", () => {
    const a = planArea([word("KITCHEN", 100, 100), word("BEDROOM", 300, 100), word("BATH", 200, 300), word("KITCHEN", 3000, 100)], 50, 600);
    expect(a!.x1).toBeLessThan(1000);
  });
});

describe("growRooms starts", () => {
  it("keeps a label in a room narrower than the doorway closing from naming the room across the wall", () => {
    // a 2 ft mechanical chase under a bedroom: closed off at the doorway radius, its nearest open pixel is in the bedroom
    const im = plan(440, 200, [...box(20, 20, 420, 180), [20, 150, 420, 155], [147, 150, 152, 180]]);
    const sd = roomSeeds([word("BEDROOM", 200, 80), word("MECHANICAL", 85, 165)]);
    const g = growRooms(im, sd, { doorPx: 34, wallOpenPx: 1, minAreaPx: 300, maxAreaPx: 250000 });
    const mech = g.regions.find((r) => sd[r.seed].type === "utility"), bed = g.regions.find((r) => sd[r.seed].type === "bedroom");
    expect(mech).toBeTruthy(); expect(mech!.bbox.y0).toBeGreaterThan(148);
    expect(bed!.bbox.y1).toBeGreaterThan(140);
  });
  it("grows two bedrooms with their own names even where the closing leaves them one space", () => {
    const im = plan(440, 240, [...box(20, 20, 420, 220), [217, 20, 222, 220]], [[215, 90, 224, 150]]);
    const sd = roomSeeds([word("MASTER BEDROOM", 110, 120), word("BEDROOM", 320, 120)]);
    const g = growRooms(im, sd, { doorPx: 34, wallOpenPx: 1, minAreaPx: 300, maxAreaPx: 250000 });
    expect(g.regions.map((r) => sd[r.seed].text).sort()).toEqual(["BEDROOM", "MASTER BEDROOM"]);
  });
});

describe("growRooms", () => {
  const seeds = roomSeeds(texts);
  const g = growRooms(img, seeds, { doorPx: 34, wallOpenPx: 1, envPx: 40, speckPx: 12, minAreaPx: 800, maxAreaPx: 250000 });
  const byName = (t: string) => g.regions.find((r) => seeds[r.seed].text.startsWith(t));
  it("starts a room from every label, closet included", () => expect(g.regions.length).toBe(6));
  it("uses the heavy strokes as walls", () => expect(g.heavy).toBe(true));
  it("fills each room to its walls (living is 19.2 x 14.2 ft)", () => {
    expect(sf(byName("LIVING")!.poly)).toBeGreaterThan(272 * 0.93);
    expect(sf(byName("LIVING")!.poly)).toBeLessThan(272 * 1.03);
  });
  it("a window gap, a dimension line and a note do not change the room", () => {
    const living = byName("LIVING")!;
    expect(living.bbox.y0).toBeGreaterThan(14); // stopped at the wall line, did not walk out of the window
    expect(living.bbox.y1).toBeLessThan(176); // may enter the door gap, never the next room
  });
  it("finds the small closet the doorway closing erased", () => {
    const c = byName("CLOSET")!; expect(sf(c.poly)).toBeGreaterThan(18); expect(sf(c.poly)).toBeLessThan(30);
  });
  it("nothing is claimed outside the house", () => {
    const outside = (x: number, y: number) => g.claimed[y * 440 + x];
    for (const [x, y] of [[5, 5], [430, 330], [10, 170], [200, 10]]) expect(outside(x, y)).toBe(0);
  });
});

describe("roomsFromSheet", () => {
  it("names the rooms from their labels and shifts them to the sheet origin", () => {
    const r = roomsFromSheet(img, texts, 0.1, { origin: { x: 100, y: 50 } });
    expect(r.labelled).toBe(6);
    expect(r.rooms.map((x) => x.name)).toEqual(expect.arrayContaining(["Living", "Kitchen", "Bedroom 1", "Bedroom 2", "Bath", "Closet"]));
    const living = r.rooms.find((x) => x.name === "Living")!;
    expect(Math.min(...living.poly.map((p) => p.x))).toBeGreaterThan(100);
  });
  it("falls back to closed shapes when the plan has fewer than two room labels", () => {
    const r = roomsFromSheet(img, [word("LIVING", 120, 120)], 0.1);
    expect(r.labelled).toBe(0); expect(r.rooms.length).toBeGreaterThan(3);
  });
});

describe("open patios", () => {
  it("keeps a covered patio with no closed outline as an assumed rectangle against the house", () => {
    const tall = plan(440, 480, [...walls, ...noise], gaps);
    const r = roomsFromSheet(tall, [...texts, word("COVERED", 220, 376), word("PATIO", 220, 388)], 0.1);
    const p = r.rooms.find((x) => x.type === "porch")!;
    expect(p.name).toMatch(/patio.*size assumed/i);
    expect(area(p.poly)).toBeGreaterThan(60); expect(area(p.poly)).toBeLessThan(400);
    expect(Math.min(...p.poly.map((q) => q.y))).toBeGreaterThan(31); // starts at the house wall, not inside the house
    expect(r.missed.some((m) => m.type === "porch")).toBe(false);
  });
});

describe("bath pieces", () => {
  it("joins a shower drawn with a thin line to the bath it sits in", () => {
    // a bath 10 x 12 ft with a 1 px shower line across its top, and a bedroom beside it
    const im = plan(300, 200, [...box(20, 20, 120, 140), ...box(115, 20, 280, 140), [25, 60, 115, 63]], [[115, 90, 125, 120]]);
    const r = roomsFromSheet(im, [word("BATH", 70, 100), word("BEDROOM", 200, 80)], 0.1);
    const b = r.rooms.find((x) => x.type === "bath")!;
    expect(area(b.poly)).toBeGreaterThan(85);
    expect(r.rooms.filter((x) => x.type !== "bedroom" && x !== b).length).toBe(0);
  });
  it("finds a bath whose label the text missed by its shower note, and joins its pieces", () => {
    const im = plan(420, 200, [...box(20, 20, 120, 140), ...box(115, 20, 280, 140), ...box(275, 20, 400, 140), [25, 60, 115, 63]], [[115, 90, 125, 120], [275, 60, 285, 90]]);
    const r = roomsFromSheet(im, [word("3'X5'", 60, 38), word("SHWR", 60, 50), word("BEDROOM", 200, 80), word("KITCHEN", 330, 80)], 0.1);
    const b = r.rooms.filter((x) => x.type === "bath");
    expect(b.length).toBe(1);
    expect(area(b[0].poly)).toBeGreaterThan(85);
  });
  it("leaves a space behind a real wall as its own room", () => {
    const im = plan(300, 200, [...box(20, 20, 120, 140), ...box(115, 20, 280, 140), [25, 60, 115, 65]], [[115, 90, 125, 120]]);
    const r = roomsFromSheet(im, [word("BATH", 70, 100), word("BEDROOM", 200, 80)], 0.1);
    expect(area(r.rooms.find((x) => x.type === "bath")!.poly)).toBeLessThan(75);
  });
});

describe("foundation plans", () => {
  it("an area schedule's titles are not a room label", () => {
    expect(isAreaList("GARAGE AREA COVERED PORCH COVERED PATIO")).toBe(true);
    expect(isAreaList("Kitchen / great room")).toBe(false);
    expect(isAreaList("Garage Area")).toBe(false);
    expect(isAreaList("Covered Porch")).toBe(false);
    expect(roomSeeds([word("GARAGE AREA", 50, 50), word("COVERED PORCH", 50, 62), word("COVERED PATIO", 50, 74)])).toEqual([]);
  });
  it("a lone basement label still grows its room", () => {
    const one = plan(440, 340, box(20, 20, 420, 320));
    const r = roomsFromSheet(one, [word("BASEMENT", 200, 150)], 0.1);
    expect(r.rooms.length).toBe(1); expect(r.rooms[0].type).toBe("basement");
    expect(area(r.rooms[0].poly)).toBeGreaterThan(1000);
  });
});

describe("unlabeled rooms", () => {
  // the kitchen has no label, only its appliances, and a 4 ft door to the outside; the bath has no label, only its tub
  const open = plan(440, 340, [...walls, ...noise], [...gaps, [350, 18, 390, 27]]);
  const t2 = texts.filter((t) => t.str !== "KITCHEN" && t.str !== "BATH").concat([word("RANGE", 300, 140), word("DW", 360, 60), word("TUB", 270, 250)]);
  const r = roomsFromSheet(open, t2, 0.1);
  it("a space with kitchen appliances in it is the kitchen, even with a door to the outside", () => {
    const k = r.rooms.find((x) => x.type === "kitchen");
    expect(k?.name).toBe("Kitchen");
    expect(area(k!.poly)).toBeGreaterThan(250);
  });
  it("a small space with a tub in it is a bath", () => expect(r.rooms.some((x) => x.type === "bath" && x.name === "Bath")).toBe(true));
  it("reports no labels that missed their room", () => expect(r.missed).toEqual([]));
  it("sideways words passed as hints name a room too", () => {
    const t3 = texts.filter((t) => t.str !== "KITCHEN" && t.str !== "BATH").concat([word("RANGE", 300, 140), word("DW", 360, 60)]);
    const h = roomsFromSheet(open, t3, 0.1, { hints: [word("TILE SHOWER", 270, 250)] });
    expect(h.rooms.some((x) => x.type === "bath")).toBe(true);
    expect(roomsFromSheet(open, t3, 0.1).rooms.some((x) => x.type === "bath")).toBe(false);
  });
});
describe("hatched walls and the sheet frame", () => {
  const W = 120, H = 80;
  it("fills a cross-hatched wall band solid but leaves a single line alone", () => {
    const m = new Uint8Array(W * H);
    for (let x = 0; x < W; x++) { m[10 * W + x] = 1; m[22 * W + x] = 1; m[60 * W + x] = 1; } // band edges, and a lone line
    for (let x = 0; x < W; x++) for (let y = 11; y < 22; y++) if ((x + y) % 6 === 0 || (x - y + 120) % 6 === 0) m[y * W + x] = 1; // X hatching
    const f = fillHatch(m, W, H, 4);
    let band = 0; for (let x = 10; x < 110; x++) for (let y = 12; y < 21; y++) band += f[y * W + x];
    expect(band / (100 * 9)).toBeGreaterThan(0.95);
    for (let x = 0; x < W; x++) { expect(f[59 * W + x]).toBe(0); expect(f[61 * W + x]).toBe(0); }
  });
  it("drops a thin frame the crop cuts through, keeps a house drawn inside the margin", () => {
    const m = new Uint8Array(W * H);
    for (let x = 0; x < W; x++) m[2 * W + x] = 1; // frame line, cut at both crop edges
    for (let x = 30; x < 90; x++) { m[20 * W + x] = 1; m[60 * W + x] = 1; } for (let y = 20; y <= 60; y++) { m[y * W + 30] = 1; m[y * W + 89] = 1; }
    const d = dropFrame(m, W, H);
    expect(d[2 * W + 50]).toBe(0);
    expect(d[20 * W + 50]).toBe(1);
  });
});

describe("dropBorderLines", () => {
  it("clears a sheet border line that touches other ink, and keeps a short wall", () => {
    const w = 40, h = 30, m = new Uint8Array(w * h);
    for (let x = 0; x < w; x++) m[2 * w + x] = 1; // a border across the whole sheet
    for (let y = 2; y < 20; y++) m[y * w + 10] = 1; // a wall hanging off it
    const out = dropBorderLines(m, w, h);
    expect(out[2 * w + 25]).toBe(0);
    expect(out[10 * w + 10]).toBe(1);
  });
});

describe("drawn labels", () => {
  it("keeps the room words from a picture's OCR, fixes one misread letter, and drops notes and fragments", async () => {
    const { roomLabelWords } = await import("./ocrlabels");
    const w = (text: string, conf: number, h = 20) => ({ text, conf, x0: 0, y0: 0, x1: 60, y1: h });
    const kept = roomLabelWords([w("BEDROON", 0), w("KITCHEN", 96), w("GARAGE", 96), w("UNDISTURBED", 96), w("In", 40, 44), w("xq", 90), w("BATHS", 96, 8)]).map((x) => x.text);
    expect(kept).toEqual(expect.arrayContaining(["BEDROOM", "KITCHEN", "GARAGE"]));
    for (const no of ["UNDISTURBED", "xq", "BATHS"]) expect(kept).not.toContain(no); // a note, a fragment, and small note lettering
  });
});

describe("dimension lines", () => {
  // a mask: 1 where there is ink
  const W = 200, H = 120, m = () => new Uint8Array(W * H);
  const line = (a: Uint8Array, x0: number, y0: number, x1: number, y1: number) => { const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)); for (let i = 0; i <= n; i++) a[Math.round(y0 + ((y1 - y0) * i) / n) * W + Math.round(x0 + ((x1 - x0) * i) / n)] = 1; };
  const tickAt = (a: Uint8Array, x: number, y: number) => line(a, x - 7, y + 7, x + 7, y - 7);
  it("erases a thin line that ends in ticks, keeps the walls it runs between", () => {
    const a = m();
    for (let y = 10; y < 110; y++) { a[y * W + 20] = a[y * W + 24] = 1; a[y * W + 170] = a[y * W + 174] = 1; } // two double-line walls
    line(a, 18, 60, 176, 60); tickAt(a, 24, 60); tickAt(a, 170, 60); // "10'-0"" from wall to wall
    const d = dropDimLines(a, W, H, 6);
    expect(d[60 * W + 100]).toBe(0);
    for (const x of [20, 24, 170, 174]) { expect(d[60 * W + x]).toBe(1); expect(d[30 * W + x]).toBe(1); }
  });
  it("keeps a wall line that a dimension's tick sits on, and a line with hatching crossing it", () => {
    const a = m();
    line(a, 10, 40, 190, 40); tickAt(a, 30, 40); tickAt(a, 60, 40); // ticks near one end, the line runs on far past them
    line(a, 10, 90, 190, 90); for (let x = 20; x < 180; x += 12) tickAt(a, x, 90); // hatching every few pixels
    const d = dropDimLines(a, W, H, 6);
    expect(d[40 * W + 120]).toBe(1); expect(d[40 * W + 45]).toBe(1); expect(d[90 * W + 100]).toBe(1);
  });
  it("names a lone #2 a bedroom when no room word sits beside it", async () => {
    const { nameLoneNumbers } = await import("./ocrlabels");
    const t = [{ str: "#2", x: 100, y: 100, h: 10 }, { str: "#3", x: 300, y: 100, h: 10 }, { str: "BEDROOM", x: 260, y: 100, h: 10 }];
    nameLoneNumbers(t);
    expect(t.map((x) => x.str)).toEqual(["Bedroom #2", "#3", "BEDROOM"]);
  });
});

describe("guessLaundry", () => {
  const box = (id: string, name: string, type: Room["type"], x: number, y: number, w: number, h: number): Room =>
    ({ id, name, type, poly: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }], openings: [] });
  it("takes the unnamed small room by the garage for the laundry when the floor has none", () => {
    const rooms = [box("k", "Kitchen", "kitchen", 0, 0, 20, 15), box("g", "Garage", "garage", 30, 0, 24, 24),
      box("a", "Room 1", "other", 0, 16, 10, 8), box("b", "Room 2", "other", 22, 0, 8, 6)];
    const out = guessLaundry(rooms);
    expect(out.find((r) => r.id === "b")).toMatchObject({ type: "laundry", name: "Laundry (assumed)" });
    expect(out.find((r) => r.id === "a")?.type).toBe("other");
  });
  it("prefers an unnamed laundry-size room to a small unnamed space by the garage door", () => {
    const rooms = [box("k", "Kitchen", "kitchen", 0, 0, 20, 20), box("g", "Garage", "garage", 20, 20, 24, 24),
      box("c", "Closet", "closet", 20, 14, 7, 6), box("r", "Room 1", "other", -18, 20, 15, 6)];
    const out = guessLaundry(rooms);
    expect(out.find((r) => r.id === "r")!.type).toBe("laundry");
    expect(out.find((r) => r.id === "c")!.type).toBe("closet");
  });
  it("leaves a floor that already has a laundry, and named rooms, alone", () => {
    const rooms = [box("k", "Kitchen", "kitchen", 0, 0, 20, 15), box("l", "Laundry", "laundry", 0, 16, 8, 8), box("a", "Room 1", "other", 22, 0, 8, 6)];
    expect(guessLaundry(rooms)).toEqual(rooms);
    const named = [box("k", "Kitchen", "kitchen", 0, 0, 20, 15), box("o", "Office", "other", 22, 0, 8, 6)];
    expect(guessLaundry(named)).toEqual(named);
  });
  it("gives each kitchen of a duplex its own", () => {
    const rooms = [box("k1", "Kitchen", "kitchen", 0, 0, 15, 12), box("k2", "Kitchen", "kitchen", 100, 0, 15, 12),
      box("a", "Room 1", "other", 0, 14, 6, 8), box("b", "Room 2", "other", 100, 14, 6, 8)];
    expect(guessLaundry(rooms).filter((r) => r.type === "laundry").map((r) => r.id)).toEqual(["a", "b"]);
  });
});

describe("furniture labels", () => {
  it("a billiards table split off by a beam band is part of the rec room beside it", () => {
    // a 40 x 30 ft rec room with a 1 ft band across it; the table is named in the left half, the room in the right
    const im = plan(440, 340, [...box(20, 20, 420, 320), [200, 25, 210, 315]]);
    const r = roomsFromSheet(im, [word("BILLIARDS TABLE", 100, 160), word("REC ROOM", 300, 160)], 0.1);
    expect(r.rooms.length).toBe(1);
    expect(r.rooms[0].name).toMatch(/rec room/i);
    expect(area(r.rooms[0].poly)).toBeGreaterThan(1000);
  });
});

describe("siblingNames", () => {
  const R = (id: string, type: Room["type"], name: string, x0: number, y0: number, x1: number, y1: number, src?: string): Room =>
    ({ id, type, name, src, poly: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }], openings: [] }) as Room;
  it("names an unlabelled room after the same room in a mirrored unit", () => {
    const rooms = [
      R("k1", "kitchen", "Kitchen", 0, 0, 14, 12, "KITCHEN"), R("b1", "bath", "Bath", 8, 13, 15, 18, "BATH"),
      R("k2", "kitchen", "Kitchen", 30, 0, 44, 12, "KITCHEN"), R("c2", "closet", "Closet", 29, 13, 36, 18),
      R("c3", "closet", "Closet", 36, 20, 40, 24),
    ];
    const out = siblingNames(rooms);
    expect(out.find((r) => r.id === "c2")).toMatchObject({ type: "bath", name: "Bath" });
    expect(out.find((r) => r.id === "c3")!.type).toBe("closet");
  });
  it("leaves a single dwelling alone", () => {
    const rooms = [R("k1", "kitchen", "Kitchen", 0, 0, 14, 12, "KITCHEN"), R("c", "closet", "Closet", 8, 13, 15, 18)];
    expect(siblingNames(rooms)).toBe(rooms);
  });
});

describe("inferRooms", () => {
  const box = (id: string, name: string, type: Room["type"], x: number, y: number, w: number, h: number): Room =>
    ({ id, name, type, poly: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }], openings: [] });
  it("names an unnamed space by its neighbors", () => {
    const rooms = [box("l", "Laundry", "laundry", 0, 0, 8, 6), box("g", "Room 1", "other", 8, 0, 22, 22),
      box("b", "Bedroom", "bedroom", 0, 30, 14, 14), box("x", "Room 2", "other", 14, 30, 7, 8)];
    const out = inferRooms(rooms);
    expect(out.find((r) => r.id === "g")).toMatchObject({ type: "garage", bays: 2 });
    expect(out.find((r) => r.id === "x")).toMatchObject({ type: "bath" });
  });
  it("leaves a labeled room alone", () => {
    const rooms = [box("l", "Laundry", "laundry", 0, 0, 8, 6), { ...box("g", "Room 1", "other", 8, 0, 22, 22), src: "STUDY" }];
    expect(inferRooms(rooms)).toEqual(rooms);
  });
});
