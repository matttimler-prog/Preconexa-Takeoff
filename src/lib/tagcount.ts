import type { Pt } from "./measure";
import type { Raster } from "./rasterfill";
import type { TBox } from "./textboxes";

/**
 * Commercial sheets mark each fixture with its schedule tag (B8, L4E, EX-B1...). Counting those tags from the sheet text
 * is the takeoff, as long as three look-alikes are left out:
 * - lists: a keynote list or a schedule printed on the plan sheet puts the same tags one under another;
 * - keynote bubbles: "L7" inside an oval is keynote 7, not a type L7 fixture;
 * - title-block and note text, which is never an exact tag run.
 */

const up = (s: string) => s.trim().toUpperCase();
/** "A-H", "OC2-E", "DM1-J": a type tag with a switching-zone letter after the dash. Circuits ("L1-19") have digits there and never match. */
const ZONE = /^(.+?)-(?:[A-Z]{1,2})$/;
/** The tag a text run stands for: itself when wanted, else the tag before a zone suffix when that is wanted. */
export const tagOf = (str: string, want: Set<string>): string | undefined => {
  const k = up(str); if (want.has(k)) return k;
  const m = ZONE.exec(k); return m && want.has(m[1]!) ? m[1] : undefined;
};

/** Indexes of tag runs that stand in a vertical list (4 or more tags lined up on the left edge, evenly stacked): a list, not the plan. */
export function listedTagRuns(boxes: TBox[], isTag: (s: string) => boolean): Set<number> {
  const idx = boxes.map((b, i) => ({ b, i })).filter((o) => isTag(up(o.b.str)));
  const out = new Set<number>();
  for (const o of idx) {
    if (out.has(o.i)) continue;
    const col = idx.filter((p) => Math.abs(p.b.x - o.b.x) <= 2.5).sort((p, q) => p.b.y - q.b.y);
    // split into runs whose gaps stay under 4 text heights
    let run: typeof col = [];
    const flush = () => { if (run.length >= 4) for (const r of run) out.add(r.i); run = []; };
    for (const p of col) {
      const last = run[run.length - 1];
      if (last && p.b.y - last.b.y > Math.max(4 * last.b.h, 40)) flush();
      run.push(p);
    }
    flush();
  }
  return out;
}

/** Ink test on an RGBA raster: luminance under the cut counts as ink (black lines and coloured markups alike). */
const inkAt = (r: Raster, x: number, y: number) => {
  const xi = Math.round(x), yi = Math.round(y);
  if (xi < 0 || yi < 0 || xi >= r.w || yi >= r.h) return false;
  const j = (yi * r.w + xi) * 4, d = r.data;
  return 0.299 * d[j]! + 0.587 * d[j + 1]! + 0.114 * d[j + 2]! < 140;
};

/** Share of ink in a thin band (0.35 text heights) around the run's own box. Keynote ovals sit near 0.2; a tag inside a filled fixture block or hatch is far higher. */
export function ringInk(r: Raster, b: TBox, s: number): number {
  const x0 = b.x * s, y0 = b.y * s, x1 = (b.x + b.w) * s, y1 = (b.y + b.h) * s, m = 0.35 * b.h * s;
  let n = 0, k = 0;
  for (let y = y0 - m; y <= y1 + m; y++) for (let x = x0 - m; x <= x1 + m; x++) {
    if (x >= x0 && x <= x1 && y >= y0 && y <= y1) continue;
    n++; if (inkAt(r, x, y)) k++;
  }
  return n ? k / n : 0;
}

/**
 * Whether a text run sits inside a closed bubble (oval, circle or box) drawn tight around it, the way keynotes are marked.
 * Casts 8 rays from the run's edge outward: left, right, up and down must all meet ink soon, and with left and right about
 * as far as each other; at least 3 of the 4 diagonals must meet ink too (a tight oval can graze the text corners).
 * A run whose surroundings are mostly ink is inside a filled fixture block, not a bubble.
 * s = raster pixels per page unit.
 */
export function inBubble(r: Raster, b: TBox, s: number): boolean {
  const cx = (b.x + b.w / 2) * s, cy = (b.y + b.h / 2) * s, hw = (b.w / 2) * s, hh = (b.h / 2) * s, H = b.h * s;
  const dirs: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
  const dist: number[] = [];
  for (const [dx, dy] of dirs) {
    const n = Math.hypot(dx, dy), ux = dx / n, uy = dy / n;
    // start just past the text's own box along this ray
    const t0 = Math.min(dx ? hw / Math.abs(ux) : Infinity, dy ? hh / Math.abs(uy) : Infinity) + Math.max(1, 0.12 * H);
    const lim = t0 + 1.6 * H;
    let hit = -1;
    for (let t = t0; t <= lim; t += 0.5) if (inkAt(r, cx + ux * t, cy + uy * t)) { hit = t - t0; break; }
    dist.push(hit);
  }
  const [rt, lf, dn, upd] = dist as [number, number, number, number];
  if (rt < 0 || lf < 0 || dn < 0 || upd < 0) return false;
  if (rt > 1.3 * H || lf > 1.3 * H || dn > 0.8 * H || upd > 0.8 * H) return false;
  if (Math.abs(rt - lf) > Math.max(0.5 * H, 0.6 * Math.max(rt, lf))) return false;
  if (dist.slice(4).filter((d) => d >= 0).length < 3) return false;
  return ringInk(r, b, s) < 0.34;
}

