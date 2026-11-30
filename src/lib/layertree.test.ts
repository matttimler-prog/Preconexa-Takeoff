import { describe, expect, it } from "vitest";
import { deleteLayer, ensureLayer, layerDepth, layerDescendants, layerItems, layerPath, layerTree, layerVisible, nextSeq, type Measurement, type Takeoff } from "./takeoff";

const m = (id: string, layerId: string, page: number, seq?: number, x = 0, y = 0): Measurement => ({ id, layerId, kind: "count", page, label: id, pts: [{ x, y }], seq });
const base = (): Takeoff => ({ layers: [{ id: "a", name: "Lighting", color: "#f00", visible: true }, { id: "b", name: "LF", color: "#0f0", visible: true, parentId: "a" }, { id: "c", name: "LF1", color: "#00f", visible: true, parentId: "b" }, { id: "d", name: "Power", color: "#000", visible: true }], measurements: [m("1", "c", 2, 2), m("2", "c", 1, 1), m("3", "b", 1, 5), m("4", "d", 1)], feetPerUnit: {} });

describe("nested layers", () => {
  it("knows depth, path and contents", () => {
    const t = base();
    expect(layerDepth(t, "c")).toBe(2);
    expect(layerPath(t, "c")).toBe("Lighting > LF > LF1");
    expect(layerDescendants(t, "a").sort()).toEqual(["b", "c"]);
    expect(layerItems(t, "a").map((x) => x.id)).toEqual(["2", "3", "1"]);
  });
  it("hides everything inside a hidden layer", () => {
    const t = base(); t.layers[0]!.visible = false;
    expect(layerVisible(t, "c")).toBe(false); expect(layerVisible(t, "d")).toBe(true);
  });
  it("deleting a layer deletes what is inside it", () => {
    const t = deleteLayer(base(), "b");
    expect(t.layers.map((l) => l.id)).toEqual(["a", "d"]); expect(t.measurements.map((x) => x.id)).toEqual(["4"]);
  });
  it("lists the tree and honours collapsed", () => {
    const t = base();
    expect(layerTree(t).map((r) => `${r.depth}${r.layer.id}`)).toEqual(["0a", "1b", "2c", "0d"]);
    t.layers[1]!.collapsed = true;
    expect(layerTree(t).map((r) => r.layer.id)).toEqual(["a", "b", "d"]);
    expect(layerTree(t, true)).toHaveLength(4);
  });
  it("goes twelve levels deep and numbering continues", () => {
    let t: Takeoff = { layers: [], measurements: [], feetPerUnit: {} }, parent: string | undefined;
    for (let i = 0; i < 12; i++) { const r = ensureLayer(t, `L${i}`, "#000", parent); t = r.takeoff; parent = r.layerId; }
    expect(layerDepth(t, parent!)).toBe(11); expect(layerPath(t, parent!).split(" > ")).toHaveLength(12);
    expect(nextSeq(base(), "c")).toBe(3); expect(nextSeq(base(), "d")).toBe(1);
  });
  it("same name under different parents is two layers", () => {
    let t = base(); const r1 = ensureLayer(t, "X", "#000", "a"); t = r1.takeoff; const r2 = ensureLayer(t, "X", "#000", "d"); expect(r2.layerId).not.toBe(r1.layerId);
  });
});
