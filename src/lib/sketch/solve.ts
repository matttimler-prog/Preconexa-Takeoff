import { fmtInches } from "./feetinches";
import { jointMap, type Dim, type Pt, type Sketch, type Wall } from "./model";

/**
 * True positions from the written sizes. Walls that share an upright (or level) line move together, so the plan is a set of lines across the
 * page and a set up and down it. Each written size fixes the distance between two lines exactly. Sizes that cannot all be true are never
 * averaged away: one set is used and every size left over is listed with how far off it is. Lines no size reaches are placed from the drawing
 * and marked as assumed.
 */
export type IssueKind = "conflict" | "thickness" | "assumed" | "scale" | "flipped" | "loose" | "nosize";
export type Issue = { id: string; kind: IssueKind; text: string; dim?: string; wall?: string; loose?: string; at?: Pt; off?: number; /** the sizes it disagrees with */ against?: string[] };
export type Solved = {
  /** joint id to true position in inches; y runs down the page */
  pos: Map<string, Pt>;
  thick: Map<string, number>;
  /** walls whose length no written size gives */
  assumed: Set<string>;
  used: Set<string>;
  issues: Issue[];
  /** which rigid group a joint is in on each axis: two joints in one group are a known distance apart */
  group: Map<string, { x: number; y: number }>;
  inPerPx: { x: number; y: number };
  scaleFrom: "sizes" | "stated" | "none";
};
type Edge = { to: number; d: number; dim: string; /** leans on the angle as drawn, so it places a wall but doesn't prove it */ soft?: boolean };
const med = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)]! : 0; };

/** Which side walls are outside walls: a wall with a room on one side only. Needed before sizes are known, so it goes by the drawing. */
export function outsideWalls(s: Sketch): Set<string> {
  const by = jointMap(s), out = new Set<string>(), faces = loops(s.walls, (id) => by.get(id)!), side = new Map<string, number>();
  for (const f of faces) if (f.area > 0) for (const e of f.edges) side.set(e.wall, (side.get(e.wall) ?? 0) + (f.edges.filter((x) => x.wall === e.wall).length > 1 ? 0.5 : 1));
  for (const w of s.walls) if ((side.get(w.id) ?? 0) === 1 && !faces.some((f) => f.area > 0 && f.edges.filter((x) => x.wall === w.id).length > 1)) out.add(w.id);
  return out;
}

export type LoopEdge = { wall: string; from: string; to: string };
/** Every closed walk round the walls. Rooms have positive area; the outline of the building is negative. */
export function loops(walls: Wall[], at: (id: string) => Pt): { edges: LoopEdge[]; area: number }[] {
  const out = new Map<string, { wall: string; to: string; ang: number }[]>();
  const add = (w: Wall, a: string, b: string) => { const p = at(a), q = at(b); (out.get(a) ?? out.set(a, []).get(a)!).push({ wall: w.id, to: b, ang: Math.atan2(q.y - p.y, q.x - p.x) }); };
  for (const w of walls) { add(w, w.a, w.b); add(w, w.b, w.a); }
  for (const l of out.values()) l.sort((a, b) => a.ang - b.ang);
  const seen = new Set<string>(), res: { edges: LoopEdge[]; area: number }[] = [];
  for (const w of walls) for (const [a, b] of [[w.a, w.b], [w.b, w.a]] as const) {
    if (seen.has(`${w.id}>${b}`)) continue;
    const edges: LoopEdge[] = []; let wall = w.id, from = a, to = b, area = 0;
    for (let n = 0; n < 4 * walls.length + 4; n++) {
      const k = `${wall}>${to}`; if (seen.has(k)) break; seen.add(k); edges.push({ wall, from, to });
      const p = at(from), q = at(to); area += p.x * q.y - q.x * p.y;
      const l = out.get(to)!, i = l.findIndex((e) => e.wall === wall && e.to === from), nx = l[(i - 1 + l.length) % l.length]!;
      from = to; to = nx.to; wall = nx.wall;
    }
    res.push({ edges, area: area / 2 });
  }
  return res;
}

