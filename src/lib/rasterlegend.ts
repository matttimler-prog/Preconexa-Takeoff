// Legends drawn as pictures (a scanned or pasted legend over live text) with plans drawn in lines.
// The picture of each symbol is matched against the plan's own circles to find one real copy on a plan sheet;
// that copy's lines then become the symbol, and the vector finder counts every other copy exactly.
import { polyCircles, symbolFromCell, type Geo, type VecSymbol } from "./legendvec";
import type { Rect, TBox } from "./textboxes";

type Pt = { x: number; y: number };
type Seg = [number, number, number, number];
/** A gray picture of part of a sheet: pixel (i, j) shows page point (x0 + i / s, y0 + j / s). ch is bytes per pixel (1 gray, 4 RGBA). */
export type Gray = { w: number; h: number; data: ArrayLike<number>; ch: number; x0: number; y0: number; s: number };
export type Ring = { x: number; y: number; r: number };
/** One legend symbol read from a picture, in page points: the edges of its ink, all its ink, its main circle and its letters. */
export type RasterSym = { edges: Pt[]; ink: Pt[]; ring: Ring; box: Rect; stroke: number; texts: TBox[] };
export type Exemplar = { x: number; y: number; k: number; ang: number; mir: number; score: number };

const lum = (g: Gray, i: number, j: number) => {
  const o = (j * g.w + i) * g.ch;
  return g.ch >= 3 ? (Number(g.data[o]) + Number(g.data[o + 1]) + Number(g.data[o + 2])) / 3 : Number(g.data[o]);
};

/**
 * Where each legend row's picture really is. Rows are cut from the text, but a picture often runs past its row's slice (a tall symbol beside a
 * one-line description, or a row whose explanation lines sit under it). So the ink in the symbol column is gathered into blobs and each blob goes
 * to the row whose text is nearest. Table rules (ink running most of the column) are left out. Returns a box per row, or null when none.
 */
export function rasterCells(g: Gray, cells: Rect[], texts: TBox[]): (Rect | null)[] {
  if (!cells.length) return [];
  const cx0 = Math.min(...cells.map((c) => c.x)), cx1 = Math.max(...cells.map((c) => c.x + c.w)), cy0 = Math.min(...cells.map((c) => c.y)), cy1 = Math.max(...cells.map((c) => c.y + c.h));
  const i0 = Math.max(0, Math.floor((cx0 - g.x0) * g.s)), j0 = Math.max(0, Math.floor((cy0 - g.y0) * g.s));
  const i1 = Math.min(g.w, Math.ceil((cx1 - g.x0) * g.s)), j1 = Math.min(g.h, Math.ceil((cy1 - g.y0) * g.s)), W = i1 - i0, H = j1 - j0;
  if (W < 4 || H < 4) return cells.map(() => null);
  const tx = texts.filter((t) => t.str.trim() && t.x + t.w > cx0 && t.x < cx1 && t.y + t.h > cy0 && t.y < cy1);
  const ink = new Uint8Array(W * H);
  for (let j = 0; j < H; j++) {
    const y = g.y0 + (j0 + j + 0.5) / g.s, row = tx.filter((t) => y > t.y - 0.6 && y < t.y + t.h + 0.6);
    for (let i = 0; i < W; i++) {
      const x = g.x0 + (i0 + i + 0.5) / g.s;
      if (row.some((t) => x > t.x - 0.6 && x < t.x + t.w + 0.6)) continue;
      if (lum(g, i0 + i, j0 + j) < 128) ink[j * W + i] = 1;
    }
  }
  const lab = new Int32Array(W * H).fill(-1), comps: { n: number; i0: number; i1: number; j0: number; j1: number }[] = [];
  for (let p = 0; p < W * H; p++) {
    if (!ink[p] || lab[p]! >= 0) continue;
    const c = { n: 0, i0: W, i1: 0, j0: H, j1: 0 }, id = comps.length; comps.push(c);
    const st = [p]; lab[p] = id;
    while (st.length) {
      const q = st.pop()!, qi = q % W, qj = (q - qi) / W; c.n++;
      if (qi < c.i0) c.i0 = qi; if (qi > c.i1) c.i1 = qi; if (qj < c.j0) c.j0 = qj; if (qj > c.j1) c.j1 = qj;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const ni = qi + di, nj = qj + dj; if (ni < 0 || nj < 0 || ni >= W || nj >= H) continue;
        const r = nj * W + ni; if (ink[r] && lab[r]! < 0) { lab[r] = id; st.push(r); }
      }
    }
  }
  const toR = (c: { i0: number; i1: number; j0: number; j1: number }): Rect => ({ x: g.x0 + (i0 + c.i0) / g.s, y: g.y0 + (j0 + c.j0) / g.s, w: (c.i1 - c.i0 + 1) / g.s, h: (c.j1 - c.j0 + 1) / g.s });
  // rules: a line across most of the column, or down a long stretch of it
  let blobs = comps.filter((c) => c.n >= 4 && !(c.i1 - c.i0 > 0.7 * W) && !((c.j1 - c.j0) / g.s > 80)).map(toR);
  // pieces of one symbol (a circle and the bars that stop short of it, a box and its letters' marks) are joined when they nearly touch
  for (let merged = true; merged;) {
    merged = false;
    for (let a = 0; a < blobs.length && !merged; a++) for (let b = a + 1; b < blobs.length && !merged; b++) {
      const A = blobs[a]!, B = blobs[b]!, gx = Math.max(A.x, B.x) - Math.min(A.x + A.w, B.x + B.w), gy = Math.max(A.y, B.y) - Math.min(A.y + A.h, B.y + B.h);
      if (gx < 1.5 && gy < 1.5) { const x = Math.min(A.x, B.x), y = Math.min(A.y, B.y); blobs[a] = { x, y, w: Math.max(A.x + A.w, B.x + B.w) - x, h: Math.max(A.y + A.h, B.y + B.h) - y }; blobs.splice(b, 1); merged = true; }
    }
  }
  blobs = blobs.filter((b) => Math.max(b.w, b.h) >= 3);
  const out: (Rect | null)[] = cells.map(() => null);
  for (const b of blobs) {
    const cy = b.y + b.h / 2, cxm = b.x + b.w / 2;
    let best = -1, bd = Infinity;
    cells.forEach((c, n) => { if (cxm < c.x - 2 || cxm > c.x + c.w + 2) return; const d = cy < c.y ? c.y - cy : cy > c.y + c.h ? cy - (c.y + c.h) : 0; if (d < bd) { bd = d; best = n; } });
    if (best < 0 || bd > 12) continue;
    const o = out[best];
    out[best] = o ? { x: Math.min(o.x, b.x), y: Math.min(o.y, b.y), w: Math.max(o.x + o.w, b.x + b.w) - Math.min(o.x, b.x), h: Math.max(o.y + o.h, b.y + b.h) - Math.min(o.y, b.y) } : b;
  }
  return out.map((r) => (r ? { x: r.x - 1.5, y: r.y - 1.5, w: r.w + 3, h: r.h + 3 } : null));
}

