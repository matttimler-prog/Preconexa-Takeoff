import { describe, expect, it } from "vitest";
import { breakerList, readPanelSchedules, splitWords } from "./panelsched";
import type { TBox } from "./textboxes";

const b = (str: string, x: number, y: number, w = 20): TBox => ({ str, x, y, w, h: 10 });

describe("splitWords", () => {
  it("places each word of a merged header cell by its characters", () => {
    const w = splitWords(b("Amps Poles Notes", 0, 0, 160));
    expect(w.map((x) => [x.str, Math.round(x.x)])).toEqual([["Amps", 0], ["Poles", 50], ["Notes", 110]]);
  });
});

describe("readPanelSchedules", () => {
  it("reads a one-line heading table with both circuit columns", () => {
    const boxes = [
      b("PANEL: D2", 100, 10, 60), b("VOLTS:", 100, 30, 30), b("208Y/120", 135, 30, 40),
      b("CKT", 100, 60), b("LOAD DESCRIPTION", 130, 60, 80), b("TRIP", 230, 60), b("POLE", 260, 60), b("A", 300, 60, 8), b("B", 320, 60, 8),
      b("POLE", 350, 60), b("TRIP", 380, 60), b("LOAD DESCRIPTION", 410, 60, 80), b("CKT", 510, 60),
      b("1", 105, 75, 6), b("FRYER", 130, 75, 30), b("50", 232, 75, 10), b("3", 265, 75, 6), b("3", 355, 75, 6), b("20", 382, 75, 10), b("SPARE", 410, 75, 30), b("2", 515, 75, 6),
      b("3", 105, 89, 6), b("SPACE", 130, 89, 30), b("1", 355, 89, 6), b("20", 382, 89, 10), b("LIGHTS", 410, 89, 30), b("4", 515, 89, 6),
    ];
    const [p] = readPanelSchedules(boxes);
    expect(p!.name).toBe("D2"); expect(p!.volts).toBe("208Y/120");
    expect(p!.circuits.map((c) => [c.ckt, c.trip, c.poles, c.desc])).toEqual([[1, 50, 3, "FRYER"], [2, 20, 3, "SPARE"], [3, null, 0, "SPACE"], [4, 20, 1, "LIGHTS"]]);
    expect(breakerList(p!)).toEqual([{ size: "20A 1P", count: 1 }, { size: "20A 3P", count: 1 }, { size: "50A 3P", count: 1 }]);
  });
  it("reads a two-line heading (Trip over Amps, merged Poles cell) and a title split from its name", () => {
    const boxes = [
      b("Lighting and Appliance Panelboard:", 100, 0, 200), b("MDP", 320, 0, 30), b("Bus Rating:", 400, 20, 50), b("800 A", 455, 20, 25),
      b("Trip", 260, 50), b("Trip", 560, 50),
      b("CKT", 100, 61), b("Circuit Description", 130, 61, 90), b("Amps Poles Notes", 256, 61, 80), b("A", 380, 61, 6),
      b("Notes Poles", 500, 61, 55), b("Amps", 558, 61, 25), b("Circuit Description", 600, 61, 90), b("CKT", 720, 61),
      b("1", 105, 76, 6), b("WASH BAY", 130, 76, 40), b("20", 262, 76, 10), b("1", 290, 76, 6), b("1", 540, 76, 6), b("125", 562, 76, 15), b("PANEL BP1", 600, 76, 40), b("2", 725, 76, 6),
    ];
    const [p] = readPanelSchedules(boxes);
    expect(p!.name).toBe("MDP"); expect(p!.mains).toBe("800 A");
    expect(p!.circuits.map((c) => [c.ckt, c.trip, c.poles, c.desc])).toEqual([[1, 20, 1, "WASH BAY"], [2, 125, 1, "PANEL BP1"]]);
  });
  it("reads circuit numbers in the middle, with poles on the first row of a breaker and its size on the last", () => {
    const r = (y: number, l: string, p: string, a: string, c1: string, c2: string, a2: string, p2: string, rl: string) =>
      [b(l, 130, y, 80), b(p, 350, y, 5), b(a, 372, y, 9), b(c1, 396, y, 5), b(c2, 419, y, 5), b(a2, 439, y, 9), b(p2, 464, y, 5), b(rl, 522, y, 60)].filter((x) => x.str);
    const boxes = [
      b("PANEL SCHEDULE", 140, 90, 150), b("TAG", 590, 90, 30), b("D", 668, 90, 12),
      ...["LOAD:130", "NOTES:254", "VA:315", "P:349", "A:372", "CCT:397", "A:439", "P:462", "VA:488", "LOAD:522", "NOTES:644"].map((t) => { const [s, x] = t.split(":"); return { ...b(s!, Number(x), 120, s === "CCT" ? 26 : 9), h: 13 }; }),
      ...r(139, "WALKIN COOLER CU", "2", "", "1", "2", "20", "1", "PANEL RECEPT."),
      ...r(150, "", "", "50", "3", "4", "20", "1", "EXIT SIGNS"),
      ...r(161, "RTU-1", "3", "", "5", "6", "", "2", "ICE MACHINE"),
      ...r(172, "(VERIFY SIZE)", "", "", "7", "8", "20", "", ""),
      ...r(183, "", "", "60", "9", "10", "20", "1", "SPARE"),
      b("VOLTAGE", 130, 210, 60), b("120/208 V", 270, 208, 60),
    ];
    const [p] = readPanelSchedules(boxes);
    expect(p!.name).toBe("D"); expect(p!.volts).toBe("120/208 V");
    expect(p!.circuits.map((c) => [c.ckt, c.trip, c.poles, c.desc])).toEqual([
      [1, 50, 2, "WALKIN COOLER CU"], [2, 20, 1, "PANEL RECEPT."], [4, 20, 1, "EXIT SIGNS"], [5, 60, 3, "RTU-1 (VERIFY SIZE)"], [6, 20, 2, "ICE MACHINE"], [10, 20, 1, "SPARE"],
    ]);
  });
  it("reads odd and even circuit columns side by side, trip and poles in one cell, a 2-pole cell centred across its rows, and a second section", () => {
    const head = (y: number) => [
      b("LOAD DESCRIPTION", 130, y, 100), b("TRIP POLE", 300, y, 50), b("CKT NO.", 400, y, 40), b("CKT NO.", 450, y, 40), b("TRIP POLE", 540, y, 50), b("LOAD DESCRIPTION", 700, y, 100),
    ];
    const row = (y: number, n: number, l?: [string, string], r?: [string, string]) => [
      b(String(n), 415, y, 6), b(String(n + 1), 465, y, 6),
      ...(l ? [b(l[0], 100, y, 80), b(l[1], 300, y, 50)] : []), ...(r ? [b(r[1], 540, y, 50), b(r[0], 740, y, 60)] : []),
    ];
    const boxes = [
      b("SERVICE: 3 PHASE,4-WIRE", 100, 0, 120), b("VOLTAGE:208Y/120", 100, 12, 100), b("PANEL 'HPA & HLA'", 420, 20, 90),
      ...head(40),
      b("SECTION-1 'HPA'", 420, 52, 80),
      ...row(65, 1, ["CORRIDOR RCPT", "20/1P"], ["LOBBY RCPT", "20/1P(GFCI)"]),
      ...row(80, 3, undefined, ["SPACE", ""]).filter((x) => x.str !== ""),
      b("J-BOX FOR SIGN", 100, 87, 80), b("20/2P", 300, 87, 50),
      ...row(95, 5),
      b("SECTION-2 'HLA'", 420, 110, 80),
      ...row(125, 1, ["CORRIDOR LTG", "20/1P"], ["STAIR LTG", "20/1P"]),
      b("SUBTOTAL VA", 100, 140, 70), b("52", 415, 155, 10),
    ];
    const ps = readPanelSchedules(boxes);
    expect(ps.map((p) => p.name)).toEqual(["HPA", "HLA"]);
    expect(ps[0]!.circuits.map((c) => [c.ckt, c.trip, c.poles, c.desc])).toEqual([
      [1, 20, 1, "CORRIDOR RCPT"], [2, 20, 1, "LOBBY RCPT"], [3, 20, 2, "J-BOX FOR SIGN"], [4, null, 0, "SPACE"], [6, null, 0, ""],
    ]);
    expect(ps[1]!.circuits.map((c) => [c.ckt, c.trip, c.desc])).toEqual([[1, 20, "CORRIDOR LTG"], [2, 20, "STAIR LTG"]]);
    expect(ps[0]!.volts).toBe("208Y/120");
  });
});
