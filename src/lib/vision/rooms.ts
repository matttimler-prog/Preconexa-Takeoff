import type { Raster } from "../rasterfill";
import { dilate, floodFill, simplify, traceContour } from "../rasterfill";
import { classify, inferOpenings, rectify, type TextBit } from "../resi/detect";
import { area, centroid, pointInPoly } from "../resi/geom";
import { roomSeeds } from "../resi/grow";
import { roomFlags } from "../resi/review";
import { ROOM_TYPES } from "../resi/ops";
import type { Box } from "./pages";
import type { Pt, Room, RoomType } from "../resi/types";

/**
 * Room names and rough outlines from an AI's look at the plan. The answer is untrusted: everything is checked and clamped here, and it only
 * ever tells the wall reader where a room is and what it is called. The walls on the sheet still set each room's shape and size.
 */
export type VisionRoom = { name: string; type: RoomType; /** 0..1 across and down the picture */ poly: Pt[]; label: Box | null; sure: number };

const GRID = 1000, MAX_ROOMS = 80;

export const ROOMS_PROMPT = `This picture is part of a construction sheet. Find every room on the floor plan in it.

Reply with JSON only, no other words:
{"rooms":[{"name":"Dinette","type":"dining","outline":[[x,y],[x,y],[x,y],[x,y]],"label":[x0,y0,x1,y1],"sure":90}]}

- Coordinates are whole numbers from 0 to ${GRID}: x runs left to right and y runs top to bottom across the whole picture.
- "outline": the inside corners of the room at the faces of its walls, in order, 4 to 12 corners. Where a room is open to the next one, close it where the use changes.
- "label": the box around the room's printed name, or null when it has none. A name can sit outside its room with an arrow to it.
- "name": the name printed on the plan, spelled as printed. When a room has no printed name, name it for what is drawn in it and set "sure" to 50 or less.
- "type": one of ${ROOM_TYPES.join(", ")}.
- "sure": 0 to 100, how certain you are of both the name and the outline.
- Include closets, halls, stairs, garages, porches and patios. Leave out elevations, sections, details, schedules, legends, notes and title blocks. If a room is drawn twice (a floor plan and an electrical plan, or an enlarged detail), give it once, on the largest complete floor plan.
- If there is no floor plan, reply {"rooms":[]}.`;

const WORD: Record<RoomType, string> = { bedroom: "Bedroom", living: "Living Room", family: "Family Room", dining: "Dining", kitchen: "Kitchen", bath: "Bath", halfbath: "Powder Room", laundry: "Laundry", hall: "Hall", foyer: "Foyer", closet: "Closet", garage: "Garage", basement: "Basement", utility: "Mechanical", office: "Office", porch: "Porch", stairs: "Stairs", other: "Room" };
const clean = (s: unknown) => (typeof s === "string" ? s.replace(/[^\p{L}\p{N} .,#&/'()+-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 40).trim() : "");
const title = (s: string) => (s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s/(-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase()) : s);
const crosses = (p: Pt[]) => {
  const o = (a: Pt, b: Pt, c: Pt) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)), n = p.length;
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) { if (i === 0 && j === n - 1) continue; const a = p[i]!, b = p[i + 1]!, c = p[j]!, d = p[(j + 1) % n]!; if (o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0) return true; }
  return false;
};

