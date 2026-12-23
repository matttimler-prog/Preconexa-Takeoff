import { dilate, simplify, traceContour, type Raster } from "../rasterfill";
import { rectify, type TextBit } from "../resi/detect";
import { area, dist, edgeLen } from "../resi/geom";
import type { Opening, Pt, Room } from "../resi/types";
import { commClassify, type CRoomType } from "./names";
import type { CRoom } from "./types";

/**
 * Rooms on a commercial sheet. Electrical sheets are busy: home-run arrows, equipment, gridlines and colored areas cross every room, so ink
 * alone does not mean wall. Walls are told apart by thickness (two lines close together, or a solid band), then open space is split where it
 * narrows to a doorway. The narrow places are the doors. Labels only name rooms, they never shape them.
 */
export type CommSeed = { x: number; y: number; type: CRoomType; name: string };

/** Room names with their numbers: words stacked or side by side in the same lettering. Boxes are centers and sizes in pixels. */
export function commLabels(texts: TextBit[]): CommSeed[] {
  const t = texts.map((b) => ({ ...b, str: b.str.replace(/[^\x20-\x7E]/g, "").trim(), w: b.w ?? 0, h: b.h ?? 12 })).filter((b) => b.str && b.str.length <= 46 && !/['"]/.test(b.str));
  const up = t.map((_, i) => i), find = (i: number): number => (up[i] === i ? i : (up[i] = find(up[i])));
  for (let i = 0; i < t.length; i++) for (let j = i + 1; j < t.length; j++) {
    const a = t[i], b = t[j], h = Math.max(a.h, b.h); if (Math.min(a.h, b.h) < h * 0.6) continue;
    const dx = Math.abs(a.x - b.x), dy = Math.abs(a.y - b.y);
    if ((dy < h * 0.5 && dx - (a.w + b.w) / 2 < h * 0.9) || (dy < h * 2 && dx < Math.max(h * 0.8, Math.abs(a.w - b.w) * 0.5 + h * 0.5))) up[find(i)] = find(j);
  }
  const g = new Map<number, typeof t>(); t.forEach((b, i) => { const r = find(i); (g.get(r) ?? g.set(r, []).get(r)!).push(b); });
  const out: CommSeed[] = [];
  for (const ws of g.values()) {
    if (ws.length > 9) continue; // a note, not a name
    ws.sort((a, b) => (Math.abs(a.y - b.y) < a.h * 0.6 ? a.x - b.x : a.y - b.y));
    const str = ws.map((b) => b.str).join(" ").replace(/\s+/g, " "), k = commClassify(str); if (!k) continue;
    out.push({ ...k, x: ws.reduce((s, b) => s + b.x, 0) / ws.length, y: ws.reduce((s, b) => s + b.y, 0) / ws.length });
  }
  return out;
}

const erode = (m: Uint8Array, w: number, h: number, r: number) => { const v = new Uint8Array(m.length); for (let i = 0; i < m.length; i++) v[i] = m[i] ? 0 : 1; const d = dilate(v, w, h, r); for (let i = 0; i < d.length; i++) d[i] = d[i] ? 0 : 1; return d; };

/** Drop connected marks that fit in a box smaller than `min` pixels: devices, tags, door hardware, text left over. */
function dropSmall(m: Uint8Array, w: number, h: number, min: number): Uint8Array {
  const out = m.slice(), seen = new Uint8Array(m.length), q = new Int32Array(m.length);
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || seen[s]) continue;
    let a = 0, b = 0, x0 = w, x1 = 0, y0 = h, y1 = 0; q[b++] = s; seen[s] = 1;
    while (a < b) { const i = q[a++], x = i % w, y = (i - x) / w; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) if (j >= 0 && m[j] && !seen[j]) { seen[j] = 1; q[b++] = j; } }
    if (Math.max(x1 - x0, y1 - y0) < min) for (let k = 0; k < b; k++) out[q[k]] = 0;
  }
  return out;
}

/** Wall mask. `thin` also takes long straight single lines, for plans that draw a wall as one line. */
export function commWalls(img: Raster, ppf: number, thin = false, dark = 190): Uint8Array {
  const { w, h, data } = img, n = w * h, ink = new Uint8Array(n);
  for (let i = 0; i < n; i++) { const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2]; const hi = Math.max(r, g, b), lo = Math.min(r, g, b); if (hi - lo < 40 && 0.3 * r + 0.59 * g + 0.11 * b < dark) ink[i] = 1; }
  const R = Math.max(1, Math.round(0.42 * ppf)), t = Math.max(1, Math.round(0.11 * ppf));
  let m = erode(dilate(ink, w, h, R), w, h, R);
  m = dilate(erode(m, w, h, t), w, h, t);
  if (thin) {
    const L = Math.round(6 * ppf);
    for (let y = 0; y < h; y++) for (let x = 0, s = -1; x <= w; x++) { const on = x < w && ink[y * w + x]; if (on && s < 0) s = x; else if (!on && s >= 0) { if (x - s >= L) for (let k = s; k < x; k++) m[y * w + k] = 1; s = -1; } }
    for (let x = 0; x < w; x++) for (let y = 0, s = -1; y <= h; y++) { const on = y < h && ink[y * w + x]; if (on && s < 0) s = y; else if (!on && s >= 0) { if (y - s >= L) for (let k = s; k < y; k++) m[k * w + x] = 1; s = -1; } }
  }
  return dropSmall(m, w, h, 4.5 * ppf);
}

