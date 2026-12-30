import { mulM } from "./pdfgeom";

/** A text run from pdf.js getTextContent(). */
export type TextItem = { str: string; transform: number[]; width: number; height?: number };
export type Rect = { x: number; y: number; w: number; h: number };
/** A text run's box. rot is set (radians) for a run set at a slant, whose box is only its axis-aligned bounds. */
export type TBox = Rect & { str: string; rot?: number };

/** Puts a word back together when kerning split it ("BA" "T" "H", "BED" "ROOM"): level letters that touch, same size, same line, one after
 *  the other. Only letters join letters, so counts, tags and dimensions keep the pieces they were drawn in. */
export function joinLetters(items: TextItem[]): TextItem[] {
  const out: TextItem[] = [], letters = /^[A-Za-z]+$/;
  for (const it of items) {
    const p = out[out.length - 1], a = p?.transform, b = it.transform;
    if (p && a?.length === 6 && b?.length === 6 && letters.test(p.str) && letters.test(it.str) && Math.abs(a[1]) < 1e-3 && Math.abs(b[1]) < 1e-3 && a[0] > 0 && b[0] > 0) {
      const fs = Math.abs(a[3]), gap = b[4] - (a[4] + p.width);
      if (Math.abs(b[3] - a[3]) < fs * 0.02 && Math.abs(b[5] - a[5]) < fs * 0.02 && gap > -fs * 0.25 && gap < fs * 0.08) {
        out[out.length - 1] = { ...p, str: p.str + it.str, width: b[4] + it.width - a[4] };
        continue;
      }
    }
    out.push(it);
  }
  return out;
}

/** Boxes (page units, y down) for each text run, using the viewport transform at scale 1. Rotated or vertical text is skipped. */
export function textBoxes(items: TextItem[], vt: number[]): TBox[] {
  const out: TBox[] = [], sx = Math.hypot(vt[0], vt[1]);
  for (const it of items) {
    if (!it.str || !it.str.trim() || !it.transform || it.transform.length < 6) continue;
    const m = mulM(vt, it.transform), fh = Math.hypot(m[2], m[3]);
    if (!(fh > 0) || Math.abs(m[1]) > Math.abs(m[0]) * 0.2) continue;
    out.push({ x: m[4], y: m[5] - fh * 0.82, w: Math.max(0, it.width * sx), h: fh * 1.02, str: it.str });
  }
  return out;
}

/** Boxes for text set sideways (about 90 degrees), like TILE SHOWER or RANGE written along a wall. Axis-aligned bounds. */
export function sideTextBoxes(items: TextItem[], vt: number[]): TBox[] {
  const out: TBox[] = [], sx = Math.hypot(vt[0], vt[1]);
  for (const it of items) {
    if (!it.str || !it.str.trim() || !it.transform || it.transform.length < 6) continue;
    const m = mulM(vt, it.transform), adv = Math.hypot(m[0], m[1]), fh = Math.hypot(m[2], m[3]);
    if (!(adv > 0) || !(fh > 0) || Math.abs(m[0]) > Math.abs(m[1]) * 0.2) continue;
    const len = Math.max(0, it.width * sx), ax = (m[0] / adv) * len, ay = (m[1] / adv) * len, ux = m[2] * 0.82, uy = m[3] * 0.82;
    const xs = [m[4], m[4] + ax, m[4] + ux, m[4] + ax + ux], ys = [m[5], m[5] + ay, m[5] + uy, m[5] + ay + uy];
    const x0 = Math.min(...xs), y0 = Math.min(...ys);
    out.push({ x: x0, y: y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0, str: it.str });
  }
  return out;
}

/**
 * Joins runs that continue one another on the same slanted line (a PDF often splits "LF-3" into "LF", "-" and "3").
 * Level text is left alone: textBoxes and the readers built on it already deal with split level runs.
 */
export function joinSlantedRuns(items: TextItem[]): TextItem[] {
  const out: TextItem[] = [];
  for (const it of items) {
    // blank runs (spacing) are dropped: one stretched across a gap would chain separate tags together
    if (!it.str || !it.str.trim()) continue;
    const prev = out[out.length - 1], t = it.transform, q = prev?.transform;
    if (prev && t && q && t.length >= 6 && q.length >= 6 && Math.abs(q[1]!) > 1e-6 && Math.abs(q[0]!) > 1e-6) {
      const adv = Math.hypot(q[0]!, q[1]!), fs = Math.hypot(q[2]!, q[3]!);
      const same = [0, 1, 2, 3].every((i) => Math.abs(t[i]! - q[i]!) <= 0.02 * adv);
      const ux = q[0]! / adv, uy = q[1]! / adv, dx = t[4]! - q[4]!, dy = t[5]! - q[5]!;
      const along = dx * ux + dy * uy - prev.width, across = Math.abs(-dx * uy + dy * ux);
      if (same && across < 0.2 * fs && along > -0.3 * fs && along < 0.6 * fs) {
        out[out.length - 1] = { ...prev, str: prev.str + (along > 0.2 * fs ? " " : "") + it.str, width: dx * ux + dy * uy + it.width };
        continue;
      }
    }
    out.push(it);
  }
  return out;
}