/** Reads the symbol pictured in a legend cell. Letters set as text are masked out (they are matched as letters), as are table rules. */
export function rasterSymbol(g: Gray, cell: Rect, texts: TBox[]): RasterSym | null {
  const i0 = Math.max(0, Math.floor((cell.x - g.x0) * g.s)), j0 = Math.max(0, Math.floor((cell.y - g.y0) * g.s));
  const i1 = Math.min(g.w, Math.ceil((cell.x + cell.w - g.x0) * g.s)), j1 = Math.min(g.h, Math.ceil((cell.y + cell.h - g.y0) * g.s));
  const W = i1 - i0, H = j1 - j0; if (W < 8 || H < 8) return null;
  const tx = texts.filter((t) => t.str.trim() && t.x + t.w / 2 > cell.x && t.x + t.w / 2 < cell.x + cell.w && t.y + t.h / 2 > cell.y && t.y + t.h / 2 < cell.y + cell.h);
  const ink = new Uint8Array(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const x = g.x0 + (i0 + i + 0.5) / g.s, y = g.y0 + (j0 + j + 0.5) / g.s;
    if (tx.some((t) => { const m = 0.6 + 0.2 * t.h; return x > t.x - m && x < t.x + t.w + m && y > t.y - m && y < t.y + t.h + m; })) continue;
    if (lum(g, i0 + i, j0 + j) < 128) ink[j * W + i] = 1;
  }
  // drop table rules and anything cut by the cell edge that runs most of its width or height
  const lab = new Int32Array(W * H).fill(-1), comps: { n: number; i0: number; i1: number; j0: number; j1: number }[] = [];
  for (let p = 0; p < W * H; p++) {
    if (!ink[p] || lab[p]! >= 0) continue;
    const c = { n: 0, i0: W, i1: 0, j0: H, j1: 0 }, id = comps.length; comps.push(c);
    const st = [p]; lab[p] = id;
    while (st.length) {
      const q = st.pop()!, qi = q % W, qj = (q - qi) / W; c.n++;
      c.i0 = Math.min(c.i0, qi); c.i1 = Math.max(c.i1, qi); c.j0 = Math.min(c.j0, qj); c.j1 = Math.max(c.j1, qj);
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
        const ni = qi + di, nj = qj + dj; if (ni < 0 || nj < 0 || ni >= W || nj >= H) continue;
        const r = nj * W + ni; if (ink[r] && lab[r]! < 0) { lab[r] = id; st.push(r); }
      }
    }
  }
  const keep = comps.map((c) => {
    const edge = c.i0 === 0 || c.j0 === 0 || c.i1 === W - 1 || c.j1 === H - 1;
    return !(edge && (c.i1 - c.i0 > 0.8 * W || c.j1 - c.j0 > 0.8 * H)) && c.n >= 3;
  });
  const isInk = (i: number, j: number) => i >= 0 && j >= 0 && i < W && j < H && ink[j * W + i] === 1 && keep[lab[j * W + i]!]!;
  const toPt = (i: number, j: number): Pt => ({ x: g.x0 + (i0 + i + 0.5) / g.s, y: g.y0 + (j0 + j + 0.5) / g.s });
  // thin both sets to one point per quarter point so a big picture is no slower than a small one
  const step = Math.max(1, Math.round(0.25 * g.s)), edges: Pt[] = [], inkPts: Pt[] = [];
  const seenE = new Set<number>(), seenI = new Set<number>();
  let nInk = 0, nEdge = 0;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    if (!isInk(i, j)) continue;
    nInk++;
    const cell2 = Math.floor(j / step) * 100003 + Math.floor(i / step);
    if (!seenI.has(cell2)) { seenI.add(cell2); inkPts.push(toPt(i, j)); }
    if (!isInk(i + 1, j) || !isInk(i - 1, j) || !isInk(i, j + 1) || !isInk(i, j - 1)) {
      nEdge++;
      if (!seenE.has(cell2)) { seenE.add(cell2); edges.push(toPt(i, j)); }
    }
  }
  if (edges.length < 12) return null;
  const stroke = Math.min(2.5, Math.max(1 / g.s, (2 * nInk) / Math.max(1, nEdge) / g.s));
  const ring = findRing(edges, stroke);
  if (!ring) return null;
  const xs = inkPts.map((p) => p.x), ys = inkPts.map((p) => p.y);
  const box = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  return { edges, ink: inkPts, ring, box, stroke, texts: tx };
}

/**
 * The main circle of a pictured symbol. For each radius the centre most edge points agree on; then the biggest circle whose ring is drawn
 * nearly all the way round (a stroked circle gives two edges, so its radius is their middle). Small "circles" at a bar's end are not round enough.
 */
export function findRing(pts: Pt[], stroke: number): Ring | null {
  if (pts.length < 12) return null;
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const bx0 = Math.min(...xs), by0 = Math.min(...ys), bx1 = Math.max(...xs), by1 = Math.max(...ys);
  const cs = 0.25, nx = Math.ceil((bx1 - bx0) / cs) + 1, ny = Math.ceil((by1 - by0) / cs) + 1;
  const rMax = Math.max(bx1 - bx0, by1 - by0) / 2 + 1, rMin = Math.max(1.5, stroke * 1.5);
  const NA = 48, band = stroke / 2 + 0.4, cands: { ring: Ring; cov: number }[] = [];
  for (let r = rMin; r <= rMax; r += 0.25) {
    const acc = new Uint16Array(nx * ny);
    for (const p of pts) for (let a = 0; a < NA; a++) {
      const t = (a / NA) * 2 * Math.PI, gi = Math.round((p.x + r * Math.cos(t) - bx0) / cs), gj = Math.round((p.y + r * Math.sin(t) - by0) / cs);
      if (gi >= 0 && gj >= 0 && gi < nx && gj < ny) acc[gj * nx + gi]!++;
    }
    let q = 0; for (let i = 1; i < acc.length; i++) if (acc[i]! > acc[q]!) q = i;
    const c = { x: bx0 + (q % nx) * cs, y: by0 + Math.floor(q / nx) * cs };
    // how much of the way round the ring is drawn (in 36 sectors)
    const sec = new Uint8Array(36); let near: number[] = [];
    for (const p of pts) { const d = Math.hypot(p.x - c.x, p.y - c.y); if (Math.abs(d - r) <= band) { sec[Math.floor(((Math.atan2(p.y - c.y, p.x - c.x) + Math.PI) / (2 * Math.PI)) * 36) % 36] = 1; near.push(d); } }
    const cov = sec.reduce((a, v) => a + v, 0) / 36;
    if (cov >= 0.75 && near.length >= 8) { near = near.sort((u, v) => u - v); cands.push({ ring: { ...c, r: near[near.length >> 1]! }, cov }); }
  }
  if (!cands.length) return null;
  const full = cands.filter((c) => c.cov >= 0.9);
  const pick = full.length ? full.sort((a, b) => b.ring.r - a.ring.r)[0]! : cands.sort((a, b) => b.cov - a.cov || b.ring.r - a.ring.r)[0]!;
  // the vote lands on a coarse grid; settle the centre and radius on the ring's own edges (both edges of the stroke, so the fit sits on its middle)
  let ring = pick.ring;
  for (let it = 0; it < 4; it++) {
    const on = pts.filter((p) => Math.abs(Math.hypot(p.x - ring.x, p.y - ring.y) - ring.r) <= band);
    if (on.length < 8) break;
    let sx = 0, sy = 0, sr = 0;
    for (const p of on) { const d = Math.hypot(p.x - ring.x, p.y - ring.y) || 1; sx += p.x - ring.x - (ring.r * (p.x - ring.x)) / d; sy += p.y - ring.y - (ring.r * (p.y - ring.y)) / d; sr += d; }
    ring = { x: ring.x + sx / on.length, y: ring.y + sy / on.length, r: sr / on.length };
  }
  return ring;
}

