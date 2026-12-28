import { dirOf, emptySketch, jointMap, onSeg, uid, type Dim, type DimSource, type Joint, type Opening, type OpeningKind, type Pt, type Sketch, type Wall } from "./model";

/** What either reader (line finding on this device, or AI) hands over. All positions are pixels of the straightened picture. */
export type RawWall = { a: Pt; b: Pt };
export type RawOpening = { p: Pt; kind: OpeningKind; /** drawn width in pixels */ px?: number; /** the middle of the door's swing, and its hinge */ swing?: { m: Pt; c: Pt }; inches?: number };
export type RawDim = { text: string; inches: number; at: Pt; /** the way the writing or its line runs */ dir?: "h" | "v"; from?: Pt; to?: Pt };
export type RawSize = { text: string; x: number; y: number; at: Pt };
export type RawRead = { w: number; h: number; walls: RawWall[]; openings: RawOpening[]; dims: RawDim[]; sizes: RawSize[]; rooms: { name: string; p: Pt }[]; src: DimSource };

const D = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/** Average nearby values into one, so walls that were meant to line up do. */
function levels(v: { p: number; w: number }[], tol: number): (p: number) => number {
  const s = [...v].sort((a, b) => a.p - b.p), g: { lo: number; hi: number; sum: number; w: number }[] = [];
  for (const e of s) { const l = g[g.length - 1]; if (l && e.p - l.sum / l.w <= tol) { l.hi = e.p; l.sum += e.p * e.w; l.w += e.w; } else g.push({ lo: e.p, hi: e.p, sum: e.p * e.w, w: e.w }); }
  return (p) => { let best = p, d = Infinity; for (const l of g) { const c = l.sum / l.w, e = p < l.lo ? l.lo - p : p > l.hi ? p - l.hi : 0; if (e < d) { d = e; best = c; } } return d <= tol ? best : p; };
}

/** The slant most of the lines share, in radians, within 20 degrees of level: a sheet that was photographed a little turned. */
export function pageTilt(walls: RawWall[]): number {
  const list = walls.map((w) => { let a = Math.atan2(w.b.y - w.a.y, w.b.x - w.a.x) % (Math.PI / 2); if (a > Math.PI / 4) a -= Math.PI / 2; if (a < -Math.PI / 4) a += Math.PI / 2; return { a, l: D(w.a, w.b) }; }).filter((e) => Math.abs(e.a) < 0.35).sort((p, q) => p.a - q.a);
  const half = list.reduce((s, e) => s + e.l, 0) / 2; let s = 0; for (const e of list) { s += e.l; if (s >= half) return e.a; } return 0;
}

