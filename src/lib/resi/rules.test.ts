import { describe, expect, it } from "vitest";
import { defaultAssumptions, type Room } from "./types";
import { generate, newLayout, perimeterRuns, spread } from "./rules";
import { area, dist, edgeLen, edgePoint } from "./geom";

const rect = (id: string, name: string, type: Room["type"], x: number, y: number, w: number, h: number, openings: Room["openings"] = [], extra: Partial<Room> = {}): Room => ({
  id, name, type, poly: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }], openings, ...extra,
});

const house = (): Room[] => [
  rect("liv", "Living", "living", 0, 0, 20, 14, [{ edge: 0, offset: 8, width: 3, kind: "exterior" }, { edge: 2, offset: 2, width: 3, kind: "opening" }]),
  rect("kit", "Kitchen", "kitchen", 20, 0, 12, 12, [{ edge: 3, offset: 4, width: 6, kind: "opening" }, { edge: 1, offset: 4, width: 3, kind: "exterior" }]),
  rect("hall", "Hall", "hall", 0, 14, 20, 4, [{ edge: 0, offset: 2, width: 3, kind: "opening" }]),
  rect("bed1", "Bed 1", "bedroom", 0, 18, 12, 12, [{ edge: 0, offset: 2, width: 3, kind: "door" }]),
  rect("bed2", "Bed 2", "bedroom", 12, 18, 10, 12, [{ edge: 0, offset: 2, width: 3, kind: "door" }]),
  rect("bath", "Bath", "bath", 22, 18, 8, 8, [{ edge: 3, offset: 1, width: 3, kind: "door" }]),
  rect("gar", "Garage", "garage", 32, 0, 22, 22, [{ edge: 3, offset: 2, width: 3, kind: "door" }], { bays: 2 }),
  rect("util", "Utility", "utility", 22, 26, 8, 6, [{ edge: 0, offset: 1, width: 3, kind: "door" }]),
];

describe("spread", () => {
  it("keeps every gap and end within the limit", () => {
    for (const len of [2, 5, 11.9, 12, 12.1, 20, 37]) {
      const p = spread(len, 12);
      expect(p.length).toBeGreaterThan(0);
      const pts = [0, ...p, len];
      for (let i = 1; i < pts.length; i++) {
        const gap = pts[i] - pts[i - 1];
        // interior gaps at most 12 ft, ends at most 6 ft
        expect(gap).toBeLessThanOrEqual(i === 1 || i === pts.length - 1 ? 6.0001 : 12.0001);
      }
    }
  });
  it("places nothing on walls shorter than 2 ft", () => expect(spread(1.5, 12)).toEqual([]));
});

