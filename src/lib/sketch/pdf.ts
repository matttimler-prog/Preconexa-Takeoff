import { degrees, PDFDocument, PDFOperator, PDFOperatorNames as Op, PDFNumber, rgb, StandardFonts, type PDFPage } from "pdf-lib";
import { SCALE_PRESETS } from "../measure";
import type { Letterhead } from "../resi/directorypdf";
import { dimStrings, PAPER, roomLabels, sheetNotes } from "./annotate";
import { doorShape } from "./dxf";
import { fmtInches } from "./feetinches";
import type { Pt, Sketch } from "./model";
import type { Plan } from "./plan";
import type { Solved } from "./solve";

export const SHEETS = [{ id: "letter", label: 'Letter, 11 x 8 1/2"', w: 11, h: 8.5 }, { id: "tabloid", label: 'Tabloid, 17 x 11"', w: 17, h: 11 }, { id: "archb", label: 'Arch B, 18 x 12"', w: 18, h: 12 }, { id: "archc", label: 'Arch C, 24 x 18"', w: 24, h: 18 }, { id: "archd", label: 'Arch D, 36 x 24"', w: 36, h: 24 }, { id: "ansid", label: 'ANSI D, 34 x 22"', w: 34, h: 22 }, { id: "arche1", label: 'Arch E1, 42 x 30"', w: 42, h: 30 }, { id: "arche", label: 'Arch E, 48 x 36"', w: 48, h: 36 }] as const;
export type Sheet = (typeof SHEETS)[number];
export const SCALES = SCALE_PRESETS.filter((p) => p.label.includes("1'-0") && p.feetPerPaperInch >= 1.9);
const M = 0.4, foot = (s: Sheet) => (s.w > 20 ? 1.5 : 1.15);

/** Whether the plan fits a sheet at a scale (feet per paper inch), and the largest scale that does. */
export function fits(plan: Plan, sheet: Sheet, fpi: number): boolean { const k = fpi * 12; return (plan.box.x1 - plan.box.x0) / k + PAPER.all <= sheet.w - 2 * M - 0.2 && (plan.box.y1 - plan.box.y0) / k + PAPER.all <= sheet.h - 2 * M - foot(sheet) - 0.2; }
export function bestScale(plan: Plan, sheet: Sheet): number | null { return [...SCALES].sort((a, b) => a.feetPerPaperInch - b.feetPerPaperInch).find((s) => fits(plan, sheet, s.feetPerPaperInch))?.feetPerPaperInch ?? null; }
export function bestSheet(plan: Plan): { sheet: Sheet; fpi: number } { for (const min of [4, 8, 16]) for (const sheet of SHEETS.slice(0, 5)) { const f = bestScale(plan, sheet); if (f && f <= min + 0.01) return { sheet, fpi: f }; } return { sheet: SHEETS[4], fpi: 16 }; }

/** Real inches to PDF points (y up) for a plan centered in the drawing area of its sheet. */
export function placeOn(plan: Plan, sheet: Sheet, fpi: number): (p: Pt) => Pt {
  const k = fpi * 12, m = M * 72, H = sheet.h * 72, F = foot(sheet) * 72, left = m + (sheet.w * 72 - 2 * m - ((plan.box.x1 - plan.box.x0) / k + PAPER.all) * 72) / 2 + PAPER.all * 72, top = H - m - (H - 2 * m - F - ((plan.box.y1 - plan.box.y0) / k + PAPER.all) * 72) / 2 - PAPER.all * 72;
  return (p) => ({ x: left + ((p.x - plan.box.x0) / k) * 72, y: top - ((p.y - plan.box.y0) / k) * 72 });
}

export type TitleInfo = { project: string; address: string; drawn: string; date: string };
const safe = (t: string) => t.replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[–—]/g, "-").replace(/[^\x20-\x7e\xa0-\xff]/g, "");
const amber = rgb(0.76, 0.36, 0), black = rgb(0, 0, 0), gray = rgb(0.35, 0.35, 0.38);