/** The share of polygon a that lies inside b. Works at any size: the sampling follows a. */
export function shareIn(a: Pt[], b: Pt[]): number {
  const xs = a.map((p) => p.x), ys = a.map((p) => p.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  if (Math.min(...b.map((p) => p.x)) > x1 || Math.max(...b.map((p) => p.x)) < x0 || Math.min(...b.map((p) => p.y)) > y1 || Math.max(...b.map((p) => p.y)) < y0) return 0;
  let n = 0, k = 0; const N = 24;
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { const p = { x: x0 + ((i + 0.5) / N) * (x1 - x0), y: y0 + ((j + 0.5) / N) * (y1 - y0) }; if (!pointInPoly(p, a)) continue; n++; if (pointInPoly(p, b)) k++; }
  return n ? k / n : 0;
}

/** Check an answer. Throws when it is not a room list at all; single bad rooms are dropped. */
export function parseRooms(json: unknown): VisionRoom[] {
  const list = Array.isArray(json) ? json : (json as { rooms?: unknown } | null)?.rooms;
  if (!Array.isArray(list)) throw new Error("not a room list");
  const at = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > -0.1 * GRID && v < 1.1 * GRID ? Math.min(1, Math.max(0, v / GRID)) : null);
  const out: VisionRoom[] = [];
  for (const r of list.slice(0, MAX_ROOMS * 2) as Record<string, unknown>[]) {
    if (!r || typeof r !== "object" || !Array.isArray(r["outline"]) || r["outline"].length > 40) continue;
    let bad = false; let poly: Pt[] = [];
    for (const q of r["outline"] as unknown[]) { const x = Array.isArray(q) ? at(q[0]) : null, y = Array.isArray(q) ? at(q[1]) : null; if (x === null || y === null) { bad = true; break; } const l = poly[poly.length - 1]; if (!l || Math.hypot(l.x - x, l.y - y) > 0.001) poly.push({ x, y }); }
    if (poly.length > 3 && Math.hypot(poly[0]!.x - poly[poly.length - 1]!.x, poly[0]!.y - poly[poly.length - 1]!.y) < 0.002) poly.pop();
    if (bad || poly.length < 3) continue;
    // corners given out of order: keep the box around them, which is what the wall reader needs
    if (crosses(poly)) { const xs = poly.map((p) => p.x), ys = poly.map((p) => p.y); poly = [{ x: Math.min(...xs), y: Math.min(...ys) }, { x: Math.max(...xs), y: Math.min(...ys) }, { x: Math.max(...xs), y: Math.max(...ys) }, { x: Math.min(...xs), y: Math.max(...ys) }]; }
    const sf = area(poly); if (sf < 0.0002 || sf > 0.6) continue; // a speck, or the whole sheet
    const given = clean(r["name"]), known = given ? classify(given) : null;
    let type = ROOM_TYPES.includes(r["type"] as RoomType) ? (r["type"] as RoomType) : "other"; if (type === "other" && known) type = known.type;
    const lb = Array.isArray(r["label"]) && r["label"].length === 4 ? (r["label"] as unknown[]).map(at) : null;
    const label = lb && lb.every((v) => v !== null) && lb[2]! > lb[0]! && lb[3]! > lb[1]! && lb[2]! - lb[0]! < 0.35 && lb[3]! - lb[1]! < 0.15 ? { x0: lb[0]!, y0: lb[1]!, x1: lb[2]!, y1: lb[3]! } : null;
    const s = Number(r["sure"]);
    const room: VisionRoom = { name: title(given) || WORD[type], type, poly, label, sure: Number.isFinite(s) ? Math.min(100, Math.max(0, s)) : 50 };
    // the same room twice: keep the surer one
    const twin = out.findIndex((o) => shareIn(o.poly, poly) > 0.7 && shareIn(poly, o.poly) > 0.7);
    if (twin >= 0) { if (room.sure > out[twin]!.sure) out[twin] = room; continue; }
    out.push(room); if (out.length >= MAX_ROOMS) break;
  }
  return out;
}

/** A point well inside a polygon (the middle, or for an L the deepest spot). */
export function innerPoint(poly: Pt[]): Pt {
  const xs = poly.map((p) => p.x), ys = poly.map((p) => p.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const edge = (p: Pt) => { let m = Infinity; for (let i = 0; i < poly.length; i++) { const a = poly[i]!, b = poly[(i + 1) % poly.length]!, dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1))); m = Math.min(m, Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy)); } return m; };
  let best = centroid(poly), d = pointInPoly(best, poly) ? edge(best) * 1.15 : -1; // the middle, unless somewhere is clearly deeper
  for (let i = 1; i < 16; i++) for (let j = 1; j < 16; j++) { const p = { x: x0 + (i / 16) * (x1 - x0), y: y0 + (j / 16) * (y1 - y0) }; if (!pointInPoly(p, poly)) continue; const e = edge(p); if (e > d) { d = e; best = p; } }
  return best;
}

