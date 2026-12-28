/** Plots a drawing to scale on a sheet with a border and title block. */
import { boxOf, extents, shapes, sweep, polar, type Drawing, type Ent, type Pt, type SheetDef } from "./model";
import { dashOf, lookOf } from "./render";
import type { Letterhead } from "../resi/directorypdf";
import type { Sheet } from "../sketch/pdf";

const M = 0.4, TB = 0.75; // margin and title strip, paper inches
export const NO_SCALE = 0;
/** Feet per paper inch that fits everything, from a list, or null when none do. */
export const fitsAt = (d: Drawing, sheet: Sheet, fpi: number) => { const b = extents(d.ents); return !b || ((b.x1 - b.x0) / (fpi * 12) <= sheet.w - 2 * M - 0.2 && (b.y1 - b.y0) / (fpi * 12) <= sheet.h - 2 * M - TB - 0.2); };
const safe = (t: string) => t.replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[–—]/g, "-").replace(/[^\x20-\x7e\xa0-\xff]/g, "");
export type Plot = { sheet: Sheet; /** feet per paper inch; 0 fits the sheet with no scale */ fpi: number; mono: boolean; title: string; number: string; scaleText: string; head: Letterhead | null; date?: Date };
export async function plotPdf(d: Drawing, o: Plot, fmt: (n: number) => string): Promise<Uint8Array> {
  const pl = await import("pdf-lib"), { PDFDocument, StandardFonts } = pl, doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold), W = o.sheet.w * 72, H = o.sheet.h * 72, page = doc.addPage([W, H]);
  const ents = d.ents.filter((e) => d.layers.some((l) => l.on && l.name === e.layer)), b = extents(ents) ?? { x0: 0, y0: 0, x1: 120, y1: 120 }, aw = W - 2 * M * 72 - 14, ah = H - (2 * M + TB) * 72 - 14, k = o.fpi > 0 ? 72 / (o.fpi * 12) : Math.min(aw / Math.max(1, b.x1 - b.x0), ah / Math.max(1, b.y1 - b.y0));
  drawEnts(pl, page, font, d, ents, W / 2 - ((b.x0 + b.x1) / 2) * k, (M + TB) * 72 + (H - (2 * M + TB) * 72) / 2 - ((b.y0 + b.y1) / 2) * k, k, o.mono, fmt);
  titleBlock(pl, page, font, bold, W, H, { ...o, scale: `Scale: ${o.fpi > 0 ? o.scaleText : "none, fit to sheet"}` });
  return doc.save();
}
type Lib = typeof import("pdf-lib"); type Page = import("pdf-lib").PDFPage; type Font = import("pdf-lib").PDFFont;
function drawEnts(pl: Lib, page: Page, font: Font, d: Drawing, ents: Ent[], ox: number, oy: number, k: number, mono: boolean, fmt: (n: number) => string) {
  const { rgb, degrees, LineCapStyle } = pl, look = lookOf(d), P = (p: Pt) => ({ x: ox + p.x * k, y: oy + p.y * k }), ink = rgb(0, 0, 0), white = rgb(1, 1, 1), col = (h: string) => (mono ? ink : rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255)), pathOf = (q: { x: number; y: number }[], closed: boolean) => `M ${q.map((p) => `${+p.x.toFixed(3)} ${+(-p.y).toFixed(3)}`).join(" L ")}${closed ? " Z" : ""}`;
  for (const e of ents) {
    const own = look.color.get(e.layer) ?? "#111827";
    for (const s of shapes(e, fmt)) {
      if (s.on && look.off.has(s.on)) continue; const name = s.on ?? e.layer, c = col(look.color.get(name) ?? own), th = e.t === "hatch" ? 0.35 : /WALL/i.test(name) ? 1.1 : 0.7, dash = dashOf(s.lt ?? (s.on ? look.lt.get(s.on) : e.lt ?? look.lt.get(e.layer)), look.lts * k, 1.5), line = (p: Pt, q: Pt) => page.drawLine({ start: P(p), end: P(q), thickness: th, color: c, lineCap: LineCapStyle.Round });
      if (s.k === "fill") { page.pushOperators(pl.pushGraphicsState(), pl.setFillingColor(c)); for (const l of s.loops) { l.map(P).forEach((q, i) => page.pushOperators(i ? pl.lineTo(q.x, q.y) : pl.moveTo(q.x, q.y))); page.pushOperators(pl.closePath()); } page.pushOperators(pl.PDFOperator.of(pl.PDFOperatorNames.FillEvenOdd), pl.popGraphicsState()); continue; }
      if (dash.length && s.k !== "text") { const pts = s.k === "path" ? s.pts : Array.from({ length: 73 }, (_, i) => polar(s.c, s.r, s.k === "arc" ? s.a0 + (sweep(s) * i) / 72 : i * 5)); page.drawSvgPath(pathOf(pts.map(P), s.k === "path" && s.closed), { x: 0, y: 0, borderColor: c, borderWidth: th, borderDashArray: dash }); continue; }
      if (s.k === "path") { const q = s.pts.map(P); if (s.closed && s.fill) page.drawSvgPath(`M ${q.map((p) => `${p.x} ${-p.y}`).join(" L ")} Z`, { x: 0, y: 0, color: s.solid ? c : white, borderColor: c, borderWidth: th }); else (s.closed ? [...s.pts, s.pts[0]!] : s.pts).slice(1).forEach((p, i) => line(s.pts[i]!, p)); }
      else if (s.k === "circle") page.drawEllipse({ ...P(s.c), xScale: s.r * k, yScale: s.r * k, borderColor: c, borderWidth: th, ...(s.fill ? { color: s.solid ? c : white } : {}) });
      else if (s.k === "arc") { const w = sweep(s), n = Math.max(6, Math.ceil(w / 4)); for (let i = 0; i < n; i++) line(polar(s.c, s.r, s.a0 + (w * i) / n), polar(s.c, s.r, s.a0 + (w * (i + 1)) / n)); }
      else { const size = s.h * k * 1.35, t = safe(s.s); if (size < 0.5 || !t) continue; const w = font.widthOfTextAtSize(t, size), r = (s.rot * Math.PI) / 180, p = P(s.at), dx = s.mid ? -w / 2 : 0, dy = s.mid ? -size * 0.36 : 0; page.drawText(t, { x: p.x + dx * Math.cos(r) - dy * Math.sin(r), y: p.y + dx * Math.sin(r) + dy * Math.cos(r), size, font, color: c, rotate: degrees(s.rot) }); }
    }
  }
}
type Title = { title: string; number: string; scale: string; head: Letterhead | null; date?: Date };
function titleBlock(pl: Lib, page: Page, font: Font, bold: Font, W: number, H: number, o: Title) {
  const { rgb } = pl, ink = rgb(0, 0, 0), white = rgb(1, 1, 1);
  const m = M * 72, tb = TB * 72, cut = (t: string, f: typeof font, z: number, w: number) => { let q = safe(t); while (q && f.widthOfTextAtSize(q, z) > w) q = q.slice(0, -1); return q; };
  page.drawRectangle({ x: m, y: m, width: W - 2 * m, height: tb, color: white, borderColor: ink, borderWidth: 1 }); page.drawRectangle({ x: m, y: m, width: W - 2 * m, height: H - 2 * m, borderColor: ink, borderWidth: 1.4 });
  const c1 = m + (W - 2 * m) * 0.36, c2 = m + (W - 2 * m) * 0.8; for (const x of [c1, c2]) page.drawLine({ start: { x, y: m }, end: { x, y: m + tb }, thickness: 0.8, color: ink });
  const co = o.head?.company ?? "", T = (t: string, x: number, y: number, z: number, f = font, w = 200) => page.drawText(cut(t, f, z, w), { x, y, size: z, font: f, color: ink });
  T(co || "Company", m + 8, m + tb - 18, 11, bold, c1 - m - 16); T([o.head?.address, o.head?.phone].filter(Boolean).join("  ").replace(/\n/g, ", "), m + 8, m + tb - 31, 7, font, c1 - m - 16); T(o.head?.license ? `License ${o.head.license}` : "", m + 8, m + 8, 7, font, c1 - m - 16);
  T(o.title || "Drawing", c1 + 8, m + tb - 20, 13, bold, c2 - c1 - 16); T(o.scale, c1 + 8, m + 18, 8.5, font, c2 - c1 - 16); T((o.date ?? new Date()).toLocaleDateString("en-US"), c1 + 8, m + 7, 8, font, c2 - c1 - 16);
  T("SHEET", c2 + 8, m + tb - 12, 6.5, font, W - m - c2 - 16); T(o.number || "E-1", c2 + 8, m + 14, 20, bold, W - m - c2 - 16);
}
const NOTE = 0.32; // room under a view for its name
/** Sheets with their views, one page each. */
export async function plotSheets(d: Drawing, sheets: { def: SheetDef; sheet: Sheet }[], o: { mono: boolean; head: Letterhead | null; name: string; scaleOf: (fpi: number) => string; date?: Date }, fmt: (n: number) => string): Promise<Uint8Array> {
  const pl = await import("pdf-lib"), doc = await pl.PDFDocument.create(), font = await doc.embedFont(pl.StandardFonts.Helvetica), bold = await doc.embedFont(pl.StandardFonts.HelveticaBold), on = new Set(d.layers.filter((l) => l.on).map((l) => l.name)), ink = pl.rgb(0, 0, 0);
  for (const { def, sheet } of sheets) {
    const W = sheet.w * 72, H = sheet.h * 72, page = doc.addPage([W, H]);
    for (const v of def.views) {
      const k = 72 / (v.fpi * 12), cx = (v.x + v.w / 2) * 72, cy = (v.y + v.h / 2) * 72, hw = v.w * 36 / k, hh = v.h * 36 / k, ents = d.ents.filter((e) => { if (!on.has(e.layer)) return false; const b = boxOf(e); return b.x1 >= v.c.x - hw && b.x0 <= v.c.x + hw && b.y1 >= v.c.y - hh && b.y0 <= v.c.y + hh; });
      page.drawRectangle({ x: v.x * 72, y: v.y * 72, width: v.w * 72, height: v.h * 72, color: pl.rgb(1, 1, 1) }); page.pushOperators(pl.pushGraphicsState(), pl.rectangle(v.x * 72, v.y * 72, v.w * 72, v.h * 72), pl.clip(), pl.endPath()); drawEnts(pl, page, font, d, ents, cx - v.c.x * k, cy - v.c.y * k, k, o.mono, fmt); page.pushOperators(pl.popGraphicsState());
      const y = (v.y - NOTE) * 72 + 11; if (v.note) page.drawText(safe(v.note).slice(0, 60), { x: v.x * 72, y, size: 10, font: bold, color: ink }); page.drawText(safe(o.scaleOf(v.fpi)), { x: v.x * 72, y: y - 9.5, size: 7, font, color: ink });
    }
    const fpis = [...new Set(def.views.map((v) => v.fpi))]; titleBlock(pl, page, font, bold, W, H, { title: def.title || o.name, number: def.number, head: o.head, date: o.date, scale: `Scale: ${fpis.length === 1 ? o.scaleOf(fpis[0]!) : fpis.length ? "as noted" : "none"}` });
  }
  return doc.save();
}

