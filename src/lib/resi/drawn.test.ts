import { describe, expect, it } from "vitest";
import type { Img } from "../automatch";
import { defaultAssumptions, type Room } from "./types";
import { classifyStamps, kindOfDesc, layoutFromDrawn, legendColumn, legendSamples, roomAt, signature, type LegendRow, type PBox } from "./drawn";

describe("legend words to device kinds", () => {
  it("reads the usual residential legend", () => {
    const m: Record<string, string | null> = {
      "Single Pole Switch": "switch", "3 Way Switch": "switch-3way", "Dimmer Switch": "switch-dimmer",
      "Outlet": "receptacle", "Floor Outlet": "receptacle", "240V. Outlet": "receptacle-240", "Weather Proof Outlet": "receptacle-weatherproof",
      "GFCI Outlet": "receptacle-gfci", "LED Can Light": "light-recessed", "Drop Pendant Light": "light", "Wall Mounted Light": "light",
      "LED Strip Light": "light", "Ceiling Fan": "fan-ceiling", "Bath Exhaust Fan": "fan-exhaust", "Smoke Detector": "smoke",
      "Smoke/CO Combo Detector": "smoke-co", "Chime/Doorbell": "doorbell", "TV Phone Combo": "tv", "Symbol Legend": null,
    };
    for (const [d, k] of Object.entries(m)) expect([d, kindOfDesc(d)]).toEqual([d, k]);
  });
});

// A tiny drawing: each stamp is a box on the page; its pixels are made from a pattern for its symbol.
type Sym = "plus" | "ring" | "bar";
function paint(sym: Sym, w: number, h: number, rot = 0): Img {
  const a = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let u = x / (w - 1) - 0.5, v = y / (h - 1) - 0.5;
    if (rot % 2) [u, v] = [v, -u];
    const r = Math.hypot(u, v);
    const on = sym === "plus" ? Math.abs(u) < 0.08 || Math.abs(v) < 0.08 : sym === "ring" ? r > 0.32 && r < 0.45 : v < -0.25 && Math.abs(u) < 0.45;
    a[y * w + x] = on ? 1 : 0;
  }
  return { a, w, h };
}

