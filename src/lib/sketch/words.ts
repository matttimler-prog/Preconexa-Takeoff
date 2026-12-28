import { parseScaleText } from "../scaledetect";
import type { RawDim, RawSize } from "./assemble";
import { parseBySize, parseInches } from "./feetinches";
import { onSeg, type Pt } from "./model";

/** Lettering with where it sits on the straightened picture. `dir` is the way it runs. */
export type Word = { text: string; x0: number; y0: number; x1: number; y1: number; conf: number; dir: "h" | "v" };
export type Sorted = { dims: RawDim[]; sizes: RawSize[]; rooms: { name: string; p: Pt }[]; scale: { text: string; feetPerPaperInch: number } | null };
/** What the reader commonly does to lettered sizes: O for 0, l for 1, a lost foot mark in front of a dash. Only text that is otherwise a size is touched. */
export function mendSize(t: string): string {
  const s = t.trim().replace(/[|]/g, "").replace(/^[^\dOolI]+|[.,:;_]+$/g, ""); if (!/\d/.test(s) || /[A-HJ-NP-Zabcdefghjkmpqrstuvwyz]/.test(s.replace(/\b(ft|in|x|feet|inches)\b/gi, ""))) return t;
  return s.replace(/[Oo]/g, "0").replace(/[lI]/g, "1").replace(/\*|°/g, "'").replace(/^(\d{1,3})\s*["']?\s*-\s*(\d{1,2})\s*(["']{1,2})$/, (_, f: string, i: string) => `${f}'-${i}"`);
}
const mid = (w: Word): Pt => ({ x: (w.x0 + w.x1) / 2, y: (w.y0 + w.y1) / 2 });

/** Sort lettering into wall sizes, room sizes, room names and the scale note. Nothing is made up: what fits none of these is left out. */
export function sortWords(words: Word[], dimLines: { a: Pt; b: Pt }[], box: { x0: number; y0: number; x1: number; y1: number }, size: number): Sorted {
  const out: Sorted = { dims: [], sizes: [], rooms: [], scale: null }, used = new Set<Word>();
  for (const dir of ["h", "v"] as const) {
    const l = words.filter((w) => w.dir === dir), along = (w: Word) => (dir === "h" ? [w.x0, w.x1] : [w.y0, w.y1]) as [number, number], over = (w: Word) => (dir === "h" ? [w.y0, w.y1] : [w.x0, w.x1]) as [number, number], rows: Word[][] = [];
    for (const w of [...l].sort((a, b) => along(a)[0] - along(b)[0])) { const [o0, o1] = over(w), h = o1 - o0, r = rows.find((q) => { const p = q[q.length - 1]!, [a0, a1] = over(p); return along(w)[0] - along(p)[1] < Math.max(h, a1 - a0) * 1.6 && Math.min(o1, a1) - Math.max(o0, a0) > Math.min(h, a1 - a0) * 0.4; }); if (r) r.push(w); else rows.push([w]); }
    for (const r of rows) {
      const whole = r.map((w) => w.text).join(" "), sc = /=|scale/i.test(whole) ? parseScaleText(whole.replace(/^.*scale\s*:?\s*/i, "")) : null; if (sc) { out.scale ??= { text: whole.replace(/^.*scale\s*:?\s*/i, ""), feetPerPaperInch: sc }; r.forEach((w) => used.add(w)); continue; }
      for (let n = r.length; n > 0; n--) for (let i = 0; i + n <= r.length; i++) {
        const c = r.slice(i, i + n); if (c.some((w) => used.has(w))) continue; const t = c.map((w) => w.text).join(" "), B: Word = { text: t, dir, conf: Math.min(...c.map((w) => w.conf)), x0: Math.min(...c.map((w) => w.x0)), y0: Math.min(...c.map((w) => w.y0)), x1: Math.max(...c.map((w) => w.x1)), y1: Math.max(...c.map((w) => w.y1)) }, at = mid(B), by = parseBySize(t) ?? parseBySize(t.split(/\s*[xX×]\s*/).map(mendSize).join(" x ")), one = parseInches(t) ?? parseInches(mendSize(t)) ?? parseInches(mendSize(t).replace(/\s/g, ""));
        if (by) { out.sizes.push({ text: t, ...by, at }); c.forEach((w) => used.add(w)); continue; }
        if (one && one >= 6) { const ln = dimLines.map((g) => ({ g, q: onSeg(at, g.a, g.b), h: Math.abs(g.a.x - g.b.x) > Math.abs(g.a.y - g.b.y) })).filter((e) => e.q.d < size * 0.035 && e.q.t > 0.12 && e.q.t < 0.88 && (e.h === (dir === "h") || dir === "h")).sort((a, b) => a.q.d - b.q.d)[0]; out.dims.push({ text: t, inches: one, at, dir: ln ? (ln.h ? "h" : "v") : dir, ...(ln ? { from: ln.g.a, to: ln.g.b } : {}) }); c.forEach((w) => used.add(w)); }
      }
      const name = r.filter((w) => !used.has(w) && w.conf >= 55 && /^[A-Za-z][A-Za-z .&/'-]*\d?$|^#?\d$/.test(w.text)); if (dir === "h" && name.length) { const p = { x: (name[0]!.x0 + name[name.length - 1]!.x1) / 2, y: (Math.min(...name.map((w) => w.y0)) + Math.max(...name.map((w) => w.y1))) / 2 }, t = name.map((w) => w.text).join(" ").replace(/[.'-]+$/, ""); if (t.replace(/[^A-Za-z]/g, "").length >= 3 && p.x > box.x0 && p.x < box.x1 && p.y > box.y0 && p.y < box.y1) out.rooms.push({ name: t, p }); }
    }
  }
  return out;
}

type Box = { x0: number; y0: number; x1: number; y1: number };
/** Marks grouped into lines of lettering, with the way each runs. */
export function letterLines(marks: Box[]): (Box & { dir: "h" | "v" })[] {
  const big = marks.map((b) => Math.max(b.x1 - b.x0, b.y1 - b.y0)).filter((v) => v > 6).sort((a, b) => a - b), H = big[Math.floor(big.length * 0.5)] ?? 0; if (!H) return [];
  const p = marks.map((_, i) => i), f = (i: number): number => (p[i] === i ? i : (p[i] = f(p[i]!))), g = H * 0.55;
  for (let i = 0; i < marks.length; i++) for (let j = i + 1; j < marks.length; j++) { const a = marks[i]!, b = marks[j]!, dx = Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1), dy = Math.max(a.y0, b.y0) - Math.min(a.y1, b.y1); if (dx < g && dy < g && !(dx > 0 && dy > 0 && dx + dy > g)) p[f(i)] = f(j); }
  const m = new Map<number, Box[]>(); marks.forEach((b, i) => { const k = f(i); (m.get(k) ?? m.set(k, []).get(k)!).push(b); });
  const whole = (l: Box[]): Box => ({ x0: Math.min(...l.map((b) => b.x0)), y0: Math.min(...l.map((b) => b.y0)), x1: Math.max(...l.map((b) => b.x1)), y1: Math.max(...l.map((b) => b.y1)) }), out: (Box & { dir: "h" | "v" })[] = [];
  for (const l of m.values()) { const b = whole(l), dir = b.x1 - b.x0 >= (b.y1 - b.y0) * 0.9 || l.length < 3 ? "h" : "v"; if (l.length < 2) continue;
    // lines of writing stacked close together are read one at a time
    const [lo, hi] = dir === "h" ? (["y0", "y1"] as const) : (["x0", "x1"] as const), rows: Box[][] = []; for (const c of [...l].sort((a, z) => a[lo] - z[lo])) { const r = rows.find((q) => { const w = whole(q); return Math.min(w[hi], c[hi]) - Math.max(w[lo], c[lo]) > (c[hi] - c[lo]) * 0.4; }); if (r) r.push(c); else rows.push([c]); }
    for (const r of rows) if (r.length > 1) out.push({ ...whole(r), dir }); }
  return out;
}
