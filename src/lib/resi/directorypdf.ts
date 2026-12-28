import type { Circuit } from "./types";
import type { Schedule, SchedSlot } from "./schedule";

/** A company letterhead for printed output. Saved in this browser, so it is entered once. */
export type Letterhead = {
  company: string; tagline: string; address: string; phone: string; email: string; website: string; license: string;
  accent: string; // header color, #rrggbb
  logo?: string; // a PNG or JPEG data URL
  footer: string; // a line at the foot of every page
};
export const emptyLetterhead = (): Letterhead => ({ company: "", tagline: "", address: "", phone: "", email: "", website: "", license: "", accent: "#1f4f8b", footer: "" });
const KEY = "resi-letterhead";
export function loadLetterhead(): Letterhead {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? "null"); return v && typeof v === "object" ? { ...emptyLetterhead(), ...v } : emptyLetterhead(); } catch { return emptyLetterhead(); }
}
export function saveLetterhead(l: Letterhead): void { try { localStorage.setItem(KEY, JSON.stringify(l)); } catch { /* storage may be off, or the logo too large */ } }

export type DirectoryPdfOptions = {
  letterhead: Letterhead; title?: string; project?: string; unit?: string; circuits?: Circuit[]; date?: Date;
  /** Per-circuit detail table after the directory. */
  detail?: boolean;
  /** A line such as "Laid out to the 2023 NEC". */
  code?: string;
};

