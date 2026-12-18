import { dilate, simplify, traceContour, wallMask, type Raster } from "../rasterfill";
import { classify, detectRegions, inferOpenings, regionsToRooms, roomsFromPlan, type Region, type TextBit } from "./detect";
import { normLabel, type LabelPrefs } from "./labelmemory";
import type { Pt, Room, RoomType } from "./types";
import { area, centroid } from "./geom";
import { splitTails } from "./neck";

/**
 * Label-anchored room finding. A room label on the plan ("KITCHEN", "PRIMARY BEDROOM") says a room is there and roughly where, so every label
 * starts a room and the rooms grow outward at the same speed until they meet a wall or each other. The outside of the house is one more
 * competitor, so a doorway or an open porch hands the leak to "outside" instead of turning the whole envelope into one big room.
 *
 * Walls on a real print are the heavy strokes. Dimension chains, dashed outlines, fixtures and lettering are thin, so walls are taken from an
 * opening of the ink (erode then dilate) when that leaves a believable amount of wall, and from all the ink otherwise.
 */

export type Seed = { x: number; y: number; type: RoomType; text: string };

const erode = (m: Uint8Array, w: number, h: number, r: number): Uint8Array => {
  const inv = new Uint8Array(m.length); for (let i = 0; i < m.length; i++) inv[i] = m[i] ? 0 : 1;
  const d = dilate(inv, w, h, r); for (let i = 0; i < d.length; i++) d[i] = d[i] ? 0 : 1; return d;
};

const count = (m: Uint8Array) => { let c = 0; for (let i = 0; i < m.length; i++) if (m[i]) c++; return c; };

/** Words that sit on a plan next to a room name but are not rooms (fixtures, appliances, notes). */
const NOT_ROOMS = /\b(shower|tub|bathing|toilet|washer|dryer|vanity|lav|sink|range|oven|fridge|refrigerator|dishwasher|archer|acrylic|door|glass|above|raised|portion|attic|access|outline|room above|ceiling|vaulted|truss(es)?|down|up|countertop|pot|filler|island|detail|ref|heights?|walls?|floor|dr|mounted|cabinets?|condo|duplex|townhomes?|rough[- ]?in|built[- ]?ins?|headers?|beams?|joists?|lvl|lintels?)\b/i;

/** Group the words of a page into labels: neighbours on one line, or stacked one line under another, belong together. Needs word sizes. */
/** Dimension strings and notes ride along beside room names ("19'-8", "1/", "$"). Only words, a "1/2", or a short number or #number stay in a label. */
const keepsInLabel = (str: string) => {
  const s = str.trim(); if (!s) return false;
  if (/['"]/.test(s) || /^[xX×]$/.test(s)) return false; // quotes mark a dimension; a lone x sits between two of them
  if (/^(1\/2|#?\d{1,2})$/.test(s)) return true;
  if (/^[A-Za-z](?:[./][A-Za-z])+\.?$/.test(s)) return true; // W/C, W.I.C., W/D
  return /[A-Za-z]{2,}/.test(s) || /^[A-Za-z]$/.test(s) ? /^[A-Za-z0-9.#/&-]+$/.test(s) : false;
};

export function labelClusters(texts: TextBit[]): { str: string; x: number; y: number }[] {
  // a text run can carry a label and its dimension together ("GREAT ROOM 19'-8" x 21'-0""): keep the label's words and drop the rest
  // OCR leaves stray symbols inside words ("ROO™M"); ceiling-height notes ("9'-1" CLG. HT.") sit under room names and are not part of them
  const t = texts.map((b) => ({ ...b, chars: b.str.replace(/\s/g, "").length, str: b.str.trim().replace(/[^\x20-\x7E]/g, "").split(/\s+/).filter((w) => keepsInLabel(w) && !/^(clg|ht|ceil|ceiling|hgt)\.?$/i.test(w)).join(" ") })).filter((b) => b.str);
  const n = t.length, parent = t.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const hOf = (b: TextBit) => b.h ?? 12, wOf = (b: TextBit) => b.w ?? b.str.length * (b.h ?? 12) * 0.6;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const a = t[i], b = t[j], h = Math.max(hOf(a), hOf(b));
    // same lettering size. OCR can draw one word's box taller than its letters (a stray mark above it): then the letters' width says it
    // counted over the whole run as the page drew it: the box is that wide, not just the label words kept from it
    const perChar = (x: TextBit & { chars: number }) => wOf(x) / Math.max(1, x.chars);
    const sameSize = Math.abs(hOf(a) - hOf(b)) <= h * 0.35 || (a.w !== undefined && b.w !== undefined && Math.min(a.str.length, b.str.length) >= 3 && Math.abs(hOf(a) - hOf(b)) <= h * 0.5 && Math.abs(perChar(a) - perChar(b)) <= 0.2 * Math.max(perChar(a), perChar(b)));
    if (!sameSize) continue;
    const dy = Math.abs(a.y - b.y), dx = Math.abs(a.x - b.x);
    const gap = dx - (wOf(a) + wOf(b)) / 2;
    const sameLine = dy < h * 0.6 && gap < h * 1.6;
    const stacked = dy > h * 0.6 && dy < h * 2.1 && dx < Math.max(wOf(a), wOf(b)) * 0.75;
    if (sameLine || stacked) parent[find(i)] = find(j);
  }
  const groups = new Map<number, TextBit[]>();
  t.forEach((b, i) => { const r = find(i); (groups.get(r) ?? groups.set(r, []).get(r)!).push(b); });
  const out: { str: string; x: number; y: number }[] = [];
  for (const g of groups.values()) {
    if (g.length > 5) continue; // a paragraph of notes, not a label
    g.sort((a, b) => (Math.abs(a.y - b.y) < hOf(a) * 0.6 ? a.x - b.x : a.y - b.y));
    // a lone number between two words is a stray mark the OCR read beside the name ("GREAT 3 ROOM"); a number at the end is the room's ("BEDROOM 2")
    const words = g.map((b) => b.str.trim()).join(" ").split(" ");
    out.push({ str: words.filter((wd, k) => !(/^\d{1,2}$/.test(wd) && k > 0 && k < words.length - 1 && /[A-Za-z]{2,}/.test(words[k + 1]))).join(" "), x: g.reduce((s, b) => s + b.x, 0) / g.length, y: g.reduce((s, b) => s + b.y, 0) / g.length });
  }
  return out;
}

/** Appliance and fixture notes that only appear in a kitchen. */
const KITCHEN_WORDS = /^(range|cooktop|oven|ref\.?|refrig(erator)?|fridge|dw|d\/w|dishwasher|island|pantry)$/i;
const BATH_WORDS = /\b(shower|shwr|tub|bathtub|toilet|w\.?c\.?|vanity|lav|whirlpool|\d{2}\s*sh)\b/i;
const FURNITURE = /\b(billiards?|pool|ping\s*pong)\s+table\b/i;
const LAUNDRY_WORDS = /\b(washer|dryer|w\/d|wd|laundry)\b/i;
const CLOSET_WORDS = /\b(shelving|shelves|shelf|she|rod|s\s*&\s*r|closet|clos\.?|linen|lin\.?)\b/i;
const inPoly = (p: Pt, poly: Pt[]) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c; } return c; };

/** The labels on a page that name a room, with the point each one starts from. `prefs` carries what the person has taught it. */
const ROOM_NOUN = /\b(garage|porch|patio|deck|bedroom|bed|kitchen|dining|living|family|great|bath|laundry|office|basement|foyer|entry|closet|pantry|mudroom)\b/gi;
/** A run of room names joined with AREA or repeated nouns is a schedule of areas, not a label: three room nouns, or two with the word AREA. */
export function isAreaList(s: string): boolean {
  const n = new Set((s.match(ROOM_NOUN) ?? []).map((w) => w.toLowerCase())).size;
  return n >= 3 || (n >= 2 && /\barea\b/i.test(s) && !/\//.test(s));
}

/** Notes that sit on a foundation plan's unfinished parts. Not rooms, but they mark where the drawing is. */
const PLAN_ANCHOR = /\b(unexcavated|crawl\s*space|unfinished)\b/i;

export function roomSeeds(texts: TextBit[], prefs?: LabelPrefs): Seed[] {
  const seeds: Seed[] = [];
  for (const c of labelClusters(texts)) {
    if (c.str.length > 40) continue;
    if (isAreaList(c.str)) continue; // an area schedule's row titles (GARAGE AREA COVERED PORCH COVERED PATIO), not a room
    const dog = /\bdog\s+(shower|wash)\b|\b(toilet|w\.?c\.?)\s+(room|ro\S{0,2}m|rm\.?)(?=\s|$)/i.test(c.str); // a fixture word on its own is not a room, but these are
    if (NOT_ROOMS.test(c.str) && !dog) continue;
    const k = classify(c.str); if (!k) continue;
    const key = normLabel(c.str);
    if (prefs?.ignore.includes(key)) continue;
    seeds.push({ x: c.x, y: c.y, type: prefs?.types[key] ?? k.type, text: c.str });
  }
  // a laundry drawn with just its WASHER and DRYER and no room name: the pair names the room
  const wd = (re: RegExp) => texts.filter((b) => re.test(b.str));
  for (const d of wd(/\bdryer\b/i)) {
    const h = d.h ?? 12, wsh = wd(/\bwasher\b/i).find((b) => Math.hypot(b.x - d.x, b.y - d.y) < h * 14);
    if (!wsh) continue;
    const x = (d.x + wsh.x) / 2, y = (d.y + wsh.y) / 2;
    if (seeds.some((s) => s.type === "laundry" && Math.hypot(s.x - x, s.y - y) < h * 20) || prefs?.ignore.includes("laundry")) continue;
    seeds.push({ x, y, type: prefs?.types["laundry"] ?? "laundry", text: "Laundry" });
  }
  // the stair run is noted with its treads and risers, in a block too long to read as one label
  for (const b of texts) if (/^(treads|risers?|rises|runs)$/i.test(b.str.trim()) && !seeds.some((s) => s.type === "stairs" && Math.hypot(s.x - b.x, s.y - b.y) < (b.h ?? 12) * 14)) {
    if (!prefs?.ignore.includes("stairs")) seeds.push({ x: b.x, y: b.y, type: prefs?.types["stairs"] ?? "stairs", text: "Stairs" });
  }
  return seeds;
}

export type GrowOpts = { doorPx: number; tickPx?: number; wallOpenPx: number; envPx?: number; garagePx?: number; windowPx?: number[]; hatchPx?: number; speckPx?: number; thinPx?: number; minAreaPx: number; maxAreaPx: number; threshold?: number; simplifyEps?: number };
export type GrowResult = { regions: (Region & { seed: number })[]; walls: Uint8Array; heavy: boolean; claimed: Uint8Array; outside: Uint8Array; outWin?: Uint8Array | null; hatched?: boolean };

/** Opening: drop every stroke thinner than 2r+1 pixels. */
const open = (m: Uint8Array, w: number, h: number, r: number) => dilate(erode(m, w, h, r), w, h, r);

/** Drop ink blobs smaller than `minPx` across: lettering, dimension digits and arrowheads that survive the opening are not walls. */
export function dropSpecks(m: Uint8Array, w: number, h: number, minPx: number): Uint8Array {
  const out = m.slice(), seen = new Uint8Array(m.length), stack = new Int32Array(m.length);
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || seen[s]) continue;
    let sp = 0, x0 = w, y0 = h, x1 = 0, y1 = 0; const members: number[] = [];
    stack[sp++] = s; seen[s] = 1;
    while (sp) {
      const i = stack[--sp], x = i % w, y = (i - x) / w; members.push(i);
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue; const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx; if (m[j] && !seen[j]) { seen[j] = 1; stack[sp++] = j; }
      }
    }
    if (Math.max(x1 - x0, y1 - y0) < minPx) for (const i of members) out[i] = 0;
  }
  return out;
}