/** Straighten, line up and join raw wall lines. Walls within `square` degrees of level or plumb are made so; others keep their angle. */
export function joinWalls(raw: RawWall[], w: number, h: number, square = 9): { joints: Joint[]; walls: Wall[] } {
  const size = Math.max(w, h), snap = size * 0.02, tilt = pageTilt(raw), T = Math.tan((square * Math.PI) / 180);
  let segs = raw.filter((s) => D(s.a, s.b) > size * 0.012).map((s) => {
    const dx = s.b.x - s.a.x, dy = s.b.y - s.a.y, c = Math.cos(-tilt), n = Math.sin(-tilt), rx = dx * c - dy * n, ry = dx * n + dy * c;
    const dir: "h" | "v" | "a" = Math.abs(ry) <= Math.abs(rx) * T ? "h" : Math.abs(rx) <= Math.abs(ry) * T ? "v" : "a", m = { x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 };
    return dir === "h" ? { a: { x: s.a.x, y: m.y }, b: { x: s.b.x, y: m.y }, dir } : dir === "v" ? { a: { x: m.x, y: s.a.y }, b: { x: m.x, y: s.b.y }, dir } : { a: { ...s.a }, b: { ...s.b }, dir };
  });
  const ly = levels(segs.filter((s) => s.dir === "h").map((s) => ({ p: s.a.y, w: D(s.a, s.b) })), size * 0.011), lx = levels(segs.filter((s) => s.dir === "v").map((s) => ({ p: s.a.x, w: D(s.a, s.b) })), size * 0.011);
  for (const s of segs) { if (s.dir === "h") s.a.y = s.b.y = ly(s.a.y); if (s.dir === "v") s.a.x = s.b.x = lx(s.a.x); }
  // ends reach for the wall they were meant to touch
  for (let pass = 0; pass < 2; pass++) for (const s of segs) for (const e of ["a", "b"] as const) {
    const p = s[e], o = e === "a" ? s.b : s.a; let best: Pt | null = null, bd = snap;
    for (const t of segs) { if (t === s) continue;
      const den = (o.x - p.x) * (t.b.y - t.a.y) - (o.y - p.y) * (t.b.x - t.a.x); if (Math.abs(den) < 0.17 * D(o, p) * D(t.a, t.b)) { for (const q of [t.a, t.b]) if (s.dir === "a" && D(p, q) < bd) { bd = D(p, q); best = q; } continue; }
      const u = ((t.a.x - p.x) * (t.b.y - t.a.y) - (t.a.y - p.y) * (t.b.x - t.a.x)) / den, q = { x: p.x + (o.x - p.x) * u, y: p.y + (o.y - p.y) * u }, near = onSeg(q, t.a, t.b);
      const d = Math.max(D(p, q), near.d); if (d < bd && D(q, o) > snap * 0.5) { bd = d; best = s.dir === "a" && near.d > 0 ? near.p : q; } }
    if (best) { s[e] = s.dir === "h" ? { x: best.x, y: p.y } : s.dir === "v" ? { x: p.x, y: best.y } : { ...best }; }
  }
  segs = segs.filter((s) => D(s.a, s.b) > size * 0.012);
  return straightThrough(planar(segs, size * 0.006));
}

/** One wall where a straight line was cut for no reason: a corner only two walls share, both running the same way. */
export function straightThrough(g: { joints: Joint[]; walls: Wall[] }): { joints: Joint[]; walls: Wall[] } {
  let walls = g.walls.map((w) => ({ ...w })); const gone = new Set<string>();
  for (const j of g.joints) { const at = walls.filter((w) => w.a === j.id || w.b === j.id); if (at.length !== 2 || at[0]!.dir !== at[1]!.dir || at[0]!.dir === "a") continue; const [p, q] = at as [Wall, Wall], a = p.a === j.id ? p.b : p.a, b = q.a === j.id ? q.b : q.a; if (a === b) continue; walls = walls.filter((w) => w !== p && w !== q); walls.push({ id: p.id, a, b, dir: p.dir }); gone.add(j.id); }
  return { joints: g.joints.filter((j) => !gone.has(j.id)), walls };
}

