/** Strut detail sheets: one dimensioned front view per assembly, then the parts list and the cut list, on the company letterhead. */
import type { Letterhead } from "./resi/directorypdf";
import type { Takeoff } from "./takeoff";
import { check, describe, elevation, fmtIn, orderFor, partsOf, type StrutAssembly } from "./strut";

const safe = (t: string) => t.replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[^\x20-\x7e\xa0-\xff]/g, "");
export const STRUT_NOTE = "Planning detail. Loads use conduit 40% full of copper, the box weights entered, slotted channel, and rod at a safety factor of 5. Anchors, structure, seismic bracing and wind are not checked. Have them approved where the job requires it.";

export async function strutPdf(t: Takeoff, o: { letterhead: Letterhead; project: string; stockFt?: number; date?: Date; all?: boolean }): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb, degrees } = await import("pdf-lib"), doc = await PDFDocument.create();
  const reg = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold), W = 612, H = 792, M = 40, lh = o.letterhead;
  const m = /^#?([0-9a-f]{6})$/i.exec(lh.accent.trim()), n = m ? parseInt(m[1]!, 16) : 0x1f4f8b, acc = rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255), ink = rgb(0.1, 0.12, 0.16), grey = rgb(0.4, 0.44, 0.5), line = rgb(0.82, 0.85, 0.89), amber = rgb(0.7, 0.3, 0);
  const order = orderFor(t, o.stockFt ?? 10), rows = order.rows.filter((r) => o.all || r.count > 0), date = (o.date ?? new Date()).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
  let page = doc.addPage([W, H]), y = 0;
  const text = (s: string, x: number, yy: number, size: number, f = reg, c = ink) => page.drawText(safe(s), { x, y: yy, size, font: f, color: c });
  const wrap = (s: string, size: number, width: number, f = reg) => { const L: string[] = []; let cur = ""; for (const w of safe(s).split(" ")) { const nx = cur ? `${cur} ${w}` : w; if (f.widthOfTextAtSize(nx, size) > width && cur) { L.push(cur); cur = w; } else cur = nx; } if (cur) L.push(cur); return L; };
  const para = (s: string, size: number, x: number, width: number, c = ink) => { for (const l of wrap(s, size, width)) { y -= size + 3; text(l, x, y, size, reg, c); } };
  const head = (title: string) => { y = H - M; text(lh.company || "Strut details", M, y - 12, 13, bold, acc); const d = reg.widthOfTextAtSize(date, 9); text(date, W - M - d, y - 11, 9, reg, grey); page.drawRectangle({ x: M, y: y - 20, width: W - 2 * M, height: 1.6, color: acc }); y -= 36; text(title, M, y, 14, bold); if (o.project) { y -= 14; text(o.project, M, y, 9.5, reg, grey); } y -= 12; };
  const next = (title: string) => { page = doc.addPage([W, H]); head(title); };

  const detail = (a: StrutAssembly, count: number, pages: number[]) => {
    const boxH = 310, e = elevation(a), c = check(a), dw = 300, k = Math.min(dw / e.w, (boxH - 26) / e.h), ox = M + (dw - e.w * k) / 2 - e.x0 * k, top = y - 24, oy = top + e.y0 * k; // y down to y up
    page.drawRectangle({ x: M, y: y - boxH, width: W - 2 * M, height: boxH, borderColor: line, borderWidth: 0.8 });
    text(`${a.name}`, M + 8, y - 15, 11.5, bold); const X = (v: number) => ox + v * k, Y = (v: number) => oy - v * k;
    for (const p of e.prims) {
      if (p.t === "rect") page.drawRectangle({ x: X(p.x), y: Y(p.y + p.h), width: p.w * k, height: p.h * k, borderColor: ink, borderWidth: 0.6, ...(p.fill === "none" ? {} : { color: p.fill === "box" ? rgb(1, 1, 1) : p.fill === "ground" ? rgb(0.72, 0.74, 0.77) : rgb(0.9, 0.92, 0.95) }) });
      else if (p.t === "circle") page.drawEllipse({ x: X(p.x), y: Y(p.y), xScale: p.r * k, yScale: p.r * k, borderColor: ink, borderWidth: 0.8, color: rgb(1, 1, 1) });
      else if (p.t === "line") page.drawLine({ start: { x: X(p.x1), y: Y(p.y1) }, end: { x: X(p.x2), y: Y(p.y2) }, thickness: p.thin ? 0.5 : 0.9, color: p.thin ? grey : ink });
      else { const z = p.size * k, w = reg.widthOfTextAtSize(safe(p.s), z); page.drawText(safe(p.s), p.turn ? { x: X(p.x) + z * 0.35, y: Y(p.y) - w / 2, size: z, font: reg, color: ink, rotate: degrees(90) } : { x: X(p.x) - w / 2, y: Y(p.y) - z * 0.35, size: z, font: reg, color: ink }); }
    }
    const rx = M + dw + 16, rw = W - M - rx - 8, keep = y; y -= 6; para(describe(a), 8.5, rx, rw); y -= 4;
    para(`${count} on the prints${pages.length ? ` (page ${pages.join(", ")})` : ""}, every ${a.kind === "frame" || a.kind === "build" ? "-" : `${a.spacingFt} ft or less`}`.replace(", every -", ""), 8.5, rx, rw); y -= 4;
    if (c.notes) for (const q of c.notes) para(q, 8.5, rx, rw); else if (a.kind !== "frame") para(`About ${Math.round(c.totalLb)} lb each. ${c.rod && a.kind === "trapeze" ? `${Math.round(c.rodLb)} lb on the heavier ${c.rod}" rod. ` : ""}Channel at ${c.channelPct}% of its rating.`, 8.5, rx, rw);
    for (const w of c.warnings) para(w, 8, rx, rw, amber);
    y -= 6; const pr = partsOf(a); para("Parts for one:", 8.5, rx, rw, grey);
    for (const x of pr.cuts) para(`${x.qty} x ${x.what}, ${fmtIn(x.lenIn)}`, 8, rx, rw); for (const x of pr.parts.filter((q) => q.unit === "ea")) { if (y < keep - boxH + 16) break; para(`${x.qty} x ${x.name}`, 8, rx, rw); }
    y = keep - boxH - 12;
  };
  head("Strut assembly details");
  rows.forEach((r, i) => { if (i && i % 2 === 0) next("Strut assembly details"); detail(r.a, r.count, r.pages); });
  if (!rows.length) para("No supports have been placed yet.", 10, M, W - 2 * M);
  if (order.stock.length) {
    next("Strut material and cut list"); const need = (h: number) => { if (y - h < M + 40) next("Strut material and cut list"); };
    for (const s of order.stock) {
      need(50); y -= 14; text(`${s.what}: buy ${s.sticks} x ${s.stockFt} ft`, M, y - 6, 10, bold); y -= 10; para(`Cut ${s.pieces.map((p) => `${p.qty} @ ${fmtIn(p.lenIn)}`).join(", ")}`, 9, M, W - 2 * M);
      const same = new Map<string, number>(); for (const p of s.plan) { const key = p.cuts.map(fmtIn).join(" + "); same.set(key, (same.get(key) ?? 0) + 1); }
      for (const [key, q] of same) { need(16); para(`${q} stick${q > 1 ? "s" : ""}: ${key}`, 8, M + 12, W - 2 * M - 12, grey); }
      if (s.tooLong.length) para(`${s.tooLong.length} piece${s.tooLong.length > 1 ? "s are" : " is"} longer than a ${s.stockFt} ft stick (${[...new Set(s.tooLong)].map(fmtIn).join(", ")}). Splice, or buy 20 ft channel.`, 8.5, M + 12, W - 2 * M - 12, amber);
    }
    y -= 12; need(40); text("Hardware", M, y - 6, 10, bold); y -= 24;
    for (const p of order.parts) { need(14); page.drawLine({ start: { x: M, y: y - 3 }, end: { x: W - M, y: y - 3 }, thickness: 0.3, color: line }); text(p.name, M, y, 9); const q = String(p.qty), w = bold.widthOfTextAtSize(q, 9); text(q, W - M - w, y, 9, bold); y -= 14; }
  }
  doc.getPages().forEach((p, i, all) => { page = p; wrap(STRUT_NOTE, 7, W - 2 * M - 60).forEach((l, k) => text(l, M, M - 12 - k * 9, 7, reg, grey)); const s = `${i + 1} of ${all.length}`; text(s, W - M - reg.widthOfTextAtSize(s, 7.5), M - 12, 7.5, reg, grey); });
  return doc.save();
}
