import type { Pt } from "./measure";
import type { Circle } from "./pdfgeom";
import type { TBox } from "./textboxes";

/**
 * Round device symbols on a vector (CAD) sheet: receptacles, junction boxes, door and security rough-ins and the like are
 * drawn as small circles, often with a letter inside. Grouping every small circle by its size and the letter inside gives a
 * symbol inventory the estimator only has to name, with no legend and no example box.
 */
export type RecKind = "duplex" | "double" | "gfi" | "";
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
  const g = boxes.some((b) => /^(G|GF|GFI|GFCI)$/i.test(b.str.trim()) && Math.hypot(b.x + b.w / 2 - c.x, b.y + b.h / 2 - c.y) < 4 * c.r);
  // a double duplex crosses its pairs at right angles; pairs at other angles are other linework over the symbol
  const cross = dirs.some((d) => dirs.some((e) => Math.abs(Math.abs(d.a - e.a) - Math.PI / 2) < 0.25));
  return g ? "gfi" : cross ? "double" : "duplex";
}

const LETTERS = /^[A-Z]{1,3}\d?$/;

export function roundSymbols(circles: Circle[], boxes: TBox[], opt: { minR?: number; maxR?: number; min?: number; segs?: Seg[] } = {}): SymGroup[] {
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
  for (const c of kept) {
    const inside = boxes.filter((b) => b.w < 2 * c.r && Math.hypot(b.x + b.w / 2 - c.x, b.y + b.h / 2 - c.y) < 0.7 * c.r);
    const t = inside.length === 1 ? inside[0]!.str.trim().toUpperCase() : "";
    const label = LETTERS.test(t) ? t : "";
    const kind: RecKind = opt.segs && !label ? receptacleKind(c, segsNear(c), boxes) : "";
    const r = Math.round(c.r * 2) / 2, key = `${r}|${label}${kind ? `|${kind}` : ""}`;
    const g = groups.get(key) ?? { key, r, label, ...(kind ? { kind } : {}), pts: [] };
    g.pts.push({ x: c.x, y: c.y }); groups.set(key, g);
  }
  return [...groups.values()].filter((g) => g.pts.length >= min).sort((a, b) => b.pts.length - a.pts.length);
}

/** Plain name for a group: its letter if it has one, and its size across in inches at the sheet's paper size (page units are points). */
const KIND_NAME: Record<Exclude<RecKind, "">, string> = { duplex: "Duplex receptacle", double: "Double duplex receptacle", gfi: "GFI receptacle" };
export const groupName = (g: SymGroup) => g.kind ? KIND_NAME[g.kind] : `Round symbol${g.label ? ` "${g.label}"` : ""}, ${(2 * g.r / 72 * 1000 | 0) / 1000}" across`;
