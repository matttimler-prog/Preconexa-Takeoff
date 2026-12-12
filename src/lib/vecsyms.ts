import type { Pt } from "./measure";
import type { Circle, Tri } from "./pdfgeom";
import type { TBox } from "./textboxes";

/**
 * Round device symbols on a vector (CAD) sheet: receptacles, junction boxes, door and security rough-ins and the like are
 * drawn as small circles, often with a letter inside. Grouping every small circle by its size and the letter inside gives a
 * symbol inventory the estimator only has to name, with no legend and no example box.
 */
export type RecKind = "duplex" | "double" | "gfi" | "wp" | "floor" | "data" | "";
export type SymGroup = { key: string; r: number; label: string; kind?: RecKind; pts: Pt[] };
type Seg = [number, number, number, number];

/**
 * Receptacle symbols are circles with short parallel lines through them: one pair is a duplex, a pair each way (a cross) is a
 * double duplex, and a G or GFI written beside it makes it a GFI. A circle with no such lines is some other device.
 */
export function receptacleKind(c: Circle, segs: Seg[], boxes: TBox[]): RecKind {
  // lines across the circle: how much of each line lies over the circle's own width, summed piece by piece so a dashed
  // (hidden, under-counter) symbol reads too and a neighbour's line in line with this one adds nothing
  const lines = new Map<string, { a: number; off: number; cover: number }>();
  for (const [x1, y1, x2, y2] of segs) {
    const L = Math.hypot(x2 - x1, y2 - y1);
    if (L < 0.3 * c.r || L > 6 * c.r) continue;
    let a = Math.atan2(y2 - y1, x2 - x1); if (a < 0) a += Math.PI; if (a >= Math.PI - 0.15) a -= Math.PI;
    const ux = Math.cos(a), uy = Math.sin(a);
    const s1 = (x1 - c.x) * ux + (y1 - c.y) * uy, s2 = (x2 - c.x) * ux + (y2 - c.y) * uy;
    const off = ((x1 + x2) / 2 - c.x) * uy - ((y1 + y2) / 2 - c.y) * ux;
    // (a thick wire exported as an outline is two lines very close to its middle: not a pair)
    if (Math.abs(off) > 0.75 * c.r || Math.abs(off) < 0.28 * c.r) continue;
    const half = Math.sqrt(c.r * c.r - off * off), cover = Math.min(half, Math.max(s1, s2)) - Math.max(-half, Math.min(s1, s2));
    if (cover <= 0) continue;
    const k = `${Math.round(a / 0.3)}|${Math.round(off / (0.25 * c.r))}`;
    const e = lines.get(k) ?? { a, off, cover: 0 }; e.cover += cover; lines.set(k, e);
  }
  // a pair: two lines the same distance either side of the centre, both across the circle
  const ok = [...lines.values()].filter((e) => e.cover >= 0.6 * 2 * Math.sqrt(c.r * c.r - e.off * e.off));
  const dirs: { a: number; pos: boolean; neg: boolean }[] = [];
  for (const e of ok) {
    if (e.off <= 0) continue;
    const twin = ok.find((f) => f.off < 0 && Math.abs(f.a - e.a) < 0.3 && Math.abs(f.off + e.off) < 0.25 * c.r);
    if (twin && !dirs.some((d) => Math.abs(d.a - e.a) < 0.3)) dirs.push({ a: e.a, pos: true, neg: true });
  }
  const pairs = dirs.filter((d) => d.pos && d.neg).length;
  if (!pairs) return "";
  const beside = (re: RegExp) => boxes.some((b) => re.test(b.str.trim()) && Math.hypot(b.x + b.w / 2 - c.x, b.y + b.h / 2 - c.y) < 4 * c.r);
  // WP beside a receptacle is a weatherproof GFI (code requires GFI outdoors); G or GFI beside it is a GFI
  if (beside(/^(WP|W\.P\.|WP\s*GFC?I|GFC?I\s*WP)$/i)) return "wp";
  const g = beside(/^(G|GF|GFI|GFCI)$/i);
  // a double duplex crosses its pairs at right angles; pairs at other angles are other linework over the symbol
  const cross = dirs.some((d) => dirs.some((e) => Math.abs(Math.abs(d.a - e.a) - Math.PI / 2) < 0.25));
  return g ? "gfi" : cross ? "double" : "duplex";
}

