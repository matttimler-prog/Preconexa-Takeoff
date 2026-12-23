import type { Letterhead } from "../resi/directorypdf";
import { schedule, serviceCalc, quantities, downstream, type PSlot } from "./engine";
import type { CLayout } from "./types";

/** Three-phase panel schedules on the company letterhead, one panel to a page, with the service calculation and quantities after them. */
export async function commPdf(l: CLayout, lh: Letterhead, project: string, only?: string): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const doc = await PDFDocument.create(), reg = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const m = /^#?([0-9a-f]{6})$/i.exec(lh.accent.trim()), n = m ? parseInt(m[1], 16) : 0x1f4f8b, acc = rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255), ink = rgb(0.1, 0.12, 0.16), grey = rgb(0.4, 0.44, 0.5), line = rgb(0.8, 0.83, 0.88), zebra = rgb(0.955, 0.965, 0.98), white = rgb(1, 1, 1);
  let logo: Awaited<ReturnType<typeof doc.embedPng>> | null = null; if (lh.logo) { try { logo = lh.logo.startsWith("data:image/jp") ? await doc.embedJpg(lh.logo) : await doc.embedPng(lh.logo); } catch { logo = null; } }
  const safe = (t: string) => t.replace(/Ø/g, "ph").replace(/[^\x20-\x7E\xA0-\xFF]/g, "").trim(), W = 612, H = 792, M = 36, R = W - M;
  const fit = (t: string, f: typeof reg, z: number, max: number) => { let s = safe(t); if (f.widthOfTextAtSize(s, z) <= max) return s; while (s.length > 1 && f.widthOfTextAtSize(s + "...", z) > max) s = s.slice(0, -1); return s.trimEnd() + "..."; };
  let page = doc.addPage([W, H]), y = 0; doc.removePage(0);
  const tx = (t: string, x: number, yy: number, z = 8, f = reg, c = ink, max = 999) => page.drawText(fit(t, f, z, max), { x, y: yy, size: z, font: f, color: c });
  const right = (t: string, x: number, yy: number, z = 8, f = reg, c = ink) => { const s = safe(t); page.drawText(s, { x: x - f.widthOfTextAtSize(s, z), y: yy, size: z, font: f, color: c }); };
  const newPage = (title: string, sub: string) => {
    page = doc.addPage([W, H]); let top = H - M, tyy = top - 12;
    if (logo) { const k = Math.min(140 / logo.width, 44 / logo.height, 1); page.drawImage(logo, { x: R - logo.width * k, y: top - logo.height * k, width: logo.width * k, height: logo.height * k }); }
    if (lh.company) { tx(lh.company, M, tyy, 14, bold, acc, 360); tyy -= 12; }
    for (const s of [lh.address.split(/\n|;/).map((q) => q.trim()).filter(Boolean).join(", "), [lh.phone, lh.email, lh.license ? `License ${lh.license}` : ""].filter(Boolean).join("  |  ")].filter(Boolean)) { tx(s, M, tyy, 8.5, reg, grey, 360); tyy -= 11; }
    top = Math.min(tyy + 4, logo ? H - M - 48 : 999); page.drawRectangle({ x: M, y: top - 4, width: R - M, height: 2, color: acc }); y = top - 24;
    tx(title.toUpperCase(), M, y, 14, bold); right([project, new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })].filter(Boolean).join("  |  "), R, y, 8.5, reg, grey); y -= 13; if (sub) { tx(sub, M, y, 8.5, reg, grey, R - M); y -= 8; } y -= 6;
  };
  const bar = (cells: [string, number][], h = 14) => { page.drawRectangle({ x: M, y: y - h, width: R - M, height: h, color: acc }); for (const [t, x] of cells) tx(t, x, y - h + 4.5, 6.8, bold, white); y -= h; };
  const kva = (v: number) => (v / 1000).toFixed(2);

  for (const p of l.panels) {
    if (only && p.id !== only) continue;
    const from = p.fedFrom === "service" ? "utility service" : l.xfmrs.find((t) => t.id === p.fedFrom)?.name ?? l.panels.find((q) => q.id === p.fedFrom)?.name ?? "", where = l.rooms.find((r) => r.id === p.roomId)?.name;
    const sub = `${p.system} V, 3-phase, 4-wire  |  ${p.busAmps} A bus  |  ${p.mlo ? "Main lugs only" : `${p.mainAmps} A main`}  |  Fed from ${from}${where ? `  |  ${where}` : ""}`;
    newPage(`${p.role === "main" ? "Switchboard" : "Panel"} ${p.name}`, sub);
    if (p.role === "main") {
      bar([["FEEDER TO", M + 6], ["BREAKER", M + 190], ["CONDUCTORS AND CONDUIT", M + 260], ["DEMAND kVA", R - 60]]);
      const rows = [...l.xfmrs.filter((t) => t.fedFrom === p.id).map((t) => [`Transformer ${t.name}, ${t.kva} kVA`, `${t.primaryOcp} A 3P`, t.primaryWire, kva(t.loadVA)]), ...l.panels.filter((q) => q.fedFrom === p.id).map((q) => [`Panel ${q.name}`, `${q.mainAmps} A 3P`, q.feeder, kva(q.demandVA)])];
      rows.forEach((r, i) => { if (i % 2 === 0) page.drawRectangle({ x: M, y: y - 17, width: R - M, height: 17, color: zebra }); tx(r[0], M + 6, y - 12, 9, bold, ink, 180); tx(r[1], M + 190, y - 12, 9); tx(r[2], M + 260, y - 12, 8, reg, ink, 210); right(r[3], R - 6, y - 12, 9); y -= 17; });
      y -= 14; const sc = serviceCalc(l); tx("SERVICE CALCULATION", M, y, 11, bold); y -= 8;
      bar([["LOAD", M + 6], ["BASIS", M + 180], ["VA", R - 24]]);
      for (const x of sc.lines) { tx(x.label, M + 6, y - 12, 8.5, reg, ink, 170); tx(x.note, M + 180, y - 12, 7.5, reg, grey, 290); right(x.va.toLocaleString("en-US"), R - 6, y - 12, 8.5); page.drawLine({ start: { x: M, y: y - 17 }, end: { x: R, y: y - 17 }, thickness: 0.4, color: line }); y -= 17; }
      tx(`Total ${sc.totalVA.toLocaleString("en-US")} VA = ${Math.round(sc.amps)} A at ${p.system === "480Y/277" ? 480 : 208} V. Service ${sc.serviceAmps} A, with ${l.assumptions.sparePct}% room to grow.`, M + 6, y - 14, 9.5, bold); y -= 28;
      continue;
    }
    const s = schedule(p, l.circuits, l.circuits.filter((c) => downstream(l, p.id).includes(c.panelId))), rowsN = s.slots.length / 2, rh = Math.min(20, Math.max(13.5, 400 / rowsN)), mid = W / 2, half = mid - M, cir = new Map(l.circuits.map((c) => [c.id, c]));
    // left:  desc | va | brk | ckt || phase || ckt | brk | va | desc :right
    page.drawRectangle({ x: M, y: y - 14, width: R - M, height: 14, color: acc });
    tx("DESCRIPTION", M + 4, y - 9.5, 6.8, bold, white); right("VA", M + half - 78, y - 9.5, 6.8, bold, white); right("BKR", M + half - 40, y - 9.5, 6.8, bold, white); right("CKT", M + half - 12, y - 9.5, 6.8, bold, white); tx("CKT", mid + 13, y - 9.5, 6.8, bold, white); tx("BKR", mid + 40, y - 9.5, 6.8, bold, white); tx("VA", mid + 80, y - 9.5, 6.8, bold, white); tx("DESCRIPTION", mid + 112, y - 9.5, 6.8, bold, white); y -= 14;
    for (let r = 0; r < rowsN; r++) {
      const L = s.slots[2 * r], Q = s.slots[2 * r + 1], b = y - rh / 2 - 2.8; if (r % 2 === 0) page.drawRectangle({ x: M, y: y - rh, width: R - M, height: rh, color: zebra });
      const txt = (z: PSlot) => (z.circuitId ? (z.cont ? "  |" : cir.get(z.circuitId)!.name) : "Spare"), bk = (z: PSlot) => (z.circuitId && !z.cont ? `${cir.get(z.circuitId)!.amps}/${cir.get(z.circuitId)!.poles}` : z.circuitId ? "-" : ""), col = (z: PSlot) => (z.circuitId ? ink : grey);
      tx(txt(L), M + 4, b, 7.6, reg, col(L), half - 108); right(L.va ? String(L.va) : "", M + half - 78, b, 7.6); right(bk(L), M + half - 40, b, 7.6); right(String(L.n), M + half - 12, b, 7.6, bold);
      page.drawText(L.phase, { x: mid - 2.6, y: b, size: 7.6, font: bold, color: acc });
      tx(String(Q.n), mid + 13, b, 7.6, bold); tx(bk(Q), mid + 40, b, 7.6); tx(Q.va ? String(Q.va) : "", mid + 80, b, 7.6); tx(txt(Q), mid + 112, b, 7.6, reg, col(Q), half - 116);
      page.drawLine({ start: { x: M, y: y - rh }, end: { x: R, y: y - rh }, thickness: 0.35, color: line }); y -= rh;
    }
    y -= 14; const d = s.demand;
    tx(`Phase A ${kva(s.phases.A)} kVA   |   Phase B ${kva(s.phases.B)} kVA   |   Phase C ${kva(s.phases.C)} kVA   |   ${s.imbalancePct}% apart   |   ${s.used} of ${s.slots.length} spaces used`, M, y, 8.5, bold); y -= 12;
    tx(`Connected ${kva(d.connected)} kVA. Demand ${kva(d.total)} kVA = ${Math.round(s.demandAmps)} A: lighting at 125%, receptacles over 10 kVA at 50%, 25% on the largest motor.`, M, y, 8, reg, grey, R - M); y -= 12;
    tx(`Feeder: ${p.fedFrom.startsWith("x-") ? l.xfmrs.find((t) => t.id === p.fedFrom)?.secondaryWire : p.feeder}`, M, y, 8, reg, grey, R - M); y -= 14;
    for (const w of s.warnings) { tx(`Note: ${w}`, M, y, 8, reg, rgb(0.7, 0.35, 0.05), R - M); y -= 11; }
    const cs = s.circuits.filter((c) => c.deviceIds.length); const heads: [string, number][] = [["CKT", M + 4], ["DESCRIPTION", M + 44], ["VOLTS", M + 236], ["LOAD A", M + 276], ["WIRE AND CONDUIT", M + 316], ["LENGTH", M + 450], ["V DROP", M + 496]];
    const slot = (id: string) => s.slots.filter((z) => z.circuitId === id).map((z) => z.n).join(",");
    if (cs.length) { if (y < 140) newPage(`Panel ${p.name}, branch circuits`, sub); bar(heads); cs.sort((a, b) => parseInt(slot(a.id) || "99") - parseInt(slot(b.id) || "99")).forEach((c, i) => { if (y < 60) { newPage(`Panel ${p.name}, branch circuits`, sub); bar(heads); } if (i % 2 === 0) page.drawRectangle({ x: M, y: y - 13, width: R - M, height: 13, color: zebra });
      const v = [slot(c.id), c.name, `${c.volts}`, c.loadAmps.toFixed(1), `${c.wire}, ${c.conduit}`, `${c.lengthFt} ft`, `${c.vdPct}%`]; v.forEach((q, k) => tx(q, heads[k][1], y - 9.5, 7.3, k ? reg : bold, ink, (heads[k + 1]?.[1] ?? R) - heads[k][1] - 4)); y -= 13; }); }
  }
  if (!only) { let sec = ""; newPage("Quantities", "From the layout. Lengths include the waste factor."); for (const q of quantities(l)) { if (y < 64) newPage("Quantities", "continued"); if (q.section !== sec) { sec = q.section; y -= 6; tx(sec, M, y - 10, 9.5, bold, acc); y -= 15; } tx(q.label, M + 8, y - 9, 8.5, reg, ink, 400); right(`${q.qty.toLocaleString("en-US")} ${q.unit}`, R - 6, y - 9, 8.5); y -= 12.5; } }
  const pages = doc.getPages(); pages.forEach((p, i) => { page = p; p.drawLine({ start: { x: M, y: 34 }, end: { x: R, y: 34 }, thickness: 0.5, color: line }); tx([lh.footer || lh.company, "Planning document. A licensed electrician or engineer must verify it against the adopted code."].filter(Boolean).join("  |  "), M, 23, 7, reg, grey, 440); right(`Page ${i + 1} of ${pages.length}`, R, 23, 7, reg, grey); });
  return doc.save();
}
