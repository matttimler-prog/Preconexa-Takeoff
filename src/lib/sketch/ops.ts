import { dirOf, jointMap, onSeg, uid, type Dim, type Joint, type OpeningKind, type Pt, type Sketch, type Wall } from "./model";
import type { Solved } from "./solve";

/** Edits to a sketch. Each returns a new sketch, so undo is a list of the old ones. Points are drawn pixels. */
const copy = (s: Sketch): Sketch => ({ ...s, joints: s.joints.map((j) => ({ ...j })), walls: s.walls.map((w) => ({ ...w })), openings: s.openings.map((o) => ({ ...o })), dims: s.dims.map((d) => ({ ...d })), rooms: s.rooms.map((r) => ({ ...r })), loose: [...s.loose] });
export const snapDist = (s: Sketch) => Math.max(s.w, s.h) * 0.02;

/** Joints that must share a coordinate because walls square to that axis join them. */
export function lineOf(s: Sketch, joint: string, ax: "x" | "y"): Set<string> { const set = new Set([joint]), d = ax === "x" ? "v" : "h"; for (let more = true; more;) { more = false; for (const w of s.walls) if (w.dir === d && set.has(w.a) !== set.has(w.b)) { set.add(w.a); set.add(w.b); more = true; } } return set; }

/** Written sizes that hold this line where it is, so dragging it would be a lie. */
export function heldBy(s: Sketch, v: Solved, joint: string, ax: "x" | "y"): Dim[] { const l = lineOf(s, joint, ax), by = jointMap(s), at = by.get(joint)?.[ax], on = (id: string) => l.has(id) || (at !== undefined && Math.abs((by.get(id)?.[ax] ?? 1e9) - at) < 0.05); return s.dims.filter((d) => v.used.has(d.id) && (d.axis === ax || d.axis === "along") && on(d.a) !== on(d.b)); }

export function moveLine(s0: Sketch, joint: string, ax: "x" | "y", to: number): Sketch { const s = copy(s0), l = lineOf(s, joint, ax); for (const j of s.joints) if (l.has(j.id)) j[ax] = to; return relink(s, s0); }

/** After a move a wall end may have slid past another corner on the wall it meets, or landed on one. Cut each straight run at its corners again, in order; openings stay where they were on the drawing. */
function relink(s: Sketch, was: Sketch): Sketch {
  const spot = (q: Sketch, o: Sketch["openings"][number]): Pt | null => { const by = jointMap(q), w = q.walls.find((x) => x.id === o.wall); if (!w) return null; const a = by.get(w.a)!, b = by.get(w.b)!; return { x: a.x + (b.x - a.x) * o.at, y: a.y + (b.y - a.y) * o.at }; }, old = new Map(was.openings.map((o) => [o.id, spot(was, o)]));
  const same = new Map<string, string>(); s.joints.forEach((j, i) => { const k = s.joints.slice(0, i).find((q) => !same.has(q.id) && Math.hypot(q.x - j.x, q.y - j.y) < 0.5); if (k) same.set(j.id, k.id); }); const id = (j: string) => same.get(j) ?? j;
  for (const w of s.walls) { w.a = id(w.a); w.b = id(w.b); } for (const d of s.dims) { d.a = id(d.a); d.b = id(d.b); } s.joints = s.joints.filter((j) => !same.has(j.id)); s.dims = s.dims.filter((d) => d.a !== d.b);
  const by = jointMap(s), out: Wall[] = s.walls.filter((w) => w.dir === "a" && w.a !== w.b), moved = new Set(s.walls.filter((w) => { const o = was.walls.find((x) => x.id === w.id), b0 = jointMap(was); return !o || [w.a, w.b].some((j) => { const p = by.get(j)!, q = b0.get(j); return !q || Math.hypot(p.x - q.x, p.y - q.y) > 0.01; }); }).map((w) => w.id));
  for (const dir of ["h", "v"] as const) { const along = dir === "h" ? "x" : "y", off = dir === "h" ? "y" : "x", rows = new Map<number, Wall[]>(); for (const w of s.walls) if (w.dir === dir && w.a !== w.b) { const k = Math.round(by.get(w.a)![off] * 2); (rows.get(k) ?? rows.set(k, []).get(k)!).push(w); }
    for (const ws of rows.values()) { const spans = ws.map((w) => { const a = by.get(w.a)![along], b = by.get(w.b)![along]; return { w, lo: Math.min(a, b), hi: Math.max(a, b) }; }), line = by.get(ws[0]!.a)![off], js = s.joints.filter((j) => Math.abs(j[off] - line) < 0.5).sort((a, b) => a[along] - b[along]);
      for (let i = 1; i < js.length; i++) { const a = js[i - 1]!, b = js[i]!, m = (a[along] + b[along]) / 2, on = spans.filter((q) => q.lo < m && q.hi > m); if (!on.length) continue; const keep = on.find((q) => (q.w.a === a.id && q.w.b === b.id) || (q.w.a === b.id && q.w.b === a.id)); out.push(keep ? keep.w : { id: uid("w"), a: a.id, b: b.id, dir }); } } }
  s.walls = out; s.openings = s.openings.filter((o) => { const w = out.find((x) => x.id === o.wall); if (w && !moved.has(w.id)) return true; const p = old.get(o.id); if (!p) return false; const own = w ? [w] : out, hit = own.map((x) => ({ x, q: onSeg(p, by.get(x.a)!, by.get(x.b)!) })).sort((a, b) => a.q.d - b.q.d)[0]; if (!hit) return false; if (w && (w.dir === "a" || hit.q.d > 1)) return true; o.wall = hit.x.id; o.at = hit.q.t; return true; });
  const used = new Set(out.flatMap((w) => [w.a, w.b])); s.joints = s.joints.filter((j) => used.has(j.id)); s.dims = s.dims.filter((d) => used.has(d.a) && used.has(d.b)); return s;
}