type PxBox = { x: number; y: number; w: number; h: number };
/** The lettering itself, from a rough box around it: whole marks in or touching the box, never a wall or line that runs on past it. Null when nothing there looks like lettering. */
export function tightLabel(im: Raster, b: PxBox): PxBox | null {
  const px = 0.6 * b.h, X0 = Math.max(0, Math.floor(b.x - px)), Y0 = Math.max(0, Math.floor(b.y - px)), X1 = Math.min(im.w, Math.ceil(b.x + b.w + px)), Y1 = Math.min(im.h, Math.ceil(b.y + b.h + px)), w = X1 - X0, h = Y1 - Y0;
  if (w < 8 || h < 6 || w * h > 4e6) return null;
  const ink = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = ((y + Y0) * im.w + x + X0) * 4; if (0.3 * im.data[i]! + 0.59 * im.data[i + 1]! + 0.11 * im.data[i + 2]! < 150) ink[y * w + x] = 1; }
  let u: { x0: number; y0: number; x1: number; y1: number } | null = null, marks = 0; const q: number[] = [];
  for (let s = 0; s < ink.length; s++) {
    if (ink[s] !== 1) continue; let a = w, c = h, e = 0, g = 0, edge = false; q.length = 0; q.push(s); ink[s] = 2;
    while (q.length) { const i = q.pop()!, x = i % w, y = (i - x) / w; if (x < a) a = x; if (x > e) e = x; if (y < c) c = y; if (y > g) g = y; if (!x || !y || x === w - 1 || y === h - 1) edge = true;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const nx = x + dx, ny = y + dy; if (nx >= 0 && ny >= 0 && nx < w && ny < h && ink[ny * w + nx] === 1) { ink[ny * w + nx] = 2; q.push(ny * w + nx); } } }
    if (edge || e - a > 6 * Math.max(6, g - c) || g - c < 0.12 * b.h) continue; // runs on past the box, an underline, or a speck
    const mx = (a + e) / 2 + X0, my = (c + g) / 2 + Y0; if (mx < b.x - 0.25 * b.h || mx > b.x + b.w + 0.25 * b.h || my < b.y - 0.25 * b.h || my > b.y + b.h + 0.25 * b.h) continue;
    marks++; u = u ? { x0: Math.min(u.x0, a), y0: Math.min(u.y0, c), x1: Math.max(u.x1, e), y1: Math.max(u.y1, g) } : { x0: a, y0: c, x1: e, y1: g };
  }
  if (!u || marks < 2 || u.x1 - u.x0 < 10 || u.y1 - u.y0 < 6) return null;
  return { x: u.x0 + X0, y: u.y0 + Y0, w: u.x1 - u.x0 + 1, h: u.y1 - u.y0 + 1 };
}

/** A room's label picture, and a spot inside the room it names. */
export type AiLabel = { box: PxBox; at: Pt };
export type AiText = TextBit & { ai?: true };

/**
 * Tell the wall reader what the AI saw: one name set inside each room, where the plan's own text names nothing there. Real text always wins.
 * The drawn lettering under each label is listed in `rects` so it is not taken for walls. Everything is in pixels of the plan picture.
 */
