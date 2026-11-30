import { describe, expect, it } from "vitest";
import { isEmptyTitleBlock, mergeTitleBlocks, readTitleBlock, toLines } from "./titleblock";
import type { TBox } from "./textboxes";

const page = { w: 1224, h: 792 };
// A right-strip title block: label cells with their values beside or under them.
const box = (str: string, x: number, y: number, h = 8): TBox => ({ str, x, y, w: str.length * h * 0.55, h });

describe("title block", () => {
  it("joins runs on a line and keeps far-apart cells separate", () => {
    const l = toLines([box("PROJECT", 1100, 100), box("NAME:", 1140, 100), box("E-101", 10, 100)]);
    expect(l.map((x) => x.text)).toEqual(["E-101", "PROJECT NAME:"]);
  });

  it("reads labelled fields", () => {
    const t = readTitleBlock([
      box("PROJECT NAME:", 1050, 500), box("Riverside Clinic Remodel", 1050, 512),
      box("JOB NO. 24-118", 1050, 540),
      box("1220 W. Main Street", 1050, 560), box("De Pere, WI 54115", 1050, 572),
      box("OWNER: Bellin Health", 1050, 590),
      box("ELECTRICAL FLOOR PLAN", 1050, 700, 14),
    ], page);
    expect(t.project).toBe("Riverside Clinic Remodel");
    expect(t.jobNumber).toBe("24-118");
    expect(t.address).toBe("1220 W. Main Street, De Pere, WI 54115");
    expect(t.client).toBe("Bellin Health");
    expect(t.projectGuessed).toBe(false);
  });

  it("guesses the project from the biggest plain line when it has no label, and says so", () => {
    const t = readTitleBlock([
      box("SMITH ENGINEERING INC", 1050, 400, 10), box("Lakeview Apartments", 1050, 450, 16),
      box("POWER PLAN", 1050, 700, 14), box("DRAWN BY: MT", 1050, 720), box("DATE: 11/30/26", 1050, 730), box("SCALE: 1/8\" = 1'-0\"", 1050, 740),
    ], page);
    expect(t.project).toBe("Lakeview Apartments");
    expect(t.projectGuessed).toBe(true);
  });

  it("returns nothing when the sheet has no title block text", () => {
    const t = readTitleBlock([box("2\" EMT", 300, 300)], page);
    expect(isEmptyTitleBlock(t)).toBe(true);
  });

  it("fills gaps from a second sheet", () => {
    const a = { project: "A", jobNumber: null, address: null, client: null, projectGuessed: false };
    const b = { project: "B", jobNumber: "7", address: "x", client: null, projectGuessed: true };
    expect(mergeTitleBlocks(a, b)).toEqual({ project: "A", jobNumber: "7", address: "x", client: null, projectGuessed: false });
  });
});