/** A grid of lines (by cells they cross) so the lines near a spot come back without a scan of the whole sheet. */
const segIdx = new WeakMap<Seg[], (x: number, y: number, r: number) => Seg[]>();
export function segsNear(segs: Seg[]) {
  let f = segIdx.get(segs);
  if (f) return f;
  const cs = 8, g = new Map<number, number[]>(), key = (i: number, j: number) => i * 100003 + j;
  segs.forEach((s, n) => {
    const L = Math.hypot(s[2] - s[0], s[3] - s[1]), m = Math.max(1, Math.ceil(L / cs)), seen = new Set<number>();
    for (let k = 0; k <= m; k++) { const kk = key(Math.floor((s[0] + ((s[2] - s[0]) * k) / m) / cs), Math.floor((s[1] + ((s[3] - s[1]) * k) / m) / cs)); if (seen.has(kk)) continue; seen.add(kk); const a = g.get(kk); if (a) a.push(n); else g.set(kk, [n]); }
  });
  f = (x: number, y: number, r: number) => {
    const out = new Set<number>();
    for (let i = Math.floor((x - r) / cs); i <= Math.floor((x + r) / cs); i++) for (let j = Math.floor((y - r) / cs); j <= Math.floor((y + r) / cs); j++) for (const n of g.get(key(i, j)) ?? []) out.add(n);
    return [...out].map((n) => segs[n]!);
  };
  segIdx.set(segs, f);
  return f;
}

/** Points along the plan's lines, curves and circles near a spot, for comparing with a picture. */
function localPts(geo: Geo, circles: { x: number; y: number; r: number }[], c: Pt, R: number, gap = 0.3): Pt[] {
  const out: Pt[] = [];
  const add = (s: Seg) => {
    const L = Math.hypot(s[2] - s[0], s[3] - s[1]), n = Math.max(1, Math.ceil(L / gap));
    for (let k = 0; k <= n; k++) { const x = s[0] + ((s[2] - s[0]) * k) / n, y = s[1] + ((s[3] - s[1]) * k) / n; if (Math.hypot(x - c.x, y - c.y) <= R) out.push({ x, y }); }
  };
  for (const s of segsNear(geo.segs)(c.x, c.y, R)) add(s);
  for (const s of segsNear(geo.arcs ?? [])(c.x, c.y, R)) add(s);
  for (const k of circles) if (Math.abs(k.x - c.x) < R + k.r && Math.abs(k.y - c.y) < R + k.r && Math.hypot(k.x - c.x, k.y - c.y) < R + k.r) {
    const n = Math.max(12, Math.ceil((2 * Math.PI * k.r) / gap));
    for (let a = 0; a < n; a++) { const x = k.x + k.r * Math.cos((a / n) * 2 * Math.PI), y = k.y + k.r * Math.sin((a / n) * 2 * Math.PI); if (Math.hypot(x - c.x, y - c.y) <= R) out.push({ x, y }); }
  }
  return out;
}

/** A hash of points for "is there a point within tol". */
function hashOf(pts: Pt[], cs: number) {
  const m = new Map<number, Pt[]>(), key = (i: number, j: number) => i * 100003 + j;
  for (const p of pts) { const k = key(Math.floor(p.x / cs), Math.floor(p.y / cs)); const a = m.get(k); if (a) a.push(p); else m.set(k, [p]); }
  return (x: number, y: number, tol: number) => {
    for (let i = Math.floor((x - tol) / cs); i <= Math.floor((x + tol) / cs); i++) for (let j = Math.floor((y - tol) / cs); j <= Math.floor((y + tol) / cs); j++)
      for (const p of m.get(key(i, j)) ?? []) if ((p.x - x) ** 2 + (p.y - y) ** 2 <= tol * tol) return true;
    return false;
  };
}

const reachCache = new WeakMap<RasterSym, number>();
const reachOf = (rs: RasterSym) => { let r = reachCache.get(rs); if (r === undefined) { r = Math.max(rs.ring.r, ...rs.ink.map((p) => Math.hypot(p.x - rs.ring.x, p.y - rs.ring.y))); reachCache.set(rs, r); } return r; };
const inkCache = new WeakMap<RasterSym, (x: number, y: number, t: number) => boolean>();
const inkHash = (rs: RasterSym) => { let f = inkCache.get(rs); if (!f) { f = hashOf(rs.ink, 1); inkCache.set(rs, f); } return f; };

/**
 * How well a plan spot shows the pictured symbol, turned by ang (and mirrored when mir is -1) and scaled by k about its circle.
 * Both ways: the picture's edges must lie on the plan's lines, and the plan's lines inside the symbol's outline must lie on the picture's ink.
 */
function scoreAt(rs: RasterSym, c: Pt, k: number, ang: number, mir: number, near: (x: number, y: number, t: number) => boolean, plan: Pt[], inkNear: (x: number, y: number, t: number) => boolean, sample: Pt[]): { a: number; b: number; nr: number } {
  const co = Math.cos(ang), si = Math.sin(ang), tol = 0.3 + (k * rs.stroke) / 2;
  const fwd = (p: Pt): Pt => { const dx = (p.x - rs.ring.x) * k * mir, dy = (p.y - rs.ring.y) * k; return { x: c.x + dx * co - dy * si, y: c.y + dx * si + dy * co }; };
  let hit = 0, nrHit = 0, nrN = 0;
  for (const p of sample) {
    const q = fwd(p), on = near(q.x, q.y, tol);
    if (on) hit++;
    if (Math.abs(Math.hypot(p.x - rs.ring.x, p.y - rs.ring.y) - rs.ring.r) > rs.stroke + 0.5) { nrN++; if (on) nrHit++; }
  }
  // plan lines within the symbol's reach (a little past it, so a box drawn round the copy counts against a symbol that has none), carried back into the picture's frame
  const reach = reachOf(rs) * 1.15;
  let pin = 0, pok = 0;
  for (const q of plan) {
    const dx = q.x - c.x, dy = q.y - c.y; if (dx * dx + dy * dy > (reach * k) ** 2) continue;
    const ux = (dx * co + dy * si) / k, uy = (-dx * si + dy * co) / k, x = rs.ring.x + ux * mir, y = rs.ring.y + uy;
    pin++; if (inkNear(x, y, 0.3 / k + 0.2)) pok++;
  }
  return { a: hit / Math.max(1, sample.length), b: pin ? pok / pin : 0, nr: nrN >= 4 ? nrHit / nrN : 1 };
}