export function plantNames(im: Raster, seen: VisionRoom[], texts: AiText[], rects: PxBox[], pxPerFt: number): AiLabel[] {
  const real = roomSeeds(texts), labels: AiLabel[] = [];
  for (const r of seen) {
    const poly = r.poly.map((p) => ({ x: p.x * im.w, y: p.y * im.h })), at = innerPoint(poly);
    const lb = r.label ? tightLabel(im, { x: r.label.x0 * im.w, y: r.label.y0 * im.h, w: (r.label.x1 - r.label.x0) * im.w, h: (r.label.y1 - r.label.y0) * im.h }) : null;
    const known = real.some((s) => pointInPoly(s, poly));
    if (lb && !known) { labels.push({ box: lb, at }); rects.push(lb); }
    if (known) continue;
    const word = classify(r.name) ? r.name : r.type === "other" ? null : WORD[r.type]; if (!word) continue;
    texts.push({ str: word, x: at.x, y: at.y, w: 0.4 * pxPerFt, h: 0.4 * pxPerFt, ai: true });
  }
  return labels;
}

/** Move a rough outline's straight sides onto the nearest drawn wall, up to `reach` feet away. `toPx` turns feet into picture pixels. */
export function snapToWalls(poly: Pt[], im: Raster, toPx: (p: Pt) => Pt, pxPerFt: number, reach = 1.6): Pt[] {
  const p = rectify(poly, 1.2), n = p.length, r = Math.round(reach * pxPerFt);
  const dark = (x: number, y: number) => { const X = Math.round(x), Y = Math.round(y); if (X < 0 || Y < 0 || X >= im.w || Y >= im.h) return false; const i = (Y * im.w + X) * 4; return 0.3 * im.data[i]! + 0.59 * im.data[i + 1]! + 0.11 * im.data[i + 2]! < 170; };
  const out = p.map((q) => ({ ...q })), mid = innerPoint(p);
  for (let i = 0; i < n; i++) {
    const a = p[i]!, b = p[(i + 1) % n]!, flat = Math.abs(a.y - b.y) < 1e-6, up = Math.abs(a.x - b.x) < 1e-6; if (flat === up) continue;
    const A = toPx(a), B = toPx(b), L = Math.hypot(B.x - A.x, B.y - A.y); if (L < 1.5 * pxPerFt) continue;
    const dir = flat ? Math.sign(a.y - mid.y) || 1 : Math.sign(a.x - mid.x) || 1; let best = 0, bs = 0.55;
    for (let k = 0; k <= r; k++) for (const o of k ? [k, -k] : [0]) { let c = 0, m = 0; for (let t = 0.1; t <= 0.9; t += 1 / Math.max(20, L / 3)) { m++; const x = A.x + (B.x - A.x) * t + (flat ? 0 : o), y = A.y + (B.y - A.y) * t + (flat ? o : 0); if (dark(x, y)) c++; } const s = c / m - (0.12 * k) / r; if (s > bs) { bs = s; best = o; } }
    if (!best) continue;
    // the room's side of the wall, not its middle
    let face = best; const solid = (o: number) => { let c = 0; for (let t = 0.1; t < 0.95; t += 0.1) if (dark(A.x + (B.x - A.x) * t + (flat ? 0 : o), A.y + (B.y - A.y) * t + (flat ? o : 0))) c++; return c >= 5; };
    while (Math.abs(face - best) < 0.8 * pxPerFt && solid(face - dir)) face -= dir;
    const ft = face / pxPerFt; if (flat) { out[i]!.y = a.y + ft; out[(i + 1) % n]!.y = a.y + ft; } else { out[i]!.x = a.x + ft; out[(i + 1) % n]!.x = a.x + ft; }
  }
  return crosses(out) || area(out) < 0.4 * area(poly) ? p : out;
}