export function solve(s: Sketch): Solved {
  const by = jointMap(s), ext = outsideWalls(s), thick = new Map(s.walls.map((w) => [w.id, ext.has(w.id) ? s.extThick : s.intThick])), issues: Issue[] = [];
  const axes = ["x", "y"] as const, varOf = { x: new Map<string, number>(), y: new Map<string, number>() }, drawn = { x: [] as number[], y: [] as number[] }, vt = { x: [] as number[], y: [] as number[] };
  // one unknown per line: joints joined by upright walls share x, by level walls share y, and so do lines drawn dead in line
  for (const ax of axes) {
    const par = new Map(s.joints.map((j) => [j.id, j.id])), find = (i: string): string => { let r = i; while (par.get(r) !== r) r = par.get(r)!; par.set(i, r); return r; };
    const lined = new Map<number, string>();
    for (const w of s.walls) if (w.dir === (ax === "x" ? "v" : "h")) { par.set(find(w.a), find(w.b)); const k = Math.round(by.get(w.a)![ax] * 10), o = lined.get(k); if (o) par.set(find(w.a), find(o)); else lined.set(k, w.a); }
    const idx = new Map<string, number>(), sum: number[] = [], n: number[] = [];
    for (const j of s.joints) { const r = find(j.id); let i = idx.get(r); if (i === undefined) { i = idx.size; idx.set(r, i); sum.push(0); n.push(0); } varOf[ax].set(j.id, i); sum[i]! += j[ax]; n[i]!++; }
    drawn[ax] = sum.map((v, i) => v / n[i]!); vt[ax] = sum.map(() => 0);
    for (const w of s.walls) if (w.dir === (ax === "x" ? "v" : "h")) { const i = varOf[ax].get(w.a)!; vt[ax][i] = Math.max(vt[ax][i]!, thick.get(w.id)!); }
  }
  const dims = s.dims.filter((d) => by.has(d.a) && by.has(d.b) && d.a !== d.b);
  const half = (d: Dim, ax: "x" | "y") => (s.measure === "inside" ? (vt[ax][varOf[ax].get(d.a)!]! + vt[ax][varOf[ax].get(d.b)!]!) / 2 : 0);
  // how big the drawing is, each way (a sketch is rarely stretched evenly)
  const ratio = (ax: "x" | "y") => dims.flatMap((d) => { const p = by.get(d.a)!, q = by.get(d.b)!; if (d.axis === "along") { const l = Math.hypot(p.x - q.x, p.y - q.y); return l > 0 ? [d.inches / l] : []; } const px = Math.abs(p[ax] - q[ax]); return d.axis === ax && px > 0 ? [(d.inches + half(d, ax)) / px] : []; });
  const rx = ratio("x"), ry = ratio("y"), any = [...rx, ...ry], first = s.joints.length ? Math.max(...s.joints.map((j) => j.x)) - Math.min(...s.joints.map((j) => j.x)) : 0;
  const scaleFrom = s.stated ? "stated" : any.length ? "sizes" : "none", k = s.stated ? { x: s.stated.inPerPx, y: s.stated.inPerPx } : any.length ? { x: med(rx.length ? rx : any), y: med(ry.length ? ry : any) } : { x: first ? 480 / first : 1, y: first ? 480 / first : 1 };
  if (scaleFrom === "none" && s.walls.length) issues.push({ id: "nosize", kind: "nosize", text: "No size was found on this drawing, so everything is a guess (the plan is set to 40 feet across). Tap a wall and type one size to set the scale." });

  const graph = { x: drawn.x.map((): Edge[] => []), y: drawn.y.map((): Edge[] => []) }, used = new Set<string>(), exact = { x: new Map<number, number>(), y: new Map<number, number>() };
  const names = (ids: string[]) => ids.map((id) => fmtInches(s.dims.find((d) => d.id === id)!.inches)).join(" + "), tell = (add: string[], less: string[]) => names(add) + (less.length ? ` less ${names(less)}` : "");
  const path = (ax: "x" | "y", a: number, b: number): { d: number; dims: string[]; via: number[]; sum: string } | null => {
    const prev = new Map<number, { from: number; e: Edge } | null>([[a, null]]), q = [a];
    for (let i = 0; i < q.length && !prev.has(b); i++) for (const e of graph[ax][q[i]!]!) if (!prev.has(e.to)) { prev.set(e.to, { from: q[i]!, e }); q.push(e.to); }
    if (!prev.has(b)) return null; let d = 0, c = b; const l: string[] = [], via: number[] = [], plus: string[] = [], less: string[] = []; for (let p = prev.get(c); p; p = prev.get(c)) { d += p.e.d; if (!l.includes(p.e.dim)) (p.e.d > 0 ? plus : less).unshift(p.e.dim); l.push(p.e.dim); c = p.from; via.push(c); } return { d, dims: [...new Set(l.reverse())], via: via.slice(0, -1), sum: d < 0 ? tell(less, plus) : tell(plus, less) };
  };
  const link = (ax: "x" | "y", a: number, b: number, d: number, dim: string, soft = false) => { graph[ax][a]!.push({ to: b, d, dim, soft }); graph[ax][b]!.push({ to: a, d: -d, dim, soft }); };
  // typed and chosen sizes first, then those that agree with the drawing, odd ones last
  const odd = (d: Dim) => { const p = by.get(d.a)!, q = by.get(d.b)!, px = d.axis === "x" ? Math.abs(p.x - q.x) * k.x : d.axis === "y" ? Math.abs(p.y - q.y) * k.y : Math.hypot((p.x - q.x) * k.x, (p.y - q.y) * k.y); return px > 0 ? Math.abs(Math.log(d.inches / px)) : 9; };
  const rank = (d: Dim) => (d.prefer ? 0 : d.src === "typed" ? 1 : odd(d) < 0.3 ? 2 : 3) + (d.axis === "along" ? 0.5 : 0);
  const order = dims.map((d, i) => ({ d, i, o: odd(d) })).sort((p, q) => rank(p.d) - rank(q.d) || (rank(p.d) >= 3 ? p.o - q.o : 0) || p.d.inches - q.d.inches || p.i - q.i);
  for (const { d } of order) {
    const p = by.get(d.a)!, q = by.get(d.b)!, at = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
    if (d.axis === "along") {
      const a = { x: varOf.x.get(d.a)!, y: varOf.y.get(d.a)! }, b = { x: varOf.x.get(d.b)!, y: varOf.y.get(d.b)! }, vx = (q.x - p.x) * k.x, vy = (q.y - p.y) * k.y, l = Math.hypot(vx, vy) || 1, D = d.inches, gx = a.x === b.x ? { d: 0, dims: [] } : path("x", a.x, b.x), gy = a.y === b.y ? { d: 0, dims: [] } : path("y", a.y, b.y);
      if (gx && gy) { const got = Math.hypot(gx.d, gy.d); if (Math.abs(got - D) > 0.5) issues.push({ id: `c${d.id}`, kind: "conflict", dim: d.id, at, off: got - D, against: [...new Set([...gx.dims, ...gy.dims])], text: `The slanted wall is written ${fmtInches(D)}, but the other sizes make it ${fmtInches(got)}. Off by ${fmtInches(Math.abs(got - D))}.` }); else used.add(d.id); continue; }
      const known = gx ? "x" : gy ? "y" : null;
      if (known) { const g = (known === "x" ? gx : gy)!.d; if (Math.abs(g) > D) { issues.push({ id: `c${d.id}`, kind: "conflict", dim: d.id, at, off: Math.abs(g) - D, against: (known === "x" ? gx : gy)!.dims, text: `The slanted wall is written ${fmtInches(D)}, but it already spans ${fmtInches(Math.abs(g))} one way, so it can't be that short.` }); continue; } const o = known === "x" ? "y" : "x", r = Math.sqrt(D * D - g * g) * (Math.sign(o === "x" ? vx : vy) || 1); link(o, a[o], b[o], r, d.id); }
      else { link("x", a.x, b.x, (vx / l) * D, d.id, true); link("y", a.y, b.y, (vy / l) * D, d.id, true); }
      used.add(d.id); continue;
    }
    const ax = d.axis, a = varOf[ax].get(d.a)!, b = varOf[ax].get(d.b)!; if (a === b) continue;
    const sg = Math.sign(drawn[ax][b]! - drawn[ax][a]!) || 1, c = sg * (d.inches + half(d, ax)), g = path(ax, a, b);
    if (!g) { link(ax, a, b, c, d.id); used.add(d.id); continue; }
    const gap = Math.abs(g.d) - Math.abs(c), wrong = Math.sign(g.d) !== Math.sign(c) && Math.abs(g.d) > 0.5;
    if (Math.abs(g.d - c) <= 0.5) { used.add(d.id); continue; }
    const shown = Math.abs(g.d) - half(d, ax), walls = g.via.reduce((t, v) => t + vt[ax][v]!, 0), same = g.dims.length === 1, way = ax === "x" ? "Across" : "Up and down";
    if (!wrong && s.measure === "inside" && walls > 0 && Math.abs(Math.abs(gap) - walls) < 0.75 && g.dims.length > 1 && gap > 0 && !g.sum.includes(" less ")) { used.add(d.id); issues.push({ id: `t${d.id}`, kind: "thickness", dim: d.id, at, off: gap, against: g.dims, text: `${way}: ${g.sum} is written as ${fmtInches(d.inches)}, which leaves out ${fmtInches(walls)} of wall between the rooms. The plan includes the walls, so it comes to ${fmtInches(shown)}. If the sizes were taken to the middle of the walls, change "Sizes measure" to wall centers.` }); continue; }
    issues.push({ id: `c${d.id}`, kind: "conflict", dim: d.id, at, off: gap, against: g.dims, text: same ? `${way}: two sizes for the same wall, ${g.sum} and ${fmtInches(d.inches)}. The plan uses ${g.sum}. Off by ${fmtInches(Math.abs(gap))}.` : `${way}: ${fmtInches(d.inches)} is written, but ${g.sum}${s.measure === "inside" && walls ? " and the walls between" : ""} makes ${fmtInches(shown)}. Off by ${fmtInches(Math.abs(gap))}.` });
  }

  // place each rigid group; anything no size reaches follows the drawing
  const pos = { x: [] as number[], y: [] as number[] }, comp = { x: [] as number[], y: [] as number[] }, firm = { x: [] as number[], y: [] as number[] };
  for (const ax of axes) {
    const n = drawn[ax].length, c = comp[ax] = new Array<number>(n).fill(-1), off = new Array<number>(n).fill(0); let m = 0;
    for (let i = 0; i < n; i++) if (c[i]! < 0) { c[i] = m; const q = [i]; while (q.length) { const v = q.pop()!; for (const e of graph[ax][v]!) if (c[e.to]! < 0) { c[e.to] = m; off[e.to] = off[v]! + e.d; q.push(e.to); } } m++; }
    const fm = firm[ax] = new Array<number>(n).fill(-1); let fn = 0; for (let i = 0; i < n; i++) if (fm[i]! < 0) { fm[i] = fn; const q = [i]; while (q.length) for (const e of graph[ax][q.pop()!]!) if (!e.soft && fm[e.to]! < 0) { fm[e.to] = fn; q.push(e.to); } fn++; }
    // unknown group shifts by least squares between neighboring lines, near ones counting most
    const ord = drawn[ax].map((_, i) => i).sort((a, b) => drawn[ax][a]! - drawn[ax][b]!), A = Array.from({ length: m }, () => new Array<number>(m + 1).fill(0));
    const rowsFor = (i: number, j: number) => { const ci = c[i]!, cj = c[j]!; if (ci === cj) return; const want = (drawn[ax][j]! - drawn[ax][i]!) * k[ax], w = 1 / (Math.abs(want) + 6) ** 2, r = want - (off[j]! - off[i]!); A[cj]![cj]! += w; A[ci]![ci]! += w; A[ci]![cj]! -= w; A[cj]![ci]! -= w; A[cj]![m]! += w * r; A[ci]![m]! -= w * r; };
    for (let i = 1; i < n; i++) { rowsFor(ord[i - 1]!, ord[i]!); if (i > 1) rowsFor(ord[i - 2]!, ord[i]!); }
    for (let i = 0; i < m; i++) A[i]![i]! += 1e-9;
    if (m) A[0]![0]! += 1; // hold the first group still
    const sh = gauss(A); pos[ax] = off.map((o, i) => o + sh[c[i]!]!);
    const lo = Math.min(...pos[ax]); pos[ax] = pos[ax].map((v) => v - lo);
  }
  const P = new Map<string, Pt>(), group = new Map<string, { x: number; y: number }>();
  for (const j of s.joints) { P.set(j.id, { x: pos.x[varOf.x.get(j.id)!]!, y: pos.y[varOf.y.get(j.id)!]! }); group.set(j.id, { x: firm.x[varOf.x.get(j.id)!]!, y: firm.y[varOf.y.get(j.id)!]! }); }
  const assumed = new Set<string>();
  for (const w of s.walls) {
    const a = by.get(w.a)!, b = by.get(w.b)!, p = P.get(w.a)!, q = P.get(w.b)!, ga = group.get(w.a)!, gb = group.get(w.b)!, told2 = w.dir === "a" && dims.some((d) => d.axis === "along" && used.has(d.id) && ((d.a === w.a && d.b === w.b) || (d.a === w.b && d.b === w.a)));
    if (!told2 && ((w.dir !== "v" && ga.x !== gb.x) || (w.dir !== "h" && ga.y !== gb.y))) assumed.add(w.id);
    if ((w.dir !== "v" && (b.x - a.x) * (q.x - p.x) < 0) || (w.dir !== "h" && (b.y - a.y) * (q.y - p.y) < 0)) issues.push({ id: `f${w.id}`, kind: "flipped", wall: w.id, at: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, text: "The written sizes turn this wall back on itself. One of the sizes around it is wrong or tied to the wrong wall." });
  }
  if (s.stated) for (const d of dims) if (used.has(d.id) || issues.some((i) => i.dim === d.id)) {
    const p = by.get(d.a)!, q = by.get(d.b)!, l = (d.axis === "x" ? Math.abs(p.x - q.x) : d.axis === "y" ? Math.abs(p.y - q.y) : Math.hypot(p.x - q.x, p.y - q.y)) * s.stated.inPerPx - (d.axis === "along" ? 0 : half(d, d.axis)), e = l - d.inches;
    if (Math.abs(e) > Math.max(4, d.inches * 0.03)) issues.push({ id: `s${d.id}`, kind: "scale", dim: d.id, at: { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }, off: e, text: `Written ${fmtInches(d.inches)}, but it scales to ${fmtInches(l, 1)} at ${s.stated.text}. The written size is used. If many are off by the same share, the copy was shrunk or the scale is wrong.` });
  }
  // one line per undimensioned distance, not one per wall
  const told = new Set<string>();
  if (scaleFrom !== "none") for (const w of s.walls) if (assumed.has(w.id)) {
    const ax = w.dir === "h" ? "x" : w.dir === "v" ? "y" : "a", key = `${ax}|${[varOf[ax === "y" ? "y" : "x"].get(w.a), varOf[ax === "y" ? "y" : "x"].get(w.b)].sort().join()}`; if (told.has(key)) continue; told.add(key);
    const p = P.get(w.a)!, q = P.get(w.b)!, a = by.get(w.a)!, b = by.get(w.b)!, l = clearLength(s, w, P, thick);
    issues.push({ id: `a${w.id}`, kind: "assumed", wall: w.id, at: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, text: `${w.dir === "h" ? "Level" : w.dir === "v" ? "Upright" : "Slanted"} wall with no size: about ${fmtInches(s.measure === "inside" && w.dir !== "a" ? l : Math.hypot(p.x - q.x, p.y - q.y), 1)} from ${s.stated ? "the drawing's scale" : "how it is drawn"}.` });
  }
  for (const l of s.loose) issues.push({ id: `l${l.id}`, kind: "loose", loose: l.id, at: { x: l.x, y: l.y }, text: `"${l.text}" was read but doesn't clearly belong to a wall. Pick the wall it measures, or drop it.` });
  const w = { conflict: 0, flipped: 1, nosize: 2, scale: 3, assumed: 4, loose: 5, thickness: 6 };
  issues.sort((a, b) => w[a.kind] - w[b.kind] || Math.abs(b.off ?? 0) - Math.abs(a.off ?? 0));
  return { pos: P, thick, assumed, used, issues, group, inPerPx: k, scaleFrom };
}

/** Length of a level or upright wall between the faces of the walls at its ends. */
export function clearLength(s: Sketch, w: Wall, pos: Map<string, Pt>, thick: Map<string, number>): number {
  const p = pos.get(w.a)!, q = pos.get(w.b)!, across = (j: string) => Math.max(0, ...s.walls.filter((o) => o.id !== w.id && (o.a === j || o.b === j) && o.dir !== w.dir).map((o) => thick.get(o.id) ?? 0)) / 2;
  return Math.hypot(p.x - q.x, p.y - q.y) - across(w.a) - across(w.b);
}

function gauss(A: number[][]): number[] {
  const n = A.length; for (let c = 0; c < n; c++) { let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r]![c]!) > Math.abs(A[p]![c]!)) p = r; [A[c], A[p]] = [A[p]!, A[c]!]; const d = A[c]![c]!; if (Math.abs(d) < 1e-12) continue; for (let r = 0; r < n; r++) if (r !== c) { const f = A[r]![c]! / d; if (f) for (let k = c; k <= n; k++) A[r]![k]! -= f * A[c]![k]!; } }
  return A.map((r, i) => (Math.abs(r[i]!) < 1e-12 ? 0 : r[n]! / r[i]!));
}
