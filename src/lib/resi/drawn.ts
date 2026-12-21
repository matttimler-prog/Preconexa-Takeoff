import type { Img } from "../automatch";
import { rot90 } from "../automatch";
import type { Assumptions, Device, DeviceKind, Layout, Pt, Room } from "./types";
import { pointInPoly } from "./geom";
import { autoCircuits } from "./circuits";
import { GFCI_ROOMS, generate } from "./rules";

/**
 * Reads the devices a designer already drew on a plan as stamp markups (the symbol stamps Bluebeam and Acrobat place),
 * using the sheet's own symbol legend: each legend row's sample stamp is the template, and every other stamp on the
 * sheet is matched against those samples by picture and size. The result is a real count from the prints, not a
 * layout generated from code minimums.
 */
export type PBox = { x: number; y: number; w: number; h: number };
export type LegendRow = { text: string; box: PBox };
export type Sample = { kind: DeviceKind | null; desc: string; box: PBox };
export type DrawnSymbol = { box: PBox; at: Pt; kind: DeviceKind | null; desc: string | null; score: number };
export type DrawnResult = { samples: Sample[]; symbols: DrawnSymbol[]; legendBox: PBox | null };

/** Legend words to a device kind. Order matters: the more specific words come first. */
const KINDS: [RegExp, DeviceKind][] = [
  [/\b(3|4|three|four)[\s-]*way\b/i, "switch-3way"],
  [/\bdimmer\b/i, "switch-dimmer"],
  [/\bswitch\b/i, "switch"],
  [/\b(smoke|co)\b.*\b(co|smoke)\b|\bcombo(ination)?\s+(smoke|detector)/i, "smoke-co"],
  [/\bsmoke\b/i, "smoke"],
  [/\bcarbon\s+monoxide\b|\bco\s+(detector|alarm)\b/i, "co"],
  [/\bceiling\s+fan\b|\bfan\s*\/?\s*light\b/i, "fan-ceiling"],
  [/\b(exhaust|vent(ilation)?|bath)\s+fan\b/i, "fan-exhaust"],
  [/\bgfci?\b|\bground\s+fault\b/i, "receptacle-gfci"],
  [/\bweather\s*-?\s*proof\b|\bwp\b|\bexterior\s+(outlet|receptacle)/i, "receptacle-weatherproof"],
  [/\b(240|250|220)\s*v\.?|\brange\b|\bdryer\b/i, "receptacle-240"],
  [/\bdedicated\b/i, "receptacle-dedicated"],
  [/\b(outlet|receptacle|duplex|quad|plug)\b/i, "receptacle"],
  [/\b(chime|door\s*bell)\b/i, "doorbell"],
  [/\b(tv|television|cable|coax)\b/i, "tv"],
  [/\b(data|phone|telephone|cat\s*\d|network)\b/i, "data"],
  [/\bthermostat\b/i, "thermostat"],
  [/\bjunction\b|\bj[\s-]*box\b/i, "junction"],
  [/\b(can|recessed|disc|wafer|downlight|pot)\s+light/i, "light-recessed"],
  [/\b(exterior|outdoor|flood|coach|soffit)\b.*\blight/i, "light-exterior"],
  [/\b(light|lamp|fixture|luminaire|pendant|sconce|chandelier|strip)\b/i, "light"],
];
/** Plan-legend wording that the general rules would get wrong: a TV outlet is not a plain outlet, a garage-door outlet is dedicated. */
const FIRST: [RegExp, DeviceKind][] = [
  [/\b(tv|television|cable|coax)\b/i, "tv"],
  [/\bgarage\s+door\b|\bdisposal\b|\bdish\s*washer\b|\bmicrowave\b|\bfridge\b|\brefrigerator\b/i, "receptacle-dedicated"],
  [/^\s*(bath\s+)?fan\s*$/i, "fan-exhaust"],
  [/\bceiling\s+(classic|light|fixture)\b/i, "light"],
  [/\bfan\b.*\bblad/i, "fan-ceiling"],
  [/^\W*fan\W*$/i, "fan-exhaust"],
  [/\boutlet\s+(gf|of|gfi|gfci)\b/i, "receptacle-gfci"],
];
export function kindOfDesc(desc: string): DeviceKind | null {
  for (const [re, k] of FIRST) if (re.test(desc)) return k;
  for (const [re, k] of KINDS) if (re.test(desc)) return k;
  if (/detector/i.test(desc)) return "smoke"; // a garbled "smoke" with the word detector intact
  return null;
}

