import { describe, expect, it } from "vitest";
import { emptyPrefs, learnIgnore, learnType, normLabel, prefCount } from "./labelmemory";
import { roomSeeds, roomsFromSheet } from "./grow";
import type { Raster } from "../rasterfill";
import type { TextBit } from "./detect";

const word = (str: string, x: number, y: number): TextBit => ({ str, x, y, w: str.length * 7, h: 10 });

describe("label memory", () => {
  it("normalizes labels so punctuation and case do not matter", () => expect(normLabel("  W.I.C. ")).toBe("w i c"));
  it("remembers a type and forgets an ignore when the label is retyped", () => {
    let p = learnIgnore(emptyPrefs(), "NOOK"); expect(p.ignore).toEqual(["nook"]);
    p = learnType(p, "Nook", "dining"); expect(p.types.nook).toBe("dining"); expect(p.ignore).toEqual([]); expect(prefCount(p)).toBe(1);
  });
  it("an ignore removes a remembered type", () => {
    const p = learnIgnore(learnType(emptyPrefs(), "den", "office"), "den"); expect(p.types.den).toBeUndefined(); expect(p.ignore).toContain("den");
  });
});

describe("seeds from the plan's words", () => {
  it("applies what was taught: retypes one label and drops another", () => {
    const t = [word("DEN", 50, 50), word("BATH", 50, 200)];
    const s = roomSeeds(t, learnIgnore(learnType(emptyPrefs(), "DEN", "office"), "BATH"));
    expect(s.map((x) => `${x.text}:${x.type}`)).toEqual(["DEN:office"]);
  });
  it("reads the stair block and the dog shower as rooms, but not a plain shower", () => {
    const t = [word("TREADS", 300, 300), word("DOG", 50, 50), word("SHOWER", 90, 50), word("SHOWER", 50, 300)];
    const types = roomSeeds(t).map((x) => x.text).sort();
    expect(types).toEqual(["DOG SHOWER", "Stairs"]);
  });
});

describe("rooms remember where they came from", () => {
  it("carries the label as src", () => {
    const W = 440, H = 340, data = new Uint8ClampedArray(W * H * 4).fill(255);
    const bar = (x0: number, y0: number, x1: number, y1: number) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * W + x) * 4; data[i] = data[i + 1] = data[i + 2] = 0; } };
    bar(20, 20, 420, 25); bar(20, 315, 420, 320); bar(20, 20, 25, 320); bar(415, 20, 420, 320); bar(217, 20, 222, 320);
    const img: Raster = { w: W, h: H, data };
    const r = roomsFromSheet(img, [word("KITCHEN", 120, 160), word("DEN", 320, 160)], 0.1, { prefs: learnType(emptyPrefs(), "DEN", "office") });
    expect(r.rooms.find((x) => x.src === "DEN")!.type).toBe("office");
    expect(r.rooms.find((x) => x.src === "KITCHEN")!.type).toBe("kitchen");
  });
});
