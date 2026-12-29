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
    // Any other heading on the same line to the right of DESCRIPTION (SUBSCRIPTS, NOTES, MOUNTING) starts a new column.
    const side = boxes.filter((b) => b !== dh && b.x > dh.x + dh.w + 4 && Math.abs(b.y - sh.y) < 8 && /^[A-Z][A-Z .&/()-]{2,20}$/.test(b.str.trim())).map((b) => b.x);
    const right = Math.min(other.length ? Math.min(...other) - 4 : Infinity, side.length ? Math.min(...side) - 4 : Infinity);
    const left = sh.x - 28, top = sh.y + sh.h;
    // the DESCRIPTION heading sits over its column, so words of this legend start before its right end (a drawing index to the right does not)
    const startMax = Math.min(right, dh.x + dh.w + 10);
    // The DESCRIPTION heading is centred over the column, so the real left edge of the words is the most common start of longer text runs.
    const starts = new Map<number, number>();
    for (const b of boxes) if (b.x > sh.x + 20 && b.x < startMax && b.y > top && b.str.trim().length > 6) { const k = Math.round(b.x / 2) * 2; starts.set(k, (starts.get(k) ?? 0) + 1); }
    const mode = [...starts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
    const descX = (mode ? mode[0] : dh.x) - 4;
    // A heading further down (another legend section) ends this column's rows.
    // So does the next SYMBOL heading in the same column (a second table stacked below).
    const stop = Math.min(Infinity, ...boxes.filter((b) => b.y > top + 40 && b.x > left && b.x < right && /LEGEND\s*$/i.test(b.str.trim())).map((b) => b.y),
      ...symHeads.filter((o) => o !== sh && o.y > sh.y + 10 && Math.abs(o.x - sh.x) < 30).map((o) => o.y - 1));
    // Ratings printed inside the symbol (400AF/350AT, 60/40, 120V) are part of the drawing, not the words.
    const desc = boxes.filter((b) => b.x >= descX && b.x < right && b.y >= top - 1 && b.y < stop && b.str.trim() && !/^[\d./()-]*\d[\dA-Z./()-]*$/.test(b.str.trim()));
    // A line belongs to this legend when it starts under the DESCRIPTION column; it ends at a wide gap (the next table on the sheet).
    const all = linesOf(desc).filter((l) => l.boxes[0]!.x < startMax).map((l) => {
      let n = 1;
      while (n < l.boxes.length && l.boxes[n]!.x - (l.boxes[n - 1]!.x + l.boxes[n - 1]!.w) < Math.max(l.h * 4, 20)) n++;
      if (n === l.boxes.length) return l;
      const bx = l.boxes.slice(0, n);
      return { boxes: bx, top: Math.min(...bx.map((b) => b.y)), bottom: Math.max(...bx.map((b) => b.y + b.h)), h: Math.max(...bx.map((b) => b.h)), text: bx.map((b) => b.str.trim()).filter(Boolean).join(" ") };
    }), hs = all.map((l) => l.h).sort((a, b) => a - b), medH = hs[hs.length >> 1] ?? 0;
    // A title in much bigger letters (RECEPTACLES above a stacked table) is not a row.
    const lines = all.filter((l) => !(l.h > medH * 1.5));
    const groups: Line[][] = [];
    for (const l of lines) {
      const g = groups[groups.length - 1], prev = g?.[g.length - 1];
      // a line that opens with the same words as its row's first line ("NEMA 5-20R DUPLEX…" twice) starts the next row, however close
      const lead = (x: Line) => x.text.toUpperCase().split(/\s+/).slice(0, 3).join(" ");
      const repeats = !!g && lead(l).length >= 8 && lead(l) === lead(g[0]!);
      if (g && prev && !repeats && l.top - prev.bottom <= Math.max(l.h, prev.h) * 0.55) g.push(l); else groups.push([l]);
    }
    groups.forEach((g, gi) => {
      const t = g[0]!.top, b = g[g.length - 1]!.bottom, prev = groups[gi - 1], next = groups[gi + 1];
      const above = prev ? (prev[prev.length - 1]!.bottom + t) / 2 : Math.max(top, t - 6), below = next ? (b + next[0]!.top) / 2 : b + 6;
      entries.push({ desc: g.map((l) => l.text).join(" ").replace(/\s+/g, " ").trim(), symbol: { x: left, y: above, w: Math.max(4, descX - left - 2), h: Math.max(4, below - above) }, col: ci, sheetTop: top });
    });
  });
  return entries.length ? entries : parseTitledLegend(boxes);
}