/** Drop ink that runs nearly the whole width or height of the crop: the sheet's border frame and title-block rules. Left in, the frame
 *  closes the house off from the paper around it, and a garage with an open door fills down to the sheet edge. Only ink the crop cuts
 *  through counts, so the house itself, which sits inside the crop's margin, is never dropped. */
export function dropFrame(m: Uint8Array, w: number, h: number, share = 0.75, thickPx = 5): Uint8Array {
  const out = m.slice(), seen = new Uint8Array(m.length), stack = new Int32Array(m.length);
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || seen[s]) continue;
    let sp = 0, x0 = w, y0 = h, x1 = 0, y1 = 0; const members: number[] = [];
    stack[sp++] = s; seen[s] = 1;
    while (sp) {
      const i = stack[--sp], x = i % w, y = (i - x) / w; members.push(i);
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i >= w ? i - w : -1, i < m.length - w ? i + w : -1]) if (j >= 0 && m[j] && !seen[j]) { seen[j] = 1; stack[sp++] = j; }
    }
    const edge = x0 <= 1 || y0 <= 1 || x1 >= w - 2 || y1 >= h - 2; // the frame is cut by the crop; a house drawing sits inside its margin
    // and it is only a few lines, a few pixels thick: far less ink than a house, whose dimension lines can also run to the crop edge
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1, thinInk = members.length <= 2 * (bw + bh) * thickPx;
    if (edge && thinInk && (bw >= w * share || bh >= h * share)) for (const i of members) out[i] = 0;
  }
  return out;
}

/** Clear ink rows that run unbroken from one side of the crop to the other, and columns from top to bottom: the sheet's border and
 *  title-block rules, which a crop cuts across. A house wall always has a door or a window in it, and the crop has paper beside it. */
export function dropBorderLines(m: Uint8Array, w: number, h: number): Uint8Array {
  const out = m.slice();
  for (let y = 0; y < h; y++) { let full = true; for (let x = 0; x < w; x++) if (!m[y * w + x]) { full = false; break; } if (full) out.fill(0, y * w, y * w + w); }
  for (let x = 0; x < w; x++) { let full = true; for (let y = 0; y < h; y++) if (!m[y * w + x]) { full = false; break; } if (full) for (let y = 0; y < h; y++) out[y * w + x] = 0; }
  return out;
}

/** Fill cross-hatching solid: close the ink by `r`, but keep a filled pixel only where the ink around it is dense, as it is inside a
 *  hatched wall band. Single lines (cabinets, fixtures, dimensions) are sparse and stay as they were, so rooms are not cut up. */
export function fillHatch(m: Uint8Array, w: number, h: number, r: number, minShare = 0.2): Uint8Array {
  const closed = erode(dilate(m, w, h, r), w, h, r);
  const S = new Int32Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += m[y * w + x] ? 1 : 0; S[(y + 1) * (w + 1) + x + 1] = S[y * (w + 1) + x + 1] + row; } }
  const R = r, out = m.slice();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; if (m[i] || !closed[i]) continue;
    const xa = Math.max(0, x - R), xb = Math.min(w, x + R + 1), ya = Math.max(0, y - R), yb = Math.min(h, y + R + 1);
    const ink = S[yb * (w + 1) + xb] - S[ya * (w + 1) + xb] - S[yb * (w + 1) + xa] + S[ya * (w + 1) + xa];
    if (ink >= minShare * (xb - xa) * (yb - ya)) out[i] = 1;
  }
  return out;
}

/** Dimension lines drawn across a room (a "10'-0"" string from wall to wall) are as thin as the walls on a print that draws walls as
 *  single or double thin lines, and they cut the room in two. A dimension line ends in short 45-degree ticks that cross it on both sides;
 *  walls do not. Erase each thin straight run between its first and last tick, keeping any pixel where a line crosses it. `t` is about
 *  half a tick's length in pixels. */
export function dropDimLines(m: Uint8Array, w: number, h: number, t: number): Uint8Array {
  if (t < 3) return m;
  const out = m.slice(), k = Math.max(3, Math.round(t * 0.4)), far = 2 * t + 3;
  const ink = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && m[y * w + x] === 1;
  // a tick at (x, y) on a line along (ax, ay): ink along one diagonal both ways for d = 2..t, and short: clear on at least one side further out
  const diag = (x: number, y: number, dx: number, dy: number) => {
    let a = 0, b = 0; for (let d = 2; d <= t; d++) { if (ink(x + d * dx, y + d * dy) || ink(x + d * dx + 1, y + d * dy) || ink(x + d * dx - 1, y + d * dy)) a++; if (ink(x - d * dx, y - d * dy) || ink(x - d * dx + 1, y - d * dy) || ink(x - d * dx - 1, y - d * dy)) b++; }
    const need = 0.8 * (t - 1);
    return a >= need && b >= need && (!ink(x + far * dx, y + far * dy) || !ink(x - far * dx, y - far * dy));
  };
  // and the other diagonal clear on at least one side: inside a filled wall every diagonal is ink
  const clear = (x: number, y: number, dx: number, dy: number) => { let a = 0, b = 0; for (let d = 2; d <= t; d++) { if (ink(x + d * dx, y + d * dy)) a++; if (ink(x - d * dx, y - d * dy)) b++; } return Math.min(a, b) <= 0.3 * (t - 1); };
  const tick = (x: number, y: number) => (diag(x, y, 1, -1) && clear(x, y, 1, 1)) || (diag(x, y, 1, 1) && clear(x, y, 1, -1));
  const scan = (horiz: boolean) => {
    const A = horiz ? h : w, B = horiz ? w : h;
    const at = (a: number, b: number) => (horiz ? ink(b, a) : ink(a, b));
    for (let a = 0; a < A; a++) {
      let b = 0;
      while (b < B) {
        if (!at(a, b)) { b++; continue; }
        const b0 = b; while (b < B && at(a, b)) b++;
        const b1 = b; if (b1 - b0 < 4 * t) continue;
        // thin along most of its length: nothing just beside it
        let thin = 0; for (let c = b0; c < b1; c++) if (!at(a - k, c) && !at(a + k, c)) thin++;
        if (thin < 0.6 * (b1 - b0)) continue;
        const ticks: number[] = [];
        for (let c = b0; c < b1; c++) { const x = horiz ? c : a, y = horiz ? a : c; if (tick(x, y)) { if (!ticks.length || c - ticks[ticks.length - 1] > 2 * t) ticks.push(c); } }
        if (ticks.length < 2) continue;
        // hatching on a foundation or rated wall crosses its outline every few ticks' lengths; a dimension chain's ticks are feet apart
        let close = false; for (let j = 1; j < ticks.length; j++) if (ticks[j] - ticks[j - 1] < 8 * t) close = true;
        if (close) continue;
        // a dimension line stops just past its end ticks; a wall line that a dimension's tick happens to sit on runs on
        if (ticks[0] - b0 > 5 * t || b1 - 1 - ticks[ticks.length - 1] > 5 * t) continue;
        // a line two or three pixels wide is one line: clear its neighbouring rows over the same span too
        for (let e = a - 2; e <= a + 2; e++) { if (e < 0 || e >= A) continue;
          for (let c = ticks[0]; c <= ticks[ticks.length - 1]; c++) if (at(e, c) && (!at(e - k, c) || !at(e + k, c))) { if (horiz) out[e * w + c] = 0; else out[c * w + e] = 0; } }
      }
    }
  };
  scan(true); scan(false);
  return out;
}

