import type { Opening, Pt, Room } from "./types";
import { dist, edgeLen, pointInPoly } from "./geom";

type Seg = [number, number, number, number];
/** A door the drawing shows: where it is, how wide, and which way its closed leaf runs. Page units, or feet after `toFeet`. */
export type Door = { x: number; y: number; w: number; ux: number; uy: number; /** which way the open leaf points from the hinge */ sx?: number; sy?: number };

/**
 * Doors drawn as a swing: a quarter-circle arc plus the straight leaf from the hinge to one end of the arc. `arcs` are the arc pieces as
 * chords (start to end of each curve) and `segs` the straight lines, both in page units; `ft` is feet per page unit. A door is 2 to 4.5 ft wide.
 */
export function findDoors(arcs: Seg[], segs: Seg[], ft: number): Door[] {
  if (!arcs.length || !ft) return [];
  const tol = 0.6 / ft * 0.1 + 0.4; // a little slack in page units for drawing error
  // 1. join arc pieces that meet end to end into chains
  const used = new Array(arcs.length).fill(false), chains: { s: Pt; e: Pt }[] = [];
  const near = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y) <= tol;
  // curved lettering makes tens of thousands of arcs: look only at the ones that end close by
  const ac = 8, ends = new Map<number, number[]>(), ek = (x: number, y: number) => Math.floor(x / ac) * 100003 + Math.floor(y / ac);
  arcs.forEach((a, i) => { for (const k of new Set([ek(a[0], a[1]), ek(a[2], a[3])])) (ends.get(k) ?? ends.set(k, []).get(k)!).push(i); });
  const joinAt = (p: Pt): Pt | null => {
    for (let gx = Math.floor((p.x - tol) / ac); gx <= Math.floor((p.x + tol) / ac); gx++) for (let gy = Math.floor((p.y - tol) / ac); gy <= Math.floor((p.y + tol) / ac); gy++) for (const j of ends.get(gx * 100003 + gy) ?? []) {
      if (used[j]) continue; const a: Pt = { x: arcs[j][0], y: arcs[j][1] }, b: Pt = { x: arcs[j][2], y: arcs[j][3] };
      if (near(p, a)) { used[j] = true; return b; } if (near(p, b)) { used[j] = true; return a; }
    }
    return null;
  };
  for (let i = 0; i < arcs.length; i++) {
    if (used[i]) continue; used[i] = true;
    let s: Pt = { x: arcs[i][0], y: arcs[i][1] }, e: Pt = { x: arcs[i][2], y: arcs[i][3] };
    for (let n = 1; n < 60; n++) { const q = joinAt(e); if (q) { e = q; continue; } const z = joinAt(s); if (z) { s = z; continue; } break; }
    chains.push({ s, e });
  }
  // 2. the straight lines, by where they start and end
  const cell = 8, key = (x: number, y: number) => `${Math.floor(x / cell)},${Math.floor(y / cell)}`;
  const grid = new Map<string, number[]>();
  const put = (x: number, y: number, i: number) => { const k = key(x, y); const l = grid.get(k); if (l) l.push(i); else grid.set(k, [i]); };
  const shortSegs: Seg[] = segs.filter((s) => Math.hypot(s[2] - s[0], s[3] - s[1]) * ft <= 4.8);
  shortSegs.forEach((s, i) => { put(s[0], s[1], i); put(s[2], s[3], i); });
  const leafFrom = (c: Pt, tip: Pt, r: number): boolean => {
    for (const [dx, dy] of [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]]) for (const i of grid.get(key(c.x + dx * cell, c.y + dy * cell)) ?? []) {
      const s = shortSegs[i], a: Pt = { x: s[0], y: s[1] }, b: Pt = { x: s[2], y: s[3] }, L = Math.hypot(b.x - a.x, b.y - a.y);
      if (Math.abs(L - r) > r * 0.15 + tol) continue;
      if ((near(a, c) && near(b, tip)) || (near(b, c) && near(a, tip))) return true;
    }
    return false;
  };
  const wallPast = (q: Pt, ux: number, uy: number) => segs.some((g) => {
    const L = Math.hypot(g[2] - g[0], g[3] - g[1]); if (L * ft < 0.8) return false;
    const ex = (g[2] - g[0]) / L, ey = (g[3] - g[1]) / L; if (Math.abs(ex * ux + ey * uy) < 0.98) return false;
    const t = (q.x - g[0]) * ex + (q.y - g[1]) * ey; return t >= 0 && t <= L && Math.abs((q.x - g[0]) * ey - (q.y - g[1]) * ex) * ft < 0.5;
  });
  // 3. a chain that is a quarter circle with a leaf is a door
  const doors: Door[] = [];
  for (const { s, e } of chains) {
    const c = Math.hypot(e.x - s.x, e.y - s.y), r = c / Math.SQRT2, w = r * ft;
    if (w < 2 || w > 4.5) continue;
    const m = { x: (s.x + e.x) / 2, y: (s.y + e.y) / 2 }, px = -(e.y - s.y) / c, py = (e.x - s.x) / c;
    const found: (Door & { wall: boolean })[] = [];
    for (const sign of [1, -1]) {
      const C: Pt = { x: m.x + px * (c / 2) * sign, y: m.y + py * (c / 2) * sign };
      for (const [tip, closed] of [[s, e], [e, s]] as [Pt, Pt][]) {
        if (!leafFrom(C, tip, r)) continue;
        // hinge C, the leaf drawn open at `tip`, so the door shut lies from C along to `closed`
        const dx = closed.x - C.x, dy = closed.y - C.y, L = Math.hypot(dx, dy) || 1;
        found.push({ x: (C.x + closed.x) / 2, y: (C.y + closed.y) / 2, w, ux: dx / L, uy: dy / L, sx: (tip.x - C.x) / L, sy: (tip.y - C.y) / L, wall: wallPast({ x: C.x + (dx / L) * (r + 0.5 / ft), y: C.y + (dy / L) * (r + 0.5 / ft) }, dx / L, dy / L) });
      }
    }
    // A plan that also draws the threshold reads both ways round: shut along the wall, or shut along its own open leaf. The wall carries on past a
    // shut door; nothing carries on past the tip of an open leaf.
    const onWall = found.filter((d) => d.wall);
    for (const { wall: _w, ...d } of onWall.length && onWall.length < found.length ? onWall : found) doors.push(d);
  }
  // the same door found twice (both ends, or a double arc)
  const out: Door[] = [];
  for (const d of doors) if (!out.some((o) => Math.hypot(o.x - d.x, o.y - d.y) * ft < 0.6)) out.push(d);
  return out;
}