/** Cut walls where they meet or cross, drop doubles, and share corners. */
export function planar(segs: { a: Pt; b: Pt; dir?: "h" | "v" | "a" }[], tol: number): { joints: Joint[]; walls: Wall[] } {
  const joints: Joint[] = [], walls: Wall[] = [], seen = new Set<string>();
  const J = (p: Pt) => { let j = joints.find((q) => D(q, p) <= tol); if (!j) { j = { id: uid("j"), x: p.x, y: p.y }; joints.push(j); } return j; };
  for (const s of segs) if (s.dir !== "a") { J(s.a); J(s.b); }
  for (const s of segs) { J(s.a); J(s.b); }
  for (let i = 0; i < segs.length; i++) for (let k = i + 1; k < segs.length; k++) {
    const s = segs[i]!, t = segs[k]!, den = (s.b.x - s.a.x) * (t.b.y - t.a.y) - (s.b.y - s.a.y) * (t.b.x - t.a.x); if (Math.abs(den) < 1e-6) continue;
    const u = ((t.a.x - s.a.x) * (t.b.y - t.a.y) - (t.a.y - s.a.y) * (t.b.x - t.a.x)) / den, v = ((t.a.x - s.a.x) * (s.b.y - s.a.y) - (t.a.y - s.a.y) * (s.b.x - s.a.x)) / den;
    if (u >= 0 && u <= 1 && v >= 0 && v <= 1) J({ x: s.a.x + (s.b.x - s.a.x) * u, y: s.a.y + (s.b.y - s.a.y) * u });
  }
  for (const s of segs) {
    const on = joints.map((j) => ({ j, o: onSeg(j, s.a, s.b) })).filter((e) => e.o.d <= tol).sort((a, b) => a.o.t - b.o.t);
    for (let i = 1; i < on.length; i++) { const a = on[i - 1]!.j, b = on[i]!.j, key = [a.id, b.id].sort().join("|"); if (a === b || seen.has(key)) continue; seen.add(key); walls.push({ id: uid("w"), a: a.id, b: b.id, dir: s.dir && s.dir !== "a" ? s.dir : dirOf(a, b) }); }
  }
  const used = new Set(walls.flatMap((x) => [x.a, x.b]));
  // the same line drawn at the same level shares its coordinate exactly
  const by = new Map(joints.map((j) => [j.id, j])); for (let k = 0; k < 3; k++) for (const x of walls) { const a = by.get(x.a)!, b = by.get(x.b)!; if (x.dir === "h") b.y = a.y; if (x.dir === "v") b.x = a.x; }
  return { joints: joints.filter((j) => used.has(j.id)), walls };
}

export const DOOR_SIZES = [24, 28, 30, 32, 36, 60, 72, 96, 108, 192];

/** Turn what was read into an editable sketch: joined walls, openings on their walls, and each written size tied to the two walls it measures. */
export function assemble(r: RawRead, stated: Sketch["stated"] = null): Sketch {
  const s: Sketch = { ...emptySketch(r.w, r.h), stated }, { joints, walls } = joinWalls(r.walls, r.w, r.h); s.joints = joints; s.walls = walls;
  const by = jointMap(s), size = Math.max(r.w, r.h);
  for (const o of r.openings) {
    let best: { w: Wall; t: number; d: number } | null = null; for (const w of walls) { const q = onSeg(o.p, by.get(w.a)!, by.get(w.b)!); if (q.d < size * 0.035 && (!best || q.d < best.d)) best = { w, t: q.t, d: q.d }; }
    if (best) s.openings.push({ id: uid("o"), wall: best.w.id, kind: o.kind, at: best.t, width: o.inches ?? -(o.px ?? 0), assumed: !o.inches, ...facing(o, by.get(best.w.a)!, by.get(best.w.b)!) } as Opening);
  }
  for (const d of r.dims) { const m = shareLine(s, d, r.dims) ?? matchDim(s, d); if (m) addDim(s, { id: uid("d"), ...m, inches: d.inches, text: d.text, src: r.src }); else s.loose.push({ id: uid("l"), x: d.at.x, y: d.at.y, text: d.text, inches: d.inches }); }
  for (const z of r.sizes) for (const axis of ["x", "y"] as const) { const e = roomSpan(s, z.at, axis), inches = z[axis]; if (e) addDim(s, { id: uid("d"), ...e, axis, inches, text: z.text, src: r.src }); else s.loose.push({ id: uid("l"), ...z.at, text: z.text, inches }); }
  s.rooms = r.rooms.map((q) => ({ id: uid("r"), name: q.name, x: q.p.x, y: q.p.y }));
  // drawn opening widths become inches once there is any scale to go by; unknown ones start at a common size
  const ratio = roughScale(s);
  for (const o of s.openings) if (o.width <= 0) { const inches = -o.width * ratio, pick = o.kind === "door" ? DOOR_SIZES : [24, 30, 36, 48, 60, 72, 96, 120, 192]; o.width = o.width === 0 || !ratio ? 36 : pick.reduce((a, b) => (Math.abs(b - inches) < Math.abs(a - inches) ? b : a)); }
  return s;
}