/** The best real copy of a pictured symbol on a plan sheet, found at the plan's circles. */
export function findExemplar(rs: RasterSym, geo: Geo, opt: { skip?: Rect[]; kRange?: [number, number] } = {}): Exemplar | null {
  const [kLo, kHi] = opt.kRange ?? [0.25, 2.5];
  const circles = [...geo.circles, ...polyCircles(geo.segs)];
  const reach = Math.max(...rs.ink.map((p) => Math.hypot(p.x - rs.ring.x, p.y - rs.ring.y))) + 1;
  const stepS = Math.max(1, Math.floor(rs.edges.length / 90)), sample = rs.edges.filter((_, i) => i % stepS === 0);
  const inkNear = hashOf(rs.ink, 1);
  let best: Exemplar | null = null;
  const seen = new Set<string>();
  for (const cc of circles) {
    const k = cc.r / rs.ring.r;
    if (k < kLo || k > kHi) continue;
    if (opt.skip?.some((s) => cc.x >= s.x && cc.x <= s.x + s.w && cc.y >= s.y && cc.y <= s.y + s.h)) continue;
    const key = `${Math.round(cc.x * 2)},${Math.round(cc.y * 2)}`; if (seen.has(key)) continue; seen.add(key);
    const R = reach * k + 1, plan = localPts(geo, circles, cc, R), near = hashOf(plan, 1);
    let top: Exemplar | null = null;
    for (const mir of [1, -1]) for (let d = 0; d < 360; d += 10) {
      const ang = (d * Math.PI) / 180, s = scoreAt(rs, cc, k, ang, mir, near, plan, inkNear, sample);
      const sc = Math.min(s.a, s.b, s.nr);
      if (!top || sc > top.score) top = { x: cc.x, y: cc.y, k, ang, mir, score: sc };
    }
    if (top && top.score > 0.5) {
      const t0: Exemplar = top;
      for (let d = -8; d <= 8; d += 2) {
        const ang = t0.ang + (d * Math.PI) / 180, s = scoreAt(rs, cc, k, ang, t0.mir, near, plan, inkNear, rs.edges), sc = Math.min(s.a, s.b, s.nr);
        if (sc > top.score) top = { ...t0, ang, score: sc };
      }
    }
    if (top && (!best || top.score > best.score)) best = top;
  }
  return best;
}

/** The symbol as the plan draws it: the plan's own lines at the exemplar that the picture accounts for, plus the legend's letters that sit inside the drawing. */
export function symbolFromExemplar(rs: RasterSym, ex: Exemplar, geo: Geo, texts: TBox[]): VecSymbol | null {
  const co = Math.cos(ex.ang), si = Math.sin(ex.ang), inkNear = hashOf(rs.ink, 1);
  const back = (x: number, y: number): Pt => { const dx = x - ex.x, dy = y - ex.y, ux = (dx * co + dy * si) / ex.k, uy = (-dx * si + dy * co) / ex.k; return { x: rs.ring.x + ux * ex.mir, y: rs.ring.y + uy }; };
  const fwd = (p: Pt): Pt => { const dx = (p.x - rs.ring.x) * ex.k * ex.mir, dy = (p.y - rs.ring.y) * ex.k; return { x: ex.x + dx * co - dy * si, y: ex.y + dx * si + dy * co }; };
  const tol = 0.45 / ex.k + rs.stroke / 2 + 0.2;
  // the stretch of a line the picture accounts for (bars that run on along a wall are cut where the picture's ink ends)
  const explainedPart = (s: Seg): Seg | null => {
    const L = Math.hypot(s[2] - s[0], s[3] - s[1]), n = Math.max(2, Math.ceil(L / 0.25));
    let bestA = -1, bestB = -1, a = -1;
    for (let t = 0; t <= n + 1; t++) {
      const ok = t <= n && (() => { const p = back(s[0] + ((s[2] - s[0]) * t) / n, s[1] + ((s[3] - s[1]) * t) / n); return inkNear(p.x, p.y, tol); })();
      if (ok && a < 0) a = t;
      if (!ok && a >= 0) { if (t - 1 - a > bestB - bestA) { bestA = a; bestB = t - 1; } a = -1; }
    }
    if (bestA < 0 || ((bestB - bestA) / n) * L < 0.6) return null;
    const f = (t: number): [number, number] => [s[0] + ((s[2] - s[0]) * t) / n, s[1] + ((s[3] - s[1]) * t) / n];
    return [...f(bestA), ...f(bestB)] as Seg;
  };
  const corners = [fwd({ x: rs.box.x, y: rs.box.y }), fwd({ x: rs.box.x + rs.box.w, y: rs.box.y }), fwd({ x: rs.box.x, y: rs.box.y + rs.box.h }), fwd({ x: rs.box.x + rs.box.w, y: rs.box.y + rs.box.h })];
  const cw = Math.max(...corners.map((p) => p.x)) - Math.min(...corners.map((p) => p.x)), chh = Math.max(...corners.map((p) => p.y)) - Math.min(...corners.map((p) => p.y));
  const pad = Math.max(1, 0.2 * Math.max(cw, chh)), cell = { x: Math.min(...corners.map((p) => p.x)) - pad, y: Math.min(...corners.map((p) => p.y)) - pad, w: 0, h: 0 };
  cell.w = Math.max(...corners.map((p) => p.x)) + pad - cell.x; cell.h = Math.max(...corners.map((p) => p.y)) + pad - cell.y;
  const inCell = (x: number, y: number) => x >= cell.x && x <= cell.x + cell.w && y >= cell.y && y <= cell.y + cell.h;
  const R = Math.hypot(cell.w, cell.h) / 2 + 1, cx = cell.x + cell.w / 2, cy = cell.y + cell.h / 2;
  const parts = (src: Seg[]) => src.map(explainedPart).filter((s): s is Seg => !!s && inCell(s[0], s[1]) && inCell(s[2], s[3]));
  const segs = parts(segsNear(geo.segs)(cx, cy, R)), arcs = parts(segsNear(geo.arcs ?? [])(cx, cy, R));
  const circles = [...geo.circles, ...polyCircles(geo.segs)].filter((c) => inCell(c.x, c.y) && Math.abs(c.r / ex.k - rs.ring.r) < rs.ring.r * 0.6 + 0.5);
  // the legend's letters inside the drawing (a J in its circle, TV in its box), found again at the plan copy
  const inner = rs.texts.filter((t) => { const x = t.x + t.w / 2, y = t.y + t.h / 2; return x > rs.box.x && x < rs.box.x + rs.box.w && y > rs.box.y && y < rs.box.y + rs.box.h; }).map((t) => t.str.replace(/\s+/g, "").toUpperCase());
  const tx = texts.filter((t) => inner.includes(t.str.replace(/\s+/g, "").toUpperCase()) && inCell(t.x + t.w / 2, t.y + t.h / 2));
  return symbolFromCell(cell, { segs, arcs, circles: circles.filter((c, i, a) => a.findIndex((d) => Math.hypot(d.x - c.x, d.y - c.y) < 0.3 && Math.abs(d.r - c.r) < 0.3) === i) }, tx);
}