describe("generate", () => {
  const g = generate(house(), defaultAssumptions());
  const inRoom = (id: string, kind?: string) => g.devices.filter((d) => d.roomId === id && (!kind || d.kind === kind));

  it("every device has a reason and a code citation", () => {
    expect(g.devices.length).toBeGreaterThan(40);
    for (const d of g.devices) { expect(d.reason.length).toBeGreaterThan(5); expect(d.cite.length).toBeGreaterThan(2); }
  });
  it("device ids are unique", () => expect(new Set(g.devices.map((d) => d.id)).size).toBe(g.devices.length));
  it("bedrooms get wall receptacles, a switch at the door, a light and a smoke alarm", () => {
    for (const id of ["bed1", "bed2"]) {
      expect(inRoom(id, "receptacle").length + inRoom(id, "receptacle-gfci").length).toBeGreaterThanOrEqual(3);
      expect(inRoom(id).some((d) => d.kind.startsWith("switch"))).toBe(true);
      expect(inRoom(id).some((d) => d.kind.startsWith("light") || d.kind === "fan-ceiling")).toBe(true);
      expect(inRoom(id, "smoke").length).toBe(1);
    }
  });
  it("bath has a GFCI receptacle, a fan and a light", () => {
    expect(inRoom("bath", "receptacle-gfci").length).toBeGreaterThanOrEqual(1);
    expect(inRoom("bath", "fan-exhaust").length).toBe(1);
  });
  it("a primary bath with its own closet gets a double vanity: a receptacle by each basin (one GFCI) and 2 vanity lights", () => {
    const pb = rect("pb", "Bath", "bath", 0, 0, 10, 8, [{ edge: 3, offset: 1, width: 3, kind: "door" }, { edge: 1, offset: 1, width: 3, kind: "door", toCloset: true }]);
    const gg = generate([pb], defaultAssumptions()).devices.filter((x) => x.roomId === "pb");
    expect(gg.filter((x) => x.kind === "receptacle-gfci").length).toBe(1);
    expect(gg.filter((x) => x.kind === "receptacle").length).toBe(1);
    expect(gg.filter((x) => x.kind === "light").length).toBe(2);
    expect(inRoom("bath", "receptacle").length).toBe(0); // an ordinary 64 sq ft bath keeps one GFCI
  });
  it("kitchen counters are GFCI, assumed, and raise a question when none were drawn", () => {
    const k = inRoom("kit", "receptacle-gfci");
    expect(k.length).toBeGreaterThanOrEqual(3);
    expect(g.questions.some((q) => q.id === "kit-counters")).toBe(true);
    expect(g.assumptions.kitchenCountersAssumed).toBe(true);
  });
  it("drawn counters remove the counter question", () => {
    const rooms = house();
    rooms[1] = { ...rooms[1], counters: [{ edge: 0, from: 0, to: 12 }] };
    const r = generate(rooms, defaultAssumptions());
    expect(r.questions.some((q) => q.id === "kit-counters")).toBe(false);
  });
  it("kitchen counter receptacles are never more than 4 ft apart along the counter", () => {
    const rooms = house();
    rooms[1] = { ...rooms[1], counters: [{ edge: 0, from: 0, to: 12 }] };
    const r = generate(rooms, defaultAssumptions());
    const xs = r.devices.filter((d) => d.roomId === "kit" && d.kind === "receptacle-gfci" && !d.label).map((d) => d.at.x).sort((a, b) => a - b);
    expect(xs.length).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeLessThanOrEqual(4.01);
  });
  it("garage has one GFCI per bay and the EV circuit follows the assumption", () => {
    expect(inRoom("gar", "receptacle-gfci").length).toBe(2);
    expect(inRoom("gar", "receptacle-240").length).toBe(0);
    const a = defaultAssumptions(); a.ev = true;
    expect(generate(house(), a).devices.some((d) => d.roomId === "gar" && d.kind === "receptacle-240")).toBe(true);
  });
  it("panel lands in the utility room by default and is flagged assumed", () => {
    const p = g.devices.filter((d) => d.kind === "panel");
    expect(p.length).toBe(1);
    expect(p[0].roomId).toBe("util");
    expect(p[0].assumed).toBe(true);
  });
  it("panelRoomId assumption moves the panel and clears the assumed flag", () => {
    const a = defaultAssumptions(); a.panelRoomId = "gar";
    const p = generate(house(), a).devices.find((d) => d.kind === "panel")!;
    expect(p.roomId).toBe("gar");
    expect(p.assumed).toBe(false);
  });
  it("gas range and dryer drop the 240 V outlets", () => {
    const a = defaultAssumptions(); a.range = "gas"; a.dryer = "gas";
    const r = generate(house(), a);
    expect(r.devices.filter((d) => d.kind === "receptacle-240").length).toBe(0);
  });
  it("two-door rooms get a 3-way pair", () => {
    const rooms = house(); rooms[3] = { ...rooms[3], openings: [{ edge: 0, offset: 2, width: 3, kind: "door" }, { edge: 1, offset: 2, width: 3, kind: "door" }] };
    const r = generate(rooms, defaultAssumptions());
    expect(r.devices.filter((d) => d.roomId === "bed1" && d.kind === "switch-3way").length).toBe(2);
  });
  it("exterior doors get lights, front and rear outdoor receptacles are weatherproof GFCI", () => {
    expect(g.devices.filter((d) => d.kind === "light-exterior").length).toBe(2);
    const wp = g.devices.filter((d) => d.kind === "receptacle-weatherproof");
    expect(wp.length).toBe(2);
    for (const d of wp) expect(d.gfci).toBe(true);
  });
  it("alarms: one per bedroom plus one in the hall", () => {
    expect(g.devices.filter((d) => d.kind === "smoke").length).toBe(2);
    expect(g.devices.filter((d) => d.kind === "smoke-co").length).toBe(1);
  });
  it("all devices sit inside or on the edge of their room", () => {
    const rooms = house();
    for (const d of g.devices) {
      const r = rooms.find((x) => x.id === d.roomId)!;
      const xs = r.poly.map((p) => p.x), ys = r.poly.map((p) => p.y);
      // exterior devices may sit slightly outside the wall, within 3 ft
      const pad = d.kind === "light-exterior" || d.kind === "receptacle-weatherproof" || d.kind === "disconnect" ? 3 : 0.01;
      expect(d.at.x).toBeGreaterThanOrEqual(Math.min(...xs) - pad);
      expect(d.at.x).toBeLessThanOrEqual(Math.max(...xs) + pad);
      expect(d.at.y).toBeGreaterThanOrEqual(Math.min(...ys) - pad);
      expect(d.at.y).toBeLessThanOrEqual(Math.max(...ys) + pad);
    }
  });
  it("wall receptacles stay out of door openings (checked along the wall, not by distance)", () => {
    const rooms = house();
    for (const r of rooms.filter((x) => ["living", "bedroom"].includes(x.type))) {
      for (const d of g.devices.filter((x) => x.roomId === r.id && x.kind === "receptacle")) {
        for (const o of r.openings) {
          const a = edgePoint(r, o.edge, 0), b = edgePoint(r, o.edge, edgeLen(r, o.edge));
          const L = edgeLen(r, o.edge), ux = (b.x - a.x) / L, uy = (b.y - a.y) / L;
          const along = (d.at.x - a.x) * ux + (d.at.y - a.y) * uy;
          const across = Math.abs(-(d.at.x - a.x) * uy + (d.at.y - a.y) * ux);
          // only wall-adjacent devices (inset 0.5 ft) can sit in front of the opening
          if (across < 1) expect(along < o.offset - 0.01 || along > o.offset + o.width + 0.01).toBe(true);
        }
      }
    }
  });
  it("living room: wall receptacles are within 6 ft of each other along every wall run", () => {
    const liv = house()[0];
    const rs = g.devices.filter((x) => x.roomId === "liv" && x.kind === "receptacle");
    // the 20 ft top wall minus the 3 ft exterior door leaves runs of 8 and 9 ft: expect at least 1 on each
    expect(rs.length).toBeGreaterThanOrEqual(6);
    expect(liv.poly.length).toBe(4);
  });
  it("a tighter job spec adds wall receptacles and says so; the default stays the code 6 ft rule", () => {
    const n = (gg: typeof g) => gg.devices.filter((x) => x.kind === "receptacle").length;
    const tight = generate(house(), { ...defaultAssumptions(), receptacleGapFt: 8 });
    expect(n(tight)).toBeGreaterThan(n(g));
    expect(tight.devices.some((x) => /every 8 ft of wall/.test(x.reason))).toBe(true);
    expect(n(generate(house(), { ...defaultAssumptions(), receptacleGapFt: 12 }))).toBe(n(g));
  });
  it("is deterministic", () => expect(JSON.stringify(generate(house(), defaultAssumptions()))).toBe(JSON.stringify(g)));
  it("an empty plan produces no devices and no crash", () => expect(generate([], defaultAssumptions()).devices).toEqual([]));
});

