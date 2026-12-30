/**
 * Stands and racks built from strut pieces: posts, rails and the boxes they hold, seen from the front.
 * Everything snaps to the channel's slots so each bolt lands in one. Inches, x to the right, y up from the floor.
 *
 * Slotted channel: 1-1/8" x 9/16" slots, 2" on center, the first one 1" from a factory end. A 1/2" bolt has 9/32" of play each way.
 * Joint limit: Unistrut 1/2" channel nut in 12 gauge channel, 1,500 lb resistance to slip.
 */
import { CHANNEL, fmtIn, type Channel, type Check, type Cut, type Part, type Prim } from "./strut";

export const SLOT = 2, FIRST = 1, PLAY = 0.28, SLIP_LB = 1500, HALF = 0.8125;
export type Post = { id: string; /** center */ x: number; /** bottom */ y: number; len: number };
export type Rail = { id: string; /** left end */ x: number; /** center */ y: number; len: number };
export type Gear = { id: string; name: string; /** left */ x: number; /** bottom */ y: number; w: number; h: number; lb: number };
export type Base = "floor" | "wall" | "deck" | "roof";
export type Build = { posts: Post[]; rails: Rail[]; boxes: Gear[]; base: Base; /** Refit the strut whenever a box changes. */ auto: boolean; /** One post, or two and more. */ single: boolean; joint: "bolt" | "fitting"; braces: boolean; /** Floor to structure above, for `deck`. */ clearIn: number };
export const BASE_LABEL: Record<Base, string> = { floor: "Bolted to the floor", wall: "On a wall", deck: "Floor to structure above", roof: "On roof support blocks" };
/** Typical outside sizes and weights. They vary by maker, so each one can be changed. */
export const GEAR: { name: string; w: number; h: number; lb: number }[] = [
  { name: "30 A disconnect", w: 7, h: 12, lb: 10 }, { name: "60 A disconnect", w: 9, h: 17, lb: 18 }, { name: "100 A disconnect", w: 12, h: 23, lb: 35 }, { name: "200 A disconnect", w: 17, h: 30, lb: 65 }, { name: "400 A disconnect", w: 24, h: 46, lb: 130 },
  { name: "Panelboard", w: 20, h: 44, lb: 95 }, { name: "Meter socket", w: 11, h: 19, lb: 15 }, { name: "Motor starter", w: 9, h: 15, lb: 20 }, { name: "Drive (VFD)", w: 10, h: 20, lb: 40 },
  { name: "12 x 12 box", w: 12, h: 12, lb: 15 }, { name: "16 x 16 box", w: 16, h: 16, lb: 25 }, { name: "24 x 24 box", w: 24, h: 24, lb: 60 }, { name: "36 x 36 box", w: 36, h: 36, lb: 130 }];

let n = 0; const id = () => `p${Date.now().toString(36)}${(n++).toString(36)}`;
const near = (v: number, to: number) => Math.round(v / to) * to, upTo = (v: number, to: number) => Math.ceil(v / to - 1e-9) * to, r8 = (v: number) => Math.round(v * 8) / 8;
export const newId = id;

/** How far a post's center is from the middle of the closest slot in this rail, inches. */
export function slotMiss(r: Rail, x: number): number { const d = x - r.x - FIRST; return d - Math.round(d / SLOT) * SLOT; }
export const meets = (r: Rail, p: Post) => p.x >= r.x + 0.75 - 1e-6 && p.x <= r.x + r.len - 0.75 + 1e-6 && r.y >= p.y - 1e-6 && r.y <= p.y + p.len + 1e-6;
export const holds = (r: Rail, g: Gear) => r.y >= g.y - 1e-6 && r.y <= g.y + g.h + 1e-6 && Math.min(r.x + r.len, g.x + g.w) - Math.max(r.x, g.x) >= Math.min(2, g.w / 2);

/** Slides a rail the short way so its slots sit over the posts. */
export function seat(b: Build, r: Rail): Rail { const p = b.posts.find((q) => meets(r, q)); return p ? { ...r, x: r8(r.x + slotMiss(r, p.x)) } : r; }