export type RasterHit = { x: number; y: number; score: number; k: number; ang: number };

/**
 * Finds every copy of pictured symbols on a plan sheet. Each of the plan's circles is tried against each picture at every turn (and mirrored),
 * scaled by the circle's size, and goes to the picture it fits best when that fit is good. One size per legend: the scale most good fits agree on.
 */
export function findRasterSymbols(syms: RasterSym[], geo: Geo, opt: { skip?: Rect[]; min?: number; kRange?: [number, number] } = {}): RasterHit[][] {
  const min = opt.min ?? 0.72, [kLo, kHi] = opt.kRange ?? [0.2, 3];
  const circles = [...geo.circles, ...polyCircles(geo.segs)], out: RasterHit[][] = syms.map(() => []);
  const samples = syms.map((rs) => { const st = Math.max(1, Math.floor(rs.edges.length / 60)); return rs.edges.filter((_, i) => i % st === 0); });
  const seen = new Set<string>(), all: { sym: number; hit: RasterHit }[] = [];
  for (const cc of circles) {
    if (opt.skip?.some((s) => cc.x >= s.x && cc.x <= s.x + s.w && cc.y >= s.y && cc.y <= s.y + s.h)) continue;
    const key = `${Math.round(cc.x * 2)},${Math.round(cc.y * 2)}`; if (seen.has(key)) continue; seen.add(key);
    const ks = syms.map((rs) => cc.r / rs.ring.r);
    if (!ks.some((k) => k >= kLo && k <= kHi)) continue;
    const R = Math.max(...syms.map((rs, i) => reachOf(rs) * ks[i]!)) * 1.2 + 0.5, plan = localPts(geo, circles, cc, R), near = hashOf(plan, 1);
    let best: { sym: number; hit: RasterHit } | null = null;
    syms.forEach((rs, i) => {
      const k = ks[i]!; if (k < kLo || k > kHi) return;
      let top: RasterHit | null = null;
      for (const mir of [1, -1]) for (let d = 0; d < 360; d += 15) {
        const ang = (d * Math.PI) / 180, s = scoreAt(rs, cc, k, ang, mir, near, plan, inkHash(rs), samples[i]!), sc = Math.min(s.a, s.b, s.nr);
        if (!top || sc > top.score) top = { x: cc.x, y: cc.y, score: sc, k, ang };
      }
      // more ink wins a tie: a double duplex over the duplex inside it
      if (top && top.score >= min - 0.1 && (!best || top.score > best.hit.score + 0.02 || (top.score > best.hit.score - 0.02 && rs.edges.length > syms[best.sym]!.edges.length))) best = { sym: i, hit: top };
    });
    if (best) all.push(best);
  }
  // one size per legend: keep the fits near the scale most good fits share
  const good = all.filter((h) => h.hit.score >= min);
  if (!good.length) return out;
  const bins = new Map<number, number>();
  for (const h of good) { const b = Math.round(Math.log(h.hit.k) / 0.05); bins.set(b, (bins.get(b) ?? 0) + 1); }
  const mode = [...bins.entries()].sort((a, b) => b[1] - a[1])[0]![0] * 0.05;
  for (const h of good) if (Math.abs(Math.log(h.hit.k) - mode) < 0.12) out[h.sym]!.push(h.hit);
  return out;
}

/** Points inside the plan's small filled shapes near a spot (the dark half of a GFCI circle), on a grid of the given gap. */
function fillPts(geo: Geo, c: Pt, R: number, gap: number): Pt[] {
  const out: Pt[] = [];
  for (const q of geo.fills ?? []) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const v of q) { if (v.x < x0) x0 = v.x; if (v.x > x1) x1 = v.x; if (v.y < y0) y0 = v.y; if (v.y > y1) y1 = v.y; }
    if (x1 < c.x - R || x0 > c.x + R || y1 < c.y - R || y0 > c.y + R) continue;
    for (let y = y0 + gap / 2; y < y1; y += gap) for (let x = x0 + gap / 2; x < x1; x += gap) {
      if ((x - c.x) ** 2 + (y - c.y) ** 2 > R * R) continue;
      let inside = false;
      for (let i = 0, j = q.length - 1; i < q.length; j = i++) { const a = q[i]!, b = q[j]!; if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside; }
      if (inside) out.push({ x, y });
    }
  }
  return out;
}

/** A symbol's look around its circle, rotation free: which of 7 rings by 32 sectors hold any line (radii in units of the circle's). */
let RINGS = [0, 0.35, 0.7, 0.88, 1.12];
const SECT = 32;
export const setRings = (r: number[]) => { RINGS = r; };
export type Polar = Uint8Array;
export function polarOf(pts: Pt[], c: Pt, r: number, filled: Pt[] = []): Polar {
  const n = (RINGS.length - 1) * SECT, d = new Uint8Array(2 * n);
  for (const [off, set] of [[0, pts], [n, filled]] as [number, Pt[]][]) for (const p of set) {
    const dx = p.x - c.x, dy = p.y - c.y, q = Math.hypot(dx, dy) / r;
    if (q >= RINGS[RINGS.length - 1]!) continue;
    let ri = 0; while (q >= RINGS[ri + 1]!) ri++;
    const si = Math.floor(((Math.atan2(dy, dx) + Math.PI) / (2 * Math.PI)) * SECT) % SECT;
    d[off + ri * SECT + si] = 1;
  }
  return d;
}
/** How unlike two looks are (0 same, 1 nothing shared) at the best turn and mirror, and that turn (sectors) and mirror. */
export function polarDist(a: Polar, b: Polar): { d: number; shift: number; mir: number } {
  const nr = (2 * (RINGS.length - 1));
  let best = { d: 1, shift: 0, mir: 1 };
  for (const mir of [1, -1]) for (let sh = 0; sh < SECT; sh++) {
    let inter = 0, uni = 0;
    for (let ri = 0; ri < nr; ri++) for (let s = 0; s < SECT; s++) {
      const sb = mir === 1 ? (s + sh) % SECT : (SECT - 1 - s + sh) % SECT;
      const x = a[ri * SECT + s]!, y = b[ri * SECT + sb]!;
      if (x || y) { uni++; if (x && y) inter++; }
    }
    const d = uni ? 1 - inter / uni : 0;
    if (d < best.d) best = { d, shift: sh, mir };
  }
  return best;
}

