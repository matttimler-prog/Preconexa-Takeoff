import { describe, expect, it } from "vitest";
import { findTags, guessTags, looksLikeScheduleSheet } from "./textauto";
import type { TBox } from "./textboxes";
const b = (str: string, x: number, y: number, w = 20, h = 8): TBox => ({ str, x, y, w, h });
describe("text auto count", () => {
  it("finds exact tags and ignores longer text", () => {
    const r = findTags([b("LF", 10, 10), b("lf", 50, 50), b("LF DETAIL", 0, 0), b("TR", 5, 5)], ["LF", "TR", "X"]);
    expect(r.LF).toHaveLength(2); expect(r.TR).toHaveLength(1); expect(r.X).toHaveLength(0);
    expect(r.LF![0]).toEqual({ x: 20, y: 14 });
  });
  it("reads the tag column under TYPE of a fixture schedule", () => {
    const boxes = [b("LIGHTING FIXTURE SCHEDULE", 100, 100, 200), b("TYPE", 100, 120), b("FIXTURE DESCRIPTION", 140, 120, 90), b("LF", 100, 140), b("LINEAR FROSTED", 140, 140, 80), b("LF6", 101, 156), b("TR", 100, 172), b("TR", 100, 300), b("MULTI", 400, 140)];
    expect(guessTags(boxes)).toEqual(["LF", "LF6", "TR"]);
  });
  it("does not take a circuit schedule's MARK column for fixture tags", () => {
    const boxes = [b("AMPS", 400, 300), b("MARK", 440, 300), b("1", 440, 316), b("TYPE", 100, 120), b("FIXTURE DESCRIPTION", 140, 120, 90), b("LF", 100, 140), b("TR", 100, 156)];
    expect(guessTags(boxes)).toEqual(["LF", "TR"]);
  });
  it("guesses nothing when there is no schedule heading", () => { expect(guessTags([b("LF", 1, 1), b("TYPE", 5, 5)])).toEqual([]); });
  it("spots legend and schedule sheets", () => {
    expect(looksLikeScheduleSheet([b("ELECTRICAL LEGEND", 0, 0)])).toBe(true);
    expect(looksLikeScheduleSheet([b("FIRST FLOOR PLAN", 0, 0)])).toBe(false);
    expect(looksLikeScheduleSheet([b("SYMBOL LEGEND", 0, 0), b("SCALE: 1/4\" = 1'-0\"", 0, 20)])).toBe(false);
    expect(looksLikeScheduleSheet([b("SYMBOL LEGEND", 0, 0), b("MOUNTING DETAILS", 0, 9), b("SCALE: 1/4\" = 1'-0\"", 0, 20)])).toBe(true);
  });
});

describe("colon schedules", () => {
  it("reads B1: / C: / OC2: entries under a SCHEDULE heading", async () => {
    const { guessTags } = await import("./textauto");
    const b = (str: string, x: number, y: number) => ({ str, x, y, w: 14, h: 10 });
    const boxes = [b("LIGHT FIXTURE SCHEDULE:", 1880, 241), ...["A:", "A1:", "B:", "NOTE:", "B1:", "EM1:"].map((t, i) => b(t, 1852, 377 + i * 45)), b("LIGHTING CONTROL SCHEDULE:", 1423, 332), ...["OC1:", "OC2:", "DM1:", "SW1:"].map((t, i) => b(t, 1381, 373 + i * 56)), b("X:", 200, 200)];
    expect(guessTags(boxes)).toEqual(["A", "A1", "B", "B1", "EM1", "OC1", "OC2", "DM1", "SW1"]);
  });
});