export function wallsOf(img: Raster, wallOpenPx: number, threshold = 170, minSpanPx = 0, hatchPx = 0, tickPx = 0): { walls: Uint8Array; heavy: boolean } {
  let all = wallMask(img, threshold);
  if (tickPx > 0) all = dropDimLines(all, img.w, img.h, tickPx);
  if (hatchPx > 0) all = dropFrame(all, img.w, img.h);
  if (wallOpenPx < 1) return { walls: all, heavy: false };
  // A wall drawn as two thin lines with cross-hatching between (a 2x6 or fire-rated wall) is no heavier than a dimension line until the
  // hatching is filled in: close the ink by about a wall's half-thickness first, so the hatched band becomes one solid wall.
  let hv = open(hatchPx > 0 ? fillHatch(all, img.w, img.h, hatchPx) : all, img.w, img.h, wallOpenPx);
  if (minSpanPx > 0) hv = dropSpecks(hv, img.w, img.h, minSpanPx);
  const a = count(all), b = count(hv);
  // thin single-line walls vanish under the opening; only trust the heavy mask when it keeps a real share of the ink
  return b > 200 && b >= a * 0.12 ? { walls: hv, heavy: true } : { walls: all, heavy: false };
}

export function growRooms(img: Raster, seeds: Seed[], o: GrowOpts): GrowResult {
  const { w, h } = img, n = w * h;
  const { walls, heavy } = wallsOf(img, o.wallOpenPx, o.threshold ?? 170, o.speckPx ?? 0, o.hatchPx ?? 0, o.tickPx ?? 0);
  const Rbig = Math.max(1, Math.round(o.doorPx / 2));
  const q = new Int32Array(n), L = new Int16Array(n);
  const nbrs = (i: number, x: number) => [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i >= w ? i - w : -1, i < n - w ? i + w : -1];

  // the outside: whatever the border reaches once the walls are closed by a few feet, so a window gap in an outside wall is not a way out
  // close on a padded copy: a tight crop leaves less than the closing radius of paper around the house, and the outside would be filled in
  const closeWalls = (r: number, m = walls) => {
    const pad = r + 2, pw = w + 2 * pad, ph = h + 2 * pad, big = new Uint8Array(pw * ph);
    for (let y = 0; y < h; y++) big.set(m.subarray(y * w, y * w + w), (y + pad) * pw + pad);
    const closedBig = erode(dilate(big, pw, ph, r), pw, ph, r), out = new Uint8Array(n);
    for (let y = 0; y < h; y++) out.set(closedBig.subarray((y + pad) * pw + pad, (y + pad) * pw + pad + w), y * w);
    return out;
  };
  const flood = (block: Uint8Array) => {
    const out = new Uint8Array(n); let t = 0; const add = (c: number) => { if (!block[c] && !out[c]) { out[c] = 1; q[t++] = c; } };
    for (let x = 0; x < w; x++) { add(x); add((h - 1) * w + x); } for (let y = 0; y < h; y++) { add(y * w); add(y * w + w - 1); }
    for (let hd = 0; hd < t; hd++) { const i = q[hd], x = i % w; for (const j of nbrs(i, x)) if (j >= 0 && !block[j] && !out[j]) { out[j] = 1; q[t++] = j; } }
    return out;
  };
  const outside = flood(o.envPx && o.envPx > 0 ? closeWalls(o.envPx) : walls);
  // A garage drawn with its overhead doors left open (no line across them) is open to the outside wider than that closing, and its label
  // starts outside. Close the walls across a gap as wide as a garage front (28 ft) as well, and let only a garage take what that keeps in.
  const gar = o.garagePx && o.garagePx > (o.envPx ?? 0) && seeds.some((s) => s.type === "garage") ? flood(closeWalls(o.garagePx)) : null;
  const garOnly = gar ? outside.map((v, i) => (v && !gar[i] ? 1 : 0)) : null;
  const outFor = (t: RoomType) => (gar && t === "garage" ? gar : outside);
  // The closing that keeps the outside out of the windows also fills any notch or court of the house narrower than twice its radius, and
  // the paper between the house and the dimension chains: a room then grows out through a window into it. With the walls closed only by
  // a window's width the outside does reach those, and a room whose label it does not reach gives back whatever of it lies out there.
  // The sheet's border frame is left out of this one: a few feet below the house it would close off the strip in between.
  // Tried at a few widths, narrowest first: a bay or a wide window lets the outside in at the narrow one, and the room then gives back what
  // lies outside at the first width that keeps its label in.
  const unframed = o.windowPx?.length ? dropBorderLines(dropFrame(walls, w, h, 0.75, Math.max(5, Math.round(o.windowPx[0] / 5))), w, h) : null;
  const outWins = unframed ? o.windowPx!.map((r) => flood(closeWalls(r, unframed))) : [];
  const outWin = outWins[0] ?? null;

  const claimed = new Uint8Array(n);
  const regions: (Region & { seed: number })[] = [];
  let pending = seeds.map((_, i) => i);
  // big doorway radius first so a doorway cannot join two rooms; then smaller radii for the small rooms the big one erased (a W/C, a closet)
  const tiers = [...new Set([Rbig, Math.max(1, Math.round(Rbig * 0.28)), Math.max(1, Math.round(Rbig * 0.09))])];
  for (const R of tiers) {
    if (!pending.length) break;
    const blocked = new Uint8Array(n); const near = dilate(claimed, w, h, 1);
    for (let i = 0; i < n; i++) blocked[i] = walls[i] | near[i];
    const closed = dilate(blocked, w, h, R);
    const free = (x: number, y: number, out = outside) => x >= 0 && y >= 0 && x < w && y < h && !closed[y * w + x] && !out[y * w + x];
    const start = new Map<number, number>();
    for (const si of pending) {
      const sx = Math.round(seeds[si].x), sy = Math.round(seeds[si].y); let hit = -1;
      // a closet label in a closet too small to stay open at this radius would start in the hall outside: leave it to a smaller radius
      const reach = seeds[si].type === "closet" ? Math.max(3, Math.round(R * 0.3)) : R * 2 + 6;
      // Only a start the label can reach without crossing a wall: in a room narrower than the doorway closing (a 2'-7" mechanical
      // chase), the nearest open pixel is in the room on the other side of the wall, and the label would name that room.
      const side = 2 * reach + 1, seen = new Uint8Array(side * side), lq: number[] = [];
      const at = (x: number, y: number) => (y - sy + reach) * side + (x - sx + reach);
      const inWin = (x: number, y: number) => Math.abs(x - sx) <= reach && Math.abs(y - sy) <= reach && x >= 0 && y >= 0 && x < w && y < h;
      for (let r = 0; r <= reach && !lq.length; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        const x = sx + dx, y = sy + dy; if (lq.length || !inWin(x, y) || walls[y * w + x]) continue; seen[at(x, y)] = 1; lq.push(y * w + x);
      }
      for (let hd = 0; hd < lq.length; hd++) { const i = lq[hd], x = i % w, y = (i - x) / w;
        for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) if (inWin(nx, ny) && !walls[ny * w + nx] && !seen[at(nx, ny)]) { seen[at(nx, ny)] = 1; lq.push(ny * w + nx); } }
      for (let r = 0; r <= reach && hit < 0; r++) for (let dy = -r; dy <= r && hit < 0; dy++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue; if (free(sx + dx, sy + dy, outFor(seeds[si].type)) && seen[at(sx + dx, sy + dy)]) { hit = (sy + dy) * w + sx + dx; break; }
      }
      if (hit >= 0) start.set(si, hit);
    }
    // labels of one kind in one unbroken space name one room (WASHER and DRYER beside LAUNDRY)
    const placed: number[] = []; const typeSeen = new Map<RoomType, Uint8Array>();
    for (const si of pending) {
      const c = start.get(si); if (c === undefined) continue;
      const t = seeds[si].type; let vis = typeSeen.get(t);
      // ...one kind and one name: a bedroom whose door the closing leaves open to the master suite is still its own room
      if (vis && vis[c] && placed.some((pj) => seeds[pj].type === t && normLabel(seeds[pj].text) === normLabel(seeds[si].text))) continue;
      if (!vis) { vis = new Uint8Array(n); typeSeen.set(t, vis); }
      let tl = 0; q[tl++] = c; vis[c] = 1;
      for (let hd = 0; hd < tl; hd++) { const i = q[hd], x = i % w; for (const j of nbrs(i, x)) if (j >= 0 && !closed[j] && !vis[j]) { vis[j] = 1; q[tl++] = j; } }
      placed.push(si);
    }
    typeSeen.clear();
    if (!placed.length) continue;
    L.fill(-1);
    let head = 0, tail = 0;
    placed.forEach((si, k) => { const c = start.get(si)!; L[c] = k + 1; q[tail++] = c; });
    for (let i = 0; i < n; i++) if (gar ? gar[i] : outside[i]) L[i] = 0;
    // A reach-in closet opens to its bedroom across its whole width, wider than any doorway, so nothing closes it off: grown at the same
    // pace, its label would take the half of the bedroom nearest it. Closets grow at half pace; one closed in by walls still fills.
    const slow = placed.map((si) => seeds[si].type === "closet");
    const isGar = placed.map((si) => seeds[si].type === "garage");
    const ok = (j: number, id: number) => L[j] < 0 && (!garOnly || !garOnly[j] || isGar[id - 1]);
    const spread = (block: Uint8Array, maxDepth: number, paced = false) => {
      let layerEnd = tail, depth = 0;
      while (head < tail && depth < maxDepth) {
        while (head < layerEnd) {
          const i = q[head++], x = i % w, id = L[i];
          if (paced && id > 0 && slow[id - 1] && depth % 2 === 1) { q[tail++] = i; continue; }
          if (x > 0 && !block[i - 1] && ok(i - 1, id)) { L[i - 1] = id; q[tail++] = i - 1; }
          if (x < w - 1 && !block[i + 1] && ok(i + 1, id)) { L[i + 1] = id; q[tail++] = i + 1; }
          if (i >= w && !block[i - w] && ok(i - w, id)) { L[i - w] = id; q[tail++] = i - w; }
          if (i < n - w && !block[i + w] && ok(i + w, id)) { L[i + w] = id; q[tail++] = i + w; }
        }
        layerEnd = tail; depth++;
      }
    };
    spread(closed, 1 << 30, true);
    // give back the margin the doorway closing ate (square closing, so a corner is up to twice R away by 4-connected steps). Rooms only.
    head = 0; tail = 0;
    for (let i = 0; i < n; i++) if (L[i] > 0) q[tail++] = i;
    spread(blocked, 2 * R + 4);

    placed.forEach((si, k) => {
      const ow = outWins.find((m) => !m[start.get(si)!]); // none: a garage or porch open to the outside by more than a window
      if (ow) for (let i = 0; i < n; i++) if (L[i] === k + 1 && ow[i]) L[i] = 0;
    });

    const done = new Set<number>();
    placed.forEach((si, k) => {
      const id = k + 1; let x0 = w, y0 = h, x1 = 0, y1 = 0, areaPx = 0;
      for (let i = 0; i < n; i++) if (L[i] === id) { const x = i % w, y = (i - x) / w; areaPx++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      if (areaPx < o.minAreaPx || areaPx > o.maxAreaPx) return;
      const pad = 2, bx0 = Math.max(0, x0 - pad), by0 = Math.max(0, y0 - pad), bx1 = Math.min(w - 1, x1 + pad), by1 = Math.min(h - 1, y1 + pad);
      const cw = bx1 - bx0 + 1, ch = by1 - by0 + 1; let m = new Uint8Array(cw * ch);
      for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) if (L[(y + by0) * w + x + bx0] === id) m[y * cw + x] = 1;
      // trim thin spurs left where the territory leaked a little way down a doorway
      const trim = Math.max(1, Math.round(R * 0.4));
      m = dilate(erode(m, cw, ch, trim), cw, ch, trim);
      const ring = simplify(traceContour(m, cw, ch), o.simplifyEps ?? Math.max(2, Math.round(Rbig * 0.06)));
      if (ring.length < 3) return;
      if (o.thinPx && Math.min(x1 - x0, y1 - y0) < o.thinPx) return; // a strip along a wall (hatching, a cabinet run), not a room
      for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) if (m[y * cw + x]) claimed[(y + by0) * w + x + bx0] = 1;
      regions.push({ poly: ring.map((p) => ({ x: p.x + bx0, y: p.y + by0 })), areaPx, bbox: { x0: bx0, y0: by0, x1: bx1, y1: by1 }, radiusPx: R, seed: si });
      done.add(si);
    });
    pending = pending.filter((si) => !done.has(si) && !placed.includes(si));
  }
  return { regions, walls, heavy, claimed, outside, outWin, hatched: (o.hatchPx ?? 0) > 0 };
}