/**
 * Whether the frame around a run is a box with straight sides and square corners (a fixture tag box) rather than a keynote
 * oval: rays from the middle of each side of the text find the frame, and there is ink where those sides would meet. An
 * oval through the same four points passes well inside the corners.
 */
export function boxFrame(r: Raster, b: TBox, s: number): boolean {
  const x0 = b.x * s, y0 = b.y * s, x1 = (b.x + b.w) * s, y1 = (b.y + b.h) * s, H = b.h * s, tol = Math.max(1, 0.1 * H);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const ray = (x: number, y: number, dx: number, dy: number) => {
    for (let t = Math.max(1, 0.12 * H); t <= 1.6 * H; t += 0.5) if (inkAt(r, x + dx * t, y + dy * t)) return t;
    return -1;
  };
  const up = ray(cx, y0, 0, -1), dn = ray(cx, y1, 0, 1), lf = ray(x0, cy, -1, 0), rt = ray(x1, cy, 1, 0);
  if (up < 0 || dn < 0 || lf < 0 || rt < 0) return false;
  const inkNear = (x: number, y: number) => { for (let dy = -tol; dy <= tol; dy += 0.5) for (let dx = -tol; dx <= tol; dx += 0.5) if (inkAt(r, x + dx, y + dy)) return true; return false; };
  return inkNear(x0 - lf, y0 - up) && inkNear(x1 + rt, y0 - up) && inkNear(x0 - lf, y1 + dn) && inkNear(x1 + rt, y1 + dn);
}

export type TagCount = { tag: string; pts: Pt[]; listed: number; bubbled: number };

/**
 * Counts each tag on a plan sheet from its text runs, leaving out runs in a list and (when a raster is given) runs inside keynote bubbles.
 * Matching is exact per run, so "L1-19" (a circuit) never counts as L1.
 */
export function countTags(boxes: TBox[], tags: string[], raster?: Raster, s = 1): TagCount[] {
  const want = new Set(tags.map(up).filter(Boolean));
  const listed = listedTagRuns(boxes, (t) => !!tagOf(t, want));
  const res = new Map<string, TagCount>([...want].map((t) => [t, { tag: t, pts: [], listed: 0, bubbled: 0 }]));
  const runs: { b: TBox; c: TagCount; bub: boolean }[] = [];
  boxes.forEach((b, i) => {
    const k = tagOf(b.str, want), c = k ? res.get(k) : undefined; if (!c) return;
    if (listed.has(i)) { c.listed++; return; }
    // a tag in a straight-sided box is a fixture tag drawn in a tag box; a slanted run's box is only its bounds, so no test
    runs.push({ b, c, bub: !!raster && b.rot === undefined && inBubble(raster, b, s) && !boxFrame(raster, b, s) });
  });
  // Keynote numbers are usually set in their own text size. Where one size is mostly bubbled, the whole size is keynotes;
  // where it is mostly not, a stray "bubble" is a fixture tag that happens to sit inside a round fixture symbol.
  if (raster) {
    const bySize = new Map<number, typeof runs>();
    for (const r of runs) { const k = Math.round(r.b.h * 2) / 2; bySize.set(k, [...(bySize.get(k) ?? []), r]); }
    for (const g of bySize.values()) {
      if (g.length < 4) continue;
      const f = g.filter((r) => r.bub).length / g.length;
      if (f >= 0.6) for (const r of g) r.bub = true;
      else if (f <= 0.3) for (const r of g) r.bub = false;
    }
  }
  for (const { b, c, bub } of runs) {
    if (bub) { c.bubbled++; continue; }
    c.pts.push({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
  }
  return [...res.values()];
}

/**
 * Tags guessed from the plan alone, for sheets whose fixture schedule is drawn as linework (no text) or is on a missing sheet:
 * short codes like B8, L4E, W6X, EX-B1 that appear at least twice outside lists and are not circuit numbers (L1-19) or words.
 */
export function tagFrequencies(boxes: TBox[]): Map<string, number> {
  const code = (s: string) => /^(?:[A-Z]{1,4}\d{1,2}[A-Z]{0,3}|[A-Z]{2}-[A-Z]\d{1,2}|[A-Z]{2}-\d{1,2})$/.test(s) && !/^(?:EM|TO|OF|IN|ON|AT|BY|NO|UP|OR|AND)$/.test(s);
  // a run's tag: the run itself, or the type before a switching-zone suffix (A-H, OC2-E); a bare letter type only counts in that zoned form
  const base = (s: string) => {
    if (code(s)) return s;
    const m = ZONE.exec(s); if (!m) return undefined;
    const b = m[1]!; return code(b) || /^[A-Z]{1,2}$/.test(b) && !/^(?:EM|TO|OF|IN|ON|AT|BY|NO|UP|OR)$/.test(b) ? b : undefined;
  };
  const listed = listedTagRuns(boxes, (s) => !!base(s));
  const n = new Map<string, number>();
  boxes.forEach((b, i) => { const k = base(up(b.str)); if (k && !listed.has(i)) n.set(k, (n.get(k) ?? 0) + 1); });
  return n;
}

/** Tag codes that appear at least twice on a sheet outside lists, most frequent first. */
export function discoverTags(boxes: TBox[]): string[] {
  return [...tagFrequencies(boxes)].filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1]).map(([k]) => k);
}
