import type { OcrWord } from "../ocr";
import { classify } from "./detect";

/** Words OCR read off a drawing that can name a room: reading a drawing gives a lot of fragments, and a stray one beside a real label spoils it.
 *  Room names are the largest lettering on a plan; notes such as "GARAGE WALLS" are smaller and are not rooms. Used by the app and the back-test. */
const LONG_ROOM_WORDS = ["BEDROOM", "KITCHEN", "GARAGE", "CLOSET", "PANTRY", "LAUNDRY", "LIVING", "DINING", "OFFICE", "BATHROOM", "STORAGE", "UTILITY", "MECHANICAL"];
/** One letter off (BEDROON, KITCHFN): the engine often misreads one letter of drawn lettering and then gives the word no confidence. */
function nearRoomWord(t: string): string | null {
  const s = t.replace(/[^A-Za-z]/g, "").toUpperCase(); if (s.length < 6) return null;
  for (const w of LONG_ROOM_WORDS) {
    if (Math.abs(w.length - s.length) > 1) continue;
    let i = 0, j = 0, edits = 0;
    while (i < s.length && j < w.length && edits <= 1) {
      if (s[i] === w[j]) { i++; j++; continue; }
      edits++;
      if (s.length > w.length) i++; else if (s.length < w.length) j++; else { i++; j++; }
    }
    edits += (s.length - i) + (w.length - j);
    if (edits <= 1) return w;
  }
  return null;
}

export function roomLabelWords(words: OcrWord[], minConf = 35): OcrWord[] {
  words = words.map((w) => { if (w.conf >= minConf) return w; const n = nearRoomWord(w.text); return n ? { ...w, text: n, conf: minConf } : w; });
  const useful = (t: string) => /^(treads?|risers?|rises|runs|stairs?|primary|master|guest|dog|great|family|dining|living|mud|pantry|powder|room|walk|in|dinette|nook|bonus|loft|den|car|cov\.?|bath)$/i.test(t) || /^#\d{1,2}$/.test(t) || !!classify(t);
  const kept = words.filter((w) => w.conf >= minConf && useful(w.text.trim().replace(/[^A-Za-z/.#0-9-]/g, "").replace(/^([A-Za-z/.-]+)\d*$/, "$1")));
  // the third tallest, so one oversized fragment (a stray "In" boxed across two lines of a title) does not set the bar
  const tallest = kept.map((w) => w.y1 - w.y0).sort((a, b) => b - a)[Math.min(2, kept.length - 1)] ?? 0;
  return kept.filter((w) => w.y1 - w.y0 >= tallest * 0.5 || /^#\d/.test(w.text.trim()));
}

/** Plans often print "BEDROOM #2" with the number set apart, and reading the drawing can lose the word. A lone "#N" with no room word
 *  beside it is read as a bedroom number (an assumption the person can change in Rooms). Changes the texts in place. */
export function nameLoneNumbers(texts: { str: string; x: number; y: number; h?: number }[]): void {
  for (const t of texts) if (/^#\d{1,2}$/.test(t.str) && !texts.some((u) => u !== t && /bed|bath|room|office|den/i.test(u.str) && Math.abs(u.x - t.x) < 14 * Math.max(t.h ?? 1, 1) && Math.abs(u.y - t.y) < 4 * Math.max(t.h ?? 1, 1))) t.str = `Bedroom ${t.str}`;
}