/** The part of a sheet that holds the floor plan: the biggest cluster of room labels, plus a margin for the walls and dimension strings.
 *  A sheet often carries a second, larger drawing (a kitchen detail) whose labels would otherwise pull the plan area across the page. Page units. */
export function planArea(texts: TextBit[], marginPu: number, linkPu: number): { x0: number; y0: number; x1: number; y1: number } | null {
  const found = roomSeeds(texts); if (!found.length) return null;
  const seeds: Seed[] = [...found, ...labelClusters(texts).filter((c) => PLAN_ANCHOR.test(c.str) && c.str.length <= 40).map((c) => ({ x: c.x, y: c.y, type: "other" as const, text: c.str }))];
  const parent = seeds.map((_, i) => i); const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < seeds.length; i++) for (let j = i + 1; j < seeds.length; j++) if (Math.hypot(seeds[i].x - seeds[j].x, seeds[i].y - seeds[j].y) < linkPu) parent[find(i)] = find(j);
  const groups = new Map<number, Seed[]>(); seeds.forEach((s, i) => { const r = find(i); (groups.get(r) ?? groups.set(r, []).get(r)!).push(s); });
  const sorted = [...groups.values()].sort((a, b) => b.length - a.length);
  let best = sorted[0];
  // a duplex or condo drawn side by side: each unit's labels make a group of their own, and each has its own kitchen (or, on the
  // foundation plan, its own basement). Another group that repeats that room close by is the next unit, not a second drawing; a sheet
  // with two floors of one house side by side repeats neither.
  const box = (g: Seed[]) => ({ x0: Math.min(...g.map((s) => s.x)), y0: Math.min(...g.map((s) => s.y)), x1: Math.max(...g.map((s) => s.x)), y1: Math.max(...g.map((s) => s.y)) });
  const unitRoom = (g: Seed[]) => g.some((s) => s.type === "kitchen") ? "kitchen" : g.some((s) => s.type === "basement") ? "basement" : null;
  const key = unitRoom(best);
  if (key) for (const g of sorted.slice(1)) {
    if (g.length < 2 || unitRoom(g) !== key || g.length < best.length * 0.3) continue;
    const a = box(best), b = box(g), gap = Math.hypot(Math.max(0, b.x0 - a.x1, a.x0 - b.x1), Math.max(0, b.y0 - a.y1, a.y0 - b.y1));
    if (gap < linkPu * 2.5) best = [...best, ...g];
  }
  // two or fewer labels (a foundation plan) say little about where the drawing ends: look further out from them
  if (best.length < 3) marginPu *= 2.5;
  return { x0: Math.min(...best.map((s) => s.x)) - marginPu, y0: Math.min(...best.map((s) => s.y)) - marginPu, x1: Math.max(...best.map((s) => s.x)) + marginPu, y1: Math.max(...best.map((s) => s.y)) + marginPu };
}

/**
 * Rooms for one rendered floor plan. Label-anchored growth first (every room label starts a room); then closed spaces that carry no label
 * (halls, closets) are picked up with the closed-shape method over what is left. Falls back to the closed-shape method alone when the plan has
 * fewer than two room labels. `origin` is where the raster's top-left sits on the sheet, in feet.
 */