function cut(s: Sketch, w: Wall, j: Joint) {
  if (w.a === j.id || w.b === j.id) return; const by = jointMap(s), A = by.get(w.a)!, B = by.get(w.b)!, t = onSeg(j, A, B).t, n: Wall = { id: uid("w"), a: j.id, b: w.b, dir: w.dir }; w.b = j.id; s.walls.push(n);
  for (const o of s.openings) if (o.wall === w.id) { if (o.at <= t) o.at = t ? o.at / t : 0; else { o.wall = n.id; o.at = (o.at - t) / (1 - t || 1); } }
}
/** A corner at a point: an existing one nearby, a new one on a nearby wall (which it cuts), or a free one. */
function corner(s: Sketch, p: Pt, tol: number): Joint {
  const near = [...s.joints].sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0]; if (near && Math.hypot(near.x - p.x, near.y - p.y) <= tol) return near;
  const by = jointMap(s), hit = s.walls.map((w) => ({ w, q: onSeg(p, by.get(w.a)!, by.get(w.b)!) })).sort((a, b) => a.q.d - b.q.d)[0], j: Joint = { id: uid("j"), x: p.x, y: p.y };
  if (hit && hit.q.d <= tol) { j.x = hit.q.p.x; j.y = hit.q.p.y; s.joints.push(j); cut(s, hit.w, j); } else s.joints.push(j); return j;
}

export function addWall(s0: Sketch, a: Pt, b: Pt): Sketch {
  const s = copy(s0), tol = snapDist(s), len = Math.hypot(a.x - b.x, a.y - b.y); if (len < tol) return s0; const J = corner(s, a, tol), dx = b.x - J.x, dy = b.y - J.y; let e = { ...b };
  if (Math.abs(dy) < Math.abs(dx) * 0.16) e = { x: b.x, y: J.y }; else if (Math.abs(dx) < Math.abs(dy) * 0.16) e = { x: J.x, y: b.y };
  // a square wall that ends near another square wall stops on it, still square
  const by0 = jointMap(s); if (e.y === J.y || e.x === J.x) { const ax = e.y === J.y ? "x" : "y", o = ax === "x" ? "y" : "x", hit = s.walls.filter((w) => w.dir === (ax === "x" ? "v" : "h")).map((w) => ({ p: by0.get(w.a)![ax], lo: Math.min(by0.get(w.a)![o], by0.get(w.b)![o]), hi: Math.max(by0.get(w.a)![o], by0.get(w.b)![o]) })).filter((l) => Math.abs(l.p - e[ax]) < tol && e[o] >= l.lo - tol && e[o] <= l.hi + tol).sort((p, q) => Math.abs(p.p - e[ax]) - Math.abs(q.p - e[ax]))[0]; if (hit) e = { ...e, [ax]: hit.p }; }
  const square = e.y === J.y || e.x === J.x, E = corner(s, e, square ? tol * 0.25 : tol); if (E === J || s.walls.some((w) => (w.a === J.id && w.b === E.id) || (w.b === J.id && w.a === E.id))) return s0;
  // cut whatever it crosses, and itself at corners it runs through
  const by = jointMap(s), stops: Joint[] = [];
  for (const w of [...s.walls]) { const p = by.get(w.a)!, q = by.get(w.b)!, den = (E.x - J.x) * (q.y - p.y) - (E.y - J.y) * (q.x - p.x); if (Math.abs(den) < 1e-6) continue; const u = ((p.x - J.x) * (q.y - p.y) - (p.y - J.y) * (q.x - p.x)) / den, t = ((p.x - J.x) * (E.y - J.y) - (p.y - J.y) * (E.x - J.x)) / den; if (u > 1e-3 && u < 1 - 1e-3 && t > -1e-6 && t < 1 + 1e-6) { const x = { x: J.x + (E.x - J.x) * u, y: J.y + (E.y - J.y) * u }; let j = s.joints.find((k) => Math.hypot(k.x - x.x, k.y - x.y) < 0.5); if (!j) { j = { id: uid("j"), ...x }; s.joints.push(j); by.set(j.id, j); cut(s, w, j); } if (!stops.includes(j)) stops.push(j); } }
  const run = [J, ...stops.sort((p, q) => Math.hypot(p.x - J.x, p.y - J.y) - Math.hypot(q.x - J.x, q.y - J.y)), E]; for (let i = 1; i < run.length; i++) { const p = run[i - 1]!, q = run[i]!; if (!s.walls.some((w) => (w.a === p.id && w.b === q.id) || (w.b === p.id && w.a === q.id))) s.walls.push({ id: uid("w"), a: p.id, b: q.id, dir: dirOf(p, q) }); } return s;
}