/** Which side a drawn swing opens to and which end it hinges on. */
function facing(o: RawOpening, a: Pt, b: Pt): { flip?: boolean; swing?: boolean } {
  if (!o.swing) return {}; const u = { x: b.x - a.x, y: b.y - a.y }, side = (o.swing.m.x - o.p.x) * -u.y + (o.swing.m.y - o.p.y) * u.x, along = (o.swing.c.x - o.p.x) * u.x + (o.swing.c.y - o.p.y) * u.y; return { flip: side < 0, swing: along > 0 };
}

/** Inches per pixel by the middle of the written sizes, or the stated scale; 0 when nothing gives one. */
export function roughScale(s: Sketch): number {
  if (s.stated) return s.stated.inPerPx;
  const by = jointMap(s), r = s.dims.map((d) => { const a = by.get(d.a), b = by.get(d.b); if (!a || !b) return 0; const px = d.axis === "x" ? Math.abs(a.x - b.x) : d.axis === "y" ? Math.abs(a.y - b.y) : D(a, b); return px > 0 ? d.inches / px : 0; }).filter((v) => v > 0).sort((a, b) => a - b);
  return r.length ? r[Math.floor(r.length / 2)]! : 0;
}

/** Two readings of the same span at the same size are one. */
function addDim(s: Sketch, d: Dim) {
  const by = jointMap(s), k = (e: Dim) => { const a = by.get(e.a)!, b = by.get(e.b)!; return e.axis === "along" ? [e.a, e.b].sort().join() : [a[e.axis], b[e.axis]].sort((p, q) => p - q).map(Math.round).join(); };
  if (!s.dims.some((e) => e.axis === d.axis && k(e) === k(d) && Math.abs(e.inches - d.inches) < 0.01)) s.dims.push(d);
}

/** Several sizes on one long dimension line: each takes the two walls it is centered between, with no other size in between. */
function shareLine(s: Sketch, d: RawDim, all: RawDim[]): { a: string; b: string; axis: "x" | "y" } | null {
  if (!d.from || !d.to) return null; const axis = Math.abs(d.from.x - d.to.x) >= Math.abs(d.from.y - d.to.y) ? "x" : "y", o = axis === "x" ? "y" : "x", size = Math.max(s.w, s.h), near = (p: Pt | undefined, q: Pt | undefined) => !!p && !!q && D(p, q) < size * 0.01, mates = all.filter((e) => e !== d && near(e.from, d.from) && near(e.to, d.to)); if (!mates.length || Math.abs(d.from[o] - d.to[o]) > size * 0.04) return null;
  const t = d.at[axis], lo = Math.min(d.from[axis], d.to[axis]) - size * 0.03, hi = Math.max(d.from[axis], d.to[axis]) + size * 0.03, l = lines(s, axis).filter((e) => e.p > lo && e.p < hi); let best: { a: string; b: string; e: number } | null = null;
  for (const a of l) for (const b of l) if (a.p < t && b.p > t && !mates.some((m) => m.at[axis] > a.p && m.at[axis] < b.p)) { const e = Math.abs((a.p + b.p) / 2 - t); if (!best || e < best.e) best = { a: a.j, b: b.j, e }; }
  return best && { a: best.a, b: best.b, axis };
}

/** Lines of upright (or level) wall: one entry per shared coordinate, with how far it reaches the other way. */
function lines(s: Sketch, axis: "x" | "y") {
  const by = jointMap(s), m = new Map<number, { p: number; lo: number; hi: number; spans: [number, number][]; j: string }>(), o = axis === "x" ? "y" : "x";
  for (const w of s.walls) if (w.dir === (axis === "x" ? "v" : "h")) { const a = by.get(w.a)!, b = by.get(w.b)!, k = Math.round(a[axis] * 10), e = m.get(k) ?? { p: a[axis], lo: Infinity, hi: -Infinity, spans: [], j: a.id }; e.lo = Math.min(e.lo, a[o], b[o]); e.hi = Math.max(e.hi, a[o], b[o]); e.spans.push([Math.min(a[o], b[o]), Math.max(a[o], b[o])]); m.set(k, e); }
  return [...m.values()].sort((a, b) => a.p - b.p);
}

