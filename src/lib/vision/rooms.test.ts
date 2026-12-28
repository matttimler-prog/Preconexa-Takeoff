// @ts-ignore a raw file import, understood by the test runner
import springview from "../../../tools/backtest/fixtures/springview.handwritten.json?raw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { combine, innerPoint, parseRooms, plantNames, scaleOrder, shareIn, snapToWalls, tightLabel, worthALook, type AiText, type VisionRoom } from "./rooms";
import { pageKind, pickView } from "./pages";
import { readAnswerFile } from "./read";
import { jsonFrom } from "./client";
import { companyKey, setCompany } from "./company";
import { capFor, DEFAULT_CAP, estimate, keepAnswer, keepChecked, checkedFor, logLook, pagesUsed, savedAnswer, setCap, spent } from "./store";
import { addEntries, loadLib, saveLib } from "../resi/labellib";
import { area, pointInPoly } from "../resi/geom";
import type { Pt, Room } from "../resi/types";

const sq = (x0: number, y0: number, x1: number, y1: number): Pt[] => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
const out = (x0: number, y0: number, x1: number, y1: number) => sq(x0, y0, x1, y1).map((p) => [p.x, p.y]);
const good = { name: "KITCHEN", type: "kitchen", outline: out(100, 100, 300, 300), label: [150, 180, 250, 200], sure: 90 };
const room = (id: string, name: string, type: Room["type"], poly: Pt[], src?: string): Room => ({ id, name, type, poly, openings: [], ...(src ? { src } : {}) });
const seen = (name: string, type: Room["type"], poly: Pt[], sure = 90): VisionRoom => ({ name, type, poly: poly.map((p) => ({ x: p.x / 100, y: p.y / 100 })), label: null, sure });
const toFeet = (p: Pt) => ({ x: p.x * 100, y: p.y * 100 });
/** A white picture with black boxes on it. */
const pic = (w: number, h: number, boxes: [number, number, number, number][]) => { const data = new Uint8ClampedArray(w * h * 4).fill(255); for (const [x, y, bw, bh] of boxes) for (let j = y; j < y + bh; j++) for (let i = x; i < x + bw; i++) { const k = (j * w + i) * 4; data[k] = data[k + 1] = data[k + 2] = 0; } return { w, h, data }; };

describe("checking an AI answer", () => {
  it("keeps good rooms, in 0..1 coordinates", () => { const [r] = parseRooms({ rooms: [good] }); expect(r).toMatchObject({ name: "Kitchen", type: "kitchen", sure: 90 }); expect(r!.poly[0]).toEqual({ x: 0.1, y: 0.1 }); expect(r!.label).toEqual({ x0: 0.15, y0: 0.18, x1: 0.25, y1: 0.2 }); });
  it("throws when it is not a room list", () => { for (const v of [null, 5, "rooms", {}, { rooms: "none" }, { error: "x" }]) expect(() => parseRooms(v)).toThrow(); expect(parseRooms({ rooms: [] })).toEqual([]); });
  it("drops junk and clamps what is nearly right", () => {
    const bad = [null, 7, { ...good, outline: "x" }, { ...good, outline: [[1, 2]] }, { ...good, outline: [[0, 0], ["a", 1], [5, 5]] }, { ...good, outline: out(100, 100, 5000, 300) }, { ...good, outline: out(0, 0, 1000, 1000) }, { ...good, outline: out(10, 10, 12, 12) }, { ...good, outline: [[NaN, 0], [1, 1], [2, 2]] }];
    expect(parseRooms({ rooms: bad })).toEqual([]);
    const [r] = parseRooms({ rooms: [{ outline: out(-20, 100, 300, 300), type: "spaceship", name: "<img src=x onerror=1>" + "z".repeat(90), label: [9, 9, 1, 1], sure: "very" }] });
    expect(r!.poly[0]!.x).toBe(0); expect(r!.type).toBe("other"); expect(r!.name).not.toMatch(/[<>=]/); expect(r!.name.length).toBeLessThanOrEqual(40); expect(r!.label).toBeNull(); expect(r!.sure).toBe(50);
  });
  it("squares up corners given out of order, and keeps one of a repeated room", () => {
    const [r] = parseRooms([{ ...good, outline: [[100, 100], [300, 300], [300, 100], [100, 300]] }]); expect(area(r!.poly)).toBeCloseTo(0.04);
    expect(parseRooms([good, { ...good, name: "Kitchen 2", sure: 95 }]).map((x) => x.name)).toEqual(["Kitchen 2"]);
    expect(parseRooms(Array.from({ length: 500 }, (_, i) => ({ ...good, outline: out((i % 25) * 40, Math.floor(i / 25) * 40, (i % 25) * 40 + 30, Math.floor(i / 25) * 40 + 30) }))).length).toBeLessThanOrEqual(80);
  });
});

