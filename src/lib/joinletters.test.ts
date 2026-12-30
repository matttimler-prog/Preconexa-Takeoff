import { expect, test } from "vitest";
import { joinLetters, type TextItem } from "./textboxes";
const it = (str: string, x: number, width: number, y = 100, s = 14): TextItem => ({ str, transform: [s, 0, 0, s, x, y], width });
const words = (a: TextItem[]) => joinLetters(a).map((i) => i.str).filter((s) => s.trim());

test("a room name split by kerning is one word again", () => {
  expect(words([it("BED", 165.1, 28.3), it("ROOM", 193.4, 44.3), it(" ", 237.8, 4.8), it("1", 241.4, 6)])).toEqual(["BEDROOM", "1"]);
  expect(words([it("BA", 374.5, 19.8), it("T", 393, 9.4), it("H", 402.4, 10.6)])).toEqual(["BATH"]);
  expect(joinLetters([it("BA", 374.5, 19.8), it("T", 393, 9.4), it("H", 402.4, 10.6)])[0].width).toBeCloseTo(38.5);
});
test("separate words, other lines, other sizes and numbers stay apart", () => {
  expect(words([it("LIVING", 0, 48), it("ROOM", 51.6, 44)])).toEqual(["LIVING", "ROOM"]);
  expect(words([it("BED", 0, 28), it("ROOM", 28, 44, 80)])).toEqual(["BED", "ROOM"]);
  expect(words([it("BED", 0, 28), it("ROOM", 28, 44, 100, 10)])).toEqual(["BED", "ROOM"]);
  expect(words([it("LF", 0, 14), it("3", 14, 6), it("A", 20, 8)])).toEqual(["LF", "3", "A"]);
});
