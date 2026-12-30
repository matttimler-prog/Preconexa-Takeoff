import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { boxOf, cleanDrawing, dimParts, dimText, shapes, newDrawing, xform, extents, type Arc, type Drawing, type Ent, type Line, type PLine } from "./model";
import { crossings, distTo, extend, fillet, offset, pick, pickBox, snapAt, trim } from "./edit";
import { DxfError, readDxf, writeDxf } from "./dxf";
import { explodeIns } from "./edit2";
import { fitsAt, plotPdf } from "./pdf";
import { findCommand, parseLen, parsePoint } from "./input";
import { fmtInches } from "../sketch/feetinches";
import { SHEETS } from "../sketch/pdf";

let n = 0; const L = "0", id = () => `t${n++}`;
const line = (x1: number, y1: number, x2: number, y2: number): Line => ({ id: id(), layer: L, t: "line", a: { x: x1, y: y1 }, b: { x: x2, y: y2 } });
const circle = (x: number, y: number, r: number): Ent => ({ id: id(), layer: L, t: "circle", c: { x, y }, r });
const pl = (pts: [number, number][], closed = false): PLine => ({ id: id(), layer: L, t: "pline", pts: pts.map(([x, y]) => ({ x, y })), closed });
const near = (a: { x: number; y: number }, x: number, y: number, d = 6) => { expect(a.x).toBeCloseTo(x, d); expect(a.y).toBeCloseTo(y, d); };

