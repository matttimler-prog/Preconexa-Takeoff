import { companyKey } from "../vision/company";
import { blur3, cropImg, findMatchesTpl, inkOf, type Img } from "../automatch";
import type { Raster } from "../rasterfill";
import type { RoomType } from "./types";

/**
 * A growing library of room labels the person has confirmed. Each entry is a small picture of the label as it is drawn on the sheet,
 * plus the room name and type. On the next plan the pictures are searched for with the same pixel matcher as "count by example",
 * so labels drawn as lines are found without reading characters and without an AI model.
 * Pictures are stored per page point (`s` = pixels per point when saved), so they are rescaled to whatever size a later sheet is drawn at.
 */
export type LabelEntry = { name: string; type: RoomType; s: number; w: number; h: number; data: string; n: number };
const KEY = "preconexa-takeoff:label-lib";
const MAX = 150;

const b64 = (u: Uint8Array) => { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s: string) => { const r = atob(s), u = new Uint8Array(r.length); for (let i = 0; i < r.length; i++) u[i] = r.charCodeAt(i); return u; };

export function encodeEntry(img: Raster, box: { x: number; y: number; w: number; h: number }, s: number, name: string, type: RoomType): LabelEntry | null {
  const full: Img = { a: inkOf(img), w: img.w, h: img.h };
  const c = cropImg(full, box);
  if (c.w < 8 || c.h < 6) return null;
  let ink = 0; for (let i = 0; i < c.a.length; i++) if (c.a[i]! > 0.3) ink++;
  if (ink < 12) return null; // a blank crop teaches nothing
  const u = new Uint8Array(c.a.length); for (let i = 0; i < u.length; i++) u[i] = Math.round(Math.min(1, c.a[i]!) * 255);
  return { name, type, s, w: c.w, h: c.h, data: b64(u), n: 1 };
}

function resize(src: Img, f: number): Img {
  const w = Math.max(1, Math.round(src.w * f)), h = Math.max(1, Math.round(src.h * f)), a = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(src.h - 1, Math.max(0, (y + 0.5) / f - 0.5)), y0 = Math.floor(sy), y1 = Math.min(src.h - 1, y0 + 1), fy = sy - y0;
    for (let x = 0; x < w; x++) {
      const sx = Math.min(src.w - 1, Math.max(0, (x + 0.5) / f - 0.5)), x0 = Math.floor(sx), x1 = Math.min(src.w - 1, x0 + 1), fx = sx - x0;
      const top = src.a[y0 * src.w + x0]! * (1 - fx) + src.a[y0 * src.w + x1]! * fx, bot = src.a[y1 * src.w + x0]! * (1 - fx) + src.a[y1 * src.w + x1]! * fx;
      a[y * w + x] = top * (1 - fy) + bot * fy;
    }
  }
  return { a, w, h };
}

/** The entry as a template at the scale of a sheet rendered with `s` pixels per point. */
export function entryTemplate(e: LabelEntry, s: number): Img {
  const u = unb64(e.data), a = new Float32Array(u.length); for (let i = 0; i < u.length; i++) a[i] = u[i]! / 255;
  const base: Img = { a, w: e.w, h: e.h };
  const f = s / e.s;
  return blur3(Math.abs(f - 1) < 0.03 ? base : resize(base, f));
}

export type FoundLabel = { str: string; type: RoomType; x: number; y: number; w: number; h: number; score: number };

