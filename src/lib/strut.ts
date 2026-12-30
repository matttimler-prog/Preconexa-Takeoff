/**
 * Strut assemblies: trapeze hangers, wall racks, floor stands and equipment frames.
 * Works out cut lengths, hardware, support spacing and a planning load check. Pure functions, no drawing.
 *
 * Loads are a planning check, not engineering. Anchors, structure, seismic bracing and wind are never judged here.
 * Channel and rod limits: Unistrut P1000T / P1001T / P3300HS beam tables (slotted channel) and the B-Line threaded rod table (safety factor 5).
 */
import type { Measurement, Takeoff } from "./takeoff";
import type { Pt } from "./measure";
import { bounds, checkBuild, cleanBuild, describeBuild, drawBuild, partsBuild, STARTERS, type Build } from "./strutbuild";

export type CType = "EMT" | "IMC" | "RMC" | "PVC";
export const CTYPES: CType[] = ["EMT", "IMC", "RMC", "PVC"];
export const SIZES = ["1/2", "3/4", "1", "1-1/4", "1-1/2", "2", "2-1/2", "3", "3-1/2", "4"] as const;
export type Size = (typeof SIZES)[number];
export type Pipe = { type: CType; size: Size; qty: number };
export type Kind = "trapeze" | "wall" | "floor" | "frame" | "build";
export type Channel = "deep" | "shallow" | "double";
export type Rod = "3/8" | "1/2" | "5/8";
export type StrutAssembly = {
  id: string; name: string; kind: Kind; channel: Channel;
  /** For `build`: the pieces and boxes. */
  build?: Build;
  /** One row of conduits per level, top level first. A frame uses `rails` instead. */
  tiers: Pipe[][]; rails: number;
  /** Feet between supports along the run. */
  spacingFt: number;
  /** Clear space between conduits, inches. */
  gapIn: number;
  /** Trapeze: structure down to the top channel. Floor stand and frame: post height. Inches. */
  heightIn: number;
  /** Inches between levels. */
  tierIn: number;
  /** Frame: outside width in inches. */
  widthIn: number;
  rod: Rod | "auto"; anchor: "beam" | "concrete" | "wood"; endCaps: boolean;
  /** Labor hours for one support, or null for the starter figure. */
  hours: number | null;
  /** The person's own material price for one support, or null for the starter prices. */
  material: number | null;
};
export type StrutData = { assemblies: StrutAssembly[]; addToPdf?: boolean };

export const KIND_LABEL: Record<Kind, string> = { trapeze: "Trapeze hanger", wall: "Wall rack", floor: "Floor stand", frame: "Equipment frame", build: "Built stand" };
export const CHANNEL: Record<Channel, { label: string; heightIn: number; lbFt: number; moment: number; inertia: number; price: number }> = {
  // allowable moment in inch-pounds = published 24" uniform load x 24 / 8, slotted channel
  deep: { label: '1-5/8" x 1-5/8" slotted, 12 ga', heightIn: 1.625, lbFt: 1.85, moment: 4311, inertia: 0.16, price: 3.6 },
  shallow: { label: '1-5/8" x 13/16" slotted', heightIn: 0.8125, lbFt: 1.3, moment: 1620, inertia: 0.032, price: 2.9 },
  double: { label: '1-5/8" x 3-1/4" back to back, 12 ga', heightIn: 3.25, lbFt: 3.7, moment: 8900, inertia: 0.79, price: 8.4 },
};
export const ROD: Record<Rod, { maxLb: number; price: number }> = { "3/8": { maxLb: 610, price: 0.55 }, "1/2": { maxLb: 1130, price: 1.05 }, "5/8": { maxLb: 1810, price: 1.75 } };
export const ANCHOR_LABEL = { beam: "Beam clamp", concrete: "Concrete anchor", wood: "Rod hanger screw" } as const;

const row = (...v: number[]) => Object.fromEntries(SIZES.map((s, i) => [s, v[i]!])) as Record<Size, number>;
const OD: Record<CType, Record<Size, number>> = {
  EMT: row(0.706, 0.922, 1.163, 1.51, 1.74, 2.197, 2.875, 3.5, 4, 4.5), IMC: row(0.815, 1.029, 1.29, 1.638, 1.883, 2.36, 2.857, 3.476, 3.971, 4.466),
  RMC: row(0.84, 1.05, 1.315, 1.66, 1.9, 2.375, 2.875, 3.5, 4, 4.5), PVC: row(0.84, 1.05, 1.315, 1.66, 1.9, 2.375, 2.875, 3.5, 4, 4.5) };