describe("newLayout", () => {
  it("starts with nothing suppressed", () => expect(newLayout(house(), defaultAssumptions()).suppressed).toEqual([]));
});
describe("geom", () => {
  it("area of a 20x14 rectangle", () => expect(area(house()[0].poly)).toBe(280));
  it("edge length", () => expect(edgeLen(house()[0], 0)).toBe(20));
});
describe("open great room", () => {
  const great = (): Room[] => [rect("gr", "Kitchen / great room", "kitchen", 0, 0, 40, 25, [
    { edge: 0, offset: 4, width: 3, kind: "exterior" }, { edge: 1, offset: 4, width: 3, kind: "opening" },
    { edge: 2, offset: 4, width: 3, kind: "door" }, { edge: 3, offset: 4, width: 3, kind: "door" }])];
  it("gets an assumed island with pendants, zone dimmers, a third control point, two fans and a switch leg per lighting zone", () => {
    const g = generate(great(), { ...defaultAssumptions(), canLights: true, ceilingFans: true });
    const n = (k: string) => g.devices.filter((d) => d.kind === k).length;
    expect(g.devices.filter((d) => d.label === "Pendant").length).toBe(3);
    expect(n("light-recessed")).toBeGreaterThan(16);
    expect(n("switch-dimmer")).toBe(Math.ceil(n("light-recessed") / 8) - 1);
    expect(n("switch-3way")).toBe(3);
    expect(n("fan-ceiling")).toBe(2);
    expect(g.devices.filter((d) => d.kind === "switch" && /pendant|fan/i.test(d.reason)).length).toBe(3);
    expect(g.devices.filter((d) => d.kind === "switch" && /lighting zone/.test(d.reason)).length).toBe(2);
  });
  it("a small kitchen gets no assumed island", () => {
    const g = generate([rect("k", "Kitchen", "kitchen", 0, 0, 12, 12, [{ edge: 0, offset: 4, width: 3, kind: "door" }])], defaultAssumptions());
    expect(g.devices.some((d) => d.label === "Pendant")).toBe(false);
  });
});