/** Look for every saved label on a rendered sheet. Returns them as pretend text boxes the room finder already understands. */
/** Box-average shrink: keeps thin strokes, unlike plain resampling. */
function shrink(img: Raster, f: number): Raster {
  const w = Math.max(1, Math.floor(img.w * f)), h = Math.max(1, Math.floor(img.h * f)), data = new Uint8ClampedArray(w * h * 4), k = 1 / f;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const x0 = Math.floor(x * k), x1 = Math.min(img.w, Math.max(x0 + 1, Math.floor((x + 1) * k))), y0 = Math.floor(y * k), y1 = Math.min(img.h, Math.max(y0 + 1, Math.floor((y + 1) * k)));
    let sum = 0, n = 0; for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { const j = (yy * img.w + xx) * 4, a = img.data[j + 3]! / 255; sum += (0.299 * img.data[j]! + 0.587 * img.data[j + 1]! + 0.114 * img.data[j + 2]!) * a + 255 * (1 - a); n++; }
    const v = n ? sum / n : 255, o = (y * w + x) * 4; data[o] = data[o + 1] = data[o + 2] = v; data[o + 3] = 255;
  }
  return { w, h, data };
}

/**
 * Look for every saved label on a rendered sheet. Returns them as pretend text boxes the room finder already understands.
 * Matching runs on a shrunken copy of the sheet (labels are big), which keeps a library of dozens of labels to seconds.
 */
export function findLabels(img: Raster, lib: LabelEntry[], s: number, threshold = 0.66, limit = 60): FoundLabel[] {
  const out: FoundLabel[] = [], cache = new Map<number, Raster>();
  for (const e of lib.slice(0, limit)) {
    const t = entryTemplate(e, s);
    if (t.w < 6 || t.h < 6 || t.w > img.w || t.h > img.h) continue;
    const f = Math.min(1, 30 / Math.min(t.h, t.w)), fk = Math.round(f * 20) / 20 || 0.05;
    let sheet = img, tpl = t;
    if (fk < 1) {
      if (!cache.has(fk)) cache.set(fk, shrink(img, fk));
      sheet = cache.get(fk)!; tpl = resize(t, fk);
      if (tpl.w < 4 || tpl.h < 4) continue;
    }
    for (const m of findMatchesTpl(sheet, tpl, { threshold, rotations: false, maxMatches: 6 })) {
      const w = m.w / fk, h = m.h / fk, x = (m.x + m.w / 2) / fk, y = (m.y + m.h / 2) / fk;
      if (out.some((o) => Math.abs(o.x - x) < Math.max(o.w, w) * 0.6 && Math.abs(o.y - y) < Math.max(o.h, h) * 0.8)) continue;
      out.push({ str: e.name, type: e.type, x, y, w, h, score: m.score });
    }
  }
  return out;
}

export function loadLib(): LabelEntry[] {
  try {
    const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(companyKey(KEY));
    const v = raw ? JSON.parse(raw) : [];
    return Array.isArray(v) ? v.filter((e) => e && typeof e.name === "string" && typeof e.data === "string" && e.w > 0 && e.h > 0 && e.s > 0) : [];
  } catch { return []; }
}
export function saveLib(l: LabelEntry[]) { try { localStorage.setItem(companyKey(KEY), JSON.stringify(l)); } catch { /* storage full or private mode */ } }

/** Add what was learned. A look-alike of the same name at the same size is counted instead of stored twice. */
export function addEntries(lib: LabelEntry[], add: LabelEntry[]): LabelEntry[] {
  const out = lib.slice();
  for (const e of add) {
    const i = out.findIndex((o) => o.name === e.name && Math.abs(o.w * (e.s / o.s) - e.w) < 0.12 * e.w && Math.abs(o.h * (e.s / o.s) - e.h) < 0.12 * e.h);
    if (i >= 0) out[i] = { ...out[i]!, n: out[i]!.n + 1 }; else out.push(e);
  }
  return out.sort((a, b) => b.n - a.n).slice(0, MAX);
}

export const libCount = (l: LabelEntry[]) => l.length;
export const exportLib = (l: LabelEntry[]) => JSON.stringify({ kind: "preconexa-label-library", v: 1, entries: l });
export function importLib(text: string): LabelEntry[] | null {
  try { const v = JSON.parse(text); return v?.kind === "preconexa-label-library" && Array.isArray(v.entries) ? v.entries.filter((e: LabelEntry) => e && e.name && e.data && e.w > 0 && e.h > 0 && e.s > 0) : null; } catch { return null; }
}