/** Pounds per 100 ft, empty. */
const EMPTY: Record<CType, Record<Size, number>> = {
  EMT: row(30, 46, 67, 101, 116, 148, 216, 263, 349, 393), IMC: row(62, 84, 119, 158, 194, 256, 441, 543, 629, 700),
  RMC: row(82, 109, 161, 218, 263, 350, 559, 727, 880, 1030), PVC: row(17, 23, 34, 46, 55, 74, 118, 154, 185, 220) };
/** Inside area, square inches. */
const BORE: Record<CType, Record<Size, number>> = {
  EMT: row(0.304, 0.533, 0.864, 1.496, 2.036, 3.356, 5.858, 8.846, 11.545, 14.753), IMC: row(0.342, 0.586, 0.959, 1.647, 2.225, 3.63, 5.135, 7.922, 10.584, 13.631),
  RMC: row(0.314, 0.549, 0.887, 1.526, 2.071, 3.408, 4.866, 7.499, 10.01, 12.882), PVC: row(0.285, 0.508, 0.832, 1.453, 1.986, 3.291, 4.695, 7.268, 9.737, 12.554) };
/** Copper at 40 percent fill, pounds per foot for each square inch of bore. Large copper THHN runs about 2.3 lb/ft per square inch of wire. */
const COPPER = 0.92;
export const odIn = (p: Pick<Pipe, "type" | "size">) => OD[p.type][p.size];
/** Pounds per foot, full of copper. */
export const pipeLbFt = (p: Pick<Pipe, "type" | "size">) => EMPTY[p.type][p.size] / 100 + BORE[p.type][p.size] * COPPER;

/** Longest support spacing the NEC gives for straight runs: 358.30 (EMT), Table 344.30(B)(2) (RMC and IMC with threaded couplings), Table 352.30 (PVC). */
export function maxSpacingFt(p: Pick<Pipe, "type" | "size">): number {
  const i = SIZES.indexOf(p.size);
  if (p.type === "EMT") return 10;
  if (p.type === "PVC") return i <= 2 ? 3 : i <= 5 ? 5 : i <= 7 ? 6 : 7;
  return i <= 1 ? 10 : i === 2 ? 12 : i <= 4 ? 14 : i <= 6 ? 16 : 20;
}

export const newAssembly = (id: string, name: string, kind: Kind = "trapeze"): StrutAssembly => ({
  id, name, kind, channel: "deep", ...(kind === "build" ? { build: STARTERS[0]!.make() } : {}), tiers: kind === "frame" || kind === "build" ? [] : [[{ type: "EMT", size: "2", qty: 4 }]], rails: 3, spacingFt: 10, gapIn: 1.5,
  heightIn: kind === "trapeze" ? 36 : kind === "frame" ? 72 : 24, tierIn: 12, widthIn: 48, rod: "auto", anchor: "beam", endCaps: true, hours: null, material: null });

const CLEAR = 1.5, OVER = 1.5; // conduit to rod or post, and channel past the rod or post
const each = (tier: Pipe[]) => tier.flatMap((p) => Array.from({ length: Math.max(0, Math.round(p.qty)) }, () => p));
const up = (n: number, to: number) => Math.ceil(n / to - 1e-9) * to;