export function removeWall(s0: Sketch, id: string): Sketch {
  const s = copy(s0); s.walls = s.walls.filter((w) => w.id !== id); s.openings = s.openings.filter((o) => o.wall !== id);
  // two leftover halves of one straight wall become one again
  for (const j of [...s.joints]) { const at = s.walls.filter((w) => w.a === j.id || w.b === j.id); if (at.length !== 2 || at[0]!.dir === "a" || at[0]!.dir !== at[1]!.dir) continue; const by = jointMap(s), [p, q] = at as [Wall, Wall], a = p.a === j.id ? p.b : p.a, b = q.a === j.id ? q.b : q.a, A = by.get(a)!, B = by.get(b)!, L = Math.hypot(A.x - B.x, A.y - B.y) || 1;
    for (const o of s.openings) if (o.wall === p.id || o.wall === q.id) { const w = o.wall === p.id ? p : q, u = by.get(w.a)!, z = by.get(w.b)!, m = { x: u.x + (z.x - u.x) * o.at, y: u.y + (z.y - u.y) * o.at }; o.wall = p.id; o.at = Math.hypot(m.x - A.x, m.y - A.y) / L; }
    p.a = a; p.b = b; s.walls = s.walls.filter((w) => w !== q); }
  const used = new Set(s.walls.flatMap((w) => [w.a, w.b])), by = jointMap(s);
  // a size keeps measuring to the same line if any wall is left on it
  s.dims = s.dims.flatMap((d) => { const fix = (e: string) => (used.has(e) ? e : d.axis === "along" ? null : s.joints.find((j) => used.has(j.id) && Math.abs(j[d.axis as "x" | "y"] - by.get(e)![d.axis as "x" | "y"]) < 0.05)?.id ?? null), a = fix(d.a), b = fix(d.b); return a && b && a !== b ? [{ ...d, a, b }] : []; }); s.joints = s.joints.filter((j) => used.has(j.id)); return s;
}

export function addOpening(s0: Sketch, p: Pt, kind: OpeningKind): Sketch { const by = jointMap(s0), hit = s0.walls.map((w) => ({ w, q: onSeg(p, by.get(w.a)!, by.get(w.b)!) })).sort((a, b) => a.q.d - b.q.d)[0]; if (!hit || hit.q.d > snapDist(s0) * 1.6) return s0; const s = copy(s0); s.openings.push({ id: uid("o"), wall: hit.w.id, kind, at: hit.q.t, width: kind === "door" ? 32 : 36, assumed: true }); return s; }

/** Type the length of a wall. It replaces any size written for the same span. */
export function setLength(s0: Sketch, wall: string, inches: number, text: string): Sketch { const w = s0.walls.find((x) => x.id === wall); return w ? setSpan(s0, w.a, w.b, w.dir === "h" ? "x" : w.dir === "v" ? "y" : "along", inches, text) : s0; }
export function setSpan(s0: Sketch, a: string, b: string, axis: Dim["axis"], inches: number, text: string): Sketch {
  const s = copy(s0), by = jointMap(s), same = (d: Dim) => d.axis === axis && (axis === "along" ? (d.a === a && d.b === b) || (d.a === b && d.b === a) : [by.get(d.a)?.[axis], by.get(d.b)?.[axis]].map((v) => Math.round((v ?? 0) * 10)).sort().join() === [by.get(a)![axis], by.get(b)![axis]].map((v) => Math.round(v * 10)).sort().join());
  s.dims = [...s.dims.filter((d) => !same(d)), { id: uid("d"), a, b, axis, inches, text, src: "typed" }]; return s;
}
export function editDim(s0: Sketch, id: string, inches: number, text: string): Sketch { const s = copy(s0), d = s.dims.find((e) => e.id === id); if (d) { d.inches = inches; d.text = text; d.src = "typed"; } return s; }
export const dropDim = (s: Sketch, id: string): Sketch => ({ ...s, dims: s.dims.filter((d) => d.id !== id) });
export const useDim = (s: Sketch, id: string, against: string[]): Sketch => ({ ...s, dims: s.dims.map((d) => (d.id === id ? { ...d, prefer: true } : against.includes(d.id) ? { ...d, prefer: false } : d)) });
export const patchOpening = (s: Sketch, id: string, p: Partial<Sketch["openings"][number]>): Sketch => ({ ...s, openings: s.openings.map((o) => (o.id === id ? { ...o, ...p } : o)) });