/** Share one open space between the rooms the AI sees in it: each spot goes to the outline it is in, or the nearest one. */
function divide(space: Pt[], parts: Pt[][]): Pt[][] | null {
  const xs = space.map((p) => p.x), ys = space.map((p) => p.y), x0 = Math.min(...xs), y0 = Math.min(...ys), C = 4, w = Math.ceil((Math.max(...xs) - x0) * C) + 2, h = Math.ceil((Math.max(...ys) - y0) * C) + 2;
  if (w * h > 200_000) return null;
  const boxes = parts.map((p) => ({ x0: Math.min(...p.map((q) => q.x)), x1: Math.max(...p.map((q) => q.x)), y0: Math.min(...p.map((q) => q.y)), y1: Math.max(...p.map((q) => q.y)) }));
  const m = parts.map(() => new Uint8Array(w * h)), n = parts.map(() => 0);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = { x: x0 + (x + 0.5) / C, y: y0 + (y + 0.5) / C }; if (!pointInPoly(p, space)) continue;
    let k = parts.findIndex((q) => pointInPoly(p, q));
    if (k < 0) { let d = Infinity; boxes.forEach((b, i) => { const e = Math.hypot(Math.max(0, b.x0 - p.x, p.x - b.x1), Math.max(0, b.y0 - p.y, p.y - b.y1)); if (e < d) { d = e; k = i; } }); }
    m[k]![y * w + x] = 1; n[k]!++;
  }
  if (n.some((v) => v < 12 * C * C)) return null;
  const out = m.map((q) => rectify(simplify(traceContour(q, w, h), 2).map((c) => ({ x: x0 + c.x / C, y: y0 + c.y / C })), 0.8));
  return out.every((p, i) => p.length >= 3 && Math.abs(area(p) - n[i]! / (C * C)) < 0.2 * area(p)) ? out : null;
}

/** Cut one room out of a bigger space it sits in (stairs or a closet inside a great room). Slivers between it and the walls go with it. Null when what is left would not be one sound room. */
function carve(space: Pt[], part: Pt[]): { part: Pt[]; rest: Pt[] } | null {
  const xs = space.map((p) => p.x), ys = space.map((p) => p.y), C = 4, x0 = Math.min(...xs) - 1, y0 = Math.min(...ys) - 1, w = Math.ceil((Math.max(...xs) + 1 - x0) * C), h = Math.ceil((Math.max(...ys) + 1 - y0) * C);
  if (w * h > 200_000) return null;
  const all = new Uint8Array(w * h), rest = new Uint8Array(w * h); let total = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const p = { x: x0 + (x + 0.5) / C, y: y0 + (y + 0.5) / C }; if (!pointInPoly(p, space)) continue; all[y * w + x] = 1; total++; if (!pointInPoly(p, part)) rest[y * w + x] = 1; }
  const not = (m: Uint8Array) => m.map((v) => (v ? 0 : 1)), r = 3, open = dilate(not(dilate(not(rest), w, h, r)), w, h, r);
  for (let i = 0; i < open.length; i++) if (!rest[i]) open[i] = 0;
  const biggest = (m: Uint8Array) => { const left = Uint8Array.from(m); let best: { mask: Uint8Array; count: number } | null = null; for (let i = 0; i < left.length; i++) { if (!left[i]) continue; const f = floodFill(not(left), w, h, i % w, Math.floor(i / w)); if (!f) { left[i] = 0; continue; } for (let k = 0; k < left.length; k++) if (f.mask[k]) left[k] = 0; left[i] = 0; if (!best || f.count > best.count) best = f; } return best; };
  const keep = biggest(open); if (!keep || keep.count < 0.35 * total) return null;
  const cut = Uint8Array.from(all); for (let i = 0; i < cut.length; i++) if (keep.mask[i]) cut[i] = 0;
  const piece = biggest(cut); if (!piece || piece.count > 1.8 * area(part) * C * C + 8 * C * C) return null;
  const poly = (m: Uint8Array) => rectify(simplify(traceContour(m, w, h), 2).map((c) => ({ x: x0 + c.x / C, y: y0 + c.y / C })), 0.8), a = poly(piece.mask), b = poly(keep.mask);
  return a.length >= 3 && b.length >= 3 && !crosses(a) && !crosses(b) ? { part: a, rest: b } : null;
}

export type Combined = { rooms: Room[]; /** why a room needs a look, by room id */ doubts: Record<string, string[]>; named: number; added: number; split: number };
const unnamed = (r: Room) => !r.name.trim() || /^room( \d+)?$/i.test(r.name.trim());

