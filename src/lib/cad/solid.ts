/** The drawing standing up: every line with a height becomes a wall, for the 3D view. Inches, z up. */
import { triangles } from "./brep";
import { edges3, insPt, type P3, extents, polar, shapes, sweep, visible, type Drawing, type Ent, type Pt } from "./model";

export type Mesh = { /** x y z nx ny nz r g b, three corners at a time */ tris: number[]; /** x y z r g b, two ends at a time */ lines: number[]; box: { c: [number, number, number]; r: number }; tall: number };
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number];
/** Cuts a flat closed shape into triangles. */
export function earcut(p: Pt[]): [Pt, Pt, Pt][] {
  const area = p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]!; return s + a.x * b.y - b.x * a.y; }, 0), v = area < 0 ? [...p].reverse() : [...p], out: [Pt, Pt, Pt][] = [], X = (a: Pt, b: Pt, c: Pt) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x); let guard = v.length * v.length + 10;
  while (v.length > 3 && guard-- > 0) { let cut = false; for (let i = 0; i < v.length; i++) { const a = v[(i + v.length - 1) % v.length]!, b = v[i]!, c = v[(i + 1) % v.length]!, k = X(a, b, c); if (k <= 1e-12) { if (Math.abs(k) <= 1e-12) { v.splice(i, 1); cut = true; break; } continue; } if (v.some((q) => q !== a && q !== b && q !== c && X(a, b, q) > 1e-12 && X(b, c, q) > 1e-12 && X(c, a, q) > 1e-12)) continue; out.push([a, b, c]); v.splice(i, 1); cut = true; break; } if (!cut) break; } if (v.length === 3) out.push([v[0]!, v[1]!, v[2]!]); return out;
}
export function meshOf(d: Drawing, fmt: (n: number) => string, wall = 0): Mesh {
  const m: Mesh = { tris: [], lines: [], box: { c: [0, 0, 0], r: 100 }, tall: 0 }, color = new Map(d.layers.map((l) => [l.name, l.color])), list = visible(d); let top = 0;
  const side = (a: Pt, b: Pt, z0: number, z1: number, c: [number, number, number]) => { const L = Math.hypot(b.x - a.x, b.y - a.y); if (L < 1e-9) return; const n = [(b.y - a.y) / L, (a.x - b.x) / L, 0]; for (const [p, z] of [[a, z0], [b, z0], [b, z1], [a, z0], [b, z1], [a, z1]] as [Pt, number][]) m.tris.push(p.x, p.y, z, ...n, ...c); }, seg = (a: Pt, za: number, b: Pt, zb: number, c: [number, number, number]) => m.lines.push(a.x, a.y, za, ...c, b.x, b.y, zb, ...c), flat = (pts: Pt[], z: number, c: [number, number, number]) => { for (const t of earcut(pts)) for (const p of t) m.tris.push(p.x, p.y, z, 0, 0, 1, ...c); };
  const real = (e: Ent, P: (p: P3) => P3, c: [number, number, number], deep = 0) => {
    if (e.t === "ins" && deep < 9) { const q = insPt(e), k = Math.abs(e.sx), base = e.z ?? 0; for (const x of e.b.ents) if (x.t === "solid" || x.t === "ins") real(x, (p) => { const w = q({ x: p[0], y: p[1] }); return P([w.x, w.y, base + p[2] * k]); }, x.layer === "0" ? c : rgb(color.get(x.layer) ?? "#111827"), deep + 1); return; }
    if (e.t !== "solid" || m.tris.length > 2e7) return; const soft = c.map((v) => 0.55 + v * 0.45); m.tall++; for (const f of e.faces) for (const t of triangles(e, f)) { const q = t.map(P) as [P3, P3, P3], u = [0, 1, 2].map((i) => q[1][i]! - q[0][i]!), v = [0, 1, 2].map((i) => q[2][i]! - q[0][i]!), n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!], L = Math.hypot(...n) || 1; for (const p of q) m.tris.push(...p, ...n.map((x) => x / L), ...soft); }
    for (const l of edges3(e)) l.slice(1).forEach((b, i) => { const A = P(l[i]!), B = P(b); m.lines.push(...A, ...c, ...B, ...c); top = Math.max(top, A[2], B[2]); });
  };
  const go = (e: Ent) => { if (e.t === "solid" || e.t === "ins") real(e, (p) => p, rgb(color.get(e.layer) ?? "#111827")); if (e.t === "solid") return;
    const c = rgb(color.get(e.layer) ?? "#111827"), z = e.z ?? 0, ht = e.ht || (wall && /WALL/i.test(e.layer) && (e.t === "line" || e.t === "pline") ? wall : 0), soft = c.map((v) => 0.55 + v * 0.45) as [number, number, number]; if (m.lines.length > 6e6) return;
    for (const s of shapes(e, fmt)) {
      if (s.k === "text") continue; const loops: { p: Pt[]; closed: boolean }[] = s.k === "path" ? [{ p: s.pts, closed: s.closed }] : s.k === "fill" ? s.loops.map((p) => ({ p, closed: true })) : s.k === "circle" ? [{ p: Array.from({ length: 48 }, (_, i) => polar(s.c, s.r, i * 7.5)), closed: true }] : [{ p: Array.from({ length: 33 }, (_, i) => polar(s.c, s.r, s.a0 + (sweep(s) * i) / 32)), closed: false }];
      for (const { p, closed } of loops) { const q = closed ? [...p, p[0]!] : p; for (let i = 1; i < q.length; i++) { const a = q[i - 1]!, b = q[i]!; seg(a, z, b, z, c); if (ht) { side(a, b, z, z + ht, soft); seg(a, z + ht, b, z + ht, c); if (p.length < 20 || i % 12 === 0) { seg(a, z, a, z + ht, c); if (!closed && i === q.length - 1) seg(b, z, b, z + ht, c); } } } if (ht && closed && e.layer !== "A-WALL") flat(p, z + ht, soft); }
      if (ht) { m.tall++; top = Math.max(top, z + ht); }
    }
  };
  list.forEach(go); const b = extents(list); if (b) m.box = { c: [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, top / 2], r: Math.max(1, Math.hypot(b.x1 - b.x0, b.y1 - b.y0, top) / 2) }; return m;
}
