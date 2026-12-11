import { dilate, simplify, traceContour, wallMask, type Raster } from "../rasterfill";
import { isEntryLevel, type Opening, type Pt, type Room, type RoomType } from "./types";
import { area, centroid, edgeLen } from "./geom";

export type Region = { poly: Pt[]; areaPx: number; bbox: { x0: number; y0: number; x1: number; y1: number }; radiusPx: number };

const erode = (m: Uint8Array, w: number, h: number, r: number): Uint8Array => {
  const inv = new Uint8Array(m.length); for (let i = 0; i < m.length; i++) inv[i] = m[i] ? 0 : 1;
  const d = dilate(inv, w, h, r); for (let i = 0; i < d.length; i++) d[i] = d[i] ? 0 : 1; return d;
};

/**
 * Find every closed space on a rendered plan. Walls are dark ink. Doors are gaps in the walls, so the walls are grown by a radius to close them.
 * Big radii go first: they separate rooms that a doorway would otherwise join. Each accepted room is then blocked, so smaller radii can find
 * the closets and small rooms the big radius swallowed (their doorway now opens onto a blocked room, so they are closed).
 * Regions that touch the image border (the outside) or are too small or too big are skipped.
 */
export function detectRegions(img: Raster, opts: { radiiPx: number[]; minAreaPx: number; maxAreaPx: number; threshold?: number; simplifyEps?: number; walls?: Uint8Array; taken?: Uint8Array }): Region[] {
  const { w, h } = img, n = w * h;
  const walls = opts.walls ?? wallMask(img, opts.threshold ?? 170);
  const taken = opts.taken ? opts.taken.slice() : new Uint8Array(n);
  const out: Region[] = [];
  const label = new Int32Array(n), q = new Int32Array(n);
  for (const R of [...opts.radiiPx].sort((a, b) => b - a)) {
    const blocked = new Uint8Array(n); for (let i = 0; i < n; i++) blocked[i] = walls[i] | taken[i];
    const closed = dilate(blocked, w, h, R);
    label.fill(-1);
    const comps: { count: number; border: boolean; x0: number; y0: number; x1: number; y1: number }[] = [];
    for (let s = 0; s < n; s++) {
      if (closed[s] || label[s] >= 0) continue;
      const id = comps.length; let head = 0, tail = 0, border = false, x0 = w, y0 = h, x1 = 0, y1 = 0;
      q[tail++] = s; label[s] = id;
      while (head < tail) {
        const i = q[head++], x = i % w, y = (i - x) / w;
        if (x === 0 || y === 0 || x === w - 1 || y === h - 1) border = true;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (x > 0 && !closed[i - 1] && label[i - 1] < 0) { label[i - 1] = id; q[tail++] = i - 1; }
        if (x < w - 1 && !closed[i + 1] && label[i + 1] < 0) { label[i + 1] = id; q[tail++] = i + 1; }
        if (y > 0 && !closed[i - w] && label[i - w] < 0) { label[i - w] = id; q[tail++] = i - w; }
        if (y < h - 1 && !closed[i + w] && label[i + w] < 0) { label[i + w] = id; q[tail++] = i + w; }
      }
      comps.push({ count: tail, border, x0, y0, x1, y1 });
    }
    const pad = R + 3;
    comps.forEach((c, id) => {
      if (c.border || c.count < 4) return;
      const x0 = Math.max(0, c.x0 - pad), y0 = Math.max(0, c.y0 - pad), x1 = Math.min(w - 1, c.x1 + pad), y1 = Math.min(h - 1, c.y1 + pad);
      const cw = x1 - x0 + 1, ch = y1 - y0 + 1, m = new Uint8Array(cw * ch), bl = new Uint8Array(cw * ch);
      for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const gi = (y + y0) * w + x + x0; if (label[gi] === id) m[y * cw + x] = 1; if (blocked[gi]) bl[y * cw + x] = 1; }
      let grown = dilate(m, cw, ch, R);
      for (let i = 0; i < grown.length; i++) if (bl[i]) grown[i] = 0;
      grown = dilate(erode(grown, cw, ch, Math.max(1, R - 1)), cw, ch, Math.max(1, R - 1)); // drop the bump pushed through each doorway
      let areaPx = 0; for (let i = 0; i < grown.length; i++) { if (bl[i]) grown[i] = 0; else if (grown[i]) areaPx++; }
      if (areaPx < opts.minAreaPx || areaPx > opts.maxAreaPx) return;
      const ring = simplify(traceContour(grown, cw, ch), opts.simplifyEps ?? Math.max(1.5, R * 0.4));
      if (ring.length < 3) return;
      for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) if (grown[y * cw + x]) taken[(y + y0) * w + x + x0] = 1;
      out.push({ poly: ring.map((p) => ({ x: p.x + x0, y: p.y + y0 })), areaPx, bbox: { x0, y0, x1, y1 }, radiusPx: R });
    });
  }
  return out.sort((a, b) => a.bbox.y0 - b.bbox.y0 || a.bbox.x0 - b.bbox.x0);
}