describe("crossings and trim", () => {
  it("finds line, circle and arc crossings", () => { expect(crossings(line(0, 0, 10, 0), [line(5, -5, 5, 5), circle(8, 0, 1), line(0, 1, 10, 1)])).toHaveLength(3); expect(crossings(circle(0, 0, 5), [circle(6, 0, 5)])).toHaveLength(2); });
  it("takes out the middle of a line, or an end", () => {
    const e = line(0, 0, 10, 0), k = [line(3, -1, 3, 1), line(7, -1, 7, 1)], m = trim(e, { x: 5, y: 0 }, k) as Line[]; expect(m).toHaveLength(2); near(m[0]!.b, 3, 0); near(m[1]!.a, 7, 0);
    const t = trim(e, { x: 9, y: 0 }, k) as Line[]; expect(t).toHaveLength(1); near(t[0]!.b, 7, 0); expect(trim(e, { x: 5, y: 0 }, [])).toBeNull();
  });
  it("turns a cut circle into an arc that keeps the other side", () => { const a = trim(circle(0, 0, 5), { x: 0, y: 5 }, [line(-9, 0, 9, 0)])![0] as Arc; expect([a.a0, a.a1]).toEqual([180, 0]); const b = trim(a, { x: -4, y: -3 }, [line(0, -9, 0, 9)])!; expect(b).toHaveLength(1); expect((b[0] as Arc).a0).toBeCloseTo(270, 5); });
  it("trims open and closed polylines", () => {
    const o = trim(pl([[0, 0], [10, 0], [10, 10]]), { x: 10, y: 0.5 }, [line(4, -1, 4, 1), line(9, 6, 11, 6)]) as PLine[]; expect(o).toHaveLength(2); near(o[0]!.pts[1]!, 4, 0); near(o[1]!.pts[0]!, 10, 6);
    const c = trim(pl([[0, 0], [10, 0], [10, 10], [0, 10]], true), { x: 5, y: 0 }, [line(2, -1, 2, 1), line(8, -1, 8, 1)]) as PLine[]; expect(c).toHaveLength(1); expect(c[0]!.closed).toBe(false); expect(c[0]!.pts).toHaveLength(6); near(c[0]!.pts[0]!, 8, 0); near(c[0]!.pts[5]!, 2, 0);
    const w = trim(pl([[0, 0], [10, 0], [10, 10], [0, 10]], true), { x: 0, y: 1 }, [line(2, -1, 2, 1), line(-1, 5, 1, 5)]) as PLine[]; near(w[0]!.pts[0]!, 2, 0); near(w[0]!.pts[w[0]!.pts.length - 1]!, 0, 5);
  });
});
describe("extend, offset and fillet", () => {
  it("extends the clicked end to the first thing it meets", () => { const e = extend(line(0, 0, 5, 0), { x: 5, y: 0 }, [line(9, -1, 9, 1), line(12, -1, 12, 1)]) as Line; near(e.b, 9, 0); expect(extend(line(0, 0, 5, 0), { x: 0, y: 0 }, [line(9, -1, 9, 1)])).toBeNull(); near((extend(line(0, 0, 5, 0), { x: 5, y: 0 }, [circle(10, 0, 2)]) as Line).b, 8, 0); near((extend(pl([[0, 5], [0, 0], [3, 0]]), { x: 3, y: 0 }, [line(7, -1, 7, 1)]) as PLine).pts[2]!, 7, 0); });
  it("offsets to the side clicked, with square corners", () => {
    near((offset(line(0, 0, 10, 0), 2, { x: 5, y: 3 }) as Line).a, 0, 2); near((offset(line(0, 0, 10, 0), 2, { x: 5, y: -3 }) as Line).a, 0, -2);
    const s = pl([[0, 0], [10, 0], [10, 10], [0, 10]], true), i = offset(s, 1, { x: 5, y: 5 }) as PLine, o = offset(s, 1, { x: 5, y: -5 }) as PLine; near(i.pts[0]!, 1, 1); near(i.pts[2]!, 9, 9); near(o.pts[0]!, -1, -1); expect(offset(s, 6, { x: 5, y: 5 })).toBeNull(); expect(offset(circle(0, 0, 3), 4, { x: 0, y: 0 })).toBeNull();
  });
  it("rounds a corner and squares one", () => {
    const f = fillet(line(0, 0, 10, 0), { x: 2, y: 0 }, line(10, 0, 10, 10), { x: 10, y: 8 }, 3)!; near(f.lines[0].b, 7, 0); near(f.lines[1].a, 10, 3); near(f.arc!.c, 7, 3); expect(f.arc!.a0).toBeCloseTo(270, 5); expect(f.arc!.a1).toBeCloseTo(0, 5);
    const z = fillet(line(0, 0, 8, 0), { x: 2, y: 0 }, line(10, 2, 10, 10), { x: 10, y: 8 }, 0)!; near(z.lines[0].b, 10, 0); near(z.lines[1].a, 10, 0); expect(fillet(line(0, 0, 9, 0), { x: 2, y: 0 }, line(0, 1, 9, 1), { x: 2, y: 1 }, 1)).toBeNull(); expect(fillet(line(0, 0, 10, 0), { x: 2, y: 0 }, line(10, 0, 10, 10), { x: 10, y: 8 }, 30)).toBeNull();
  });
});
describe("changes, picking and snaps", () => {
  it("moves, turns, scales and mirrors", () => {
    near((xform(line(1, 0, 2, 0), { k: "rotate", c: { x: 0, y: 0 }, deg: 90 }) as Line).b, 0, 2); near((xform(line(1, 1, 2, 1), { k: "scale", c: { x: 1, y: 1 }, f: 3 }) as Line).b, 4, 1); const a = xform({ id: "a", layer: L, t: "arc", c: { x: 5, y: 0 }, r: 1, a0: 0, a1: 90 } as Arc, { k: "mirror", a: { x: 0, y: 0 }, b: { x: 0, y: 1 } }); near(a.c, -5, 0); expect([a.a0, a.a1].map((v) => Math.round(v))).toEqual([90, 180]);
    const t = xform({ id: "t", layer: L, t: "text", at: { x: 1, y: 0 }, s: "AB", h: 1, rot: 0 } as Ent, { k: "mirror", a: { x: 0, y: 0 }, b: { x: 0, y: 1 } }); expect(t.t === "text" && Math.round(t.rot) % 360).toBe(0); expect(boxOf(t).x1).toBeCloseTo(-1, 5);
  });
  it("picks near a line and boxes both ways", () => { const a = line(0, 0, 10, 0), b = circle(20, 0, 3); expect(pick([a, b], { x: 5, y: 0.4 }, 0.5)).toBe(a); expect(pick([a, b], { x: 20, y: 0 }, 0.5)).toBeNull(); expect(distTo(b, { x: 25, y: 0 })).toBeCloseTo(2, 6); expect(pickBox([a, b], { x: 5, y: -5 }, { x: 30, y: 5 })).toEqual([b]); expect(pickBox([a, b], { x: 30, y: 5 }, { x: 5, y: -5 })).toEqual([a, b]); });
  it("snaps to ends, middles, crossings, centers and square points", () => {
    const e = [line(0, 0, 10, 0), line(5, -5, 5, 8), circle(20, 0, 3)]; expect(snapAt(e, { x: 0.2, y: 0.2 }, 0.6)).toMatchObject({ kind: "end", p: { x: 0, y: 0 } }); expect(snapAt(e, { x: 5.2, y: 0.1 }, 0.6)!.kind).toBe("cross"); expect(snapAt(e, { x: 20.1, y: 2.9 }, 0.5)!.kind).toBe("quad"); expect(snapAt([e[0]!], { x: 3.1, y: 0.1 }, 0.5, { x: 3, y: 9 })).toMatchObject({ kind: "perp", p: { x: 3, y: 0 } }); expect(snapAt(e, { x: 50, y: 50 }, 1)).toBeNull();
  });
  it("squares the end marks to the dimension line, and keeps lettering in proportion", () => {
    for (const [a, b, at, dir] of [[{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 0, y: 10 }, "h"], [{ x: 0, y: 0 }, { x: 0, y: 30 }, { x: 10, y: 0 }, "v"], [{ x: 0, y: 0 }, { x: 30, y: 40 }, { x: 0, y: 20 }, "al"]] as const) { const p = shapes({ id: "d", layer: "0", t: "dim", a, b, at, dir, h: 2 } as Ent, String).filter((s) => s.k === "path") as { pts: { x: number; y: number }[] }[], main = p[p.length - 1]!, mx = main.pts[1]!.x - main.pts[0]!.x, my = main.pts[1]!.y - main.pts[0]!.y; for (const s of p.slice(0, -1)) expect(Math.abs((s.pts[1]!.x - s.pts[0]!.x) * mx + (s.pts[1]!.y - s.pts[0]!.y) * my)).toBeLessThan(1e-6); }
    const small = [{ ...circle(0, 0, 2.5) }, { ...circle(5, -1, 1.75) }] as Ent[]; expect(dimText(small, { x: 2.5, y: 0 }, { x: 3.25, y: 0 }, 6)).toBeLessThan(0.5); expect(dimText([{ ...line(0, 0, 240, 0) }] as Ent[], { x: 0, y: 0 }, { x: 3, y: 0 }, 6)).toBe(6);
  });
  it("measures straight across, up, and along", () => { const d = { a: { x: 0, y: 0 }, b: { x: 30, y: 40 }, at: { x: 0, y: -10 } }; expect(dimParts({ ...d, dir: "h" }).value).toBe(30); expect(dimParts({ ...d, dir: "v" }).value).toBe(40); expect(dimParts({ ...d, dir: "al" }).value).toBe(50); });
});
describe("typed input", () => {
  it("knows the usual short names", () => { expect(findCommand("tr")?.tool).toBe("trim"); expect(findCommand("L ")?.tool).toBe("line"); expect(findCommand("zz")).toBeUndefined(); });
  it("reads lengths and points", () => {
    expect([`12'-6"`, "36", "6 1/2", "12.5'", "-24", "3/4", "0"].map(parseLen)).toEqual([150, 36, 6.5, 150, -24, 0.75, 0]); expect(parseLen("abc")).toBeNull();
    const last = { x: 10, y: 10 }; expect(parsePoint("@5,-2", last, null)).toEqual({ x: 15, y: 8 }); expect(parsePoint("1',2'", last, null)).toEqual({ x: 12, y: 24 }); near(parsePoint("@10<90", last, null)!, 10, 20); near(parsePoint("10'", last, { x: 50, y: 10 })!, 130, 10); expect(parsePoint("5", null, null)).toBeNull(); expect(parsePoint("@5,5", null, null)).toBeNull();
  });
});
const sample = (): Drawing => ({ ...newDrawing(), ents: [{ ...line(0, 0, 120, 0), layer: "A-WALL" }, { ...pl([[0, 0], [0, 96], [120, 96]]), layer: "A-WALL" }, { ...circle(60, 48, 6), layer: "E-LITE" }, { id: "a", layer: "E-LITE", t: "arc", c: { x: 30, y: 30 }, r: 10, a0: 270, a1: 45 }, { id: "s", layer: "E-POWR", t: "sym", name: "Duplex receptacle", spec: "circle/2/GFCI", at: { x: 20, y: 90 }, r: 4, rot: 90 }, { id: "x", layer: "E-ANNO", t: "text", at: { x: 5, y: 5 }, s: '3/4" EMT, 100% @ 90°', h: 6, rot: 0 }, { id: "d", layer: "E-ANNO", t: "dim", a: { x: 0, y: 0 }, b: { x: 120, y: 0 }, at: { x: 0, y: -18 }, dir: "h", h: 5 }] });
describe("DXF and plots", () => {
  it("comes back the same size and on the same layers", () => {
    const d = sample(), r = readDxf(writeDxf(d, fmtInches)), a = extents(d.ents)!, b = extents(r.drawing.ents)!; expect(r.skipped).toEqual({}); for (const k of ["x0", "y0", "x1"] as const) expect(Math.abs(a[k] - b[k])).toBeLessThan(3); expect(b.y1).toBeGreaterThanOrEqual(96);
    expect(r.drawing.ents.find((e) => e.t === "arc" && Math.abs(e.r - 10) < 1e-6)).toMatchObject({ a0: 270, a1: 45, layer: "E-LITE" }); expect(r.drawing.ents.some((e) => e.t === "text" && e.s === '3/4" EMT, 100% @ 90°')).toBe(true); expect(r.drawing.ents.some((e) => e.t === "text" && e.s === `10'-0"`)).toBe(true); expect(r.drawing.ents.flatMap((e) => (e.t === "ins" ? explodeIns(e, fmtInches) : [])).some((e) => e.layer === "E-POWR" && e.t === "circle" && Math.abs(e.r - 4) < 1e-6)).toBe(true);
  });
  const dxf = (ents: string, head = "", blocks = "") => `0\nSECTION\n2\nHEADER\n${head}0\nENDSEC\n0\nSECTION\n2\nBLOCKS\n${blocks}0\nENDSEC\n0\nSECTION\n2\nENTITIES\n${ents}0\nENDSEC\n0\nEOF\n`;
  it("reads blocks, turned, scaled, mirrored and in millimeters", () => {
    const b = "0\nBLOCK\n8\n0\n2\nB\n70\n0\n10\n1\n20\n0\n0\nLINE\n8\n0\n10\n1\n20\n0\n11\n3\n21\n0\n0\nARC\n8\n0\n10\n1\n20\n0\n40\n1\n50\n0\n51\n90\n0\nENDBLK\n", r = readDxf(dxf("0\nINSERT\n8\nP\n2\nB\n10\n25.4\n20\n0\n41\n25.4\n42\n25.4\n50\n90\n0\nINSERT\n8\nP\n2\nB\n10\n0\n20\n0\n41\n-25.4\n42\n25.4\n", "9\n$INSUNITS\n70\n4\n", b)), [l1, a1, , a2] = r.drawing.ents.flatMap((e) => (e.t === "ins" ? explodeIns(e, fmtInches) : [e]));
    expect(r.units).toBe("millimeters"); near((l1 as Line).a, 1, 0); near((l1 as Line).b, 1, 2); expect(a1).toMatchObject({ t: "arc", layer: "P" }); expect((a1 as Arc).a0).toBeCloseTo(90, 5); expect((a2 as Arc).a0).toBeCloseTo(90, 5); expect((a2 as Arc).a1).toBeCloseTo(180, 5);
  });
  it("reads bulged polylines and formatted text, and counts what it can't", () => {
    const r = readDxf(dxf("0\nLWPOLYLINE\n8\n0\n90\n2\n70\n0\n10\n0\n20\n0\n42\n1\n10\n10\n20\n0\n0\nMTEXT\n8\n0\n10\n0\n20\n0\n40\n2\n1\n{\\fArial|b0;PANEL}\\PLP-1\n0\nHATCH\n8\n0\n")); const p = r.drawing.ents[0] as PLine; expect(boxOf(p).y0).toBeCloseTo(-5, 1); expect(r.drawing.ents[1]).toMatchObject({ s: "PANEL\nLP-1" }); expect(r.skipped).toEqual({ hatch: 1 });
  });
  it("explains files it can't open", () => { expect(() => readDxf("AC1032garbage")).toThrow(/DWG/); expect(() => readDxf("hello\nworld")).toThrow(DxfError); });
  it("plots a scaled sheet", async () => { const s = SHEETS[0]!; expect(fitsAt(sample(), s, 4)).toBe(true); expect(fitsAt(sample(), s, 0.5)).toBe(false); const p = await PDFDocument.load(await plotPdf(sample(), { sheet: s, fpi: 4, mono: false, title: "Test “plan”", number: "E-1", scaleText: `1/4" = 1'-0"`, head: null }, fmtInches)); expect(p.getPage(0).getWidth()).toBe(792); });
  it("drops bad pieces from a saved drawing", () => { const c = cleanDrawing({ ...sample(), ents: [...sample().ents, { t: "line", layer: "0", a: { x: NaN, y: 0 }, b: { x: 1, y: 1 } }, { t: "zap", layer: "0" }, null] })!; expect(c.ents).toHaveLength(7); expect(cleanDrawing({})).toBeNull(); });
});
