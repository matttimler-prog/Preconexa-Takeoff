import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import type { Takeoff } from "../lib/takeoff";
import type { Pt } from "../lib/measure";
import { ElecSymbol, SymbolIcon } from "./ElecSymbol";
import type { CtxItem } from "./ContextMenu";
import { scoreRooms } from "../lib/resi/scorecard";
import { areaCheck, removeVertex, roomColor, roomFlags, splitEdge } from "../lib/resi/review";
import type { Circuit, DeviceKind, Layout, Opening, Room, RoomType } from "../lib/resi/types";
import { defaultAssumptions } from "../lib/resi/types";
import { newLayout } from "../lib/resi/rules";
import { hintRooms } from "../lib/resi/hints";
import { transferRooms } from "../lib/resi/transfer";
import { kindOfDesc, layoutFromCounts, layoutFromDrawn, type DrawnResult } from "../lib/resi/drawn";
import { applyOps, ASSUMPTION_PATHS, DEVICE_KINDS, ROOM_TYPES, unassigned, type Op } from "../lib/resi/ops";
import { loadCalc } from "../lib/resi/loadcalc";
import { emptyPrefs, learnIgnore, learnType, loadPrefs, prefCount, savePrefs } from "../lib/resi/labelmemory";
import { EDITIONS, editionOf, rulesFor } from "../lib/resi/editions";
import { directoryText } from "../lib/resi/directory";
import { isWallKind, normDeg, wallSnap } from "../lib/resi/snap";
import { categoryOf, chainOrder } from "../lib/resi/circuits";
import { directoryPdf, loadLetterhead, saveLetterhead, type Letterhead } from "../lib/resi/directorypdf";
import { buildSchedule, scheduleCsv } from "../lib/resi/schedule";
import { circuitSchematicSvg } from "../lib/resi/schematic";
import { defaultEstSettings, estimateCsv, quickEstimate, type EstSettings } from "../lib/resi/estimate";
import { DEVICE_LABEL, layoutOutputs, outputsCsv } from "../lib/resi/output";
import { applyToTakeoff, isResi } from "../lib/resi/takeoffmap";
import { buildMessages, parseReply, previewOps, type AiMessage, type Preview } from "../lib/resi/aiops";
import { area, pointInPoly } from "../lib/resi/geom";
import { sayText, spotsIn, type Thing } from "../lib/saytext";
import SayBox from "./SayBox";
import { panelOf } from "../lib/resi/circuits";
import { unitLayouts } from "../lib/resi/units";
import { AiLook, useAiLook, type AiPlan } from "./AiLook";
import { canonicalScale } from "../lib/scaledetect";
import type { VisionRoom } from "../lib/vision/rooms";
import { addEntries, exportLib, importLib, loadLib, saveLib } from "../lib/resi/labellib";

type Mode =
  | { k: "none" } | { k: "add"; kind: DeviceKind } | { k: "room" } | { k: "area"; first?: Pt } | { k: "trace"; pts: Pt[] }
  | { k: "door"; kind: Opening["kind"] } | { k: "counter" } | { k: "homerun"; circuitId: string } | { k: "tie"; circuitId: string; moving?: string } | { k: "wire"; circuitId?: string } | { k: "wirearea"; first?: Pt };
type Tab = "rooms" | "devices" | "circuits" | "service" | "panel" | "output" | "ask" | "setup";

/** A gentle curve from one device to the next. `bow` is how far it swings out, as a share of its length. */
const arc = (a: Pt, b: Pt, k: number, bow = 0.18): string => {
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, dx = b.x - a.x, dy = b.y - a.y;
  return `M ${a.x * k} ${a.y * k} Q ${(mx - dy * bow) * k} ${(my + dx * bow) * k} ${b.x * k} ${b.y * k}`;
};
const LIGHTS: DeviceKind[] = ["light", "light-recessed", "light-exterior"];
/**
 * Switch legs for the lighting groups: in each room the light switch runs to its nearest fixture and on through the rest of the room's
 * fixtures (nearest next), and a ceiling fan's switch runs to its fan. A drawing aid: the estimate counts devices and cable, not these.
 */
const SAY: Partial<Record<DeviceKind, string[]>> = { receptacle: ["receptacle", "outlet", "duplex", "plug"], "receptacle-gfci": ["gfci", "gfi", "gfci outlet", "gfci receptacle"], "receptacle-240": ["240v receptacle", "240 volt receptacle", "240 outlet", "dryer outlet", "range outlet"], "receptacle-weatherproof": ["weatherproof receptacle", "outdoor outlet", "outside outlet"], "receptacle-dedicated": ["dedicated receptacle", "dedicated outlet"], switch: ["switch", "light switch"], "switch-3way": ["three way switch", "3 way switch", "3 way"], "switch-dimmer": ["dimmer", "dimmer switch"], light: ["light", "ceiling light", "light fixture"], "light-recessed": ["recessed light", "can light", "can", "wafer light", "downlight"], "light-exterior": ["exterior light", "outside light", "outdoor light", "coach light"], "fan-exhaust": ["exhaust fan", "bath fan"], "fan-ceiling": ["ceiling fan", "fan"], smoke: ["smoke detector", "smoke alarm", "smoke"], "smoke-co": ["smoke co", "combo detector", "smoke and co detector"], co: ["co detector", "carbon monoxide detector"], junction: ["junction box", "j box"], data: ["data outlet", "data jack", "network jack"], tv: ["tv", "tv outlet", "cable outlet"], thermostat: ["thermostat"], doorbell: ["doorbell"], disconnect: ["disconnect"] };
export function switchLegs(layout: Layout): { a: Pt; b: Pt }[] {
  const out: { a: Pt; b: Pt }[] = [];
  const near = (p: Pt, list: { at: Pt }[]) => list.reduce((b, x) => (!b || dist(x.at, p) < dist(b.at, p) ? x : b), null as { at: Pt } | null);
  for (const r of layout.rooms) {
    const inRoom = layout.devices.filter((d) => d.roomId === r.id);
    const sw = inRoom.filter((d) => d.kind.startsWith("switch") && !d.label), lights = inRoom.filter((d) => LIGHTS.includes(d.kind)), fans = inRoom.filter((d) => d.kind === "fan-ceiling");
    if (!sw.length) continue;
    const lightSw = sw[0], fanSw = fans.length && sw.length > 1 ? sw[sw.length - 1] : null;
    if (lights.length) {
      let at = lightSw.at; const left = [...lights];
      while (left.length) { const n = near(at, left)!; out.push({ a: at, b: n.at }); at = n.at; left.splice(left.findIndex((x) => x.at === n.at), 1); }
    }
    for (const f of fans) out.push({ a: (fanSw ?? lightSw).at, b: f.at });
  }
  return out;
}

const PALETTE: DeviceKind[] = ["receptacle", "receptacle-gfci", "receptacle-weatherproof", "receptacle-240", "receptacle-dedicated", "switch", "switch-3way", "switch-dimmer", "light", "light-recessed", "light-exterior", "fan-exhaust", "fan-ceiling", "smoke", "smoke-co", "co", "disconnect", "junction", "data", "tv", "thermostat", "doorbell", "panel"];
const CIRCUIT_COLORS = ["#e11d48", "#2563eb", "#16a34a", "#d97706", "#7c3aed", "#0891b2", "#be185d", "#4d7c0f", "#b45309", "#1d4ed8"];

export type ResiArgs = {
  aiPlan: AiPlan;
  open?: boolean; // the Residential panel is showing: only then do its keys act
  t: Takeoff; apply: (f: (t: Takeoff) => Takeoff) => void; page: number; fpu: number | undefined; zoom: number;
  svgRef: RefObject<SVGSVGElement | null>; tool: string; say: (s: string) => void;
  detectRooms: (o?: { ft?: number; ocr?: boolean; area?: { x0: number; y0: number; x1: number; y1: number }; onStatus?: (m: string) => void; seen?: VisionRoom[]; onDoubts?: (d: Record<string, string[]>) => void }) => Promise<Room[]>; legendCount?: () => Promise<{ rows: { desc: string; legendCount: number | null; hits: { x: number; y: number; score: number }[] }[]; table: { x: number; y: number; w: number; h: number } } | null>; drawings?: () => Promise<{ x0: number; y0: number; x1: number; y1: number }[]>; embedded: boolean; learnLabels: (rooms: Room[]) => number; printedScale: () => Promise<{ text: string; feetPerPaperInch: number } | null>; printedArea?: () => Promise<{ sf: number; text: string } | null>; applyPrintedScale: (c: { text: string; feetPerPaperInch: number }) => void; askAI: (m: AiMessage[]) => Promise<string>; projectName: string;
  /** The devices the designer drew on this sheet as stamps, matched to its symbol legend (null when it has none). */
  drawnSymbols?: () => Promise<DrawnResult | null>;
};

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
function segDist(p: Pt, a: Pt, b: Pt): { d: number; t: number } {
  const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2));
  return { d: Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)), t };
}
function nearestEdge(rooms: Room[], p: Pt, tol: number, only?: (r: Room) => boolean) {
  let best: { room: Room; edge: number; offset: number; d: number } | null = null;
  for (const r of rooms) {
    if (only && !only(r)) continue;
    for (let e = 0; e < r.poly.length; e++) {
      const a = r.poly[e], b = r.poly[(e + 1) % r.poly.length], s = segDist(p, a, b);
      if (s.d <= tol && (!best || s.d < best.d)) best = { room: r, edge: e, offset: s.t * dist(a, b), d: s.d };
    }
  }
  return best;
}
const download = (name: string, text: string) => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" })); a.download = name; a.click(); URL.revokeObjectURL(a.href); };

const perInchOf = (fpu: number) => +(fpu * 72).toFixed(3);
/** A house: several rooms of plausible size and a believable total. */
export function looksLikeHouse(rooms: Room[]): boolean {
  const sizes = rooms.map((r) => area(r.poly)), total = sizes.reduce((t, v) => t + v, 0);
  return sizes.filter((v) => v >= 15 && v <= 900).length >= 3 && total >= 500 && total <= 9000;
}