describe("putting the AI's rooms with the wall reader's", () => {
  it("names an unnamed room, and leaves a printed name alone but says so", () => {
    const c = combine([room("r1", "Room 1", "other", sq(0, 0, 12, 12)), room("r2", "Bedroom 2", "bedroom", sq(20, 0, 32, 12), "bedroom 2")], [seen("Office", "office", sq(1, 1, 12, 12)), seen("Dining", "dining", sq(20, 0, 32, 12))], { toFeet });
    expect(c.rooms.map((r) => r.name)).toEqual(["Office", "Bedroom 2"]); expect(c.named).toBe(1); expect(c.doubts["r2"]![0]).toMatch(/Dining/); expect(area(c.rooms[0]!.poly)).toBe(144);
  });
  it("divides one open space the AI sees as two rooms", () => {
    const c = combine([room("r1", "Kitchen", "kitchen", sq(0, 0, 12, 24), "kitchen")], [seen("Dinette", "dining", sq(0.5, 0.5, 11.5, 11)), seen("Kitchen", "kitchen", sq(0.5, 12, 11.5, 23.5))], { toFeet });
    expect(c.rooms.map((r) => r.name).sort()).toEqual(["Dinette", "Kitchen"]); expect(c.rooms.reduce((t, r) => t + area(r.poly), 0)).toBeCloseTo(288, -1); expect(c.rooms.find((r) => r.name === "Kitchen")!.id).toBe("r1"); expect(new Set(c.rooms.map((r) => r.id)).size).toBe(2);
  });
  it("cuts stairs out of a great room", () => {
    const c = combine([room("r1", "Great Room", "living", sq(0, 0, 24, 20), "great room")], [seen("Stairs", "stairs", sq(0.5, 0.5, 4, 12))], { toFeet });
    const s = c.rooms.find((r) => r.type === "stairs")!, g = c.rooms.find((r) => r.type === "living")!; expect(area(s.poly)).toBeGreaterThan(38); expect(area(s.poly)).toBeLessThan(56); expect(shareIn(s.poly, g.poly)).toBeLessThan(0.05); expect(area(s.poly) + area(g.poly)).toBeCloseTo(480, -1);
  });
  it("adds a missed room on the nearest walls, and skips one the AI hardly believes in", () => {
    const im = pic(1000, 1000, [[100, 100, 200, 5], [100, 295, 200, 5], [100, 100, 5, 200], [295, 100, 5, 200]]); // a room 10.5 to 29.5 ft
    const c = combine([], [seen("Office", "office", sq(11.3, 9.4, 28.6, 30.4)), seen("Ghost", "office", sq(60, 60, 75, 75), 10)], { toFeet, im, toPx: (p) => ({ x: p.x * 10, y: p.y * 10 }), pxPerFt: 10 });
    expect(c.rooms).toHaveLength(1); const xs = c.rooms[0]!.poly.map((p) => p.x), ys = c.rooms[0]!.poly.map((p) => p.y); expect(Math.min(...xs)).toBeCloseTo(10.5, 0); expect(Math.max(...xs)).toBeCloseTo(29.5, 0); expect(Math.min(...ys)).toBeCloseTo(10.5, 0); expect(Math.max(...ys)).toBeCloseTo(29.5, 0); expect(c.doubts[c.rooms[0]!.id]![0]).toMatch(/rough outline/);
  });
  it("leaves an outline alone where there is no wall near it", () => { const p = sq(10, 10, 30, 30); expect(area(snapToWalls(p, pic(400, 400, []), (q) => ({ x: q.x * 10, y: q.y * 10 }), 10))).toBeCloseTo(400); });
  it("changes nothing when the AI saw nothing", () => { const r = [room("r1", "Bath", "bath", sq(0, 0, 8, 6), "bath")]; expect(combine(r, [], { toFeet })).toMatchObject({ rooms: r, doubts: {}, named: 0, added: 0 }); });
  it("plants a name only where the plan's own text has none, and finds the drawn lettering", () => {
    const im = pic(1000, 1000, [[150, 180, 8, 14], [162, 180, 8, 14], [174, 180, 8, 14], [100, 100, 3, 400]]), texts: AiText[] = [{ str: "BATH", x: 600, y: 600, w: 40, h: 12 }], rects: { x: number; y: number; w: number; h: number }[] = [];
    const l = plantNames(im, parseRooms([{ ...good, label: [148, 178, 185, 197] }, { ...good, name: "BATH", type: "bath", outline: out(500, 500, 700, 700), label: null }]), texts, rects, 10);
    expect(texts.filter((t) => t.ai).map((t) => t.str)).toEqual(["Kitchen"]); expect(l).toHaveLength(1); expect(l[0]!.box).toEqual({ x: 150, y: 180, w: 32, h: 14 }); expect(tightLabel(im, { x: 400, y: 400, w: 50, h: 14 })).toBeNull();
  });
  it("finds a point inside an L", () => { const L = [{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 4 }, { x: 4, y: 4 }, { x: 4, y: 30 }, { x: 0, y: 30 }]; expect(pointInPoly(innerPoint(L), L)).toBe(true); });
  it("tells the scale from the bedrooms", () => { expect(scaleOrder(parseRooms(jsonFrom(readAnswerFile(springview as string)!.text)), 970, 1080)[0]).toBe(4); expect(scaleOrder([], 1, 1)[0]).toBe(4); });
  it("says when a look is worth paying for", () => { expect(worthALook([])).toMatch(/No rooms/); const ok = [0, 1, 2, 3, 4].map((i) => room(`r${i}`, `Bedroom ${i}`, "bedroom", sq(i * 15, 0, i * 15 + 12, 12), "b")).map((r) => ({ ...r, confirmed: true })); expect(worthALook(ok)).toBeNull(); expect(worthALook(ok.map((r, i) => (i < 2 ? { ...r, name: `Room ${i}` } : r)))).toMatch(/2 of 5/); });
});

