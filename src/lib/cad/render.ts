/** Paints a drawing on a canvas. The drafting screen and the sheet preview both use it. */
import { boxOf, LTS, LTYPES, shapes, type Drawing, type Ent, type LType, type Pt } from "./model";

export type Look = { color: Map<string, string>; off: Set<string>; lt: Map<string, LType | "">; lts: number };
export const lookOf = (d: Drawing): Look => ({ color: new Map(d.layers.map((l) => [l.name, l.color])), off: new Set(d.layers.filter((l) => !l.on).map((l) => l.name)), lt: new Map(d.layers.map((l) => [l.name, l.lt ?? ""])), lts: d.lts ?? LTS });
/** Dash lengths at a size, or none when the line is solid or too fine to show. */
export const dashOf = (lt: LType | "" | undefined, k: number, least: number): number[] => { if (!lt) return []; const d = LTYPES[lt].d.map((v) => Math.abs(v) * k); return d.reduce((a, b) => a + b, 0) < least ? [] : d.map((v) => Math.max(v, least / 10)); };
export type Scene = { /** drawing point to pixels */ at: (p: Pt) => { x: number; y: number }; k: number; box: { x0: number; y0: number; x1: number; y1: number }; fmt: (n: number) => string };
export function paint(g: CanvasRenderingContext2D, list: { e: Ent; c?: string }[], w: number, look: Look, v: Scene, mark = false) {
  const V = v.box, k = v.k; let color = "", dash = "", open = false;
  const flush = () => { if (open) { g.stroke(); open = false; } }, use = (c: string, d: number[]) => { const s = d.join(); if (c !== color || s !== dash) { flush(); color = c; g.strokeStyle = c; g.fillStyle = c; if (s !== dash && !mark) g.setLineDash(d); dash = s; } if (!open) { g.beginPath(); open = true; } }; g.lineWidth = w; if (!mark) g.setLineDash([]);
  for (const { e, c: set } of list) {
    const b = boxOf(e); if (b.x1 < V.x0 || b.x0 > V.x1 || b.y1 < V.y0 || b.y0 > V.y1) continue; const own = set ?? look.color.get(e.layer) ?? "#111827", lt = dashOf(e.lt ?? look.lt.get(e.layer), look.lts * k, 3); use(own, lt);
    if (Math.max(b.x1 - b.x0, b.y1 - b.y0) * k < 1.2) { const p = v.at({ x: b.x0, y: b.y1 }); g.rect(p.x, p.y, 0.6, 0.6); continue; }
    for (const s of shapes(e, v.fmt)) {
      if (s.on && look.off.has(s.on)) continue; const c = set ?? (s.on ? look.color.get(s.on) ?? own : own), dd = s.lt !== undefined || s.on ? dashOf(s.lt ?? (s.on ? look.lt.get(s.on) : undefined), look.lts * k, 3) : lt; use(c, dd);
      if (s.k === "text") { const px = s.h * k; if (px < 2.5) continue; flush(); const p = v.at(s.at); g.save(); g.setLineDash([]); g.translate(p.x, p.y); g.rotate((-s.rot * Math.PI) / 180); g.font = `${px * 1.35}px Arial, sans-serif`; g.textAlign = s.mid ? "center" : "left"; g.textBaseline = s.mid ? "middle" : "alphabetic"; g.fillText(s.s, 0, 0); g.restore(); use(c, dd); continue; }
      if (s.k === "fill") { flush(); g.beginPath(); for (const l of s.loops) { l.forEach((p, i) => { const q = v.at(p); if (i) g.lineTo(q.x, q.y); else g.moveTo(q.x, q.y); }); g.closePath(); } g.globalAlpha *= mark ? 0.5 : 1; g.fill("evenodd"); g.globalAlpha /= mark ? 0.5 : 1; open = false; use(c, dd); continue; }
      const filled = s.k !== "arc" && s.fill; if (filled) { flush(); g.beginPath(); open = true; }
      if (s.k === "path") { s.pts.forEach((p, i) => { const q = v.at(p); if (i) g.lineTo(q.x, q.y); else g.moveTo(q.x, q.y); }); if (s.closed) g.closePath(); } else { const q = v.at(s.c), a0 = s.k === "arc" ? (-s.a0 * Math.PI) / 180 : 0; g.moveTo(q.x + s.r * k * Math.cos(a0), q.y + s.r * k * Math.sin(a0)); g.arc(q.x, q.y, s.r * k, a0, s.k === "arc" ? (-s.a1 * Math.PI) / 180 : Math.PI * 2, s.k === "arc"); }
      if (filled) { g.fillStyle = s.solid ? c : "#fff"; g.fill(); g.fillStyle = c; flush(); g.beginPath(); open = true; }
    }
  } flush(); if (!mark) g.setLineDash([]);
}