/**
 * A legend with no column headings: a title ending in LEGEND ("POWER & DATA LEGEND"), then one row per symbol with the words in a column
 * and the drawn symbol to their left. Rows run on while the spacing between them holds; a much bigger gap or another heading ends the list.
 */
export function parseTitledLegend(boxes: TBox[]): LegendEntry[] {
  const entries: LegendEntry[] = [];
  const heads = boxes.filter((b) => /^([A-Z0-9 &/,.-]*\bLEGEND|SYMBOLS?( LIST| KEY)?):?$/.test(b.str.trim().toUpperCase()) && b.str.trim().length < 50).sort((a, b) => a.x - b.x || a.y - b.y);
  heads.forEach((hd, ci) => {
    const top = hd.y + hd.h, H = hd.h;
    // Starts of text runs just under the title, within a symbol's width or two of it: the words column is the commonest one.
    const near = boxes.filter((b) => b !== hd && b.y > top - 1 && b.y < top + 30 * H && b.x > hd.x - 3 * H && b.x < hd.x + 14 * H && /[A-Z]{3}/i.test(b.str));
    const starts = new Map<number, number>();
    for (const b of near) { const k = Math.round(b.x / 2) * 2; starts.set(k, (starts.get(k) ?? 0) + 1); }
    const mode = [...starts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
    if (!mode || mode[1] < 3) return;
    const descX = mode[0] - 2;
    if (descX - (hd.x - 2 * H) < 2 * H) return; // no room for a symbol to the left of the words
    // Each row: the run that starts the words column, plus the runs that carry on from it along the same line.
    const firsts = boxes.filter((b) => Math.abs(b.x - descX - 2) < Math.max(3, 0.6 * b.h) && b.y > top - 1 && b.str.trim()).sort((a, b) => a.y - b.y);
    const lines: Line[] = [];
    let last = top;
    const pitches: number[] = [];
    for (const f of firsts) {
      const gap = f.y - last;
      const med = pitches.length ? [...pitches].sort((a, b) => a - b)[Math.floor(pitches.length / 2)]! : 4 * H;
      if (gap > Math.max(3 * H, 2.5 * med)) break;
      if (boxes.some((b) => b.y > last + 0.5 && b.y < f.y - 0.5 && b.x < descX && b.x > hd.x - H && /LEGEND|SCHEDULE|NOTES?:?$/i.test(b.str))) break;
      if (lines.length) pitches.push(f.y - lines[lines.length - 1]!.top);
      const run: TBox[] = [f];
      for (;;) {
        const end = run[run.length - 1]!, nx = boxes.filter((b) => !run.includes(b) && Math.abs(b.y + b.h / 2 - (f.y + f.h / 2)) < f.h * 0.4 && b.x >= end.x + end.w - f.h && b.x - (end.x + end.w) < 2.5 * f.h).sort((a, b) => a.x - b.x)[0];
        if (!nx) break; run.push(nx);
      }
      lines.push({ boxes: run, top: f.y, bottom: f.y + f.h, h: f.h, text: run.map((b) => b.str).join("").replace(/\s+/g, " ").trim() });
      last = f.y + f.h;
    }
    const groups: Line[][] = [];
    for (const l of lines) {
      const g = groups[groups.length - 1], prev = g?.[g.length - 1];
      // a line that opens with the same words as its row's first line ("NEMA 5-20R DUPLEX…" twice) starts the next row, however close
      const lead = (x: Line) => x.text.toUpperCase().split(/\s+/).slice(0, 3).join(" ");
      const repeats = !!g && lead(l).length >= 8 && lead(l) === lead(g[0]!);
      if (g && prev && !repeats && l.top - prev.bottom <= Math.max(l.h, prev.h) * 0.55) g.push(l); else groups.push([l]);
    }
    if (groups.length < 3) return;
    const left = Math.min(hd.x - H, descX - 6 * H);
    groups.forEach((g, gi) => {
      const t = g[0]!.top, b = g[g.length - 1]!.bottom, prev = groups[gi - 1], next = groups[gi + 1];
      const above = prev ? (prev[prev.length - 1]!.bottom + t) / 2 : Math.max(top, t - H), below = next ? (b + next[0]!.top) / 2 : b + H;
      entries.push({ desc: g.map((l) => l.text).join(" ").replace(/\s+/g, " ").trim(), symbol: { x: left, y: above, w: Math.max(4, descX - left - 2), h: Math.max(4, below - above) }, col: 100 + ci, sheetTop: top });
    });
  });
  return entries;
}

/** The areas a sheet's legends take (symbols and words), one per legend, so a count on the same sheet can leave the legend's own samples out. */
export function legendAreas(es: LegendEntry[], boxes: TBox[]): Rect[] {
  const out: Rect[] = [];
  for (const col of [...new Set(es.map((e) => e.col))]) {
    const g = es.filter((e) => e.col === col);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const e of g) { x0 = Math.min(x0, e.symbol.x); y0 = Math.min(y0, e.symbol.y); x1 = Math.max(x1, e.symbol.x + e.symbol.w); y1 = Math.max(y1, e.symbol.y + e.symbol.h); }
    // the words to the right of the symbols, row by row: runs that carry on from the words column without a wide gap
    const sx = x1; let right = x1;
    for (const e of g) {
      const row = boxes.filter((b) => b.x >= sx - 2 && b.y + b.h / 2 > e.symbol.y && b.y + b.h / 2 < e.symbol.y + e.symbol.h && b.str.trim()).sort((a, b) => a.x - b.x);
      let end = sx;
      for (const b of row) { if (b.x - end > 2.5 * b.h) break; end = Math.max(end, b.x + b.w); }
      right = Math.max(right, end);
    }
    out.push({ x: x0, y: y0, w: right - x0, h: y1 - y0 });
  }
  return out;
}

