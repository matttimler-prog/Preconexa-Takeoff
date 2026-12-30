import { describe as d, expect, it } from "vitest";
import { strutFromText } from "./struttext";
import { strutFromDrawing } from "./strutdraw";
import { strutDrawing, strutPlot } from "./strutsheet";
import { writeDwg } from "./cad/dwg";
import { writeDxf } from "./cad/dxf";
import { newAssembly } from "./strut";
const go = (s: string) => { const r = strutFromText(s, "a", "S1"); if ("error" in r) throw new Error(`${s}: ${r.error}`); return r; }, pipes = (s: string) => go(s).a.tiers.map((t) => t.map((p) => `${p.qty}x${p.size} ${p.type}`).join("+")).join(" / ");
d("typed strut", () => {
  it("reads conduits however they are written", () => {
    expect(pipes('trapeze for four 2" EMT and two 1", 24" drop, every 8 ft')).toBe("4x2 EMT+2x1 EMT"); expect(pipes("trapeze 4 2 inch emt")).toBe("4x2 EMT"); expect(pipes("trapeze (3) 1 1/2\" rigid (2) 3/4\" rigid")).toBe("3x1-1/2 RMC+2x3/4 RMC");
    expect(pipes("wall rack for six 3/4 EMT")).toBe("6x3/4 EMT"); expect(pipes("hanger with 2-4\" pvc")).toBe("2x4 PVC"); expect(pipes('two tier trapeze with 4 2" emt')).toBe("4x2 EMT / 4x2 EMT"); expect(pipes('trapeze 3 3" emt over 6 1" emt')).toBe("3x3 EMT / 6x1 EMT"); expect(pipes("unistrut hanger for 5 3/4 inch conduits and 1 2-1/2 inch conduit")).toBe("5x3/4 EMT+1x2-1/2 EMT");
  });
  it("reads sizes and hardware", () => {
    const a = go('trapeze for four 2" EMT, 24" drop, every 8 ft, 1/2" rod, into concrete, 2" between pipes').a; expect([a.kind, a.heightIn, a.spacingFt, a.rod, a.anchor, a.gapIn]).toEqual(["trapeze", 24, 8, "1/2", "concrete", 2]);
    const b = go("trapeze with 3 1\" emt dropped down 3 ft spaced 10 feet apart from beam clamps").a; expect([b.heightIn, b.spacingFt, b.anchor, b.tiers[0]!.length]).toEqual([36, 10, "beam", 1]);
    const f = go("Rack 48 wide, 72 tall, 4 rails").a; expect([f.kind, f.widthIn, f.heightIn, f.rails]).toEqual(["frame", 48, 72, 4]); expect(go("strut rack 6' tall by 4' wide with five rails").a).toMatchObject({ widthIn: 48, heightIn: 72, rails: 5 }); expect(go("stand 4 ft by 6 ft").a).toMatchObject({ kind: "frame", widthIn: 48, heightIn: 72 });
    expect(go('floor stand for three 3" rigid, 18" tall').a).toMatchObject({ kind: "floor", heightIn: 18 });
  });
  it("builds stands around gear", () => {
    const a = go("Stand for two 60 amp disconnects and a panel, braced").a; expect(a.build!.boxes.map((b) => b.name)).toEqual(["60 A disconnect", "60 A disconnect", "Panelboard"]); expect(a.build!.braces).toBe(true); expect(a.build!.posts.length).toBeGreaterThan(1); expect(a.build!.rails.length).toBeGreaterThan(1);
    const w = go("wall rack for 24x36x12 box 80 lb and a 100A disconnect").a.build!; expect(w.base).toBe("wall"); expect(w.boxes.map((b) => [b.w, b.h, b.lb])).toEqual(expect.arrayContaining([[24, 36, 80], [12, 23, 35]])); expect(go("one post stand for a 30A disconnect").a.build!.posts.length).toBe(1); expect(go("roof stand for a 60 amp disconnect").a.build!.base).toBe("roof"); expect(go("200 amp panel stand floor to deck 12 ft floor to deck").a.build).toMatchObject({ base: "deck", clearIn: 144 });
  });
  it("says so when there is nothing to build", () => { for (const s of ["", "hello there", "strut", "how are you"]) expect("error" in strutFromText(s, "a", "S1")).toBe(true); expect(go('trapeze for four 2" conduits').assumed.join()).toMatch(/EMT/); });
  it("never makes numbers out of range", () => { for (const s of ["trapeze 9999 2\" emt 99999 ft drop every 0 ft", "rack 0 wide 0 tall 99 rails", "stand for 500 panels"]) { const r = strutFromText(s, "a", "x"); if ("error" in r) continue; expect(r.a.heightIn).toBeLessThanOrEqual(480); expect(r.a.spacingFt).toBeGreaterThanOrEqual(1); expect(r.a.rails).toBeLessThanOrEqual(12); expect(r.a.build?.boxes.length ?? 0).toBeLessThanOrEqual(12); } });
});
d("drawn strut", () => {
  const wob = (a: [number, number], b: [number, number]) => Array.from({ length: 21 }, (_, i) => ({ x: a[0] + ((b[0] - a[0]) * i) / 20 + Math.sin(i * 1.7) * 0.4, y: a[1] + ((b[1] - a[1]) * i) / 20 + Math.cos(i * 1.3) * 0.4 }));
  it("turns shaky lines into posts and rails that meet", () => {
    const r = strutFromDrawing([{ pts: wob([100, 50], [101, 121]) }, { pts: wob([148, 51], [147, 120]) }, { pts: wob([101, 118], [146, 119]) }, { pts: wob([99, 90], [150, 91]) }])!;
    expect([r.posts, r.rails, r.boxes]).toEqual([2, 2, 0]); expect(r.build.posts.every((p) => p.y === 0 && p.len > 66 && p.len < 74)).toBe(true); for (const k of r.build.rails) expect(r.build.posts.filter((p) => p.x > k.x && p.x < k.x + k.len).length).toBe(2);
  });
  it("reads a box, a thin rectangle and an L in one stroke", () => { const sq = (x: number, y: number, w: number, h: number) => ({ closed: true, pts: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }] }); const r = strutFromDrawing([sq(0, 0, 1.6, 60), sq(46, 0, 1.6, 60), sq(0, 50, 48, 1.6), sq(12, 30, 20, 24)])!; expect([r.posts, r.rails, r.boxes]).toEqual([2, 1, 1]); const l = strutFromDrawing([{ pts: [{ x: 0, y: 60 }, { x: 0, y: 0 }, { x: 40, y: 0 }] }])!; expect([l.posts, l.rails]).toEqual([1, 1]); });
  it("has a wall rack when nothing stands, and nothing when nothing is drawn", () => { expect(strutFromDrawing([{ pts: [{ x: 0, y: 0 }, { x: 40, y: 0 }] }])!.build.base).toBe("wall"); expect(strutFromDrawing([])).toBeNull(); expect(strutFromDrawing([{ pts: [{ x: 0, y: 0 }, { x: 2, y: 0 }] }])).toBeNull(); });
});
d("strut sheet", () => {
  it("draws every assembly once and saves to CAD and PDF", async () => {
    const l = [go('trapeze for four 2" EMT').a, go("stand for a panel").a, newAssembly("f", "S3", "frame"), newAssembly("w", "S4", "wall")], dr = strutDrawing(l), fmt = (n: number) => `${n}"`; expect(dr.ents.filter((e) => e.t === "table").length).toBe(4); expect(writeDxf(dr, fmt)).toContain("E-STRUT"); expect(writeDwg(dr, fmt).length).toBeGreaterThan(5000);
    const p = await strutPlot(l, { title: "Strut", fmt, head: null }); expect(p.fpi).toBeGreaterThan(0); expect(String.fromCharCode(...p.bytes.slice(0, 4))).toBe("%PDF");
  });
});