/** Rebuilds posts and rails around the boxes: two rails behind each box, shared where boxes line up, and posts far enough out to clear them. */
export function fit(b: Build): Build {
  if (!b.boxes.length) return b;
  const x0 = Math.min(...b.boxes.map((g) => g.x)), x1 = Math.max(...b.boxes.map((g) => g.x + g.w)), mid = (x0 + x1) / 2, ys: number[] = [];
  // each box wants a rail in its top quarter and one in its bottom quarter; one rail serves every box whose quarters overlap
  const want = b.boxes.flatMap((g) => { const inset = Math.min(g.h / 4, g.h > 16 ? 3 : 2), q = Math.max(inset, g.h / 4), t = g.y + g.h; return g.h < 7 ? [{ lo: g.y + 1, hi: t - 1, at: g.y + g.h / 2 }] : [{ lo: t - q, hi: t - Math.min(1.5, inset), at: t - inset }, { lo: g.y + Math.min(1.5, inset), hi: g.y + q, at: g.y + inset }]; }).sort((p, q) => p.hi - q.hi);
  while (want.length) { const pt = want[0]!.hi, hit = want.filter((w) => w.lo <= pt + 1e-6), lo = Math.max(...hit.map((w) => w.lo)), hi = Math.min(...hit.map((w) => w.hi)); ys.push(r8(Math.min(hi, Math.max(lo, hit.reduce((n, w) => n + w.at, 0) / hit.length)))); for (const w of hit) want.splice(want.indexOf(w), 1); }
  ys.sort((p, q) => q - p); const keepR = [...b.rails].sort((p, q) => q.y - p.y), keepP = [...b.posts].sort((p, q) => p.x - q.x);
  let posts: Post[] = [], left: number, len: number;
  if (b.base === "wall") { len = upTo(x1 - x0 + 4, SLOT); left = r8(mid - len / 2); }
  else if (b.single) { len = upTo(Math.max(10, x1 - x0) - 2, 4) + 2; left = r8(mid - len / 2); posts = [{ id: keepP[0]?.id ?? id(), x: r8(left + len / 2), y: 0, len: 0 }]; } // 4k + 2 long, so a slot sits dead center
  else { const span = upTo(x1 - x0 + 2, SLOT), bays = Math.max(1, Math.ceil(span / 48 - 1e-9)); len = span + 2 * FIRST; left = r8(mid - len / 2); posts = Array.from({ length: bays + 1 }, (_, i) => ({ id: keepP[i]?.id ?? id(), x: r8(left + FIRST + near((span * i) / bays, SLOT)), y: 0, len: 0 })); }
  const top = b.base === "deck" ? b.clearIn : upTo(Math.max(...ys) + 1, SLOT);
  return { ...b, posts: posts.map((p) => ({ ...p, len: top })), rails: ys.map((y, i) => ({ id: keepR[i]?.id ?? id(), x: left, y, len })) };
}
/** A plain box is named for its size, so the name follows when the size changes. */
export const sized = (g: Gear): Gear => (/^[\d.]+ x [\d.]+ box$/.test(g.name) ? { ...g, name: `${g.w} x ${g.h} box` } : g);
export const refit = (b: Build): Build => (b.auto ? fit(b) : b);

/** Pulls one side of the whole stand. Sides move in slot steps, so bolts still land in slots. The top lifts the boxes and rails and lengthens the posts. */
export function stretch(b: Build, side: "left" | "right" | "up", by: number): Build {
  if (side === "up") {
    const low = Math.min(...b.rails.map((r) => r.y - HALF), ...b.boxes.map((g) => g.y), Infinity), d = Math.max(Number.isFinite(low) ? -low + (b.base === "wall" ? 0 : 1) : 0, near(by, 1)); if (!d) return b;
    return { ...b, posts: b.base === "deck" ? b.posts : b.posts.map((p) => ({ ...p, len: Math.max(4, p.len + d) })), rails: b.rails.map((r) => ({ ...r, y: r8(r.y + d) })), boxes: b.boxes.map((g) => ({ ...g, y: r8(g.y + d) })) };
  }
  const s = side === "right" ? 1 : -1, ps = [...b.posts].sort((p, q) => (p.x - q.x) * s), outer = ps[ps.length - 1], anchor = ps[0], lines = b.rails;
  if (!lines.length && ps.length < 2) return b;
  const short = Math.min(...lines.map((r) => r.len), ps.length > 1 ? Math.abs(outer!.x - anchor!.x) : Infinity), d = Math.max(near(by * s, SLOT), 4 - short); if (!d) return b;
  const edge = Math.max(...lines.map((r) => (s > 0 ? r.x + r.len : -r.x))), rails = lines.map((r) => ((s > 0 ? r.x + r.len : -r.x) > edge - 4 ? { ...r, x: s > 0 ? r.x : r8(r.x - d), len: r8(r.len + d) } : r));
  // with one post it stays put; otherwise the outer one follows and the ones between spread out evenly, a slot at a time
  const posts = ps.length < 2 ? b.posts : b.posts.map((p) => { const i = ps.indexOf(p); if (!i) return p; const span = Math.abs(outer!.x - anchor!.x) + d; return { ...p, x: r8(anchor!.x + s * (i === ps.length - 1 ? span : near((span * i) / (ps.length - 1), SLOT))) }; });
  return { ...b, auto: false, posts, rails };
}