const DEVICE = /RECEPTACLE|OUTLET|LUMINAIRE|TROFFER|DOWNLIGHT|FIXTURE|LIGHT|LAMP|SWITCH|SENSOR|SENOR|PHOTOCELL|PANEL|JUNCTION|CAMERA|SPEAKER|DETECTOR|STATION|HORN|DISCONNECT|STARTER|CONTACTOR|TRANSFORMER|GENERATOR|TERMINAL|CABINET|PULL|TELEPHONE|DATA|HEATER|FAN|DEVICE|MOTOR|CONNECTION POINT|EXIT|THERMOSTAT|MUD RING|FLOOR (BOX|CORE)|FURNITURE FEED|POWER POLE|QUADPLEX|DUPLEX/i;
const NOT_DEVICE = /NOTE REFERENCE|^(?!.*(MUD RING|\bBOX\b))(\S+\s+){0,3}CONDUIT|CABLE TRAY|BUS DUCT|TRENCH|HOME RUN|CONDUCTORS|TYPICAL EQUIPMENT|SYMBOLS OR ABBREVIATIONS|CONTACT\b.*NEMA|RELAY CONTACT|CAPACITOR|GROUND\b|LEGEND/i;
/** True for legend rows that are things to count (devices and equipment), false for notes, raceway lines and diagram parts. */
export const isCountable = (desc: string): boolean => DEVICE.test(desc) && !NOT_DEVICE.test(desc);

/** A short name for a legend row: the words up to the first dash or sentence break. */
export function shortName(desc: string): string {
  const s = desc.replace(/\s+/g, " ").trim().split(/\s[-–—]\s|\.\s|\s{2,}/)[0] ?? desc;
  const t = s.length > 60 ? s.slice(0, 57).trimEnd() + "…" : s;
  return t.charAt(0) + t.slice(1).toLowerCase();
}
