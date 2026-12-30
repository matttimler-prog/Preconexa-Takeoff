/** Lines somebody drew, turned into strut: upright ones become posts, level ones become rails, and big boxes become the gear they hold. Inches, y up. */
import type { Pt } from "./measure";
import { bounds, meets, newId, seat, type Build, type Gear, type Post, type Rail } from "./strutbuild";

export type Stroke = { pts: Pt[]; closed?: boolean; name?: string };
export type Drawn = { build: Build; posts: number; rails: number; boxes: number; skipped: number };
type Seg = { a: Pt; b: Pt };
const len = (s: Seg) => Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y), r = (v: number, to: number) => Math.round(v / to) * to;

/** A pen line becomes the few straight pieces it was meant to be. */
export function straighten(pts: Pt[], tol: number): Pt[] {
  if (pts.length < 3) return pts; const a = pts[0]!, b = pts[pts.length - 1]!, L = Math.hypot(b.x - a.x, b.y - a.y); let far = 0, at = 0;
  for (let i = 1; i < pts.length - 1; i++) { const p = pts[i]!, d = L < 1e-9 ? Math.hypot(p.x - a.x, p.y - a.y) : Math.abs((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) / L; if (d > far) { far = d; at = i; } }
  return far <= tol ? [a, b] : [...straighten(pts.slice(0, at + 1), tol).slice(0, -1), ...straighten(pts.slice(at), tol)];
}
/** Pieces nearly in line that touch or overlap are one piece. Two edges of a strut drawn as a thin box are one too. */
function merge(l: { at: number; lo: number; hi: number }[], side: number, end: number) {
  const out: { at: number; lo: number; hi: number; n: number }[] = [];
  for (const s of [...l].sort((p, q) => q.hi - q.lo - (p.hi - p.lo))) { const m = out.find((o) => Math.abs(o.at - s.at) <= side && s.lo <= o.hi + end && s.hi >= o.lo - end); if (m) { m.at = (m.at * m.n + s.at) / (m.n + 1); m.n++; m.lo = Math.min(m.lo, s.lo); m.hi = Math.max(m.hi, s.hi); } else out.push({ ...s, n: 1 }); }
  return out;
}
export function strutFromDrawing(strokes: Stroke[]): Drawn | null {
  const all = strokes.flatMap((s) => s.pts); if (all.length < 2) return null;
  const span = Math.max(Math.max(...all.map((p) => p.x)) - Math.min(...all.map((p) => p.x)), Math.max(...all.map((p) => p.y)) - Math.min(...all.map((p) => p.y))); if (span < 6) return null;
  const segs: Seg[] = [], boxes: Gear[] = []; let skipped = 0;
  for (const s of strokes) {
    const xs = s.pts.map((p) => p.x), ys = s.pts.map((p) => p.y), w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys), f = s.pts[0]!, z = s.pts[s.pts.length - 1]!, shut = s.closed || (s.pts.length > 3 && Math.hypot(f.x - z.x, f.y - z.y) < 0.12 * (w + h));
    if (shut && Math.min(w, h) <= 3.5) { const cx = (Math.max(...xs) + Math.min(...xs)) / 2, cy = (Math.max(...ys) + Math.min(...ys)) / 2; segs.push(w > h ? { a: { x: cx - w / 2, y: cy }, b: { x: cx + w / 2, y: cy } } : { a: { x: cx, y: cy - h / 2 }, b: { x: cx, y: cy + h / 2 } }); continue; }
    if (shut && w >= 4 && h >= 4) { const W = Math.max(4, r(w, 1)), H = Math.max(4, r(h, 1)); boxes.push({ id: newId(), name: s.name?.trim().slice(0, 60) || `${W} x ${H} box`, x: Math.min(...xs), y: Math.min(...ys), w: W, h: H, lb: Math.max(8, Math.round((W * H) / 9.6)) }); continue; }
    const q = straighten(s.pts, Math.max(1.5, span * 0.025)); for (let i = 1; i < q.length; i++) segs.push({ a: q[i - 1]!, b: q[i]! });
  }
  const up: { at: number; lo: number; hi: number }[] = [], flat: typeof up = []; let slant = 0;
  for (const s of segs) { if (len(s) < Math.max(3, span * 0.05)) { skipped++; continue; } const dx = Math.abs(s.b.x - s.a.x), dy = Math.abs(s.b.y - s.a.y); if (dx < dy * 0.27) up.push({ at: (s.a.x + s.b.x) / 2, lo: Math.min(s.a.y, s.b.y), hi: Math.max(s.a.y, s.b.y) }); else if (dy < dx * 0.27) flat.push({ at: (s.a.y + s.b.y) / 2, lo: Math.min(s.a.x, s.b.x), hi: Math.max(s.a.x, s.b.x) }); else slant++; }
  const U = merge(up, 2.5, 3), F = merge(flat, 2.5, 3); if (!U.length && !F.length) return null;
  const x0 = Math.min(...U.map((u) => u.at), ...F.map((f) => f.lo)), low = Math.min(...(U.length ? U.map((u) => u.lo) : [...F.map((f) => f.at), ...boxes.map((b) => b.y)]));
  // posts drawn a touch apart at the bottom all stand on the same floor
  const tol = Math.max(2, span * 0.06), posts: Post[] = U.map((u) => { const y = u.lo - low < tol ? 0 : r(u.lo - low, 1); return { id: newId(), x: r(u.at - x0, 1), y, len: Math.max(4, r(u.hi - low, 1) - y) }; });
  let rails: Rail[] = F.map((f) => ({ id: newId(), x: r(f.lo - x0, 0.5), y: Math.max(0.8125, r(f.at - low, 0.5)), len: Math.max(4, r(f.hi - f.lo, 2)) }));
  // a rail that stops just short of a post, or a post just short of a rail, was meant to reach it
  for (const k of rails) for (const p of posts) { if (k.y > p.y + p.len && k.y < p.y + p.len + tol) p.len = r(k.y - p.y + 1, 1); if (k.y < p.y - 0.01 || k.y > p.y + p.len) continue; const a = p.x - k.x, b = p.x - (k.x + k.len); if (a < 1 && a > -tol) { k.x += a - 1; k.len += 1 - a; } else if (b > -1 && b < tol) k.len += b + 1; }
  rails = rails.map((k) => ({ ...k, len: r(k.len, 0.5) }));
  const b: Build = { posts, rails, boxes: boxes.map((g) => ({ ...g, x: r(g.x - x0, 1), y: Math.max(0, r(g.y - low, 1)) })), base: posts.length ? "floor" : "wall", auto: false, single: posts.length === 1, joint: "bolt", braces: slant > 0 && posts.length > 0, clearIn: 120 };
  b.rails = b.rails.map((k) => (b.posts.some((p) => meets(k, p)) ? seat(b, k) : k)); const z = bounds(b); if (!Number.isFinite(z.x1 - z.x0) || z.x1 - z.x0 > 1200 || z.y1 - z.y0 > 1200) return null;
  return { build: b, posts: b.posts.length, rails: b.rails.length, boxes: b.boxes.length, skipped: skipped + (posts.length ? 0 : slant) };
}
