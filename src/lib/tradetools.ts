import type { SymbolShape, ToolChest, ToolPreset } from "./toolchest";
import { newId } from "./toolchest";
/** Takeoff for trades other than electrical. Preconexa says which one with ?trade=; with none, this is the electrical tool it has always been. */
type C = [name: string, tag: string]; type Set3 = { counts: C[]; runs: string[]; areas: string[]; pipe?: boolean };
const S = (counts: string, runs: string, areas: string, pipe = false): Set3 => ({ counts: counts.split(", ").map((x) => x.split("=") as C), runs: runs.split(", "), areas: areas.split(", "), pipe });
const WET = S("Toilet=WC, Lavatory=LV, Kitchen sink=KS, Tub=TB, Shower=SH, Floor drain=FD, Hose bibb=HB, Water heater=WH, Cleanout=CO, Valve=V, Roof drain=RD, Dishwasher=DW, Washer box=WB, Urinal=UR, Sump=SP", "Cold water, Hot water, Hot return, Waste, Vent, Storm, Gas", "Slab to cut", true);
const AIR = S("Supply diffuser=SD, Return grille=RG, Exhaust fan=EF, Thermostat=T, Rooftop unit=RT, Air handler=AH, Condenser=CU, VAV box=VV, Damper=D, Louver=LV, Unit heater=UH, Roof curb=RC", "Supply duct, Return duct, Exhaust duct, Flex duct, Line set, Condensate, Gas", "Duct wrap, Area served", true);
export const TRADE_TOOLS: Record<string, Set3> = {
  plumbing: WET, hvac: AIR, mechanical: { counts: [...AIR.counts, ...WET.counts.filter((c) => !AIR.counts.some((a) => a[0] === c[0] || a[1] === c[1]))], runs: [...new Set([...AIR.runs, ...WET.runs])], areas: AIR.areas, pipe: true },
  "fire protection": S("Upright head=U, Pendent head=P, Sidewall head=SW, Riser=R, Fire department connection=FD, Inspector's test=IT, Control valve=CV, Flow switch=FS, Hose valve=HV", "Main, Cross main, Branch line, Riser pipe", "Hazard area", true),
  roofing: S("Roof drain=RD, Pipe boot=PB, Curb=C, Skylight=SK, Vent=V, Scupper=SC, Downspout=DS, Chimney=CH", "Ridge, Hip, Valley, Eave, Rake, Step flashing, Parapet, Gutter", "Roof area, Tear-off, Insulation, Ice and water"),
  painting: S("Door=D, Door frame=DF, Window=W, Column=C, Handrail=HR, Radiator=R", "Wall (length), Base, Crown, Trim, Handrail run", "Ceiling, Floor coating, Exterior wall, Wall area"),
  concrete: S("Anchor bolt=AB, Pier=P, Column footing=F, Dowel=D, Drain=FD, Control joint start=CJ, Lintel=L", "Footing, Wall, Curb, Control joint, Form, Expansion joint", "Slab, Sidewalk, Paving, Block wall, Brick"),
  carpentry: S("Door=D, Window=W, Header=H, Post=P, Beam pocket=BP, Joist hanger=JH, Cabinet=CB, Stair=ST", "Exterior wall, Interior wall, Beam, Base, Casing, Blocking, Fascia", "Floor deck, Roof deck, Wall sheathing, Siding, Deck"),
  drywall: S("Door opening=D, Window opening=W, Access panel=AP, Column wrap=C, Light cutout=LC", "Wall type 1, Wall type 2, Wall type 3, Soffit, Corner bead, Track", "Ceiling, Acoustic ceiling, Shaft wall, Wall board"),
  flooring: S("Transition=T, Stair=ST, Floor drain=FD, Door undercut=DU", "Base, Transition strip, Cove base, Stair nosing", "Carpet, Tile, LVT, Hardwood, Epoxy, Wall tile"),
  landscaping: S("Shade tree=ST, Ornamental tree=OT, Shrub=SH, Perennial=P, Boulder=B, Spray head=SP, Rotor head=RH, Valve=V, Catch basin=CB, Light=L", "Edging, Retaining wall, Fence, Irrigation main, Irrigation lateral, Drain tile", "Sod, Seed, Mulch, Pavers, Stone, Topsoil"),
  excavation: S("Manhole=MH, Catch basin=CB, Hydrant=HY, Valve=V, Tree removal=TR, Inlet=IN", "Sanitary, Storm, Water main, Trench, Silt fence, Curb removal", "Strip topsoil, Cut, Fill, Gravel base, Asphalt removal"),
  general: S("Door=D, Window=W, Column=C, Footing=F, Toilet=WC, Sink=S, Appliance=A, Stair=ST", "Exterior wall, Interior wall, Footing run, Base, Fence", "Floor, Roof, Slab, Ceiling, Siding, Drywall"),
  other: S("Item A=A, Item B=B, Item C=C, Item D=D, Item E=E", "Run A, Run B, Run C", "Area A, Area B, Area C"),
};
const NAMES: Record<string, string> = { hvac: "HVAC", "fire protection": "Fire protection", other: "My work" };
/** The trade in the address, or null for the electrical tool. An unknown name gets the general tools, never electrical ones. */
export function tradeFrom(search: string): string | null { const t = (new URLSearchParams(search).get("trade") ?? "").trim().toLowerCase(); return !t || ["electrical", "low voltage", "controls"].includes(t) ? null : t in TRADE_TOOLS ? t : "other"; }
const COLORS = ["#2563eb", "#e11d48", "#16a34a", "#d97706", "#7c3aed", "#0891b2", "#be185d", "#4d7c0f"], SHAPES: SymbolShape[] = ["circle", "square", "diamond"];
export function tradeChest(trade: string): ToolChest {
  const s = TRADE_TOOLS[trade] ?? TRADE_TOOLS["other"]!, name = NAMES[trade] ?? trade.replace(/^./, (c) => c.toUpperCase());
  const tool = (label: string, kind: ToolPreset["kind"], i: number, layerName: string, x: Partial<ToolPreset> = {}): ToolPreset => ({ id: newId("tool"), name: label, label, kind, color: COLORS[i % COLORS.length]!, lineWidth: 2, layerName, ...x });
  return { version: 1, sets: [
    { id: newId("set"), name: `${name}: count`, tools: s.counts.map(([n, tag], i) => tool(n, "count", i, name, { symbol: { shape: SHAPES[Math.floor(i / COLORS.length) % 3]!, text: tag, size: 16 } })) },
    { id: newId("set"), name: `${name}: runs`, tools: s.runs.map((n, i) => tool(n, "length", i, `${name} runs`, { lineWidth: 3 })) },
    { id: newId("set"), name: `${name}: areas`, tools: s.areas.map((n, i) => tool(n, "area", i, "Areas")) }, { id: newId("set"), name: "My Symbols", tools: [] } ] };
}
/** Commands that only make sense on electrical work. */
const ELECTRICAL_ONLY = /^(House|Commercial|Read panel schedules|Read the one-line|Read the panel|Auto takeoff|Residential layout|Commercial layout|Fill in starter prices|Fill starter prices|Auto count beta)/;
export const forTrade = (trade: string | null) => (label: string) => !trade || !(ELECTRICAL_ONLY.test(label) || (/^Strut/.test(label) && !TRADE_TOOLS[trade]?.pipe) || (/pipe footage/i.test(label) && !TRADE_TOOLS[trade]?.pipe));