/** The walls on either side of a point, across or up and down the page. */
export function roomSpan(s: Sketch, p: Pt, axis: "x" | "y"): { a: string; b: string } | null {
  const o = axis === "x" ? "y" : "x", tol = Math.max(s.w, s.h) * 0.01, hit = lines(s, axis).filter((l) => l.spans.some(([a, b]) => p[o] >= a - tol && p[o] <= b + tol));
  const lo = hit.filter((l) => l.p < p[axis]).pop(), hi = hit.find((l) => l.p > p[axis]); return lo && hi ? { a: lo.j, b: hi.j } : null;
}

/** Which two walls a written size runs between. With the ends of its line known, those decide; otherwise the walls either side of the writing. */
export function matchDim(s: Sketch, d: RawDim): { a: string; b: string; axis: Dim["axis"] } | null {
  const by = jointMap(s), size = Math.max(s.w, s.h), ls = { x: lines(s, "x"), y: lines(s, "y") };
  // writing on a slanted wall belongs to that wall
  let slant: { w: Wall; d: number } | null = null, square = Infinity;
  for (const w of s.walls) { const q = onSeg(d.at, by.get(w.a)!, by.get(w.b)!); if (w.dir === "a") { if (!slant || q.d < slant.d) slant = { w, d: q.d }; } else square = Math.min(square, q.d); }
  if (d.from && d.to) {
    const dx = Math.abs(d.from.x - d.to.x), dy = Math.abs(d.from.y - d.to.y);
    if (slant && dx > dy * 0.2 && dy > dx * 0.2) { const a = by.get(slant.w.a)!, b = by.get(slant.w.b)!, fit = Math.min(D(a, d.from) + D(b, d.to), D(b, d.from) + D(a, d.to)); if (fit < size * 0.12) return { a: a.id, b: b.id, axis: "along" }; }
    const axis = dx >= dy ? "x" : "y", pick = (p: Pt) => ls[axis].reduce<{ j: string; d: number } | null>((m, l) => { const e = Math.abs(l.p - p[axis]); return !m || e < m.d ? { j: l.j, d: e } : m; }, null), a = pick(d.from), b = pick(d.to);
    if (a && b && a.j !== b.j && a.d < size * 0.05 && b.d < size * 0.05) return { a: a.j, b: b.j, axis };
  }
  if (slant && slant.d < size * 0.05 && slant.d < square) return { a: slant.w.a, b: slant.w.b, axis: "along" };
  const axis = d.dir === "v" ? "y" : "x", o = axis === "x" ? "y" : "x", other = ls[o]; if (ls[axis].length < 2) return null;
  const lo = Math.min(...other.map((l) => l.p)), hi = Math.max(...other.map((l) => l.p)), out = other.length < 2 ? false : d.at[o] < lo - 2 || d.at[o] > hi + 2;
  if (!out) return roomSpan(s, d.at, axis) && { ...roomSpan(s, d.at, axis)!, axis };
  // outside the building: the walls that reach the side the writing is on; far out is the overall size
  const top = d.at[o] < lo, edge = top ? lo : hi, off = Math.abs(d.at[o] - edge), reach = ls[axis].filter((l) => (top ? l.lo - lo : hi - l.hi) < size * 0.03), first = ls[axis][0]!, last = ls[axis][ls[axis].length - 1]!;
  if (off > size * 0.075 && reach.length > 2) return { a: first.j, b: last.j, axis };
  const a = reach.filter((l) => l.p < d.at[axis]).pop(), b = reach.find((l) => l.p > d.at[axis]); return a && b ? { a: a.j, b: b.j, axis } : null;
}