export async function writePdf(s: Sketch, v: Solved, plan: Plan, o: { sheet: Sheet; fpi: number; title: TitleInfo; head: Letterhead | null }): Promise<Uint8Array> {
  const doc = await PDFDocument.create(), W = o.sheet.w * 72, H = o.sheet.h * 72, page = doc.addPage([W, H]), reg = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold), k = o.fpi * 12, m = M * 72, F = foot(o.sheet) * 72, big = o.sheet.w > 20 ? 1.3 : 1;
  doc.setTitle(safe(o.title.project || "Plan from a hand sketch")); doc.setCreator("Preconexa Takeoff");
  const at = placeOn(plan, o.sheet, o.fpi);
  const line = (a: Pt, b: Pt, w = 0.5, c = black, dash?: number[]) => { const p = at(a), q = at(b); page.drawLine({ start: p, end: q, thickness: w, color: c, ...(dash ? { dashArray: dash } : {}) }); };
  const mid = (t: string, p: Pt, size: number, f = reg, c = black, rot = 0) => { const w = f.widthOfTextAtSize(safe(t), size), r = (rot * Math.PI) / 180, dx = -w / 2, dy = -size * 0.35; page.drawText(safe(t), { x: p.x + dx * Math.cos(r) - dy * Math.sin(r), y: p.y + dx * Math.sin(r) + dy * Math.cos(r), size, font: f, color: c, rotate: degrees(rot) }); };
  // walls: solid, one path per piece
  for (const w of plan.pieces) poly(page, w.poly.map(at)); for (const [a, b] of plan.seams) line(a, b, 0.7);
  for (const g of plan.openings) {
    const q = (t: number, n: number): Pt => ({ x: g.a.x + g.u.x * t + g.n.x * n, y: g.a.y + g.u.y * t + g.n.y * n });
    if (g.kind === "window") for (const n of [-g.thick / 2, 0, g.thick / 2]) line(q(0, n), q(g.width, n), 0.6);
    if (g.kind === "door" && g.width <= 48) { const d = doorShape(g), c = at(d.hinge), r = (g.width / k) * 72, t = at(d.tip), l = at(d.latch); line(d.hinge, d.tip, 1); const a = { x: t.x - c.x, y: t.y - c.y }, b = { x: l.x - c.x, y: l.y - c.y }, K = 0.5522847; page.pushOperators(PDFOperator.of(Op.PushGraphicsState), num(Op.SetLineWidth, 0.4), num(Op.MoveTo, t.x, t.y), num(Op.AppendBezierCurve, t.x + b.x * K, t.y + b.y * K, l.x + a.x * K, l.y + a.y * K, l.x, l.y), PDFOperator.of(Op.StrokePath), PDFOperator.of(Op.PopGraphicsState)); void r; }
    else if (g.kind === "door") line(q(0, 0), q(g.width, 0), 0.8, black, [4, 2]);
    if (g.kind !== "opening") { const p = at(q(g.width / 2, 0)), side = g.flip ? 1 : -1, up = Math.abs(g.u.y) > Math.abs(g.u.x), d = (g.thick / k) * 36 + 5; mid(`${g.assumed ? "~" : ""}${fmtInches(g.width)}`, { x: p.x + g.n.x * side * d, y: p.y - g.n.y * side * d }, 5, reg, g.assumed ? amber : gray, up ? 90 : 0); }
  }
  for (const d of dimStrings(s, v, plan, k)) {
    const c = d.assumed ? amber : black, L = Math.hypot(d.q.x - d.p.x, d.q.y - d.p.y) || 1, u = { x: (d.q.x - d.p.x) / L, y: (d.q.y - d.p.y) / L }, t = 0.04 * k; line(d.p, d.q, 0.35, c); line(d.a, d.p, 0.25, c); line(d.b, d.q, 0.25, c);
    for (const p of [d.p, d.q]) line({ x: p.x - (u.x - u.y) * t, y: p.y - (u.y + u.x) * t }, { x: p.x + (u.x - u.y) * t, y: p.y + (u.y + u.x) * t }, 0.8, c); mid(d.text, at(d.at), 7 * big, reg, c, d.upright ? 90 : (-d.angle * 180) / Math.PI);
  }
  for (const r of roomLabels(plan)) { const p = at(r.at), room = (r.width / k) * 72 - 6, size = Math.max(4.5, Math.min(9 * big, ...r.lines.map((t, i) => (room / Math.max(1, (i ? reg : bold).widthOfTextAtSize(safe(t), 1))) * (i ? 1.22 : 1)))); r.lines.forEach((t, i) => mid(t, { x: p.x, y: p.y - (i - (r.lines.length - 1) / 2) * size * 1.3 }, i ? size * 0.82 : size, i ? reg : bold, r.assumed && i ? amber : black)); }
  // pale rules, not boxes: a frame round the sheet or the title block would read as a room when the plan is opened for takeoff
  const y1 = m + F; page.drawLine({ start: { x: m, y: y1 }, end: { x: W - m, y: y1 }, thickness: 1.4, color: rgb(0.86, 0.86, 0.88) });
  const cw = W - 2 * m, c1 = m + cw * 0.32, c2 = m + cw * 0.74; for (const x of [c1, c2]) page.drawLine({ start: { x, y: m }, end: { x, y: y1 - 5 }, thickness: 0.6 });
  const put = (t: string, x: number, y: number, size: number, f = reg, max = 1e4, c = black) => { let z = safe(t); while (z.length > 4 && f.widthOfTextAtSize(z, size) > max) z = z.slice(0, -4) + "..."; page.drawText(z, { x, y, size, font: f, color: c }); };
  const L = o.head; let lx = m + 8; const w1 = () => c1 - lx - 6;
  if (L?.logo) try { const b = Uint8Array.from(atob(L.logo.split(",")[1] ?? ""), (c) => c.charCodeAt(0)), im = /png/.test(L.logo.slice(0, 30)) ? await doc.embedPng(b) : await doc.embedJpg(b), z = Math.min((F - 20) / im.height, (cw * 0.1) / im.width); page.drawImage(im, { x: lx, y: m + (F - im.height * z) / 2, width: im.width * z, height: im.height * z }); lx += im.width * z + 8; } catch { /* a logo that can't be read is left off */ }
  if (L) { put(L.company || "", lx, y1 - 18 * big, 11 * big, bold, w1()); [L.address, [L.phone, L.email].filter(Boolean).join("  "), [L.website, L.license ? `Lic. ${L.license}` : ""].filter(Boolean).join("  ")].filter(Boolean).forEach((t, i) => put(t!, lx, y1 - (31 + i * 10.5) * big, 7.5 * big, reg, w1())); }
  const wn = c2 - c1 - 14; let ny = y1 - 13; for (const [i, t] of sheetNotes(s, v).entries()) for (const l of wrap(safe(t), (z) => (i ? reg : bold).widthOfTextAtSize(z, i ? 6.6 : 8.5), wn)) { if (ny < m + 4) break; put(l, c1 + 7, ny, i ? 6.6 : 8.5, i ? reg : bold, 1e4, /^(~|NO SIZE|\d+ written|Door and)/.test(t) ? amber : black); ny -= i ? 8.4 : 11.5; }
  const w3 = W - m - c2 - 14, label = SCALES.find((p) => Math.abs(p.feetPerPaperInch - o.fpi) < 1e-6)?.label ?? `1" = ${o.fpi}'`; put(o.title.project || "Floor plan", c2 + 7, y1 - 15 * big, 10 * big, bold, w3); put(o.title.address, c2 + 7, y1 - 26 * big, 7.5 * big, reg, w3); put([o.title.date, o.title.drawn && `Drawn by ${o.title.drawn}`].filter(Boolean).join("   "), c2 + 7, y1 - 36 * big, 7.5 * big, reg, w3); put(`SCALE: ${label}`, c2 + 7, y1 - 49 * big, 9 * big, bold, w3);
  // scale bar
  const unit = [1, 2, 4, 5, 8, 10, 16, 20].find((u) => (u / o.fpi) * 72 * 4 > w3 * 0.45) ?? 20, step = (unit / o.fpi) * 72, n = Math.max(1, Math.min(4, Math.floor((w3 - 20) / step))), bx = c2 + 9, by = m + 14; for (let i = 0; i < n; i++) page.drawRectangle({ x: bx + i * step, y: by, width: step, height: 4, borderWidth: 0.5, borderColor: black, color: i % 2 ? rgb(1, 1, 1) : black }); for (let i = 0; i <= n; i++) mid(`${i * unit}${i === n ? "'" : ""}`, { x: bx + i * step, y: by - 6 }, 6);
  return doc.save();
}
const num = (op: Op, ...n: number[]) => PDFOperator.of(op, n.map((x) => PDFNumber.of(Math.round(x * 1000) / 1000)));
function poly(page: PDFPage, p: Pt[]) { page.pushOperators(PDFOperator.of(Op.PushGraphicsState), num(Op.NonStrokingColorGray, 0), num(Op.StrokingColorGray, 0), num(Op.SetLineWidth, 0.1), ...p.map((q, i) => num(i ? Op.LineTo : Op.MoveTo, q.x, q.y)), PDFOperator.of(Op.CloseFillNonZeroAndStroke), PDFOperator.of(Op.PopGraphicsState)); }
function wrap(t: string, w: (s: string) => number, max: number): string[] { const out: string[] = []; let l = ""; for (const x of t.split(" ")) { const n = l ? `${l} ${x}` : x; if (w(n) > max && l) { out.push(l); l = x; } else l = n; } if (l) out.push(l); return out; }
