// Fixtures a tag doesn't name: a reflected ceiling plan often tags one fixture of a run and leaves its copies bare.
// Small drawn blocks are grouped by their outline (the sorted lengths of their sides, so turning doesn't matter);
// a tag's block is the one drawn next to it. Copies of that block with no tag of their own count as that tag.
type Seg = [number, number, number, number];
type Pt = { x: number; y: number };
export type Block = { c: Pt; w: number; h: number; lens: number[] };
export type TagPts = { tag: string; pts: Pt[] };

const len = (s: Seg) => Math.hypot(s[2] - s[0], s[3] - s[1]);

/** Small closed drawings (a fixture, a sensor) made of short lines, with nested outlines kept together. */
export function smallBlocks(segs: Seg[], opt: { maxSeg?: number; maxSize?: number } = {}): Block[] {
  const maxSeg = opt.maxSeg ?? 30, maxSize = opt.maxSize ?? 25;
  const ss = segs.filter((s) => len(s) < maxSeg && len(s) > 0.05);
  const par = ss.map((_, i) => i); const find = (i: number): number => (par[i] === i ? i : (par[i] = find(par[i]!)));
  const key = (x: number, y: number) => `${Math.round(x * 4)},${Math.round(y * 4)}`;
  const at = new Map<string, number>();
  ss.forEach((s, i) => { for (const k of [key(s[0], s[1]), key(s[2], s[3])]) { const j = at.get(k); if (j === undefined) at.set(k, i); else par[find(i)] = find(j); } });
  const groups = new Map<number, number[]>(); ss.forEach((_, i) => { const r = find(i); const g = groups.get(r); if (g) g.push(i); else groups.set(r, [i]); });
  type B = { x0: number; y0: number; x1: number; y1: number; ids: number[] };
  const bs: B[] = [...groups.values()].map((ids) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const i of ids) { const s = ss[i]!; x0 = Math.min(x0, s[0], s[2]); x1 = Math.max(x1, s[0], s[2]); y0 = Math.min(y0, s[1], s[3]); y1 = Math.max(y1, s[1], s[3]); }
    return { x0, y0, x1, y1, ids };
  }).filter((b) => b.x1 - b.x0 <= maxSize && b.y1 - b.y0 <= maxSize).sort((a, b) => (b.x1 - b.x0) * (b.y1 - b.y0) - (a.x1 - a.x0) * (a.y1 - a.y0));
  // outlines nested inside a bigger one belong to it (biggest first, so each joins its outer box)
  const out: B[] = [], grid = new Map<string, B[]>(), cell = (x: number, y: number) => `${Math.floor(x / maxSize)},${Math.floor(y / maxSize)}`;
  for (const b of bs) {
    const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2; let host: B | undefined;
    for (let dx = -1; dx <= 1 && !host; dx++) for (let dy = -1; dy <= 1 && !host; dy++) for (const o of grid.get(cell(cx + dx * maxSize, cy + dy * maxSize)) ?? []) if (b.x0 >= o.x0 - 0.5 && b.x1 <= o.x1 + 0.5 && b.y0 >= o.y0 - 0.5 && b.y1 <= o.y1 + 0.5) { host = o; break; }
    if (host) { host.ids.push(...b.ids); continue; }
    const nb = { ...b, ids: [...b.ids] }; out.push(nb); const k = cell(cx, cy); const g = grid.get(k); if (g) g.push(nb); else grid.set(k, [nb]);
  }
  return out.filter((b) => b.ids.length >= 4).map((b) => ({ c: { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 }, w: b.x1 - b.x0, h: b.y1 - b.y0, lens: b.ids.map((i) => len(ss[i]!)).sort((a, c) => a - c) }))
    .filter((b) => b.lens[b.lens.length - 1]! >= 2);
}

const same = (a: number[], b: number[], tol: number) => a.length === b.length && a.every((x, j) => Math.abs(x - b[j]!) < tol);

/**
 * Bare copies of each tag's fixture drawing. A tag's drawing is the block most of its tags sit beside (within `reach`);
 * a drawing shared by two tags is left alone, and so is a tag whose fixtures aren't drawn as small blocks.
 */