export const toFeet = (d: Door, ft: number): Door => ({ x: d.x * ft, y: d.y * ft, w: d.w, ux: d.ux, uy: d.uy, sx: d.sx, sy: d.sy });

/** The room's openings, each kept where it was on a new outline. */
function moveOpenings(r: Room, poly: Pt[]): Opening[] {
  return r.openings.flatMap((o): Opening[] => {
    const p = r.poly[o.edge], q = r.poly[(o.edge + 1) % r.poly.length], L = dist(p, q) || 1, m = { x: p.x + ((q.x - p.x) * (o.offset + o.width / 2)) / L, y: p.y + ((q.y - p.y) * (o.offset + o.width / 2)) / L };
    let best: { e: number; t: number; g: number } | null = null;
    for (let e = 0; e < poly.length; e++) {
      const u = poly[e], v = poly[(e + 1) % poly.length], E = dist(u, v) || 1, t = ((m.x - u.x) * (v.x - u.x) + (m.y - u.y) * (v.y - u.y)) / E, g = Math.abs((m.x - u.x) * (v.y - u.y) - (m.y - u.y) * (v.x - u.x)) / E;
      if (t >= 0 && t <= E && g < 0.9 && (!best || g < best.g)) best = { e, t, g };
    }
    return best ? [{ ...o, edge: best.e, offset: Math.max(0, best.t - o.width / 2) }] : [];
  });
}

/** Take out notches of an inch or two that the picture leaves along a wall, so one wall is one edge and outlets space along all of it. */
export function tidyWalls(rooms: Room[], tol = 0.25): Room[] {
  const off = (p: Pt, a: Pt, b: Pt) => { const L = dist(a, b) || 1, t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (L * L))); return Math.hypot(p.x - a.x - t * (b.x - a.x), p.y - a.y - t * (b.y - a.y)); };
  const thin = (ps: Pt[]): Pt[] => { // Douglas-Peucker on an open run
    if (ps.length < 3) return ps; let k = 0, m = 0; for (let i = 1; i < ps.length - 1; i++) { const d = off(ps[i], ps[0], ps[ps.length - 1]); if (d > m) { m = d; k = i; } }
    return m <= tol ? [ps[0], ps[ps.length - 1]] : [...thin(ps.slice(0, k + 1)).slice(0, -1), ...thin(ps.slice(k))];
  };
  return rooms.map((r) => {
    const n = r.poly.length; if (n < 5) return r;
    const c = centerOfPoly(r.poly), far = (from: Pt) => r.poly.reduce((b, p, i) => (dist(p, from) > dist(r.poly[b], from) ? i : b), 0), a = far(c), b = far(r.poly[a]); if (a === b) return r;
    const run = (i: number, j: number) => { const o: Pt[] = []; for (let q = i; ; q = (q + 1) % n) { o.push(r.poly[q]); if (q === j) break; } return o; };
    const poly = [...thin(run(a, b)).slice(0, -1), ...thin(run(b, a)).slice(0, -1)];
    return poly.length < 3 || poly.length === n ? r : { ...r, poly, openings: moveOpenings(r, poly) };
  });
}

