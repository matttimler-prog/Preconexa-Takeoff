import { describe, expect, it } from "vitest";
import { addSet, addTool, defaultChest, exportChest, importChest, removeSet, removeTool, updateTool } from "./toolchest";
describe("tool chest", () => {
  it("default chest has electrical sets and an empty My Symbols set", () => {
    const c = defaultChest();
    expect(c.sets.some((s) => s.name === "Most used" && s.tools.length > 5)).toBe(true);
    expect(c.sets.some((s) => s.name === "Receptacles" && s.tools.length > 10)).toBe(true);
    expect(c.sets.find((s) => s.name === "My Symbols")?.tools).toEqual([]);
  });
  it("add / update / remove tool and set", () => {
    let c = defaultChest(); const mine = c.sets.find((s) => s.name === "My Symbols")!;
    c = addTool(c, mine.id, { name: "Exit sign", kind: "count", color: "#ff0000", lineWidth: 2, label: "Exit sign", symbol: { shape: "triangle", text: "X", size: 14 } });
    const t = c.sets.find((s) => s.id === mine.id)!.tools[0]; expect(t.name).toBe("Exit sign");
    c = updateTool(c, mine.id, t.id, { color: "#00ff00", id: "hack" });
    expect(c.sets.find((s) => s.id === mine.id)!.tools[0]).toMatchObject({ color: "#00ff00", id: t.id });
    c = removeTool(c, mine.id, t.id); expect(c.sets.find((s) => s.id === mine.id)!.tools.length).toBe(0);
    c = addSet(c, "Fire alarm"); expect(c.sets.at(-1)!.name).toBe("Fire alarm");
    c = removeSet(c, c.sets.at(-1)!.id); expect(c.sets.some((s) => s.name === "Fire alarm")).toBe(false);
  });
  it("export then import round-trips with fresh ids", () => {
    const a = defaultChest(); const r = importChest(exportChest(a), { version: 1, sets: [] });
    expect(r.addedSets).toBe(a.sets.length); expect(r.skipped).toBe(0);
    expect(r.chest.sets[0].tools[0].id).not.toBe(a.sets[0].tools[0].id);
    expect(r.chest.sets[0].tools[0].name).toBe(a.sets[0].tools[0].name);
  });
  it("import rejects junk and drops malformed tools", () => {
    expect(() => importChest("nope", defaultChest())).toThrow();
    expect(() => importChest('{"a":1}', defaultChest())).toThrow();
    const r = importChest(JSON.stringify({ sets: [{ name: "x", tools: [{ name: "ok", kind: "count", color: "red" }, { name: "bad", kind: "hack" }, 5] }] }), { version: 1, sets: [] });
    expect(r.addedTools).toBe(1); expect(r.skipped).toBe(2); expect(r.chest.sets[0].tools[0].color).toBe("#2563eb");
  });
});

describe("built-in electrical library", () => {
  it("puts Most used first and offers many common symbols", async () => {
    const { defaultChest } = await import("./toolchest");
    const c = defaultChest();
    expect(c.sets[0].name).toBe("Most used");
    expect(c.sets[0].tools.map((t) => t.name)).toEqual(expect.arrayContaining(["Duplex receptacle", "GFCI receptacle", "Switch", "3-way switch", "Recessed light", "Smoke detector", "Panel"]));
    expect(c.sets.flatMap((s) => s.tools).length).toBeGreaterThan(100);
    for (const s of c.sets) { const names = s.tools.map((t) => t.name); expect(new Set(names).size).toBe(names.length); }
  });
  it("upgrades an old saved chest once: adds Most used on top, keeps edits, never restores a deleted tool", async () => {
    const { defaultChest, upgradeChest, removeTool } = await import("./toolchest");
    const base = defaultChest();
    // an old chest: just the original sets, with Switch deleted and one custom tool
    const old = { version: 1 as const, sets: [
      { id: "a", name: "Electrical – Devices", tools: base.sets[1].tools.filter((t) => t.name === "Duplex receptacle").map((t) => ({ ...t })) },
      { id: "b", name: "My Symbols", tools: [] },
    ] };
    const up = upgradeChest(old);
    expect(up.sets[0].name).toBe("Most used");
    expect(up.sets.find((s) => s.name === "Electrical – Devices")!.tools.map((t) => t.name)).toEqual(["Duplex receptacle"]);
    expect(up.sets.at(-1)!.name).toBe("My Symbols");
    // run again after the user deletes a built-in: it stays gone, and nothing doubles
    const mu = up.sets[0], gone = mu.tools[0];
    const edited = removeTool(up, mu.id, gone.id);
    const again = upgradeChest(edited);
    expect(again.sets[0].tools.some((t) => t.name === gone.name)).toBe(false);
    expect(again.sets.length).toBe(up.sets.length);
    expect(again.sets.flatMap((s) => s.tools).length).toBe(edited.sets.flatMap((s) => s.tools).length);
  });
});

describe("standard symbols in the chest", () => {
  it("every built-in tool has a drawn standard symbol, not a letter in a shape", async () => {
    const { defaultChest } = await import("./toolchest");
    for (const s of defaultChest().sets) for (const t of s.tools) if (t.kind === "count") { expect(t.symbol?.std, t.name).toBeTruthy(); expect(t.symbol?.text, t.name).toBeUndefined(); }
  });
  it("an old saved chest's letter symbols are upgraded, a captured image is left alone", async () => {
    const { upgradeChest } = await import("./toolchest");
    const old = { version: 1 as const, sets: [{ id: "a", name: "Electrical – Devices", tools: [
      { id: "1", name: "Duplex receptacle", kind: "count" as const, color: "#2563eb", lineWidth: 2, label: "Duplex receptacle", symbol: { shape: "circle" as const, text: "R", size: 14 } },
      { id: "2", name: "Switch", kind: "count" as const, color: "#16a34a", lineWidth: 2, label: "Switch", symbol: { shape: "image" as const, image: "data:image/png;base64,AAAA", size: 14 } },
    ] }] };
    const up = upgradeChest(old).sets.find((s) => s.name === "Electrical – Devices")!.tools;
    expect(up.find((t) => t.name === "Duplex receptacle")!.symbol).toMatchObject({ std: "circle/2" });
    expect(up.find((t) => t.name === "Switch")!.symbol?.image).toBeTruthy();
  });
});
