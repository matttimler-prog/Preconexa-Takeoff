import type { TBox } from "./textboxes";

/**
 * What the print's title block says about the job, read from the sheet's text (or from OCR on a scan).
 * Every field is a guess from the drawing, so Preconexa always asks before it uses one.
 */
export type TitleBlock = { project: string | null; jobNumber: string | null; address: string | null; client: string | null; projectGuessed: boolean };

type Line = { x: number; y: number; w: number; h: number; text: string };

/** Join text runs that sit on the same line, left to right. Runs far apart on one line stay separate lines (title block cells). */
export function toLines(boxes: TBox[]): Line[] {
  const sorted = [...boxes].filter((b) => b.str.trim()).sort((a, b) => a.y - b.y || a.x - b.x);
  const lines: Line[] = [];
  for (const b of sorted) {
    const l = lines.find((r) => {
      const ov = Math.min(r.y + r.h, b.y + b.h) - Math.max(r.y, b.y);
      const gap = b.x - (r.x + r.w);
      return ov > 0.5 * Math.min(r.h, b.h) && gap > -b.h && gap < Math.max(r.h, b.h) * 2.5;
    });
    if (l) {
      const x1 = Math.max(l.x + l.w, b.x + b.w), y1 = Math.max(l.y + l.h, b.y + b.h);
      const sep = b.x - (l.x + l.w) > b.h * 0.15 && !/\s$/.test(l.text) && !/^\s/.test(b.str) ? " " : "";
      l.text += sep + b.str; l.x = Math.min(l.x, b.x); l.y = Math.min(l.y, b.y); l.w = x1 - l.x; l.h = y1 - l.y;
    } else lines.push({ x: b.x, y: b.y, w: b.w, h: b.h, text: b.str });
  }
  for (const l of lines) l.text = l.text.replace(/\s+/g, " ").trim();
  return lines.filter((l) => l.text);
}

