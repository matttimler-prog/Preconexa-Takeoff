/** Strut assemblies as a drawing: full size front views side by side with their notes, a parts table and a cut list. The same drawing saves to CAD and plots to a PDF sheet at scale. */
import { eid, extents, newDrawing, type Draft, type Drawing, type Ent, type Pt } from "./cad/model";
import { check, describe, elevation, fmtIn, linework, partsOf, type StrutAssembly } from "./strut";

const TXT = "E-ANNO", STEEL = "E-STRUT";
/** One front view as plain lines, its lower left corner at `at`. */
export function strutView(a: StrutAssembly, at: Pt): { ents: Draft[]; w: number; h: number } {
  const e = elevation(a), P = (x: number, y: number): Pt => ({ x: x - e.x0 + at.x, y: at.y + e.h - (y - e.y0) });
  const ents = linework(a).map((p): Draft => p.t === "circle" ? { t: "circle", c: P(p.x, p.y), r: p.r } : p.t === "line" ? { t: "line", a: P(p.x1, p.y1), b: P(p.x2, p.y2) } : ((h) => { const w = (p.s.length * h * 0.62) / 2, m = P(p.x, p.y); return { t: "text", s: p.s, h, rot: p.turn ? 90 : 0, at: p.turn ? { x: m.x + h / 2, y: m.y - w } : { x: m.x - w, y: m.y - h / 2 } }; })(p.size * 0.72));
  return { ents, w: e.w, h: e.h };
}
const wrap = (s: string, n: number) => { const L: string[] = []; let cur = ""; for (const w of s.split(" ")) { if (cur && cur.length + w.length + 1 > n) { L.push(cur); cur = w; } else cur = cur ? `${cur} ${w}` : w; } if (cur) L.push(cur); return L; };