describe("picking floor plans", () => {
  const T = (str: string, x: number, y: number, h = 18) => ({ str, x, y, w: str.length * h * 0.6, h });
  it("knows plans from elevations, sections and schedules", () => {
    expect(pageKind([T("MAIN", 100, 900), T("FLOOR", 150, 900), T("PLAN", 212, 900), T("DOOR SCHEDULE", 900, 100, 8)])).toMatchObject({ kind: "plan", title: "MAIN FLOOR PLAN" });
    for (const s of ["NORTH ELEVATION", "BUILDING SECTION", "ROOF PLAN", "ROOF FRAMING PLAN", "WINDOW SCHEDULE", "SITE PLAN", "ONE-LINE DIAGRAM"]) expect(pageKind([T(s, 100, 900)]).kind).toBe("skip");
    expect(pageKind([]).kind).toBe("unknown"); expect(pageKind([T("KITCHEN", 1, 1)]).kind).toBe("unknown");
  });
  it("does not take a cover sheet's list for a plan", () => expect(pageKind(["A001 COVER SHEET", "A002 ELEVATIONS", "A003 FOUNDATION PLAN", "A004 MAIN FLOOR PLAN", "A005 ROOF PLAN", "A006 SECTIONS"].map((s, i) => T(s, 50, 100 + i * 30, 10))).kind).toBe("skip"));
  it("picks the titled drawing over a bigger one", () => { const plan = { x0: 0, y0: 0, x1: 300, y1: 300 }, elev = { x0: 400, y0: 0, x1: 1200, y1: 500 }; const k = pageKind([T("FIRST FLOOR PLAN", 60, 320), T("FRONT ELEVATION", 700, 520)]); expect(pickView([elev, plan], k.titles)).toBe(plan); expect(pickView([elev, plan], [])).toBe(elev); expect(pickView([], [])).toBeNull(); });
});