export function useResi(a: ResiArgs) {
  const { t, apply, page, fpu, zoom, svgRef, say } = a;
  const layout: Layout | null = t.resi ?? null;
  // A duplex or multi-unit plan: one service, panel and schedule per dwelling unit.
  const unitParts = layout ? unitLayouts(layout) : [];
  const multiUnit = unitParts.length > 1;
  const [mode, setMode] = useState<Mode>({ k: "none" });
  const [estSet, setEstSet] = useState<EstSettings>(() => { try { const v = JSON.parse(localStorage.getItem("resi-est") ?? "null"); return v && typeof v.laborRate === "number" ? { ...defaultEstSettings(), ...v } : defaultEstSettings(); } catch { return defaultEstSettings(); } });
  const saveEst = (v: EstSettings) => { setEstSet(v); try { localStorage.setItem("resi-est", JSON.stringify(v)); } catch { /* storage may be off */ } };
  const [readDrawn, setReadDrawn] = useState(false); // also read lettering that is drawn as lines (slower)
  const [planBox, setPlanBox] = useState<Record<number, { x0: number; y0: number; x1: number; y1: number }>>({}); // plan area picked by hand, in feet, per page
  const [libN, setLibN] = useState(() => loadLib().length); // saved label pictures
  type LegendRow = { desc: string; legendCount: number | null; hits: { x: number; y: number; score: number }[]; want: string; kind: string | null };
  const [legendRows, setLegendRows] = useState<LegendRow[] | null>(null); // the sheet's legend as read, each with a blank for the user's own count
  const [legendSel, setLegendSel] = useState<number | "all" | null>(null); // which legend row's matches are drawn on the plan
  const [taught, setTaught] = useState(0); // bumps when a correction is remembered, so the count below redraws
  const [tab, setTab] = useState<Tab>("rooms");
  const [selDev, setSelDev] = useState<string | null>(null);
  const [selCircuit, setSelCircuit] = useState<string | null>(null);
  const [selRoom, setSelRoom] = useState<string | null>(null);
  const [showWires, setShowWires] = useState<"selected" | "all" | "none">("all");
  const [layers, setLayers] = useState({ rooms: true, devices: true, legs: true }); // on-sheet layers: turn each on or off
  const wiresOn = showWires !== "none";
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState<{ id: string; at: Pt; moved: boolean; rot?: number } | null>(null);
  const [snapWalls, setSnapWallsRaw] = useState<boolean>(() => { try { return localStorage.getItem("resi-snap") !== "0"; } catch { return true; } });
  const setSnapWalls = (v: boolean) => { setSnapWallsRaw(v); try { localStorage.setItem("resi-snap", v ? "1" : "0"); } catch { /* storage may be off */ } };
  const [addRot, setAddRot] = useState(0); // turn given to the next device placed in the open (a wall device takes the wall's direction instead)
  const [lh, setLhRaw] = useState<Letterhead>(() => loadLetterhead());
  const setLh = (v: Letterhead) => { setLhRaw(v); saveLetterhead(v); };
  const [lhOpen, setLhOpen] = useState(() => !loadLetterhead().company);
  const [newC, setNewC] = useState<{ name: string; amps: number; type: "general" | "lighting" | "dedicated120" | "dedicated240" }>({ name: "", amps: 20, type: "general" });
  const [vdrag, setVdrag] = useState<{ id: string; i: number; at: Pt } | null>(null); // a room corner being moved
  const [printed, setPrinted] = useState<{ sf: number; text: string } | null>(null);
  const roomCount = layout?.rooms.length ?? 0;
  // [ and ] turn the selected device (or the one about to be placed) a quarter turn; Shift makes it 15 degrees
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (a.open === false) return;
      const el = e.target as HTMLElement | null;
      if (el && (/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) || el.isContentEditable) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key !== "[" && e.key !== "]") return;
      const by = (e.key === "]" ? 1 : -1) * (e.shiftKey ? 15 : 90);
      if (mode.k === "add") { e.preventDefault(); setAddRot((v) => normDeg(v + by)); return; }
      if (selDev && layout?.devices.some((d) => d.id === selDev)) { e.preventDefault(); run([{ op: "rotateDevice", id: selDev, by }]); }
    };
    window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h);
  });
  useEffect(() => { if (!roomCount || !a.printedArea) return; let dead = false; void a.printedArea().then((p) => { if (!dead) setPrinted(p); }); return () => { dead = true; }; // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomCount, page]);
  const [chat, setChat] = useState<{ role: "user" | "assistant"; content: string }[]>([]);
  const [draft, setDraft] = useState("");
  const [proposal, setProposal] = useState<{ ops: Op[]; preview: Preview; dropped: string[] } | null>(null);
  const detected = useRef<{ key: string; rooms: Room[] } | null>(null);

  const syncOn = t.measurements.some(isResi);
  const setLayout = (next: Layout) => apply((x) => {
    const withLayout: Takeoff = { ...x, resi: next };
    return syncOn && fpu ? applyToTakeoff(withLayout, next, page, fpu) : withLayout;
  });
  const run = (ops: Op[]): Layout | null => {
    if (!layout) return null;
    const r = applyOps(layout, ops);
    if (r.errors.length) say(r.errors.join(" "));
    if (r.applied) setLayout(r.layout);
    return r.layout;
  };
  const toFt = (e: { clientX: number; clientY: number }): Pt | null => {
    const el = svgRef.current; if (!el || !fpu) return null;
    const r = el.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / zoom) * fpu, y: ((e.clientY - r.top) / zoom) * fpu };
  };
  const pageToFt = (p: Pt): Pt => ({ x: p.x * (fpu ?? 1), y: p.y * (fpu ?? 1) });
  const ftToPage = (p: Pt): Pt => ({ x: p.x / (fpu ?? 1), y: p.y / (fpu ?? 1) });
  const tolFt = (px: number) => (px / zoom) * (fpu ?? 1);
  /** Where a device of this kind lands when dropped at `p`: on the nearest wall, turned to face it, when snapping is on. */
  const placeAt = (kind: DeviceKind, p: Pt) => {
    const hit = snapWalls && isWallKind(kind) && layout ? wallSnap(layout.rooms, p, Math.max(1.5, tolFt(24))) : null;
    return hit ? { at: hit.at, rot: hit.rot as number | undefined, roomId: hit.roomId as string | undefined, snapped: true } : { at: p, rot: undefined as number | undefined, roomId: undefined as string | undefined, snapped: false };
  };

  const [firstRead, setFirstRead] = useState<Room[] | null>(null);
  const roomMemory = useRef<Record<string, Room[]>>({});
  const layoutPage = useRef("");
  // one key per drawing: the page, and where on the sheet its rooms start (a page can hold the floor plan and the electrical plan)
  const drawingKey = (rs: Room[]) => `${page}:${Math.round(Math.min(...rs.flatMap((r) => r.poly.map((p) => p.x))) / 50)},${Math.round(Math.min(...rs.flatMap((r) => r.poly.map((p) => p.y))) / 50)}`;
  useEffect(() => { if (layout) roomMemory.current[layoutPage.current] = layout.rooms; }, [layout]);
  const makeLayout = (rooms: Room[]) => { setFirstRead(rooms); setLayout(newLayout(rooms, layout?.assumptions ?? defaultAssumptions())); };
  /**
   * Lays out the rooms. When the sheet already has the designer's devices drawn as stamps with a symbol legend, those
   * are the takeoff; the rules only add what the legend doesn't cover. Returns a sentence saying which was used.
   */
  const layoutFor = async (rooms0: Room[], ftPerUnit: number): Promise<string> => {
    let dr: DrawnResult | null = null;
    try { dr = (await a.drawnSymbols?.()) ?? null; } catch { dr = null; }
    let rooms = rooms0; const notes: string[] = [];
    // What the drawn symbols say about unnamed rooms, then what another page of this house already settled.
    const syms = (dr?.symbols ?? []).filter((x) => x.kind).map((x) => ({ kind: x.kind!, at: { x: x.at.x * ftPerUnit, y: x.at.y * ftPerUnit } }));
    if (syms.length) { const h = hintRooms(rooms, syms); rooms = h.rooms; if (h.named) notes.push(`${h.named} unnamed room${h.named > 1 ? "s were" : " was"} named from the symbols drawn in ${h.named > 1 ? "them" : "it"}`); }
    const other = Object.entries(roomMemory.current).filter(([p]) => p !== drawingKey(rooms0)).map(([, r]) => r).sort((x, y) => y.filter((r) => r.confirmed || r.src).length - x.filter((r) => r.confirmed || r.src).length)[0];
    if (other) { const t = transferRooms(other, rooms); rooms = t.rooms; if (t.matched) notes.push(`${t.matched} rooms lined up with the other page: ${t.named} named and ${t.confirmed} confirmed from it`); }
    layoutPage.current = drawingKey(rooms0);
    const tail = notes.length ? ` ${notes.join("; ")}.` : "";
    const matched = dr?.symbols.filter((x) => x.kind).length ?? 0, odd = dr ? dr.symbols.length - matched : 0;
    if (dr && dr.samples.length >= 3 && matched >= 10) {
      setFirstRead(rooms); setLayout(layoutFromDrawn(rooms, dr, ftPerUnit, layout?.assumptions ?? defaultAssumptions()));
      return ` Devices come from the ${matched} symbols drawn on this sheet, matched to its legend${odd ? `; ${odd} drawn symbol${odd === 1 ? " doesn't" : "s don't"} match it and ${odd === 1 ? "is" : "are"} left out` : ""}. Exhaust fans and appliance circuits the legend doesn't show are added by the rules.` + tail;
    }
    makeLayout(rooms);
    return tail;
  };

  /** Read the printed scale, then try the usual house scales until the rooms look like a house. Applies the first that does. */
  async function searchScale(why: string): Promise<boolean> {
    const ps = await a.printedScale();
    const order = [ps?.feetPerPaperInch, 4, 16 / 3, 8, 8 / 3, 2].filter((v, i, l): v is number => v != null && l.indexOf(v) === i);
    const box0 = planBox[page];
    // With no plan area set, find the drawings on the sheet and try each: the scale and the floor plan are found together.
    let cands: ({ x0: number; y0: number; x1: number; y1: number } | undefined)[] = [undefined];
    if (!box0 && a.drawings) { try { const d = (await a.drawings()).slice(0, 3); if (d.length) cands = d; } catch { /* use the whole sheet */ } }
    let best = null as { got: Room[]; f: number; c?: { x0: number; y0: number; x1: number; y1: number }; score: number } | null;
    for (const c of cands) {
      for (const f of order) {
        say(`${why}. Trying ${canonicalScale(f)}${cands.length > 1 ? ` on drawing ${cands.indexOf(c) + 1} of ${cands.length}` : ""}…`);
        const got = await a.detectRooms({ ft: f / 72, ocr: false, area: c ?? (box0 ? { x0: box0.x0 / (fpu ?? 1), y0: box0.y0 / (fpu ?? 1), x1: box0.x1 / (fpu ?? 1), y1: box0.y1 / (fpu ?? 1) } : undefined), onStatus: () => {} });
        if (!looksLikeHouse(got)) continue;
        best = { got, f, c, score: got.length };
        break;
      }
      if (best) break; // the largest drawing that reads as a house is the floor plan
    }
    if (best) {
      const { f, c } = best; let { got } = best;
      if (readDrawn) { say("Found the floor plan. Reading the drawn labels, which takes a minute…"); got = await a.detectRooms({ ft: f / 72, ocr: true, area: c ?? (box0 ? { x0: box0.x0 / (fpu ?? 1), y0: box0.y0 / (fpu ?? 1), x1: box0.x1 / (fpu ?? 1), y1: box0.y1 / (fpu ?? 1) } : undefined), onStatus: say }); }
      // the plan area is kept in feet, so it moves with the scale
      if (box0) { const k = f / 72 / (fpu ?? 1); setPlanBox((b) => ({ ...b, [page]: { x0: box0.x0 * k, y0: box0.y0 * k, x1: box0.x1 * k, y1: box0.y1 * k } })); }
      else if (c) { const k = f / 72; setPlanBox((b) => ({ ...b, [page]: { x0: c.x0 * k, y0: c.y0 * k, x1: c.x1 * k, y1: c.y1 * k } })); }
      a.applyPrintedScale({ text: canonicalScale(f), feetPerPaperInch: f }); const how = await layoutFor(got, f / 72);
      say(`${why}. I picked the floor plan on the sheet myself (the dashed box) and read ${got.length} rooms at ${canonicalScale(f)}, the first scale that gives a house of believable size. Check it against a known dimension; if it picked the wrong drawing, use Set plan area.${how}`);
      return true;
    }
    say(`${why} and none of the usual house scales gave believable rooms. Set the scale from the toolbar, or use Set plan area around the floor plan, then try again.`);
    return false;
  }

  async function findRooms(replace: boolean, retried = false) {
    setBusy(true); say("Looking for rooms…");
    try {
      if (!fpu) { await searchScale("No scale is set"); return; }

      const box = planBox[page]; const key = `${page}#${fpu}#${readDrawn}#${JSON.stringify(box ?? null)}#${JSON.stringify(loadPrefs())}`;
      const rooms = detected.current?.key === key ? detected.current.rooms : await a.detectRooms({ ocr: readDrawn, area: box && fpu ? { x0: box.x0 / fpu, y0: box.y0 / fpu, x1: box.x1 / fpu, y1: box.y1 / fpu } : undefined, onStatus: say });
      detected.current = { key, rooms };
      if (!rooms.length && !box && a.drawings && !retried && replace) { if (await searchScale("The whole sheet gave no usable rooms, so I looked for the floor plan")) return; return; }
      if (!rooms.length) { say("No closed rooms were found. If the walls have gaps, trace rooms by hand or draw the missing wall line."); return; }
      // A wrong scale is the commonest reason for a poor result: rooms come out tiny and almost all are dropped.
      const total = rooms.reduce((t, r) => t + area(r.poly), 0), perInch = fpu * 72;
      // a plan area you drew around the whole floor plan is rarely under 28 ft across: smaller means the scale is set too fine (1/2" for a 1/4" plan)
      const boxFt = box ? Math.max(box.x1 - box.x0, box.y1 - box.y0) : Infinity;
      const scaleOff = perInch > 0 && (perInch < 0.9 || perInch > 40 || total < 300 || rooms.length < 3 || boxFt < 28);
      if (scaleOff && replace && !retried) { if (await searchScale(`The scale (${perInch.toFixed(2)} ft per paper inch) gave ${boxFt < 28 ? "a plan area under 28 ft across" : `only ${rooms.length} room${rooms.length === 1 ? "" : "s"}`}`)) return; return; }
      if (scaleOff) say(`Only ${rooms.length} room${rooms.length === 1 ? "" : "s"} (${Math.round(total)} sq ft) found. The sheet scale may be wrong: it is set to ${perInch.toFixed(2)} ft per paper inch. A 1/4" = 1'-0" plan should read 4. Fix the scale, then Find rooms again.`);
      if (replace) {
        if (layout && layout.devices.some((d) => d.edited) && !confirm("Replace the rooms and rebuild the layout? Devices you added, moved or edited will be lost.")) return;
        const how = await layoutFor(rooms, fpu); if (!scaleOff) say(`Found ${rooms.length} rooms. Doors and exterior doors are guesses: check them in Rooms.${how}`);
      }
      return rooms;
    } catch { say("Could not read this page to find rooms."); } finally { setBusy(false); }
  }

  const look = useAiLook({
    plan: a.aiPlan, page, fpu, open: a.open !== false, embedded: a.embedded, rooms: layout?.rooms ?? null, busy, setBusy, say,
    box: planBox[page], drawings: a.drawings, detectRooms: a.detectRooms, printedScale: a.printedScale, applyPrintedScale: a.applyPrintedScale, learnLabels: a.learnLabels, looksLikeHouse,
    onLearned: () => { setLibN(loadLib().length); setTaught((n) => n + 1); },
    accept: async (rooms, ft) => {
      if (layout && layout.devices.some((d) => d.edited) && !confirm("Replace the rooms and rebuild the layout? Devices you added, moved or edited will be lost.")) return null;
      return layoutFor(rooms, ft);
    },
  });

  async function addRoomAt(ft: Pt) {
    const rooms = await findRooms(false); if (!rooms) return;
    const hit = rooms.find((r) => inside(ft, r.poly));
    if (!hit) { say("That spot is not inside a closed space. Close the gap with a line, or trace the room."); return; }
    if (layout?.rooms.some((r) => inside(centroidOf(hit.poly), r.poly))) { say("That room is already in the layout."); return; }
    const id = `r${Math.max(0, ...(layout?.rooms ?? []).map((r) => Number(r.id.slice(1)) || 0)) + 1}`;
    const room = { ...hit, id };
    if (!layout) makeLayout([room]); else run([{ op: "addRoom", room }]);
    setSelRoom(id); say(`Added ${room.name}.`);
  }

  // ---- plan clicks, called by the page's click handler while a mode is active ----
  const active = mode.k !== "none" && mode.k !== "homerun" && mode.k !== "tie" && mode.k !== "wire";
  function onPlanClick(p: Pt) {
    const ft = pageToFt(p);
    if (mode.k === "add") {
      if (!layout) { say("Make a layout first (Rooms tab)."); return; }
      const pl = placeAt(mode.kind, ft);
      const r = run([{ op: "addDevice", kind: mode.kind, at: pl.at, roomId: pl.roomId, rot: pl.rot ?? (addRot || undefined) }]); if (r) setSelDev(r.devices.find((d) => d.id.startsWith("m-") && !layout.devices.some((x) => x.id === d.id))?.id ?? null); return;
    }
    if (mode.k === "area") {
      if (!mode.first) { setMode({ k: "area", first: ft }); say("Now click the opposite corner of the floor plan."); return; }
      const f = mode.first;
      if (Math.abs(ft.x - f.x) < 8 || Math.abs(ft.y - f.y) < 8) { say("That box is too small. Click two opposite corners around the whole floor plan."); return; }
      setPlanBox((b) => ({ ...b, [page]: { x0: Math.min(f.x, ft.x), y0: Math.min(f.y, ft.y), x1: Math.max(f.x, ft.x), y1: Math.max(f.y, ft.y) } }));
      setMode({ k: "none" }); say("Plan area set. Click Find rooms to use it."); return;
    }
    if (mode.k === "wirearea") {
      if (!layout) return;
      if (!mode.first) { setMode({ k: "wirearea", first: ft }); say("Now click the opposite corner of the area."); return; }
      const f = mode.first, x0 = Math.min(f.x, ft.x), x1 = Math.max(f.x, ft.x), y0 = Math.min(f.y, ft.y), y1 = Math.max(f.y, ft.y);
      const ids = layout.devices.filter((d) => d.kind !== "panel" && d.at.x >= x0 && d.at.x <= x1 && d.at.y >= y0 && d.at.y <= y1).map((d) => d.id);
      setMode({ k: "wirearea" });
      if (!ids.length) { say("No devices in that area. Click the first corner of another."); return; }
      const had = new Set(layout.circuits.map((c) => c.id));
      const nl = run([{ op: "wireArea", deviceIds: ids }]);
      const fresh = nl ? nl.circuits.filter((c) => !had.has(c.id)) : [], wired = fresh.reduce((t, c) => t + c.deviceIds.length, 0);
      say(fresh.length ? `Wired ${wired} devices in that area into ${fresh.length} circuit${fresh.length > 1 ? "s" : ""}, one per kind of load, each running nearest to nearest. Select another area, or press Done.` : "Nothing in that area needs a branch circuit. Select another area, or press Done."); return;
    }
    if (mode.k === "room") { void addRoomAt(ft); return; }
    if (mode.k === "trace") {
      const first = mode.pts[0];
      if (first && mode.pts.length >= 3 && dist(ft, first) < tolFt(10)) { finishTrace(mode.pts); return; }
      setMode({ k: "trace", pts: [...mode.pts, ft] }); return;
    }
    if (!layout) return;
    if (mode.k === "door") {
      const hit = nearestEdge(layout.rooms, ft, tolFt(14)); if (!hit) { say("Click on a wall of a room."); return; }
      const width = mode.kind === "garage-overhead" ? 16 : mode.kind === "opening" ? 6 : 3;
      const mk = (r: Room, edge: number, offset: number): Op => ({ op: "updateRoom", roomId: r.id, patch: { openings: [...r.openings, { edge, offset: Math.max(0, Math.round((offset - width / 2) * 10) / 10), width, kind: mode.kind }] } });
      const ops: Op[] = [mk(hit.room, hit.edge, hit.offset)];
      if (mode.kind === "door" || mode.kind === "opening") {
        const other = nearestEdge(layout.rooms.filter((r) => r.id !== hit.room.id), ft, 1.6);
        if (other) ops.push(mk(other.room, other.edge, other.offset));
      }
      run(ops); return;
    }
    if (mode.k === "counter") {
      const hit = nearestEdge(layout.rooms, ft, tolFt(14), (r) => r.type === "kitchen"); if (!hit) { say("Click a wall of the kitchen where the countertop runs."); return; }
      const L = dist(hit.room.poly[hit.edge], hit.room.poly[(hit.edge + 1) % hit.room.poly.length]), cur = hit.room.counters ?? [];
      const has = cur.some((c) => c.edge === hit.edge);
      run([{ op: "updateRoom", roomId: hit.room.id, patch: { counters: has ? cur.filter((c) => c.edge !== hit.edge) : [...cur, { edge: hit.edge, from: 0, to: L }] } }]);
      say(has ? "Counter removed from that wall." : "Counter added along that whole wall. Click again to remove."); return;
    }
  }
  function finishTrace(pts: Pt[]) {
    const n = (layout?.rooms.length ?? 0) + 1, id = `r${Math.max(n, ...(layout?.rooms ?? []).map((r) => (Number(r.id.slice(1)) || 0) + 1))}`;
    const room: Room = { id, name: `Room ${n}`, type: "other", poly: pts, openings: [] };
    if (!layout) makeLayout([room]); else run([{ op: "addRoom", room }]);
    setMode({ k: "none" }); setSelRoom(id); say("Room added. Name it and set its type in Rooms.");
  }

  // ---- overlay drawn inside the page's svg ----
  const overlay: ReactNode = useMemo(() => {
    const bx = fpu ? planBox[page] : undefined;
    const boxEl = bx && fpu ? <rect x={bx.x0 / fpu} y={bx.y0 / fpu} width={(bx.x1 - bx.x0) / fpu} height={(bx.y1 - bx.y0) / fpu} fill="none" stroke="#7c3aed" strokeWidth={2 / zoom} strokeDasharray={`${8 / zoom} ${5 / zoom}`} pointerEvents="none" /> : null;
    if (!layout || !fpu) return boxEl && !(mode.k === "trace" && mode.pts.length) ? <g pointerEvents="none">{boxEl}</g> : mode.k === "trace" && mode.pts.length && fpu ? <g pointerEvents="none"><polyline points={mode.pts.map((q) => `${q.x / fpu},${q.y / fpu}`).join(" ")} fill="none" stroke="#0891b2" strokeWidth={2 / zoom} /></g> : null;
    const k = 1 / fpu, r = 7 / zoom, fs = 8 / zoom;
    const pt = (p: Pt) => `${p.x * k},${p.y * k}`;
    const devs = new Map(layout.devices.map((d) => [d.id, d]));
    const panel = panelOf(layout);
    const wires = layout.circuits.filter((c) => showWires === "all" || (showWires === "selected" && c.id === selCircuit));
    const pe = (tool: string) => (tool === "select" || mode.k !== "none") ? "all" : "none";
    const canClickDevices = mode.k === "none" || mode.k === "homerun" || mode.k === "tie" || mode.k === "wire";
    return (
      <g>
        {layers.rooms && layout.rooms.map((rm) => {
          const poly = vdrag?.id === rm.id ? rm.poly.map((p, i) => (i === vdrag.i ? vdrag.at : p)) : rm.poly, c0 = centroidOf(poly), col = roomColor(layout.rooms, rm.id), on = rm.id === selRoom;
          // a little below the middle, clear of the plan's own room name and the ceiling light
          const ys = poly.map((p) => p.y), low = { x: c0.x, y: c0.y + Math.min(2.5, (Math.max(...ys) - Math.min(...ys)) * 0.2) }, c = pointInPoly(low, poly) ? low : c0;
          return (<g key={rm.id}>
            <polygon pointerEvents="none" points={poly.map(pt).join(" ")} fill={col} fillOpacity={on ? 0.42 : 0.24} stroke={col} strokeWidth={(on ? 2.4 : 1.4) / zoom} strokeDasharray={rm.confirmed ? undefined : `${5 / zoom} ${3 / zoom}`} />
            <text x={c.x * k} y={c.y * k} fontSize={fs * 1.3} textAnchor="middle" fill="#111827" fontWeight={on ? 700 : 600} style={{ paintOrder: "stroke", cursor: mode.k === "none" ? "pointer" : "default" }} stroke="#fff" strokeWidth={2.4 / zoom} pointerEvents={mode.k === "none" && a.tool === "select" ? "all" : "none"} onClick={(e) => { e.stopPropagation(); setSelRoom(rm.id); }}>{rm.confirmed ? "✓ " : ""}{rm.name}</text>
            <text x={c.x * k} y={c.y * k + fs * 1.5} fontSize={fs * 0.95} textAnchor="middle" fill="#334155" pointerEvents="none" style={{ paintOrder: "stroke" }} stroke="#fff" strokeWidth={2 / zoom}>{Math.round(area(poly))} sq ft</text>
            <g pointerEvents="none">{rm.openings.map((o, i) => { const A = rm.poly[o.edge], B = rm.poly[(o.edge + 1) % rm.poly.length], L = dist(A, B) || 1, ux = (B.x - A.x) / L, uy = (B.y - A.y) / L;
              const p0 = { x: A.x + ux * o.offset, y: A.y + uy * o.offset }, p1 = { x: A.x + ux * (o.offset + o.width), y: A.y + uy * (o.offset + o.width) };
              return <line key={i} x1={p0.x * k} y1={p0.y * k} x2={p1.x * k} y2={p1.y * k} stroke={o.kind === "exterior" ? "#dc2626" : o.kind === "garage-overhead" ? "#6b7280" : "#92400e"} strokeWidth={3 / zoom} />; })}
            {rm.counters?.map((cn, i) => { const A = rm.poly[cn.edge], B = rm.poly[(cn.edge + 1) % rm.poly.length]; return <line key={`c${i}`} x1={A.x * k} y1={A.y * k} x2={B.x * k} y2={B.y * k} stroke="#7c3aed" strokeWidth={4 / zoom} strokeOpacity={0.5} />; })}</g>
          </g>);
        })}
        {wires.map((c, i) => {
          const ids = c.deviceIds.filter((id) => devs.has(id)); if (!ids.length) return null;
          const col = CIRCUIT_COLORS[(Number(c.id.slice(1)) || i) % CIRCUIT_COLORS.length];
          const pts: Pt[] = [panel?.at ?? devs.get(ids[0])!.at, ...ids.map((id) => devs.get(id)!.at)];
          // curved runs between devices, the way a wiring plan draws cable; the first run (to the panel) is the home run, dashed and heavier
          return (<g key={c.id} pointerEvents="none">
            {pts.slice(1).map((q, j) => <path key={j} d={arc(pts[j], q, k)} fill="none" stroke={col} strokeWidth={(j === 0 ? 2.6 : 1.6) / zoom} strokeOpacity={0.9} strokeDasharray={j === 0 ? `${6 / zoom} ${3 / zoom}` : undefined} />)}
          </g>);
        })}
        {layers.legs && wiresOn && switchLegs(layout).map((l, i) => <path key={`leg${i}`} d={arc(l.a, l.b, k, 0.28)} fill="none" stroke="#16a34a" strokeWidth={1.2 / zoom} strokeDasharray={`${3 / zoom} ${2.5 / zoom}`} strokeOpacity={0.9} pointerEvents="none" />)}
        {layers.devices && layout.devices.map((d) => {
          const at = drag?.id === d.id ? drag.at : d.at, sel = d.id === selDev;
          const circ = layout.circuits.find((c) => c.deviceIds.includes(d.id));
          const isHome = circ?.homeRunDeviceId === d.id;
          const live = mode.k === "homerun" || mode.k === "tie";
          const target = (mode.k === "homerun" || mode.k === "tie") && circ?.id === (mode as { circuitId: string }).circuitId;
          return (
            <g key={d.id} transform={`translate(${at.x * k},${at.y * k})`} style={{ cursor: canClickDevices ? "pointer" : "default" }}
              pointerEvents={canClickDevices && pe(a.tool) === "all" ? "all" : "none"}
              onPointerDown={(e) => { if (mode.k !== "none" || e.button !== 0) return; e.stopPropagation(); (e.currentTarget as Element).setPointerCapture(e.pointerId); setSelDev(d.id); setSelCircuit(circ?.id ?? null); setDrag({ id: d.id, at: d.at, moved: false }); }}
              onPointerMove={(e) => { if (drag?.id !== d.id) return; const p = toFt(e); if (!p) return; const moved = drag.moved || dist(p, d.at) > tolFt(3); const pl = moved ? placeAt(d.kind, p) : { at: p, rot: undefined }; setDrag({ id: d.id, at: pl.at, moved, rot: pl.rot }); }}
              onPointerUp={() => { if (drag?.id !== d.id) return; const moved = drag.moved, to = drag.at, rot = drag.rot; setDrag(null); if (moved) run([{ op: "moveDevice", id: d.id, at: to, rot }]); }}
              onClick={(e) => {
                if (mode.k === "homerun") { e.stopPropagation(); if (circ?.id === mode.circuitId) { run([{ op: "setHomeRun", circuitId: mode.circuitId, deviceId: d.id }]); setMode({ k: "none" }); say("Home run set. The cable now lands on that device first."); } else say("Pick a device on the circuit you chose."); return; }
                if (mode.k === "tie") { e.stopPropagation(); if (circ?.id !== mode.circuitId) { say("Pick devices on the circuit you chose."); return; }
                  if (!mode.moving) { setMode({ ...mode, moving: d.id }); say("Now click the device it should be tied in after."); }
                  else if (mode.moving !== d.id) { run([{ op: "tieIn", circuitId: mode.circuitId, deviceId: mode.moving, after: d.id }]); setMode({ k: "tie", circuitId: mode.circuitId }); say("Tied in. Click another device to move, or press Done."); } return; }
                if (mode.k === "wire") { e.stopPropagation();
                  const cur = mode.circuitId ? layout.circuits.find((c) => c.id === mode.circuitId) : undefined;
                  if (!cur) {
                    const before = new Set(layout.circuits.map((c) => c.id));
                    const cat = categoryOf(d, layout.rooms, layout.assumptions);
                    const nl = run([{ op: "addCircuit", deviceIds: [d.id], ...(cat ? { amps: cat.amps, volts: cat.volts, kind: cat.kind } : {}) }]);
                    const made = nl?.circuits.find((c) => !before.has(c.id) && c.deviceIds.includes(d.id));
                    if (made) { setMode({ k: "wire", circuitId: made.id }); setSelCircuit(made.id); say(`Circuit ${made.id} started at ${DEVICE_LABEL[d.kind]}: this is the home run end. Click each next device in the order the cable runs. Click a device again to take it off.`); }
                    return; }
                  if (cur.deviceIds.includes(d.id)) { run([{ op: "removeFromCircuit", circuitId: cur.id, deviceId: d.id }]); say(`Took that device off ${cur.id}.`); return; }
                  run([{ op: "addToCircuit", circuitId: cur.id, deviceIds: [d.id] }]); say(`Added to ${cur.id} (${cur.deviceIds.length + 1} devices). Keep clicking devices in cable order, or press Start next circuit.`); return; }
                if (mode.k === "none") { e.stopPropagation(); setSelDev(d.id); setSelCircuit(circ?.id ?? null); }
              }}>
              <title>{`${DEVICE_LABEL[d.kind]}${d.label ? ` (${d.label})` : ""}\n${d.reason}${d.cite ? `\n${d.cite}` : ""}${circ ? `\nCircuit ${circ.id}: ${circ.name}` : ""}`}</title>
              {(sel || target) && <circle r={r * 1.7} fill="#2563eb18" stroke="#111827" strokeWidth={1.6 / zoom} />}
              <ElecSymbol kind={d.kind} r={r} w={1.5 / zoom} dash={d.assumed} rot={drag?.id === d.id && drag.rot != null ? drag.rot : d.rot} />
              {isHome && <circle r={r * 1.55} fill="none" stroke="#e11d48" strokeWidth={1.8 / zoom} />}
              {d.edited && <circle r={r * 0.28} cx={r * 0.85} cy={-r * 0.85} fill="#111827" />}
              {live && false}
            </g>
          );
        })}
        {layers.rooms && selRoom && mode.k === "none" && (() => {
          const rm = layout.rooms.find((x) => x.id === selRoom); if (!rm) return null;
          const poly = vdrag?.id === rm.id ? rm.poly.map((p, i) => (i === vdrag.i ? vdrag.at : p)) : rm.poly, hr = 5 / zoom;
          return (<g>
            {poly.map((p, i) => { const q = poly[(i + 1) % poly.length]; return <circle key={`m${i}`} cx={((p.x + q.x) / 2) * k} cy={((p.y + q.y) / 2) * k} r={hr * 0.7} fill="#fff" stroke="#111827" strokeWidth={1 / zoom} style={{ cursor: "copy" }} pointerEvents="all"
              onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); const n = splitEdge(rm, i); run([{ op: "updateRoom", roomId: rm.id, patch: { poly: n.poly, openings: n.openings, counters: n.counters } }]); say("Added a corner. Drag any square to reshape the room."); }}><title>Add a corner here</title></circle>; })}
            {poly.map((p, i) => <rect key={`v${i}`} x={p.x * k - hr} y={p.y * k - hr} width={hr * 2} height={hr * 2} fill="#111827" stroke="#fff" strokeWidth={1 / zoom} style={{ cursor: "move" }} pointerEvents="all"
              onPointerDown={(e) => { e.stopPropagation(); (e.currentTarget as Element).setPointerCapture(e.pointerId); setVdrag({ id: rm.id, i, at: rm.poly[i] }); }}
              onPointerMove={(e) => { if (vdrag?.id !== rm.id || vdrag.i !== i) return; const f = toFt(e); if (f) setVdrag({ id: rm.id, i, at: f }); }}
              onPointerUp={() => { if (vdrag?.id !== rm.id || vdrag.i !== i) return; const to = vdrag.at; setVdrag(null); if (dist(to, rm.poly[i]) > tolFt(2)) run([{ op: "updateRoom", roomId: rm.id, patch: { poly: rm.poly.map((q, j) => (j === i ? to : q)), confirmed: false } }]); }}
              onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); if (rm.poly.length <= 3) { say("A room needs at least three corners."); return; } const n = removeVertex(rm, i); run([{ op: "updateRoom", roomId: rm.id, patch: { poly: n.poly, openings: n.openings, counters: n.counters } }]); }}><title>Drag to move this corner. Right-click to remove it.</title></rect>)}
          </g>);
        })()}
        {boxEl}
        {mode.k === "wirearea" && mode.first && <circle cx={mode.first.x * k} cy={mode.first.y * k} r={5 / zoom} fill="#2563eb" pointerEvents="none" />}
        {mode.k === "trace" && mode.pts.length > 0 && <g pointerEvents="none"><polyline points={mode.pts.map(pt).join(" ")} fill="none" stroke="#0891b2" strokeWidth={2 / zoom} />{mode.pts.map((q, i) => <circle key={i} cx={q.x * k} cy={q.y * k} r={(i === 0 ? 5 : 3) / zoom} fill="#0891b2" />)}</g>}
        {legendRows && <g pointerEvents="none">{legendRows.map((row, i) => (legendSel === "all" || legendSel === i) ? row.hits.map((h, j) => <g key={`${i}-${j}`}><circle cx={h.x} cy={h.y} r={9 / zoom} fill="none" stroke={`hsl(${(i * 47) % 360} 90% 40%)`} strokeWidth={2.2 / zoom} /><circle cx={h.x} cy={h.y} r={1.6 / zoom} fill={`hsl(${(i * 47) % 360} 90% 40%)`} /></g>) : null)}</g>}
      </g>
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, fpu, zoom, mode, selDev, selCircuit, selRoom, showWires, layers, drag, vdrag, a.tool, planBox, page, legendRows, legendSel]);

  // ---------------------------------------------------------------- panel
  const Tabs = (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 3, marginBottom: 8 }}>
      {([["rooms", "Rooms"], ["devices", "Devices"], ["circuits", "Circuits"], ["service", "Service"], ["panel", "Panel"], ["output", "Estimate"], ["ask", "Ask"], ["setup", "Settings"]] as [Tab, string][]).map(([k, n]) => (
        <button key={k} className={`tbtn${tab === k ? " on" : ""}`} style={{ height: 26, padding: "0 8px" }} onClick={() => { setTab(k); setMode({ k: "none" }); }}>{n}</button>))}
    </div>
  );

  const layerBar = (
    <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", fontSize: 12, margin: "0 0 8px", padding: "4px 6px", background: "#f1f5f9", borderRadius: 4 }} title="Turn parts of the layout on the sheet on or off">
      <b>Layers</b>
      <label><input type="checkbox" checked={layers.rooms} onChange={(e) => setLayers({ ...layers, rooms: e.target.checked })} /> Rooms</label>
      <label><input type="checkbox" checked={layers.devices} onChange={(e) => setLayers({ ...layers, devices: e.target.checked })} /> Devices</label>
      <label><input type="checkbox" checked={wiresOn} onChange={(e) => setShowWires(e.target.checked ? "all" : "none")} /> Wiring</label>
      <label title="Dashed green: switch to the lights and fans it controls"><input type="checkbox" checked={layers.legs} onChange={(e) => setLayers({ ...layers, legs: e.target.checked })} /> Switch legs</label>
    </div>
  );

  const modeBar = mode.k !== "none" && (
    <div style={{ background: "#fef3c7", border: "1px solid #f59e0b", borderRadius: 4, padding: "5px 8px", margin: "0 0 8px", display: "flex", gap: 8, alignItems: "center" }}>
      <span className="grow">{mode.k === "add" ? `Click the plan to place: ${DEVICE_LABEL[mode.kind]}` : mode.k === "room" ? "Click inside a room to add it" : mode.k === "area" ? (mode.first ? "Click the opposite corner of the floor plan" : "Click one corner of the floor plan") : mode.k === "trace" ? `Click the room's corners (${mode.pts.length}). Click the first corner again to close.` : mode.k === "door" ? "Click a wall to add the opening" : mode.k === "counter" ? "Click kitchen walls where the countertop runs" : mode.k === "homerun" ? "Click the device the home run lands on" : mode.k === "wirearea" ? (mode.first ? "Click the opposite corner of the area to wire" : "Click one corner of the area whose devices you want wired together") : mode.k === "wire" ? (mode.circuitId ? `Wiring ${mode.circuitId}: click each device in the order the cable runs. The first device is the home run end. Click a device again to take it off.` : "Wire a circuit: click the first device (the one nearest the panel)") : mode.moving ? "Click the device to tie it in after" : "Click the device to move in the cable order"}</span>
      {mode.k === "trace" && mode.pts.length >= 3 && <button className="btn" onClick={() => finishTrace(mode.pts)}>Finish</button>}
      {mode.k === "wire" && mode.circuitId && <button className="btn" onClick={() => setMode({ k: "wire" })}>Start next circuit</button>}
      <button className="btn" onClick={() => setMode({ k: "none" })}>Done</button>
    </div>
  );

  const roomsTab = (
    <div>
      {!fpu && <p style={{ color: "#b45309" }}>This sheet has no scale yet. Set it first (calibrate on a known dimension, or type the printed scale) so the rooms and cable lengths come out in feet.</p>}
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <button className="btn" disabled={busy} onClick={() => void findRooms(true)}>{busy ? "Working…" : layout ? "Find rooms again" : "Find rooms on this page"}</button>
        <label className="muted" style={{ display: "flex", gap: 4, alignItems: "center", width: "100%" }}><input type="checkbox" checked={readDrawn} onChange={(e) => setReadDrawn(e.target.checked)} />Also read labels drawn as lines (slower, about a minute)</label>
        <button className={`btn${mode.k === "area" ? " on" : ""}`} onClick={() => setMode({ k: "area" })}>{planBox[page] ? "Reset plan area" : "Set plan area"}</button>
        {planBox[page] && <button className="btn" onClick={() => setPlanBox((b) => { const n = { ...b }; delete n[page]; return n; })}>Clear area</button>}
        <button className={`btn${mode.k === "room" ? " on" : ""}`} disabled={!fpu} onClick={() => setMode({ k: "room" })}>Click a room</button>
        <button className="btn" disabled={!fpu} onClick={() => setMode({ k: "trace", pts: [] })}>Trace a room</button>
        <button className="btn" disabled={!layout || !layout.rooms.length} title="Save a picture of each room's label so later plans find it without reading characters or an AI" onClick={() => { const n = a.learnLabels(layout!.rooms); setLibN(loadLib().length); say(n ? `Saved ${n} room labels to your library. Later plans will find them by picture.` : "Nothing to save: run Find rooms on this page first so the labels are known."); }}>Remember these labels</button>
        <button className="btn" disabled={!layout} onClick={() => setMode({ k: "door", kind: "door" })}>Add a door</button>
        <button className="btn" disabled={!layout} onClick={() => setMode({ k: "counter" })}>Mark counters</button>
      </div>
      <div className="muted" style={{ margin: "6px 0", display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>Label library: {libN} saved
        <button className="btn" style={{ height: 22 }} disabled={!libN} onClick={() => { const b = new Blob([exportLib(loadLib())], { type: "application/json" }); const u = URL.createObjectURL(b); const el = document.createElement("a"); el.href = u; el.download = "preconexa-label-library.json"; el.click(); URL.revokeObjectURL(u); }}>Export</button>
        <label className="btn" style={{ height: 22, display: "inline-flex", alignItems: "center" }}>Import<input type="file" accept="application/json" style={{ display: "none" }} onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (!f) return; const got = importLib(await f.text()); if (!got) { say("That file is not a label library."); return; } saveLib(addEntries(loadLib(), got)); setLibN(loadLib().length); say(`Imported ${got.length} labels.`); }} /></label>
        <button className="btn" style={{ height: 22 }} disabled={!libN} onClick={() => { if (confirm("Forget every saved label?")) { saveLib([]); setLibN(0); } }}>Forget</button></div>
      <AiLook look={look} />
      <p className="muted" style={{ margin: "6px 0" }}>Rooms are found where walls close, named from the plan's own text. On a sheet with several drawings or no readable labels, use Set plan area (two corners around the floor plan) first. Doors, exterior doors and counters are guesses until you check them.</p>
      {layout && layout.questions.length > 0 && <div style={{ background: "#eff6ff", border: "1px solid #bfdbfe", borderRadius: 4, padding: 6, margin: "6px 0" }}><b>Check these</b>{layout.questions.map((q) => <div key={q.id} style={{ marginTop: 3 }}>• {q.text}</div>)}</div>}
      {layout && layout.rooms.length > 0 && (() => {
        const flagged = layout.rooms.filter((r) => !r.confirmed && roomFlags(r, layout.rooms).length), done = layout.rooms.filter((r) => r.confirmed).length, chk = printed ? areaCheck(layout.rooms, printed.sf, layout.assumptions.outsideAreaFactor) : null;
        return (<div style={{ border: "1px solid #cbd5e1", borderRadius: 4, padding: 6, margin: "6px 0", background: "#f8fafc" }}>
          <div><b>{layout.rooms.length} rooms</b> · <span style={{ color: "#15803d" }}>{done} confirmed</span> · <span style={{ color: flagged.length ? "#b45309" : "#64748b" }}>{flagged.length} to check</span></div>
          {firstRead && done > 0 && (() => { const sc = scoreRooms(firstRead, layout.rooms.filter((r) => r.confirmed)); return <div className="muted" style={{ marginTop: 3 }}>Reading accuracy against your {done} confirmed rooms: {Math.round(sc.recall * 100)}% found, {Math.round(sc.typeAccuracy * 100)}% named right, shapes {Math.round(sc.meanIou * 100)}% match, area off {sc.areaErrPct}%.</div>; })()}
          {chk ? <div style={{ marginTop: 3, color: chk.ok ? "#15803d" : "#b45309" }}>{chk.ok ? "✓ " : "⚠ "}Rooms total about {Math.round(chk.outside).toLocaleString()} sq ft outside ({Math.round(chk.found).toLocaleString()} inside) against {printed!.sf.toLocaleString()} printed on the sheet: {chk.pct >= 0 ? "+" : ""}{chk.pct.toFixed(0)}%.{!chk.ok && (chk.pct < 0 ? " A room may be missing or cut short." : " Rooms may overlap or run past the walls.")}</div>
            : <div className="muted" style={{ marginTop: 3 }}>No printed floor area was found in this sheet's text (it may be drawn as lines). Type the area the sheet shows to check against it: <input type="number" min={100} max={20000} placeholder="sq ft" style={{ width: 70 }} onChange={(e) => { const v = Number(e.target.value); setPrinted(v >= 100 ? { sf: v, text: "typed" } : null); }} /></div>}
          <div style={{ display: "flex", gap: 6, marginTop: 5 }}>
            <button className="btn" onClick={() => { const ok = layout.rooms.filter((r) => !r.confirmed && !roomFlags(r, layout.rooms).length); ok.forEach((r) => run([{ op: "updateRoom", roomId: r.id, patch: { confirmed: true } }])); say(`Confirmed ${ok.length} rooms that looked right. ${flagged.length ? `${flagged.length} still need a look.` : "Every room is confirmed."}`); }}>Confirm rooms that look right</button>
            {flagged[0] && <button className="btn" onClick={() => setSelRoom(flagged[0].id)}>Go to first to check</button>}
          </div>
          <div className="muted" style={{ marginTop: 4 }}>Colors on the sheet match the list. Dashed outline = not confirmed. Click a room's name on the sheet or in the list, then drag its black squares to fix the boundary; click a white dot to add a corner, right-click a square to remove one.</div>
        </div>);
      })()}
      {layout?.rooms.map((r) => (
        <div key={r.id} className={`row${selRoom === r.id ? " on" : ""}`} style={{ display: "block", cursor: "pointer", borderLeft: `6px solid ${roomColor(layout.rooms, r.id)}` }} onClick={() => setSelRoom(r.id)}>
          <div style={{ display: "flex", gap: 4, marginBottom: 3, alignItems: "center" }}>
            {r.confirmed ? <span style={{ color: "#15803d", fontWeight: 600 }}>✓ Confirmed</span> : roomFlags(r, layout.rooms).length ? <span style={{ color: "#b45309", fontWeight: 600 }}>⚠ Check</span> : <span className="muted">Looks right</span>}
            <span className="grow" />
            <button className="btn" style={{ height: 22 }} onClick={(e) => { e.stopPropagation(); run([{ op: "updateRoom", roomId: r.id, patch: { confirmed: !r.confirmed } }]); }}>{r.confirmed ? "Unconfirm" : "Confirm"}</button>
          </div>
          {!r.confirmed && roomFlags(r, layout.rooms).map((w, i) => <div key={i} style={{ color: "#b45309", fontSize: 12 }}>• {w}</div>)}
          <div style={{ display: "flex", gap: 4 }}>
            <input style={{ flex: 1, minWidth: 0 }} value={r.name} onChange={(e) => run([{ op: "updateRoom", roomId: r.id, patch: { name: e.target.value } }])} />
            <select value={r.type} onChange={(e) => { const type = e.target.value as RoomType; if (r.src) { savePrefs(learnType(loadPrefs(), r.src, type)); setTaught((n) => n + 1); } run([{ op: "setRoomType", roomId: r.id, type }]); }}>{ROOM_TYPES.map((x) => <option key={x}>{x}</option>)}</select>
            {multiUnit && <select title="Dwelling unit: each unit has its own panel" value={r.unit ?? 0} onChange={(e) => run([{ op: "updateRoom", roomId: r.id, patch: { unit: Number(e.target.value) } }])}>{unitParts.map((u) => <option key={u.unit} value={u.unit}>Unit {u.unit}</option>)}</select>}
            <button className="tbtn" title="Delete room (a room that came from a plan label also teaches it that label is not a room)" onClick={() => { if (r.src) { savePrefs(learnIgnore(loadPrefs(), r.src)); setTaught((n) => n + 1); } run([{ op: "deleteRoom", roomId: r.id }]); }}>✕</button>
          </div>
          <div className="muted">{Math.round(area(r.poly))} sq ft · {r.openings.length} openings{r.type === "garage" ? " · bays " : ""}{r.type === "garage" && <input type="number" min={1} max={4} style={{ width: 40 }} value={r.bays ?? Math.max(1, Math.round(area(r.poly) / 200))} onChange={(e) => run([{ op: "updateRoom", roomId: r.id, patch: { bays: Number(e.target.value) || 1 } }])} />}</div>
          {selRoom === r.id && r.openings.map((o, i) => (
            <div key={i} style={{ display: "flex", gap: 4, marginTop: 2 }}>
              <select value={o.kind} onChange={(e) => run([{ op: "updateRoom", roomId: r.id, patch: { openings: r.openings.map((x, j) => (j === i ? { ...x, kind: e.target.value as Opening["kind"] } : x)) } }])}>{["door", "opening", "exterior", "garage-overhead"].map((x) => <option key={x}>{x}</option>)}</select>
              <span className="muted grow">wall {o.edge + 1}, {o.width} ft</span>
              <button className="tbtn" onClick={() => run([{ op: "updateRoom", roomId: r.id, patch: { openings: r.openings.filter((_, j) => j !== i) } }])}>✕</button>
            </div>))}
        </div>))}
      {layout && <div style={{ marginTop: 8 }}><button className="btn" onClick={() => run([{ op: "regenerate" }])}>Rebuild devices from the rooms</button> <button className="btn" title="Use the count markers on this page (named with the device type) as the devices, with nothing generated on top, then build the circuits, panel directory and home runs from them." onClick={() => {
          const counts = t.measurements.filter((m) => m.kind === "count" && m.page === page && !isResi(m)).flatMap((m) => m.pts.map((p) => ({ label: m.label, at: p })));
          if (!counts.length) { a.say("There are no count markers on this page. Count the plan's symbols with the Count tool (or click one symbol and auto-match the rest), name each count for what it is, such as Duplex receptacle or Ceiling fan, then press this again."); return; }
          const r = layoutFromCounts(layout.rooms, counts, fpu ?? 1, layout.assumptions);
          setLayout(r.layout); a.say(`Built the layout from ${r.used} counted devices on this page.${r.unnamed.length ? ` Left out, not a device type I know: ${r.unnamed.join(", ")}.` : ""} Circuits, the panel directory and home runs come from those devices alone.`);
        }}>Build from my counts of the plan</button> <button className="btn" disabled={!a.legendCount} title="Reads this sheet's electrical legend (the words and counts, with OCR), finds every copy of each legend symbol on the plan, and builds the layout from them with nothing generated on top." onClick={async () => {
          a.say("Looking for the electrical legend on this page…");
          const rd = await a.legendCount!();
          if (!rd) { a.say("I couldn't find a ruled legend table (rows with a description, a count and a symbol) on this page."); return; }
          setLegendRows(rd.rows.map((row) => ({ ...row, want: "", kind: kindOfDesc(row.desc) })));
          a.say("Read the legend. Type the right count in the blank beside any row that is wrong (0 leaves a row out), then press Build from these counts.");
        }}>Count the legend symbols (OCR)</button> <label style={{ fontSize: 12, marginLeft: 8 }}><input type="checkbox" checked={layout.assumptions.onlyCheckedRooms !== false} onChange={(e) => run([{ op: "setAssumption", key: "onlyCheckedRooms", value: e.target.checked }, { op: "regenerate" }])} /> Only place devices in rooms that are confirmed or have no warning</label>
        {legendRows && <div style={{ marginTop: 8, fontSize: 12 }}>
          <div style={{ marginBottom: 4 }}>Click a row to circle all of its matches on the plan, exactly as found (nothing trimmed). <button className="tbtn" onClick={() => setLegendSel(legendSel === "all" ? null : "all")}>{legendSel === "all" ? "Hide all" : "Show all"}</button></div>
          <table style={{ width: "100%", borderCollapse: "collapse" }}><thead><tr style={{ textAlign: "left" }}><th>Legend row</th><th title="The count printed in the legend">Legend says</th><th title="Copies of the symbol I found on the plan">I found</th><th title="Your count. Blank uses the legend's count when I found more than it says.">Your count</th></tr></thead><tbody>
            {legendRows.map((row, i) => <tr key={i} onClick={() => setLegendSel(legendSel === i ? null : i)} title="Click to circle every match for this row on the plan" style={{ borderTop: "1px solid #ddd", opacity: row.kind ? 1 : 0.5, cursor: "pointer", background: legendSel === i ? "#fef9c3" : undefined }}>
              <td><span style={{ color: `hsl(${(i * 47) % 360} 90% 40%)` }}>●</span> {row.desc || "(unread)"}{!row.kind && <span className="muted"> · not a device I know</span>}</td>
              <td>{row.legendCount ?? "?"}</td>
              <td>{row.hits.length}</td>
              <td><input type="number" min={0} onClick={(e) => e.stopPropagation()} style={{ width: 56 }} value={row.want} placeholder={row.legendCount != null ? String(Math.min(row.legendCount, row.hits.length)) : String(row.hits.length)} onChange={(e) => setLegendRows((rs) => rs && rs.map((r, j) => j === i ? { ...r, want: e.target.value } : r))} /></td>
            </tr>)}
          </tbody></table>
          <button className="btn" style={{ marginTop: 6 }} onClick={() => {
            const f = fpu ?? 1, xs = layout.rooms.flatMap((r) => r.poly.map((p) => p.x)), ys = layout.rooms.flatMap((r) => r.poly.map((p) => p.y));
            const inBox = (h: { x: number; y: number }) => h.x * f >= Math.min(...xs) - 3 && h.x * f <= Math.max(...xs) + 3 && h.y * f >= Math.min(...ys) - 3 && h.y * f <= Math.max(...ys) + 3;
            const counts: { label: string; at: { x: number; y: number } }[] = [], lines: string[] = [], skipped: string[] = [];
            for (const row of legendRows) {
              if (!row.kind) { skipped.push(row.desc); continue; }
              const mine = row.want.trim() === "" ? null : Math.max(0, Math.floor(Number(row.want)));
              const cap = mine ?? row.legendCount;
              let hits = [...row.hits].sort((p, q) => Number(inBox(q)) - Number(inBox(p)) || q.score - p.score);
              if (cap != null && hits.length > cap) hits = hits.slice(0, cap);
              lines.push(`${row.desc}: ${hits.length}${mine != null ? " (your count)" : ""}`);
              for (const h of hits) counts.push({ label: row.desc, at: { x: h.x, y: h.y } });
            }
            if (!counts.length) { a.say("No devices to build from. Fill in the counts first."); return; }
            const r = layoutFromCounts(layout.rooms, counts, f, layout.assumptions);
            r.layout.notes.unshift(`Counted from this sheet's own legend: ${lines.join("; ")}.${skipped.length ? ` Not a device type I know, left out: ${skipped.join(", ")}.` : ""}`);
            setLayout(r.layout); a.say(`Built the layout from the legend counts: ${r.used} devices. Circuits, panel directory and home runs come from those devices alone.`);
          }}>Build from these counts</button> <button className="tbtn" onClick={() => { setLegendRows(null); setLegendSel(null); }}>Close</button>
        </div>}
      </div>}
      {(() => { void taught; const n = prefCount(loadPrefs()); return n > 0 ? <div className="muted" style={{ marginTop: 6 }}>Remembered from your corrections: {n} {n === 1 ? "label" : "labels"}. They apply the next time you find rooms. <button className="tbtn" onClick={() => { savePrefs(emptyPrefs()); setTaught((x) => x + 1); }}>Forget them</button></div> : null; })()}
    </div>
  );

  const selDevice = layout?.devices.find((d) => d.id === selDev);
  const selDeviceCircuit = layout?.circuits.find((c) => c.deviceIds.includes(selDev ?? ""));
  const free = layout ? unassigned(layout) : [];
  const devicesTab = !layout ? <p className="muted">Find rooms first, then devices are placed from them.</p> : (
    <div>
      <h4 className="sec" style={{ marginTop: 0 }}>Add a device</h4>
      <div style={{ display: "flex", gap: 3, flexWrap: "wrap" }}>{PALETTE.map((k) => <button key={k} className={`btn${mode.k === "add" && mode.kind === k ? " on" : ""}`} style={{ height: 24, padding: "0 6px" }} onClick={() => setMode({ k: "add", kind: k })} title={DEVICE_LABEL[k]}><SymbolIcon kind={k} size={20} /></button>)}</div>
      <label style={{ display: "flex", gap: 6, alignItems: "center", margin: "4px 0" }} title="Receptacles, switches and other wall devices jump to the nearest wall and turn to face it, both when you place them and when you drag them."><input type="checkbox" checked={snapWalls} onChange={(e) => setSnapWalls(e.target.checked)} /> Snap wall devices to walls</label>
      {mode.k === "add" && <div className="muted" style={{ margin: "2px 0 4px" }}>Next one turns {addRot}° (in the open). <button className="tbtn" title="Turn left (the [ key)" onClick={() => setAddRot((v) => normDeg(v - 90))}>⟲</button> <button className="tbtn" title="Turn right (the ] key)" onClick={() => setAddRot((v) => normDeg(v + 90))}>⟳</button></div>}
      <p className="muted">Pick a type, then click the plan. Drag any device to move it. Click one to edit. Press [ or ] to turn the selected device.</p>
      {selDevice ? (
        <div style={{ border: "1px solid var(--line)", borderRadius: 4, padding: 6 }}>
          <b>{DEVICE_LABEL[selDevice.kind]}</b> <span className="muted">in {layout.rooms.find((r) => r.id === selDevice.roomId)?.name}</span>
          <div className="muted" style={{ margin: "2px 0 6px" }}>{selDevice.reason}{selDevice.cite ? ` (${selDevice.cite})` : ""}{selDevice.assumed ? " · assumed" : ""}</div>
          <div className="field"><label>Type</label><select value={selDevice.kind} onChange={(e) => run([{ op: "updateDevice", id: selDevice.id, patch: { kind: e.target.value as DeviceKind } }])}>{DEVICE_KINDS.map((k) => <option key={k} value={k}>{DEVICE_LABEL[k]}</option>)}</select></div>
          <div className="field"><label>Label</label><input value={selDevice.label ?? ""} placeholder="Range, Dryer, Fridge…" onChange={(e) => run([{ op: "updateDevice", id: selDevice.id, patch: { label: e.target.value } }])} /></div>
          <div className="field"><label>Rotate</label>
            <span style={{ display: "inline-flex", gap: 4, alignItems: "center" }}>
              <button className="btn" title="Turn 90° left ( [ )" onClick={() => run([{ op: "rotateDevice", id: selDevice.id, by: -90 }])}>⟲ 90°</button>
              <button className="btn" title="Turn 90° right ( ] )" onClick={() => run([{ op: "rotateDevice", id: selDevice.id, by: 90 }])}>⟳ 90°</button>
              <input type="number" style={{ width: 56 }} value={selDevice.rot ?? 0} min={0} max={359} step={15} onChange={(e) => run([{ op: "rotateDevice", id: selDevice.id, to: Number(e.target.value) || 0 }])} />°
              {isWallKind(selDevice.kind) && <button className="btn" title="Move it onto the nearest wall and turn it to face it" onClick={() => { const h = wallSnap(layout.rooms, selDevice.at, 6); if (h) run([{ op: "moveDevice", id: selDevice.id, at: h.at, rot: h.rot }]); else say("No wall within reach of that device."); }}>Snap to wall</button>}
            </span></div>
          <div className="field"><label>Circuit</label><select value={selDeviceCircuit?.id ?? ""} onChange={(e) => run([{ op: "moveToCircuit", deviceId: selDevice.id, circuitId: e.target.value }])}><option value="">(none)</option>{layout.circuits.map((c) => <option key={c.id} value={c.id}>{c.id} {c.name}</option>)}<option value="new">New circuit</option></select></div>
          <div style={{ display: "flex", gap: 6 }}><button className="btn" onClick={() => { run([{ op: "deleteDevice", id: selDevice.id }]); setSelDev(null); }}>Delete device</button></div>
        </div>) : <p className="muted">Nothing selected.</p>}
      {free.length > 0 && <p style={{ color: "#b45309" }}>{free.length} device{free.length === 1 ? " is" : "s are"} not on a circuit. <button className="btn" onClick={() => run([{ op: "autoCircuits" }])}>Auto circuits</button></p>}
      <p className="muted">{layout.devices.length} devices · {layout.devices.filter((d) => d.assumed).length} depend on an assumption (dashed ring)</p>
    </div>
  );

  const circuitsTab = !layout ? <p className="muted">Find rooms first.</p> : (
    <div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
        <button className={`btn${mode.k === "wire" ? " on" : ""}`} title="Click devices on the plan, in order, to make a circuit. The panel directory updates by itself." onClick={() => { setTab("circuits"); setMode({ k: "wire" }); say("Click the first device of the circuit, then each next device in the order the cable runs."); }}>Wire a circuit on the plan</button>
        <button className={`btn${mode.k === "wirearea" ? " on" : ""}`} title="Click two corners around some devices. They are wired together: one circuit per kind of load, cable running nearest to nearest from the panel." onClick={() => { setTab("circuits"); setMode({ k: "wirearea" }); say("Click one corner of the area whose devices you want wired together."); }}>Wire an area</button>
        <button className="btn" title="Circuit only the devices you placed yourself, the way Auto circuits would, and leave the rest alone." disabled={!layout.devices.some((d) => d.id.startsWith("m-"))} onClick={() => { const r = run([{ op: "autoWirePlaced" }]); if (r) say("Wired the devices you placed into circuits of their own."); }}>Auto-wire my devices</button>
        <button className="btn" onClick={() => { if (layout.circuits.some((c) => !c.custom && (c.orderLocked || c.nameEdited)) && !confirm("Rebuild the automatic circuits? Their tie-in orders and names will be lost. Circuits you made yourself are kept.")) return; run([{ op: "autoCircuits" }]); }}>Auto circuits</button>
        <select value={showWires} onChange={(e) => setShowWires(e.target.value as typeof showWires)}><option value="selected">Show selected circuit's cable</option><option value="all">Show all cable</option><option value="none">Hide cable</option></select>
      </div>
      <div style={{ border: "1px solid var(--line)", borderRadius: 4, padding: 6, margin: "6px 0" }}>
        <b>Make your own circuit</b>
        <div style={{ display: "flex", gap: 4, flexWrap: "wrap", margin: "4px 0" }}>
          <input style={{ flex: 1, minWidth: 110 }} placeholder="Name, e.g. Garage bench" value={newC.name} onChange={(e) => setNewC({ ...newC, name: e.target.value })} />
          <select value={newC.type} onChange={(e) => { const type = e.target.value as typeof newC.type; setNewC({ ...newC, type, amps: type === "lighting" ? 15 : type === "dedicated240" ? 30 : 20 }); }}>
            <option value="general">Receptacles 120 V</option><option value="lighting">Lighting 120 V</option><option value="dedicated120">Dedicated 120 V</option><option value="dedicated240">Dedicated 240 V</option></select>
          <select value={newC.amps} onChange={(e) => setNewC({ ...newC, amps: Number(e.target.value) })}>{[15, 20, 30, 40, 50, 60].map((n) => <option key={n} value={n}>{n}A</option>)}</select>
          <button className="btn on" onClick={() => {
            const before = new Set(layout.circuits.map((c) => c.id));
            const volts = newC.type === "dedicated240" ? 240 : 120, kind = newC.type === "lighting" ? "lighting" : newC.type.startsWith("dedicated") ? "dedicated" : "general";
            const nl = run([{ op: "addCircuit", name: newC.name, amps: newC.amps, volts, kind }]);
            const made = nl?.circuits.find((c) => !before.has(c.id));
            if (made) { setSelCircuit(made.id); setMode({ k: "wire", circuitId: made.id }); setNewC({ ...newC, name: "" }); say(`${made.id} made. Click devices on the plan in the order the cable runs; the first one is the home run end.`); }
          }}>Add and wire it</button>
        </div>
        <span className="muted">Then click devices on the plan in cable order. Click a device again to take it off. Your circuits are kept when you press Auto circuits.</span>
      </div>
      <p className="muted" style={{ margin: "6px 0" }}>Pick a circuit, then choose where its home run lands or change the order it is tied in. Cable length updates as you go.</p>
      {layout.circuits.map((c) => <CircuitRow key={c.id} c={c} layout={layout} sel={selCircuit === c.id} onSel={() => setSelCircuit(c.id)} run={run} setMode={setMode} mode={mode} setSelDev={setSelDev} />)}
    </div>
  );

  // One service per dwelling unit: a duplex or multi-unit plan shows a load calc, schedule and schematic for each unit.
  const services = unitParts.map((p) => { const ulc = loadCalc(p.layout, { unit: multiUnit }); return { unit: p.unit, lay: p.layout, lc: ulc, dir: buildSchedule(p.layout, ulc.panelSpaces) }; });
  const lc = services[0]?.lc ?? null;
  const dir = services[0]?.dir ?? null;
  const serviceBlock = (lc: NonNullable<typeof services[number]["lc"]>) => (
    <div>
      <table className="qty"><tbody>
        {lc.lines.map((x) => <tr key={x.label} title={`${x.note} (${x.cite})`}><td>{x.label}</td><td style={{ textAlign: "right" }}>{x.va.toLocaleString()} VA</td></tr>)}
        <tr><td><b>Total connected</b></td><td style={{ textAlign: "right" }}><b>{lc.subtotalVA.toLocaleString()} VA</b></td></tr>
        <tr><td>First {lc.firstKva} kVA of general loads at 100%</td><td style={{ textAlign: "right" }}>{lc.firstVA.toLocaleString()}</td></tr>
        <tr><td>Remainder at 40%</td><td style={{ textAlign: "right" }}>{Math.round(lc.remainderVA).toLocaleString()}</td></tr>
        {lc.hvacVA + (lc.firstKva < 10 ? lc.evVA : 0) > 0 && <tr><td>{`Heating or cooling${lc.firstKva < 10 && lc.evVA > 0 ? " and EV charger" : ""}, added in full`}</td><td style={{ textAlign: "right" }}>{Math.round(lc.hvacVA + (lc.firstKva < 10 ? lc.evVA : 0)).toLocaleString()}</td></tr>}
        <tr><td><b>Demand</b></td><td style={{ textAlign: "right" }}><b>{lc.demandVA.toLocaleString()} VA = {lc.demandAmps} A</b></td></tr>
        <tr><td><b>Service size</b></td><td style={{ textAlign: "right" }}><b>{lc.serviceAmps} A</b></td></tr>
        <tr><td>Panel spaces</td><td style={{ textAlign: "right" }}>{lc.spacesUsed} used of {lc.panelSpaces}</td></tr>
      </tbody></table>
      {lc.notes.map((n, i) => <p key={i} className="muted" style={{ margin: "6px 0" }}>{n}</p>)}
      <p className="muted">Based on {lc.areaSf} sq ft. Change fixtures and appliances in Settings; the load, service size and panel update.</p>
    </div>
  );
  const serviceTab = !layout || !lc ? <p className="muted">Find rooms first.</p> : (
    <div>
      {multiUnit && <p className="muted">{services.length} dwelling units, one kitchen each. Each has its own service, panel and meter position on a group meter.</p>}
      {services.map((u) => <div key={u.unit}>{multiUnit && <h4 className="sec">Unit {u.unit}</h4>}{serviceBlock(u.lc)}</div>)}
    </div>
  );

  const panelBlock = (layout: NonNullable<typeof services[number]["lay"]>, dir: NonNullable<typeof services[number]["dir"]>, unit: number) => {
    const name = `${a.projectName || "residential"}${unit ? `-unit-${unit}` : ""}`;
    const svg = circuitSchematicSvg(layout, dir, { title: `${a.projectName || "Residential"}${unit ? ` unit ${unit}` : ""} circuiting schematic` });
    const lastRow = Math.max(...dir.slots.filter((s) => s.circuitId).map((s) => Math.ceil(s.n / 2)), 1) + 2;
    const cellOf = (s: (typeof dir.slots)[number]) => s.circuitId ? (s.continued ? "↓ 2-pole" : `${s.amps}A ${s.label}${s.protection !== "Standard" ? ` [${s.protection}]` : ""}`) : "SPARE";
    const savePdf = async (preview: boolean) => {
      try {
        const bytes = await directoryPdf(dir, { letterhead: lh, project: a.projectName || undefined, unit: unit ? `Unit ${unit}` : undefined, circuits: layout.circuits, title: "Panel Directory", code: `Laid out to the ${editionOf(layout.assumptions)} NEC` });
        const u = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
        if (preview) window.open(u, "_blank");
        else { const el = document.createElement("a"); el.href = u; el.download = `${name}-panel-directory.pdf`; el.click(); }
        setTimeout(() => URL.revokeObjectURL(u), 60000);
        if (!lh.company) say("The PDF has no company name yet. Fill in the letterhead above the buttons, then download again.");
      } catch { say("Could not build the PDF."); }
    };
    const saveSvg = () => { const x = document.createElement("a"); x.href = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" })); x.download = `${name}-circuit-schematic.svg`; x.click(); URL.revokeObjectURL(x.href); };
    const printSvg = () => { const w = window.open("", "_blank"); if (!w) return; w.document.title = `${name} circuiting schematic`; w.document.body.style.margin = "0"; w.document.body.innerHTML = svg; setTimeout(() => w.print(), 300); };
    return (
      <div>
        <p className="muted">Panel schedule built from the circuits as they are tied together. Two-pole breakers sit at the top; single-pole circuits are placed to balance the two legs. Loads are planning estimates from Settings.</p>
        <table className="qty" style={{ fontSize: 12 }}><tbody>
          <tr><th>Leg</th><th style={{ textAlign: "left" }}>Odd side</th><th>VA</th><th style={{ textAlign: "left" }}>Even side</th><th>VA</th></tr>
          {dir.rows.slice(0, lastRow).map((r) => (
            <tr key={r.row}><td>{r.leg}</td>{[r.left, r.right].map((s, i) => [
              <td key={`n${i}`} style={{ color: s.circuitId ? undefined : "#94a3b8", fontStyle: s.continued ? "italic" : undefined }}><b>{s.n}</b> {cellOf(s)}</td>,
              <td key={`v${i}`} style={{ textAlign: "right", color: "#64748b" }}>{s.va ? s.va.toLocaleString() : ""}</td>])}</tr>))}
        </tbody></table>
        <p className="muted">Leg A {dir.legA.toLocaleString()} VA · Leg B {dir.legB.toLocaleString()} VA · {dir.imbalancePct}% apart · {dir.used} of {dir.spaces} spaces used · {dir.spare} spare</p>
        {dir.warnings.map((w, i) => <p key={i} style={{ color: "#b45309", margin: "2px 0" }}>{w}</p>)}
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <button className="btn on" title="A PDF on your company letterhead, with the panel directory and the circuit detail" onClick={() => void savePdf(false)}>Download directory (PDF)</button>
          <button className="btn" onClick={() => void savePdf(true)}>Preview PDF</button>
          <button className="btn" onClick={() => void navigator.clipboard?.writeText(directoryText(dir))}>Copy directory</button>
          <button className="btn" onClick={() => download(`${name}-panel-directory.txt`, directoryText(dir))}>Text file</button>
          <button className="btn" onClick={() => download(`${name}-panel-schedule.csv`, scheduleCsv(dir))}>Schedule CSV</button>
          <button className="btn" onClick={saveSvg}>Schematic SVG</button>
          <button className="btn" onClick={printSvg}>Print schematic</button>
        </div>
        <h4 className="sec">Circuiting schematic</h4>
        <div style={{ overflow: "auto", maxHeight: 420, border: "1px solid #e2e8f0", background: "#fff" }} dangerouslySetInnerHTML={{ __html: svg }} />
      </div>
    );
  };
  const onLogo = (f: File | undefined) => {
    if (!f) return;
    const url = URL.createObjectURL(f), img = new Image();
    img.onload = () => {
      const k = Math.min(1, 700 / Math.max(img.width, img.height)), c = document.createElement("canvas"); c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
      c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height); setLh({ ...lh, logo: c.toDataURL("image/png") }); URL.revokeObjectURL(url);
    };
    img.onerror = () => { URL.revokeObjectURL(url); say("Could not read that image. Use a PNG or JPG."); };
    img.src = url;
  };
  const lhField = (k: keyof Omit<Letterhead, "logo" | "accent">, label: string, ph?: string) => <div className="field"><label>{label}</label><input value={lh[k]} placeholder={ph} onChange={(e) => setLh({ ...lh, [k]: e.target.value })} /></div>;
  const letterheadEditor = (
    <details open={lhOpen} onToggle={(e) => setLhOpen((e.currentTarget as HTMLDetailsElement).open)} style={{ border: "1px solid var(--line)", borderRadius: 4, padding: "4px 8px", margin: "0 0 8px" }}>
      <summary style={{ cursor: "pointer" }}><b>Company letterhead</b> <span className="muted">for the directory PDF{lh.company ? ` · ${lh.company}` : ""}</span></summary>
      {lhField("company", "Company", "Your Company Electric")}
      {lhField("tagline", "Tagline", "Licensed and insured")}
      <div className="field"><label>Address</label><textarea rows={2} value={lh.address} placeholder={"123 Main St\nGreen Bay, WI 54301"} onChange={(e) => setLh({ ...lh, address: e.target.value })} /></div>
      {lhField("phone", "Phone", "(555) 555-0123")}
      {lhField("email", "Email")}
      {lhField("website", "Website")}
      {lhField("license", "License no.")}
      {lhField("footer", "Footer line", "Thank you for your business")}
      <div className="field"><label>Color</label><input type="color" value={lh.accent} onChange={(e) => setLh({ ...lh, accent: e.target.value })} style={{ width: 44, padding: 0 }} /></div>
      <div className="field"><label>Logo</label><span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
        {lh.logo && <img src={lh.logo} alt="logo" style={{ maxHeight: 34, maxWidth: 110, border: "1px solid var(--line)", background: "#fff" }} />}
        <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={(e) => { onLogo(e.target.files?.[0]); e.target.value = ""; }} />
        {lh.logo && <button className="btn" onClick={() => setLh({ ...lh, logo: undefined })}>Remove</button>}</span></div>
      <p className="muted" style={{ margin: "2px 0 4px" }}>Saved in this browser, so you only enter it once.</p>
    </details>
  );
  const panelTab = !layout || !dir ? <p className="muted">Find rooms first.</p> : (
    <div>{letterheadEditor}{services.map((u) => <div key={u.unit}>{multiUnit && <h4 className="sec">Unit {u.unit} panel</h4>}{panelBlock(u.lay, u.dir, multiUnit ? u.unit : 0)}</div>)}</div>
  );

  const out = layout ? layoutOutputs(layout) : null;
  const estm = out ? quickEstimate(out, estSet) : null;
  const money = (n: number) => `$${Math.round(n).toLocaleString()}`;
  const setUnit = (label: string, k: "mat" | "hrs", v: number, cur: { mat: number; hrs: number }) => saveEst({ ...estSet, book: { ...estSet.book, [label]: { ...cur, [k]: Number.isFinite(v) ? v : 0 } } });
  const estNum = (v: number, on: (n: number) => void, w = 54) => <input type="number" min={0} step="any" value={v} onChange={(e) => on(parseFloat(e.target.value))} style={{ width: w, textAlign: "right" }} />;
  const outputTab = !layout || !out || !estm ? <p className="muted">Find rooms first.</p> : (
    <div>
      {out.warnings.slice(0, 6).map((w, i) => <p key={i} style={{ color: "#b45309", margin: "2px 0" }}>{w}</p>)}
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", margin: "4px 0" }}>
        <label>Labor $/hr {estNum(estSet.laborRate, (n) => saveEst({ ...estSet, laborRate: n || 0 }))}</label>
        <label>Overhead % {estNum(estSet.overheadPct, (n) => saveEst({ ...estSet, overheadPct: n || 0 }), 44)}</label>
        <label>Profit % {estNum(estSet.profitPct, (n) => saveEst({ ...estSet, profitPct: n || 0 }), 44)}</label>
        {Object.keys(estSet.book).length > 0 && <button className="btn" onClick={() => saveEst({ ...estSet, book: {} })}>Reset unit prices</button>}
      </div>
      {(["Devices", "Boxes and plates", "Wire", "Breakers", "Panel"] as const).map((s) => (
        <div key={s}><h4 className="sec">{s}</h4><table className="qty" style={{ fontSize: 12 }}><tbody>
          <tr><th style={{ textAlign: "left" }}>Item</th><th>Qty</th><th>$/unit</th><th>Hrs/unit</th><th>Line</th></tr>
          {estm.lines.filter((r) => r.section === s).map((r) => {
            const row = out.rows.find((x) => x.label === r.label && x.section === s);
            return (<tr key={r.label} title={row?.note}><td>{r.label}</td><td style={{ textAlign: "right" }}>{r.qty.toLocaleString()} {r.unit}</td>
              <td style={{ textAlign: "right" }}>{estNum(r.mat, (n) => setUnit(r.label, "mat", n, r))}</td>
              <td style={{ textAlign: "right" }}>{estNum(r.hrs, (n) => setUnit(r.label, "hrs", n, r), 48)}</td>
              <td style={{ textAlign: "right" }}>{money(r.matTotal + r.hrsTotal * estSet.laborRate)}</td></tr>);
          })}</tbody></table></div>))}
      <h4 className="sec">Budget estimate</h4>
      <table className="qty"><tbody>
        <tr><td>Material</td><td style={{ textAlign: "right" }}>{money(estm.material)}</td></tr>
        <tr><td>Labor, {estm.hours.toLocaleString()} hrs at {money(estSet.laborRate)}/hr</td><td style={{ textAlign: "right" }}>{money(estm.labor)}</td></tr>
        <tr><td>Overhead {estSet.overheadPct}%</td><td style={{ textAlign: "right" }}>{money(estm.overhead)}</td></tr>
        <tr><td>Profit {estSet.profitPct}%</td><td style={{ textAlign: "right" }}>{money(estm.profit)}</td></tr>
        <tr><td><b>Total</b></td><td style={{ textAlign: "right" }}><b>{money(estm.total)}</b></td></tr>
      </tbody></table>
      {estm.unpriced.length > 0 && <p style={{ color: "#b45309", margin: "2px 0" }}>No starter price for {estm.unpriced.join(", ")}. Type one in.</p>}
      <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>
        <button className="btn" disabled={!fpu} onClick={() => { if (!fpu) return; apply((x) => applyToTakeoff(x, layout, page, fpu)); say(`Quantities are now takeoff markups on layers named Residential. They update as you edit. Use Send to Preconexa to bring them into an estimate.`); }}>{syncOn ? "Refresh takeoff markups" : "Put quantities on the takeoff"}</button>
        <button className="btn" onClick={() => download(`${a.projectName || "residential"}-estimate-quantities.csv`, outputsCsv(out))}>Quantities CSV</button>
        <button className="btn" onClick={() => download(`${a.projectName || "residential"}-budget-estimate.csv`, estimateCsv(estm, estSet))}>Budget CSV</button>
      </div>
      <p className="muted" style={{ marginTop: 6 }}>{syncOn ? "Takeoff markups are on and follow your edits." : "Not on the takeoff yet."} The budget uses starter prices (fixtures by owner) that you can change here; they stay on this device. For the bid, Send to Preconexa prices the same rows from your own pricebook.</p>
    </div>
  );

  /** Typed changes with fixed rules. What they can't read goes to the AI chat when it's connected. */
  const things: Thing[] = DEVICE_KINDS.map((k) => ({ key: k, wall: isWallKind(k), names: [DEVICE_LABEL[k], ...(SAY[k] ?? [])] }));
  const tell = (text: string) => {
    if (!layout) return { ok: false, msg: "Find the rooms first." }; const r = sayText(text, things, layout.rooms, null);
    if ("error" in r) { if (a.embedded && /didn't find a device/.test(r.error)) { setTab("ask"); setDraft(text); return { ok: false, msg: "That one needs the AI helper. It's ready in the Ask tab. Press Send there." }; } return { ok: false, msg: r.error }; }
    const ops: Op[] = [], did: string[] = [], put: { [room: string]: Pt[] } = {}; for (const s of r) {
      if (s.do === "rename") { ops.push({ op: "updateRoom", roomId: s.room, patch: { name: s.to } }); did.push(`renamed it ${s.to}`); continue; } const th = things.find((x) => x.key === s.key)!; let n = 0;
      for (const id of s.rooms) { const room = layout.rooms.find((x) => x.id === id)!, here = layout.devices.filter((d) => d.roomId === id); if (s.do === "remove") { const l = here.filter((d) => d.kind === s.key).slice(0, s.n ?? undefined); l.forEach((d) => ops.push({ op: "deleteDevice", id: d.id })); n += l.length; continue; } const near = here.filter((d) => isWallKind(d.kind) === th.wall).map((d) => d.at); const got = spotsIn(room, s.n, th.wall, [...near, ...(put[id] ?? [])]); (put[id] ??= []).push(...got.map((g) => g.at)); got.forEach((g) => ops.push({ op: "addDevice", kind: s.key as DeviceKind, at: g.at, roomId: id, ...(g.rot === undefined ? {} : { rot: g.rot }) })); n += got.length; }
      did.push(`${s.do === "add" ? "added" : "removed"} ${n} ${DEVICE_LABEL[s.key as DeviceKind].toLowerCase()}${n === 1 ? "" : "s"}`);
    }
    if (!ops.length) return { ok: false, msg: "There was nothing like that to change." }; run(ops); const m = did.join(", "); return { ok: true, msg: `${m.charAt(0).toUpperCase()}${m.slice(1)}. Drag any of them to move it. Ctrl+Z takes it back.` };
  };
  async function send() {
    const text = draft.trim(); if (!text || !layout || busy) return;
    setDraft(""); setBusy(true); setProposal(null);
    const mine = [...chat, { role: "user" as const, content: text }]; setChat(mine);
    try {
      const reply = await a.askAI(buildMessages(layout, text, chat));
      const parsed = parseReply(reply);
      setChat([...mine, { role: "assistant", content: parsed.message || "(no message)" }]);
      if (parsed.ops.length) setProposal({ ops: parsed.ops, preview: previewOps(layout, parsed.ops), dropped: parsed.dropped }); else if (parsed.dropped.length) say(parsed.dropped.join(" "));
    } catch (e) { setChat([...mine, { role: "assistant", content: `I could not reach the assistant: ${(e as Error).message}` }]); } finally { setBusy(false); }
  }
  const askTab = !layout ? <p className="muted">Find rooms first.</p> : (
    <div>
      {!a.embedded && <p style={{ color: "#b45309" }}>The chat runs through Preconexa's AI connection, so open this tool from the Takeoff page inside Preconexa (an organization with the AI Connect add-on and a saved key).</p>}
      <p className="muted">Ask about the layout or the code, or tell it what to change: "make the garage three bays", "add an EV charger", "put the panel in the garage", "gas range and dryer", "move the dryer circuit's home run to the laundry". It proposes changes; nothing is applied until you accept.</p>
      <div style={{ maxHeight: 260, overflow: "auto", border: "1px solid var(--line)", borderRadius: 4, padding: 6, background: "#fff" }}>
        {chat.length === 0 && <span className="muted">No messages yet.</span>}
        {chat.map((m, i) => <div key={i} style={{ margin: "4px 0", textAlign: m.role === "user" ? "right" : "left" }}><span style={{ display: "inline-block", maxWidth: "92%", background: m.role === "user" ? "#dbe7ff" : "#f1f5f9", borderRadius: 6, padding: "4px 8px", textAlign: "left", whiteSpace: "pre-wrap" }}>{m.content}</span></div>)}
        {busy && <div className="muted">Thinking…</div>}
      </div>
      {proposal && (
        <div style={{ border: "1px solid #f59e0b", background: "#fffbeb", borderRadius: 4, padding: 6, marginTop: 6 }}>
          <b>Proposed change</b> ({proposal.ops.length} step{proposal.ops.length === 1 ? "" : "s"}): {proposal.preview.summary.join(", ")}
          {proposal.preview.errors.map((e, i) => <div key={i} style={{ color: "#b91c1c" }}>• {e}</div>)}
          {proposal.dropped.map((e, i) => <div key={i} className="muted">• ignored: {e}</div>)}
          <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
            <button className="btn" disabled={proposal.preview.applied === 0} onClick={() => { run(proposal.ops); setProposal(null); say("Applied. Undo (Ctrl+Z) reverses it."); }}>Apply</button>
            <button className="btn" onClick={() => setProposal(null)}>Discard</button>
          </div>
        </div>)}
      <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
        <textarea style={{ flex: 1, minHeight: 54, border: "1px solid var(--line)", borderRadius: 4, padding: 4, font: "inherit" }} value={draft} placeholder="Ask or tell it what to change…" onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(); } }} />
        <button className="btn" disabled={busy || !draft.trim() || !a.embedded} onClick={() => void send()}>Send</button>
      </div>
    </div>
  );

  const setSet = (key: string, value: string | number | boolean) => run([{ op: "setAssumption", key, value }]);
  const A = layout?.assumptions;
  const sel = (key: string, label: string, val: string, opts: string[]) => <div className="field" key={key}><label>{label}</label><select value={val} onChange={(e) => setSet(key, e.target.value)}>{opts.map((o) => <option key={o}>{o}</option>)}</select></div>;
  const chk = (key: string, label: string, val: boolean) => <label key={key} style={{ display: "block", margin: "3px 0" }}><input type="checkbox" checked={val} onChange={(e) => setSet(key, e.target.checked)} /> {label}</label>;
  const num = (key: string, label: string, val: number) => <div className="field" key={key}><label>{label}</label><input type="number" value={val} onChange={(e) => { const n = Number(e.target.value); if (Number.isFinite(n)) setSet(key, n); }} /></div>;
  const setupTab = !layout || !A ? <p className="muted">Find rooms first.</p> : (
    <div>
      <p className="muted">Every setting is an assumption. Change one and the layout, circuits, load and quantities update.</p>
      <div className="field"><label>NEC edition for this job</label><select value={editionOf(A)} onChange={(e) => setSet("nec", e.target.value)}>{EDITIONS.map((o) => <option key={o}>{o}</option>)}</select></div>
      <div className="muted" style={{ margin: "2px 0 8px" }}>What the {editionOf(A)} edition means here:<ul style={{ margin: "4px 0 4px 16px", padding: 0 }}>{rulesFor(A).changes.map((x) => <li key={x}>{x}</li>)}</ul>Your state or city may have changed these. Check local amendments with your inspector. The EV charger outlet is marked GFCI on every edition.</div>
      {rulesFor(A).outdoorOutletAmps > 0 && chk("acGfci", "GFCI on the outdoor A/C circuit", !!A.acGfci)}
      {sel("range", "Range", A.range, ["electric", "gas", "none"])}{sel("dryer", "Dryer", A.dryer, ["electric", "gas", "none"])}{sel("waterHeater", "Water heater", A.waterHeater, ["electric", "gas", "heat-pump"])}
      {sel("generalAmps", "General circuits", String(A.generalAmps), ["15", "20"])}{sel("wire", "Cable", A.wire, ["nm", "mc"])}
      <div className="field"><label>Panel in</label><select value={A.panelRoomId ?? ""} onChange={(e) => setSet("panelRoomId", e.target.value)}><option value="">(automatic)</option>{layout.rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></div>
      {chk("hvac.condenser", "A/C condenser", A.hvac.condenser)}{chk("hvac.furnace", "Furnace", A.hvac.furnace)}{chk("hvac.heatPumpOrElectricHeat", "Heat pump or electric heat", A.hvac.heatPumpOrElectricHeat)}
      {chk("ev", "EV charger", A.ev)}{chk("dishwasher", "Dishwasher", A.dishwasher)}{chk("disposal", "Disposal", A.disposal)}{chk("microwave", "Microwave circuit", A.microwave)}{chk("sumpPump", "Sump pump", A.sumpPump)}{chk("recessedKitchen", "Recessed kitchen lights", A.recessedKitchen)}{chk("canLights", "Recessed cans in living spaces", !!A.canLights)}{chk("allCans", "Cans in every room (bedrooms, office, closets, halls)", !!A.allCans)}{chk("bedroomFans", "Fan box at the center of each bedroom", A.bedroomFans !== false)}{chk("ceilingFans", "Ceiling fans in living rooms too", !!A.ceilingFans)}{chk("lowVoltage", "TV outlets and doorbell chime", A.lowVoltage !== false)}{chk("lightingBedroomsSeparate", "Bedroom lights on their own circuit", !!A.lightingBedroomsSeparate)}{num("lightingPerCircuit", "Lights per lighting circuit", A.lightingPerCircuit ?? 12)}
      {chk("outdoorReceptacles.front", "Front outdoor receptacle", A.outdoorReceptacles.front)}{chk("outdoorReceptacles.rear", "Rear outdoor receptacle", A.outdoorReceptacles.rear)}
      {num("receptacleGapFt", "Wall between receptacles ft (12 = code)", A.receptacleGapFt ?? 12)}{num("ceilingFt", "Ceiling ft", A.ceilingFt)}{num("evAmps", "EV breaker A", A.evAmps)}{num("wasteFraction", "Waste (0.1 = 10%)", A.wasteFraction)}{num("outsideAreaFactor", "Outside area ×", A.outsideAreaFactor)}
      <h4 className="sec">Load assumptions (VA)</h4>
      {(["range", "dryer", "waterHeater", "dishwasher", "disposal", "microwave", "furnaceFan", "acVA", "heatKw", "sump"] as const).map((k) => num(`loads.${k}`, k === "heatKw" ? "Electric heat kW" : k, A.loads[k]))}
      <p className="muted">{ASSUMPTION_PATHS.length} settings. The chat box can change these too.</p>
    </div>
  );

  const panel: ReactNode = (
    <div style={{ fontSize: 12.5 }}>
      {look.screen}{layout && tab !== "ask" && <SayBox rows={1} label="Type a change" placeholder="Add 4 receptacles in the kitchen" onSay={tell} button="Do it" />}{layerBar}{Tabs}{modeBar}
      {tab === "rooms" && roomsTab}{tab === "devices" && devicesTab}{tab === "circuits" && circuitsTab}{tab === "service" && serviceTab}{tab === "panel" && panelTab}{tab === "output" && outputTab}{tab === "ask" && askTab}{tab === "setup" && setupTab}
      <p className="muted" style={{ marginTop: 10, borderTop: "1px solid var(--line)", paddingTop: 6 }}>A proposed layout for a licensed electrician to review. Code sections are paraphrased pointers. Check the adopted code edition, local amendments and the utility's rules before building from it.</p>
    </div>
  );

  /** What the next click does, for the strip above the sheet. */
  const doing = mode.k === "add" ? `Adding ${DEVICE_LABEL[mode.kind]}: click where each one goes.` : mode.k === "wire" ? (mode.circuitId ? `Wiring circuit ${mode.circuitId}: click each next device in cable order. Click one again to take it off.` : "Click the first device of the circuit.") : mode.k === "homerun" ? "Click the device the home run lands on." : mode.k === "tie" ? "Click the device to move, then the one it ties in after." : null;
  /** Right-click on a device: everything you'd do to it, without going to the panel. Null when no device is there. */
  const menuAt = (p: Pt): CtxItem[] | null => {
    if (!layout || !fpu || !layers.devices) return null; const ft = pageToFt(p), r = Math.max(tolFt(14), 0.6), d = layout.devices.filter((x) => !(x as { page?: number }).page || (x as { page?: number }).page === page).reduce<(typeof layout.devices)[number] | null>((b, x) => (dist(x.at, ft) <= r && (!b || dist(x.at, ft) < dist(b.at, ft)) ? x : b), null); if (!d) return null;
    const c = layout.circuits.find((x) => x.deviceIds.includes(d.id)), name = DEVICE_LABEL[d.kind], cat = categoryOf(d, layout.rooms, layout.assumptions); setSelDev(d.id); setSelCircuit(c?.id ?? null);
    const go = () => { if (c) { setMode({ k: "wire", circuitId: c.id }); say(`Circuit ${c.id}: click each next device in cable order. Click one again to take it off.`); return; } const had = new Set(layout.circuits.map((x) => x.id)), nl = run([{ op: "addCircuit", deviceIds: [d.id], ...(cat ? { amps: cat.amps, volts: cat.volts, kind: cat.kind } : {}) }]), made = nl?.circuits.find((x) => !had.has(x.id) && x.deviceIds.includes(d.id)); if (made) { setMode({ k: "wire", circuitId: made.id }); setSelCircuit(made.id); say(`Circuit ${made.id} started here: this is the home run end. Click each next device.`); } };
    return [{ label: `${name}${c ? `, circuit ${c.id}` : ""}`, header: true },
      { label: "Add more of these", onClick: () => { setMode({ k: "add", kind: d.kind }); say(`Click where each ${name.toLowerCase()} goes.`); } },
      ...(d.kind === "panel" ? [] : [{ label: c ? `Continue circuit ${c.id} from here` : "Start a circuit here", onClick: go } as CtxItem]),
      ...(c && c.homeRunDeviceId !== d.id ? [{ label: "Land the home run here", onClick: () => { run([{ op: "setHomeRun", circuitId: c.id, deviceId: d.id }]); say("Home run set."); } } as CtxItem] : []),
      ...(c ? [{ label: `Take it off circuit ${c.id}`, onClick: () => { run([{ op: "removeFromCircuit", circuitId: c.id, deviceId: d.id }]); say(`Took it off ${c.id}.`); } } as CtxItem] : []),
      { label: "Turn it a quarter turn", shortcut: "]", onClick: () => { run([{ op: "rotateDevice", id: d.id, by: 90 }]); } }, { sep: true, label: "" }, { label: "Delete", onClick: () => { run([{ op: "deleteDevice", id: d.id }]); setSelDev(null); say(`${name} deleted. Undo (Ctrl+Z) brings it back.`); } }];
  };
  return { panel, overlay, onPlanClick, active, doing, menuAt, hasLayout: !!layout, cancel: () => setMode({ k: "none" }), mode };
}

function CircuitRow({ c, layout, sel, onSel, run, setMode, mode, setSelDev }: { c: Circuit; layout: Layout; sel: boolean; onSel: () => void; run: (o: Op[]) => Layout | null; setMode: (m: Mode) => void; mode: Mode; setSelDev: (id: string | null) => void }) {
  const devs = new Map(layout.devices.map((d) => [d.id, d]));
  const name = (id: string) => { const d = devs.get(id); return d ? `${DEVICE_LABEL[d.kind]} · ${layout.rooms.find((r) => r.id === d.roomId)?.name ?? ""}` : id; };
  const move = (i: number, by: number) => { const ids = [...c.deviceIds], j = i + by; if (j < 0 || j >= ids.length) return; [ids[i], ids[j]] = [ids[j], ids[i]]; run([{ op: "reorder", circuitId: c.id, deviceIds: ids }]); };
  return (
    <div className={`row${sel ? " on" : ""}`} style={{ display: "block", cursor: "pointer", borderTop: "1px solid #e5eaf1" }} onClick={onSel}>
      <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
        <b>{c.id}</b>
        <input style={{ flex: 1, minWidth: 0 }} value={c.name} onChange={(e) => run([{ op: "setCircuit", circuitId: c.id, patch: { name: e.target.value } }])} />
        <select value={c.amps} onChange={(e) => run([{ op: "setCircuit", circuitId: c.id, patch: { amps: Number(e.target.value) } }])}>{[15, 20, 30, 40, 50, 60].map((n) => <option key={n} value={n}>{n}A</option>)}</select>
        <select value={c.volts} title="Voltage" onChange={(e) => run([{ op: "setCircuit", circuitId: c.id, patch: { volts: Number(e.target.value) as 120 | 240 } }])}><option value={120}>120V</option><option value={240}>240V</option></select>
        <button className="tbtn" title="Delete circuit (devices become unassigned)" onClick={() => run([{ op: "deleteCircuit", circuitId: c.id }])}>✕</button>
      </div>
      <div className="muted">{c.wire} · {c.poles}-pole · {c.protection} · {c.deviceIds.length} devices · {c.lengthFt ?? 0} ft{c.homeRunDeviceId ? " · home run set" : ""}</div>
      {(c.warnings ?? []).map((w, i) => <div key={i} style={{ color: "#b45309" }}>{w}</div>)}
      {sel && (
        <div style={{ marginTop: 4 }}>
          <div style={{ display: "flex", gap: 6, marginBottom: 4, flexWrap: "wrap" }}>
            <button className={`btn${mode.k === "wire" && mode.circuitId === c.id ? " on" : ""}`} title="Click devices on the plan to add them to this circuit, in cable order. Click one again to take it off." onClick={(e) => { e.stopPropagation(); setMode({ k: "wire", circuitId: c.id }); }}>Add devices on plan</button>
            <select value="" title="Put every device of a room on this circuit, nearest first" onClick={(e) => e.stopPropagation()} onChange={(e) => {
              const rid = e.target.value; if (!rid) return;
              const all = new Map(layout.devices.map((d) => [d.id, d]));
              const ids = layout.devices.filter((d) => d.roomId === rid && d.kind !== "panel" && !c.deviceIds.includes(d.id)).map((d) => d.id);
              if (!ids.length) return;
              const last = all.get(c.deviceIds[c.deviceIds.length - 1]);
              run([{ op: "addToCircuit", circuitId: c.id, deviceIds: chainOrder(ids, all, last?.at ?? panelOf(layout)?.at ?? all.get(ids[0])!.at) }]);
            }}><option value="">Add a whole room…</option>{layout.rooms.map((r) => { const n = layout.devices.filter((d) => d.roomId === r.id && d.kind !== "panel" && !c.deviceIds.includes(d.id)).length; return n ? <option key={r.id} value={r.id}>{r.name} ({n})</option> : null; })}</select>
            <button className={`btn${mode.k === "homerun" && mode.circuitId === c.id ? " on" : ""}`} onClick={(e) => { e.stopPropagation(); setMode({ k: "homerun", circuitId: c.id }); }}>Pick home run on plan</button>
            <button className={`btn${mode.k === "tie" && mode.circuitId === c.id ? " on" : ""}`} disabled={c.kind === "dedicated"} onClick={(e) => { e.stopPropagation(); setMode({ k: "tie", circuitId: c.id }); }}>Tie in on plan</button>
            {c.orderLocked && <button className="btn" onClick={(e) => { e.stopPropagation(); run([{ op: "autoCircuits" }]); }} title="Rebuilds all circuits">Reset order</button>}
          </div>
          {c.deviceIds.map((id, i) => (
            <div key={id} style={{ display: "flex", gap: 4, alignItems: "center" }}>
              <span className="muted" style={{ width: 22 }}>{i === 0 ? "HR" : i + 1}</span>
              <span className="grow" style={{ cursor: "pointer" }} onClick={(e) => { e.stopPropagation(); setSelDev(id); }}>{name(id)}</span>
              <button className="tbtn" title="Take this device off the circuit" onClick={(e) => { e.stopPropagation(); run([{ op: "removeFromCircuit", circuitId: c.id, deviceId: id }]); }}>✕</button>
              <button className="tbtn" title="Home run lands here" disabled={i === 0} onClick={(e) => { e.stopPropagation(); run([{ op: "setHomeRun", circuitId: c.id, deviceId: id }]); }}>⌂</button>
              <button className="tbtn" disabled={i === 0 || (c.kind === "dedicated" && !c.custom)} onClick={(e) => { e.stopPropagation(); move(i, -1); }}>↑</button>
              <button className="tbtn" disabled={i === c.deviceIds.length - 1 || (c.kind === "dedicated" && !c.custom)} onClick={(e) => { e.stopPropagation(); move(i, 1); }}>↓</button>
            </div>))}
        </div>)}
    </div>
  );
}

const inside = (p: Pt, poly: Pt[]) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) if ((poly[i].y > p.y) !== (poly[j].y > p.y) && p.x < ((poly[j].x - poly[i].x) * (p.y - poly[i].y)) / (poly[j].y - poly[i].y) + poly[i].x) c = !c; return c; };
const centroidOf = (poly: Pt[]): Pt => ({ x: poly.reduce((s, q) => s + q.x, 0) / poly.length, y: poly.reduce((s, q) => s + q.y, 0) / poly.length });