export function strutDrawing(list: StrutAssembly[]): Drawing {
  const d = newDrawing(), ents: Ent[] = [], add = (l: Draft[], layer: string) => ents.push(...l.map((e) => ({ ...e, id: eid(), layer }) as Ent));
  d.layers.push({ name: STEEL, color: "#0f766e", on: true }); if (!d.layers.some((l) => l.name === TXT)) d.layers.push({ name: TXT, color: "#111827", on: true }); d.current = STEEL;
  const h = Math.min(2.5, Math.max(1, Math.max(...list.map((a) => Math.max(elevation(a).w, elevation(a).h)), 24) / 42)); let x = 0, rowTop = 0, rowH = 0; const most = Math.max(200, Math.sqrt(list.reduce((n, a) => n + (elevation(a).w + h * 14) * (elevation(a).h + h * 34), 0) * 1.7));
  for (const a of list) {
    const e = elevation(a), pr = partsOf(a), c = check(a), rows = [["QTY", "PART", "LENGTH"], ...pr.cuts.map((q) => [String(q.qty), q.what, fmtIn(q.lenIn)]), ...pr.parts.filter((p) => p.unit === "ea").map((p) => [String(p.qty), p.name, ""])].map((r) => r.map((s) => s.toUpperCase()));
    const cols = [0, 1, 2].map((i) => Math.max(...rows.map((r) => r[i]!.length)) * h * 0.82 + h * 1.4), tw = cols.reduce((n, v) => n + v, 0), w = Math.max(e.w, tw), notes = [...wrap(describe(a), Math.max(24, Math.floor(w / (h * 0.66)))), ...(c.notes ?? (a.kind === "frame" ? [] : [`About ${Math.round(c.totalLb)} lb on each. Support every ${a.spacingFt} ft or less.`])).flatMap((n) => wrap(n, Math.max(24, Math.floor(w / (h * 0.66)))))];
    const tall = e.h + h * (7 + notes.length * 1.7) + (rows.length + 1) * h * 2; if (x && x + w > most) { x = 0; rowTop -= rowH + h * 6; rowH = 0; }
    const top = rowTop - e.h; add(strutView(a, { x: x + (w - e.w) / 2, y: top }).ents, STEEL);
    let y = top - h * 3.4; add([{ t: "text", at: { x, y }, s: a.name.toUpperCase(), h: h * 1.35, rot: 0 }], TXT); add([{ t: "line", a: { x, y: y - h * 0.7 }, b: { x: x + w, y: y - h * 0.7 } }], TXT); y -= h * 2.6;
    for (const s of notes) { add([{ t: "text", at: { x, y }, s, h, rot: 0 }], TXT); y -= h * 1.7; }
    add([{ t: "table", at: { x, y: y - h * 0.2 }, cols, rowH: h * 2, rows, h }], TXT); x += w + h * 9; rowH = Math.max(rowH, tall);
  }
  d.ents = ents; return d;
}
/** The biggest sheet scale that holds the drawing: real feet per paper inch. */
export async function strutPlot(list: StrutAssembly[], o: { title: string; number?: string; fmt: (n: number) => string; head: import("./resi/directorypdf").Letterhead | null }): Promise<{ bytes: Uint8Array; fpi: number; sheet: string }> {
  const [{ plotPdf, fitsAt }, { SHEETS }, { SCALE_PRESETS }] = await Promise.all([import("./cad/pdf"), import("./sketch/pdf"), import("./measure")]), d = strutDrawing(list), scales = SCALE_PRESETS.filter((p) => p.label.includes("1'-0") && p.feetPerPaperInch <= 16).sort((a, b) => a.feetPerPaperInch - b.feetPerPaperInch);
  const big = extents(d.ents); if (!big) throw new Error("Nothing to draw.");
  for (const max of [1, 2, 4, 16]) for (const id of ["tabloid", "archb", "archc", "archd"]) { const sheet = SHEETS.find((s) => s.id === id); if (!sheet) continue; const s = scales.find((q) => q.feetPerPaperInch <= max + 1e-6 && fitsAt(d, sheet, q.feetPerPaperInch)); if (s) return { bytes: await plotPdf(d, { sheet, fpi: s.feetPerPaperInch, mono: false, title: o.title, number: o.number ?? "S-1", scaleText: s.label, head: o.head }, o.fmt), fpi: s.feetPerPaperInch, sheet: sheet.label }; }
  throw new Error("That is more strut than one sheet holds. Save them a few at a time.");
}
/** An empty sheet with a faint 6" grid, ready to draw strut on at 1" = 1'-0". */
export async function blankStrutSheet(head: import("./resi/directorypdf").Letterhead | null, title = "Strut drawing"): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib"), doc = await PDFDocument.create(), f = await doc.embedFont(StandardFonts.Helvetica), b = await doc.embedFont(StandardFonts.HelveticaBold), W = 1224, H = 792, M = 36, T = 40, page = doc.addPage([W, H]), safe = (s: string) => s.replace(/[^\x20-\x7e\xa0-\xff]/g, "");
  for (let x = M; x <= W - M + 0.1; x += 36) page.drawLine({ start: { x, y: M + T }, end: { x, y: H - M }, thickness: 0.35, color: (x - M) % 72 ? rgb(0.9, 0.93, 0.96) : rgb(0.8, 0.85, 0.9) }); for (let y = M + T; y <= H - M + 0.1; y += 36) page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.35, color: (y - M - T) % 72 ? rgb(0.9, 0.93, 0.96) : rgb(0.8, 0.85, 0.9) });
  page.drawRectangle({ x: M, y: M, width: W - 2 * M, height: H - 2 * M, borderColor: rgb(0.1, 0.12, 0.16), borderWidth: 1.2 }); page.drawLine({ start: { x: M, y: M + T }, end: { x: W - M, y: M + T }, thickness: 1, color: rgb(0.1, 0.12, 0.16) });
  page.drawText(safe(head?.company || ""), { x: M + 10, y: M + 15, size: 12, font: b }); page.drawText(safe(title), { x: W / 2 - 60, y: M + 22, size: 12, font: b }); page.drawText(`Scale: 1" = 1'-0"   Each square is 6"`, { x: W / 2 - 60, y: M + 9, size: 8, font: f }); page.drawText(new Date().toLocaleDateString("en-US"), { x: W - M - 70, y: M + 15, size: 9, font: f });
  return doc.save();
}