export type Edit = { piece: string; grip: "move" | "a" | "b" };
/** Moves a piece, or one end of it, from where it was when the drag began. Grip a is the left or bottom end, b the right or top. */
export function dragPiece(b: Build, e: Edit, dx: number, dy: number): Build {
  const g = b.boxes.find((q) => q.id === e.piece);
  if (g) { const q = e.grip === "move" ? { ...g, x: g.x + near(dx, 1), y: Math.max(0, g.y + near(dy, 1)) } : sized({ ...g, w: Math.max(4, g.w + near(dx, 1)), h: Math.max(4, g.h + near(dy, 1)) }); return refit({ ...b, boxes: b.boxes.map((k) => (k.id === g.id ? q : k)) }); }
  const r = b.rails.find((q) => q.id === e.piece);
  if (r) {
    const step = near(dx, SLOT); let q = r; if (e.grip === "move") q = seat(b, { ...r, x: r.x + step, y: Math.max(HALF, r.y + near(dy, 1)) }); else if (e.grip === "a") { const d = Math.min(step, r.len - 4); q = { ...r, x: r.x + d, len: r.len - d }; } else q = { ...r, len: Math.max(4, r.len + step) };
    return { ...b, auto: false, rails: b.rails.map((k) => (k.id === r.id ? q : k)) };
  }
  const p = b.posts.find((q) => q.id === e.piece); if (!p) return b;
  let q = p; if (e.grip === "move") { q = { ...p, x: p.x + near(dx, 1) }; const on = b.rails.find((k) => meets(k, q)); if (on) q = { ...q, x: r8(q.x - slotMiss(on, q.x)) }; } else if (e.grip === "a") { const d = Math.max(-p.y, Math.min(near(dy, 1), p.len - 4)); q = { ...p, y: p.y + d, len: p.len - d }; } else q = { ...p, len: Math.max(4, p.len + near(dy, 1)) };
  return { ...b, auto: false, posts: b.posts.map((k) => (k.id === p.id ? q : k)) };
}
export function addBox(b: Build, g: { name: string; w: number; h: number; lb: number }): { b: Build; id: string } {
  const last = [...b.boxes].sort((p, q) => q.x + q.w - (p.x + p.w))[0], top = last ? last.y + last.h : Math.max(g.h + 12, ...b.rails.map((r) => r.y + 3)), mid = b.rails[0] ? b.rails[0].x + b.rails[0].len / 2 : 0, q: Gear = { ...g, id: id(), x: last ? last.x + last.w + 4 : r8(mid - g.w / 2), y: Math.max(0, r8(top - g.h)) };
  return { b: refit({ ...b, boxes: [...b.boxes, q] }), id: q.id };
}
export function addRail(b: Build): { b: Build; id: string } { const low = [...b.rails].sort((p, q) => p.y - q.y)[0], ps = [...b.posts].sort((p, q) => p.x - q.x), q: Rail = low ? { ...low, id: id(), y: Math.max(HALF, low.y >= 8 ? low.y - 6 : Math.max(...b.rails.map((r) => r.y)) + 6) } : ps.length ? { id: id(), x: ps[0]!.x - FIRST, y: ps[0]!.len / 2, len: Math.max(12, ps[ps.length - 1]!.x - ps[0]!.x + 2) } : { id: id(), x: 0, y: 36, len: 24 }; return { b: { ...b, auto: false, rails: [...b.rails, q] }, id: q.id }; }
export function addPost(b: Build): { b: Build; id: string } { const ps = [...b.posts].sort((p, q) => p.x - q.x), last = ps[ps.length - 1], q: Post = last ? { ...last, id: id(), x: last.x + 24 } : { id: id(), x: b.rails[0] ? b.rails[0].x + FIRST : 0, y: 0, len: Math.max(48, ...b.rails.map((r) => r.y + 1)) }; return { b: { ...b, auto: false, posts: [...b.posts, q] }, id: q.id }; }
export const removePiece = (b: Build, pid: string): Build => (b.boxes.some((g) => g.id === pid) ? refit({ ...b, boxes: b.boxes.filter((g) => g.id !== pid) }) : { ...b, auto: false, posts: b.posts.filter((p) => p.id !== pid), rails: b.rails.filter((r) => r.id !== pid) });

