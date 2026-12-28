/** Reading and writing feet and inches the way people letter them on a plan. Everything here is inches. */
const clean = (t: string) => t.replace(/[“”″]|''|’’|‘‘/g, '"').replace(/[‘’′`´]/g, "'").replace(/[–—−]/g, "-").replace(/½/g, " 1/2").replace(/¼/g, " 1/4").replace(/¾/g, " 3/4").replace(/\s+/g, " ").trim();
const FRAC = String.raw`(\d{1,2})\s*\/\s*(2|4|8|16|32)`;
const frac = (a?: string, b?: string) => (a && b && Number(a) < Number(b) ? Number(a) / Number(b) : a ? NaN : 0);

/** One length to inches: 12'-6", 12' 6 1/2", 12.5', 12ft 6in, 150". A bare number is not a length unless `bareFeet`. */
export function parseInches(text: string, bareFeet = false): number | null {
  const s = clean(text).toLowerCase().replace(/\b(feet|foot|ft)\b\.?|(?<=\d)(feet|foot|ft)\.?/g, "'").replace(/\b(inches|inch|in)\b\.?|(?<=\d)(inches|inch|in)\b\.?/g, '"').replace(/\s+/g, " ").trim();
  let m: RegExpMatchArray | null, v: number | null = null;
  if ((m = s.match(/^(\d{1,3}(?:\.\d+)?)\s*'$/))) v = Number(m[1]) * 12;
  else if ((m = s.match(new RegExp(String.raw`^(\d{1,3})\s*'\s*-?\s*(\d{1,2}(?:\.\d+)?)(?:[\s-]+${FRAC})?\s*"?$`)))) { const i = Number(m[2]) + frac(m[3], m[4]); v = i < 12 ? Number(m[1]) * 12 + i : null; }
  else if ((m = s.match(new RegExp(String.raw`^(\d{1,3})\s*'\s*-?\s*${FRAC}\s*"?$`)))) v = Number(m[1]) * 12 + frac(m[2], m[3]);
  else if ((m = s.match(new RegExp(String.raw`^(\d{1,4}(?:\.\d+)?)(?:[\s-]+${FRAC})?\s*"$`)))) v = Number(m[1]) + frac(m[2], m[3]);
  else if (bareFeet && (m = s.match(/^\d{1,3}(?:\.\d+)?$/))) v = Number(s) * 12;
  return v !== null && Number.isFinite(v) && v > 0 && v <= 12000 ? v : null;
}

/** "12 x 14", 12'-6" x 10', written in the middle of a room: across first, then up and down. */
export function parseBySize(text: string): { x: number; y: number } | null {
  const p = clean(text).split(/\s*(?:x|X|×|\bby\b)\s*/); if (p.length !== 2) return null;
  const x = parseInches(p[0]!, true), y = parseInches(p[1]!, true);
  return x && y && x >= 24 && y >= 24 ? { x, y } : null;
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
/** Inches as 12'-6 1/2", to the nearest 1/`to` inch. */
export function fmtInches(inches: number, to = 16): string {
  const sign = inches < 0 ? "-" : "", t = Math.round(Math.abs(inches) * to), ft = Math.floor(t / (12 * to)), r = t - ft * 12 * to, whole = Math.floor(r / to), f = r - whole * to, g = f ? gcd(f, to) : 1;
  const i = f ? `${whole || ft ? `${whole} ` : ""}${f / g}/${to / g}` : `${whole}`;
  return ft ? `${sign}${ft}'-${i}"` : `${sign}${i}"`;
}