/**
 * Put what the wall reader found together with what the AI saw. The wall reader's shapes and the plan's own printed names stand; the AI names
 * rooms that have none, divides an open space it sees as two rooms, and adds rooms the wall reader missed, moved onto the nearest walls.
 */
export function combine(found: Room[], seen: VisionRoom[], o: { toFeet: (p: Pt) => Pt; im?: Raster; toPx?: (p: Pt) => Pt; pxPerFt?: number }): Combined {
  let rooms = found.map((r) => ({ ...r })); const doubts: Record<string, string[]> = {}, doubt = (id: string, s: string) => { const d = (doubts[id] ??= []); if (!d.includes(s)) d.push(s); };
  let next = Math.max(0, ...rooms.map((r) => Number(r.id.replace(/\D/g, "")) || 0)), named = 0, added = 0, split = 0; const newId = () => `r${++next}`;
  const ai = seen.map((v) => ({ v, poly: v.poly.map(o.toFeet) })).filter((q) => area(q.poly) >= 6);
  const used = new Set<(typeof ai)[number]>();
  // one open space the AI sees as two or more rooms
  for (const r of [...rooms]) {
    const inR = ai.filter((q) => !used.has(q) && shareIn(q.poly, r.poly) > 0.65), sum = inR.reduce((t, q) => t + area(q.poly), 0), sf = area(r.poly);
    if (inR.length < 2 || inR.length > 5 || sum < 0.6 * sf || inR.some((q) => area(q.poly) > 0.85 * sf)) continue;
    const parts = divide(r.poly, inR.map((q) => q.poly)); if (!parts) continue;
    const keep = inR.findIndex((q) => q.v.type === r.type); split++;
    const made = inR.map((q, i): Room => { used.add(q); const id = i === (keep < 0 ? 0 : keep) ? r.id : newId(); if (q.v.sure < 75) doubt(id, "the AI was not sure of this one"); doubt(id, "open to the room beside it: check where one ends and the other begins"); return { id, name: i === keep && !unnamed(r) ? r.name : q.v.name, type: q.v.type, poly: parts[i]!, openings: [], ...(i === keep && r.src ? { src: r.src } : {}) }; });
    rooms = rooms.flatMap((x) => (x.id === r.id ? made : [x]));
  }
  for (const q of [...ai].sort((a, b) => b.v.sure - a.v.sure)) {
    if (used.has(q)) continue;
    const hits = rooms.map((r) => ({ r, inR: shareIn(q.poly, r.poly), inQ: shareIn(r.poly, q.poly) })).sort((a, b) => b.inR * b.inQ - a.inR * a.inQ), best = hits[0];
    if (best && ((best.inR > 0.5 && best.inQ > 0.45) || best.inR * best.inQ > 0.35)) {
      used.add(q); const r = best.r;
      if (unnamed(r)) { r.name = q.v.name; if (q.v.type !== "other") r.type = q.v.type; named++; if (q.v.sure < 75) doubt(r.id, "the AI was not sure of this name"); }
      else if (q.v.type !== "other" && q.v.type !== r.type && q.v.sure >= 60) doubt(r.id, `the plan's text reads as ${r.name}, the AI sees ${q.v.name}`);
      continue;
    }
    const most = Math.max(0, ...hits.map((h) => h.inR)), over = hits.reduce((t, h) => t + h.inR, 0);
    const host = [...hits].sort((a, b) => b.inR - a.inR)[0];
    if (host && host.inR > 0.75 && q.v.sure >= 70 && host.r.type !== q.v.type && area(q.poly) <= 0.5 * area(host.r.poly)) {
      const c = carve(host.r.poly, q.poly);
      if (c) { const id = newId(); host.r.poly = c.rest; host.r.openings = []; rooms.push({ id, name: q.v.name, type: q.v.type, poly: c.part, openings: [] }); split++; used.add(q); doubt(id, `cut out of ${host.r.name} where the AI sees it: check its edges`); continue; }
    }
    if (most > 0.35 || over > 0.5) { const h = hits.sort((a, b) => b.inR - a.inR)[0]!; if (h.r.name.toLowerCase() !== q.v.name.toLowerCase() && q.v.sure >= 40) doubt(h.r.id, `the AI also sees ${q.v.name} here`); continue; }
    if (q.v.sure < 30) continue;
    const poly = o.im && o.toPx && o.pxPerFt ? snapToWalls(q.poly, o.im, o.toPx, o.pxPerFt) : rectify(q.poly, 1.2);
    const id = newId(); rooms.push({ id, name: q.v.name, type: q.v.type, poly, openings: [] }); added++; used.add(q);
    doubt(id, "the walls around it could not be read, so this is the AI's rough outline");
  }
  // a name planted for the AI that the wall reader put on a neighbor, now that the room itself has been cut out or added
  for (const q of ai.filter((x) => used.has(x))) {
    const same = rooms.filter((r) => r.name.toLowerCase() === q.v.name.toLowerCase() && r.type === q.v.type); if (same.length < 2 || !same.some((r) => shareIn(q.poly, r.poly) > 0.4)) continue;
    for (const r of same) if (!ai.some((x) => shareIn(r.poly, x.poly) > 0.3 && x.v.type === r.type)) { r.name = "Room"; r.type = "other"; delete r.src; doubt(r.id, "a small space with no name of its own"); }
  }
  for (const r of rooms) { const q = ai.find((x) => shareIn(r.poly, x.poly) > 0.5 && x.v.type !== r.type && x.v.type !== "other" && x.v.sure >= 60); if (q && !doubts[r.id] && !ai.some((x) => x.v.type === r.type && shareIn(x.poly, r.poly) > 0.4)) doubt(r.id, `the AI sees this as part of ${q.v.name}`); }
  if (added || split) rooms = inferOpenings(rooms);
  // two rooms with the same name from the AI (two closets) are normal; nothing is renamed
  for (const r of rooms) if (seen.length && !r.src && !ai.some((q) => shareIn(r.poly, q.poly) > 0.4 || shareIn(q.poly, r.poly) > 0.4)) doubt(r.id, "the AI did not see a room here");
  return { rooms, doubts, named, added, split };
}

