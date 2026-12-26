import { dilate, simplify, traceContour, type Raster } from "../rasterfill";
import { rectify, inferOpenings, type TextBit } from "./detect";
import { guessLaundry, inferRooms, roomSeeds, siblingNames, type Seed } from "./grow";
import type { LabelPrefs } from "./labelmemory";
import type { Opening, Pt, Room } from "./types";

/**
 * Rooms on a plan whose walls are drawn as solid bands (filled gray or black), which most drafting programs do. A wall is ink that stays solid
 * for the width of a stud wall: dimension lines, lettering, fixtures and notes never are, so none of them can shape a room. Gaps between two
 * wall ends in line with each other are the windows, cased openings and garage doors, and are closed. What is left closed is a room. Labels
 * name the rooms, and an open space with two names is cut where it is narrowest. Returns null when the walls are not solid.
 */
export type BandRead = { rooms: Room[]; labelled: number; seeds: number };
const C = 8; // cells per foot
type Gap = { x0: number; y0: number; x1: number; y1: number; flat: boolean; len: number; /** a wall end that stops in the open, not against a crossing wall */ free: boolean };

const erode = (m: Uint8Array, w: number, h: number, r: number) => { const v = new Uint8Array(m.length); for (let i = 0; i < m.length; i++) v[i] = m[i] ? 0 : 1; const d = dilate(v, w, h, r); for (let i = 0; i < d.length; i++) d[i] = d[i] ? 0 : 1; return d; };

/** Solid bands on a grid of C cells per foot. */
export function solidWalls(img: Raster, ppf: number, dark = 200): { m: Uint8Array; w: number; h: number } {
  const { w, h, data } = img, ink = new Uint8Array(w * h);
  for (let i = 0; i < ink.length; i++) if (0.3 * data[i * 4] + 0.59 * data[i * 4 + 1] + 0.11 * data[i * 4 + 2] < dark) ink[i] = 1;
  const r = Math.max(1, Math.round(0.09 * ppf)), solid = dilate(erode(ink, w, h, r), w, h, r);
  const gw = Math.max(1, Math.floor((w / ppf) * C)), gh = Math.max(1, Math.floor((h / ppf) * C)), k = ppf / C, m = new Uint8Array(gw * gh);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { let n = 0, t = 0; for (let j = Math.floor(y * k); j < (y + 1) * k && j < h; j++) for (let i = Math.floor(x * k); i < (x + 1) * k && i < w; i++) { t++; n += solid[j * w + i]; } if (n * 2 >= t) m[y * gw + x] = 1; }
  return { m, w: gw, h: gh };
}

/** Number each connected area of cells where `on` is true. */
function parts(on: (i: number) => boolean, w: number, h: number) {
  const id = new Int32Array(w * h), box: { n: number; x0: number; y0: number; x1: number; y1: number; edge: boolean }[] = [{ n: 0, x0: 0, y0: 0, x1: 0, y1: 0, edge: false }], q = new Int32Array(w * h);
  for (let s = 0; s < id.length; s++) {
    if (id[s] || !on(s)) continue; const k = box.length, b = { n: 0, x0: w, y0: h, x1: 0, y1: 0, edge: false }; box.push(b); let a = 0, e = 0; q[e++] = s; id[s] = k;
    while (a < e) { const i = q[a++], x = i % w, y = (i - x) / w; b.n++; if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x; if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y; if (!x || !y || x === w - 1 || y === h - 1) b.edge = true;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) if (j >= 0 && !id[j] && on(j)) { id[j] = k; q[e++] = j; } }
  }
  return { id, box };
}