const blank = (o: Partial<Build> = {}): Build => ({ posts: [], rails: [], boxes: [], base: "floor", auto: true, single: false, joint: "bolt", braces: false, clearIn: 120, ...o });
const row = (names: string[], top: number, o: Partial<Build> = {}): Build => { let x = 0; const boxes = names.map((nm): Gear => { const g = GEAR.find((q) => q.name === nm)!, q = { ...g, id: id(), x, y: top - g.h }; x += g.w + 4; return q; }); return fit(blank({ boxes, ...o })); };
/** Boxes side by side, tops lined up, with the strut fitted around them. */
export const standFor = (gear: { name: string; w: number; h: number; lb: number }[], top: number, o: Partial<Build> = {}): Build => { let x = 0; const boxes = gear.map((g): Gear => { const q = { ...g, id: id(), x, y: Math.max(0, top - g.h) }; x += g.w + 4; return q; }); return fit(blank({ boxes, ...o })); };
export const STARTERS: { key: string; label: string; make: () => Build }[] = [
  { key: "stand", label: "Box stand, two posts", make: () => row(["24 x 24 box"], 60) },
  { key: "one", label: "Disconnect on one post", make: () => row(["60 A disconnect"], 60, { single: true, joint: "fitting" }) },
  { key: "row", label: "Row of disconnects", make: () => row(["60 A disconnect", "60 A disconnect", "100 A disconnect"], 66) },
  { key: "panel", label: "Panel stand with braces", make: () => row(["Panelboard", "200 A disconnect"], 72, { braces: true }) },
  { key: "wall", label: "Wall rack for boxes", make: () => row(["16 x 16 box", "16 x 16 box", "12 x 12 box"], 66, { base: "wall" }) },
  { key: "deck", label: "Stand from floor to deck", make: () => row(["Panelboard"], 72, { base: "deck" }) },
  { key: "roof", label: "Roof stand on blocks", make: () => row(["60 A disconnect"], 36, { base: "roof", braces: true }) },
  { key: "blank", label: "Empty frame", make: () => blank({ auto: false, posts: [{ id: id(), x: 1, y: 0, len: 48 }, { id: id(), x: 25, y: 0, len: 48 }], rails: [{ id: id(), x: 0, y: 47, len: 26 }, { id: id(), x: 0, y: 24, len: 26 }] }) }];

export function bounds(b: Build): { x0: number; x1: number; y0: number; y1: number } {
  const xs = [...b.posts.flatMap((p) => [p.x - HALF, p.x + HALF]), ...b.rails.flatMap((r) => [r.x, r.x + r.len]), ...b.boxes.flatMap((g) => [g.x, g.x + g.w])], ys = [...b.posts.flatMap((p) => [p.y, p.y + p.len]), ...b.rails.flatMap((r) => [r.y - HALF, r.y + HALF]), ...b.boxes.flatMap((g) => [g.y, g.y + g.h])];
  if (!xs.length) return { x0: 0, x1: 24, y0: 0, y1: 48 }; return { x0: Math.min(...xs), x1: Math.max(...xs), y0: b.base === "wall" ? Math.min(...ys) : Math.min(0, ...ys), y1: Math.max(...ys) };
}
/** Where a wall rail is anchored: through slots, near each end and no more than 24" apart. */
export function wallHoles(r: Rail): number[] { const slots = Math.max(1, Math.floor((r.len - FIRST - 0.56) / SLOT + 1e-9) + 1), a = r.x + FIRST, reach = (slots - 1) * SLOT, k = Math.max(1, Math.ceil(reach / 24 - 1e-9)); return reach ? Array.from({ length: k + 1 }, (_, i) => a + near((reach * i) / k, SLOT)) : [a]; }

