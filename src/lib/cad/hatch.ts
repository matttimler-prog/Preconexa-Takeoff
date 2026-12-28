/** Hatch patterns, and the lines or fills they leave inside a boundary. Sizes are at scale 1, in inches, the way CAD pattern files give them. */
import type { Pt } from "../measure";

/** One family of parallel lines: angle, a point on the first, the step to the next (along, across), and dashes (minus is a gap). */
export type Fam = { a: number; x: number; y: number; dx: number; dy: number; d: number[] };
const f = (a: number, x: number, y: number, dx: number, dy: number, ...d: number[]): Fam => ({ a, x, y, dx, dy, d });
export type Pat = "SOLID" | "ANSI31" | "ANSI37" | "LINE" | "NET" | "BRICK" | "CONCRETE" | "EARTH";
export const PATTERNS: Record<Pat, { label: string; fams: Fam[] }> = {
  SOLID: { label: "Solid", fams: [] },
  ANSI31: { label: "Diagonal lines", fams: [f(45, 0, 0, 0, 0.125)] },
  ANSI37: { label: "Diagonal cross", fams: [f(45, 0, 0, 0, 0.125), f(135, 0, 0, 0, 0.125)] },
  LINE: { label: "Level lines", fams: [f(0, 0, 0, 0, 0.125)] },
  NET: { label: "Grid", fams: [f(0, 0, 0, 0, 0.125), f(90, 0, 0, 0, 0.125)] },
  BRICK: { label: "Brick or block", fams: [f(0, 0, 0, 0, 0.25), f(90, 0, 0, 0.25, 0.25, 0.25, -0.25)] },
  CONCRETE: { label: "Concrete", fams: [f(50, 0, 0, 0.37, 0.29, 0.06, -0.66), f(-5, 0.11, 0.07, 0.31, 0.33, 0.05, -0.53), f(100, 0.21, 0.02, 0.43, 0.27, 0.05, -0.57), f(0, 0.05, 0.19, 0.17, 0.21, 0.012, -0.29)] },
  EARTH: { label: "Earth", fams: [f(0, 0, 0, 0.25, 0.25, 0.25, -0.25), f(0, 0, 0.09375, 0.25, 0.25, 0.25, -0.25), f(0, 0, 0.1875, 0.25, 0.25, 0.25, -0.25), f(90, 0.03125, 0.21875, 0.25, 0.25, 0.25, -0.25), f(90, 0.125, 0.21875, 0.25, 0.25, 0.25, -0.25), f(90, 0.21875, 0.21875, 0.25, 0.25, 0.25, -0.25)] },
};
/** The nearest pattern we have to one named in another program's file. */
export function patNamed(s: string): Pat { const k = s.trim().toUpperCase(); if (k in PATTERNS) return k as Pat; if (/SOLID/.test(k)) return "SOLID"; if (/CONC|SAND|GRAV/.test(k)) return "CONCRETE"; if (/EARTH|GRASS/.test(k)) return "EARTH"; if (/B816|BRICK|BRSTD|CMU/.test(k)) return "BRICK"; if (/ANSI3[78]|CROSS/.test(k)) return "ANSI37"; if (/NET|GRID|SQUARE|ANGLE/.test(k)) return "NET"; return /LINE|HORIZ/.test(k) ? "LINE" : "ANSI31"; }

const LIMIT = 12000;
/** Where the boundary crosses a line across it, as distances along that line, in order. Inside is between each odd and even one. */
function cuts(loops: Pt[][], c: number, s: number, off: number): number[] {
  const out: number[] = []; for (const l of loops) for (let i = 0; i < l.length; i++) { const p = l[i]!, q = l[(i + 1) % l.length]!, a = -p.x * s + p.y * c - off, b = -q.x * s + q.y * c - off; if (a >= 0 === b >= 0) continue; const t = a / (a - b); out.push((p.x + (q.x - p.x) * t) * c + (p.y + (q.y - p.y) * t) * s); } return out.sort((x, y) => x - y);
}
export function hatchLines(loops: Pt[][], pat: Pat, scale: number, ang: number): [Pt, Pt][] {
  const out: [Pt, Pt][] = [], all = loops.flat(); if (all.length < 3 || !(scale > 0)) return out;
  for (const m of PATTERNS[pat].fams) {
    const r = ((m.a + ang) * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r), t = (ang * Math.PI) / 180, ox = (m.x * Math.cos(t) - m.y * Math.sin(t)) * scale, oy = (m.x * Math.sin(t) + m.y * Math.cos(t)) * scale, o0 = -ox * s + oy * c, a0 = ox * c + oy * s, step = m.dy * scale, per = m.d.reduce((q, v) => q + Math.abs(v), 0) * scale;
    let lo = Infinity, hi = -Infinity, al = Infinity, ah = -Infinity; for (const p of all) { const v = -p.x * s + p.y * c, w = p.x * c + p.y * s; lo = Math.min(lo, v); hi = Math.max(hi, v); al = Math.min(al, w); ah = Math.max(ah, w); }
    const n0 = Math.ceil((lo - o0) / step), n1 = Math.floor((hi - o0) / step); if (n1 - n0 > LIMIT || (per && ((n1 - n0) * (ah - al)) / per > LIMIT * 4)) continue;
    for (let n = n0; n <= n1; n++) {
      const off = o0 + n * step, x = cuts(loops, c, s, off + 1e-9 * step), at = (w: number): Pt => ({ x: w * c - off * s, y: w * s + off * c });
      for (let i = 0; i + 1 < x.length; i += 2) {
        const p = x[i]!, q = x[i + 1]!; if (!per) { if (q - p > 1e-9) out.push([at(p), at(q)]); } else { const st = a0 + n * m.dx * scale; let u = st + Math.floor((p - st) / per) * per; while (u < q) { for (const v of m.d) { const L = Math.abs(v) * scale; if (v > 0) { const g = Math.max(u, p), h = Math.min(u + L, q); if (h - g > 1e-9) out.push([at(g), at(h)]); } u += L; } if (out.length > LIMIT * 2) return out; } }
        if (out.length > LIMIT * 2) return out;
      }
    }
  }
  return out;
}
/** A filled area as four-cornered pieces, for files that have no real fill. Holes stay open. */
export function fillPieces(loops: Pt[][]): Pt[][] {
  const ys = [...new Set(loops.flat().map((p) => Math.round(p.y * 1e7) / 1e7))].sort((a, b) => a - b), out: Pt[][] = [];
  for (let i = 0; i + 1 < ys.length && out.length < 4000; i++) { const y0 = ys[i]!, y1 = ys[i + 1]!, ym = (y0 + y1) / 2, E: { m: number; a: number; b: number }[] = []; for (const l of loops) for (let j = 0; j < l.length; j++) { const p = l[j]!, q = l[(j + 1) % l.length]!; if (p.y > ym === q.y > ym) continue; const X = (y: number) => p.x + ((q.x - p.x) * (y - p.y)) / (q.y - p.y); E.push({ m: X(ym), a: X(y0), b: X(y1) }); } E.sort((a, b) => a.m - b.m); for (let j = 0; j + 1 < E.length; j += 2) out.push([{ x: E[j]!.a, y: y0 }, { x: E[j + 1]!.a, y: y0 }, { x: E[j + 1]!.b, y: y1 }, { x: E[j]!.b, y: y1 }]); }
  return out;
}
export const insideLoops = (loops: Pt[][], p: Pt) => { let on = false; for (const l of loops) for (let i = 0, j = l.length - 1; i < l.length; j = i++) { const a = l[i]!, b = l[j]!; if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) on = !on; } return on; };
