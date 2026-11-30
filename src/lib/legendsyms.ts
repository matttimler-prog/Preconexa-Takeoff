import type { Rect, TBox } from "./textboxes";

/** One row of a symbol legend: the words, and where the drawn symbol sits (page units, y down). */
export type LegendEntry = { desc: string; symbol: Rect; col: number; sheetTop: number };

type Line = { boxes: TBox[]; top: number; bottom: number; text: string; h: number };

const isHead = (s: string, re: RegExp) => re.test(s.trim().toUpperCase());

function linesOf(boxes: TBox[]): Line[] {
  const sorted = [...boxes].sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2) || a.x - b.x);
  const out: Line[] = [];
  for (const b of sorted) {
    const mid = b.y + b.h / 2, hit = out.find((l) => Math.abs((l.top + l.bottom) / 2 - mid) < Math.max(l.h, b.h) * 0.45);
    if (hit) { hit.boxes.push(b); hit.top = Math.min(hit.top, b.y); hit.bottom = Math.max(hit.bottom, b.y + b.h); hit.h = Math.max(hit.h, b.h); }
    else out.push({ boxes: [b], top: b.y, bottom: b.y + b.h, text: "", h: b.h });
  }
  for (const l of out) { l.boxes.sort((a, b) => a.x - b.x); l.text = l.boxes.map((b) => b.str.trim()).filter(Boolean).join(" "); }
  return out.sort((a, b) => a.top - b.top);
}

/**
 * Reads a symbol legend from a sheet's text: every column headed SYMBOL / DESCRIPTION becomes a list of rows.
 * A new row starts wherever there is a blank gap between lines of description. Nothing is returned if the sheet has no such headings.
 */
export function parseLegend(boxes: TBox[]): LegendEntry[] {
  const symHeads = boxes.filter((b) => isHead(b.str, /^SYMBOLS?$/)).sort((a, b) => a.x - b.x);
  const entries: LegendEntry[] = [];
  symHeads.forEach((sh, ci) => {
    const dh = boxes.filter((b) => isHead(b.str, /^DESCR(IPTION)?\.?$/) && Math.abs(b.y - sh.y) < 8 && b.x > sh.x).sort((a, b) => a.x - b.x)[0];
    if (!dh) return;
    const other = boxes.filter((b) => b.x > sh.x + 10 && Math.abs(b.y - sh.y) < 8 && isHead(b.str, /^(SYMBOLS?|ABBREV\.?|ABBREVIATION)$/)).map((b) => b.x);
    const right = other.length ? Math.min(...other) - 4 : Infinity;
    const left = sh.x - 28, top = sh.y + sh.h;
    // The DESCRIPTION heading is centred over the column, so the real left edge of the words is the most common start of longer text runs.
    const starts = new Map<number, number>();
    for (const b of boxes) if (b.x > sh.x + 20 && b.x < right && b.y > top && b.str.trim().length > 6) { const k = Math.round(b.x / 2) * 2; starts.set(k, (starts.get(k) ?? 0) + 1); }
    const mode = [...starts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
    const descX = (mode ? mode[0] : dh.x) - 4;
    // A heading further down (another legend section) ends this column's rows.
    const stop = Math.min(Infinity, ...boxes.filter((b) => b.y > top + 40 && b.x > left && b.x < right && /LEGEND\s*$/i.test(b.str.trim())).map((b) => b.y));
    // Ratings printed inside the symbol (400AF/350AT, 60/40, 120V) are part of the drawing, not the words.
    const desc = boxes.filter((b) => b.x >= descX && b.x < right && b.y >= top - 1 && b.y < stop && b.str.trim() && !/^[\d./()-]*\d[\dA-Z./()-]*$/.test(b.str.trim()));
    const lines = linesOf(desc);
    const groups: Line[][] = [];
    for (const l of lines) {
      const g = groups[groups.length - 1], prev = g?.[g.length - 1];
      if (g && prev && l.top - prev.bottom <= Math.max(l.h, prev.h) * 0.55) g.push(l); else groups.push([l]);
    }
    groups.forEach((g, gi) => {
      const t = g[0]!.top, b = g[g.length - 1]!.bottom, prev = groups[gi - 1], next = groups[gi + 1];
      const above = prev ? (prev[prev.length - 1]!.bottom + t) / 2 : Math.max(top, t - 6), below = next ? (b + next[0]!.top) / 2 : b + 6;
      entries.push({ desc: g.map((l) => l.text).join(" ").replace(/\s+/g, " ").trim(), symbol: { x: left, y: above, w: Math.max(4, descX - left - 2), h: Math.max(4, below - above) }, col: ci, sheetTop: top });
    });
  });
  return entries;
}

const DEVICE = /RECEPTACLE|OUTLET|LUMINAIRE|FIXTURE|LIGHT|LAMP|SWITCH|SENSOR|PHOTOCELL|PANEL|JUNCTION|CAMERA|SPEAKER|DETECTOR|STATION|HORN|DISCONNECT|STARTER|CONTACTOR|TRANSFORMER|GENERATOR|TERMINAL|CABINET|PULL|TELEPHONE|DATA|HEATER|FAN|DEVICE|MOTOR|CONNECTION POINT|EXIT/i;
const NOT_DEVICE = /NOTE REFERENCE|CONDUIT|CABLE TRAY|BUS DUCT|TRENCH|HOME RUN|CONDUCTORS|TYPICAL EQUIPMENT|SYMBOLS OR ABBREVIATIONS|CONTACT\b.*NEMA|RELAY CONTACT|CAPACITOR|GROUND\b|LEGEND/i;
/** True for legend rows that are things to count (devices and equipment), false for notes, raceway lines and diagram parts. */
export const isCountable = (desc: string): boolean => DEVICE.test(desc) && !NOT_DEVICE.test(desc);

/** A short name for a legend row: the words up to the first dash or sentence break. */
export function shortName(desc: string): string {
  const s = desc.replace(/\s+/g, " ").trim().split(/\s[-–—]\s|\.\s|\s{2,}/)[0] ?? desc;
  const t = s.length > 60 ? s.slice(0, 57).trimEnd() + "…" : s;
  return t.charAt(0) + t.slice(1).toLowerCase();
}