export type Loads = Check & { rails: { id: string; pct: number; lb: number }[]; posts: { id: string; lb: number }[]; joints: { lb: number }[]; perAnchor: number };
export function checkBuild(b: Build, ch: Channel): Loads {
  const C = CHANNEL[ch], own = C.lbFt / 12, warnings: string[] = [], postLb = new Map(b.posts.map((p) => [p.id, (p.len * own)])), rails: Loads["rails"] = [], joints: Loads["joints"] = [], on = new Map(b.boxes.map((g) => [g.id, b.rails.filter((r) => holds(r, g)).length])); let worst = 0, sag = 0, sagSpan = 1, perAnchor = 0, slips = 0;
  for (const r of b.rails) {
    // everything as small weights along the rail: its own, and an even share of each box spread over its width
    const lumps: { x: number; w: number }[] = [], N = 48; for (let i = 0; i < N; i++) lumps.push({ x: r.x + (r.len * (i + 0.5)) / N, w: (r.len * own) / N });
    for (const g of b.boxes) if (holds(r, g)) { const a = Math.max(g.x, r.x), z = Math.min(g.x + g.w, r.x + r.len); for (let i = 0; i < N; i++) lumps.push({ x: a + ((z - a) * (i + 0.5)) / N, w: g.lb / on.get(g.id)! / N }); }
    const lb = lumps.reduce((s, q) => s + q.w, 0), ps = b.base === "wall" ? [] : b.posts.filter((p) => meets(r, p)).sort((p, q) => p.x - q.x), at = b.base === "wall" ? wallHoles(r) : ps.map((p) => p.x), R = at.map(() => 0); let m = 0;
    if (!at.length) { rails.push({ id: r.id, pct: 0, lb }); continue; }
    const last = at.length - 1, low = lumps.filter((q) => q.x < at[0]!), high = lumps.filter((q) => q.x > at[last]!), arm = (l: typeof lumps, x: number) => l.reduce((s, q) => s + q.w * Math.abs(q.x - x), 0), sum = (l: typeof lumps) => l.reduce((s, q) => s + q.w, 0), mL = arm(low, at[0]!), mR = arm(high, at[last]!);
    R[0]! += sum(low); R[last]! += sum(high); m = Math.max(mL, mR); if (last) { const s0 = at[1]! - at[0]!, s1 = at[last]! - at[last - 1]!; R[0]! += mL / s0; R[1]! -= mL / s0; R[last]! += mR / s1; R[last - 1]! -= mR / s1; }
    for (let i = 0; i < last; i++) { const s = at[i + 1]! - at[i]!, bay = lumps.filter((q) => q.x >= at[i]! && q.x <= at[i + 1]!), Rb = bay.reduce((v, q) => v + (q.w * (q.x - at[i]!)) / s, 0), Ra = sum(bay) - Rb; R[i]! += Ra; R[i + 1]! += Rb; for (const q of bay) m = Math.max(m, bay.reduce((v, k) => (k.x < q.x ? v - k.w * (q.x - k.x) : v), Ra * (q.x - at[i]!))); const d = (5 * sum(bay) * s ** 3) / (384 * 29.5e6 * C.inertia); if (d / s > sag / sagSpan) { sag = d; sagSpan = s; } }
    const span = Math.max(24, ...at.slice(1).map((x, i) => x - at[i]!)), pct = m / (C.moment * (ch === "double" ? 1 : Math.max(0.7, 1 - (span - 24) * 0.005))); worst = Math.max(worst, pct); rails.push({ id: r.id, pct: Math.round(pct * 100), lb });
    if (b.base === "wall") perAnchor = Math.max(perAnchor, ...R); else ps.forEach((p, i) => { postLb.set(p.id, postLb.get(p.id)! + R[i]!); joints.push({ lb: R[i]! }); if (Math.abs(R[i]!) > SLIP_LB) slips++; });
  }
  const f = (g: Gear) => `${g.name} (${fmtIn(g.w)} x ${fmtIn(g.h)})`, off = b.base === "wall" ? [] : b.rails.flatMap((r) => b.posts.filter((p) => meets(r, p) && Math.abs(slotMiss(r, p.x)) > PLAY)), loose = b.base === "wall" ? [] : b.rails.filter((r) => !b.posts.some((p) => meets(r, p)));
  if (worst > 1) warnings.push(`A rail is overloaded (${Math.round(worst * 100)}% of the channel's rating). Add a post, or use heavier channel.`); else if (sag > sagSpan / 240) warnings.push(`A rail would sag about ${sag.toFixed(2)}", more than 1/240 of its span.`);
  if (slips) warnings.push(`${slips} joint${slips > 1 ? "s carry" : " carries"} more than ${SLIP_LB.toLocaleString("en-US")} lb, the most a 1/2" channel nut holds without slipping. Add a rail or a post.`);
  if (loose.length) warnings.push(`${loose.length} rail${loose.length > 1 ? "s don't" : " doesn't"} touch a post.`); if (off.length) warnings.push(`${off.length} bolt${off.length > 1 ? "s miss" : " misses"} the slots. Slide the rail or post until it lines up, or plan to drill.`);
  for (const g of b.boxes) { const k = on.get(g.id)!; if (!k) warnings.push(`${f(g)} isn't on a rail.`); else if (k === 1 && g.h >= 7) warnings.push(`${f(g)} is on only one rail. Add one near its other end.`); }
  if (b.base !== "wall" && b.posts.length === 1 && b.joint === "bolt" && b.rails.length) warnings.push("With one post, a single bolt lets each rail turn. Choose fittings at the crossings.");
  if ((b.base === "floor" || b.base === "roof") && !b.braces && b.posts.some((p) => p.len > 36)) warnings.push("Nothing stops this from rocking front to back. Turn on back braces, or tie it to a wall.");
  const rl = b.rails.reduce((s, r) => s + r.len * own, 0), totalLb = b.boxes.reduce((s, g) => s + g.lb, 0) + rl + (b.base === "wall" ? 0 : b.posts.reduce((s, p) => s + p.len * own, 0)), posts = b.base === "wall" ? [] : [...b.posts].sort((p, q) => p.x - q.x).map((p) => ({ id: p.id, lb: postLb.get(p.id)! }));
  const j = Math.max(0, ...joints.map((q) => q.lb)), notes = [`Boxes weigh ${Math.round(b.boxes.reduce((s, g) => s + g.lb, 0))} lb. The whole thing is about ${Math.round(totalLb)} lb.`, `The hardest working rail is at ${Math.round(worst * 100)}% of the channel's rating.`, ...(posts.length ? [`Posts carry ${posts.map((p) => Math.round(p.lb)).join(", ")} lb, left to right.`, `The heaviest joint holds ${Math.round(j)} lb of the ${SLIP_LB.toLocaleString("en-US")} lb a 1/2" channel nut is rated for.`] : b.rails.length ? [`The heaviest wall anchor holds ${Math.round(perAnchor)} lb straight down.`] : [])];
  return { totalLb, rodLb: 0, rod: null, channelPct: Math.round(worst * 100), deflectionIn: sag, warnings, notes, rails, posts, joints, perAnchor };
}

