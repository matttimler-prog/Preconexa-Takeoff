// Back-test the residential room reader headlessly, the way the app runs it (App.tsx detectRooms), on real PDF plan sets.
//   npx vite-node tools/backtest/rooms.ts -- <plan.pdf> <page> [feetPerPaperInch|auto] [--png out.png] [--json out.json] [--truth truth.json]
// Replay an AI's saved look at the plan (no AI is called, so every run gives the same result):
//   npx vite-node tools/backtest/rooms.ts -- <plan.pdf> <page> <feetPerPaperInch> --vision answer.json
// Get a real answer from the live app: Residential, Rooms, "Save this AI answer for testing". After the rooms are checked there, the file also
// holds the checked rooms, and they are used as the truth when no --truth is given. Files in fixtures/ marked "hand-written" were made up by a
// person to exercise the code: a score against them says nothing about how well an AI reads plans.
// Rendering uses poppler's pdftoppm (gray PGM), so the raster is close to, but not exactly, what pdf.js draws in the browser.
// A truth file is { "rooms": [{ "name": "Kitchen", "type": "kitchen", "sqft": 120 }] }; it scores rooms found by type and by area.
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { sideTextBoxes, textBoxes, type TextItem } from "../../src/lib/textboxes";
import { wordsToBoxes, type OcrWord } from "../../src/lib/ocr";
import { roomLabelWords, nameLoneNumbers } from "../../src/lib/resi/ocrlabels";
import { roomSeeds } from "../../src/lib/resi/grow";
import type { TextBit } from "../../src/lib/resi/detect";
import { readSheet, type Box, type Rect } from "../../src/lib/resi/sheet";
import { extractGeometry } from "../../src/lib/pdfgeom";
import { fillSwings, findDoors, tidyWalls, toFeet } from "../../src/lib/resi/doors";
import { area } from "../../src/lib/resi/geom";
import type { Room } from "../../src/lib/resi/types";
import { looksLikeHouse, scoreRooms, type Truth } from "./roomscore";
import { readAnswerFile, readWithAi } from "../../src/lib/vision/read";
import { parseRooms, whyDoubtful } from "../../src/lib/vision/rooms";
import { jsonFrom } from "../../src/lib/vision/client";

const args = process.argv.slice(2).filter((a) => a !== "--");
const flag = (k: string) => { const i = args.indexOf(k); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
const pngOut = flag("--png"), jsonOut = flag("--json"), truthFile = flag("--truth"), areaArg = flag("--area"), visionFile = flag("--vision");
const [file, pageArg, scaleArg = "auto"] = args;
if (!process.env.BT_LIB && (!file || !pageArg)) { console.error("usage: rooms.ts <plan.pdf> <page> [feetPerPaperInch|auto]"); process.exit(2); }
const pageNo = +pageArg;

function readPgm(buf: Buffer): { w: number; h: number; gray: Uint8Array } {
  // P5 header: magic, width, height, maxval, each separated by whitespace (comments are not written by pdftoppm)
  let pos = 0; const tok: string[] = [];
  while (tok.length < 4) { while (/\s/.test(String.fromCharCode(buf[pos]))) pos++; let s = ""; while (!/\s/.test(String.fromCharCode(buf[pos]))) s += String.fromCharCode(buf[pos++]); tok.push(s); }
  pos++;
  return { w: +tok[1], h: +tok[2], gray: new Uint8Array(buf.buffer, buf.byteOffset + pos, +tok[1] * +tok[2]) };
}

export async function readPage(pdfPath: string, pg: number) {
  const data = new Uint8Array(readFileSync(pdfPath));
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false, useSystemFonts: false, verbosity: 0 }).promise;
  const p = await doc.getPage(pg); const vp = p.getViewport({ scale: 1 });
  const tc = await p.getTextContent();
  const items = tc.items.filter((i) => "str" in i) as unknown as TextItem[];
  let boxes = textBoxes(items, vp.transform as number[]); const side = sideTextBoxes(items, vp.transform as number[]);
  // Sheets with no text layer: BT_OCR=<words.json>@<dpi> feeds OCR words (as the app's "Read this scanned sheet") instead.
  // A sheet with a text layer whose room names are drawn as lines: the OCR words stand in for what the app reads off the picture.
  let drawn: OcrWord[] = [], ocrScale = 1;
  if (process.env.BT_OCR) {
    const [f, dpi = "200"] = process.env.BT_OCR.split("@"); const words: OcrWord[] = JSON.parse(readFileSync(f, "utf8")); ocrScale = +dpi / 72;
    if (!boxes.length) boxes = wordsToBoxes(words, ocrScale); else drawn = roomLabelWords(words);
  }
  let geo: { arcs: any[]; segs: any[] } = { arcs: [], segs: [] };
  if (!process.env.BT_NODOORS) try { geo = extractGeometry((await p.getOperatorList({ annotationMode: 0 })) as any, pdfjs.OPS as any, vp.transform as any) as any; } catch { /* no vector lines */ }
  return { geo, boxes, side, width: vp.width, height: vp.height, pages: doc.numPages, drawn, ocrScale };
}