/** Gaps between two wall ends that line up, up to `max` feet. A wall that only crosses the line does not count as an end. */
function gapsOf(m: Uint8Array, w: number, h: number, post: Uint8Array, max: number): Gap[] {
  const out: Gap[] = [], long = Math.round(0.65 * C), lim = max * C;
  for (const flat of [true, false]) {
    const N = flat ? h : w, L = flat ? w : h, at = (n: number, t: number) => (flat ? n * w + t : t * w + n); let live: { a: number; b: number; n0: number; n1: number }[] = [];
    const close = (g: { a: number; b: number; n0: number; n1: number }) => {
      if (g.n1 - g.n0 < 1 && !post[at(g.n0, g.a - 1)] && !post[at(g.n0, g.b + 1)]) return; // a porch post may only just line up with the wall
      const side = (t: number, n: number) => t >= 0 && t < L && n >= 0 && n < N && !!m[at(n, t)], open = (t: number) => ![3, 4, 5].some((k) => side(t, g.n0 - k)) && ![3, 4, 5].some((k) => side(t, g.n1 + k)), free = !!post[at(g.n0, Math.max(0, g.a - 1))] || !!post[at(g.n0, Math.min(L - 1, g.b + 1))] || open(g.a - 2) || open(g.b + 2);
      out.push(flat ? { x0: g.a, x1: g.b, y0: g.n0, y1: g.n1, flat, free, len: (g.b - g.a + 1) / C } : { x0: g.n0, x1: g.n1, y0: g.a, y1: g.b, flat, free, len: (g.b - g.a + 1) / C }); };
    for (let n = 0; n < N; n++) {
      const runs: { a: number; b: number }[] = []; for (let t = 0, s = -1; t <= L; t++) { const v = t < L && m[at(n, t)]; if (v && s < 0) s = t; else if (!v && s >= 0) { runs.push({ a: s, b: t - 1 }); s = -1; } }
      const ok = (r: { a: number; b: number }) => r.b - r.a + 1 >= long || !!post[at(n, r.a)], next: typeof live = [];
      for (let k = 1; k < runs.length; k++) { const A = runs[k - 1], B = runs[k], a = A.b + 1, b = B.a - 1; if (b - a + 1 > lim || b - a + 1 < 3 || !ok(A) || !ok(B)) continue;
        const g = live.find((q) => Math.abs(q.a - a) <= 4 && Math.abs(q.b - b) <= 4); if (g) { g.n1 = n; g.a = Math.min(g.a, a); g.b = Math.max(g.b, b); next.push(g); live = live.filter((q) => q !== g); } else next.push({ a, b, n0: n, n1: n }); }
      live.forEach(close); live = next;
    }
    live.forEach(close);
  }
  return out;
}

const SMALL = new Set(["bath", "halfbath", "closet", "laundry", "foyer", "hall", "utility"]), BIG = new Set(["bedroom", "garage", "living", "family", "kitchen", "dining", "office", "basement"]);

