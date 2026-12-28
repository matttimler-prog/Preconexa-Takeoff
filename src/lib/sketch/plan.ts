import { type OpeningKind, type Pt, type Sketch } from "./model";
import { loops, type Solved } from "./solve";

/** The finished plan in inches, y down: wall faces, solid wall pieces cut at openings, openings, and rooms. Both writers draw from this. */
export type PlanOpening = { id: string; kind: OpeningKind; a: Pt; b: Pt; /** wall direction and the side it opens to */ u: Pt; n: Pt; thick: number; width: number; assumed: boolean; flip: boolean; swing: boolean };
export type PlanRoom = { name: string; at: Pt; poly: Pt[]; sqft: number; assumed: boolean; /** clear width and depth when the room is a plain rectangle */ size: { x: number; y: number } | null };
export type Plan = { pieces: { wall: string; poly: Pt[]; assumed: boolean }[]; faces: [Pt, Pt][]; /** where two pieces of wall butt, to be inked over so no hairline shows */ seams: [Pt, Pt][]; openings: PlanOpening[]; rooms: PlanRoom[]; box: { x0: number; y0: number; x1: number; y1: number }; warnings: string[] };

const cross = (a: Pt, b: Pt) => a.x * b.y - a.y * b.x, add = (p: Pt, q: Pt, k = 1): Pt => ({ x: p.x + q.x * k, y: p.y + q.y * k }), dot = (a: Pt, b: Pt) => a.x * b.x + a.y * b.y;
export const polyArea = (p: Pt[]) => p.reduce((s, a, i) => s + cross(a, p[(i + 1) % p.length]!), 0) / 2;
export const inPoly = (p: Pt, poly: Pt[]) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i]!, b = poly[j]!; if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c; } return c; };