/**
 * Small near-equilateral triangles drawn with three separate lines (CAD export often draws each side on its own).
 * A triangle inside a small circle is a floor box (power/data core); one on its own beside a wall is a data rough-in
 * (mud ring, pull string and conduit). Long thin arrowheads are left out by the equal-sides test.
 */
/**
 * The side (x1,y1)-(x2,y2) of a triangle with its far corner at (tx,ty) lies on the end of a box drawn behind it: a body edge
 * a little longer than the side, with a line running back from each end of that edge, away from the point. That is the
 * pointed end of some other shape (a camera, a speaker horn), not a symbol on its own. A wall line under a data symbol has no
 * such box.
 */
function onBody([x1, y1, x2, y2]: Seg, tx: number, ty: number, segs: Seg[]): boolean {
  const L = Math.hypot(x2 - x1, y2 - y1), mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
  const near = (px: number, py: number, qx: number, qy: number) => Math.hypot(px - qx, py - qy) < 0.25 * L;
  return segs.some(([a, b, c, d]) => {
    const M = Math.hypot(c - a, d - b);
    if (M < 1.3 * L || M > 4 * L) return false;
    const ux = (c - a) / M, uy = (d - b) / M, dist = (px: number, py: number) => Math.abs((px - a) * uy - (py - b) * ux);
    if (dist(x1, y1) > 0.3 || dist(x2, y2) > 0.3) return false;
    const t = (mx - a) * ux + (my - b) * uy;
    if (t <= 0 || t >= M) return false;
    // which way is "away from the point": the side of the edge opposite the triangle's far corner
    const side = Math.sign((tx - a) * uy - (ty - b) * ux);
    const back = (ex: number, ey: number) => segs.some(([p, q, r, s2]) => {
      const N = Math.hypot(r - p, s2 - q); if (N < 0.8 * L) return false;
      const [fx, fy] = near(p, q, ex, ey) ? [r, s2] : near(r, s2, ex, ey) ? [p, q] : [NaN, NaN];
      if (Number.isNaN(fx)) return false;
      const along = Math.abs(((fx - ex) * ux + (fy - ey) * uy) / N), off = ((fx - a) * uy - (fy - b) * ux) * side;
      return along < 0.3 && off < -0.5 * L;
    });
    return back(a, b) && back(c, d);
  });
}

export function triangles(segs: Seg[], minSide = 5, maxSide = 20): { x: number; y: number; side: number }[] {
  const k = (x: number, y: number) => `${Math.round(x * 2)}|${Math.round(y * 2)}`;
  const at = new Map<string, Seg[]>();
  const short = segs.filter(([a, b, c, d]) => { const L = Math.hypot(c - a, d - b); return L >= minSide && L <= maxSide; });
  for (const sg of short) for (const key of [k(sg[0], sg[1]), k(sg[2], sg[3])]) (at.get(key) ?? at.set(key, []).get(key)!).push(sg);
  const other = (sg: Seg, x: number, y: number): [number, number] => k(sg[0], sg[1]) === k(x, y) ? [sg[2], sg[3]] : [sg[0], sg[1]];
  const out: { x: number; y: number; side: number }[] = [];
  for (const s1 of short) {
    const [ax, ay, bx, by] = s1;
    for (const s2 of at.get(k(bx, by)) ?? []) {
      if (s2 === s1) continue;
      const [cx, cy] = other(s2, bx, by);
      if (k(cx, cy) === k(ax, ay)) continue;
      if (!(at.get(k(cx, cy)) ?? []).some((s3) => s3 !== s1 && s3 !== s2 && k(...other(s3, cx, cy)) === k(ax, ay))) continue;
      const L = [Math.hypot(bx - ax, by - ay), Math.hypot(cx - bx, cy - by), Math.hypot(ax - cx, ay - cy)];
      if (Math.min(...L) < 0.8 * Math.max(...L)) continue;
      const x = (ax + bx + cx) / 3, y = (ay + by + cy) / 3, side = (L[0]! + L[1]! + L[2]!) / 3;
      if (onBody([ax, ay, bx, by], cx, cy, segs) || onBody([bx, by, cx, cy], ax, ay, segs) || onBody([cx, cy, ax, ay], bx, by, segs)) continue;
      if (!out.some((t) => Math.hypot(t.x - x, t.y - y) < 0.5 * side)) out.push({ x, y, side });
    }
  }
  return out;
}