/** Boxes for text set at a slant (neither level nor sideways), like GFI written along an angled wall. Axis-aligned bounds. */
export function tiltedTextBoxes(items: TextItem[], vt: number[]): TBox[] {
  const out: TBox[] = [], sx = Math.hypot(vt[0], vt[1]);
  for (const it of joinSlantedRuns(items)) {
    if (!it.str || !it.str.trim() || !it.transform || it.transform.length < 6) continue;
    const m = mulM(vt, it.transform), adv = Math.hypot(m[0], m[1]), fh = Math.hypot(m[2], m[3]);
    if (!(adv > 0) || !(fh > 0) || Math.abs(m[1]) <= Math.abs(m[0]) * 0.2 || Math.abs(m[0]) <= Math.abs(m[1]) * 0.2) continue;
    const len = Math.max(0, it.width * sx), ax = (m[0] / adv) * len, ay = (m[1] / adv) * len, ux = m[2] * 0.82, uy = m[3] * 0.82;
    const xs = [m[4], m[4] + ax, m[4] + ux, m[4] + ax + ux], ys = [m[5], m[5] + ay, m[5] + uy, m[5] + ay + uy];
    const x0 = Math.min(...xs), y0 = Math.min(...ys);
    out.push({ x: x0, y: y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0, str: it.str, rot: Math.atan2(m[1], m[0]) });
  }
  return out;
}

const hits = (b: Rect, a: { x: number; y: number }, c: { x: number; y: number }) =>
  b.x < Math.max(a.x, c.x) && b.x + b.w > Math.min(a.x, c.x) && b.y < Math.max(a.y, c.y) && b.y + b.h > Math.min(a.y, c.y);

/** Text boxes that the dragged rectangle touches. */
export const boxesInRect = (boxes: TBox[], a: { x: number; y: number }, b: { x: number; y: number }): TBox[] => boxes.filter((t) => hits(t, a, b));

/** Merge boxes that sit on the same line into one rectangle per line, top to bottom. */
export function lineRects(boxes: Rect[]): Rect[] {
  const sorted = [...boxes].sort((p, q) => p.y - q.y || p.x - q.x), lines: Rect[] = [];
  for (const b of sorted) {
    const l = lines.find((r) => { const ov = Math.min(r.y + r.h, b.y + b.h) - Math.max(r.y, b.y); return ov > 0.5 * Math.min(r.h, b.h); });
    if (!l) { lines.push({ x: b.x, y: b.y, w: b.w, h: b.h }); continue; }
    const x0 = Math.min(l.x, b.x), y0 = Math.min(l.y, b.y), x1 = Math.max(l.x + l.w, b.x + b.w), y1 = Math.max(l.y + l.h, b.y + b.h);
    l.x = x0; l.y = y0; l.w = x1 - x0; l.h = y1 - y0;
  }
  return lines.sort((p, q) => p.y - q.y || p.x - q.x);
}

/** Rectangles for every occurrence of `query` (case-insensitive) inside single text runs. */
export function searchBoxes(boxes: TBox[], query: string): Rect[] {
  const q = query.trim().toLowerCase(), out: Rect[] = [];
  if (!q) return out;
  for (const b of boxes) {
    const s = b.str.toLowerCase(), n = Math.max(1, b.str.length);
    for (let i = s.indexOf(q); i >= 0; i = s.indexOf(q, i + q.length)) out.push({ x: b.x + (b.w * i) / n, y: b.y, w: (b.w * q.length) / n, h: b.h });
  }
  return out;
}

/** Web addresses printed on the sheet, with the box each one occupies. */
export function findUrls(boxes: TBox[]): { url: string; rect: Rect }[] {
  const out: { url: string; rect: Rect }[] = [];
  for (const b of boxes) {
    const re = /(https?:\/\/[^\s)>\]]+|www\.[^\s)>\]]+)/gi, n = Math.max(1, b.str.length);
    let m: RegExpExecArray | null;
    while ((m = re.exec(b.str))) {
      const url = m[1].replace(/[.,;:]+$/, "");
      out.push({ url: /^www\./i.test(url) ? `https://${url}` : url, rect: { x: b.x + (b.w * m.index) / n, y: b.y, w: (b.w * url.length) / n, h: b.h } });
    }
  }
  return out;
}

/** Only web addresses are opened from a link markup, never script or file addresses. */
export function safeUrl(s: string): string | null {
  const t = s.trim();
  if (/^https?:\/\//i.test(t)) return t;
  if (/^www\./i.test(t)) return `https://${t}`;
  return null;
}
/** A link markup's target: a page number ("5", "page 5") or a web address. */
export function parseLinkTarget(s: string): { page: number } | { url: string } | null {
  const t = s.trim(), pg = /^(?:page\s*)?(\d{1,5})$/i.exec(t);
  if (pg) return { page: Number(pg[1]) };
  const u = safeUrl(t);
  return u ? { url: u } : null;
}