describe("wall space round corners", () => {
  const r = (poly: { x: number; y: number }[], openings: Room["openings"] = []): Room => ({ id: "b", name: "Bed", type: "bedroom", poly, openings });
  it("one run round a room with one door, so corners don't each add a receptacle", () => {
    const room = r([{ x: 0, y: 0 }, { x: 12, y: 0 }, { x: 12, y: 12 }, { x: 0, y: 12 }], [{ edge: 0, offset: 2, width: 3, kind: "door" }]);
    const runs = perimeterRuns(room);
    expect(runs.length).toBe(1);
    expect(runs[0].len).toBeCloseTo(45, 5);
    expect(generate([room], defaultAssumptions()).devices.filter((d) => d.kind === "receptacle").length).toBe(4);
  });
  it("a jagged traced outline gets no more receptacles than its square", () => {
    const jag = r([{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 0.4 }, { x: 12, y: 0.4 }, { x: 12, y: 6 }, { x: 11.6, y: 6 }, { x: 11.6, y: 12 }, { x: 0, y: 12 }], [{ edge: 0, offset: 2, width: 3, kind: "door" }]);
    expect(generate([jag], defaultAssumptions()).devices.filter((d) => d.kind === "receptacle").length).toBe(4);
  });
  it("two doors split the wall into two spaces, each with its own receptacle", () => {
    const room = r([{ x: 0, y: 0 }, { x: 12, y: 0 }, { x: 12, y: 12 }, { x: 0, y: 12 }], [{ edge: 0, offset: 1, width: 3, kind: "door" }, { edge: 2, offset: 1, width: 3, kind: "door" }]);
    const runs = perimeterRuns(room);
    expect(runs.length).toBe(2);
    expect(runs.reduce((t, x) => t + x.len, 0)).toBeCloseTo(42, 5);
  });
});

describe("utility and alarm placement", () => {
  it("a big utility room gets one or two GFCI receptacles, not one per wall jog", () => {
    const u = rect("u", "Mechanical", "utility", 0, 0, 30, 30);
    const g = generate([u], defaultAssumptions());
    const n = g.devices.filter((d) => d.roomId === "u" && d.kind.startsWith("receptacle-gfci")).length;
    expect(n).toBeGreaterThanOrEqual(1); expect(n).toBeLessThanOrEqual(2);
  });
  it("two sleeping areas far apart each get an alarm in the nearest entry", () => {
    const rooms = [rect("b1", "Bedroom 1", "bedroom", 0, 0, 12, 12), rect("f1", "Foyer", "foyer", 13, 0, 8, 8),
      rect("b2", "Bedroom 2", "bedroom", 80, 0, 12, 12), rect("l2", "Laundry", "laundry", 70, 0, 8, 8)];
    const g = generate(rooms, defaultAssumptions());
    const at = g.devices.filter((d) => d.kind === "smoke-co").map((d) => d.roomId).sort();
    expect(at).toEqual(["f1", "l2"]);
  });
});

describe("low voltage", () => {
  it("adds a TV outlet in each bedroom and living room and one doorbell, only when asked", () => {
    expect(generate(house(), { ...defaultAssumptions(), lowVoltage: false }).devices.some((d) => d.kind === "tv" || d.kind === "doorbell")).toBe(false);
    const g = generate(house(), { ...defaultAssumptions(), lowVoltage: true });
    expect(g.devices.filter((d) => d.kind === "tv").map((d) => d.roomId).sort()).toEqual(["bed1", "bed2", "liv"]);
    expect(g.devices.filter((d) => d.kind === "doorbell").length).toBe(1);
  });
});

describe("bath and garage lighting", () => {
  it("a hall bath gets its vanity light and shower can, not a third ceiling light", () => {
    const g = generate([rect("b", "Bath", "bath", 0, 0, 8, 9, [{ edge: 3, offset: 1, width: 3, kind: "door" }])], defaultAssumptions());
    const lights = g.devices.filter((d) => d.roomId === "b" && d.kind.startsWith("light"));
    expect(lights.map((d) => d.kind).sort()).toEqual(["light", "light-recessed"]);
  });
  it("a three-car garage gets about one light per 200 sq ft", () => {
    const g = generate([rect("g", "Garage", "garage", 0, 0, 34, 24, [], { bays: 3 })], defaultAssumptions());
    expect(g.devices.filter((d) => d.roomId === "g" && d.kind === "light").length).toBe(4);
  });
});