export function buildPlan(s: Sketch, v: Solved): Plan {
  const at = (id: string) => v.pos.get(id)!, W = new Map(s.walls.map((w) => [w.id, w])), th = (id: string) => (v.thick.get(id) ?? 4.5) / 2, ls = loops(s.walls.filter((w) => Math.hypot(at(w.a).x - at(w.b).x, at(w.a).y - at(w.b).y) > 0.01), at), warnings: string[] = [];
  // each side of each wall, moved out by half its thickness and trimmed against the next wall round the room
  const side = new Map<string, { a: Pt; b: Pt }>(), rooms: PlanRoom[] = [];
  for (const l of ls) {
    const n = l.edges.length, E = l.edges.map((e) => { const p = at(e.from), q = at(e.to), d = Math.hypot(q.x - p.x, q.y - p.y) || 1, u = { x: (q.x - p.x) / d, y: (q.y - p.y) / d }, nn = { x: -u.y, y: u.x }; return { e, u, d, p: add(p, nn, th(e.wall)), q: add(q, nn, th(e.wall)) }; }), start: Pt[] = [], end: Pt[] = [];
    for (let i = 0; i < n; i++) { const A = E[i]!, B = E[(i + 1) % n]!, c = cross(A.u, B.u); let p = A.q, q = B.p; if (Math.abs(c) > 0.05) { const t = cross(add(B.p, A.p, -1), B.u) / c, x = add(A.p, A.u, t); if (Math.hypot(x.x - A.q.x, x.y - A.q.y) < 6 * Math.max(th(A.e.wall), th(B.e.wall))) p = q = x; } end[i] = p; start[(i + 1) % n] = q; }
    const poly: Pt[] = []; E.forEach((x, i) => { side.set(`${x.e.wall}>${x.e.to}`, { a: start[i]!, b: end[i]! }); for (const p of [start[i]!, end[i]!]) { const z = poly[poly.length - 1]; if (!z || Math.hypot(z.x - p.x, z.y - p.y) > 0.01) poly.push(p); } });
    if (l.area > 0) {
      const flat = tidy(poly), a = polyArea(flat) / 144; if (a < 1) continue;
      const xs = flat.map((p) => p.x), ys = flat.map((p) => p.y), bx = Math.max(...xs) - Math.min(...xs), by = Math.max(...ys) - Math.min(...ys);
      rooms.push({ name: "", at: inside(flat), poly: flat, sqft: a, assumed: l.edges.some((e) => v.assumed.has(e.wall)), size: flat.length === 4 && Math.abs(bx * by - a * 144) < 2 ? { x: bx, y: by } : null });
    }
  }
  // a block of walls standing free inside a room takes its floor out of that room
  for (const l of ls) if (l.area < 0) { const p = at(l.edges[0]!.from), host = rooms.filter((r) => inPoly(p, r.poly) && !l.edges.some((e) => rooms.length && r.poly.some((q) => Math.hypot(q.x - at(e.from).x, q.y - at(e.from).y) < th(e.wall) * 1.5))).sort((a, b) => a.sqft - b.sqft)[0]; const own = Math.abs(l.area) / 144; if (host && own > 0.5 && own < host.sqft) host.sqft -= own; }
  // names go to the room they were written in, by true position
  const xy = warp(s, v); for (const r of s.rooms) { const p = xy(r), hit = rooms.filter((q) => inPoly(p, q.poly)).sort((a, b) => a.sqft - b.sqft)[0]; if (!hit) warnings.push(`"${r.name}" isn't inside a closed room, so it has no area. A wall around it is open.`); else hit.name = hit.name ? `${hit.name} / ${r.name}` : r.name; }

  const openings: PlanOpening[] = [], cuts = new Map<string, [number, number][]>();
  for (const o of s.openings) {
    const w = W.get(o.wall); if (!w) continue; const p = at(w.a), q = at(w.b), L = Math.hypot(q.x - p.x, q.y - p.y); if (L < 1) continue;
    const u = { x: (q.x - p.x) / L, y: (q.y - p.y) / L }, e0 = 3 + edge(s, v, w.id, w.a), e1 = 3 + edge(s, v, w.id, w.b), room = L - e0 - e1, width = Math.min(o.width, Math.max(6, room)); if (width < o.width - 0.5) warnings.push(`A ${o.kind} ${Math.round(o.width)}" wide doesn't fit its wall and was drawn ${Math.round(width)}" wide.`);
    const c = Math.min(Math.max(o.at * L, e0 + width / 2), Math.max(L - e1 - width / 2, e0 + width / 2)), a = add(p, u, c - width / 2), b = add(p, u, c + width / 2);
    openings.push({ id: o.id, kind: o.kind, a, b, u, n: { x: -u.y, y: u.x }, thick: th(w.id) * 2, width, assumed: o.assumed, flip: !!o.flip, swing: !!o.swing }); (cuts.get(w.id) ?? cuts.set(w.id, []).get(w.id)!).push([c - width / 2, c + width / 2]);
  }
  const pieces: Plan["pieces"] = [], faces: [Pt, Pt][] = [], seams: Plan["seams"] = [];
  for (const w of s.walls) {
    const p = at(w.a), q = at(w.b), L = Math.hypot(q.x - p.x, q.y - p.y), L1 = side.get(`${w.id}>${w.b}`), L2 = side.get(`${w.id}>${w.a}`); if (!L1 || !L2 || L < 0.01) continue;
    const u = { x: (q.x - p.x) / L, y: (q.y - p.y) / L }, nn = { x: -u.y, y: u.x }, t = th(w.id), cut = (cuts.get(w.id) ?? []).sort((a, b) => a[0] - b[0]), A = v.assumed.has(w.id), on = (d: number, k: number) => add(add(p, u, d), nn, k);
    let from = -Infinity; const stops = [...cut, [Infinity, Infinity] as [number, number]];
    for (const [c0, c1] of stops) {
      const poly = [...(from === -Infinity ? [L2.b, p, L1.a] : [on(from, -t), on(from, t)]), ...(c0 === Infinity ? [L1.b, q, L2.a] : [on(c0, t), on(c0, -t)])]; if (c0 > from) pieces.push({ wall: w.id, poly, assumed: A });
      if (c0 > from) { faces.push([from === -Infinity ? L1.a : on(from, t), c0 === Infinity ? L1.b : on(c0, t)], [from === -Infinity ? L2.b : on(from, -t), c0 === Infinity ? L2.a : on(c0, -t)]); }
      if (c0 !== Infinity) faces.push([on(c0, t), on(c0, -t)], [on(c1, t), on(c1, -t)]); from = Math.max(from, c1);
    }
    for (const [c, x, y] of [[p, L1.a, L2.b], [q, L1.b, L2.a]] as const) for (const z of [x, y]) seams.push([c, { x: c.x + (z.x - c.x) * 0.93, y: c.y + (z.y - c.y) * 0.93 }]);
    // a wall end that touches nothing is closed off, and a step in thickness is joined
    for (const [j, e, f] of [[w.a, L1.a, L2.b], [w.b, L1.b, L2.a]] as const) if (s.walls.filter((o) => o.a === j || o.b === j).length === 1) faces.push([e, f]);
  }
  const all = pieces.flatMap((x) => x.poly), box = all.length ? { x0: Math.min(...all.map((p) => p.x)), y0: Math.min(...all.map((p) => p.y)), x1: Math.max(...all.map((p) => p.x)), y1: Math.max(...all.map((p) => p.y)) } : { x0: 0, y0: 0, x1: 0, y1: 0 };
  return { pieces, faces: faces.filter(([a, b]) => Math.hypot(a.x - b.x, a.y - b.y) > 0.02), seams, openings, rooms, box, warnings };
}