/** Snap nearly horizontal and vertical edges flat and drop repeated or collinear corners. Tolerance in the polygon's own units. */
export function rectify(poly: Pt[], tol: number): Pt[] {
  const p = poly.map((q) => ({ ...q })), n = p.length;
  for (let i = 0; i < n; i++) {
    const a = p[i], b = p[(i + 1) % n];
    if (Math.abs(a.x - b.x) <= tol && Math.abs(a.y - b.y) > tol) { const x = (a.x + b.x) / 2; a.x = x; b.x = x; }
    else if (Math.abs(a.y - b.y) <= tol && Math.abs(a.x - b.x) > tol) { const y = (a.y + b.y) / 2; a.y = y; b.y = y; }
  }
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = p[(i + n - 1) % n], b = p[i], c = p[(i + 1) % n];
    if (Math.hypot(b.x - a.x, b.y - a.y) < 1e-6) continue;
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-6) continue;
    out.push(b);
  }
  return out.length >= 3 ? out : poly;
}

/** Keyword table for naming rooms from the plan's own text. First match wins, so order matters. */
const NAMES: [RegExp, RoomType][] = [
  [/\b(lift|elevator)\b/, "closet"],
  [/(\b(powder|pwd|half\s*bath|1\/2\s*bath|wc|toilet|lav)\b|\bw\/c\b)/, "halfbath"],
  [/\b(master\s*bath|m\.?\s*bath|bath(room)?|ba|bth|shower|tub)\b/, "bath"],
  [/\b(kitchen|kit|kitchenette)\b/, "kitchen"],
  [/\b(dining|dinette|din|nook|breakfast|eat[\s-]*in)\b/, "dining"],
  [/\b(laundry|laund?|w\/d|wash(er)?|dryer)\b/, "laundry"],
  [/\b(garage|gar|carport|car|shop|workshop)\b/, "garage"],
  [/\b(mech(anical)?|utility|util|furnace|water\s*heater|elec(trical)?)\b/, "utility"],
  [/\b(closet|clo|cl|wic|w\.i\.c\.?|walk[\s-]*in|pantry|linen|storage|stor)\b|(^|\s)w\.i\.?(?=\s|$)/, "closet"],
  [/\b(stair(s|way)?)\b/, "stairs"],
  [/\b(hall(way)?|corridor|gallery)\b/, "hall"],
  [/\bcovered\s+(entry|porch|patio|deck|stoop)\b/, "porch"],
  [/\b(foyer|entry|entrance|vestibule|mud\s*room|mudroom|front\s*hall)\b/, "foyer"],
  [/\b(master|owner'?s|owner(?=\s+(suite|bed))|primary|bed(room)?|bdrm|br|mbr|guest|nursery)\b/, "bedroom"],
  [/\b(office|study|library|den|sewing|craft|hobby|flex|studio|music|exercise|gym|workout)\b/, "office"],
  [/\b(family|fam|great\s*room|living|lounge|rec(reation)?|bonus|loft|sunroom|sun\s*room|media|theater|play\s*room|playroom|game|billiards)\b/, "living"],
  [/\b(porch|patio|deck|lanai|balcony|covered|cov\.?)(?=\s|$)/, "porch"],
  [/\b(basement|crawl|cellar)\b/, "basement"],
];
const DIM = /\d+\s*['"]|\bx\b|\d+\s*sf\b|\d+\s*sq/i;

export function classify(text: string): { type: RoomType; name: string } | null {
  const words = text.trim();
  if (!words) return null;
  const hit = (w: string) => {
    const lower = w.toLowerCase().replace(/[^a-z0-9/'.\s-]/g, " ");
    for (const [re, type] of NAMES) if (re.test(lower)) return { type, name: titleCase(w.replace(DIM, "").replace(/\s+/g, " ").trim()) || type };
    return null;
  };
  // Scanned sheets come through OCR, which misreads a letter now and then (BEDRQOM, KITCHFN). Retry with each long word
  // snapped to the room word it is one letter away from.
  return hit(words) ?? (() => { const fixed = words.replace(/[A-Za-z0-9]{5,}/g, ocrFix); return fixed !== words ? hit(fixed) : null; })();
}
const ROOM_WORDS = ["bedroom", "bathroom", "kitchen", "dining", "laundry", "garage", "closet", "pantry", "foyer", "entry", "office", "family", "living", "porch",
  "primary", "master", "hallway", "stairs", "utility", "mechanical", "basement", "powder", "shower", "mudroom", "storage", "nursery"];
function within1(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, d = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++d > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return d + (a.length - i) + (b.length - j) <= 1;
}
function ocrFix(w: string): string {
  const lw = w.toLowerCase().replace(/0/g, "o").replace(/1/g, "l").replace(/5/g, "s");
  if (ROOM_WORDS.includes(lw)) return lw;
  const m = ROOM_WORDS.find((r) => r.length >= 5 && within1(lw, r));
  return m ?? w;
}
const titleCase = (s: string) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());

const inPoly = (p: Pt, poly: Pt[]) => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++)
    if ((poly[i].y > p.y) !== (poly[j].y > p.y) && p.x < ((poly[j].x - poly[i].x) * (p.y - poly[i].y)) / (poly[j].y - poly[i].y) + poly[i].x) c = !c;
  return c;
};

export type TextBit = { str: string; x: number; y: number; w?: number; h?: number };

/** Paint over text boxes (pixel coordinates) so room labels and dimensions are not mistaken for walls. A label in a narrow hall would otherwise
 *  close the hall in two once the gaps are bridged. Any wall a box happens to clip is a small gap the doorway closing repairs. Works on a copy. */
export function eraseBoxes(img: Raster, rects: { x: number; y: number; w: number; h: number }[], pad = 1): Raster {
  const data = new Uint8ClampedArray(img.data);
  for (const r of rects) {
    const x0 = Math.max(0, Math.floor(r.x - pad)), x1 = Math.min(img.w, Math.ceil(r.x + r.w + pad));
    const y0 = Math.max(0, Math.floor(r.y - pad)), y1 = Math.min(img.h, Math.ceil(r.y + r.h + pad));
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * img.w + x) * 4; data[i] = data[i + 1] = data[i + 2] = 255; data[i + 3] = 255; }
  }
  return { w: img.w, h: img.h, data };
}