const cx = (b: PBox) => b.x + b.w / 2, cy = (b: PBox) => b.y + b.h / 2;

/**
 * The legend's rows: the biggest column of short notes stacked one under another. A note placed out on the plan
 * ("doorbell chime, place edge against wall") is not part of it.
 */
export function legendColumn(rows: LegendRow[]): LegendRow[] {
  const rs = rows.filter((r) => r.text.trim() && r.box.h > 0);
  let best: LegendRow[] = [];
  for (const r of rs) {
    const col = rs.filter((q) => Math.abs(q.box.x - r.box.x) < Math.max(q.box.h, r.box.h)).sort((a, b) => a.box.y - b.box.y);
    // Split the column where the gap between rows is more than a few row heights.
    let run: LegendRow[] = [];
    for (const q of col) {
      const prev = run[run.length - 1];
      if (prev && q.box.y - (prev.box.y + prev.box.h) > Math.max(prev.box.h, q.box.h) * 2.5) { if (run.length > best.length) best = run; run = []; }
      run.push(q);
    }
    if (run.length > best.length) best = run;
  }
  return best.length >= 3 ? best : [];
}

/** The sample stamp for each legend row: a stamp just left of the row's words and level with them, closest pairs first. */
export function legendSamples(stamps: PBox[], allRows: LegendRow[]): { samples: Sample[]; used: Set<number> } {
  const rows = legendColumn(allRows).filter((r) => !/^\s*(symbols?|legend|symbol\s+legend|electrical\s+legend)\s*:?\s*$/i.test(r.text));
  const pairs: { r: number; s: number; cost: number }[] = [];
  rows.forEach((r, ri) => {
    const reach = Math.max(r.box.h * 4, 40);
    stamps.forEach((st, si) => {
      const dy = Math.abs(cy(st) - cy(r.box)), gap = r.box.x - (st.x + st.w);
      if (dy > r.box.h * 0.75 || gap < -r.box.h * 0.5 || gap > reach) return;
      pairs.push({ r: ri, s: si, cost: dy / r.box.h + Math.max(0, gap) / reach });
    });
  });
  pairs.sort((a, b) => a.cost - b.cost);
  const used = new Set<number>(), got = new Map<number, number>();
  for (const p of pairs) if (!used.has(p.s) && !got.has(p.r)) { used.add(p.s); got.set(p.r, p.s); }
  const samples: Sample[] = [...got.entries()].sort((a, b) => a[0] - b[0]).map(([ri, si]) => {
    const text = rows[ri].text.replace(/\s+/g, " ").trim();
    return { kind: kindOfDesc(text), desc: text, box: stamps[si] };
  });
  return { samples, used };
}

/** Area-averaged resample to n×n, then zero mean and unit length so a dot product is a correlation. */
export function signature(img: Img, n = 24): Float32Array {
  const out = new Float32Array(n * n);
  if (!img.w || !img.h) return out;
  const fx = img.w / n, fy = img.h / n;
  for (let ty = 0; ty < n; ty++) for (let tx = 0; tx < n; tx++) {
    const x0 = tx * fx, x1 = x0 + fx, y0 = ty * fy, y1 = y0 + fy;
    let s = 0, wsum = 0;
    for (let y = Math.floor(y0); y < Math.ceil(y1); y++) {
      const wy = Math.min(y + 1, y1) - Math.max(y, y0);
      if (wy <= 0 || y >= img.h) continue;
      for (let x = Math.floor(x0); x < Math.ceil(x1); x++) {
        const wx = Math.min(x + 1, x1) - Math.max(x, x0);
        if (wx <= 0 || x >= img.w) continue;
        s += img.a[y * img.w + x] * wx * wy; wsum += wx * wy;
      }
    }
    out[ty * n + tx] = wsum ? s / wsum : 0;
  }
  let m = 0;
  for (const v of out) m += v;
  m /= out.length;
  let ss = 0;
  for (let i = 0; i < out.length; i++) { out[i] -= m; ss += out[i] * out[i]; }
  const k = ss > 1e-12 ? 1 / Math.sqrt(ss) : 0;
  for (let i = 0; i < out.length; i++) out[i] *= k;
  return out;
}

const dot = (a: Float32Array, b: Float32Array) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

export type ClassifyOpts = { n?: number; sizeWeight?: number; threshold?: number };

