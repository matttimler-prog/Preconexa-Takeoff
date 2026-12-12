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
  it("reads a bracketed set count, P/N/G marks, a trailing material and a conduit with no IN", () => {
    const f = parseFeeder(`7(3#750+1#750N)4"C AL`)!;
    expect([f.sets, f.conduit, f.wires.map((w) => [w.count, w.size, w.material, w.ground])]).toEqual([7, "4", [[3, "750", "AL", false], [1, "750", "AL", false]]]);
    const g = parseFeeder(`(3#1/0P+1#6G)CU 2 1/2"C`)!;
    expect([g.sets, g.conduit, g.wires.map((w) => [w.count, w.size, w.material, w.ground])]).toEqual([1, "2-1/2", [[3, "1/0", "CU", false], [1, "6", "CU", true]]]);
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
  it("leaves out a feeder schedule's stacked conductor column and its key notes", () => {
    const boxes = [b("3 # 1", 100, 10), b("3 # 1/0", 100, 20), b("3 # 2/0", 100, 30), b("3 # 3/0", 100, 40),
      b("150NG = INDICATES 1 SET OF 4# 3/0 + 1# 4 GROUND CONDUCTOR PER SET.", 300, 60, 200), b(`7(3#750+1#750N)4"C AL`, 500, 100, 80)];
    expect(readOneLine(boxes).feeders.map((f) => f.sets)).toEqual([7]);
  });
});