/**
 * Shut every drawn door on the picture before the rooms are read: the open leaf and its arc are wiped and the opening is closed with a wall line,
 * so a room keeps the floor under its door and does not spill through the doorway. Doors as findDoors gives them; `x0`,`y0` is the picture's
 * corner in page units, `s` pixels per page unit, `ft` feet per page unit. Changes the picture in place.
 */
export function shutDoors(im: { w: number; h: number; data: Uint8ClampedArray }, doors: Door[], x0: number, y0: number, s: number, ft: number): void {
  const px = s / ft; // pixels per foot
  const dot = (x: number, y: number, r: number, v: number) => {
    for (let j = Math.max(0, Math.floor(y - r)); j <= Math.min(im.h - 1, Math.ceil(y + r)); j++) for (let i = Math.max(0, Math.floor(x - r)); i <= Math.min(im.w - 1, Math.ceil(x + r)); i++)
      if ((i - x) ** 2 + (j - y) ** 2 <= r * r) { const k = (j * im.w + i) * 4; im.data[k] = im.data[k + 1] = im.data[k + 2] = v; im.data[k + 3] = 255; }
  };
  const ok = doors.filter((d) => d.sx != null && d.sy != null).map((d) => ({ ...d, sx: d.sx!, sy: d.sy!, W: d.w * px, cx: (d.x - x0) * s - (d.ux * d.w * px) / 2, cy: (d.y - y0) * s - (d.uy * d.w * px) / 2 }));
  const wipe = Math.max(1.5, 0.16 * px), keep = 0.45 * px; // the wall itself, at the hinge and the latch, is left alone
  for (const d of ok) {
    for (let t = keep; t <= d.W + wipe; t++) dot(d.cx + d.sx * t, d.cy + d.sy * t, wipe, 255);
    const n = Math.ceil(d.W * 1.6);
    for (let q = 0; q <= n; q++) { const a = (q / n) * (Math.PI / 2), u = Math.cos(a) * d.W, v = Math.sin(a) * d.W; if (v >= keep) dot(d.cx + d.ux * u + d.sx * v, d.cy + d.uy * u + d.sy * v, wipe, 255); }
  }
  for (const d of ok) for (let t = 0; t <= d.W; t++) dot(d.cx + d.ux * t, d.cy + d.uy * t, Math.max(1, 0.15 * px), 0);
}

/**
 * A drawn door swing (leaf and arc) reads as a wall, so the room it opens into comes out with a bite missing at the door. Give the room that floor
 * back: the corners inside the swing are dropped and the walls on either side run on to meet each other. Feet.
 */