/**
 * Matches every stamp outside the legend against the legend samples (four rotations, with a penalty for a size that
 * doesn't fit). `inkOf(box)` gives the stamp's own pixels for a page-unit box: ideally the page drawn with its
 * markups minus the page drawn without them, so wall lines under a stamp don't count.
 */
export function classifyStamps(stamps: PBox[], rows: LegendRow[], inkOf: (b: PBox) => Img, o: ClassifyOpts = {}): DrawnResult {
  const n = o.n ?? 24, kw = o.sizeWeight ?? 0.3, thr = o.threshold ?? 0.4;
  const { samples, used } = legendSamples(stamps, rows);
  if (!samples.length) return { samples, symbols: [], legendBox: null };
  const tpl = samples.map((s) => {
    let img = inkOf(s.box);
    const sigs: { sig: Float32Array; w: number; h: number }[] = [];
    for (let r = 0; r < 4; r++) { sigs.push({ sig: signature(img, n), w: r % 2 ? s.box.h : s.box.w, h: r % 2 ? s.box.w : s.box.h }); img = rot90(img); }
    return { s, sigs };
  });
  // The legend's own area: its rows and samples, padded a little. Stamps there are legend art, not devices.
  const col = legendColumn(rows);
  const xs = [...col.map((r) => r.box), ...samples.map((s) => s.box)];
  const pad = Math.max(...col.map((r) => r.box.h), 10);
  const lb: PBox = { x: Math.min(...xs.map((b) => b.x)) - pad, y: Math.min(...xs.map((b) => b.y)) - pad, w: 0, h: 0 };
  lb.w = Math.max(...xs.map((b) => b.x + b.w)) + pad - lb.x; lb.h = Math.max(...xs.map((b) => b.y + b.h)) + pad - lb.y;
  const inLegend = (b: PBox) => cx(b) > lb.x && cx(b) < lb.x + lb.w && cy(b) > lb.y && cy(b) < lb.y + lb.h;
  const maxSide = Math.max(...samples.map((s) => Math.max(s.box.w, s.box.h)));
  const symbols: DrawnSymbol[] = [];
  stamps.forEach((b, i) => {
    if (used.has(i) || inLegend(b) || b.w <= 0 || b.h <= 0) return;
    const at = { x: cx(b), y: cy(b) };
    if (Math.max(b.w, b.h) > maxSide * 4) { symbols.push({ box: b, at, kind: null, desc: null, score: 0 }); return; }
    const q = signature(inkOf(b), n);
    let best = { score: -Infinity, t: tpl[0] };
    for (const t of tpl) for (const r of t.sigs) {
      const sc = dot(q, r.sig) - kw * (Math.abs(Math.log(b.w / r.w)) + Math.abs(Math.log(b.h / r.h)));
      if (sc > best.score) best = { score: sc, t };
    }
    const ok = best.score >= thr;
    symbols.push({ box: b, at, kind: ok ? best.t.s.kind : null, desc: ok ? best.t.s.desc : null, score: Math.round(best.score * 100) / 100 });
  });
  return { samples, symbols, legendBox: lb };
}

/** Kinds a drawn legend can stand in for. A legend that shows one kind of a family replaces the whole generated family. */
const FAMILY: Partial<Record<DeviceKind, string>> = {
  receptacle: "rec", "receptacle-gfci": "rec", "receptacle-weatherproof": "rec", "receptacle-240": "rec",
  switch: "sw", "switch-3way": "sw", "switch-dimmer": "sw",
  light: "light", "light-recessed": "light", "light-exterior": "light", "fan-ceiling": "light",
  smoke: "smoke", "smoke-co": "smoke", co: "smoke",
  doorbell: "doorbell", tv: "tv", data: "data", thermostat: "thermostat",
};

function segDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}
/** The room a point is in, or else the room whose wall is nearest (an outlet drawn on the wall line, an outside light). */
export function roomAt(p: Pt, rooms: Room[]): Room | undefined {
  const inside = rooms.filter((r) => pointInPoly(p, r.poly));
  if (inside.length) return inside.sort((a, b) => Math.abs(polyArea(a.poly)) - Math.abs(polyArea(b.poly)))[0];
  let best: Room | undefined, bd = Infinity;
  for (const r of rooms) for (let i = 0; i < r.poly.length; i++) {
    const d = segDist(p, r.poly[i], r.poly[(i + 1) % r.poly.length]);
    if (d < bd) { bd = d; best = r; }
  }
  return best;
}
const polyArea = (p: Pt[]) => p.reduce((s, q, i) => s + q.x * p[(i + 1) % p.length].y - p[(i + 1) % p.length].x * q.y, 0) / 2;