/** Render part of a page (page units at scale 1) at `s` pixels per page unit to an RGBA raster with poppler. */
export function renderCrop(pdfPath: string, pg: number, box: { x0: number; y0: number; x1: number; y1: number }, s: number, hideAnnots = false) {
  const dir = mkdtempSync(join(tmpdir(), "rt-")), out = join(dir, "p");
  const dpi = s * 72;
  execFileSync("pdftoppm", ["-f", String(pg), "-l", String(pg), "-r", dpi.toFixed(3), "-x", String(Math.round(box.x0 * s)), "-y", String(Math.round(box.y0 * s)),
    "-W", String(Math.ceil((box.x1 - box.x0) * s)), "-H", String(Math.ceil((box.y1 - box.y0) * s)), "-gray", "-aa", "yes", "-aaVector", "yes", "-singlefile", ...(hideAnnots ? ["-hide-annotations"] : []), pdfPath, out]);
  const { w, h, gray } = readPgm(readFileSync(out + ".pgm")); rmSync(dir, { recursive: true, force: true });
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) { const v = gray[i]; rgba[i * 4] = v; rgba[i * 4 + 1] = v; rgba[i * 4 + 2] = v; rgba[i * 4 + 3] = 255; }
  return { w, h, data: rgba };
}

export async function detect(pdfPath: string, pg: number, feetPerPaperInch: number, forcedArea?: Box) {
  const { geo, boxes, side, width, height, drawn, ocrScale } = await readPage(pdfPath, pg);
  const ft = feetPerPaperInch / 72; // feet per page unit
  const doors = findDoors(geo.arcs, geo.segs, ft); console.log(`  ${doors.length} drawn doors at ${feetPerPaperInch} ft/in`);
  const k = ocrScale, inPage = drawn.map((w) => ({ str: w.text.trim(), x: w.x0 / k, y: w.y0 / k, w: (w.x1 - w.x0) / k, h: (w.y1 - w.y0) / k }));
  // as the app's extra step: drawn labels added where the page's own text named too few rooms, never over real text
  const extra = drawn.length ? async (_im: unknown, texts: TextBit[], rects: Rect[], s: number) => {
    if (roomSeeds(texts).length >= 3) return;
    const x0 = area0.x0, y0 = area0.y0;
    for (const b of inPage) { const cx = (b.x + b.w / 2 - x0) * s, cy = (b.y + b.h / 2 - y0) * s;
      if (rects.some((r) => cx >= r.x && cx <= r.x + r.w && cy >= r.y && cy <= r.y + r.h)) continue;
      texts.push({ str: b.str, x: cx, y: cy, w: b.w * s, h: b.h * s }); rects.push({ x: (b.x - x0) * s, y: (b.y - y0) * s, w: b.w * s, h: b.h * s }); }
    nameLoneNumbers(texts);
  } : undefined;
  let area0 = { x0: 0, y0: 0, x1: 0, y1: 0 };
  const r = await readSheet({ boxes, hints: side, page: { w: width, h: height }, ft, area: forcedArea, locate: drawn.length ? async () => inPage : undefined, extra, doors, noBands: !!process.env.BT_NOBANDS,
    render: async (b, s) => { area0 = b; return renderCrop(pdfPath, pg, b, s); } });
  if (!r) return { rooms: [] as Room[], area: null, s: 0, labels: 0, ft, tries: 0 };
  return { rooms: doors.length ? tidyWalls(fillSwings(r.rooms, doors.map((d) => toFeet(d, ft)))) : r.rooms, area: r.area, s: r.s, labels: r.labelled, im: r.im, texts: r.texts, ft, tries: r.tries };
}

/** The same read with a saved AI answer in place of a live one. */
export async function detectWithAnswer(pdfPath: string, pg: number, feetPerPaperInch: number, answerText: string) {
  const a = readAnswerFile(answerText); if (!a) throw new Error("not a saved AI answer");
  const { geo, boxes, side, width, height } = await readPage(pdfPath, pg), ft = feetPerPaperInch / 72, doors = findDoors(geo.arcs, geo.segs, ft);
  const seen = parseRooms(jsonFrom(a.text));
  const r = await readWithAi({ boxes, hints: side, page: { w: width, h: height }, ft, area: a.area, doors, noBands: !!process.env.BT_NOBANDS, render: async (b, s) => renderCrop(pdfPath, pg, b, s) }, seen);
  if (!r) throw new Error("the plan could not be read");
  const rooms = doors.length ? tidyWalls(fillSwings(r.rooms, doors.map((d) => toFeet(d, ft)))) : r.rooms;
  return { rooms, area: r.sheet.area, s: r.sheet.s, labels: r.sheet.labelled, im: r.sheet.im, texts: r.sheet.texts, ft, tries: 1, answer: a, seen, doubts: r.doubts, named: r.named, added: r.added, split: r.split, pictures: r.labels };
}