export function roomsFromSheet(img: Raster, texts: TextBit[], feetPerPx: number, opts: { anchor?: (c: Pt, halfW: number, halfH: number, push: number) => Pt | null; minSqFt?: number; maxSqFt?: number; doorFt?: number; origin?: Pt; prefs?: LabelPrefs; hints?: TextBit[]; paperPx?: number } = {}): { rooms: Room[]; labelled: number; missed: Seed[] } {
  const origin = opts.origin ?? { x: 0, y: 0 };
  const seeds = roomSeeds(texts, opts.prefs);
  // a name set outside its room with a leader arrow: the room is where the arrow points
  if (opts.anchor) { const hs = texts.map((t) => t.h ?? 0).filter((v) => v > 0).sort((a, b) => a - b), lineH = hs[Math.floor(hs.length / 2)] ?? 12;
    for (const sd of seeds) { const t = opts.anchor({ x: sd.x, y: sd.y }, Math.max(2, sd.text.length * lineH * 0.5), lineH, lineH * 0.8); if (t) { sd.x = t.x; sd.y = t.y; } } }
  const shift = (rooms: Room[]) => (origin.x || origin.y ? rooms.map((r) => ({ ...r, poly: r.poly.map((p) => ({ x: p.x + origin.x, y: p.y + origin.y })) })) : rooms);
  // one label is too little to trust growth from, except a foundation plan's lone basement, which is the one space the sheet draws
  if (seeds.length < 2 && !(seeds.length === 1 && seeds[0].type === "basement")) return { rooms: shift(roomsFromPlan(img, texts, feetPerPx, opts).rooms), labelled: 0, missed: [] };
  const ppf = 1 / feetPerPx, pxPerSqFt = ppf * ppf, door = opts.doorFt ?? 3.4;
  const px = (ft: number) => Math.max(1, Math.round(ft * ppf));
  const run = (sd: Seed[], hatch = false) => growRooms(img, sd, { doorPx: px(door), tickPx: opts.paperPx ? Math.round(0.04 * opts.paperPx) : 0, wallOpenPx: Math.max(1, Math.round(0.0185 * ppf)), envPx: px(10), garagePx: px(14), windowPx: [px(3.5), px(4.75)], hatchPx: hatch ? px(0.15) : 0, speckPx: px(1.2), thinPx: px(1.8), minAreaPx: Math.round((opts.minSqFt ?? 8) * pxPerSqFt), maxAreaPx: Math.round((opts.maxSqFt ?? 2500) * pxPerSqFt) });
  let use = seeds, g = run(use);
  // labels that grew no room of their own: on plans that draw walls as two lines with cross-hatching the walls read as thin lines and
  // the rooms behind them leak outside. Try again with the hatching filled in, and keep that read only if it finds more rooms.
  if (g.regions.length < use.length) { const h = run(use, true); if (h.regions.length > g.regions.length) g = h; }
  // a stair seed comes from the tread notes alone; if it swallowed a whole open space it was not where the stairs are, so grow again without it
  const bigStair = g.regions.filter((r) => use[r.seed].type === "stairs" && r.areaPx / pxPerSqFt > 160).map((r) => r.seed);
  if (bigStair.length) { use = use.filter((_, i) => !bigStair.includes(i)); g = run(use, g.hatched); }
  // a bedroom label that grew over concrete, slab or garage notes is a stray number (a detail callout), not a bedroom: grow again without it
  { const NOT_BED = /\b(garage|concrete|slab|granular)\b/i;
    const stray = g.regions.filter((r) => use[r.seed].type === "bedroom" && texts.some((t) => NOT_BED.test(t.str) && inPoly({ x: t.x, y: t.y }, r.poly))).map((r) => r.seed);
    if (stray.length) { use = use.filter((_, i) => !stray.includes(i)); g = run(use, g.hatched); } }
  // two garage labels in one open space (a note about "garage walls" beside the real "2 CAR GARAGE") split it in two: keep the fuller label
  { const gs = g.regions.filter((r) => use[r.seed].type === "garage"), drop = new Set<number>();
    for (let i = 0; i < gs.length; i++) for (let j = i + 1; j < gs.length; j++) {
      const a = gs[i], b = gs[j], gap = px(1);
      if (a.bbox.x1 + gap < b.bbox.x0 || b.bbox.x1 + gap < a.bbox.x0 || a.bbox.y1 + gap < b.bbox.y0 || b.bbox.y1 + gap < a.bbox.y0) continue;
      drop.add(use[a.seed].text.length >= use[b.seed].text.length ? b.seed : a.seed);
    }
    if (drop.size) { use = use.filter((_, i) => !drop.has(i)); g = run(use, g.hatched); } }
  // a patio label set outside the walls can run off along the strip between the house and its dimension lines, around or along a whole
  // row of townhomes: a band over 45 ft long and five times as long as deep, or one that fills little of its box, is no patio. Grow without it and size the patio from its label instead.
  // Another patio label along the same band takes it over once the first is gone, so look again.
  const stripSeeds: Seed[] = [];
  for (let k = 0; k < 4; k++) {
    const strip = g.regions.filter((r) => { const bw = r.bbox.x1 - r.bbox.x0, bh = r.bbox.y1 - r.bbox.y0; return use[r.seed].type === "porch" && Math.max(bw, bh) > px(45) && (r.areaPx < 0.4 * bw * bh || Math.max(bw, bh) > 5 * Math.min(bw, bh)); }).map((r) => r.seed);
    if (!strip.length) break;
    stripSeeds.push(...strip.map((i) => use[i])); use = use.filter((_, i) => !strip.includes(i)); g = run(use, g.hatched);
  }
  const taken = new Uint8Array(img.w * img.h); const dil = dilate(g.claimed, img.w, img.h, 2);
  for (let i = 0; i < taken.length; i++) taken[i] = dil[i];
  // the outside of the house counts as wall for the leftovers, so an unlabeled great room with a patio door is still a closed space
  const outer = dilate(g.outside, img.w, img.h, 1), wallsIn = new Uint8Array(img.w * img.h);
  for (let i = 0; i < wallsIn.length; i++) wallsIn[i] = g.walls[i] | outer[i];
  const found = detectRegions(img, { radiiPx: [...new Set([door / 3.4, 0.45, 0.12].map(px))], minAreaPx: Math.round(12 * pxPerSqFt), maxAreaPx: Math.round(1500 * pxPerSqFt), walls: wallsIn, taken });
  // unlabeled leftovers must look like rooms: not a sliver, and mostly rectangular (cabinet runs, hatching and stair treads are neither)
  const sqft = (r: Region) => r.areaPx / pxPerSqFt;
  // and they sit within the house: inside the box around the labeled rooms (a notes column or title block beside the plan has boxes too)
  const hb = g.regions.length ? g.regions.reduce((b, r) => ({ x0: Math.min(b.x0, r.bbox.x0), y0: Math.min(b.y0, r.bbox.y0), x1: Math.max(b.x1, r.bbox.x1), y1: Math.max(b.y1, r.bbox.y1) }), { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }) : null;
  const inHouse = (r: Region) => !hb || (Math.min(r.bbox.x1, hb.x1 + px(3)) - Math.max(r.bbox.x0, hb.x0 - px(3)) > 0.5 * (r.bbox.x1 - r.bbox.x0) && Math.min(r.bbox.y1, hb.y1 + px(3)) - Math.max(r.bbox.y0, hb.y0 - px(3)) > 0.5 * (r.bbox.y1 - r.bbox.y0));
  // share of a region's outline that meets the outside with no wall in between: a porch or patio under the roof, open on a side
  const outNear = dilate(g.outside, img.w, img.h, px(0.6)), wallNear = dilate(g.walls, img.w, img.h, 1);
  const openShare = (r: Region) => {
    let n = 0, open = 0;
    for (let i = 0; i < r.poly.length; i++) {
      const p = r.poly[i], q = r.poly[(i + 1) % r.poly.length], len = Math.hypot(q.x - p.x, q.y - p.y), k = Math.max(1, Math.round(len / 3));
      for (let j = 0; j < k; j++) {
        const x = Math.round(p.x + ((q.x - p.x) * j) / k), y = Math.round(p.y + ((q.y - p.y) * j) / k);
        if (x < 0 || y < 0 || x >= img.w || y >= img.h) continue;
        n++; const at = y * img.w + x; if (outNear[at] && !wallNear[at]) open++;
      }
    }
    return n ? open / n : 0;
  };
  let leftovers = found.filter((r) => { const bw = r.bbox.x1 - r.bbox.x0 + 1, bh = r.bbox.y1 - r.bbox.y0 + 1, fill = r.areaPx / (bw * bh);
    if (!inHouse(r)) return false;
    // a band along a whole row of townhomes (the paved strip behind them, closed off by the dimension lines) is no room
    if (Math.max(bw, bh) > px(45) && Math.max(bw, bh) > 5 * Math.min(bw, bh)) return false;
    // a strip of paper between the house and its dimension chains, closed off by them, is outside
    if (g.outWin) { let tot = 0, out = 0; const step = Math.max(1, Math.round(Math.min(bw, bh) / 12));
      for (let y = r.bbox.y0; y <= r.bbox.y1; y += step) for (let x = r.bbox.x0; x <= r.bbox.x1; x += step) if (inPoly({ x, y }, r.poly)) { tot++; if (g.outWin[y * img.w + x]) out++; }
      // except a porch tucked into a corner of the house: square enough, open to the outside on a side, porch-sized
      if (tot && out > 0.5 * tot && !(sqft(r) >= 30 && sqft(r) <= 300 && Math.min(bw, bh) >= px(4) && fill >= 0.6 && openShare(r) >= 0.2)) return false; }
    // a foundation plan's unexcavated parts (the slab under a porch or garage, with its wall and footing notes) are not rooms
    if (texts.some((t) => /\b(foundation|unexcavated|unex|footings?)\b/i.test(t.str) && inPoly({ x: t.x, y: t.y }, r.poly))) return false;
    return sqft(r) <= 300 ? Math.min(bw, bh) >= px(2.2) && fill >= 0.55 : Math.min(bw, bh) >= px(8) && fill >= 0.35; });
  // a big unlabeled space read with the small closing radius runs through doorways into the laundry, mudroom or hall beyond it.
  // Read it again with a radius that closes a 2'-10" door: when that cuts it into a main room and smaller ones, keep the pieces.
  leftovers = leftovers.flatMap((r) => {
    const bw = r.bbox.x1 - r.bbox.x0 + 1, bh = r.bbox.y1 - r.bbox.y0 + 1;
    if (sqft(r) <= 300 || r.areaPx / (bw * bh) >= 0.75) return [r];
    const W = img.w, own = new Uint8Array(W * img.h).fill(1);
    for (let y = Math.max(0, Math.floor(r.bbox.y0)); y <= Math.min(img.h - 1, Math.ceil(r.bbox.y1)); y++) for (let x = Math.max(0, Math.floor(r.bbox.x0)); x <= Math.min(W - 1, Math.ceil(r.bbox.x1)); x++) if (inPoly({ x: x + 0.5, y: y + 0.5 }, r.poly)) own[y * W + x] = 0;
    const parts = detectRegions(img, { radiiPx: [px(1.45)], minAreaPx: Math.round(12 * pxPerSqFt), maxAreaPx: Math.round(1500 * pxPerSqFt), walls: wallsIn, taken: own })
      .filter((q) => { const qw = q.bbox.x1 - q.bbox.x0 + 1, qh = q.bbox.y1 - q.bbox.y0 + 1; return Math.min(qw, qh) >= px(2.2) && q.areaPx / (qw * qh) >= 0.5; });
    const main = parts.reduce((m, q) => (!m || q.areaPx > m.areaPx ? q : m), undefined as Region | undefined);
    if (parts.length < 2 || !main || sqft(main) < 250 || parts.reduce((t, q) => t + q.areaPx, 0) < 0.85 * r.areaPx) return [r];
    return parts;
  });
  // A bath label set among the fixture marks (an exhaust fan box, a dimension line down the middle of a narrow bath) can be closed in by
  // them at the doorway radius and keep only the few square feet around its own words. No bath is that small: read its space again with
  // the narrow radii, the rooms already grown around it standing in for its walls, and take the piece that holds the label.
  for (const b of g.regions) {
    if (use[b.seed].type !== "bath" || sqft(b) >= 15) continue;
    const W = img.w, own = taken.slice();
    for (let y = Math.max(0, Math.floor(b.bbox.y0) - 3); y <= Math.min(img.h - 1, Math.ceil(b.bbox.y1) + 3); y++) for (let x = Math.max(0, Math.floor(b.bbox.x0) - 3); x <= Math.min(W - 1, Math.ceil(b.bbox.x1) + 3); x++) if (!g.claimed[y * W + x] || inPoly({ x: x + 0.5, y: y + 0.5 }, b.poly)) own[y * W + x] = 0;
    for (let y = Math.max(0, Math.floor(b.bbox.y0)); y <= Math.min(img.h - 1, Math.ceil(b.bbox.y1)); y++) for (let x = Math.max(0, Math.floor(b.bbox.x0)); x <= Math.min(W - 1, Math.ceil(b.bbox.x1)); x++) if (inPoly({ x: x + 0.5, y: y + 0.5 }, b.poly)) own[y * W + x] = 0;
    const at = { x: (b.bbox.x0 + b.bbox.x1) / 2, y: (b.bbox.y0 + b.bbox.y1) / 2 };
    const part = detectRegions(img, { radiiPx: [...new Set([0.45, 0.12].map(px))], minAreaPx: Math.round(15 * pxPerSqFt), maxAreaPx: Math.round(120 * pxPerSqFt), walls: wallsIn, taken: own })
      .find((q) => inPoly(at, q.poly) || inPoly({ x: use[b.seed].x, y: use[b.seed].y }, q.poly));
    if (!part) continue;
    Object.assign(b, { poly: part.poly, areaPx: part.areaPx, bbox: part.bbox });
    const pm = new Uint8Array(W * img.h);
    for (let y = Math.max(0, Math.floor(part.bbox.y0)); y <= Math.min(img.h - 1, Math.ceil(part.bbox.y1)); y++) for (let x = Math.max(0, Math.floor(part.bbox.x0)); x <= Math.min(W - 1, Math.ceil(part.bbox.x1)); x++) if (inPoly({ x: x + 0.5, y: y + 0.5 }, part.poly)) pm[y * W + x] = 1;
    // a leftover that the old reading left around the label is this bath now
    leftovers = leftovers.filter((r) => { let n = 0, t = 0;
      for (let y = Math.max(0, Math.floor(r.bbox.y0)); y <= Math.min(img.h - 1, Math.ceil(r.bbox.y1)); y += 2) for (let x = Math.max(0, Math.floor(r.bbox.x0)); x <= Math.min(W - 1, Math.ceil(r.bbox.x1)); x += 2) if (inPoly({ x: x + 0.5, y: y + 0.5 }, r.poly)) { t++; if (pm[y * W + x]) n++; }
      return !t || n < 0.4 * t; });
  }
  // a bath is often drawn as several pieces (the shower, the vanity, the space by the door) split only by the thin lines of the shower,
  // the counter and the door swing. Small unlabeled pieces that meet a labeled bath across a thin line, not a wall, are part of it.
  // A bath whose label the sheet's text missed is found by its shower or tub note: that piece gathers the others the same way.
  const fixtureWords = (r: Region) => (opts.hints?.length ? [...texts, ...opts.hints] : texts).some((t) => BATH_WORDS.test(t.str) && inPoly({ x: t.x, y: t.y }, r.poly));
  const bathSeeds: Region[] = [...g.regions.filter((b) => use[b.seed].type === "bath"), ...leftovers.filter((r) => sqft(r) <= 60 && fixtureWords(r) && !g.regions.some((b) => use[b.seed].type === "bath" && Math.hypot((b.bbox.x0 + b.bbox.x1) / 2 - (r.bbox.x0 + r.bbox.x1) / 2, (b.bbox.y0 + b.bbox.y1) / 2 - (r.bbox.y0 + r.bbox.y1) / 2) < px(10)))];
  for (const b of bathSeeds) {
    if (sqft(b) > 120 || !leftovers.includes(b) && !g.regions.includes(b as Region & { seed: number })) continue;
    const W = img.w, mask = (r: Region) => { const m = new Uint8Array(W * img.h);
      for (let y = Math.max(0, Math.floor(r.bbox.y0)); y <= Math.min(img.h - 1, Math.ceil(r.bbox.y1)); y++) for (let x = Math.max(0, Math.floor(r.bbox.x0)); x <= Math.min(W - 1, Math.ceil(r.bbox.x1)); x++) if (inPoly({ x: x + 0.5, y: y + 0.5 }, r.poly)) m[y * W + x] = 1;
      return m; };
    let bm = mask(b), total = sqft(b); const gap = Math.max(4, px(0.2)), touch = px(1.5); // wider than a drawn line, narrower than a 4 in wall
    const join: Region[] = [];
    for (let pass = 0; pass < 3; pass++) {
      const near = dilate(bm, W, img.h, gap); let grew = false;
      for (const r of leftovers) {
        if (r === b || join.includes(r) || sqft(r) > 80 || total + sqft(r) > 160) continue;
        if (r.bbox.x1 < b.bbox.x0 - px(12) || r.bbox.x0 > b.bbox.x1 + px(12) || r.bbox.y1 < b.bbox.y0 - px(12) || r.bbox.y0 > b.bbox.y1 + px(12)) continue;
        const rm = mask(r); let n = 0; for (let i = 0; i < rm.length; i++) if (rm[i] && near[i]) n++;
        if (n < touch * gap) continue; // they meet along at least a foot and a half, across a line thinner than a wall
        join.push(r); total += sqft(r); for (let i = 0; i < rm.length; i++) bm[i] |= rm[i]; grew = true;
      }
      if (!grew) break;
    }
    if (!join.length) continue;
    bm = erode(dilate(bm, W, img.h, gap), W, img.h, gap);
    const pts = simplify(traceContour(bm, W, img.h), Math.max(1, px(0.15)));
    let area = 0; for (let i = 0; i < bm.length; i++) area += bm[i];
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    Object.assign(b, { poly: pts, areaPx: area, bbox: { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) } });
    leftovers = leftovers.filter((r) => !join.includes(r));
  }
  // A billiards or pool table drawn in a rec room can name the half of the room that a beam band or soffit line splits off. Furniture is
  // no room: join its space to the open room beside it across that band (up to 3 ft), so the room is wired as one.
  { const W = img.w, mask = (r: Region) => { const m = new Uint8Array(W * img.h);
      for (let y = Math.max(0, Math.floor(r.bbox.y0)); y <= Math.min(img.h - 1, Math.ceil(r.bbox.y1)); y++) for (let x = Math.max(0, Math.floor(r.bbox.x0)); x <= Math.min(W - 1, Math.ceil(r.bbox.x1)); x++) if (inPoly({ x: x + 0.5, y: y + 0.5 }, r.poly)) m[y * W + x] = 1;
      return m; };
    const drop = new Set<Region>();
    for (const f of g.regions) {
      if (!FURNITURE.test(use[f.seed].text)) continue;
      const fm = mask(f), gap = px(1.6), near = dilate(fm, W, img.h, 2 * gap);
      let best: { r: Region; n: number } | undefined;
      for (const r of [...g.regions, ...leftovers]) {
        if (r === f || drop.has(r) || sqft(r) < 150) continue;
        if ((g.regions as Region[]).includes(r) && !["living", "family"].includes(use[(r as Region & { seed: number }).seed].type)) continue;
        const rm = mask(r); let n = 0; for (let i = 0; i < rm.length; i++) if (rm[i] && near[i]) n++;
        if (n >= px(8) * gap && (!best || n > best.n)) best = { r, n };
      }
      if (!best) continue;
      const into = (g.regions as Region[]).includes(best.r) ? best.r : f, gone = into === f ? best.r : f;
      let bm = mask(best.r); for (let i = 0; i < bm.length; i++) bm[i] |= fm[i];
      bm = erode(dilate(bm, W, img.h, 2 * gap), W, img.h, 2 * gap);
      const pts = simplify(traceContour(bm, W, img.h), Math.max(1, px(0.15)));
      let a = 0; for (let i = 0; i < bm.length; i++) a += bm[i];
      const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
      Object.assign(into, { poly: pts, areaPx: a, bbox: { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) } });
      drop.add(gone);
    }
    if (drop.size) { g = { ...g, regions: g.regions.filter((r) => !drop.has(r as Region)) }; leftovers = leftovers.filter((r) => !drop.has(r)); } }
  // An open plan lets one label grow down the hall that leads off it. A strip under about 4.5 ft wide hanging off a big room is the hall:
  // cut it loose as its own space (named by the same rules as any unlabeled space) so the room keeps its own shape.
  { const tailOf: Region[] = [];
    for (const b of g.regions) {
      const t = use[b.seed].type; if (sqft(b) < 150 || t === "garage" || t === "porch" || t === "bath" || t === "closet" || t === "hall") continue;
      const M = px(1), x0 = Math.max(0, Math.floor(b.bbox.x0) - M), y0 = Math.max(0, Math.floor(b.bbox.y0) - M), cw = Math.min(img.w, Math.ceil(b.bbox.x1) + M) - x0, ch = Math.min(img.h, Math.ceil(b.bbox.y1) + M) - y0;
      if (cw < 4 || ch < 4) continue;
      const m = new Uint8Array(cw * ch);
      for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) if (inPoly({ x: x0 + x + 0.5, y: y0 + y + 0.5 }, b.poly)) m[y * cw + x] = 1;
      const cut = splitTails(m, cw, ch, px(2.2), Math.round(20 * pxPerSqFt), px(6));
      if (!cut) continue;
      const region = (mm: Uint8Array): Region | null => {
        let a = 0; for (let i = 0; i < mm.length; i++) a += mm[i];
        const ring = simplify(traceContour(mm, cw, ch), Math.max(1, px(0.15))); if (ring.length < 3) return null;
        const pts = ring.map((q) => ({ x: q.x + x0, y: q.y + y0 })), xs = pts.map((q) => q.x), ys = pts.map((q) => q.y);
        return { poly: pts, areaPx: a, bbox: { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }, radiusPx: b.radiusPx };
      };
      const body = region(cut.body), tails = cut.tails.map(region).filter((r): r is Region => !!r);
      if (!body || !tails.length || sqft(body) < 0.5 * sqft(b)) continue;
      Object.assign(b, body); tailOf.push(...tails);
    }
    leftovers = [...leftovers, ...tailOf]; }
  const regions: Region[] = [...g.regions, ...leftovers];
  // a big space with no label (an open great room, a hall) is still a room: it gets a plain name and a question instead of being lost
  // kitchen appliances printed inside an unlabeled space say it is the kitchen (open plans often name only the bedrooms)
  const words = opts.hints?.length ? [...texts, ...opts.hints] : texts;
  const kitchenHere = (r: Region) => !g.regions.some((x) => use[x.seed].type === "kitchen") && words.some((t) => KITCHEN_WORDS.test(t.str.trim()) && inPoly({ x: t.x, y: t.y }, r.poly));
  // fixture notes name the small rooms plans leave unlabeled: a shower or tub makes a bath, shelving a closet, a washer a laundry
  const wordsIn = (r: Region) => words.filter((t) => inPoly({ x: t.x, y: t.y }, r.poly)).map((t) => t.str.trim()).join(" ");
  const unlabeled = (r: Region): { type: RoomType; name: string } | undefined => {
    const a = sqft(r), w = wordsIn(r);
    if (a >= 80 && kitchenHere(r)) return { type: "kitchen", name: a > 350 ? "Kitchen / great room" : "Kitchen" };
    if (a > 300) return { type: "living", name: "Open area" };
    if (a <= 400 && /\b(porch|patio|deck|stoop|cov(ered|\.))(?=\s|$|\b)/i.test(w)) return { type: "porch", name: /patio/i.test(w) ? "Patio" : /deck/i.test(w) ? "Deck" : "Porch" };
    if (a <= 200 && BATH_WORDS.test(w)) return { type: "bath", name: "Bath" };
    if (a <= 120 && LAUNDRY_WORDS.test(w)) return { type: "laundry", name: "Laundry" };
    if (a <= 80 && (CLOSET_WORDS.test(w) || a <= 25)) return { type: "closet", name: "Closet" };
    { const bw = (r.bbox.x1 - r.bbox.x0) / ppf, bh = (r.bbox.y1 - r.bbox.y0) / ppf; // a long narrow space with no name is a hall
      if (Math.min(bw, bh) <= 5.5 && Math.max(bw, bh) >= 8 && a <= 1.3 * Math.min(bw, bh) * Math.max(bw, bh)) return { type: "hall", name: "Hall" }; }
    if (a >= 30 && a <= 500 && openShare(r) >= 0.2) return { type: "porch", name: "Porch" };
    // no bedroom, office or den is under 50 sq ft: a small closed space with no name is a closet, storage or mechanical space, not a room to ring with receptacles
    if (a < 50) return { type: "closet", name: "Closet" };
    return undefined;
  };
  const forced = [...g.regions.map((r) => { const s = use[r.seed]; const k = classify(s.text);
    // a LINEN or CLO. note on a cabinet inside a bath names the cabinet, not the room: a "closet" with a tub, shower or toilet is the bath
    if (s.type === "closet" && sqft(r) >= 25 && BATH_WORDS.test(wordsIn(r))) return { type: "bath" as RoomType, name: "Bath", src: s.text };
    return { type: s.type, name: k?.name ?? s.text.toLowerCase().replace(/\b\w/g, (m) => m.toUpperCase()), src: s.text }; }), ...leftovers.map(unlabeled)];
  // labels that ended up in no room of their kind: usually a room cut off by the edge of the plan area, so the caller can widen it
  let missed = use.filter((sd) => !g.regions.some((r) => use[r.seed].type === sd.type && inPoly(sd, r.poly)));
  // a covered patio or porch open on its sides has no closed outline to grow, so its label lands outside. Measure it from the label to the
  // walls around it (the house wall on one side, beams or columns on the others) and keep it as a rectangle, a guess the user can edit.
  const open: Region[] = []; const openNames: { type: RoomType; name: string; src?: string }[] = [];
  for (const sd of [...missed, ...stripSeeds]) {
    if (sd.type !== "porch") continue;
    const sx = Math.round(sd.x), sy = Math.round(sd.y);
    if (sx < 0 || sy < 0 || sx >= img.w || sy >= img.h || (!g.outside[sy * img.w + sx] && !stripSeeds.includes(sd)) || (hb && (sx < hb.x0 - px(20) || sx > hb.x1 + px(20) || sy < hb.y0 - px(20) || sy > hb.y1 + px(20)))) continue;
    const reach = (dx: number, dy: number) => { const lim = px(14); let d = px(1.5);
      for (; d < lim; d++) { const x = sx + dx * d, y = sy + dy * d; if (x < 0 || y < 0 || x >= img.w || y >= img.h) break; if (g.walls[y * img.w + x] || g.claimed[y * img.w + x]) return d; }
      return 0; };
    const [l, r, u, d] = [reach(-1, 0), reach(1, 0), reach(0, -1), reach(0, 1)];
    // a side that meets the house sets that edge; an open side mirrors the opposite one, or takes 6 ft
    const half = (a: number, b: number) => [a || b || px(6), b || a || px(6)].map((v) => Math.min(v, px(12)));
    const [hl, hr] = half(l, r), [hu, hd] = half(u, d);
    const x0 = sx - hl, x1 = sx + hr, y0 = sy - hu, y1 = sy + hd;
    if ((x1 - x0) * (y1 - y0) / pxPerSqFt < 30) continue;
    // a porch already read next to this label is the same porch (its label sat just outside the part that closed)
    if (g.regions.some((r) => use[r.seed].type === "porch" && r.bbox.x0 - px(6) < sx && sx < r.bbox.x1 + px(6) && r.bbox.y0 - px(6) < sy && sy < r.bbox.y1 + px(6))) continue;
    open.push({ poly: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }], areaPx: (x1 - x0) * (y1 - y0), bbox: { x0, y0, x1, y1 } } as Region);
    const k = classify(sd.text);
    openNames.push({ type: "porch", name: (k?.name ?? "Patio") + " (open, size assumed)", src: sd.text });
  }
  if (open.length) missed = missed.filter((sd) => !(sd.type === "porch" && open.some((r) => inPoly(sd, r.poly))));
  // dirt under a porch on a foundation plan, or where a deck may go some day: its label still holds its space, but it is no room to wire
  const notRoom = /\bunexcavated\b|\bfuture\s+deck\b/i;
  let rooms = regionsToRooms([...regions, ...open], texts, feetPerPx, [...forced, ...openNames], origin).filter((r) => !notRoom.test(r.name));
  // An unfinished basement's future rooms are drawn with dashed lines that do not close, so the furnace or linen closet note grows over the
  // open basement around it. A closet or furnace space bigger than any real one is that basement.
  if (use.some((sd) => sd.type === "basement")) rooms = rooms.map((r) => ((r.type === "utility" || r.type === "closet") && area(r.poly) > 150 ? { ...r, type: "basement" as RoomType, name: "Basement" } : r));
  rooms = inferRooms(guessLaundry(siblingNames(rooms)));
  return { rooms: inferOpenings(rooms), labelled: g.regions.length, missed };
}