/** Length of one back brace: from two thirds up the post to the floor at 45 degrees. */
export const braceIn = (p: Post) => upTo(((p.len * 2) / 3) * Math.SQRT2, 1);
export function partsBuild(b: Build, ch: Channel, endCaps: boolean): { parts: Part[]; cuts: Cut[]; hours: number } {
  const C = CHANNEL[ch], what = `Strut ${C.label}`, cuts: Cut[] = [], parts: Part[] = [], wall = b.base === "wall", posts = wall ? [] : b.posts, cut = (lenIn: number, qty = 1) => { const h = cuts.find((c) => c.lenIn === lenIn); if (h) h.qty += qty; else cuts.push({ what, lenIn, qty }); }, add = (name: string, qty: number, price: number) => { if (qty > 0) parts.push({ name, unit: "ea", qty, price }); };
  posts.forEach((p) => cut(p.len)); b.rails.forEach((r) => cut(r.len)); const braced = b.braces && (b.base === "floor" || b.base === "roof") ? posts : []; braced.forEach((p) => cut(braceIn(p))); cuts.sort((p, q) => q.lenIn - p.lenIn);
  const ft = cuts.reduce((s, c) => s + (c.lenIn * c.qty) / 12, 0); if (ft) parts.push({ name: what, unit: "ft", qty: ft, price: C.price });
  const j = wall ? 0 : b.rails.reduce((s, r) => s + posts.filter((p) => meets(r, p)).length, 0), per = b.joint === "fitting" ? 3 : 1, small = b.boxes.filter((g) => g.lb <= 50).length * 4, big = b.boxes.filter((g) => g.lb > 50).length * 4;
  if (b.base === "roof") add("Rooftop support block", posts.length, 32); else if (posts.length) { const ends = b.base === "deck" ? 2 : 1; add("Post base, 4-hole", posts.length * ends, 14); add('Floor anchor 1/2"', posts.length * 4, 2.2); if (ends === 2) add('Overhead anchor 1/2"', posts.length * 4, 2.4); }
  if (b.joint === "fitting") add("Crossing fitting, U-shape", j, 5.6);
  add("45-degree fitting", braced.length * 2, 5.2); if (b.base === "floor") add('Brace anchor 1/2"', braced.length, 2.2);
  const half = j * per + braced.length * 3; add('Hex bolt 1/2" x 15/16"', half, 0.45); add('Channel nut 1/2" with spring', half, 1.1); if (b.joint === "bolt") add('Square washer 1/2"', j, 0.75);
  if (wall) add("Wall anchor with washer", b.rails.reduce((s, r) => s + wallHoles(r).length, 0), 1.6);
  add('Box bolt 1/4" x 1", washer and channel nut', small, 1.35); add('Box bolt 3/8" x 1", washer and channel nut', big, 1.75);
  if (endCaps) add("End cap", b.rails.length * 2 + (b.base === "deck" ? 0 : posts.length), 0.6);
  const anchors = parts.filter((p) => /anchor/i.test(p.name)).reduce((s, p) => s + p.qty, 0), cutsN = cuts.reduce((s, c) => s + c.qty, 0); // mounting the strut only, not the boxes
  return { parts, cuts, hours: Math.round((0.2 + cutsN * 0.06 + j * per * 0.05 + anchors * 0.08 + braced.length * 0.15 + posts.length * 0.08) * 100) / 100 };
}
export const describeBuild = (b: Build): string => { const c = new Map<string, number>(); for (const g of b.boxes) c.set(g.name, (c.get(g.name) ?? 0) + 1); const z = bounds(b), w = b.rails.length ? Math.max(...b.rails.map((r) => r.x + r.len)) - Math.min(...b.rails.map((r) => r.x)) : z.x1 - z.x0; return `${b.base === "wall" ? "Wall rack" : b.base === "deck" ? "Floor to deck stand" : b.base === "roof" ? "Roof stand" : "Floor stand"}, ${fmtIn(w)} wide x ${fmtIn(b.base === "wall" ? z.y1 - z.y0 : z.y1)} high${c.size ? `, for ${[...c].map(([k, v]) => (v > 1 ? `(${v}) ${k}` : k)).join(", ")}` : ""}${b.braces && (b.base === "floor" || b.base === "roof") && b.posts[0] ? `. Back brace behind each post, 45 degrees, ${fmtIn(braceIn(b.posts[0]))}` : ""}`; };