export type TierLayout = { /** conduit centers, inches from the channel's left end */ at: { x: number; p: Pipe }[] };
export type Layout = {
  /** Every channel on this assembly is cut to this. */
  channelIn: number;
  /** Rod or post centers, inches from the channel's left end. */
  hold: [number, number]; tiers: TierLayout[]; levels: number;
};
export function layoutOf(a: StrutAssembly): Layout {
  if (a.kind === "build" && a.build) { const z = bounds(a.build), w = z.x1 - z.x0; return { channelIn: w, hold: [0, w], tiers: [], levels: a.build.rails.length }; }
  if (a.kind === "frame") return { channelIn: Math.max(12, a.widthIn), hold: [0.8125, Math.max(12, a.widthIn) - 0.8125], tiers: [], levels: Math.max(1, Math.round(a.rails)) };
  const widths = a.tiers.map((t) => { const l = each(t); return l.reduce((n, p) => n + odIn(p), 0) + Math.max(0, l.length - 1) * a.gapIn; });
  const channelIn = Math.max(8, up(Math.max(0, ...widths) + 2 * CLEAR + 2 * OVER, 1));
  const tiers = a.tiers.map((t, i) => { let x = (channelIn - widths[i]!) / 2; return { at: each(t).map((p) => { const c = { x: x + odIn(p) / 2, p }; x += odIn(p) + a.gapIn; return c; }) }; });
  return { channelIn, hold: [OVER, channelIn - OVER], tiers, levels: a.tiers.length };
}

export type Check = {
  /** Pounds on one support, conduit and channel. */ totalLb: number; /** Heaviest rod. */ rodLb: number; rod: Rod | null;
  /** Worst level: share of the channel's allowable bending moment. */ channelPct: number; deflectionIn: number; warnings: string[]; notes?: string[];
};
export function check(a: StrutAssembly): Check {
  if (a.kind === "build" && a.build) return checkBuild(a.build, a.channel);
  const l = layoutOf(a), ch = CHANNEL[a.channel], warnings: string[] = [], span = l.hold[1] - l.hold[0], brace = a.channel === "double" ? 1 : Math.max(0.7, 1 - Math.max(0, span - 24) * 0.005); // published reduction for a channel nothing keeps from twisting
  let totalLb = 0, left = 0, right = 0, worst = 0, sag = 0;
  l.tiers.forEach((t) => {
    const own = (ch.lbFt * l.channelIn) / 12, loads = t.at.map((c) => ({ x: Math.min(span, Math.max(0, c.x - l.hold[0])), w: pipeLbFt(c.p) * a.spacingFt })), sum = loads.reduce((n, q) => n + q.w, 0);
    const R = loads.reduce((n, q) => n + (q.w * q.x) / span, 0) + own / 2, L = sum + own - R;
    let m = 0; for (const c of loads) { let v = L * c.x - ((own / l.channelIn) * c.x * c.x) / 2; for (const q of loads) if (q.x < c.x) v -= q.w * (c.x - q.x); m = Math.max(m, v); }
    totalLb += sum + own; left += L; right += R; worst = Math.max(worst, m / (ch.moment * brace));
    sag = Math.max(sag, (5 * (sum + own) * span ** 3) / (384 * 29.5e6 * ch.inertia));
  });
  const rodLb = Math.max(left, right), sizes = Object.keys(ROD) as Rod[];
  let rod: Rod | null = null;
  if (a.kind === "trapeze") {
    rod = a.rod === "auto" ? sizes.find((r) => ROD[r].maxLb >= rodLb) ?? "5/8" : a.rod;
    if (rodLb > ROD[rod].maxLb) warnings.push(`Each rod would carry about ${Math.round(rodLb)} lb and ${rod}" rod is rated ${ROD[rod].maxLb} lb. Put supports closer together, split the rack, or add a third rod.`);
  }
  if (worst > 1) warnings.push(`The channel is overloaded (${Math.round(worst * 100)}% of its rating). ${a.channel === "double" ? "Put supports closer together or split the rack." : "Use heavier channel, or put supports closer together."}`);
  else if (sag > span / 240) warnings.push(`The channel would sag about ${sag.toFixed(2)}", more than 1/240 of its span.`);
  const all = a.tiers.flat().filter((p) => p.qty > 0), tight = all.reduce<Pipe | null>((b, p) => (!b || maxSpacingFt(p) < maxSpacingFt(b) ? p : b), null);
  if (tight && a.spacingFt > maxSpacingFt(tight)) warnings.push(`${tight.size}" ${tight.type} needs support at least every ${maxSpacingFt(tight)} ft. This is set to ${a.spacingFt} ft.`);
  if (all.some((p) => p.type === "RMC" || p.type === "IMC") && a.spacingFt > 10) warnings.push("More than 10 ft between supports is only for straight rigid or IMC runs with threaded couplings.");
  if (a.kind !== "frame" && a.tiers.some((t) => !each(t).length)) warnings.push("One level has no conduit on it.");
  if (a.tiers.length > 1 && a.kind !== "frame") { const big = Math.max(...all.map(odIn), 0); if (a.tierIn < big + ch.heightIn + 1) warnings.push("The levels are too close together for the largest conduit."); }
  if (a.kind === "frame") warnings.push("The weight of the equipment is not checked. Enter the frame's loads with your engineer or the channel maker's tables.");
  return { totalLb, rodLb: a.kind === "trapeze" ? rodLb : 0, rod, channelPct: Math.round(worst * 100), deflectionIn: sag, warnings };
}