/**
 * Multi-unit plans repeat (or mirror) one unit, but reading the drawing can miss a label in one copy (an underlined BATH lost to its line).
 * An unnamed room or closet takes the name of a labelled room in another unit when it has the same size (within two feet each way) and sits
 * in the same place against its own kitchen, left-right mirrored or not. Only small named spaces are copied (bath, laundry, pantry, mechanical).
 */
const SIBLING_TYPES = new Set(["bath", "halfbath", "laundry", "pantry", "utility", "mechanical"]);
export function siblingNames(rooms: Room[]): Room[] {
  const kitchens = rooms.filter((r) => r.type === "kitchen" && area(r.poly) >= 70);
  if (kitchens.length < 2) return rooms;
  const box = (r: Room) => { const xs = r.poly.map((p) => p.x), ys = r.poly.map((p) => p.y); return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }; };
  const near = (r: Room) => { const c = centroid(r.poly); return kitchens.map((k) => ({ k, d: Math.hypot(centroid(k.poly).x - c.x, centroid(k.poly).y - c.y) })).sort((a, b) => a.d - b.d)[0]!.k; };
  const rel = (r: Room) => { const c = centroid(r.poly), k = near(r), kc = centroid(k.poly); return { k, dx: c.x - kc.x, dy: c.y - kc.y }; };
  const named = rooms.filter((r) => r.src && SIBLING_TYPES.has(r.type)).map((r) => ({ r, b: box(r), p: rel(r), a: area(r.poly) }));
  if (!named.length) return rooms;
  return rooms.map((u) => {
    if (u.src || !(u.type === "closet" || (u.type === "other" && /^room\b/i.test(u.name)))) return u;
    const b = box(u), a = area(u.poly), p = rel(u);
    const m = named.find((n) => n.p.k !== p.k && Math.abs((n.b.x1 - n.b.x0) - (b.x1 - b.x0)) <= 1.75 && Math.abs((n.b.y1 - n.b.y0) - (b.y1 - b.y0)) <= 1.75
      && Math.abs(n.a - a) <= 0.25 * n.a && Math.abs(n.p.dy - p.dy) <= 3 && Math.min(Math.abs(n.p.dx - p.dx), Math.abs(n.p.dx + p.dx)) <= 3);
    return m ? { ...u, type: m.r.type, name: m.r.name } : u;
  });
}

