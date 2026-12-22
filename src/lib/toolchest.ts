import type { Kind } from "./takeoff";
import { KINDS as ALL_KINDS } from "./takeoff";
import type { Shape } from "./shapes";
import { CLOSED } from "./shapes";
import { CHEST_SETS, RUN_SET, STD_BY_NAME } from "./chestdata";

export type SymbolShape = "circle" | "square" | "triangle" | "diamond" | "cross" | "image" | "ring";
export type SymbolDef = { shape: SymbolShape; text?: string; image?: string; size: number; std?: string };
export type ToolPreset = {
  id: string; name: string; kind: Kind; color: string; lineWidth: number;
  label: string; layerName?: string; symbol?: SymbolDef; shape?: Shape; depth?: number; text?: string;
};
export type ToolSet = { id: string; name: string; tools: ToolPreset[] };
/** `seeded` lists the built-in tool names already offered to this chest, so an upgrade adds new ones once and never brings back one the user removed. */
export type ToolChest = { version: 1; sets: ToolSet[]; seeded?: string[] };

let n = 0;
export const newId = (p = "id") => `${p}_${Date.now().toString(36)}${(n++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

const sym = (shape: SymbolShape, text: string, size = 14): SymbolDef => ({ shape, text, size });
const tool = (name: string, kind: Kind, color: string, extra: Partial<ToolPreset> = {}): ToolPreset =>
  ({ id: newId("tool"), name, kind, color, lineWidth: 2, label: name, ...extra });

const builtSet = (d: (typeof CHEST_SETS)[number]): ToolSet => ({ id: newId("set"), name: d.name, tools: d.rows.map(([name, color, layer, std]) =>
  tool(name, d.kind, color, { layerName: layer, symbol: { shape: "circle", std, size: 18 } })) });
const builtRuns = (): ToolSet => ({ id: newId("set"), name: RUN_SET.name, tools: RUN_SET.rows.map(([name, color, w]) => tool(name, "length", color, { layerName: name.includes("cable") || name.includes("Cable") ? "Cable" : name === "Feeder" ? "Feeders" : "Conduit", lineWidth: w })) });
const seedKey = (set: string, name: string) => `${set}::${name}`;

export function defaultChest(): ToolChest {
  const sets: ToolSet[] = [
    ...CHEST_SETS.map(builtSet),
    builtRuns(),
    { id: newId("set"), name: "Areas", tools: [tool("Room / floor area", "area", "#16a34a", { layerName: "Areas" })] },
    { id: newId("set"), name: "My Symbols", tools: [] },
  ];
  return { version: 1, sets, seeded: sets.flatMap((s) => s.tools.map((t) => seedKey(s.name, t.name))) };
}

/**
 * Bring a saved chest up to date with the built-in library. Sets and tools it has not been offered yet are added
 * (a new set goes where it sits in the built-in order, so "Most used" lands at the top); anything the user already
 * has, renamed or deleted is left alone. Safe to run on every load.
 */
export function upgradeChest(c: ToolChest): ToolChest {
  const def = defaultChest(), seen = new Set(c.seeded ?? []);
  // a chest from before the library already had the original tools offered, so one the user deleted is not brought back
  if (!c.seeded) for (const n of ["Duplex receptacle", "GFCI receptacle", "Switch", "Recessed light", "2x4 troffer", "Data outlet", "Fire alarm device", "Panel"]) seen.add(seedKey("Electrical – Devices", n));
  if (!c.seeded) for (const n of ["3/4 EMT", "1 EMT", "Feeder", "Cable tray"]) seen.add(seedKey("Electrical – Runs", n));
  if (!c.seeded) seen.add(seedKey("Areas", "Room / floor area"));
  const sets = c.sets.map((s) => ({ ...s, tools: [...s.tools] }));
  // earlier versions drew built-in tools as a letter in a shape; give each one its standard drawn symbol (a symbol the user captured or customised is left alone)
  for (const st of sets) st.tools = st.tools.map((t) => (!t.symbol?.std && !t.symbol?.image && STD_BY_NAME[t.name] ? { ...t, symbol: { shape: "circle", std: STD_BY_NAME[t.name], size: 18 } } : t));
  for (const [di, ds] of def.sets.entries()) {
    const have = sets.find((s) => s.name === ds.name);
    if (!have) {
      if (ds.name === "My Symbols" || ds.name === "Areas") continue;
      const prev = def.sets.slice(0, di).reverse().map((p) => sets.findIndex((s) => s.name === p.name)).find((i) => i >= 0);
      sets.splice(prev === undefined ? 0 : prev + 1, 0, ds);
      continue;
    }
    for (const t of ds.tools) {
      const key = seedKey(ds.name, t.name);
      if (seen.has(key) || have.tools.some((x) => x.name === t.name)) continue;
      have.tools.push(t);
    }
  }
  return { ...c, sets, seeded: def.seeded };
}

const upd = (c: ToolChest, setId: string, f: (s: ToolSet) => ToolSet): ToolChest => ({ ...c, sets: c.sets.map((s) => (s.id === setId ? f(s) : s)) });

export const addTool = (c: ToolChest, setId: string, t: Omit<ToolPreset, "id"> & { id?: string }): ToolChest =>
  upd(c, setId, (s) => ({ ...s, tools: [...s.tools, { ...t, id: t.id ?? newId("tool") }] }));
export const removeTool = (c: ToolChest, setId: string, toolId: string): ToolChest =>
  upd(c, setId, (s) => ({ ...s, tools: s.tools.filter((t) => t.id !== toolId) }));
export const updateTool = (c: ToolChest, setId: string, toolId: string, patch: Partial<ToolPreset>): ToolChest =>
  upd(c, setId, (s) => ({ ...s, tools: s.tools.map((t) => (t.id === toolId ? { ...t, ...patch, id: t.id } : t)) }));
export const addSet = (c: ToolChest, name: string): ToolChest => ({ ...c, sets: [...c.sets, { id: newId("set"), name, tools: [] }] });
export const removeSet = (c: ToolChest, setId: string): ToolChest => ({ ...c, sets: c.sets.filter((s) => s.id !== setId) });
export const renameSet = (c: ToolChest, setId: string, name: string): ToolChest => upd(c, setId, (s) => ({ ...s, name }));

export const exportChest = (c: ToolChest) => JSON.stringify(c, null, 1);

const KINDS: string[] = ALL_KINDS;
const SHAPE_NAMES: string[] = [...CLOSED, "polyline", "arc", "line", "arrow", "text", "callout", "pen", "dimension", "point", "note", "angle"];
const SHAPES = ["circle", "square", "triangle", "diamond", "cross", "image"];
const str = (v: unknown, d = "") => (typeof v === "string" ? v : d);
const num = (v: unknown, d: number) => (typeof v === "number" && isFinite(v) ? v : d);

/** Validate and merge an imported chest. Unknown or malformed pieces are dropped; ids are regenerated so imports never collide. */
export function importChest(text: string, into: ToolChest): { chest: ToolChest; addedSets: number; addedTools: number; skipped: number } {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new Error("Not a valid tool chest file"); }
  const sets = (raw as { sets?: unknown })?.sets;
  if (!Array.isArray(sets)) throw new Error("Not a valid tool chest file");
  let addedTools = 0, skipped = 0;
  const out: ToolSet[] = [];
  for (const s of sets) {
    if (!s || typeof s !== "object" || !Array.isArray((s as ToolSet).tools)) { skipped++; continue; }
    const tools: ToolPreset[] = [];
    for (const t of (s as ToolSet).tools as unknown[]) {
      const o = t as Record<string, unknown>;
      if (!o || typeof o !== "object" || !KINDS.includes(str(o.kind)) || !str(o.name)) { skipped++; continue; }
      const sy = o.symbol as Record<string, unknown> | undefined;
      const symbol: SymbolDef | undefined = sy && SHAPES.includes(str(sy.shape))
        ? { shape: sy.shape as SymbolShape, std: /^[a-z0-9:\/ ,.\-+$]{1,40}$/i.test(str(sy.std)) ? str(sy.std) : undefined, text: str(sy.text) || undefined, image: str(sy.image).startsWith("data:image/") ? str(sy.image) : undefined, size: Math.min(80, Math.max(4, num(sy.size, 14))) }
        : undefined;
      tools.push({ id: newId("tool"), name: str(o.name), kind: o.kind as Kind, color: /^#[0-9a-fA-F]{6}$/.test(str(o.color)) ? str(o.color) : "#2563eb",
        lineWidth: Math.min(12, Math.max(1, num(o.lineWidth, 2))), label: str(o.label) || str(o.name), layerName: str(o.layerName) || undefined, symbol,
        shape: SHAPE_NAMES.includes(str(o.shape)) ? (o.shape as Shape) : undefined, depth: typeof o.depth === "number" && o.depth > 0 ? o.depth : undefined, text: str(o.text) || undefined });
      addedTools++;
    }
    out.push({ id: newId("set"), name: str((s as ToolSet).name, "Imported"), tools });
  }
  return { chest: { ...into, sets: [...into.sets, ...out] }, addedSets: out.length, addedTools, skipped };
}
