import { describe, expect, it } from "vitest";
import { starterCost, starterPrice } from "./starterprices";

describe("starterPrice", () => {
  it("prices common commercial devices by name", () => {
    expect(starterPrice("Duplex receptacle", "count")?.mat).toBe(6);
    expect(starterPrice("Double duplex receptacle", "count")?.note).toMatch(/two duplexes/);
    expect(starterPrice("GFI receptacle", "count")?.note).toMatch(/GFI/);
    expect(starterPrice("Weatherproof GFI receptacle", "count")?.note).toMatch(/WP/);
    expect(starterPrice("Floor box (power/data)", "count")?.mat).toBe(140);
    expect(starterPrice("Data rough-in (box, pull string, conduit)", "count")?.note).toMatch(/pull string/);
    expect(starterPrice("EXIT (⊗)", "count")?.note).toMatch(/exit/);
    expect(starterPrice("EX-B1", "count")?.note).toMatch(/exit/);
    expect(starterPrice("OC2", "count")?.note).toMatch(/occupancy/);
    expect(starterPrice("DIM1", "count")?.note).toMatch(/dimmer/);
  });
  it("treats fixture tags as install labor and leaves unknown names alone", () => {
    expect(starterPrice("LF-1", "count")).toEqual({ mat: 0, hrs: 0.8, note: expect.stringMatching(/install/) });
    expect(starterPrice("D6LE", "count")?.mat).toBe(0);
    expect(starterPrice("Mystery item", "count")).toBeNull();
    expect(starterPrice("Duplex receptacle", "length")).toBeNull();
    expect(starterPrice("3/4\" EMT", "length")?.note).toMatch(/EMT/);
  });
  it("prices breakers and panelboards read from panel schedules", () => {
    expect(starterPrice("Breaker 20A 1-pole", "count")?.mat).toBe(14);
    expect(starterPrice("Breaker 30A 2-pole", "count")?.mat).toBe(45);
    expect(starterPrice("Breaker 250A 3-pole", "count")?.mat).toBe(1800);
    expect(starterPrice("Panelboard 225A MCB, 42 circuits", "count")?.mat).toBe(1400);
    expect(starterPrice("Panelboard 2500, 42 circuits", "count")?.note).toMatch(/switchboard/);
    expect(starterPrice("Panelboard, 30 circuits", "count")?.mat).toBe(1400);
    expect(starterPrice("Panelboard 100 AMP MLO, 24 circuits", "count")?.mat).toBe(900);
  });
  it("adds labor at the rate", () => { expect(starterCost({ mat: 6, hrs: 0.35, note: "" }, 85)).toBe(35.75); });
});
