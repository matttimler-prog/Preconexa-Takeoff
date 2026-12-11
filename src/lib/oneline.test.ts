import { describe, expect, it } from "vitest";
import { feederText, parseFeeder, perFoot, readOneLine } from "./oneline";
import type { TBox } from "./textboxes";

describe("parseFeeder", () => {
  it("reads parallel sets, aluminium and the conduit", () => {
    const f = parseFeeder(`4 SETS EACH CONSISTING OF 4#500 AL 'XHHW' IN 3-1/2" CONDUIT.`)!;
    expect(f.sets).toBe(4); expect(f.conduit).toBe("3-1/2");
    expect(f.wires).toEqual([{ count: 4, size: "500", material: "AL", ground: false }]);
    expect(perFoot(f)).toEqual([{ item: "#500 AL", ft: 16 }, { item: '3-1/2" conduit', ft: 4 }]);
  });
  it("reads phase conductors and the ground", () => {
    const f = parseFeeder(`2 SETS: 3#1/0, 1#3 GND IN 2" C.`)!;
    expect(feederText(f)).toBe('2 sets of 3 #1/0 + 1 #3 ground in 2" conduit');
    expect(parseFeeder(`3#3/0 & 1#6 GND IN 2" C.`)!.wires.map((w) => [w.count, w.size, w.ground])).toEqual([[3, "3/0", false], [1, "6", true]]);
  });
  it("is null for text with no conductors", () => { expect(parseFeeder("CONNECT ISOLATED GROUND TO GROUND BAR.")).toBeNull(); });
});

describe("readOneLine", () => {
  const b = (str: string, x: number, y: number, w = 30): TBox => ({ str, x, y, w, h: 8 });
  it("pairs each breaker with the feeder on its row and the load to its right", () => {
    const boxes = [
      b("200A/3P", 400, 1020), b(`3#3/0 & 1#6 GND IN 2" C.`, 652, 1019, 97), b("RTU-1", 881, 1034, 20), b("(58.0 KVA)", 880, 1044, 39),
      b("225A/3P", 399, 694), b("FACTORY WIRED", 538, 696, 62), b("PANELBOARD `L1'", 878, 714, 66), b("(31.1 KVA)", 878, 723, 39),
      b("SPACE FOR 225A/3P", 528, 1219, 76),
    ];
    const r = readOneLine(boxes).rows;
    expect(r.map((x) => [x.breaker, x.load, x.kva, x.factoryWired, x.feeder?.wires.length ?? 0])).toEqual([
      ["225A/3P", "PANELBOARD L1", 31.1, true, 0],
      ["200A/3P", "RTU-1", 58, false, 2],
    ]);
  });
});