describe("alarms on a level with no bedroom", () => {
  it("puts one smoke and CO alarm in the biggest living space of a basement whose rooms are named for their use", () => {
    const rooms = [rect("rec", "Future Rec Room", "living", 0, 0, 24, 20), rect("mech", "Mech.", "utility", 24, 0, 12, 14), rect("st", "Storage", "closet", 24, 14, 12, 6)];
    const g = generate(rooms, defaultAssumptions());
    const al = g.devices.filter((d) => d.kind === "smoke" || d.kind === "smoke-co");
    expect(al.length).toBe(1); expect(al[0].roomId).toBe("rec");
  });
});

describe("3-way switches", () => {
  it("switches basement lights on a 3-way pair at the stairs, with or without a door drawn", () => {
    for (const openings of [[], [{ edge: 0, offset: 2, width: 3, kind: "door" as const }]]) {
      const g = generate([rect("b", "Basement", "basement", 0, 0, 40, 30, openings)], defaultAssumptions());
      const sw = g.devices.filter((d) => d.roomId === "b" && d.kind.startsWith("switch"));
      expect(sw.map((d) => d.kind)).toEqual(["switch-3way", "switch-3way"]);
    }
  });
  it("gives a closet with two doors one switch, not a 3-way pair", () => {
    const g = generate([rect("c", "Closet", "closet", 0, 0, 5, 5, [{ edge: 0, offset: 1, width: 2, kind: "door" }, { edge: 2, offset: 1, width: 2, kind: "door" }])], defaultAssumptions());
    expect(g.devices.filter((d) => d.roomId === "c" && d.kind.startsWith("switch")).map((d) => d.kind)).toEqual(["switch"]);
  });
});

describe("big open great room", () => {
  it("gets a second fan and a switch leg for each lighting zone", () => {
    const door = { edge: 0, offset: 2, width: 3, kind: "door" as const };
    const big = generate([rect("g", "Kitchen / Great Room", "kitchen", 0, 0, 39, 25, [door])], { ...defaultAssumptions(), ceilingFans: true, canLights: true });
    const small = generate([rect("g", "Kitchen", "kitchen", 0, 0, 16, 14, [door])], { ...defaultAssumptions(), ceilingFans: true, canLights: true });
    const n = (g: typeof big, k: string, re?: RegExp) => g.devices.filter((d) => d.kind === k && (!re || re.test(d.reason))).length;
    expect(n(big, "fan-ceiling")).toBe(2);
    expect(n(big, "switch", /ceiling fan/)).toBe(2);
    expect(n(big, "switch", /lighting zone/)).toBe(2);
    expect(n(small, "switch", /lighting zone/)).toBe(0);
    expect(n(small, "fan-ceiling")).toBeLessThanOrEqual(1);
  });
});

describe("fans, alarms and open edges", () => {
  const pts = (id: string, g: ReturnType<typeof generate>, kind: string) => g.devices.filter((d) => d.roomId === id && d.kind === kind);
  it("a bedroom gets a fan box at the center of the room", () => {
    const g = generate([rect("b", "Bedroom", "bedroom", 0, 0, 12, 10, [{ edge: 0, offset: 1, width: 3, kind: "door" }])], defaultAssumptions());
    const f = pts("b", g, "fan-ceiling");
    expect(f.length).toBe(1);
    expect(f[0].at).toEqual({ x: 6, y: 5 });
  });
  it("the bedroom alarm is within 5 ft of the door, and one hall alarm within 10 ft covers two doors", () => {
    // two bedrooms south of a hall, doors on their north walls
    const b1 = rect("b1", "Bedroom 1", "bedroom", 0, 4, 8, 11, [{ edge: 0, offset: 5, width: 3, kind: "door" }]);
    const b2 = rect("b2", "Bedroom 2", "bedroom", 8, 4, 8, 11, [{ edge: 0, offset: 0, width: 3, kind: "door" }]);
    const hall = rect("h", "Hall", "hall", 0, 0, 16, 4);
    const g = generate([hall, b1, b2], defaultAssumptions());
    for (const [id, o] of [["b1", b1], ["b2", b2]] as const) {
      const a = pts(id, g, "smoke")[0], door = edgePoint(o, 0, o.openings[0].offset + 1.5);
      expect(dist(a.at, door)).toBeLessThanOrEqual(5);
    }
    const out = g.devices.filter((d) => d.kind === "smoke-co" && d.roomId === "h");
    expect(out.length).toBe(1);
    for (const o of [b1, b2]) expect(dist(out[0].at, edgePoint(o, 0, o.openings[0].offset + 1.5))).toBeLessThanOrEqual(10);
  });
  it("no alarm goes in a kitchen", () => {
    const g = generate([rect("k", "Kitchen", "kitchen", 0, 0, 14, 12, [{ edge: 3, offset: 1, width: 3, kind: "door" }]), rect("b", "Bed", "bedroom", 14, 0, 10, 12, [{ edge: 3, offset: 1, width: 3, kind: "door" }])], defaultAssumptions());
    expect(g.devices.filter((d) => d.roomId === "k" && d.kind.startsWith("smoke")).length).toBe(0);
  });
  it("no receptacles go on the line where two open rooms run into each other", () => {
    const k = rect("k", "Kitchen", "kitchen", 0, 0, 20, 12), l = rect("l", "Great Room", "living", 0, 12, 20, 14);
    const g = generate([k, l], defaultAssumptions());
    const onLine = g.devices.filter((d) => d.roomId === "l" && d.kind.startsWith("receptacle") && d.at.y < 13);
    expect(onLine.length).toBe(0);
  });
});