export type SymbolKind = { r: number; at: Pt[]; look: Polar; boxed: boolean; shape: Shape; ways?: number };

/** What is drawn at a ringed symbol, in units of its radius about its centre, the ring itself left out: stroked lines and solid areas inside it, and the lines that leave it (a wall-mounted device's stub to the wall). */
export type Shape = { lines: Pt[]; solid: Pt[]; outer: Pt[] };
const SHAPE_R = 1.08, OUT_R = 1.9, DT_N = 48;
function unitPts(pts: Pt[], c: Pt, r: number, band: number, lo = 0, hi = SHAPE_R): Pt[] {
  const out: Pt[] = [];
  for (const p of pts) { const x = (p.x - c.x) / r, y = (p.y - c.y) / r, d = Math.hypot(x, y); if (d <= hi && d >= lo && Math.abs(d - 1) > band) out.push({ x, y }); }
  return out;
}
/** Distance (in radii) from each cell of a grid over the disc of radius e to the nearest point; brute force, the sets are small. */
function distGrid(pts: Pt[], e: number): Float32Array {
  const g = new Float32Array(DT_N * DT_N), h = (2 * e) / DT_N;
  for (let j = 0; j < DT_N; j++) for (let i = 0; i < DT_N; i++) {
    const x = -e + (i + 0.5) * h, y = -e + (j + 0.5) * h; let m = 99;
    for (const p of pts) { const d = (p.x - x) ** 2 + (p.y - y) ** 2; if (d < m) m = d; }
    g[j * DT_N + i] = Math.sqrt(m);
  }
  return g;
}
const gridAt = (g: Float32Array, e: number, x: number, y: number) => { const h = (2 * e) / DT_N, i = Math.min(DT_N - 1, Math.max(0, Math.floor((x + e) / h))), j = Math.min(DT_N - 1, Math.max(0, Math.floor((y + e) / h))); return g[j * DT_N + i]!; };
const dtCache = new WeakMap<Pt[], Float32Array>();
const dtOf = (pts: Pt[], e: number) => { let g = dtCache.get(pts); if (!g) { g = distGrid(pts.length ? pts : [{ x: 99, y: 99 }], e); dtCache.set(pts, g); } return g; };
const thin = (pts: Pt[], cs = 0.04) => { const seen = new Set<string>(); return pts.filter((p) => { const k = `${Math.round(p.x / cs)},${Math.round(p.y / cs)}`; if (seen.has(k)) return false; seen.add(k); return true; }); };
/** How unlike two shapes are, in radii (0 same): the mean distance from each one's ink to the other's, both ways, at the best turn and mirror; solid areas and lines leaving the ring count apart from lines inside. */
export function shapeDist(a: Shape, b: Shape): { d: number; ang: number; mir: number } {
  const cap = 0.5, chans: { a: Pt[]; b: Pt[]; ga: Float32Array; gb: Float32Array; e: number; w: number; min: number }[] = [
    { a: thin(a.lines), b: thin(b.lines), ga: dtOf(a.lines, SHAPE_R), gb: dtOf(b.lines, SHAPE_R), e: SHAPE_R, w: 1, min: 1 },
    { a: thin(a.solid, 0.08), b: thin(b.solid, 0.08), ga: dtOf(a.solid, SHAPE_R), gb: dtOf(b.solid, SHAPE_R), e: SHAPE_R, w: 1, min: 5 },
    { a: thin(a.outer, 0.06), b: thin(b.outer, 0.06), ga: dtOf(a.outer, OUT_R), gb: dtOf(b.outer, OUT_R), e: OUT_R, w: 0.5, min: 4 },
  ];
  const mean = (pts: Pt[], g: Float32Array, e: number, f: (p: Pt) => Pt) => pts.reduce((t, p) => { const q = f(p); return t + Math.min(cap, gridAt(g, e, q.x, q.y)); }, 0) / pts.length;
  let best = { d: 9, ang: 0, mir: 1 };
  for (const mir of [1, -1]) for (let k = 0; k < 72; k++) {
    const t = (k * Math.PI) / 36, c = Math.cos(t), s = Math.sin(t);
    const fwd = (p: Pt) => ({ x: c * p.x * mir - s * p.y, y: s * p.x * mir + c * p.y });
    const back = (p: Pt) => { const x = c * p.x + s * p.y, y = -s * p.x + c * p.y; return { x: x * mir, y }; };
    let d = 0;
    for (const ch of chans) {
      const ha = ch.a.length >= ch.min, hb = ch.b.length >= ch.min;
      if (ha !== hb) d += cap * ch.w; else if (ha) d += Math.max(mean(ch.a, ch.gb, ch.e, fwd), mean(ch.b, ch.ga, ch.e, back)) * ch.w;
    }
    if (d < best.d) best = { d, ang: t, mir };
  }
  return best;
}
/** The lines that leave a ring: parts of segments that also reach well inside it, so walls and wires passing by are left out. */
function outerPts(geo: Geo, c: Pt, r: number, gap: number): Pt[] {
  const out: Pt[] = [], R = OUT_R * r;
  for (const s of segsNear(geo.segs)(c.x, c.y, R)) {
    const dx = s[2] - s[0], dy = s[3] - s[1], L2 = dx * dx + dy * dy || 1, u = Math.max(0, Math.min(1, ((c.x - s[0]) * dx + (c.y - s[1]) * dy) / L2));
    if (Math.hypot(s[0] + u * dx - c.x, s[1] + u * dy - c.y) > 0.75 * r) continue;
    const n = Math.max(1, Math.ceil(Math.sqrt(L2) / gap));
    for (let k = 0; k <= n; k++) { const x = s[0] + (dx * k) / n, y = s[1] + (dy * k) / n, d = Math.hypot(x - c.x, y - c.y); if (d > r && d <= R) out.push({ x, y }); }
  }
  return out;
}
/**
 * How many ways the straight lines drawn across a ring run: 0 none, 1 all one way (a duplex's two bars), 2 crossing ways (a grid).
 * Chords only: lines that run most of the way across, so the ring's own sides, a wire ending at its edge or centre and a line passing behind are left out.
 */