/** Devices from the drawn symbols, each in the room it sits in. `ft` is feet per page unit (rooms are in feet). */
export function drawnDevices(symbols: DrawnSymbol[], rooms: Room[], ft: number): Device[] {
  const out: Device[] = [];
  let n = 0;
  for (const s of symbols) {
    if (!s.kind) continue;
    const at = { x: s.at.x * ft, y: s.at.y * ft }, r = roomAt(at, rooms);
    if (!r) continue;
    const k = s.kind, rec = k.startsWith("receptacle");
    out.push({
      id: `drawn-${++n}`, kind: k, at, roomId: r.id,
      reason: `Drawn on the plan as "${s.desc}".`, cite: "Plan symbol legend",
      gfci: (rec && GFCI_ROOMS.includes(r.type)) || k === "receptacle-gfci" || k === "receptacle-weatherproof" || undefined,
    });
  }
  return out;
}

/**
 * A layout that takes the designer's drawn devices as the takeoff. Generated devices stay only for families the legend
 * doesn't cover (bath exhaust fans, appliance circuits and so on), so the estimate is the plan's count plus what code
 * adds that the plan leaves off.
 */
export function layoutFromDrawn(rooms: Room[], drawn: DrawnResult, ft: number, a: Assumptions): Layout {
  const g = generate(rooms, a);
  const covered = new Set(drawn.samples.map((s) => (s.kind ? FAMILY[s.kind] : undefined)).filter(Boolean) as string[]);
  const fromPlan = drawnDevices(drawn.symbols, rooms, ft);
  const kept = g.devices.filter((d) => {
    const f = FAMILY[d.kind];
    // A dedicated appliance receptacle stays: plans rarely draw the dishwasher or disposal plug.
    return !(f && covered.has(f)) || d.kind === "receptacle-dedicated";
  });
  // Generated switches that turned on a kept load (an exhaust fan) stay with it.
  const devices = [...fromPlan, ...kept];
  const notes = [...g.notes];
  const unknown = drawn.symbols.filter((s) => !s.kind).length;
  if (unknown) notes.push(`${unknown} drawn symbol${unknown === 1 ? " doesn't" : "s don't"} match the legend. Check them on the sheet.`);
  const plainWet = fromPlan.filter((d) => d.kind === "receptacle" && d.gfci).length;
  if (plainWet) notes.push(`${plainWet} receptacle${plainWet === 1 ? " is" : "s are"} drawn as plain outlets in rooms that need GFCI protection. Price GFCI breakers or devices for them.`);
  return { rooms, devices, circuits: autoCircuits({ devices, rooms, assumptions: g.assumptions }), assumptions: g.assumptions, questions: g.questions, notes, suppressed: [] };
}

/**
 * A layout that is only the designer's plan, counted: each count marker whose name says what it is (the person named it, or the auto
 * matcher took the name from the legend) becomes a device in the room it sits in. Nothing is generated on top. Circuits, the panel
 * directory and home runs are then built from those devices alone. `counts` are in page units; `ft` is feet per page unit.
 */
export function layoutFromCounts(rooms: Room[], counts: { label: string; at: Pt }[], ft: number, a: Assumptions): { layout: Layout; used: number; unnamed: string[] } {
  const symbols: DrawnSymbol[] = [], unnamed = new Set<string>();
  for (const c of counts) {
    const kind = kindOfDesc(c.label);
    if (!kind) { unnamed.add(c.label); continue; }
    symbols.push({ box: { x: c.at.x, y: c.at.y, w: 0, h: 0 }, at: c.at, kind, desc: c.label, score: 1 });
  }
  const devices = drawnDevices(symbols, rooms, ft);
  const asm = { ...a };
  const notes = [`Counted from the designer's plan: ${devices.length} devices. Nothing was added by the code rules, so this is the plan's own count.`];
  if (unnamed.size) notes.push(`These count names are not a device type I know, so they are left out: ${[...unnamed].join(", ")}.`);
  const layout: Layout = { rooms, devices, circuits: autoCircuits({ devices, rooms, assumptions: asm }), assumptions: asm, questions: [], notes, suppressed: [] };
  return { layout, used: devices.length, unnamed: [...unnamed] };
}