/** Distance to the nearest wall, in thirds of a pixel (3-4 chamfer). The sheet's edge counts as open. */
function distance(m: Uint8Array, w: number, h: number): Int32Array {
  const d = new Int32Array(m.length); for (let i = 0; i < d.length; i++) d[i] = m[i] ? 0 : 1 << 20;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (!d[i]) continue; let v = d[i]; if (x > 0) v = Math.min(v, d[i - 1] + 3); if (y > 0) { v = Math.min(v, d[i - w] + 3); if (x > 0) v = Math.min(v, d[i - w - 1] + 4); if (x < w - 1) v = Math.min(v, d[i - w + 1] + 4); } d[i] = v; }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const i = y * w + x; if (!d[i]) continue; let v = d[i]; if (x < w - 1) v = Math.min(v, d[i + 1] + 3); if (y < h - 1) { v = Math.min(v, d[i + w] + 3); if (x < w - 1) v = Math.min(v, d[i + w + 1] + 4); if (x > 0) v = Math.min(v, d[i + w - 1] + 4); } d[i] = v; }
  return d;
}

type Neck = { a: number; b: number; x: number; y: number; half: number };
/** Split open space at narrow places. Returns a region number per pixel (0 = wall), and the necks between regions. */
function splitSpace(d: Int32Array, w: number, h: number, ppf: number, seeds: CommSeed[]): { reg: Int32Array; find: (i: number) => number; necks: Neck[]; count: number } {
  const n = d.length, cap = Math.round(60 * ppf * 3), cnt = new Int32Array(cap + 2);
  for (let i = 0; i < n; i++) if (d[i]) cnt[Math.min(cap, d[i])]++;
  const pos = new Int32Array(cap + 2); let acc = 0; for (let v = cap; v > 0; v--) { pos[v] = acc; acc += cnt[v]; }
  const order = new Int32Array(acc); for (let i = 0; i < n; i++) if (d[i]) order[pos[Math.min(cap, d[i])]++] = i;
  const reg = new Int32Array(n), up: number[] = [0], peak: number[] = [0], necks: Neck[] = []; const find = (i: number): number => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
  const ft3 = 3 * ppf;
  const named: boolean[] = [false], mark = new Set<number>(seeds.map((q) => Math.round(q.y) * w + Math.round(q.x)));
  for (let k = 0; k < acc; k++) {
    const i = order[k], x = i % w, y = (i - x) / w; let mine = 0, top = -1;
    // a pixel belongs with its most open neighbour, so a room never creeps along the outside of a wall
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { if ((!dx && !dy) || x + dx < 0 || x + dx >= w || y + dy < 0 || y + dy >= h) continue; const j = i + dy * w + dx; if (reg[j] && d[j] > top) { top = d[j]; mine = find(reg[j]); } }
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if ((!dx && !dy) || x + dx < 0 || x + dx >= w || y + dy < 0 || y + dy >= h) continue;
      const o = reg[i + dy * w + dx]; if (!o) continue; const r = find(o);
      if (r === mine) continue;
      const s = Math.min(cap, d[i]), lo = Math.min(peak[mine], peak[r]);
      // not a doorway: the space hardly narrows, or it narrows to something wider than a pair of doors
      const both = named[mine] && named[r] && s <= 3.4 * ft3; // two named rooms with a door or a pair of doors between them
      if (!both && (s >= 0.85 * lo || (s > 3.4 * ft3 && s >= 0.66 * lo) || s > 4.5 * ft3 || lo < 1.1 * ft3)) { const big = peak[mine] >= peak[r] ? mine : r, sm = big === mine ? r : mine; up[sm] = big; named[big] = named[big] || named[sm]; mine = big; }
      else if (s > 1 * ft3 && !necks.some((q) => Math.hypot(q.x - x, q.y - y) < 4 * ppf)) necks.push({ a: mine, b: r, x, y, half: s / 3 });
    }
    if (!mine) { mine = up.length; up.push(mine); peak.push(Math.min(cap, d[i])); named.push(false); }
    if (mark.has(i)) named[mine] = true;
    reg[i] = mine;
  }
  return { reg, find, necks, count: up.length };
}