export function readBands(img: Raster, texts: TextBit[], ftPerPx: number, o: { origin?: Pt; prefs?: LabelPrefs; /** drawn doors, in feet */ doors?: Pt[] } = {}): BandRead | null {
  const origin = o.origin ?? { x: 0, y: 0 }, ppf = 1 / ftPerPx; if (ppf < 10) return null; // too coarse to tell a wall from a line
  const { m: raw, w, h } = solidWalls(img, ppf), wallsParts = parts((i) => !!raw[i], w, h), m = new Uint8Array(raw.length), post = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) { const b = wallsParts.box[wallsParts.id[i]]; if (!raw[i]) continue; const bw = (b.x1 - b.x0 + 1) / C, bh = (b.y1 - b.y0 + 1) / C, isPost = Math.min(bw, bh) >= 0.45 && Math.max(bw, bh) <= 1.3 && b.n >= 0.75 * bw * bh * C * C; if (Math.max(bw, bh) >= 1 || isPost) m[i] = 1; if (isPost) post[i] = 1; }
  const gaps = gapsOf(m, w, h, post, 18), fill = (g: Gap, v = 2) => { const c: number[] = []; for (let y = g.y0; y <= g.y1; y++) for (let x = g.x0; x <= g.x1; x++) if (!m[y * w + x]) { m[y * w + x] = v; c.push(y * w + x); } return c; };
  const used: Gap[] = []; for (const g of gaps) if (g.len <= 9 && g.free) { fill(g); used.push(g); }
  // the house is the biggest connected run of walls: schedules, title blocks and the next drawing over are not part of it
  const joined = parts((i) => !!m[i], w, h), house = joined.box.slice(1).sort((a, b) => (b.x1 - b.x0) * (b.y1 - b.y0) - (a.x1 - a.x0) * (a.y1 - a.y0))[0];
  if (!house || (house.x1 - house.x0) / C < 16 || (house.y1 - house.y0) / C < 16) return null;
  const pad = 14 * C, inHouse = (x: number, y: number) => x >= house.x0 - pad && x <= house.x1 + pad && y >= house.y0 - pad && y <= house.y1 + pad;
  type S = Seed & { cx: number; cy: number };
  const seeds: S[] = roomSeeds(texts, o.prefs).map((s) => ({ ...s, cx: Math.round((s.x / ppf) * C), cy: Math.round((s.y / ppf) * C) })).filter((s) => s.cx >= 0 && s.cy >= 0 && s.cx < w && s.cy < h && inHouse(s.cx, s.cy));
  if (seeds.length < 3) return null;
  let R = parts((i) => !m[i], w, h);
  const near = (cx: number, cy: number, ft: number, want: (id: number) => boolean) => { let best = { id: 0, d: Infinity, x: cx, y: cy }; const r = Math.round(ft * C); for (let y = Math.max(0, cy - r); y <= Math.min(h - 1, cy + r); y++) for (let x = Math.max(0, cx - r); x <= Math.min(w - 1, cx + r); x++) { const id = R.id[y * w + x], d = Math.hypot(x - cx, y - cy); if (id && d < best.d && d <= r && want(id)) best = { id, d, x, y }; } return best; };
  const at = (s: S) => near(s.cx, s.cy, 1.5, () => true).id;
  let homes0 = seeds.map(at), tested = 0; const tabled = (q: S) => q.cx < house.x0 - 10 * C || q.cx > house.x1 + 10 * C || q.cy < house.y0 - 10 * C || q.cy > house.y1 + 10 * C;
  // wider gaps (a garage door, a porch between posts, a beam between two rooms) only close where that puts a name in a room of its own
  for (const g of gaps.filter((q) => (q.len > 9 || !q.free) && q.len >= 5 && q.x1 >= house.x0 - pad && q.x0 <= house.x1 + pad && q.y1 >= house.y0 - pad && q.y0 <= house.y1 + pad).sort((a, b) => a.len - b.len)) {
    // only a gap that crosses a space holding a name nearby can matter; renumbering the whole sheet for each of the others is what takes time
    const mx = (g.x0 + g.x1) >> 1, my = (g.y0 + g.y1) >> 1, here = R.id[my * w + mx]; if (!here) continue; const in2 = seeds.filter((_, i) => homes0[i] === here), out0 = R.box[here].edge;
    if (out0 ? !g.free && g.len <= 9 : in2.length < 2) continue;
    if (!in2.some((q) => Math.abs(q.cx - mx) < 18 * C && Math.abs(q.cy - my) < 18 * C && (!out0 || !tabled(q)))) continue;
    if (++tested > 150) break;
    const before = R, was = seeds.map(at), cells = fill(g); R = parts((i) => !m[i], w, h); const now = seeds.map(at);
    const good = seeds.some((_, i) => before.box[was[i]]?.edge && now[i] && !R.box[now[i]].edge) || seeds.some((_, i) => seeds.some((__, j) => i < j && was[i] === was[j] && now[i] !== now[j] && !R.box[now[i]].edge && !R.box[now[j]].edge));
    if (good) { used.push(g); homes0 = now; } else { for (const i of cells) m[i] = 0; R = before; }
  }
  const inside = (id: number) => id > 0 && !R.box[id].edge, sf = (id: number) => R.box[id].n / (C * C);
  // a name that did not fit in its room is written next door: BATH in the bedroom beside it, ENTRY in the garage
  const own = new Map<number, S[]>(), put = (id: number, s: S) => (own.get(id) ?? own.set(id, []).get(id)!).push(s);
  const homes = seeds.map(at), named = new Set(homes.filter(inside));
  const order = seeds.map((s, i) => ({ s, i })).sort((a, b) => Number(SMALL.has(a.s.type)) - Number(SMALL.has(b.s.type)));
  for (const { s, i } of order) {
    let id = homes[i]; const others = seeds.filter((q, j) => j !== i && homes[j] === id);
    if (inside(id) && SMALL.has(s.type) && others.some((q) => BIG.has(q.type))) {
      const free = near(s.cx, s.cy, 5.5, (k) => k !== id && inside(k) && !named.has(k) && sf(k) >= 12 && sf(k) <= 220);
      const alt = free.id ? free : s.type === "foyer" && others.some((q) => q.type === "garage") ? near(s.cx, s.cy, 6, (k) => k !== id && inside(k)) : null;
      if (alt?.id) { id = alt.id; named.add(id); put(id, { ...s, cx: alt.x, cy: alt.y }); continue; }
    }
    if (!inside(id)) { const n = near(s.cx, s.cy, 2.5, (k) => inside(k) && !named.has(k) && sf(k) >= 12); if (n.id) { named.add(n.id); put(n.id, { ...s, cx: n.x, cy: n.y }); } continue; }
    const n = near(s.cx, s.cy, 1.5, (k) => k === id); put(id, { ...s, cx: n.x, cy: n.y });
  }
  // cut an open space with two names where it is narrowest between them
  type Reg = { cells: Uint8Array; n: number; seed?: S }; const regs: Reg[] = [], cuts: { p: Pt; len: number }[] = [], seen = new Int32Array(w * h), queue = new Int32Array(w * h); let mark = 0, merged = 0;
  const split = (cells: Uint8Array, ss: S[]) => {
    let n = 0; for (let i = 0; i < cells.length; i++) n += cells[i];
    if (ss.length > 8) merged += ss.length - 1;
    if (ss.length < 2 || ss.length > 8) { regs.push({ cells, n, seed: ss[0] }); return; }
    let done: { side: Uint8Array; p: Pt; len: number } | null = null, bestCost = Infinity;
    for (let i = 0; i < ss.length; i++) for (let j = i + 1; j < ss.length; j++) {
      const a = ss[i], b = ss[j], cand: { flat: boolean; c: number; s: number; e: number; cost: number }[] = [];
      for (const flat of [true, false]) {
        const lo = Math.min(flat ? a.cy : a.cx, flat ? b.cy : b.cx) + 6, hi = Math.max(flat ? a.cy : a.cx, flat ? b.cy : b.cx) - 6, L = flat ? w : h, cell = (c: number, t: number) => cells[flat ? c * w + t : t * w + c]; let prev = -1;
        const total = (c: number) => { let k = 0; for (let t = 0; t < L; t++) k += cell(c, t); return k; }; if (hi - lo < 1) continue;
        for (let c = lo; c <= hi; c++) { const tt = total(c), corner = prev >= 0 && Math.abs(tt - prev) > 1.2 * C; prev = tt;
          for (let t = 0, s = -1; t <= L; t++) { const v = t < L && cell(c, t); if (v && s < 0) s = t; else if (!v && s >= 0) { cand.push({ flat, c, s, e: t - 1, cost: (t - s) / C - (corner ? 0.8 : 0) + (0.6 * Math.abs(c - (lo + hi) / 2)) / Math.max(1, hi - lo) }); s = -1; } } }
      }
      cand.sort((p, q) => p.cost - q.cost); let tries = 0;
      for (const k of cand) {
        if (k.cost >= bestCost || tries > 60) break; if ((k.e - k.s) / C < 1.5) continue; tries++;
        const start = a.cy * w + a.cx, step = k.flat ? 1 : w, w0 = k.flat ? k.c * w + k.s : k.s * w + k.c, len = k.e - k.s; if (!cells[start]) continue;
        mark++; for (let t = 0; t <= len; t++) seen[w0 + t * step] = mark; if (seen[start] === mark) continue; // the cut itself counts as visited, so the fill stops at it
        let cnt = 1, u = 0; queue[0] = start; seen[start] = mark; const goal = b.cy * w + b.cx; let met = false;
        while (u < cnt) { const z = queue[u++], x = z % w; if (z === goal) { met = true; break; } for (const v of [x > 0 ? z - 1 : -1, x < w - 1 ? z + 1 : -1, z - w, z + w]) if (v >= 0 && v < cells.length && cells[v] && seen[v] !== mark) { seen[v] = mark; queue[cnt++] = v; } }
        if (met) continue; const side = new Uint8Array(cells.length); for (let t = 0; t < cnt; t++) side[queue[t]] = 1;
        const min = 14 * C * C; if (cnt < min || n - cnt < min) continue;
        bestCost = k.cost; done = { side, p: k.flat ? { x: (k.s + k.e) / 2, y: k.c } : { x: k.c, y: (k.s + k.e) / 2 }, len: (k.e - k.s + 1) / C }; break;
      }
    }
    if (!done) { regs.push({ cells, n, seed: ss.slice().sort((p, q) => Number(SMALL.has(p.type)) - Number(SMALL.has(q.type)))[0] }); merged += ss.length - 1; return; }
    const { side, p, len } = done, rest = new Uint8Array(cells.length); for (let i = 0; i < cells.length; i++) rest[i] = cells[i] && !side[i] ? 1 : 0; cuts.push({ p, len });
    split(side, ss.filter((s) => side[s.cy * w + s.cx])); split(rest, ss.filter((s) => !side[s.cy * w + s.cx]));
  };
  for (let id = 1; id < R.box.length; id++) {
    const b = R.box[id]; if (b.edge || b.x1 < house.x0 - pad || b.x0 > house.x1 + pad || b.y1 < house.y0 - pad || b.y0 > house.y1 + pad) continue;
    const ss = own.get(id) ?? []; if (!ss.length) { // a linen closet is only a few square feet: it counts when a door opens into it
      const thin = Math.min(b.x1 - b.x0, b.y1 - b.y0); if (thin < 1.4 * C || b.n < 3.5 * C * C) continue;
      if ((b.n < 8 * C * C || thin < 1.6 * C) && !(o.doors ?? []).some((d) => { const x = (d.x - origin.x) * C, y = (d.y - origin.y) * C; return x > b.x0 - 6 && x < b.x1 + 6 && y > b.y0 - 6 && y < b.y1 + 6; })) continue;
    }
    const cells = new Uint8Array(w * h); for (let i = 0; i < cells.length; i++) if (R.id[i] === id) cells[i] = 1; split(cells, ss);
  }
  const labelled = regs.filter((r) => r.seed).length; 
  // Trust it only when the walls did the work: walls too thin to be solid leave rooms run together, which shows as names left without a room
  // of their own or as many cuts through open space. The other reader handles those plans.
  const within = seeds.filter((q) => q.cx > house.x0 && q.cx < house.x1 && q.cy > house.y0 && q.cy < house.y1).length;
  if (merged || labelled < 3 || labelled < 0.8 * within || cuts.length > Math.max(2, 0.3 * labelled)) return null;
  // BEDROOM and its number are often read as two scraps
  const numbered = (n: string, q: S) => { if (!/^bed\s?room$/i.test(n)) return n; const t = texts.find((b) => /^#\s*\d/.test(b.str) && Math.abs(b.y - q.y) < (b.h ?? 12) && b.x > q.x && b.x - q.x < 14 * (b.h ?? 12)); return t ? `${n} #${/\d/.exec(t.str)![0]}` : n; };
  const count = new Map<string, number>(), rooms: Room[] = []; let k = 0;
  for (const r of regs) {
    const cl = erode(dilate(r.cells, w, h, 2), w, h, 2), ring = simplify(traceContour(erodeSpurs(cl, w, h), w, h), 0.3 * C); if (ring.length < 3) continue;
    const poly = rectify(ring.map((p) => ({ x: (p.x + 0.5) / C + origin.x, y: (p.y + 0.5) / C + origin.y })), 0.45), area = r.n / (C * C), xs = poly.map((p) => p.x), ys = poly.map((p) => p.y), bw = Math.max(...xs) - Math.min(...xs), bh = Math.max(...ys) - Math.min(...ys);
    const type = r.seed?.type ?? (Math.min(bw, bh) <= 6 && Math.max(bw, bh) >= 7 && area >= 25 ? "hall" : area < 45 ? "closet" : "other"), base = r.seed ? numbered(cleanName(r.seed.text), r.seed) : type === "hall" ? "Hall" : type === "closet" ? "Closet" : `Room ${++k}`;
    const c = (count.get(base) ?? 0) + 1; count.set(base, c); rooms.push({ id: `r${rooms.length + 1}`, name: c > 1 ? `${base} ${c}` : base, type, poly, openings: [], src: r.seed?.text });
  }
  // a small space with doors on two of its walls is a passage, not a closet
  for (const r of rooms) if (r.type === "closet" && !r.src) { const es = new Set((o.doors ?? []).map((d) => onWall(r, d, 2)?.edge).filter((e) => e != null)); if (es.size >= 2) { r.type = "hall"; r.name = "Hall"; } }
  const spot = (g: Gap): Pt => ({ x: (g.x0 + g.x1 + 1) / 2 / C + origin.x, y: (g.y0 + g.y1 + 1) / 2 / C + origin.y });
  for (const g of used) { const p = spot(g), hit = rooms.map((r) => ({ r, o: onWall(r, p, g.len) })).filter((q) => q.o) as { r: Room; o: Opening }[];
    if (hit.length >= 2) for (const q of hit.slice(0, 2)) q.r.openings.push({ ...q.o, kind: "opening", ...(hit.some((z) => z.r.type === "closet" && z.r !== q.r) ? { toCloset: true } : {}) });
    else if (hit.length === 1 && hit[0].r.type === "garage" && g.len >= 7) hit[0].r.openings.push({ ...hit[0].o, kind: "garage-overhead" }); }
  for (const c of cuts) for (const r of rooms) { const o2 = onWall(r, { x: c.p.x / C + origin.x, y: c.p.y / C + origin.y }, c.len); if (o2) r.openings.push({ ...o2, kind: "opening", open: true }); }
  return { rooms: inferOpenings(guessLaundry(inferRooms(siblingNames(rooms)))), labelled, seeds: seeds.length };
}
/** Drop slivers thinner than half a foot (the slot beside a door jamb), keeping the room. */
function erodeSpurs(m: Uint8Array, w: number, h: number): Uint8Array { const t = dilate(erode(m, w, h, 2), w, h, 2); let n = 0, k = 0; for (let i = 0; i < m.length; i++) { n += m[i]; k += t[i] && m[i] ? 1 : 0; } if (k < 0.7 * n) return m; const p = parts((i) => !!t[i], w, h), big = p.box.reduce((b, q, i) => (q.n > (p.box[b]?.n ?? 0) ? i : b), 0), out = new Uint8Array(m.length); for (let i = 0; i < m.length; i++) if (p.id[i] === big) out[i] = 1; return out; }
/** Lettering read off a picture picks up stray marks: "9/Dinette", "Coy. Porch". */
const cleanName = (s: string) => s.replace(/^[^A-Za-z]*\/\s*/, "").replace(/\bcoy\./i, "Cov.").replace(/["'|_]+$/g, "").replace(/(#\s*\d)\d$/, "$1").trim().toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
function onWall(r: Room, p: Pt, len: number): Opening | null {
  let best: { e: number; t: number; d: number; L: number } | null = null;
  for (let e = 0; e < r.poly.length; e++) { const a = r.poly[e], b = r.poly[(e + 1) % r.poly.length], L = Math.hypot(b.x - a.x, b.y - a.y); if (L < Math.min(1.5, len)) continue; const t = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / L; if (t < 0 || t > L) continue; const d = Math.abs((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) / L; if (d < 0.9 && (!best || d < best.d)) best = { e, t, d, L }; }
  if (!best) return null; const wd = Math.min(len, best.L); return { edge: best.e, offset: Math.max(0, Math.min(best.L - wd, best.t - wd / 2)), width: wd, kind: "opening" };
}
