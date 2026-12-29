import { describe, expect, it } from "vitest";
import { findVecSymbol, polyCircles, settleOverlaps, symbolFromCell, type Geo } from "./legendvec";
import { legendAreas, parseLegend, parseTitledLegend } from "./legendsyms";
import type { TBox } from "./textboxes";

type S = [number, number, number, number];
const b = (str: string, x: number, y: number, w = str.length * 5, h = 9.7): TBox => ({ str, x, y, w, h });
/** a duplex: a circle with two short lines through it, turned by `a` */
const duplex = (g: Geo, x: number, y: number, a = 0, quad = false) => {
  g.circles.push({ x, y, r: 4.5 });
  const c = Math.cos(a), s = Math.sin(a), P = (u: number, v: number) => [x + c * u - s * v, y + s * u + c * v] as const;
  const line = (u0: number, v0: number, u1: number, v1: number) => { const p = P(u0, v0), q = P(u1, v1); g.segs.push([p[0], p[1], q[0], q[1]] as S); };
  line(-4, -1.6, 8, -1.6); line(-4, 1.6, 8, 1.6);
  if (quad) { line(-1.6, -8, -1.6, 4); line(1.6, -8, 1.6, 4); }
};

describe("parseTitledLegend", () => {
  it("reads a legend with a title and no column headings, one row per symbol", () => {
    const boxes = [b("POWER & DATA LEGEND", 169, 1309, 116), b("NEW DUPLEX OUTLET", 223, 1331), b("NEW QUADPLEX OUTLET", 223, 1354), b("NEW MUD RING, PULL STRING, &", 223, 1377), b("CONDUIT FOR LOW VOLTAGE", 223, 1388),
      b("NEW 3", 223, 1411, 30), b("-", 252, 1411, 3), b("WAY SWITCH", 255, 1411, 59), b("3", 176, 1412, 5), b("1", 489, 1411, 5), b("FLOOR POWER TO THE ISLAND", 514, 1411)];
    const es = parseLegend(boxes);
    expect(es.map((e) => e.desc)).toEqual(["NEW DUPLEX OUTLET", "NEW QUADPLEX OUTLET", "NEW MUD RING, PULL STRING, & CONDUIT FOR LOW VOLTAGE", "NEW 3-WAY SWITCH"]);
    expect(es[0]!.symbol.x + es[0]!.symbol.w).toBeLessThan(223);
    const [a] = legendAreas(es, boxes);
    expect(a!.x + a!.w).toBeLessThan(489); // keynotes beside the legend are not part of it
    expect(parseTitledLegend([b("LEGEND", 10, 10)])).toEqual([]);
  });
});

describe("findVecSymbol", () => {
  it("finds a legend symbol at any angle and gives a shared spot to the symbol that explains more of it", () => {
    const g: Geo = { segs: [], circles: [] };
    duplex(g, 20, 20); duplex(g, 40, 70, 0, true); // the legend: duplex, quadplex
    duplex(g, 300, 300); duplex(g, 400, 320, Math.PI / 2); duplex(g, 500, 340, 0.6); duplex(g, 600, 300, 0, true);
    g.circles.push({ x: 700, y: 300, r: 4.5 }); // a bare circle is not a duplex
    g.segs.push([0, 0, 0, 120] as S); // the legend's table rule
    const dup = symbolFromCell({ x: 5, y: 5, w: 30, h: 30 }, g, [])!, quad = symbolFromCell({ x: 5, y: 50, w: 50, h: 40 }, g, [])!;
    expect(dup.anchor.k).toBe("circ");
    const skip = [{ x: 0, y: 0, w: 80, h: 100 }];
    const hits = new Map([["dup", findVecSymbol(dup, g, [], { skip })], ["quad", findVecSymbol(quad, g, [], { skip })]]);
    expect(hits.get("dup")!.length).toBe(4); // the quadplex holds a duplex too
    const s = settleOverlaps(hits, new Map([["dup", dup.size], ["quad", quad.size]]));
    expect(s.get("dup")!.map((h) => Math.round(h.x / 10) * 10).sort()).toEqual([300, 400, 500]);
    expect(s.get("quad")!.map((h) => Math.round(h.x / 10) * 10)).toEqual([600]);
  });
  it("needs the symbol's letters beside it", () => {
    const g: Geo = { segs: [], circles: [] };
    duplex(g, 20, 20); duplex(g, 300, 300); duplex(g, 400, 300);
    const texts = [b("D", 28, 16, 5, 7), b("D", 308, 296, 5, 7)];
    const ded = symbolFromCell({ x: 5, y: 5, w: 40, h: 30 }, g, texts)!;
    const hs = findVecSymbol(ded, g, texts, { skip: [{ x: 0, y: 0, w: 50, h: 50 }] });
    expect(hs.map((h) => Math.round(h.x / 10) * 10)).toEqual([300]);
  });
});