const inPoly = (p: Pt, poly: Pt[]) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c; } return c; };

export type CommRead = { rooms: CRoom[]; labels: number; named: number; thin: boolean };
/** Read rooms off one rendered plan area. `origin` is where the raster's corner sits, in feet. */
export function readCommRooms(img: Raster, texts: TextBit[], ftPerPx: number, origin: Pt = { x: 0, y: 0 }): CommRead {
  const seeds = commLabels(texts); let best: CommRead | null = null;
  // walls as solid bands first, then single-line walls, then the same on sheets where the architecture is screened back to light gray
  for (const [thin, dark] of [[false, 190], [true, 190], [false, 235], [true, 235]] as [boolean, number][]) {
    const r = pass(img, seeds, ftPerPx, origin, thin, dark);
    if (!best || r.named > best.named + 0.4 || (!best.rooms.length && r.rooms.length)) best = r;
    if (seeds.length && best.named >= 0.7 * seeds.length) break;
  }
  return best!;
}

/** The box drawn around a room number is not a wall: open the spot each label sits on. */
function clearTags(m: Uint8Array, w: number, h: number, seeds: CommSeed[], ppf: number): Uint8Array {
  const rx = Math.round(2 * ppf), ry = Math.round(1.4 * ppf);
  for (const s of seeds) for (let y = Math.max(0, Math.round(s.y) - ry); y <= Math.min(h - 1, Math.round(s.y) + ry); y++) for (let x = Math.max(0, Math.round(s.x) - rx); x <= Math.min(w - 1, Math.round(s.x) + rx); x++) m[y * w + x] = 0;
  return m;
}