export type Part = { name: string; unit: "ea" | "ft"; qty: number; price: number };
export type Cut = { what: string; lenIn: number; qty: number };
const CLAMP: Record<Size, number> = row(1.1, 1.2, 1.35, 1.6, 1.8, 2.1, 3, 3.6, 4.3, 4.9);
/** Everything in one support. Prices are starter figures to be replaced by the contractor's own. */
export function partsOf(a: StrutAssembly): { parts: Part[]; cuts: Cut[]; hours: number } {
  if (a.kind === "build" && a.build) return partsBuild(a.build, a.channel, a.endCaps);
  const l = layoutOf(a), ch = CHANNEL[a.channel], c = check(a), parts: Part[] = [], cuts: Cut[] = [], strut = `Strut ${ch.label}`;
  const add = (name: string, qty: number, price: number, unit: Part["unit"] = "ea") => { if (qty > 0) { const h = parts.find((p) => p.name === name); if (h) h.qty += qty; else parts.push({ name, unit, qty, price }); } };
  const cut = (what: string, lenIn: number, qty: number, price: number) => { cuts.push({ what, lenIn, qty }); add(what, (lenIn * qty) / 12, price, "ft"); };
  cut(strut, l.channelIn, l.levels, ch.price);
  let ends = l.levels * 2;
  const clamps = l.tiers.reduce((n, t) => n + t.at.length, 0);
  for (const t of l.tiers) for (const p of t.at) add(`Strut clamp ${p.p.size}" ${p.p.type === "PVC" || p.p.type === "RMC" || p.p.type === "IMC" ? "rigid/PVC" : "EMT"}`, 1, CLAMP[p.p.size]);
  let hours = 0.1 + clamps * 0.06 + l.levels * 0.12;
  if (a.kind === "trapeze") {
    const rod = c.rod ?? "3/8", len = up(a.heightIn + (l.levels - 1) * a.tierIn + ch.heightIn + 2, 0.25), couplings = Math.max(0, Math.ceil(len / 120) - 1);
    cut(`Threaded rod ${rod}"`, len, 2, ROD[rod].price);
    add(`Hex nut ${rod}"`, 4 * l.levels, 0.12); add(`Square washer ${rod}"`, 4 * l.levels, 0.75); add(`Rod coupling ${rod}"`, 2 * couplings, 1.4);
    add(`${ANCHOR_LABEL[a.anchor]} for ${rod}" rod`, 2, a.anchor === "beam" ? 4.5 : a.anchor === "concrete" ? 2.4 : 1.9);
    hours += a.anchor === "concrete" ? 0.5 : 0.35;
  } else if (a.kind === "wall") {
    const n = Math.max(2, Math.ceil((l.channelIn - 4) / 24) + 1); add("Wall anchor with washer", n * l.levels, 1.6); hours += 0.08 * n * l.levels;
  } else {
    cut(strut, up(a.heightIn, 0.25), 2, ch.price); ends += 2; // the foot of each post is in its base
    add("Post base, 4-hole", 2, 14); add("Floor anchor 1/2\"", 8, 2.2);
    add("90-degree fitting, 4-hole", 2 * l.levels, 4.2); add('Hex bolt 1/2" x 15/16"', 8 * l.levels, 0.45); add('Channel nut 1/2" with spring', 8 * l.levels, 1.1); hours += 0.9 + 0.15 * l.levels;
  }
  if (a.endCaps) add("End cap", ends, 0.6);
  return { parts, cuts, hours: Math.round(hours * 100) / 100 };
}
export function costOf(a: StrutAssembly, laborRate: number): { material: number; hours: number; total: number } {
  const p = partsOf(a), material = a.material ?? p.parts.reduce((n, x) => n + x.qty * x.price, 0), hours = a.hours ?? p.hours;
  return { material: Math.round(material * 100) / 100, hours, total: Math.round((material + hours * laborRate) * 100) / 100 };
}