export function crossWays(geo: Geo, c: Pt, r: number): number {
  const angs: number[] = [];
  for (const s of segsNear(geo.segs)(c.x, c.y, r)) {
    const dx = s[2] - s[0], dy = s[3] - s[1], L = Math.hypot(dx, dy); if (L < 0.5 * r) continue;
    const ux = dx / L, uy = dy / L, t = (c.x - s[0]) * ux + (c.y - s[1]) * uy, h = Math.hypot(s[0] + ux * t - c.x, s[1] + uy * t - c.y), R = 0.95 * r;
    if (h >= R) continue;
    const half = Math.sqrt(R * R - h * h), inside = Math.min(L, t + half) - Math.max(0, t - half);
    if (inside < 1.5 * r) continue;
    // a symbol's own bar stops at the ring; a wall or cabinet line drawn behind runs on past it both ways
    const atRing = (x: number, y: number) => Math.abs(Math.hypot(x - c.x, y - c.y) - r) < 0.12 * r;
    if (!atRing(s[0], s[1]) && !atRing(s[2], s[3])) continue;
    angs.push(((Math.atan2(dy, dx) % Math.PI) + Math.PI) % Math.PI);
  }
  if (!angs.length) return 0;
  const apart = (a: number, b: number) => { const d = Math.abs(a - b) % Math.PI; return Math.min(d, Math.PI - d); };
  return angs.some((a) => angs.some((b) => apart(a, b) > Math.PI / 3)) ? 2 : 1;
}
/** Whether a box is drawn round the circle: four sides, square to each other, each spanning the circle (walls and wires do not close all four). */
export function boxedAt(geo: Geo, c: Pt, r: number): boolean {
  const sides: { ang: number; d: number }[] = [];
  for (const s of segsNear(geo.segs)(c.x, c.y, 2.4 * r)) {
    const L = Math.hypot(s[2] - s[0], s[3] - s[1]); if (L < 1.6 * r) continue;
    const ux = (s[2] - s[0]) / L, uy = (s[3] - s[1]) / L, t = (c.x - s[0]) * ux + (c.y - s[1]) * uy, fx = s[0] + ux * t, fy = s[1] + uy * t, d = Math.hypot(c.x - fx, c.y - fy);
    if (d < 1.05 * r || d > 2.3 * r || t < 0.8 * r || t > L - 0.8 * r) continue;
    sides.push({ ang: Math.atan2(fy - c.y, fx - c.x), d });
  }
  const near = (a: number, b: number) => { const x = Math.abs(((a - b) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI); return x < 0.14; };
  return sides.some((s0) => [1, 2, 3].every((q) => sides.some((s1) => near(s1.ang, s0.ang + (q * Math.PI) / 2) && Math.abs(s1.d - s0.d) < 0.6 * s0.d)));
}
/**
 * The plan's circled symbols sorted into kinds by their look (CAD blocks repeat exactly, so copies of one symbol share a look whatever their turn).
 * Each kind lists where its copies are. Kinds are biggest first.
 */
export function circleKinds(geo: Geo, opt: { skip?: Rect[]; rRange?: [number, number]; maxDist?: number } = {}): SymbolKind[] {
  const [rLo, rHi] = opt.rRange ?? [1, 30], maxD = opt.maxDist ?? 0.3;
  const circles = [...geo.circles, ...polyCircles(geo.segs)], seen = new Set<string>();
  const kinds: (SymbolKind & { n: number })[] = [];
  for (const cc of circles) {
    if (cc.r < rLo || cc.r > rHi) continue;
    if (opt.skip?.some((s) => cc.x >= s.x && cc.x <= s.x + s.w && cc.y >= s.y && cc.y <= s.y + s.h)) continue;
    const key = `${Math.round(cc.x * 2)},${Math.round(cc.y * 2)}`; if (seen.has(key)) continue; seen.add(key);
    const R = RINGS[RINGS.length - 1]! * cc.r, gap = Math.max(0.08, 0.1 * cc.r), around = localPts(geo, circles, cc, R, gap);
    const solidPts = fillPts(geo, cc, R, gap), look = polarOf(around, cc, cc.r, solidPts), boxed = boxedAt(geo, cc, cc.r), ways = crossWays(geo, cc, cc.r);
    let home: (SymbolKind & { n: number }) | null = null, hd = maxD;
    for (const k of kinds) {
      if (Math.abs(k.r - cc.r) > 0.08 * k.r + 0.1 || k.boxed !== boxed || k.ways !== ways) continue;
      const d = polarDist(look, k.look).d;
      if (d < hd) { hd = d; home = k; }
    }
    if (home) { home.at.push({ x: cc.x, y: cc.y }); home.n++; }
    else { const band = Math.max(0.06, 0.15 / cc.r + 0.04); kinds.push({ r: cc.r, at: [{ x: cc.x, y: cc.y }], look, boxed, ways, n: 1, shape: { lines: unitPts(around, cc, cc.r, band), solid: unitPts(solidPts, cc, cc.r, band), outer: unitPts(outerPts(geo, cc, cc.r, gap), cc, cc.r, band, 1, OUT_R) } }); }
  }
  return kinds.sort((a, b) => b.n - a.n).map(({ r, at, look, boxed, shape, ways }) => ({ r, at, look, boxed, shape, ways }));
}

/** The ink joined to the seed points through touching ink (letters standing apart from the drawing are left out). */
function joined(ink: Pt[], seed: (p: Pt) => boolean, link = 0.6): Pt[] {
  const h = new Map<number, number[]>(), key = (i: number, j: number) => i * 100003 + j, cs = link;
  ink.forEach((p, n) => { const k = key(Math.floor(p.x / cs), Math.floor(p.y / cs)); const a = h.get(k); if (a) a.push(n); else h.set(k, [n]); });
  const got = new Uint8Array(ink.length), st: number[] = [];
  ink.forEach((p, n) => { if (seed(p)) { got[n] = 1; st.push(n); } });
  while (st.length) {
    const p = ink[st.pop()!]!, i0 = Math.floor(p.x / cs), j0 = Math.floor(p.y / cs);
    for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 1; j <= j0 + 1; j++) for (const n of h.get(key(i, j)) ?? []) if (!got[n] && (ink[n]!.x - p.x) ** 2 + (ink[n]!.y - p.y) ** 2 <= link * link) { got[n] = 1; st.push(n); }
  }
  return ink.filter((_, n) => got[n]);
}
/** A pictured legend symbol's look in the same terms as a plan kind: its lines (the ink's edges), its solid areas and whether it is boxed. */
export function rasterLook(rs: RasterSym): { look: Polar; boxed: boolean; shape: Shape } {
  const { ring } = rs, far = rs.stroke * 0.9;
  // solid ink: well inside a dark area, farther from every edge than a stroke is wide
  const eh = hashOf(rs.edges, 1), solid = rs.ink.filter((p) => !eh(p.x, p.y, far));
  const R = RINGS[RINGS.length - 1]! * ring.r;
  // the plan's look leaves the ring itself out, so leave out this ring's stroke too; lines are the stroked ink that is not solid
  const band = rs.stroke * 0.75 + Math.max(0.08, 0.1 * ring.r), sh = hashOf(solid, 1);
  const lines = rs.ink.filter((p) => { const d = Math.hypot(p.x - ring.x, p.y - ring.y); return d <= R && Math.abs(d - ring.r) > band && !sh(p.x, p.y, 0.01); });
  const look = polarOf(lines, ring, ring.r, solid.filter((p) => Math.abs(Math.hypot(p.x - ring.x, p.y - ring.y) - ring.r) > band));
  const sec = new Uint8Array(32);
  for (const p of rs.edges) { const d = Math.hypot(p.x - ring.x, p.y - ring.y); if (d > 1.2 * ring.r + rs.stroke && d < 2.3 * ring.r) sec[Math.floor(((Math.atan2(p.y - ring.y, p.x - ring.x) + Math.PI) / (2 * Math.PI)) * 32) % 32] = 1; }
  const ub = (rs.stroke * 0.75) / ring.r + 0.1;
  return { look, boxed: sec.reduce((a, v) => a + v, 0) >= 30, shape: { lines: unitPts(lines, ring, ring.r, ub), solid: unitPts(solid, ring, ring.r, ub), outer: unitPts(joined(rs.ink, (p) => Math.hypot(p.x - ring.x, p.y - ring.y) <= ring.r + rs.stroke).filter((p) => !sh(p.x, p.y, 0.01)), ring, ring.r, ub, 1, OUT_R) } };
}

