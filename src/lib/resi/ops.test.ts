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