describe("drawn stamps", () => {
  const rows: LegendRow[] = [
    { text: "Single Pole Switch", box: { x: 200, y: 100, w: 80, h: 10 } },
    { text: "LED Can Light", box: { x: 200, y: 112, w: 80, h: 10 } },
    { text: "Wall Mounted Light", box: { x: 201, y: 124, w: 80, h: 10 } },
    { text: "Doorbell chime, place edge against wall", box: { x: 20, y: 40, w: 30, h: 10 } },
  ];
  const art: { b: PBox; sym: Sym; rot?: number }[] = [
    { b: { x: 185, y: 101, w: 8, h: 8 }, sym: "plus" }, // legend samples
    { b: { x: 185, y: 113, w: 8, h: 8 }, sym: "ring" },
    { b: { x: 184, y: 126, w: 10, h: 6 }, sym: "bar" },
    { b: { x: 20, y: 20, w: 8, h: 8 }, sym: "plus" }, // on the plan
    { b: { x: 40, y: 20, w: 8, h: 8 }, sym: "ring" },
    { b: { x: 60, y: 20, w: 8, h: 8 }, sym: "ring" },
    { b: { x: 80, y: 20, w: 6, h: 10 }, sym: "bar", rot: 1 },
    { b: { x: 100, y: 20, w: 30, h: 30 }, sym: "plus" }, // far too big for any sample
  ];
  const stamps = art.map((s) => s.b);
  const inkOf = (b: PBox): Img => { const s = art.find((q) => q.b === b)!; return paint(s.sym, Math.round(b.w * 3), Math.round(b.h * 3), s.rot ?? 0); };

  it("finds the legend column and leaves a note on the plan out", () => {
    expect(legendColumn(rows).map((r) => r.text)).toEqual(["Single Pole Switch", "LED Can Light", "Wall Mounted Light"]);
    const { samples, used } = legendSamples(stamps, rows);
    expect(samples.map((s) => s.kind)).toEqual(["switch", "light-recessed", "light"]);
    expect([...used].sort()).toEqual([0, 1, 2]);
  });

  it("matches the plan's stamps to the samples, turned ones too, and flags the odd one", () => {
    const r = classifyStamps(stamps, rows, inkOf);
    expect(r.symbols.map((s) => s.kind)).toEqual(["switch", "light-recessed", "light-recessed", "light", null]);
  });

  it("a signature is a unit vector, so a stamp matches itself exactly", () => {
    const s = signature(paint("ring", 30, 30));
    expect(s.reduce((t, v) => t + v * v, 0)).toBeCloseTo(1, 5);
  });

  it("builds the takeoff from the drawn devices, in the rooms they sit in", () => {
    const rooms: Room[] = [
      { id: "a", name: "Bedroom", type: "bedroom", poly: [{ x: 0, y: 0 }, { x: 3.5, y: 0 }, { x: 3.5, y: 5 }, { x: 0, y: 5 }], openings: [{ edge: 0, offset: 1, width: 2.5, kind: "door" }] },
      { id: "b", name: "Bath", type: "bath", poly: [{ x: 3.5, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 5 }, { x: 3.5, y: 5 }], openings: [{ edge: 3, offset: 1, width: 2.5, kind: "door" }] },
    ];
    const r = classifyStamps(stamps, rows, inkOf);
    const l = layoutFromDrawn(rooms, r, 0.1, defaultAssumptions());
    const drawn = l.devices.filter((d) => d.id.startsWith("drawn-"));
    expect(drawn.map((d) => [d.kind, d.roomId])).toEqual([["switch", "a"], ["light-recessed", "b"], ["light-recessed", "b"], ["light", "b"]]);
    // Switches and lights come from the plan only; the bath fan and receptacles the legend doesn't show still come from the rules.
    expect(l.devices.filter((d) => d.kind.startsWith("switch") || d.kind.startsWith("light")).every((d) => d.id.startsWith("drawn-"))).toBe(true);
    expect(l.devices.some((d) => d.kind === "fan-exhaust" && d.roomId === "b")).toBe(true);
    expect(l.devices.some((d) => d.kind.startsWith("receptacle") && !d.id.startsWith("drawn-"))).toBe(true);
    expect(l.notes.some((n) => /1 drawn symbol doesn't match/.test(n))).toBe(true);
    expect(l.devices.filter((d) => d.id.startsWith("drawn-")).every((d) => l.circuits.some((c) => c.deviceIds.includes(d.id)))).toBe(true);
  });

  it("puts a device drawn on a wall line in the nearest room", () => {
    const rooms: Room[] = [{ id: "a", name: "A", type: "bedroom", poly: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }], openings: [] }];
    expect(roomAt({ x: 10.4, y: 5 }, rooms)?.id).toBe("a");
  });
});

describe("layoutFromCounts", () => {
  it("makes devices only from named counts, in the rooms they sit in, with circuits and nothing generated", async () => {
    const { layoutFromCounts } = await import("./drawn");
    const { defaultAssumptions } = await import("./types");
    const room = { id: "r1", name: "Bedroom", type: "bedroom" as const, poly: [{ x: 0, y: 0 }, { x: 12, y: 0 }, { x: 12, y: 12 }, { x: 0, y: 12 }], openings: [] };
    const r = layoutFromCounts([room], [
      { label: "Duplex receptacle", at: { x: 1, y: 1 } }, { label: "Duplex receptacle", at: { x: 5, y: 1 } }, { label: "Ceiling fan", at: { x: 6, y: 6 } }, { label: "Mystery", at: { x: 3, y: 3 } },
    ], 1, defaultAssumptions());
    expect(r.used).toBe(3);
    expect(r.layout.devices.filter((d) => d.kind === "receptacle").length).toBe(2);
    expect(r.layout.devices.length).toBe(3);
    expect(r.unnamed).toEqual(["Mystery"]);
    expect(r.layout.circuits.length).toBeGreaterThan(0);
  });
});
