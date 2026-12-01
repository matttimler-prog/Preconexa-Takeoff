import { describe, expect, it } from "vitest";
import { assignParallel, groupBySourceLoad, labelText, nextId, placeLabels, splitId } from "./idlabels";
import { compareLengths } from "./backtest";

describe("ID label rules", () => {
  it("formats single and parallel labels like the Block 3 sheet", () => {
    expect(labelText([{ id: "F1220", ft: 472.6 }])).toBe("F1220 - 473 ft");
    expect(labelText([{ id: "F1228 A", ft: 628 }, { id: "F1228 B", ft: 628.2 }])).toBe("F1228 A / B - 628 ft");
    expect(labelText([{ id: "F1228 A", ft: 628 }, { id: "F1228 B", ft: 640 }])).toBe("F1228 A - 628 ft  |  F1228 B - 640 ft");
    expect(splitId("F1228 A")).toEqual({ base: "F1228", suffix: "A" });
  });
  it("numbers new runs and suffixes parallels", () => {
    expect(nextId(["F1398", "F1399", "X5"])).toBe("F1400");
    expect(nextId([])).toBe("F1000");
    const ids = assignParallel([{ source: "A", load: "B" }, { source: "A", load: "B" }, { source: "C", load: "D" }], (i) => `F${1200 + i}`);
    expect(ids).toEqual(["F1200 A", "F1200 B", "F1202"]);
    expect(groupBySourceLoad([{ id: "1", ft: 1, source: "A", load: "B" }, { id: "2", ft: 1, source: "A", load: "B" }, { id: "3", ft: 1 }]).length).toBe(2);
  });
  it("places a label away from the run, touching it, clear of text and other labels", () => {
    const run = { text: "F1220 - 473 ft", pts: [{ x: 0, y: 0 }, { x: 400, y: 0 }] };
    const obstacle = { x0: 150, y0: 25, x1: 260, y1: 60 };
    const [a, b] = placeLabels([run, { ...run, text: "F1221 - 120 ft" }], [obstacle], { fontSize: 9.5 });
    expect(a).not.toBeNull();
    expect(a!.tip.y).toBe(0);
    expect(Math.abs(a!.end.y)).toBeGreaterThanOrEqual(30);
    const overlap = (p: any, q: any) => !(p.x1 < q.x0 || p.x0 > q.x1 || p.y1 < q.y0 || p.y0 > q.y1);
    expect(overlap(a!.box, obstacle)).toBe(false);
    expect(overlap(a!.box, b!.box)).toBe(false);
  });
});

describe("back-test", () => {
  const ref = [{ id: "F1220", ft: 473 }, { id: "F1214", ft: 3 }, { id: "F1398", ft: 317 }, { id: "F1399", ft: 343 }];
  it("scores auto lengths against hand measurements", () => {
    const r = compareLengths([{ id: "F1220", ft: 480 }, { id: "F1214", ft: 4 }, { id: "F1398", ft: 250 }, { id: "F9", ft: 5 }], ref);
    expect(r.matched).toBe(3);
    expect(r.missing).toEqual(["F1399"]);
    expect(r.extra).toEqual(["F9"]);
    expect(r.runs.find((x) => x.id === "F1220")!.pass).toBe(true);
    expect(r.runs.find((x) => x.id === "F1398")!.pass).toBe(false);
    expect(r.worst!.id).toBe("F1214");
  });
});