/** Shortest distance between two outlines (feet), corner to edge both ways. */
function polyGap(a: Pt[], b: Pt[]): number {
  const seg = (p: Pt, q: Pt, r: Pt) => { const dx = r.x - q.x, dy = r.y - q.y, L = dx * dx + dy * dy; const t = L ? Math.max(0, Math.min(1, ((p.x - q.x) * dx + (p.y - q.y) * dy) / L)) : 0; return Math.hypot(p.x - q.x - t * dx, p.y - q.y - t * dy); };
  let d = Infinity;
  for (const [u, v] of [[a, b], [b, a]]) for (const p of u) for (let i = 0; i < v.length; i++) d = Math.min(d, seg(p, v[i], v[(i + 1) % v.length]));
  return d;
}

/**
 * Every home has a washer and dryer, but plans often leave the laundry unnamed (a box with a sink, or just "W/D" drawn as symbols). When a
 * floor with a kitchen has no laundry, the unnamed small room or closet by the garage (the mudroom-laundry), else the one nearest the kitchen, is taken
 * for it and named as an assumption the user can change. One per kitchen, so each unit of a duplex gets its own.
 */
export function guessLaundry(rooms: Room[]): Room[] {
  const kitchens = rooms.filter((r) => r.type === "kitchen" && area(r.poly) >= 70);
  const have = rooms.filter((r) => r.type === "laundry");
  if (!kitchens.length || have.length >= kitchens.length) return rooms;
  const garages = rooms.filter((r) => r.type === "garage");
  const free = kitchens.filter((k) => !have.some((l) => polyGap(l.poly, k.poly) < 40));
  const out = rooms.slice(); const used = new Set<string>();
  for (const k of free) {
    const kc = centroid(k.poly);
    const pick = out.filter((r) => ((r.type === "other" && /^room\b/i.test(r.name)) || (r.type === "closet" && !r.src)) && !used.has(r.id) && area(r.poly) >= 25 && area(r.poly) <= 120 && polyGap(r.poly, k.poly) < 40)
      .map((r) => { const g = garages.length ? Math.min(...garages.map((x) => polyGap(r.poly, x.poly))) : Infinity, c = centroid(r.poly);
        // an unnamed room of laundry size (with its sink and tub drawn but no name) before a small unnamed space by the garage door,
        // which is as often a mudroom bench or a closet: a closet-sized space is taken only when no such room is near
        return { r, score: (r.type === "closet" ? 150 : 0) + (g <= 1.5 ? 0 : 100) + Math.hypot(c.x - kc.x, c.y - kc.y) }; })
      .sort((a, b) => a.score - b.score)[0];
    if (!pick) continue;
    used.add(pick.r.id);
    const i = out.indexOf(pick.r); out[i] = { ...pick.r, type: "laundry", name: "Laundry (assumed)" };
  }
  return out;
}