/** A legend row read from a picture: its key (the caller's row number), look and ring size. */
export type LegendPic = { key: number; shape: Shape; boxed: boolean; r: number };
export type KindName = { kind: SymbolKind; key: number; d: number; alts: number[] };
/**
 * Names the plan's symbol kinds from a legend drawn as a picture. Each kind takes the legend row it looks most like; among rows that look
 * about as alike (variants of one device that differ only in letters or a mark), the one listed first wins, as legends
 * go from the plain device to its variants. The plans are drawn at their own scale,
 * so the scale is read off the kinds that match best, and a kind whose size is off from its row's at that scale (a grid bubble, a fixture)
 * is left unnamed. Returns the named kinds, most copies first.
 */
export function nameKinds(kinds: SymbolKind[], legs: LegendPic[], opt: { maxD?: number; tie?: number } = {}): KindName[] {
  const maxD = opt.maxD ?? 0.32, tie = opt.tie ?? 0.05;
  if (!legs.length) return [];
  const tries = kinds.map((k) => {
    const ds = legs.map((l) => ({ l, d: shapeDist(k.shape, l.shape).d + (l.boxed !== k.boxed ? 0.3 : 0) })).sort((a, b) => a.d - b.d);
    const near = ds.filter((x) => x.d <= ds[0]!.d + tie).sort((a, b) => a.l.key - b.l.key);
    const next = ds.find((x) => x.l.key !== near[0]!.l.key);
    // a looser match still names a kind when nothing else in the legend comes close to it
    const ok = ds[0]!.d <= maxD || (ds[0]!.d <= maxD * 1.4 && (!next || next.d >= ds[0]!.d + 0.1));
    return { k, best: near[0]!, ok, alts: ds.filter((x) => x.l !== near[0]!.l).slice(0, 2).map((x) => x.l.key) };
  });
  // the plans' scale against the legend: the size ratio most copies agree on, among good matches
  const votes: { q: number; w: number }[] = [];
  for (const t of tries) if (t.best.d <= maxD * 0.7) votes.push({ q: Math.log(t.k.r / t.best.l.r), w: t.k.at.length });
  if (!votes.length) return [];
  votes.sort((a, b) => a.q - b.q);
  let acc = 0; const tot = votes.reduce((a, v) => a + v.w, 0), q = votes.find((v) => (acc += v.w) >= tot / 2)!.q;
  return tries.filter((t) => t.ok && Math.abs(Math.log(t.k.r / t.best.l.r) - q) <= 0.25)
    .map((t) => ({ kind: t.k, key: t.best.l.key, d: t.best.d, alts: t.alts }))
    .sort((a, b) => b.kind.at.length - a.kind.at.length);
}

/** The pictured symbol of each legend row whose picture has a ring, ready to name plan kinds by; a legend with fewer than `min` is not a picture legend. */
export function legendPics(g: Gray, cells: Rect[], texts: TBox[], min = 3): LegendPic[] {
  const rc = rasterCells(g, cells, texts), out: LegendPic[] = [];
  rc.forEach((c, key) => {
    if (!c) return;
    const rs = rasterSymbol(g, c, texts); if (!rs) return;
    const lk = rasterLook(rs);
    if (lk.shape.lines.length + lk.shape.solid.length + lk.shape.outer.length < 6) return;
    out.push({ key, shape: lk.shape, boxed: lk.boxed, r: rs.ring.r });
  });
  return out.length >= min ? out : [];
}

/** Words in a legend description that a single letter drawn inside a ring stands for. */
const LETTER_WORDS: Record<string, RegExp> = { J: /\bjunction\b|\bj-?box\b/i, T: /\bthermostat\b/i };
/**
 * Kinds whose copies mostly have one letter written inside the ring (J, T): a legend drawn as a picture can't be matched by look
 * for these (the letter is text on the plan but part of the picture in the legend), but the letter names them.
 * Returns each such kind with the legend row its letter stands for; kinds with no such row are left out.
 */
export function letterKinds(kinds: SymbolKind[], boxesOf: (k: SymbolKind) => TBox[], descs: { key: number; desc: string }[]): { kind: SymbolKind; key: number; letter: string }[] {
  const out: { kind: SymbolKind; key: number; letter: string }[] = [];
  // the plan's usual device size, by copies: a grid bubble (a column line's letter in a big circle) is far bigger
  const rs = kinds.flatMap((k) => k.at.map(() => k.r)).sort((a, b) => a - b), usual = rs[Math.floor(rs.length / 2)] ?? 0;
  for (const k of kinds) {
    if (usual && k.r > 2.2 * usual) continue;
    const bs = boxesOf(k), tally = new Map<string, number>();
    for (const a of k.at) {
      const b = bs.find((t) => /^[A-Z]$/.test(t.str.trim()) && t.h < 2.6 * k.r && Math.hypot(t.x + t.w / 2 - a.x, t.y + t.h / 2 - a.y) < 0.7 * k.r);
      if (b) tally.set(b.str.trim(), (tally.get(b.str.trim()) ?? 0) + 1);
    }
    const [letter, n] = [...tally].sort((x, y) => y[1] - x[1])[0] ?? ["", 0];
    if (!letter || n < 0.6 * k.at.length || !LETTER_WORDS[letter]) continue;
    const row = descs.find((d) => LETTER_WORDS[letter]!.test(d.desc));
    if (row) out.push({ kind: k, key: row.key, letter });
  }
  return out;
}