/** Which stock lengths to buy and what to cut from each: longest pieces first, each into the first stick it fits (1/8" saw cut). */
export function nest(pieces: { lenIn: number; qty: number }[], stockIn: number, kerfIn = 0.125): { sticks: { cuts: number[]; leftIn: number }[]; tooLong: number[] } {
  const all = pieces.flatMap((p) => Array.from({ length: p.qty }, () => p.lenIn)).sort((a, b) => b - a), sticks: { cuts: number[]; leftIn: number }[] = [], tooLong: number[] = [];
  for (const len of all) {
    if (len > stockIn + 1e-6) { tooLong.push(len); continue; }
    const s = sticks.find((q) => q.leftIn >= len - 1e-6);
    if (s) { s.cuts.push(len); s.leftIn = Math.max(0, s.leftIn - len - kerfIn); } else sticks.push({ cuts: [len], leftIn: Math.max(0, stockIn - len - kerfIn) });
  }
  return { sticks, tooLong };
}

/** Where supports go along a route in feet: within `endFt` of each end and turn, then evenly, never farther apart than the spacing. */
export function along(pts: Pt[], spacingFt: number, endFt = 3): { at: Pt; deg: number }[] {
  const out: { at: Pt; deg: number }[] = [], segs = pts.slice(1).map((b, i) => ({ a: pts[i]!, b, len: Math.hypot(b.x - pts[i]!.x, b.y - pts[i]!.y) })).filter((s) => s.len > 0.01), gap = Math.max(1, spacingFt), end = Math.min(endFt, gap / 2);
  for (const s of segs) {
    if (s.len < 2 && segs.length > 1) continue; // an offset or a kick; the runs on each side hold it
    const deg = (Math.atan2(s.b.y - s.a.y, s.b.x - s.a.x) * 180) / Math.PI, n = s.len <= 2 * end ? 0 : Math.ceil((s.len - 2 * end) / gap - 1e-9);
    const ds = n === 0 ? [s.len / 2] : Array.from({ length: n + 1 }, (_, i) => end + ((s.len - 2 * end) * i) / n);
    for (const d of ds) out.push({ at: { x: s.a.x + ((s.b.x - s.a.x) * d) / s.len, y: s.a.y + ((s.b.y - s.a.y) * d) / s.len }, deg });
  }
  return out;
}

export const supportsOf = (t: Takeoff, id: string): Measurement[] => t.measurements.filter((m) => m.strutId === id);
export type Order = { rows: { a: StrutAssembly; count: number; pages: number[] }[]; parts: Part[]; stock: { what: string; stockFt: number; sticks: number; pieces: { lenIn: number; qty: number }[]; plan: { cuts: number[]; leftIn: number }[]; tooLong: number[] }[]; hours: number };
/** Everything to buy for the supports placed on the prints. Channel and rod come as whole sticks. */
export function orderFor(t: Takeoff, stockFt = 10): Order {
  const rows = (t.strut?.assemblies ?? []).map((a) => { const ms = supportsOf(t, a.id); return { a, count: ms.length, pages: [...new Set(ms.map((m) => m.page))].sort((x, y) => x - y) }; });
  const parts = new Map<string, Part>(), cuts = new Map<string, Map<number, number>>(); let hours = 0;
  for (const { a, count } of rows) {
    if (!count) continue; const p = partsOf(a); hours += (a.hours ?? p.hours) * count;
    for (const c of p.cuts) { const m = cuts.get(c.what) ?? new Map<number, number>(); m.set(c.lenIn, (m.get(c.lenIn) ?? 0) + c.qty * count); cuts.set(c.what, m); }
    for (const x of p.parts) if (x.unit === "ea") { const h = parts.get(x.name); if (h) h.qty += x.qty * count; else parts.set(x.name, { ...x, qty: x.qty * count }); }
  }
  const stock = [...cuts].map(([what, m]) => { const pieces = [...m].map(([lenIn, qty]) => ({ lenIn, qty })).sort((a, b) => b.lenIn - a.lenIn), ft = /rod/i.test(what) ? 10 : stockFt, split = /rod/i.test(what) ? pieces.flatMap((p) => { const full = Math.floor(p.lenIn / 120), rest = p.lenIn - full * 120; return [...(full ? [{ lenIn: 120, qty: full * p.qty }] : []), ...(rest > 0.01 ? [{ lenIn: rest, qty: p.qty }] : [])]; }) : pieces, n = nest(split, ft * 12); return { what, stockFt: ft, sticks: n.sticks.length, pieces, plan: n.sticks, tooLong: n.tooLong }; });
  return { rows, parts: [...parts.values()].sort((a, b) => a.name.localeCompare(b.name)), stock, hours: Math.round(hours * 100) / 100 };
}