export function untaggedCopies(segs: Seg[], tags: TagPts[], opt: { reach?: number; tol?: number; blocks?: Block[] } = {}): Map<string, Pt[]> {
  const reach = opt.reach ?? 40, tol = opt.tol ?? 0.7;
  const blocks = opt.blocks ?? smallBlocks(segs);
  const out = new Map<string, Pt[]>(); if (!blocks.length) return out;
  // kinds of identical outline
  const kinds: { lens: number[]; ids: number[] }[] = [], kindOf: number[] = [];
  blocks.forEach((b, i) => { let k = kinds.findIndex((k) => same(k.lens, b.lens, tol)); if (k < 0) { k = kinds.length; kinds.push({ lens: b.lens, ids: [] }); } kinds[k]!.ids.push(i); kindOf.push(k); });
  const allTags = tags.flatMap((t) => t.pts);
  const nearest = (p: Pt, ids: number[]) => { let bi = -1, bd = reach; for (const i of ids) { const d = Math.hypot(blocks[i]!.c.x - p.x, blocks[i]!.c.y - p.y); if (d < bd) { bd = d; bi = i; } } return bi; };
  const all = blocks.map((_, i) => i);
  const own = new Map<string, number>(), owners = new Map<number, string[]>();
  for (const t of tags) {
    if (t.pts.length < 3) continue;
    const votes = new Map<number, number>();
    for (const p of t.pts) { const i = nearest(p, all); if (i >= 0) votes.set(kindOf[i]!, (votes.get(kindOf[i]!) ?? 0) + 1); }
    const best = [...votes].sort((a, b) => b[1] - a[1])[0];
    if (!best || best[1] < Math.max(3, 0.6 * t.pts.length)) continue;
    own.set(t.tag, best[0]); owners.set(best[0], [...(owners.get(best[0]) ?? []), t.tag]);
  }
  // an emergency or night-light variant (L4E beside L4) is drawn like its base, so its bare copies could be either
  const names = new Set(tags.map((t) => t.tag.toUpperCase()));
  const variant = (n: string) => { const u = n.toUpperCase(); return (/[A-Z0-9]E$|NL$/.test(u) && names.has(u.replace(/(E|NL)$/, ""))) || names.has(u + "E") || names.has(u + "NL"); };
  for (const t of tags) {
    const k = own.get(t.tag); if (k === undefined || owners.get(k)!.length > 1 || variant(t.tag)) continue;
    // a plain little square or bar is drawn for too many things to stand for one fixture
    if (kinds[k]!.lens.length < 6) continue;
    const ids = kinds[k]!.ids, used = new Set<number>();
    // each tag claims its nearest copy, closest pairs first
    const pairs: [number, number, number][] = [];
    t.pts.forEach((p, j) => { for (const i of ids) { const d = Math.hypot(blocks[i]!.c.x - p.x, blocks[i]!.c.y - p.y); if (d < reach) pairs.push([d, j, i]); } });
    pairs.sort((a, b) => a[0] - b[0]); const tj = new Set<number>();
    for (const [, j, i] of pairs) { if (tj.has(j) || used.has(i)) continue; tj.add(j); used.add(i); }
    // a tag with nothing beside it may point to its fixture from further off
    const far: [number, number, number][] = [];
    t.pts.forEach((p, j) => { if (tj.has(j)) return; for (const i of ids) { if (used.has(i)) continue; const d = Math.hypot(blocks[i]!.c.x - p.x, blocks[i]!.c.y - p.y); if (d < reach * 2.5) far.push([d, j, i]); } });
    far.sort((a, b) => a[0] - b[0]);
    for (const [, j, i] of far) { if (tj.has(j) || used.has(i)) continue; tj.add(j); used.add(i); }
    // a bare copy sitting by some other tag is that tag's business
    const bare = ids.filter((i) => !used.has(i) && !allTags.some((p) => Math.hypot(blocks[i]!.c.x - p.x, blocks[i]!.c.y - p.y) < reach * 0.5));
    if (bare.length && bare.length <= t.pts.length) out.set(t.tag, bare.map((i) => blocks[i]!.c));
  }
  return out;
}