/** Everything that says a room needs a person's eye: the reader's own flags and any doubts from the AI's look. */
export const whyDoubtful = (r: Room, all: Room[], doubts: Record<string, string[]>) => [...(doubts[r.id] ?? []), ...roomFlags(r, all)];

/** Whether the rules alone did poorly enough to be worth a paid look, and the reason in plain words. Null when they did fine. */
export function worthALook(rooms: Room[]): string | null {
  if (rooms.length < 4) return rooms.length ? `Only ${rooms.length} room${rooms.length === 1 ? " was" : "s were"} found.` : "No rooms were found.";
  const no = rooms.filter(unnamed).length, bad = rooms.filter((r) => !r.confirmed && roomFlags(r, rooms).length).length;
  if (no >= 2 || no / rooms.length > 0.15) return `${no} of ${rooms.length} rooms ${no === 1 ? "has" : "have"} no name.`;
  if (bad >= 3 && bad / rooms.length >= 0.25) return `${bad} of ${rooms.length} rooms look doubtful.`;
  return null;
}

/** Usual house plan scales, in feet per paper inch, the likeliest first going by the size the AI's bedrooms would be (about 140 sq ft). `w` and `h` are the picture's size on the sheet in points. */
export function scaleOrder(seen: VisionRoom[], w: number, h: number): number[] {
  const usual = [4, 16 / 3, 8, 8 / 3, 2], beds = seen.filter((r) => r.type === "bedroom").map((r) => area(r.poly) * w * h).sort((a, b) => a - b);
  if (!beds.length) return usual; const mid = beds[Math.floor(beds.length / 2)]!;
  return [...usual].sort((a, b) => Math.abs(Math.log((mid * (a / 72) ** 2) / 140)) - Math.abs(Math.log((mid * (b / 72) ** 2) / 140)));
}