export function fmtIn(n: number): string {
  let s = Math.round(n * 16), w = Math.floor(s / 16); s -= w * 16; if (!s) return `${w}"`;
  let d = 16; while (s % 2 === 0) { s /= 2; d /= 2; } return `${w ? `${w}-` : ""}${s}/${d}"`;
}
export function describe(a: StrutAssembly): string {
  if (a.kind === "build" && a.build) return describeBuild(a.build);
  if (a.kind === "frame") return `${KIND_LABEL.frame}, ${fmtIn(a.widthIn)} wide x ${fmtIn(a.heightIn)} high, ${a.rails} rails`;
  return `${KIND_LABEL[a.kind]}: ${a.tiers.map((t) => t.filter((p) => p.qty > 0).map((p) => `(${p.qty}) ${p.size}" ${p.type}`).join(", ") || "empty").join(" over ")}`;
}
export function orderCsv(t: Takeoff, stockFt = 10): string {
  const o = orderFor(t, stockFt), q = (s: string) => `"${s.replace(/"/g, '""')}"`, L = ["section,item,quantity,unit,note"];
  for (const r of o.rows) if (r.count) L.push(["Supports", q(r.a.name), r.count, "ea", q(`${describe(r.a)}; pages ${r.pages.join(" ")}`)].join(","));
  for (const s of o.stock) { L.push(["Stock", q(s.what), s.sticks, `${s.stockFt} ft stick`, q(s.pieces.map((p) => `${p.qty} @ ${fmtIn(p.lenIn)}`).join("; "))].join(",")); if (s.tooLong.length) L.push(["Stock", q(`${s.what}: longer than a stick`), s.tooLong.length, "ea", q(s.tooLong.map(fmtIn).join("; "))].join(",")); }
  for (const p of o.parts) L.push(["Hardware", q(p.name), p.qty, "ea", ""].join(","));
  return L.join("\n");
}