function pass(img: Raster, seeds: CommSeed[], ftPerPx: number, origin: Pt, thin: boolean, dark: number): CommRead {
  const { w, h } = img, ppf = 1 / ftPerPx, walls = clearTags(commWalls(img, ppf, thin, dark), w, h, seeds, ppf), d = distance(walls, w, h), { reg, find, necks, count } = splitSpace(d, w, h, ppf, seeds);
  const box = Array.from({ length: count }, () => ({ n: 0, x0: w, y0: h, x1: 0, y1: 0, out: false }));
  for (let i = 0; i < reg.length; i++) { if (!reg[i]) continue; const r = (reg[i] = find(reg[i])), x = i % w, y = (i - x) / w, b = box[r]; b.n++; if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x; if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y; if (!x || !y || x === w - 1 || y === h - 1) b.out = true; }
  for (const b of box) if ((b.x1 - b.x0) * (b.y1 - b.y0) > 0.45 * w * h) b.out = true; // the paper inside the sheet's own border
  const own = new Map<number, CommSeed[]>();
  for (const s of seeds) { // the label's own spot, or the nearest open space when it sits on a mark
    let r = 0; const sx = Math.round(s.x), sy = Math.round(s.y);
    for (let R = 0; R <= 3 * ppf && !r; R += 2) for (let dy = -R; dy <= R && !r; dy += Math.max(1, R)) for (let dx = -R; dx <= R; dx += Math.max(1, R)) { const x = sx + dx, y = sy + dy; if (x >= 0 && y >= 0 && x < w && y < h && reg[y * w + x]) { r = reg[y * w + x]; break; } }
    if (r && !box[r].out) (own.get(r) ?? own.set(r, []).get(r)!).push(s);
  }
  // two door swings facing each other pinch a hallway in two: join an unnamed piece to the hallway it lines up with
  const to = new Map<number, number>();
  for (const q of necks) {
    let A = find(q.a), B = find(q.b); if (A === B || box[A].out || box[B].out || to.has(A) || to.has(B)) continue;
    if (own.has(A)) [A, B] = [B, A]; if (own.has(A)) continue; // A is the unnamed piece
    const a = box[A], b = box[B], flat = b.x1 - b.x0 >= b.y1 - b.y0, wide = (o: typeof a) => (flat ? o.y1 - o.y0 : o.x1 - o.x0) * ftPerPx, wa = wide(a), wb = wide(b);
    const lap = (flat ? Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) : Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * ftPerPx;
    if (wb <= 14 && Math.abs(wa - wb) <= 2.5 && lap >= 0.75 * wb && 2 * q.half * ftPerPx >= 0.3 * wb) to.set(A, B);
  }
  if (to.size) { for (let i = 0; i < reg.length; i++) { const r = to.get(reg[i]); if (r) reg[i] = r; } for (const [A, B] of to) { const a = box[A], b = box[B]; b.n += a.n; b.x0 = Math.min(a.x0, b.x0); b.y0 = Math.min(a.y0, b.y0); b.x1 = Math.max(a.x1, b.x1); b.y1 = Math.max(a.y1, b.y1); a.n = 0; } }
  const at = (r: number) => to.get(find(r)) ?? find(r);
  const rooms: CRoom[] = [], ids = new Map<number, CRoom>(); let k = 0;
  for (let r = 1; r < count; r++) {
    const b = box[r]; if (!b.n || b.out || find(r) !== r) continue;
    const sf = b.n * ftPerPx * ftPerPx, names = own.get(r) ?? [];
    if (sf < (names.length ? 12 : 30) || sf > 80000) continue;
    const pad = 3, x0 = Math.max(0, b.x0 - pad), y0 = Math.max(0, b.y0 - pad), cw = Math.min(w - 1, b.x1 + pad) - x0 + 1, ch = Math.min(h - 1, b.y1 + pad) - y0 + 1;
    let m: Uint8Array = new Uint8Array(cw * ch); let per = 0, wall = 0;
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const i = (y + y0) * w + x + x0; if (reg[i] !== r) continue; m[y * cw + x] = 1;
      for (const j of [i - 1, i + 1, i - w, i + w]) if (j >= 0 && j < reg.length && reg[j] !== r) { per++; if (!reg[j]) wall++; } }
    if (!per || wall / per < (names.length ? 0.45 : 0.7)) continue; // not enclosed: a gap between drawings
    const R = Math.max(1, Math.round(0.6 * ppf)); m = erode(dilate(m, cw, ch, R), cw, ch, R); m = dilate(erode(m, cw, ch, R), cw, ch, R);
    const ring = simplify(traceContour(m, cw, ch), 0.55 * ppf); if (ring.length < 3) continue;
    const poly = rectify(ring.map((p) => ({ x: (p.x + x0) * ftPerPx + origin.x, y: (p.y + y0) * ftPerPx + origin.y })), 0.9), ar = area(poly), bw = (b.x1 - b.x0) * ftPerPx, bh = (b.y1 - b.y0) * ftPerPx;
    if (Math.min(bw, bh) < 2.8 || (!names.length && (ar / (bw * bh) < 0.5 || Math.min(bw, bh) < 4))) continue;
    // several names in one space: the one with the room number leads, the rest are kept so a person can split it
    const lead = names.slice().sort((p, q) => Number(/\d/.test(q.name)) - Number(/\d/.test(p.name)) || Number(p.type === "other") - Number(q.type === "other"))[0];
    const room: CRoom = { id: `r${++k}`, name: lead?.name ?? `Room ${k}`, type: lead?.type ?? guess(ar, bw, bh), poly, openings: [], src: lead?.name, merged: names.length > 1 ? names.map((x) => x.name) : undefined };
    rooms.push(room); ids.set(r, room);
  }
  // the narrow places between rooms are their doors; a neck to the outside is an exterior door
  for (const q of necks) {
    const A = ids.get(at(q.a)), B = ids.get(at(q.b)), oa = box[find(q.a)]?.out, ob = box[find(q.b)]?.out; if (A === B || (!A && !B)) continue;
    const width = Math.round(Math.min(12, Math.max(2.5, 2 * q.half * ftPerPx)) * 10) / 10, kind: Opening["kind"] = (A && ob) || (B && oa) ? "exterior" : width > 7 ? "opening" : "door", spot = { x: q.x * ftPerPx + origin.x, y: q.y * ftPerPx + origin.y };
    for (const R of [A, B]) if (R) { const o = openingAt(R, spot, width, kind); if (o && !R.openings.some((x) => x.edge === o.edge && Math.abs(x.offset - o.offset) < 2)) R.openings.push(o); }
  }
  return { rooms, labels: seeds.length, named: rooms.filter((r) => r.src).length - 0.5 * rooms.filter((r) => r.merged).length, thin };
}
const guess = (sf: number, bw: number, bh: number): CRoomType => (Math.max(bw, bh) > 4 * Math.min(bw, bh) && Math.min(bw, bh) <= 12 ? "corridor" : sf < 60 ? "storage" : "other");

function openingAt(r: CRoom, p: Pt, width: number, kind: Opening["kind"]): Opening | null {
  let best: { e: number; t: number; d: number } | null = null;
  r.poly.forEach((a, e) => { const b = r.poly[(e + 1) % r.poly.length], L = dist(a, b); if (L < 1.5) return; const t = Math.max(0, Math.min(L, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / L)), d = Math.hypot(a.x + ((b.x - a.x) * t) / L - p.x, a.y + ((b.y - a.y) * t) / L - p.y); if (d < 3.5 && (!best || d < best.d)) best = { e, t, d }; });
  const hit = best as { e: number; t: number; d: number } | null; if (!hit) return null;
  const L = edgeLen(r as unknown as Room, hit.e), wd = Math.min(width, L);
  return { edge: hit.e, offset: Math.round(Math.max(0, Math.min(L - wd, hit.t - wd / 2)) * 10) / 10, width: Math.round(wd * 10) / 10, kind };
}
export { inPoly };
