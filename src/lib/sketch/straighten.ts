import type { Pt } from "./model";
/** Pixels as gray, 0 black to 255 white. */
export type Gray = { w: number; h: number; g: Uint8Array };
export type Rgba = { w: number; h: number; data: Uint8ClampedArray };

export const toGray = (r: Rgba): Gray => { const g = new Uint8Array(r.w * r.h); for (let i = 0, k = 0; i < g.length; i++, k += 4) g[i] = (r.data[k]! * 77 + r.data[k + 1]! * 151 + r.data[k + 2]! * 28) >> 8; return { w: r.w, h: r.h, g }; };

/** Shrink by averaging. */
export function shrink(s: Gray, long: number): Gray {
  const k = Math.min(1, long / Math.max(s.w, s.h)); if (k === 1) return s; const w = Math.max(1, Math.round(s.w * k)), h = Math.max(1, Math.round(s.h * k)), g = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) { const y0 = Math.floor((y * s.h) / h), y1 = Math.max(y0 + 1, Math.floor(((y + 1) * s.h) / h)); for (let x = 0; x < w; x++) { const x0 = Math.floor((x * s.w) / w), x1 = Math.max(x0 + 1, Math.floor(((x + 1) * s.w) / w)); let t = 0; for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) t += s.g[j * s.w + i]!; g[y * w + x] = t / ((y1 - y0) * (x1 - x0)); } }
  return { w, h, g };
}

export type Quad = [Pt, Pt, Pt, Pt]; // top left, top right, bottom right, bottom left
export const fullQuad = (w: number, h: number): Quad => [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];

/** The four corners of a sheet of paper lying on something darker. `found` is false (whole picture) when no clear sheet stands out. */
export function findPaper(src: Gray): { quad: Quad; found: boolean } {
  const s = shrink(src, 420), { w, h } = s, no = { quad: fullQuad(src.w, src.h), found: false };
  // a max filter first, so pencil lines don't split the sheet
  const b = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let m = 0; for (let j = Math.max(0, y - 2); j <= Math.min(h - 1, y + 2); j++) for (let i = Math.max(0, x - 2); i <= Math.min(w - 1, x + 2); i++) { const v = s.g[j * w + i]!; if (v > m) m = v; } b[y * w + x] = m; }
  const hist = new Array<number>(256).fill(0); for (const v of b) hist[v]!++; let sum = 0; hist.forEach((c, i) => (sum += c * i)); let wB = 0, sB = 0, best = 0, thr = 128; const N = w * h;
  for (let t = 0; t < 256; t++) { wB += hist[t]!; if (!wB || wB === N) continue; sB += t * hist[t]!; const mB = sB / wB, mF = (sum - sB) / (N - wB), v = wB * (N - wB) * (mB - mF) ** 2; if (v > best) { best = v; thr = t; } }
  let mb = 0, mf = 0, nb = 0, nf = 0; for (const v of b) if (v > thr) { mf += v; nf++; } else { mb += v; nb++; } if (!nb || !nf || mf / nf - mb / nb < 30) return no;
  const seen = new Uint8Array(N), q = new Int32Array(N); let big: number[] = [];
  for (let i = 0; i < N; i++) if (!seen[i] && b[i]! > thr) { let a = 0, e = 0; q[e++] = i; seen[i] = 1; while (a < e) { const c = q[a++]!, x = c % w; for (const n of [x > 0 ? c - 1 : -1, x < w - 1 ? c + 1 : -1, c - w, c + w]) if (n >= 0 && n < N && !seen[n] && b[n]! > thr) { seen[n] = 1; q[e++] = n; } } if (e > big.length) big = Array.from(q.subarray(0, e)); }
  if (big.length < N * 0.2 || big.length > N * 0.97) return no;
  // start at the extreme corners, then fit a line to each side and cross neighbors: a torn or shadowed corner doesn't drag the sheet
  const P = big.map((i) => ({ x: i % w, y: Math.floor(i / w) })), ext = (f: (p: Pt) => number) => P.reduce((m, p) => (f(p) > f(m) ? p : m)), c: Pt[] = [ext((p) => -p.x - p.y), ext((p) => p.x - p.y), ext((p) => p.x + p.y), ext((p) => p.y - p.x)];
  const quadArea = (k: Pt[]) => Math.abs(k.reduce((t, p, i) => t + p.x * k[(i + 1) % 4]!.y - k[(i + 1) % 4]!.x * p.y, 0)) / 2; const A = quadArea(c); if (A < N * 0.2 || big.length / A < 0.88 || big.length / A > 1.12) return no;
  // (points are pulled in by the two pixels the max filter added)
  const on = new Uint8Array(N); for (const i of big) on[i] = 1;
  const side = c.map((p, i) => { const r = c[(i + 1) % 4]!, L = Math.hypot(r.x - p.x, r.y - p.y), u = { x: (r.x - p.x) / L, y: (r.y - p.y) / L }, n = { x: u.y, y: -u.x }, pts: Pt[] = []; for (let t = 0.12; t <= 0.88; t += 0.02) { for (let d = 12; d > -12; d--) { const x = Math.round(p.x + u.x * L * t + n.x * d), y = Math.round(p.y + u.y * L * t + n.y * d); if (x >= 0 && y >= 0 && x < w && y < h && on[y * w + x]) { pts.push({ x: x + 0.5 - n.x * 1.5, y: y + 0.5 - n.y * 1.5 }); break; } } }
    if (pts.length < 8) return { p, u }; let keep = pts, m = p, v = u; for (let k = 0; k < 3; k++) { const mx = keep.reduce((t, z) => t + z.x, 0) / keep.length, my = keep.reduce((t, z) => t + z.y, 0) / keep.length; let sxx = 0, sxy = 0, syy = 0; for (const z of keep) { sxx += (z.x - mx) ** 2; sxy += (z.x - mx) * (z.y - my); syy += (z.y - my) ** 2; } const a = 0.5 * Math.atan2(2 * sxy, sxx - syy); m = { x: mx, y: my }; v = { x: Math.cos(a), y: Math.sin(a) }; const e = keep.map((z) => Math.abs((z.x - mx) * v.y - (z.y - my) * v.x)), lim = Math.max(0.7, 2 * [...e].sort((q1, q2) => q1 - q2)[Math.floor(e.length / 2)]!); const nx = keep.filter((_, i2) => e[i2]! <= lim); if (nx.length < 6) break; keep = nx; } return { p: m, u: v }; });
  const k = src.w / w, quad = c.map((p, i) => { const a = side[(i + 3) % 4]!, d = side[i]!, den = a.u.x * d.u.y - a.u.y * d.u.x; if (Math.abs(den) < 0.2) return p; const t = ((d.p.x - a.p.x) * d.u.y - (d.p.y - a.p.y) * d.u.x) / den, z = { x: a.p.x + a.u.x * t, y: a.p.y + a.u.y * t }; return Math.hypot(z.x - p.x, z.y - p.y) < 40 ? z : p; }).map((p) => ({ x: Math.max(0, Math.min(src.w, p.x * k)), y: Math.max(0, Math.min(src.h, p.y * k)) })) as Quad;
  return { quad, found: true };
}