const STREET = /\b\d{1,6}\s+(?:[NSEW]\.?\s+|North\s+|South\s+|East\s+|West\s+)?[A-Za-z0-9.'\- ]{1,40}?\s(?:St(?:reet)?|Ave(?:nue)?|Rd|Road|Blvd|Boulevard|Dr(?:ive)?|Ln|Lane|Way|Ct|Court|Pkwy|Parkway|Hwy|Highway|Pl(?:ace)?|Cir(?:cle)?|Ter(?:race)?|Trl|Trail)\b\.?(?:\s*,?\s*(?:Suite|Ste\.?|Unit|#)\s*[A-Za-z0-9-]+)?/i;
const CITY = /^[A-Za-z][A-Za-z .'-]{1,40},?\s+[A-Z]{2}\.?\s+\d{5}(?:-\d{4})?\b/;
const CITY_TAIL = /,?\s+[A-Za-z][A-Za-z .'-]{1,40},?\s+[A-Z]{2}\.?\s+\d{5}(?:-\d{4})?\b/;
const JOBNO = /\b(?:job|project|proj\.?|comm(?:ission)?|contract)\s*(?:no\.?|number|num\.?|#)\s*[:#.\-]?\s*([A-Z0-9][A-Z0-9\-./]{1,20})/i;
const PROJECT = /^(?:project(?:\s*name|\s*title)?|job(?:\s*name)?|name\s+of\s+project)\s*[:\-]\s*(.{3,80})$/i;
const PROJECT_LABEL = /^(?:project(?:\s*name|\s*title)?|job\s*name|name\s+of\s+project)\s*:?$/i;
const CLIENT = /^(?:owner|client|customer|prepared\s+for)\s*[:\-]\s*(.{2,80})$/i;
const CLIENT_LABEL = /^(?:owner|client|customer|prepared\s+for)\s*:?$/i;
/** Words that mark a line as a sheet title, a label or a firm, not the project's name. */
const NOT_PROJECT = /\b(plan|plans|schedule|schedules|detail|details|diagram|riser|notes?|legend|symbols?|sheet|scale|date|drawn|checked|approved|rev(?:ision)?s?|issued?|seal|architects?|engineer(?:s|ing)?|consult(?:ant|ing)|inc|llc|ltd|corp|co\.|associates|group|electrical|mechanical|plumbing|lighting|power|fire alarm|title|copyright|drawing|project\s*(?:no|number|#)|job\s*(?:no|number|#)|for construction|bid set|permit set)\b/i;

const below = (l: Line, lines: Line[]): Line | null => {
  let best: Line | null = null;
  for (const o of lines) {
    if (o === l || o.y < l.y + l.h * 0.5 || o.y > l.y + l.h * 4) continue;
    if (o.x + o.w < l.x - l.h || o.x > l.x + Math.max(l.w, l.h * 6)) continue;
    if (!best || o.y < best.y) best = o;
  }
  return best;
};
const rightOf = (l: Line, lines: Line[]): Line | null => {
  let best: Line | null = null;
  for (const o of lines) {
    if (o === l || o.x < l.x + l.w - 1) continue;
    const ov = Math.min(o.y + o.h, l.y + l.h) - Math.max(o.y, l.y);
    if (ov < 0.4 * Math.min(o.h, l.h) || o.x - (l.x + l.w) > l.h * 12) continue;
    if (!best || o.x < best.x) best = o;
  }
  return best;
};
const valueFor = (l: Line, lines: Line[]) => {
  const v = rightOf(l, lines) ?? below(l, lines);
  return v && !PROJECT_LABEL.test(v.text) && !CLIENT_LABEL.test(v.text) ? v.text : null;
};
const clean = (s: string | null | undefined) => {
  const t = (s ?? "").replace(/\s+/g, " ").replace(/^[\s:#\-–]+|[\s,;:\-–]+$/g, "").trim();
  return t.length ? t.slice(0, 120) : null;
};

/**
 * Read a title block: the job's name, number, address and client. Lines in the usual title block areas (the right strip
 * and the bottom band) are tried first, then the whole sheet. `page` is the sheet size in the same units as the boxes.
 */
export function readTitleBlock(boxes: TBox[], page: { w: number; h: number }): TitleBlock {
  const all = toLines(boxes);
  const inBlock = all.filter((l) => l.x + l.w / 2 > page.w * 0.62 || l.y + l.h / 2 > page.h * 0.72);
  const tryBoth = <T,>(f: (ls: Line[]) => T | null): T | null => f(inBlock) ?? f(all);

  const jobNumber = tryBoth((ls) => { for (const l of ls) { const m = JOBNO.exec(l.text); if (m?.[1] && /\d/.test(m[1])) return clean(m[1]); if (/^(?:job|project|proj\.?)\s*(?:no\.?|number|#)\s*:?$/i.test(l.text)) { const v = valueFor(l, ls); if (v && /\d/.test(v) && v.length <= 24) return clean(v.split(" ")[0]); } } return null; });

  let projectGuessed = false;
  let project = tryBoth((ls) => { for (const l of ls) { const m = PROJECT.exec(l.text); if (m?.[1] && !JOBNO.test(l.text)) return clean(m[1]); if (PROJECT_LABEL.test(l.text)) { const v = valueFor(l, ls); if (v && !NOT_PROJECT.test(v)) return clean(v); } } return null; });

  const client = tryBoth((ls) => { for (const l of ls) { const m = CLIENT.exec(l.text); if (m?.[1]) return clean(m[1]); if (CLIENT_LABEL.test(l.text)) { const v = valueFor(l, ls); if (v) return clean(v); } } return null; });

  const address = tryBoth((ls) => {
    for (const l of ls) {
      const m = STREET.exec(l.text); if (!m) continue;
      let a = m[0];
      const rest = l.text.slice((m.index ?? 0) + m[0].length), tail = CITY_TAIL.exec(rest);
      if (tail && tail.index <= 2) a += tail[0];
      else { const n = below(l, ls); if (n && CITY.test(n.text)) a += ", " + (CITY.exec(n.text)?.[0] ?? ""); }
      return clean(a);
    }
    return null;
  });

  if (!project) {
    // No label: take the biggest plain-words line in the title block that isn't a sheet title, a firm or the address.
    const cands = inBlock.filter((l) => /[A-Za-z]{3}/.test(l.text) && l.text.length >= 4 && l.text.length <= 60 && !NOT_PROJECT.test(l.text)
      && !STREET.test(l.text) && !CITY.test(l.text) && !JOBNO.test(l.text) && !/^[A-Z]{0,3}[-.]?\d/.test(l.text) && !/\d{1,2}\/\d{1,2}\/\d{2,4}/.test(l.text)
      && !(client && l.text.includes(client)));
    const best = cands.sort((a, b) => b.h - a.h)[0];
    const typical = inBlock.map((l) => l.h).sort((a, b) => a - b)[Math.floor(inBlock.length / 2)] ?? 0;
    if (best && best.h >= typical * 1.25) { project = clean(best.text); projectGuessed = true; }
  }
  return { project, jobNumber, address, client, projectGuessed };
}

/** Fill gaps in `a` from `b` (first sheet wins). */
export function mergeTitleBlocks(a: TitleBlock, b: TitleBlock): TitleBlock {
  const takeB = !a.project && !!b.project;
  return { project: a.project ?? b.project, jobNumber: a.jobNumber ?? b.jobNumber, address: a.address ?? b.address, client: a.client ?? b.client, projectGuessed: takeB ? b.projectGuessed : a.projectGuessed };
}

export const isEmptyTitleBlock = (t: TitleBlock | null | undefined) => !t || (!t.project && !t.jobNumber && !t.address && !t.client);