describe("what is kept", () => {
  let mem: Record<string, string>; beforeEach(() => { mem = {}; vi.stubGlobal("localStorage", { getItem: (k: string) => mem[k] ?? null, setItem: (k: string, v: string) => { mem[k] = v; } }); setCompany(null); }); afterEach(() => { setCompany(null); vi.unstubAllGlobals(); });
  const entry = { name: "Dinette", type: "dining" as const, s: 1, w: 10, h: 10, data: "AAAA", n: 1 };
  it("never shows one company another's lessons", () => {
    saveLib([entry]); setCompany("co-a"); expect(loadLib()).toHaveLength(1); // learned before companies were told apart: goes to the first
    saveLib(addEntries(loadLib(), [{ ...entry, name: "Nook" }])); logLook({ at: "", project: "p", page: 1, purpose: "rooms", costUsd: 0.01, model: null });
    setCompany("co-b"); expect(loadLib()).toHaveLength(0); expect(pagesUsed("p")).toBe(0); setCompany("co-a"); expect(loadLib()).toHaveLength(2); expect(companyKey("k")).toBe("k@co-a");
  });
  it("counts looks and real cost by project, with a limit that can be changed", () => {
    for (const c of [0.01, 0.02, null]) logLook({ at: "", project: "p", page: 1, purpose: "rooms", costUsd: c, model: null }); logLook({ at: "", project: "q", page: 1, purpose: "rooms", costUsd: 1, model: null });
    expect(pagesUsed("p")).toBe(3); expect(spent("p")).toEqual({ usd: 0.03, unknown: 1 }); expect(capFor("p")).toBe(DEFAULT_CAP); setCap("p", 5); expect(capFor("p")).toBe(5); expect(capFor("q")).toBe(30);
    expect(estimate({ w: 1568, h: 1200 })).toEqual({ low: 0.01, high: 1, from: "recorded" }); expect(estimate({ w: 1568, h: 1200 }, []).from).toBe("guess"); expect(estimate({ w: 1568, h: 1200 }, []).high).toBeLessThan(0.05);
  });
  it("keeps an answer and the checked rooms for the same page", () => {
    const a = readAnswerFile(springview as string)!; expect(a.source).toBe("hand-written"); expect(parseRooms(jsonFrom(a.text))).toHaveLength(16);
    keepAnswer(a); keepAnswer({ ...a, costUsd: 1 }); expect(savedAnswer("sv4.pdf", 1)!.costUsd).toBe(1); expect(savedAnswer("sv4.pdf", 2)).toBeNull(); expect(readAnswerFile("{}")).toBeNull(); expect(readAnswerFile("no")).toBeNull();
    keepChecked("f", 1, [room("r1", "Den", "office", sq(0, 0, 10, 10))], 0.05); expect(checkedFor("f", 1)!.rooms[0]!.poly[2]).toEqual({ x: 200, y: 200 }); expect(checkedFor("f", 2)).toBeNull();
  });
});