async function main() {
  const order = scaleArg === "auto" ? [4, 16 / 3, 8, 8 / 3, 2] : [+scaleArg];
  const forced = areaArg ? (() => { const [a, b, c, d] = areaArg.split(",").map(Number); return { x0: a, y0: b, x1: c, y1: d }; })() : undefined;
  let best: Awaited<ReturnType<typeof detect>> | null = null, used = order[0];
  const t0 = Date.now();
  if (visionFile) used = scaleArg === "auto" ? readAnswerFile(readFileSync(visionFile, "utf8"))!.ft * 72 : +scaleArg;
  else for (const f of order) { const r = await detect(file, pageNo, f, forced); used = f; best = r; if (scaleArg !== "auto" || looksLikeHouse(r.rooms)) break; }
  let truth: Truth | null = truthFile ? JSON.parse(readFileSync(truthFile, "utf8")) : null;
  if (visionFile) {
    const r = await detectWithAnswer(file, pageNo, used, readFileSync(visionFile, "utf8")); best = r;
    console.log(`AI answer (${r.answer.source === "app" ? `real, ${r.answer.model ?? "model unknown"}${r.answer.costUsd == null ? "" : `, $${r.answer.costUsd}`}` : "HAND-WRITTEN TEST ANSWER, not an AI reading"}): ${r.seen.length} usable rooms; it named ${r.named}, added ${r.added}, divided ${r.split} open spaces, ${r.pictures.length} label pictures`);
    for (const x of r.rooms) { const w = whyDoubtful(x, r.rooms, r.doubts); if (w.length) console.log(`  CHECK ${x.name}: ${w.join("; ")}`); }
    if (!truth && r.answer.confirmed?.length) truth = { rooms: r.answer.confirmed };
  }
  const rooms = best!.rooms;
  console.log(`${file} p${pageNo} at ${used} ft/in: ${rooms.length} rooms, ${best!.labels} from labels, ${best!.tries} tries, area ${best!.area ? [best!.area.x0, best!.area.y0, best!.area.x1, best!.area.y1].map(Math.round).join(",") : "-"} s=${best!.s.toFixed(2)}, ${Math.round(rooms.reduce((t, r) => t + area(r.poly), 0))} sq ft, ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  for (const r of rooms) console.log(`  ${r.name.padEnd(24)} ${r.type.padEnd(9)} ${Math.round(area(r.poly)).toString().padStart(5)} sf`);
  if (truth) {
    const sc = scoreRooms(rooms, truth);
    console.log(`SCORE found ${sc.found}/${sc.total} (${Math.round(sc.recall * 100)}%), area within 15%: ${sc.areaOk}/${sc.found}, extra rooms: ${sc.extra}`);
    for (const m of sc.misses) console.log(`  MISS ${m}`);
  }
  if (jsonOut) writeFileSync(jsonOut, JSON.stringify({ scale: used, rooms: rooms.map((r) => ({ name: r.name, type: r.type, sqft: Math.round(area(r.poly)), poly: r.poly })) }, null, 1));
  if (pngOut && best!.im) {
    // overlay: write a PPM with the room outlines and convert with python PIL if present
    const { w, h, data } = best!.im, rgb = Buffer.alloc(w * h * 3);
    for (let i = 0; i < w * h; i++) { rgb[i * 3] = data[i * 4]; rgb[i * 3 + 1] = data[i * 4 + 1]; rgb[i * 3 + 2] = data[i * 4 + 2]; }
    const s = best!.s, ft = best!.ft!, ox = best!.area!.x0, oy = best!.area!.y0;
    const colors = [[230, 25, 75], [60, 180, 75], [0, 130, 200], [245, 130, 48], [145, 30, 180], [70, 200, 200], [240, 50, 230], [128, 128, 0]];
    rooms.forEach((r, k) => {
      const c = colors[k % colors.length];
      const P = r.poly.map((p) => ({ x: (p.x / ft - ox) * s, y: (p.y / ft - oy) * s }));
      for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y));
        for (let j = 0; j <= n; j++) { const x = Math.round(a.x + ((b.x - a.x) * j) / Math.max(1, n)), y = Math.round(a.y + ((b.y - a.y) * j) / Math.max(1, n));
          for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const o = (Y * w + X) * 3; rgb[o] = c[0]; rgb[o + 1] = c[1]; rgb[o + 2] = c[2]; } } }
    });
    const ppm = pngOut.replace(/\.png$/, ".ppm");
    writeFileSync(ppm, Buffer.concat([Buffer.from(`P6 ${w} ${h} 255\n`), rgb]));
    try { execFileSync("python3", ["-I", "-c", "import sys;from PIL import Image;im=Image.open(sys.argv[1]);im.thumbnail((1600,1600));im.save(sys.argv[2])", ppm, pngOut]); } catch { /* keep the ppm */ }
  }
}

if (!process.env.BT_LIB) void main();