/** The 3x3 map taking the unit square's corners (tl, tr, br, bl) to the quad. */
export function homography(q: Quad): number[] {
  const [a, b, c, d] = q, dx1 = b.x - c.x, dx2 = d.x - c.x, dx3 = a.x - b.x + c.x - d.x, dy1 = b.y - c.y, dy2 = d.y - c.y, dy3 = a.y - b.y + c.y - d.y, den = dx1 * dy2 - dx2 * dy1 || 1e-9, g = (dx3 * dy2 - dx2 * dy3) / den, h = (dx1 * dy3 - dx3 * dy1) / den;
  return [b.x - a.x + g * b.x, d.x - a.x + h * d.x, a.x, b.y - a.y + g * b.y, d.y - a.y + h * d.y, a.y, g, h, 1];
}

/** How wide the sheet is for its height, allowing for the camera's angle; falls back to the average of opposite sides. */
export function quadAspect(q: Quad): number { const d = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y); return (d(q[0], q[1]) + d(q[3], q[2])) / Math.max(1, d(q[0], q[3]) + d(q[1], q[2])); }

export function warpQuad(src: Rgba, q: Quad, w: number, h: number): Rgba {
  const H = homography(q), out = new Uint8ClampedArray(w * h * 4), { data, w: W, h: Ht } = src;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = (x + 0.5) / w, v = (y + 0.5) / h, z = H[6]! * u + H[7]! * v + 1, sx = (H[0]! * u + H[1]! * v + H[2]!) / z - 0.5, sy = (H[3]! * u + H[4]! * v + H[5]!) / z - 0.5, x0 = Math.max(0, Math.min(W - 1, Math.floor(sx))), y0 = Math.max(0, Math.min(Ht - 1, Math.floor(sy))), x1 = Math.min(W - 1, x0 + 1), y1 = Math.min(Ht - 1, y0 + 1), fx = Math.max(0, Math.min(1, sx - x0)), fy = Math.max(0, Math.min(1, sy - y0)), o = (y * w + x) * 4;
    for (let c = 0; c < 3; c++) out[o + c] = (data[(y0 * W + x0) * 4 + c]! * (1 - fx) + data[(y0 * W + x1) * 4 + c]! * fx) * (1 - fy) + (data[(y1 * W + x0) * 4 + c]! * (1 - fx) + data[(y1 * W + x1) * 4 + c]! * fx) * fy;
    out[o + 3] = 255;
  }
  return { w, h, data: out };
}

/** Flatten the light and deepen the pencil: paper goes white, ink goes dark, shadows go away. */
export function cleanUp(s: Gray): Gray {
  const { w, h, g } = s, r = Math.max(8, Math.round(Math.max(w, h) / 28)), I = integral(s), out = new Uint8Array(g.length);
  const con = new Uint16Array(256), dif = new Uint8Array(g.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, m = mean(I, w, h, x, y, r), d = Math.max(0, Math.min(255, ((m - g[i]!) * 200) / Math.max(60, m))); dif[i] = d; con[Math.floor(d)] = Math.min(65535, con[Math.floor(d)]! + 1); }
  // full black is where the darkest strokes are
  let n = 0, top = 60; const want = Math.max(30, g.length * 0.004); for (let v = 255; v > 0; v--) { n += con[v]!; if (n >= want) { top = Math.max(18, v); break; } }
  for (let i = 0; i < g.length; i++) { const t = Math.max(0, (dif[i]! / top - 0.22) / 0.5); out[i] = 255 - 235 * Math.min(1, t); }
  return { w, h, g: out };
}
export function integral(s: Gray): Float64Array { const { w, h, g } = s, I = new Float64Array((w + 1) * (h + 1)); for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += g[y * w + x]!; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1]! + row; } } return I; }
export const mean = (I: Float64Array, w: number, h: number, x: number, y: number, r: number) => { const x0 = Math.max(0, x - r), y0 = Math.max(0, y - r), x1 = Math.min(w, x + r + 1), y1 = Math.min(h, y + r + 1), W = w + 1; return (I[y1 * W + x1]! - I[y0 * W + x1]! - I[y1 * W + x0]! + I[y0 * W + x0]!) / ((x1 - x0) * (y1 - y0)); };