/** The front view, y down from the top. `bare` leaves out the dimensions, for the builder's own screen. */
export function drawBuild(b: Build, bare = false): { x0: number; y0: number; w: number; h: number; prims: Prim[]; /** drawing y for a height off the floor */ top: number } {
  const z = bounds(b), P: Prim[] = [], top = z.y1, Y = (v: number) => top - v, size = Math.max(0.9, Math.max(z.x1 - z.x0, z.y1 - z.y0) / 32), wall = b.base === "wall", posts = wall ? [] : b.posts;
  if (!wall) { P.push({ t: "rect", x: z.x0 - 5, y: Y(0), w: z.x1 - z.x0 + 10, h: 1.2, fill: "ground" }); if (b.base === "deck") P.push({ t: "rect", x: z.x0 - 5, y: Y(b.clearIn) - 1.2, w: z.x1 - z.x0 + 10, h: 1.2, fill: "ground" }); }
  for (const p of posts) { P.push({ t: "rect", x: p.x - HALF, y: Y(p.y + p.len), w: 2 * HALF, h: p.len, fill: "steel" }, { t: "line", x1: p.x - 0.44, y1: Y(p.y + p.len), x2: p.x - 0.44, y2: Y(p.y), thin: true }, { t: "line", x1: p.x + 0.44, y1: Y(p.y + p.len), x2: p.x + 0.44, y2: Y(p.y), thin: true }); if (b.base === "roof") P.push({ t: "rect", x: p.x - 5, y: Y(p.y) - 3, w: 10, h: 3, fill: "ground" }); else { P.push({ t: "rect", x: p.x - 3, y: Y(p.y) - 0.5, w: 6, h: 0.5, fill: "steel" }); if (b.base === "deck") P.push({ t: "rect", x: p.x - 3, y: Y(p.y + p.len), w: 6, h: 0.5, fill: "steel" }); } }
  for (const r of b.rails) {
    P.push({ t: "rect", x: r.x, y: Y(r.y + HALF), w: r.len, h: 2 * HALF, fill: "steel" }); const at = wall ? wallHoles(r) : posts.filter((p) => meets(r, p)).map((p) => p.x);
    for (let x = r.x + FIRST; x <= r.x + r.len - 0.56 + 1e-6; x += SLOT) P.push({ t: "rect", x: x - 0.5625, y: Y(r.y) - 0.28, w: 1.125, h: 0.5625, fill: "box" });
    for (const x of at) P.push({ t: "circle", x, y: Y(r.y), r: 0.42 });
  }
  for (const g of b.boxes) { P.push({ t: "rect", x: g.x, y: Y(g.y + g.h), w: g.w, h: g.h, fill: "box" }); const words = g.name.split(" "), lines: string[] = []; const fs = Math.min(size, g.h / 5, g.w / 5); for (const w of words) { const c = lines[lines.length - 1]; if (c !== undefined && (c.length + w.length + 1) * fs * 0.55 < g.w - 1) lines[lines.length - 1] = `${c} ${w}`; else lines.push(w); } lines.push(`${fmtIn(g.w)} x ${fmtIn(g.h)}`); lines.forEach((s, i) => P.push({ t: "text", x: g.x + g.w / 2, y: Y(g.y + g.h / 2) + (i - (lines.length - 1) / 2) * fs * 1.3, s, size: Math.min(fs, (g.w - 0.6) / (s.length * 0.55)) })); }
  if (bare) return { x0: z.x0 - 6, y0: -8, w: z.x1 - z.x0 + 12, h: z.y1 - z.y0 + 14, prims: P, top };
  const dim = (x1: number, y1: number, x2: number, y2: number, s: string) => { const v = Math.abs(x2 - x1) < 1e-6; P.push({ t: "line", x1, y1, x2, y2, thin: true }); for (const [x, y] of [[x1, y1], [x2, y2]] as const) P.push({ t: "line", x1: x - (v ? size * 0.45 : 0), y1: y - (v ? 0 : size * 0.45), x2: x + (v ? size * 0.45 : 0), y2: y + (v ? 0 : size * 0.45), thin: true }); P.push({ t: "text", x: (x1 + x2) / 2 + (v ? size * 0.9 : 0), y: (y1 + y2) / 2 + (v ? 0 : size * 0.9), s, size, turn: v }); };
  const low = Y(z.y0) + (wall ? 1 : 1.8) + size, ps = [...posts].sort((p, q) => p.x - q.x); let row2 = low;
  if (ps.length > 1) { ps.slice(1).forEach((p, i) => dim(ps[i]!.x, low, p.x, low, fmtIn(p.x - ps[i]!.x))); row2 = low + size * 2.4; }
  const rx0 = Math.min(...b.rails.map((r) => r.x)), rx1 = Math.max(...b.rails.map((r) => r.x + r.len)); if (b.rails.length) dim(rx0, row2, rx1, row2, `${fmtIn(rx1 - rx0)} rails`);
  const hs = [...new Set(b.rails.map((r) => r.y))].sort((p, q) => p - q); let k = 0, prev = wall ? hs.shift() ?? 0 : 0; const X = z.x1 + (b.base === "roof" ? 5 : 3) + size; for (const v of hs) { if (v - prev < 0.5) continue; dim(X, Y(v), X, Y(prev), fmtIn(v - prev)); prev = v; k++; }
  const X2 = X + (k ? size * 2.4 : 0), tall = ps.length ? Math.max(...ps.map((p) => p.y + p.len)) : 0; if (tall) dim(X2, Y(tall), X2, Y(0), `${fmtIn(tall)} post`);
  const x0 = z.x0 - 6; return { x0, y0: -2.5, w: X2 + size * 1.8 - x0, h: row2 + size * 1.8 + 2.5, prims: P, top };
}

