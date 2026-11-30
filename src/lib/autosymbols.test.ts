import { describe, expect, it } from "vitest";
import { parseLegend, isCountable, shortName } from "./legendsyms";
import { parseCircuitLabel, attachLabels, panelSpots, circuitSummary } from "./devlabels";
import { proposeRuns, chain } from "./autopipe";
import { parseSpecs, applySpecToLabel } from "./specs";
import type { TBox } from "./textboxes";

const tb = (str: string, x: number, y: number, w = str.length * 4, h = 8): TBox => ({ str, x, y, w, h });

describe("legend", () => {
  const boxes = [
    tb("SYMBOL", 60, 10), tb("DESCRIPTION", 200, 10),
    tb("DUPLEX RECEPTACLE", 130, 40), tb("UNLESS SPECIFIED OTHERWISE", 130, 49),
    tb("2X4 LUMINAIRE - SEE SCHEDULE", 130, 80),
    tb("CABLE TRAY", 130, 120), tb("400AF/350AT", 100, 82),
    tb("SYMBOL", 560, 10), tb("DESCRIPTION", 700, 10), tb("EXIT LIGHT", 630, 40),
  ];
  const es = parseLegend(boxes);
  it("splits rows by gaps and joins wrapped lines", () => {
    expect(es.map((e) => e.desc)).toEqual(["DUPLEX RECEPTACLE UNLESS SPECIFIED OTHERWISE", "2X4 LUMINAIRE - SEE SCHEDULE", "CABLE TRAY", "EXIT LIGHT"]);
  });
  it("puts the symbol area left of the words, ratings excluded from the words", () => {
    expect(es[0]!.symbol.x + es[0]!.symbol.w).toBeLessThanOrEqual(130);
    expect(es[1]!.desc).not.toMatch(/400AF/);
  });
  it("picks countable rows", () => {
    expect(es.map((e) => isCountable(e.desc))).toEqual([true, true, false, true]);
    expect(shortName("2X4 LUMINAIRE - SEE SCHEDULE")).toBe("2x4 luminaire");
  });
  it("returns nothing without legend headings", () => { expect(parseLegend([tb("NOTES", 1, 1)])).toEqual([]); });
});

describe("device labels", () => {
  it("parses panel and circuits", () => {
    expect(parseCircuitLabel("LP-1/12")).toEqual({ panel: "LP-1", circuits: [12] });
    expect(parseCircuitLabel("A 12,14")).toEqual({ panel: "A", circuits: [12, 14] });
    expect(parseCircuitLabel("LP-30")).toEqual({ panel: "LP-30", circuits: [] });
    expect(parseCircuitLabel("PLAN NOTE REFERENCE")).toBeNull();
  });
  it("attaches the nearest label and summarizes", () => {
    const boxes = [tb("LP-1/3", 100, 100, 20), tb("LP-1/3", 300, 100, 20), tb("LP-2/5", 500, 100, 20)];
    const ds = attachLabels([{ x: 110, y: 112 }, { x: 305, y: 110 }, { x: 900, y: 900 }], boxes);
    expect(ds.map((d) => d.label?.panel ?? null)).toEqual(["LP-1", "LP-1", null]);
    expect(circuitSummary(ds)).toEqual({ rows: [{ panel: "LP-1", circuit: 3, devices: 2 }], unlabeled: 1 });
    expect(panelSpots([tb("LP-1", 10, 10, 20)], ["LP-1"]).get("LP-1")).toEqual([{ x: 20, y: 14 }]);
  });
});

describe("auto pipe", () => {
  it("chains nearest-first and routes in right angles", () => {
    expect(chain({ x: 0, y: 0 }, [{ x: 100, y: 0 }, { x: 10, y: 0 }])).toEqual([{ x: 10, y: 0 }, { x: 100, y: 0 }]);
    const panels = new Map([["LP-1", [{ x: 0, y: 0 }]]]);
    const { runs, noPanel } = proposeRuns([{ panel: "LP-1", circuit: 3, devices: [{ x: 10, y: 10 }, { x: 30, y: 10 }] }, { panel: "ZZ", circuit: 1, devices: [{ x: 1, y: 1 }] }], panels);
    expect(noPanel).toEqual(["ZZ"]);
    expect(runs).toHaveLength(1);
    expect(runs[0]!.length).toBeCloseTo(10 + 10 + 20, 5);
    for (let i = 1; i < runs[0]!.pts.length; i++) { const a = runs[0]!.pts[i - 1]!, b = runs[0]!.pts[i]!; expect(a.x === b.x || a.y === b.y).toBe(true); }
  });
});

describe("spec book", () => {
  const txt = "Conduit shall be EMT for indoor concealed locations. Rigid PVC conduit shall be used for underground runs. The minimum conduit size shall be 3/4 inch. Support conduit at intervals not exceeding 8 feet. Minimum conductor size shall be #12 AWG.";
  const r = parseSpecs(txt);
  it("reads the rules and keeps their source", () => {
    expect(r.minConduitIn).toBe(0.75); expect(r.strapFt).toBe(8); expect(r.minWire).toBe("#12");
    expect(r.types).toEqual(expect.arrayContaining([{ where: "indoor", type: "EMT" }, { where: "underground", type: "PVC" }]));
    expect(r.rules.every((x) => x.source.length > 0)).toBe(true);
  });
  it("applies minimum size and type", () => {
    expect(applySpecToLabel('1/2" EMT', r)).toBe('3/4" EMT');
    expect(applySpecToLabel("1", r, "underground")).toBe('1" PVC');
  });
});
