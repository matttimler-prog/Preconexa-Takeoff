import { describe, expect, it } from "vitest";

describe("regenerate holds flagged rooms", () => {
  it("places nothing in an unconfirmed room with a warning, and everything once it is confirmed", async () => {
    const { regenerate } = await import("./ops");
    const { newLayout } = await import("./rules");
    const { defaultAssumptions } = await import("./types");
    const sq = (id: string, type: "bedroom" | "bath", w: number, h: number) => ({ id, name: id, type, poly: [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }], openings: [{ edge: 0, offset: 1, width: 3, kind: "door" as const }] });
    const tiny = sq("b", "bedroom", 4, 4);
    const l = (r: object) => regenerate(newLayout([{ ...tiny, ...r }] as never, defaultAssumptions()));
    expect((l({}) as { devices: unknown[] }).devices.length).toBe(0);
    expect((l({ confirmed: true }) as { devices: unknown[] }).devices.length).toBeGreaterThan(0);
  });
});

describe("lighting grouping settings", () => {
  it("puts bedroom lights on their own circuit when asked", async () => {
    const { newLayout } = await import("./rules");
    const { defaultAssumptions } = await import("./types");
    const mk = (id: string, type: "bedroom" | "living", x: number) => ({ id, name: id, type, poly: [{ x, y: 0 }, { x: x + 14, y: 0 }, { x: x + 14, y: 14 }, { x, y: 14 }], openings: [{ edge: 0, offset: 1, width: 3, kind: "door" as const }] });
    const rooms = [mk("liv", "living", 0), mk("b1", "bedroom", 14)];
    const lightCircuits = (sep: boolean) => newLayout(rooms as never, { ...defaultAssumptions(), lightingBedroomsSeparate: sep }).circuits.filter((c) => c.kind === "lighting").length;
    expect(lightCircuits(true)).toBeGreaterThan(lightCircuits(false));
  });
});