export function cleanBuild(v: unknown): Build {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>, num = (x: unknown, d: number, lo: number, hi: number) => (typeof x === "number" && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d), seen = new Set<string>();
  const list = (x: unknown) => (Array.isArray(x) ? x.slice(0, 60) : []).filter((q): q is Record<string, unknown> => !!q && typeof q === "object" && typeof (q as { x?: unknown }).x === "number" && Number.isFinite((q as { x: number }).x)), key = (x: unknown) => { const s = typeof x === "string" && x.length < 60 && !seen.has(x) ? x : id(); seen.add(s); return s; };
  return { posts: list(o["posts"]).map((p) => ({ id: key(p["id"]), x: num(p["x"], 0, -2000, 2000), y: num(p["y"], 0, 0, 480), len: num(p["len"], 48, 2, 480) })), rails: list(o["rails"]).map((p) => ({ id: key(p["id"]), x: num(p["x"], 0, -2000, 2000), y: num(p["y"], 24, 0, 480), len: num(p["len"], 24, 2, 480) })),
    boxes: list(o["boxes"]).map((p) => ({ id: key(p["id"]), name: typeof p["name"] === "string" ? p["name"].slice(0, 60) : "Box", x: num(p["x"], 0, -2000, 2000), y: num(p["y"], 0, 0, 480), w: num(p["w"], 12, 1, 240), h: num(p["h"], 12, 1, 240), lb: num(p["lb"], 0, 0, 20000) })),
    base: (Object.keys(BASE_LABEL) as Base[]).find((k) => k === o["base"]) ?? "floor", auto: o["auto"] === true, single: o["single"] === true, joint: o["joint"] === "fitting" ? "fitting" : "bolt", braces: o["braces"] === true, clearIn: num(o["clearIn"], 120, 12, 480) };
}