describe("legend tables stacked in one column", () => {
  it("stops at the next table and leaves out a SUBSCRIPTS column", () => {
    const boxes = [
      b("SYMBOL", 100, 100, 30, 8), b("DESCRIPTION", 150, 100, 50, 8), b("SUBSCRIPTS", 300, 100, 50, 8),
      b("MOTOR", 150, 120, 30, 8), b("TRANSFORMER", 150, 150, 55, 8),
      b("RECEPTACLES", 200, 177, 80, 15),
      b("SYMBOL", 100, 200, 30, 8), b("DESCRIPTION", 150, 200, 50, 8), b("SUBSCRIPTS", 300, 200, 50, 8),
      b("DUPLEX", 150, 220, 30, 8), b("RECEPTACLE", 150, 229, 50, 8), b("GFI", 300, 222, 15, 6), b("= GROUND FAULT", 320, 222, 60, 6), b("WP", 300, 229, 10, 6), b("= WEATHER", 320, 229, 40, 6),
      b("DOUBLE DUPLEX", 150, 250, 60, 8), b("RECEPTACLE", 150, 259, 50, 8),
    ];
    expect(parseLegend(boxes).map((e) => e.desc)).toEqual(["MOTOR", "TRANSFORMER", "DUPLEX RECEPTACLE", "DOUBLE DUPLEX RECEPTACLE"]);
  });
});

describe("polygon circles and drawing size", () => {
  const ring = (g: Geo, x: number, y: number, r: number, n: number) => { for (let i = 0; i < n; i++) { const a = (2 * Math.PI * i) / n, b2 = (2 * Math.PI * (i + 1)) / n; g.segs.push([x + r * Math.cos(a), y + r * Math.sin(a), x + r * Math.cos(b2), y + r * Math.sin(b2)] as S); } };
  it("reads a ring of short lines as a circle", () => {
    const g: Geo = { segs: [], circles: [] }; ring(g, 50, 50, 5, 12); g.segs.push([0, 0, 30, 0] as S);
    const cs = polyCircles(g.segs); expect(cs).toHaveLength(1); expect(cs[0]!.r).toBeCloseTo(4.9, 0);
  });
  it("finds a symbol drawn smaller on the plan than on the legend, with a different number of sides", () => {
    const g: Geo = { segs: [], circles: [] };
    const jbox = (x: number, y: number, r: number, n: number) => { ring(g, x, y, r, n); };
    jbox(20, 20, 6, 13); // legend
    jbox(300, 300, 4.5, 12); jbox(400, 300, 4.5, 12); jbox(500, 300, 6.5, 12);
    const texts = [b("J", 18, 16, 4, 7), b("J", 298, 297, 3, 5.3), b("J", 398, 297, 3, 5.3)];
    const sym = symbolFromCell({ x: 5, y: 5, w: 30, h: 30 }, g, texts)!;
    expect(sym.anchor.k).toBe("circ");
    const hs = findVecSymbol(sym, g, texts, { skip: [{ x: 0, y: 0, w: 50, h: 50 }] });
    expect(hs.map((h) => Math.round(h.x / 10) * 10).sort()).toEqual([300, 400]); // the third has no J
  });
});

describe("a switch letter with a number beside it", () => {
  it("is not also counted as the plain switch", () => {
    const h = (x: number, weight: number) => ({ x, y: 0, score: 1, weight });
    const out = settleOverlaps(new Map([["S", [h(0, 6), h(100, 6)]], ["S3", [h(8.7, 24)]]]), new Map([["S", 2], ["S3", 11.7]]));
    expect(out.get("S")!.map((q) => q.x)).toEqual([100]); expect(out.get("S3")).toHaveLength(1);
  });
});
