import { describe, expect, it } from "vitest";
import { splitTails } from "./neck";

const W = 120, H = 60;
const rect = (m: Uint8Array, x0: number, y0: number, x1: number, y1: number) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) m[y * W + x] = 1; };

describe("hall tails off an open room", () => {
  it("cuts a thin hallway off the end of a big room", () => {
    const m = new Uint8Array(W * H); rect(m, 60, 5, 115, 50); rect(m, 5, 30, 60, 38); // a 55x45 room with an 8-wide, 55-long strip
    const r = splitTails(m, W, H, 6, 150, 20);
    expect(r).not.toBeNull();
    expect(r!.tails.length).toBe(1);
    const t = r!.tails[0]; let n = 0; for (const v of t) n += v;
    expect(n).toBeGreaterThan(300);
    expect(r!.body[40 * W + 90]).toBe(1);
    expect(r!.body[34 * W + 20]).toBe(0);
  });
  it("leaves a plain room alone", () => {
    const m = new Uint8Array(W * H); rect(m, 10, 5, 100, 50);
    expect(splitTails(m, W, H, 6, 150, 20)).toBeNull();
  });
  it("leaves a room that is itself narrow", () => {
    const m = new Uint8Array(W * H); rect(m, 5, 30, 100, 38);
    expect(splitTails(m, W, H, 6, 150, 20)).toBeNull();
  });
});