const hex = (h: string): [number, number, number] => { const m = /^#?([0-9a-f]{6})$/i.exec(h.trim()); const n = m ? parseInt(m[1], 16) : 0x1f4f8b; return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
/** Standard PDF fonts only draw Latin-1 text; anything else is dropped rather than failing the whole file. */
const safe = (t: string) => t.replace(/[^\x20-\x7E\xA0-\xFF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026]/g, "").replace(/\s+/g, " ").trim();

export async function directoryPdf(sch: Schedule, o: DirectoryPdfOptions): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  const reg = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold), ital = await doc.embedFont(StandardFonts.HelveticaOblique);
  const lh = o.letterhead, acc = rgb(...hex(lh.accent)), ink = rgb(0.1, 0.12, 0.16), grey = rgb(0.4, 0.44, 0.5), line = rgb(0.82, 0.85, 0.89);
  let logo: Awaited<ReturnType<typeof doc.embedPng>> | null = null;
  if (lh.logo) { try { logo = lh.logo.startsWith("data:image/jpeg") || lh.logo.startsWith("data:image/jpg") ? await doc.embedJpg(lh.logo) : await doc.embedPng(lh.logo); } catch { logo = null; } }

  const W = 612, H = 792, M = 40, R = W - M;
  const fit = (t: string, f: typeof reg, size: number, max: number) => { let s = safe(t); if (f.widthOfTextAtSize(s, size) <= max) return s; while (s.length > 1 && f.widthOfTextAtSize(s + "...", size) > max) s = s.slice(0, -1); return s.trimEnd() + "..."; };

  let page = doc.addPage([W, H]), y = H - M;
  const date = (o.date ?? new Date()).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });

  const header = (first: boolean) => {
    let top = H - M;
    if (first) {
      const lines: { t: string; f: typeof reg; s: number; c?: ReturnType<typeof rgb> }[] = [];
      if (lh.company) lines.push({ t: lh.company, f: bold, s: 16, c: acc });
      if (lh.tagline) lines.push({ t: lh.tagline, f: ital, s: 8.5, c: grey });
      for (const a of lh.address.split(/\n|;/).map((x) => x.trim()).filter(Boolean)) lines.push({ t: a, f: reg, s: 9, c: ink });
      const contact = [lh.phone, lh.email].filter(Boolean).join("  |  "); if (contact) lines.push({ t: contact, f: reg, s: 9, c: ink });
      const web = [lh.website, lh.license ? `License ${lh.license}` : ""].filter(Boolean).join("  |  "); if (web) lines.push({ t: web, f: reg, s: 9, c: ink });
      let ty = top - 14, used = 0;
      if (logo) {
        const mw = lines.length ? 170 : 260, mh = 64, k = Math.min(mw / logo.width, mh / logo.height, 1);
        page.drawImage(logo, { x: M, y: top - logo.height * k, width: logo.width * k, height: logo.height * k }); used = logo.height * k;
      }
      const maxW = logo ? W - 2 * M - 190 : W - 2 * M;
      for (const l of lines) { const t = fit(l.t, l.f, l.s, maxW); const w = l.f.widthOfTextAtSize(t, l.s); page.drawText(t, { x: logo ? R - w : M, y: ty, size: l.s, font: l.f, color: l.c ?? ink }); ty -= l.s + 3.2; }
      used = Math.max(used, top - ty);
      if (!lines.length && !logo) { page.drawText("Your company name here", { x: M, y: top - 14, size: 14, font: ital, color: grey }); used = 18; }
      top -= Math.max(used, 24) + 8;
    } else {
      page.drawText(fit(lh.company || "Panel directory", bold, 10, 360), { x: M, y: top - 10, size: 10, font: bold, color: acc });
      top -= 18;
    }
    page.drawRectangle({ x: M, y: top, width: R - M, height: 2, color: acc });
    y = top - 14;
  };

  const heading = () => {
    page.drawText(safe(o.title ?? "Panel Directory").toUpperCase(), { x: M, y: y - 12, size: 15, font: bold, color: ink });
    const dw = reg.widthOfTextAtSize(date, 9); page.drawText(date, { x: R - dw, y: y - 10, size: 9, font: reg, color: grey });
    const sub = [o.project, o.unit].filter(Boolean).join("  |  ");
    if (sub) page.drawText(fit(sub, reg, 10, R - M - 120), { x: M, y: y - 27, size: 10, font: reg, color: grey });
    y -= sub ? 40 : 28;
  };

  const newPage = () => { page = doc.addPage([W, H]); header(false); };

  header(true); heading();

  // ---- the directory: two columns of breakers, odd on the left and even on the right, as it reads on a panel door ----
  const gap = 14, half = (R - M - gap) / 2, cw = [26, 46];
  const rowH = sch.rows.length > 24 ? 15 : 18;
  const colHead = () => {
    for (const side of [0, 1]) {
      const x0 = M + side * (half + gap);
      page.drawRectangle({ x: x0, y: y - 16, width: half, height: 16, color: acc });
      const hs = (t: string, x: number) => page.drawText(t, { x, y: y - 11.5, size: 8, font: bold, color: rgb(1, 1, 1) });
      hs("CKT", x0 + 4); hs("BREAKER", x0 + cw[0] + 2); hs("CIRCUIT DESCRIPTION", x0 + cw[0] + cw[1] + 4);
    }
    y -= 16;
  };
  colHead();
  const cellText = (s: SchedSlot) => s.circuitId ? (s.continued ? "" : `${s.label}${s.protection && s.protection !== "Standard" ? `  [${s.protection}]` : ""}`) : "SPARE";
  sch.rows.forEach((r, i) => {
    if (y - rowH < M + 60) { newPage(); colHead(); }
    [r.left, r.right].forEach((s, side) => {
      const x0 = M + side * (half + gap);
      if (i % 2 === 0) page.drawRectangle({ x: x0, y: y - rowH, width: half, height: rowH, color: rgb(0.955, 0.965, 0.98) });
      page.drawLine({ start: { x: x0, y: y - rowH }, end: { x: x0 + half, y: y - rowH }, thickness: 0.4, color: line });
      const ty = y - rowH / 2 - 3;
      page.drawText(String(s.n), { x: x0 + 4, y: ty, size: 8.5, font: bold, color: ink });
      if (s.circuitId) {
        const br = s.continued ? "2-pole" : `${s.amps}A${s.poles === 2 ? " 2P" : ""}`;
        page.drawText(br, { x: x0 + cw[0] + 2, y: ty, size: 8.5, font: s.continued ? ital : reg, color: s.continued ? grey : ink });
      }
      const txt = s.continued ? "(2-pole, continued from above)" : cellText(s), f = !s.circuitId || s.continued ? ital : reg;
      page.drawText(fit(txt, f, 8.5, half - cw[0] - cw[1] - 8), { x: x0 + cw[0] + cw[1] + 4, y: ty, size: 8.5, font: f, color: s.circuitId && !s.continued ? ink : grey });
    });
    y -= rowH;
  });
  y -= 12;
  if (y < M + 80) { newPage(); }
  const sum = `Leg A ${sch.legA.toLocaleString("en-US")} VA   |   Leg B ${sch.legB.toLocaleString("en-US")} VA   |   ${sch.imbalancePct}% apart   |   ${sch.used} of ${sch.spaces} spaces used, ${sch.spare} spare`;
  page.drawText(safe(sum), { x: M, y: y - 8, size: 8.5, font: reg, color: grey }); y -= 22;
  for (const w of sch.warnings.slice(0, 4)) { if (y < M + 40) newPage(); page.drawText(fit(`Note: ${w}`, ital, 8, R - M), { x: M, y: y - 8, size: 8, font: ital, color: rgb(0.7, 0.35, 0.05) }); y -= 12; }

  // ---- circuit detail ----
  if (o.detail !== false && o.circuits?.length) {
    y -= 8; if (y < M + 90) newPage();
    page.drawText("CIRCUIT DETAIL", { x: M, y: y - 10, size: 11, font: bold, color: ink }); y -= 20;
    const cols = [{ t: "CIRCUIT", w: 36 }, { t: "DESCRIPTION", w: 190 }, { t: "BREAKER", w: 56 }, { t: "WIRE", w: 84 }, { t: "PROTECTION", w: 70 }, { t: "DEVICES", w: 48 }, { t: "CABLE", w: R - M - 36 - 190 - 56 - 84 - 70 - 48 }];
    const head = () => { page.drawRectangle({ x: M, y: y - 15, width: R - M, height: 15, color: acc }); let x = M + 4; for (const c of cols) { page.drawText(c.t, { x, y: y - 10.5, size: 7.5, font: bold, color: rgb(1, 1, 1) }); x += c.w; } y -= 15; };
    head();
    o.circuits.forEach((c, i) => {
      if (y - 16 < M + 40) { newPage(); head(); }
      if (i % 2 === 0) page.drawRectangle({ x: M, y: y - 16, width: R - M, height: 16, color: rgb(0.955, 0.965, 0.98) });
      const vals = [c.id, c.name, `${c.amps}A${c.poles === 2 ? " 2P" : ""}`, c.wire || "", c.protection, String(c.deviceIds.length), c.lengthFt ? `${Math.round(c.lengthFt)} ft` : ""];
      let x = M + 4; vals.forEach((v, k) => { page.drawText(fit(v, k === 0 ? bold : reg, 8, cols[k].w - 6), { x, y: y - 11, size: 8, font: k === 0 ? bold : reg, color: ink }); x += cols[k].w; });
      y -= 16;
    });
  }

  // ---- foot of every page ----
  const pages = doc.getPages();
  pages.forEach((p, i) => {
    p.drawLine({ start: { x: M, y: M - 6 }, end: { x: R, y: M - 6 }, thickness: 0.5, color: line });
    const left = fit([lh.footer || lh.company, `Prepared ${date}`].filter(Boolean).join("  |  "), reg, 7.5, 380);
    p.drawText(left, { x: M, y: M - 18, size: 7.5, font: reg, color: grey });
    const pg = `Page ${i + 1} of ${pages.length}`; p.drawText(pg, { x: R - reg.widthOfTextAtSize(pg, 7.5), y: M - 18, size: 7.5, font: reg, color: grey });
    if (i === pages.length - 1) p.drawText(`${o.code ? `${safe(o.code)}. ` : ""}Planning document from the takeoff. Verify against the installed panel and the adopted code.`, { x: M, y: M - 29, size: 6.5, font: ital, color: grey });
  });
  return doc.save();
}