/** The front view of one support in inches, y down, as plain shapes for the screen and the PDF alike. */
export type Prim = { t: "rect"; x: number; y: number; w: number; h: number; fill: "steel" | "none" | "ground" | "box" } | { t: "circle"; x: number; y: number; r: number } | { t: "line"; x1: number; y1: number; x2: number; y2: number; dash?: boolean; thin?: boolean } | { t: "text"; x: number; y: number; s: string; size: number; turn?: boolean };
export function elevation(a: StrutAssembly): { x0: number; y0: number; w: number; h: number; prims: Prim[] } {
  if (a.kind === "build" && a.build) return drawBuild(a.build);
  const l = layoutOf(a), ch = CHANNEL[a.channel].heightIn, P: Prim[] = [], W = l.channelIn, hang = a.kind === "trapeze", H = a.heightIn;
  const levels = Array.from({ length: l.levels }, (_, i) => (a.kind === "frame" ? (l.levels === 1 ? H * 0.2 : (i * (H - 8)) / (l.levels - 1)) : hang ? H + i * a.tierIn : i * a.tierIn));
  // long drops are broken so the channel stays readable
  const cutTo = Math.max(14, W * 0.45), short = hang && H > cutTo ? H - cutTo : 0, y = (v: number) => (hang ? v - short : v), bottom = hang ? y(levels[l.levels - 1]!) + ch + 2 : a.kind === "wall" ? levels[l.levels - 1]! + ch : H;
  const size = Math.max(0.9, Math.max(W, bottom) / 30), dim = (x1: number, y1: number, x2: number, y2: number, s: string, off: number) => { // a dimension with ticks
    const v = Math.abs(x2 - x1) < 1e-6; P.push({ t: "line", x1, y1, x2, y2, thin: true }); for (const [x, yy] of [[x1, y1], [x2, y2]] as const) P.push({ t: "line", x1: x - (v ? size * 0.45 : 0), y1: yy - (v ? 0 : size * 0.45), x2: x + (v ? size * 0.45 : 0), y2: yy + (v ? 0 : size * 0.45), thin: true });
    P.push({ t: "text", x: (x1 + x2) / 2 + (v ? off : 0), y: (y1 + y2) / 2 + (v ? 0 : off), s, size, turn: v }); };
  if (hang) { P.push({ t: "rect", x: -2, y: -1.2, w: W + 4, h: 1.2, fill: "ground" }); for (const x of l.hold) { P.push({ t: "rect", x: x - 0.25, y: 0, w: 0.5, h: bottom, fill: "steel" }); if (short) P.push({ t: "line", x1: x - 1.2, y1: cutTo * 0.45 + 0.7, x2: x + 1.2, y2: cutTo * 0.45 - 0.7 }); } }
  if (a.kind === "floor" || a.kind === "frame") { P.push({ t: "rect", x: -3, y: H, w: W + 6, h: 1.2, fill: "ground" }); for (const x of l.hold) { P.push({ t: "rect", x: x - 0.8125, y: 0, w: 1.625, h: H, fill: "steel" }, { t: "rect", x: x - 3, y: H - 0.5, w: 6, h: 0.5, fill: "steel" }); } }
  levels.forEach((v, i) => {
    const top = y(v); P.push({ t: "rect", x: 0, y: top, w: W, h: ch, fill: "steel" });
    if (hang) for (const x of l.hold) for (const yy of [top - 0.45, top + ch]) P.push({ t: "rect", x: x - 0.8, y: yy, w: 1.6, h: 0.45, fill: "steel" });
    if (a.kind === "wall") { const n = Math.max(2, Math.ceil((W - 4) / 24) + 1); for (let k = 0; k < n; k++) P.push({ t: "circle", x: 2 + ((W - 4) * k) / (n - 1), y: top + ch / 2, r: 0.35 }); }
    for (const c of l.tiers[i]?.at ?? []) { const r = odIn(c.p) / 2; P.push({ t: "circle", x: c.x, y: top - r, r }); if (r * 2 >= size * 1.6) P.push({ t: "text", x: c.x, y: top - r, s: c.p.size, size: Math.min(size, r * 0.8) }); }
  });
  const low = bottom + (hang || a.kind === "wall" ? 1.5 : 3.2);
  dim(0, low + size, W, low + size, `${fmtIn(W)} channel`, size * 1.1);
  if (hang) { dim(l.hold[0], low + size * 3.6, l.hold[1], low + size * 3.6, `${fmtIn(l.hold[1] - l.hold[0])} rod to rod`, size * 1.1); dim(W + 3 + size, 0, W + 3 + size, y(levels[0]!), fmtIn(H), size * 1.1); }
  else if (a.kind !== "wall") dim(W + 4 + size, 0, W + 4 + size, H, fmtIn(H), size * 1.1);
  if (l.levels > 1 && a.kind !== "frame") dim(W + 3 + size, y(levels[0]!), W + 3 + size, y(levels[1]!), fmtIn(a.tierIn), size * 1.1);
  const topPipe = Math.max(0, ...(l.tiers[0]?.at ?? []).map((c) => odIn(c.p))), y0 = hang ? -2.2 : -topPipe - 1.5;
  return { x0: -4, y0, w: W + 9 + size * 3.4, h: low + size * (hang ? 5.6 : 3.2) - y0, prims: P };
}