/** Turn detected regions into rooms in feet, named from the text inside them. `feetPerPx` converts the raster to feet. */
export function regionsToRooms(regions: Region[], texts: TextBit[], feetPerPx: number, forced?: ({ type: RoomType; name: string; src?: string } | undefined)[], origin: Pt = { x: 0, y: 0 }): Room[] {
  const rooms: Room[] = [];
  const counts: Partial<Record<RoomType, number>> = {};
  regions.forEach((r, i) => {
    const poly = r.poly;
    const inside = texts.filter((t) => inPoly({ x: t.x, y: t.y }, poly)).sort((a, b) => a.y - b.y || a.x - b.x);
    // the first text line that names a room wins; dimension strings are ignored
    const label = inside.map((t) => t.str.trim()).filter((s) => s && !/^[\d'"\-xX\s.]+$/.test(s));
    let found: { type: RoomType; name: string; src?: string } | null = forced?.[i] ?? null;
    // two different room names in one closed space means an open plan (living room and kitchen with no wall between)
    const singles: { type: RoomType; name: string }[] = [];
    for (const l of label) { const c = classify(l); if (c && !singles.some((x) => x.type === c.type)) singles.push(c); }
    let merged: string[] | undefined;
    if (!found && singles.length >= 2) {
      const lead = singles.find((x) => x.type === "kitchen") ?? singles[0];
      found = { type: lead.type, name: singles.map((x) => x.name).join(" / ") };
      merged = singles.map((x) => x.name);
    } else if (!found) {
      for (let k = 0; k < label.length && !found; k++) found = classify(label[k] + (label[k + 1] ? " " + label[k + 1] : "")) ?? classify(label[k]);
    }
    const type: RoomType = found?.type ?? "other";
    counts[type] = (counts[type] ?? 0) + 1;
    const fallback = `${type === "other" ? "Room" : titleCase(type)} ${counts[type]}`;
    const ft = rectify(poly.map((p) => ({ x: p.x * feetPerPx + origin.x, y: p.y * feetPerPx + origin.y })), 0.35);
    rooms.push({ id: `r${i + 1}`, name: found && found.name.length <= 40 ? found.name : fallback, type, poly: ft, openings: [], sleeping: type === "bedroom" || undefined, merged, src: forced?.[i]?.src });
  });
  return rooms;
}

// ---------- doors and exterior walls, inferred from which rooms share a wall ----------

type EdgeRef = { room: number; edge: number };
const HUB: Partial<Record<RoomType, number>> = { hall: 5, foyer: 4, living: 3, family: 3, dining: 2, kitchen: 2, stairs: 1 };

const along = (a: Pt, b: Pt, p: Pt) => { const L = Math.hypot(b.x - a.x, b.y - a.y) || 1; return ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / L; };
const axis = (a: Pt, b: Pt): "h" | "v" | null => {
  const dx = Math.abs(b.x - a.x), dy = Math.abs(b.y - a.y);
  if (dy <= dx * 0.05 && dx > 0) return "h"; if (dx <= dy * 0.05 && dy > 0) return "v"; return null;
};

export type Shared = { a: EdgeRef; b: EdgeRef; mid: Pt; len: number };

/** Walls two rooms share: edges that are parallel, close (a wall thickness apart) and overlapping for at least `minOverlapFt`. */
export function sharedWalls(rooms: Room[], tolFt = 1.5, minOverlapFt = 2.5): Shared[] {
  const out: Shared[] = [];
  for (let i = 0; i < rooms.length; i++) for (let j = i + 1; j < rooms.length; j++) {
    const A = rooms[i].poly, B = rooms[j].poly;
    for (let e = 0; e < A.length; e++) for (let f = 0; f < B.length; f++) {
      const a0 = A[e], a1 = A[(e + 1) % A.length], b0 = B[f], b1 = B[(f + 1) % B.length];
      const ax = axis(a0, a1), bx = axis(b0, b1);
      if (!ax || ax !== bx) continue;
      const fixedA = ax === "h" ? (a0.y + a1.y) / 2 : (a0.x + a1.x) / 2, fixedB = ax === "h" ? (b0.y + b1.y) / 2 : (b0.x + b1.x) / 2;
      if (Math.abs(fixedA - fixedB) > tolFt) continue;
      const [as, ae] = ax === "h" ? [Math.min(a0.x, a1.x), Math.max(a0.x, a1.x)] : [Math.min(a0.y, a1.y), Math.max(a0.y, a1.y)];
      const [bs, be] = ax === "h" ? [Math.min(b0.x, b1.x), Math.max(b0.x, b1.x)] : [Math.min(b0.y, b1.y), Math.max(b0.y, b1.y)];
      const lo = Math.max(as, bs), hi = Math.min(ae, be);
      if (hi - lo < minOverlapFt) continue;
      const m = (lo + hi) / 2, mid = ax === "h" ? { x: m, y: fixedA } : { x: fixedA, y: m };
      out.push({ a: { room: i, edge: e }, b: { room: j, edge: f }, mid, len: hi - lo });
    }
  }
  return out;
}

// a wall shared only with a porch or patio is still an outside wall: the front door opens onto the porch
const hasEdgeRoomOn = (rooms: Room[], shared: Shared[], r: number, e: number) => shared.some((s) =>
  ((s.a.room === r && s.a.edge === e) && rooms[s.b.room]?.type !== "porch") || ((s.b.room === r && s.b.edge === e) && rooms[s.a.room]?.type !== "porch"));

const opening = (r: Room, edge: number, mid: Pt, width: number, kind: Opening["kind"]): Opening => {
  const a = r.poly[edge], b = r.poly[(edge + 1) % r.poly.length], L = edgeLen(r, edge);
  const off = Math.max(0, Math.min(L - width, along(a, b, mid) - width / 2));
  return { edge, offset: Math.round(off * 10) / 10, width, kind };
};

/**
 * Guess doors and exterior doors. This is a guess: a plan's doors are drawn as arcs and are not read here.
 * Each room gets one doorway onto its best-connected neighbour (halls first). The foyer or living room gets a front door and a
 * kitchen, dining or family room gets a rear door, and the garage gets an overhead door. Every opening is editable.
 */
export function inferOpenings(rooms: Room[]): Room[] {
  const out = rooms.map((r) => ({ ...r, openings: [...r.openings] }));
  const shared = sharedWalls(out);
  const hub = (r: Room) => HUB[r.type] ?? 0;
  const linked = new Set<number>();
  // connect rooms in order of how "hub-like" the neighbour is, so bedrooms open onto the hall
  const order = out.map((_, i) => i).sort((p, q) => hub(out[p]) - hub(out[q]));
  for (const i of order) {
    const mine = shared.filter((s) => s.a.room === i || s.b.room === i).map((s) => ({ s, other: s.a.room === i ? s.b : s.a, me: s.a.room === i ? s.a : s.b }));
    if (!mine.length) continue;
    if (out[i].openings.some((o) => (o.kind === "door" || o.kind === "opening") && !o.toCloset)) continue;
    mine.sort((x, y) => hub(out[y.other.room]) - hub(out[x.other.room]) || y.s.len - x.s.len);
    // closets and baths open onto the room they are shared most with; others onto the best hub
    const pick = hub(out[i]) >= 3 ? mine.sort((x, y) => hub(out[y.other.room]) - hub(out[x.other.room]) || y.s.len - x.s.len)[0] : mine[0];
    const open = hub(out[i]) >= 2 && hub(out[pick.other.room]) >= 2 || (out[i].type === "dining" || out[i].type === "kitchen");
    const w = open ? 6 : 3, kind: Opening["kind"] = open ? "opening" : "door";
    out[i].openings.push(opening(out[i], pick.me.edge, pick.s.mid, w, kind));
    out[pick.other.room].openings.push({ ...opening(out[pick.other.room], pick.other.edge, pick.s.mid, w, kind), ...(out[i].type === "closet" ? { toCloset: true } : {}) });
    linked.add(i); linked.add(pick.other.room);
  }
  // A room whose outline the read left ragged or set back from its neighbours (thick walls, a jog drawn on the slant) shares no wall
  // within the tolerance, and would get no door and so no light switch. Give it a door on its edge nearest the closest room within 4 ft,
  // halls and other hubs first.
  const segGap = (p: Pt, a: Pt, b: Pt) => { const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2)); return Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y); };
  const NO_DOOR: RoomType[] = ["porch", "garage", "stairs"];
  for (let i = 0; i < out.length; i++) {
    const r = out[i];
    if (NO_DOOR.includes(r.type) || r.openings.some((o) => (o.kind === "door" || o.kind === "opening") && !o.toCloset)) continue;
    let best: { e: number; j: number; d: number; m: Pt } | undefined;
    // a ragged outline is all short pieces: any piece of a foot or more
    for (let e = 0; e < r.poly.length; e++) {
      if (edgeLen(r, e) < 1) continue;
      const a = r.poly[e], b = r.poly[(e + 1) % r.poly.length], m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      for (let j = 0; j < out.length; j++) {
        if (j === i || NO_DOOR.includes(out[j].type) && out[j].type !== "stairs") continue;
        const P = out[j].poly; let d = Infinity;
        for (let f = 0; f < P.length; f++) d = Math.min(d, segGap(m, P[f], P[(f + 1) % P.length]));
        if (d > 4) continue;
        const score = d - 0.5 * hub(out[j]);
        if (!best || score < best.d) best = { e, j, d: score, m };
      }
    }
    if (best) r.openings.push(opening(r, best.e, best.m, Math.min(3, edgeLen(r, best.e)), "door"));
  }
  // exterior walls: long edges no other room shares
  const ext = (i: number) => out[i].poly.map((_, e) => e).filter((e) => edgeLen(out[i], e) >= 4 && axis(out[i].poly[e], out[i].poly[(e + 1) % out[i].poly.length]) && !hasEdgeRoomOn(out, shared, i, e));
  const longest = (i: number) => ext(i).sort((p, q) => edgeLen(out[i], q) - edgeLen(out[i], p))[0];
  const mid = (i: number, e: number): Pt => { const a = out[i].poly[e], b = out[i].poly[(e + 1) % out[i].poly.length]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
  const by = (types: RoomType[]) => out.map((r, i) => i).filter((i) => types.includes(out[i].type) && longest(i) != null);
  // a porch is outside: the front door is where the entry (or, failing that, the room sharing the most wall with it) meets the porch
  const DOORWAY: RoomType[] = ["foyer", "living", "family", "kitchen", "dining", "hall", "laundry"]; // rooms a door to a porch opens from
  const onPorch = shared.map((s) => (out[s.a.room].type === "porch" && DOORWAY.includes(out[s.b.room].type) ? { s, me: s.b } : out[s.b.room].type === "porch" && DOORWAY.includes(out[s.a.room].type) ? { s, me: s.a } : null))
    .filter((x): x is { s: Shared; me: EdgeRef } => !!x).sort((x, y) => Number(out[y.me.room].type === "foyer") - Number(out[x.me.room].type === "foyer") || y.s.len - x.s.len);
  const doors = new Set<number>(), porchUsed = new Set<number>();
  for (const x of onPorch) {
    const porch = x.s.a.room === x.me.room ? x.s.b.room : x.s.a.room;
    if (doors.has(x.me.room) || porchUsed.has(porch)) continue; // one door onto each porch or patio
    out[x.me.room].openings.push(opening(out[x.me.room], x.me.edge, x.s.mid, 3, "exterior")); doors.add(x.me.room); porchUsed.add(porch);
    if (doors.size >= 2) break;
  }
  // the entry always gets the front door. One drawn with a ragged outline may not line up with the porch wall: use its edge nearest a free porch
  // (each entry of a duplex or a row of townhomes has its own)
  const foyers = out.map((r, i) => (r.type === "foyer" ? i : -1)).filter((i) => i >= 0);
  const foyer = foyers[0] ?? -1;
  // (the outline is walked every half foot, so a ragged one with no long piece still finds the point nearest the porch)
  const walk = (r: Room) => r.poly.flatMap((a, e) => { const b = r.poly[(e + 1) % r.poly.length], k = Math.max(1, Math.ceil(edgeLen(r, e) / 0.5));
    return Array.from({ length: k }, (_, t) => ({ e, p: { x: a.x + ((b.x - a.x) * (t + 0.5)) / k, y: a.y + ((b.y - a.y) * (t + 0.5)) / k } })); });
  const gapTo = (p: Pt, r: Room) => { let d = Infinity; for (let q = 0; q < r.poly.length; q++) d = Math.min(d, segGap(p, r.poly[q], r.poly[(q + 1) % r.poly.length])); return d; };
  for (const foyer of foyers) if (!doors.has(foyer)) {
    const f = out[foyer], pts = walk(f);
    let best: { e: number; p: Pt; porch: number; d: number } | undefined;
    for (let porch = 0; porch < out.length; porch++) {
      if (out[porch].type !== "porch" || porchUsed.has(porch)) continue;
      for (const q of pts) { const d = gapTo(q.p, out[porch]); if (d <= 5 && (!best || d < best.d)) best = { ...q, porch, d }; }
    }
    if (best) { f.openings.push(opening(f, best.e, best.p, Math.min(3, edgeLen(f, best.e)), "exterior")); doors.add(foyer); porchUsed.add(best.porch); }
  }
  // an upper floor or a basement has no front or back door to guess at (doors onto a drawn patio were placed above)
  if (!isEntryLevel(out)) return out;
  // an entry with no porch drawn and an outline too ragged for a long outside wall still has its front door: walk its outline and take
  // the middle of the longest stretch (2.5 ft or more) that faces no other room within 1.5 ft, the outside
  for (const fi of foyers) if (!doors.has(fi)) {
    const f = out[fi], P = f.poly, pts: { e: number; p: Pt; free: boolean }[] = [];
    for (let e = 0; e < P.length; e++) {
      const a = P[e], b = P[(e + 1) % P.length], L = edgeLen(f, e), k = Math.max(1, Math.ceil(L / 0.5));
      for (let t = 0; t < k; t++) {
        const p = { x: a.x + ((b.x - a.x) * (t + 0.5)) / k, y: a.y + ((b.y - a.y) * (t + 0.5)) / k }; let d = Infinity;
        for (let j = 0; j < out.length && d >= 1.5; j++) { if (j === fi || out[j].type === "porch") continue; const Q = out[j].poly; for (let q = 0; q < Q.length; q++) d = Math.min(d, segGap(p, Q[q], Q[(q + 1) % Q.length])); }
        pts.push({ e, p, free: d >= 1.5 });
      }
    }
    // longest run of free points around the closed outline (0.5 ft apart)
    let best: { s: number; n: number } | undefined;
    const N = pts.length, start = pts.findIndex((q) => !q.free);
    if (start >= 0) for (let k = 0, run = 0, s0 = 0; k <= N; k++) {
      const q = pts[(start + k) % N];
      if (k < N && q.free) { if (!run) s0 = start + k; run++; } else { if (run && (!best || run > best.n)) best = { s: s0, n: run }; run = 0; }
    }
    if (best && best.n * 0.5 >= 2.5) {
      const m = pts[(best.s + Math.floor(best.n / 2)) % N];
      f.openings.push(opening(f, m.e, m.p, Math.min(3, edgeLen(f, m.e)), "exterior")); doors.add(fi);
    }
  }
  const front = doors.has(foyer) ? foyer : by(["foyer"])[0] ?? (doors.size ? [...doors][0] : by(["living"])[0] ?? by(["family"])[0]);
  if (front != null && !doors.has(front)) { const e = longest(front)!; out[front].openings.push(opening(out[front], e, mid(front, e), 3, "exterior")); doors.add(front); }
  const rear = by(["kitchen", "dining", "family", "living"]).filter((i) => !doors.has(i))[0];
  if (rear != null) { const e = longest(rear)!; out[rear].openings.push(opening(out[rear], e, mid(rear, e), 3, "exterior")); }
  // a two-car garage has one 16 ft door; a three-car garage (named so, or about 700 sq ft and up) has a 16 ft and a 9 ft door along the same wall
  for (const g of by(["garage"])) {
    const r = out[g];
    // the door wall is often traced as short pieces (the doors are gaps the outline steps into): pieces on one line (or stepped out by a wall thickness at a door header) count as one wall
    const lines = new Map<string, { es: number[]; lo: number; hi: number; h: boolean; c: number }>();
    for (const e of ext(g)) {
      const p = r.poly[e], q = r.poly[(e + 1) % r.poly.length], h = axis(p, q) === "h", c = h ? (p.y + q.y) / 2 : (p.x + q.x) / 2;
      const key = [...lines.keys()].find((k) => { const l = lines.get(k)!; return l.h === h && Math.abs(l.c - c) <= 2.5; }) ?? `${h}${c}`;
      const l = lines.get(key) ?? { es: [], lo: Infinity, hi: -Infinity, h, c };
      l.es.push(e); l.lo = Math.min(l.lo, h ? p.x : p.y, h ? q.x : q.y); l.hi = Math.max(l.hi, h ? p.x : p.y, h ? q.x : q.y); lines.set(key, l);
    }
    const line = [...lines.values()].sort((x, y) => y.hi - y.lo - (x.hi - x.lo))[0];
    const e = line ? line.es.sort((x, y) => edgeLen(r, y) - edgeLen(r, x))[0] : longest(g)!, L = line ? line.hi - line.lo : edgeLen(r, e);
    const a = line ? (line.h ? { x: line.lo, y: line.c } : { x: line.c, y: line.lo }) : r.poly[e], b = line ? (line.h ? { x: line.hi, y: line.c } : { x: line.c, y: line.hi }) : r.poly[(e + 1) % r.poly.length];
    // each door sits on the piece of that wall nearest where it goes
    const on = (pt: Pt) => (line ? line.es : [e]).map((k) => { const p = r.poly[k], q = r.poly[(k + 1) % r.poly.length], t = Math.max(0, Math.min(1, along(p, q, pt) / (edgeLen(r, k) || 1))); return { k, d: Math.hypot(p.x + (q.x - p.x) * t - pt.x, p.y + (q.y - p.y) * t - pt.y) }; }).sort((x, y) => x.d - y.d)[0].k;
    const cars = Number((r.name.match(/\b([2-6])\s*-?\s*car\b/i) ?? [])[1] ?? 0) || (area(r.poly) >= 700 ? 3 : 2);
    if (cars >= 3 && L >= 30) {
      const at = (d: number): Pt => ({ x: a.x + ((b.x - a.x) * d) / L, y: a.y + ((b.y - a.y) * d) / L });
      const gap = Math.max(1.5, (L - 25) / 3);
      const p1 = at(gap + 8), p2 = at(L - gap - 4.5);
      r.openings.push(opening(r, on(p1), p1, 16, "garage-overhead"), opening(r, on(p2), p2, 9, "garage-overhead"));
    } else { const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; r.openings.push(opening(r, on(m), m, 16, "garage-overhead")); }
  }
  return out;
}

/** Everything the page tool needs in one call. `feetPerPx` converts the raster to feet. */
export function roomsFromPlan(img: Raster, texts: TextBit[], feetPerPx: number, opts: { minSqFt?: number; maxSqFt?: number; doorFt?: number } = {}): { rooms: Room[] } {
  const pxPerSqFt = 1 / (feetPerPx * feetPerPx), door = opts.doorFt ?? 3.4;
  // closing radii: just over half a wide doorway, then smaller for narrow doors and gaps in lines
  const radii = [...new Set([door / 2, door / 3.4, 0.45, 0.12].map((f) => Math.max(1, Math.ceil(f / feetPerPx))))];
  const regions = detectRegions(img, { radiiPx: radii, minAreaPx: Math.round((opts.minSqFt ?? 8) * pxPerSqFt), maxAreaPx: Math.round((opts.maxSqFt ?? 2500) * pxPerSqFt) });
  return { rooms: inferOpenings(regionsToRooms(regions, texts, feetPerPx)) };
}

export const roomArea = (r: Room) => area(r.poly);
export { centroid };