const LETTERS = /^[A-Z]{1,3}\d?$/;
const LEGEND_WORDS = /\b(OUTLET|RECEPTACLE|DUPLEX|QUADPLEX|FLOOR|DATA|CONDUIT|PULL STRING|FURNITURE|SWITCH|THERMOSTAT|EXHAUST|JUNCTION|J-BOX)\b/i;

/** A symbol with its own description written just to its right (a legend row, not a device on the plan). */
export const legendRow = (x: number, y: number, r: number, boxes: TBox[]) =>
  boxes.some((b) => b.x > x + r && b.x - x < 14 * r && Math.abs(b.y + b.h / 2 - y) < Math.max(r, 0.8 * b.h)
    && b.str.trim().split(/\s+/).length >= 2 && LEGEND_WORDS.test(b.str));

export function roundSymbols(circles: Circle[], boxes: TBox[], opt: { minR?: number; maxR?: number; min?: number; segs?: Seg[]; solid?: Tri[] } = {}): SymGroup[] {
  const minR = opt.minR ?? 2.5, maxR = opt.maxR ?? 12, min = opt.min ?? 2;
  // one circle per place (a symbol is often drawn twice: a white fill and its outline)
  const uniq: Circle[] = [];
  for (const c of circles) if (c.r >= minR && c.r <= maxR && !uniq.some((u) => Math.hypot(u.x - c.x, u.y - c.y) < Math.max(0.6, 0.15 * c.r) && Math.abs(u.r - c.r) < 0.15 * c.r)) uniq.push(c);
  // circles packed in a lattice (a coil, a rack face, a hatch) are drawing detail, not devices
  const same = (a: Circle, b: Circle) => a !== b && Math.abs(a.r - b.r) < 0.1 * a.r && Math.hypot(a.x - b.x, a.y - b.y) < 3 * a.r;
  const kept = uniq.filter((c) => uniq.filter((d) => same(c, d)).length < 3);
  const groups = new Map<string, SymGroup>();
  // short segments by grid cell, to find the lines through each circle quickly
  const cell = 4 * maxR, grid = new Map<string, Seg[]>();
  for (const sg of opt.segs ?? []) {
    if (Math.hypot(sg[2] - sg[0], sg[3] - sg[1]) > 6 * maxR) continue;
    const k = `${Math.floor((sg[0] + sg[2]) / 2 / cell)}|${Math.floor((sg[1] + sg[3]) / 2 / cell)}`;
    (grid.get(k) ?? grid.set(k, []).get(k)!).push(sg);
  }
  const segsNear = (c: Circle) => { const gx = Math.floor(c.x / cell), gy = Math.floor(c.y / cell), out: Seg[] = []; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) out.push(...(grid.get(`${gx + i}|${gy + j}`) ?? [])); return out; };
  // a triangle painted as one solid shape is an arrowhead (a home run, a leader); device triangles are drawn side by side
  const solid = (opt.solid ?? []).filter((t) => t.filled).map((t) => ({ x: (t.pts[0].x + t.pts[1].x + t.pts[2].x) / 3, y: (t.pts[0].y + t.pts[1].y + t.pts[2].y) / 3 }));
  const tris = (opt.segs ? triangles(opt.segs) : []).filter((q) => !solid.some((p) => Math.hypot(p.x - q.x, p.y - q.y) < 0.3 * q.side));
  const inTri = new Set<number>();
  for (const c of kept) {
    const inside = boxes.filter((b) => b.w < 2 * c.r && Math.hypot(b.x + b.w / 2 - c.x, b.y + b.h / 2 - c.y) < 0.7 * c.r);
    const t = inside.length === 1 ? inside[0]!.str.trim().toUpperCase() : "";
    const label = LETTERS.test(t) ? t : "";
    // a circle around a triangle is a floor box; a circle with other words in it (a detail bubble like A4.3) is no receptacle
    const ti = tris.findIndex((q) => Math.hypot(q.x - c.x, q.y - c.y) < 0.6 * c.r && q.side < 2.4 * c.r && q.side > 0.9 * c.r);
    if (ti >= 0) inTri.add(ti);
    const kind: RecKind = ti >= 0 ? "floor" : opt.segs && !label && !inside.length ? receptacleKind(c, segsNear(c), boxes) : "";
    const r = Math.round(c.r * 2) / 2, key = `${r}|${label}${kind ? `|${kind}` : ""}`;
    if (kind && legendRow(c.x, c.y, c.r, boxes)) continue;
    const g = groups.get(key) ?? { key, r, label, ...(kind ? { kind } : {}), pts: [] };
    g.pts.push({ x: c.x, y: c.y }); groups.set(key, g);
    // a GFI double duplex is a GFI and a second receptacle in one two-gang box: it counts in both
    if (kind === "gfi" && receptacleKind(c, segsNear(c), []) === "double") {
      const dk = `${r}||double`, d = groups.get(dk) ?? { key: dk, r, label: "", kind: "double" as RecKind, pts: [] };
      d.pts.push({ x: c.x, y: c.y }); groups.set(dk, d);
    }
  }
  // triangles on their own, the size of a device symbol and with no words inside, are data rough-ins
  const data = tris.filter((q, i) => !inTri.has(i) && q.side >= 2 * minR && q.side <= 2.5 * maxR
    && !kept.some((c) => Math.hypot(q.x - c.x, q.y - c.y) < c.r + 0.3 * q.side)
    && !boxes.some((b) => b.w < q.side && Math.hypot(b.x + b.w / 2 - q.x, b.y + b.h / 2 - q.y) < 0.4 * q.side)
    && !legendRow(q.x, q.y, q.side / 2, boxes));
  if (data.length) {
    const r = Math.round(data.reduce((n, q) => n + q.side, 0) / data.length) / 2;
    groups.set(`${r}||data`, { key: `${r}||data`, r, label: "", kind: "data", pts: data.map((q) => ({ x: q.x, y: q.y })) });
  }
  return [...groups.values()].filter((g) => g.pts.length >= min).sort((a, b) => b.pts.length - a.pts.length);
}

/** Plain name for a group: its letter if it has one, and its size across in inches at the sheet's paper size (page units are points). */
const KIND_NAME: Record<Exclude<RecKind, "">, string> = {
  duplex: "Duplex receptacle", double: "Double duplex receptacle", gfi: "GFI receptacle", wp: "Weatherproof GFI receptacle",
  floor: "Floor box (power/data)", data: "Data rough-in (box, pull string, conduit)",
};
export const groupName = (g: SymGroup) => g.kind ? KIND_NAME[g.kind] : `Round symbol${g.label ? ` "${g.label}"` : ""}, ${(2 * g.r / 72 * 1000 | 0) / 1000}" across`;