/** The front view as separate lines, with whatever sits behind something else taken out, for drafting. */
export function linework(a: StrutAssembly): Exclude<Prim, { t: "rect" }>[] {
  const P = elevation(a).prims, out: Exclude<Prim, { t: "rect" }>[] = [], E = 1e-6;
  P.forEach((p, i) => {
    const over = P.slice(i + 1).filter((q): q is Extract<Prim, { t: "rect" }> => q.t === "rect" && q.fill !== "none"), inside = (x: number, y: number) => over.some((q) => x > q.x + E && x < q.x + q.w - E && y > q.y + E && y < q.y + q.h - E);
    if (p.t === "circle" || p.t === "text") { if (!inside(p.x, p.y)) out.push(p); return; }
    const segs = p.t === "line" ? [[p.x1, p.y1, p.x2, p.y2] as const] : [[p.x, p.y, p.x + p.w, p.y] as const, [p.x + p.w, p.y, p.x + p.w, p.y + p.h] as const, [p.x, p.y + p.h, p.x + p.w, p.y + p.h] as const, [p.x, p.y, p.x, p.y + p.h] as const];
    for (const [x1, y1, x2, y2] of segs) {
      if (Math.abs(x1 - x2) > E && Math.abs(y1 - y2) > E) { if (!inside((x1 + x2) / 2, (y1 + y2) / 2)) out.push({ t: "line", x1, y1, x2, y2 }); continue; }
      const flat = Math.abs(y1 - y2) < E, lo = flat ? Math.min(x1, x2) : Math.min(y1, y2), hi = flat ? Math.max(x1, x2) : Math.max(y1, y2), c = flat ? y1 : x1; let left: [number, number][] = [[lo, hi]];
      for (const q of over) { const [m0, m1, n0, n1] = flat ? [q.x, q.x + q.w, q.y, q.y + q.h] : [q.y, q.y + q.h, q.x, q.x + q.w]; if (c > n0 + E && c < n1 - E) left = left.flatMap(([u, v]): [number, number][] => (v <= m0 || u >= m1 ? [[u, v]] : [...(u < m0 - E ? [[u, m0] as [number, number]] : []), ...(v > m1 + E ? [[m1, v] as [number, number]] : [])])); }
      for (const [u, v] of left) out.push(flat ? { t: "line", x1: u, y1: c, x2: v, y2: c } : { t: "line", x1: c, y1: u, x2: c, y2: v });
    }
  });
  return out;
}

/** Reads assemblies from a saved file or another window: bad ones are dropped, numbers are kept in range. */
export function cleanAssemblies(v: unknown): StrutAssembly[] {
  if (!Array.isArray(v)) return []; const out: StrutAssembly[] = [];
  const num = (x: unknown, d: number, lo: number, hi: number) => (typeof x === "number" && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d);
  for (const r of v.slice(0, 200) as Record<string, unknown>[]) {
    if (!r || typeof r !== "object" || typeof r["id"] !== "string" || typeof r["name"] !== "string") continue;
    const kind = (Object.keys(KIND_LABEL) as Kind[]).find((k) => k === r["kind"]) ?? "trapeze", d = newAssembly(r["id"].slice(0, 60), r["name"].slice(0, 80), kind);
    const tiers = (Array.isArray(r["tiers"]) ? r["tiers"].slice(0, 5) : []).map((t: unknown) => (Array.isArray(t) ? t.slice(0, 12) : []).filter((p) => p && CTYPES.includes(p.type) && SIZES.includes(p.size)).map((p) => ({ type: p.type as CType, size: p.size as Size, qty: Math.round(num(p.qty, 1, 0, 40)) })));
    out.push({ ...d, ...(kind === "build" ? { build: cleanBuild(r["build"]) } : {}), tiers: kind === "frame" || kind === "build" ? [] : tiers.length ? tiers : d.tiers, channel: r["channel"] === "shallow" || r["channel"] === "double" ? r["channel"] : "deep", rails: Math.round(num(r["rails"], 3, 1, 12)), spacingFt: num(r["spacingFt"], d.spacingFt, 1, 20), gapIn: num(r["gapIn"], d.gapIn, 0, 24), heightIn: num(r["heightIn"], d.heightIn, 4, 480), tierIn: num(r["tierIn"], 12, 3, 60), widthIn: num(r["widthIn"], 48, 12, 240),
      rod: r["rod"] === "3/8" || r["rod"] === "1/2" || r["rod"] === "5/8" ? r["rod"] : "auto", anchor: r["anchor"] === "concrete" || r["anchor"] === "wood" ? r["anchor"] : "beam", endCaps: r["endCaps"] !== false, hours: typeof r["hours"] === "number" ? num(r["hours"], 0, 0, 100) : null, material: typeof r["material"] === "number" ? num(r["material"], 0, 0, 100000) : null });
  }
  return out;
}
