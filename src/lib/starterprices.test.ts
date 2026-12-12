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
  it("adds labor at the rate", () => { expect(starterCost({ mat: 6, hrs: 0.35, note: "" }, 85)).toBe(35.75); });
});