/** How far a crossing wall covers the end of this one. */
function edge(s: Sketch, v: Solved, wall: string, j: string): number { return Math.max(0, ...s.walls.filter((o) => o.id !== wall && (o.a === j || o.b === j)).map((o) => (v.thick.get(o.id) ?? 0) / 2)); }

function tidy(p: Pt[]): Pt[] {
  let q = p.filter((b, i) => { const a = p[(i - 1 + p.length) % p.length]!; return Math.hypot(b.x - a.x, b.y - a.y) > 0.02; });
  for (let k = 0; k < 3; k++) q = q.filter((b, i) => { const a = q[(i - 1 + q.length) % q.length]!, c = q[(i + 1) % q.length]!, l = Math.hypot(c.x - a.x, c.y - a.y); return Math.hypot(b.x - a.x, b.y - a.y) > 0.02 && (l < 0.02 || Math.abs(cross(add(b, a, -1), add(c, a, -1))) / l > 0.02 || dot(add(b, a, -1), add(c, b, -1)) < 0); }); return q;
}

/** A point well inside the room for its name: the middle when that is inside, or the middle of its widest strip. */
function inside(poly: Pt[]): Pt {
  const xs = poly.map((p) => p.x), ys = poly.map((p) => p.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys); let best = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, bd = -1;
  for (let i = 1; i < 24; i++) for (let k = 1; k < 24; k++) { const p = { x: x0 + ((x1 - x0) * i) / 24, y: y0 + ((y1 - y0) * k) / 24 }; if (!inPoly(p, poly)) continue; let d = Infinity; for (let e = 0; e < poly.length; e++) { const a = poly[e]!, b = poly[(e + 1) % poly.length]!, l = (b.x - a.x) ** 2 + (b.y - a.y) ** 2, t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / l)) : 0; d = Math.min(d, Math.hypot(p.x - a.x - t * (b.x - a.x), p.y - a.y - t * (b.y - a.y))); } d -= Math.hypot(p.x - (x0 + x1) / 2, p.y - (y0 + y1) / 2) * 0.05; if (d > bd) { bd = d; best = p; } }
  return best;
}

type Knot = { from: number; to: number };
const ramp = (k: Knot[], rate: number) => (v: number) => { if (!k.length) return v * rate; const f = k[0]!, l = k[k.length - 1]!; if (v <= f.from) return f.to + (v - f.from) * rate; if (v >= l.from) return l.to + (v - l.from) * rate; const i = k.findIndex((e) => e.from >= v), a = k[i - 1]!, b = k[i]!; return a.to + ((v - a.from) / (b.from - a.from || 1)) * (b.to - a.to); };
function knots(s: Sketch, v: Solved, ax: "x" | "y", back: boolean): Knot[] {
  const m = new Map<number, Knot>(); for (const j of s.joints) { const a = j[ax], b = v.pos.get(j.id)![ax], k = back ? { from: b, to: a } : { from: a, to: b }; m.set(Math.round(k.from * 10), k); }
  const l = [...m.values()].sort((a, b) => a.from - b.from), out: Knot[] = []; for (const k of l) if (!out.length || k.to > out[out.length - 1]!.to) out.push(k); return out;
}
/** Drawn pixel to true position, stretching evenly between the walls either side. */
export const warp = (s: Sketch, v: Solved) => { const fx = ramp(knots(s, v, "x", false), v.inPerPx.x), fy = ramp(knots(s, v, "y", false), v.inPerPx.y); return (p: Pt): Pt => ({ x: fx(p.x), y: fy(p.y) }); };
/** True position back to a drawn pixel. */
export const unwarp = (s: Sketch, v: Solved) => { const fx = ramp(knots(s, v, "x", true), 1 / v.inPerPx.x), fy = ramp(knots(s, v, "y", true), 1 / v.inPerPx.y); return (p: Pt): Pt => ({ x: fx(p.x), y: fy(p.y) }); };