/**
 * Unnamed spaces are typed from what they sit beside, as a plan reader would: a big unnamed space on the laundry, mudroom or entry that no
 * bedroom touches is the garage; a small unnamed space against a bedroom is its bath; a room against the kitchen big enough to eat in is
 * the dining room. Only spaces with no label of their own ("Room 3") change, and each is named "(assumed)" so it shows for a check.
 */
export function inferRooms(rooms: Room[]): Room[] {
  const unnamed = (r: Room) => !r.src && r.type === "other" && /^(room|open area|space)\b/i.test(r.name);
  const touch = (a: Room, b: Room) => polyGap(a.poly, b.poly) < 1.2;
  const hasGarage = rooms.some((r) => r.type === "garage"), hasKitchen = rooms.some((r) => r.type === "kitchen");
  return rooms.map((u) => {
    if (!unnamed(u)) return u;
    const a = area(u.poly), nb = rooms.filter((r) => r !== u && touch(u, r));
    const near = (...t: Room["type"][]) => nb.some((r) => t.includes(r.type));
    if (!hasGarage && a >= 300 && a <= 900 && near("laundry", "foyer", "utility") && !near("bedroom")) return { ...u, type: "garage", name: "Garage (assumed)", bays: a > 420 ? 2 : 1 };
    if (a >= 30 && a <= 100 && near("bedroom") && !near("kitchen", "living", "dining")) return { ...u, type: "bath", name: "Bath (assumed)" };
    if (hasKitchen && a >= 90 && a <= 260 && near("kitchen")) return { ...u, type: "dining", name: "Dining (assumed)" };
    return u;
  });
}