export function fillSwings(rooms: Room[], doors: Door[]): Room[] {
  const polyArea = (p: Pt[]) => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a.x * b.y - b.x * a.y; }, 0)) / 2;
  let out = rooms;
  for (const d of doors) {
    if (d.sx == null || d.sy == null) continue; const sx = d.sx, sy = d.sy;
    const C = { x: d.x - (d.ux * d.w) / 2, y: d.y - (d.uy * d.w) / 2 }, k = (d.w + 0.6) / Math.SQRT2, past = { x: C.x + (d.ux + sx) * k, y: C.y + (d.uy + sy) * k };
    const i = out.findIndex((r) => pointInPoly(past, r.poly)); if (i < 0) continue;
    const r = out[i], n = r.poly.length, tol = 0.75;
    const near = r.poly.map((p) => { const u = (p.x - C.x) * d.ux + (p.y - C.y) * d.uy, v = (p.x - C.x) * sx + (p.y - C.y) * sy; return u > -tol && u < d.w + tol && v > -tol && v < d.w + tol; });
    const cnt = near.filter(Boolean).length; if (cnt < 2 || n - cnt < 2) continue;
    // the corners in the swing, as one unbroken run around the outline
    const s0 = near.findIndex((v, q) => v && !near[(q + n - 1) % n]); if (s0 < 0) continue;
    let len = 0; while (near[(s0 + len) % n]) len++; if (len !== cnt) continue;
    const at = (q: number) => r.poly[(q + 2 * n) % n], A = at(s0 - 1), a1 = at(s0), B = at(s0 + len), b1 = at(s0 + len - 1);
    const rest = Array.from({ length: n - len }, (_, q) => at(s0 + len + q)); // from B round to A
    const da = { x: a1.x - A.x, y: a1.y - A.y }, db = { x: b1.x - B.x, y: b1.y - B.y }, cr = da.x * db.y - da.y * db.x, la = Math.hypot(da.x, da.y) || 1, lb = Math.hypot(db.x, db.y) || 1;
    let poly: Pt[];
    if (Math.abs(cr) > 0.3 * la * lb) { const t = ((B.x - A.x) * db.y - (B.y - A.y) * db.x) / cr; poly = [...rest, { x: A.x + da.x * t, y: A.y + da.y * t }]; } // two walls that meet at a corner
    else poly = rest; // one wall with the door in the middle of it
    const gain = polyArea(poly) - polyArea(r.poly); if (gain < 0.25 * d.w * d.w || gain > 1.5 * d.w * d.w || poly.length < 3) continue;
    // never into a neighbour: the middle of the swing must belong to no other room
    const mid = { x: C.x + (d.ux + sx) * d.w * 0.45, y: C.y + (d.uy + sy) * d.w * 0.45 }; if (!pointInPoly(mid, poly) || out.some((x, q) => q !== i && pointInPoly(mid, x.poly))) continue;
    const openings = moveOpenings(r, poly);
    out = out.map((x, q) => (q === i ? { ...x, poly, openings } : x));
  }
  return out;
}

/**
 * Put drawn doors on the rooms they sit between. Rooms that get a drawn door lose their guessed ones, since the drawing is better than a guess.
 * A door with a room on only one side is an outside door.
 */
export function applyDoors(rooms: Room[], doors: Door[]): Room[] {
  const out = rooms.map((r) => ({ ...r, openings: [...r.openings] })), got = new Set<number>(), add: { room: number; o: Opening }[] = [];
  for (const d of doors) {
    const hits: { i: number; edge: number; off: number; len: number }[] = [];
    out.forEach((r, i) => {
      let best: { edge: number; off: number; len: number; gap: number } | null = null;
      for (let e = 0; e < r.poly.length; e++) {
        const a = r.poly[e], b = r.poly[(e + 1) % r.poly.length], L = dist(a, b); if (L < 1) continue;
        const ex = (b.x - a.x) / L, ey = (b.y - a.y) / L;
        if (Math.abs(ex * d.ux + ey * d.uy) < 0.9) continue; // the door runs along this wall
        const t = (d.x - a.x) * ex + (d.y - a.y) * ey, gap = Math.abs((d.x - a.x) * -ey + (d.y - a.y) * ex);
        if (gap > 1.3 || t < -0.6 || t > L + 0.6) continue;
        if (!best || gap < best.gap) best = { edge: e, off: t, len: L, gap };
      }
      if (best) hits.push({ i, ...best });
    });
    if (!hits.length) continue;
    for (const h of hits) {
      const r = out[h.i], start = Math.max(0, Math.min(edgeLen(r, h.edge) - 1, h.off - d.w / 2)), width = Math.min(d.w, edgeLen(r, h.edge) - start);
      const other = hits.find((x) => x !== h);
      const exterior = hits.length === 1 && !pointInPoly({ x: d.x + (d.x - centerOfPoly(r.poly).x) * 0.001, y: d.y }, r.poly) ? true : hits.length === 1;
      const o: Opening = { edge: h.edge, offset: start, width, kind: exterior ? "exterior" : "door" };
      if (other && out[other.i].type === "closet") o.toCloset = true;
      add.push({ room: h.i, o }); got.add(h.i);
    }
  }
  for (const i of got) out[i].openings = out[i].openings.filter((o) => o.kind !== "door");
  for (const a of add) {
    const r = out[a.room];
    if (r.openings.some((o) => o.edge === a.o.edge && Math.abs(o.offset - a.o.offset) < 1 && o.kind === a.o.kind)) continue;
    r.openings.push(a.o);
  }
  return out;
}
const centerOfPoly = (p: Pt[]): Pt => ({ x: p.reduce((t, q) => t + q.x, 0) / p.length, y: p.reduce((t, q) => t + q.y, 0) / p.length });