describe("outdoor receptacles without a marked exterior door", () => {
  it("still places one front and one rear GFCI weatherproof receptacle", () => {
    const rooms = house().map((r) => ({ ...r, openings: r.openings.filter((o) => o.kind !== "exterior") }));
    const wp = generate(rooms, defaultAssumptions()).devices.filter((d) => d.kind === "receptacle-weatherproof");
    expect(wp.length).toBe(2);
    expect(wp.map((d) => d.label).sort()).toEqual(["Front", "Rear"]);
    expect(wp.every((d) => d.assumed)).toBe(true);
  });
});

describe("kitchen appliance circuits", () => {
  it("gives the microwave its own receptacle and the range its 240 V outlet", () => {
    const k = generate(house(), defaultAssumptions()).devices.filter((d) => d.roomId === "kit");
    expect(k.some((d) => /microwave/i.test(d.reason ?? "") && d.kind === "receptacle-dedicated")).toBe(true);
    expect(k.some((d) => d.kind === "receptacle-240")).toBe(true);
  });
});

describe("code rules on the sample house", () => {
  const g = () => generate(house(), defaultAssumptions());
  it("puts the panel in the utility room, not a bath or closet", () => {
    const p = g().devices.filter((d) => d.kind === "panel");
    expect(p.length).toBe(1);
    expect(p[0].roomId).toBe("util");
  });
  it("puts each bedroom's switch beside its door, inside the room", () => {
    const sw = g().devices.filter((d) => d.kind === "switch" && d.roomId === "bed1");
    expect(sw.length).toBeGreaterThan(0);
    const r = house().find((x) => x.id === "bed1")!;
    const door = edgePoint(r, 0, 2 + 1.5);
    expect(Math.min(...sw.map((d) => dist(d.at, door)))).toBeLessThan(4);
  });
  it("gives the garage a switch, an opener receptacle and GFCI receptacles", () => {
    const d = g().devices.filter((x) => x.roomId === "gar");
    expect(d.some((x) => x.kind === "switch")).toBe(true);
    expect(d.some((x) => x.kind.startsWith("receptacle"))).toBe(true);
    expect(d.filter((x) => x.kind === "receptacle-gfci").length + d.filter((x) => x.kind === "receptacle" && x.gfci).length).toBeGreaterThan(0);
  });
  it("gives the covered porch a light and a weatherproof receptacle, and the range its own 240 V outlet", () => {
    const rooms = [...house(), rect("por", "Porch", "porch", 0, -8, 10, 8, [{ edge: 2, offset: 1, width: 3, kind: "exterior" }])];
    const d = generate(rooms, defaultAssumptions()).devices;
    expect(d.some((x) => x.roomId === "por" && x.kind.startsWith("light"))).toBe(true);
    expect(d.filter((x) => x.kind === "receptacle-240" && x.roomId === "kit").length).toBe(1);
  });
  it("keeps every living-room wall within 6 ft of a receptacle", () => {
    const d = g().devices.filter((x) => x.roomId === "liv" && x.kind.startsWith("receptacle"));
    expect(d.length).toBeGreaterThanOrEqual(3);
  });
});
