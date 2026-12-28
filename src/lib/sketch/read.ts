import type { OcrWord } from "../ocr";
import { assemble } from "./assemble";
import { findLines } from "./findlines";
import type { Sketch } from "./model";
import { cleanUp, toGray, type Gray } from "./straighten";
import { parseVision, SKETCH_PROMPT } from "./vision";
import { parseBySize, parseInches } from "./feetinches";
import { letterLines, mendSize, sortWords, type Word } from "./words";

/** Browser side: canvases in, an editable sketch out. The line finding, checking and solving it calls are plain functions. */
export const canvasOf = (w: number, h: number) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
export function grayCanvas(g: Gray): HTMLCanvasElement { const c = canvasOf(g.w, g.h), x = c.getContext("2d")!, d = x.createImageData(g.w, g.h); for (let i = 0, k = 0; i < g.g.length; i++, k += 4) { d.data[k] = d.data[k + 1] = d.data[k + 2] = g.g[i]!; d.data[k + 3] = 255; } x.putImageData(d, 0, 0); return c; }
export const cleanCanvas = (c: HTMLCanvasElement): Gray => { const d = c.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height); return cleanUp(toGray({ w: c.width, h: c.height, data: d.data })); };
export function turn(c: HTMLCanvasElement, quarter: 1 | 2 | 3): HTMLCanvasElement { const o = quarter === 2 ? canvasOf(c.width, c.height) : canvasOf(c.height, c.width), x = o.getContext("2d")!; x.translate(o.width / 2, o.height / 2); x.rotate((quarter * Math.PI) / 2); x.drawImage(c, -c.width / 2, -c.height / 2); return o; }

export type ReadResult = { sketch: Sketch; notes: string[] };
/** `paper` is pixels per inch of the real sheet, when it is known: needed to use a printed scale. */
function finish(r: Parameters<typeof assemble>[0], scale: { text: string; feetPerPaperInch: number } | null, paper: number | null, notes: string[], wallPx = 0): ReadResult {
  const stated = scale && paper ? { inPerPx: (scale.feetPerPaperInch * 12) / paper, text: scale.text } : null, sketch = assemble(r, stated); if (scale) { if (!paper) notes.push(`The drawing says ${scale.text}, but a photo doesn't show how big the paper is. Set the paper size to use that scale.`); }
  if (sketch.stated) { sketch.measure = "center"; const t = Math.round(wallPx * sketch.stated.inPerPx * 2) / 2; if (t >= 3 && t <= 14) sketch.extThick = sketch.intThick = t; } return { sketch, notes };
}

/** On this device, no AI: lines, then lettering. */
export async function readOffline(g: Gray, paper: number | null, onStep: (t: string) => void): Promise<ReadResult> {
  onStep("Finding the walls"); await new Promise((r) => setTimeout(r, 30)); const L = findLines(g, 2200), notes: string[] = []; if (!L.walls.length) throw new Error("No walls were found. Try more light, darker lines, or move the corners in to the drawing.");
  if (L.loose) notes.push(`${L.loose} line${L.loose > 1 ? "s" : ""} inside the plan didn't join a wall (furniture, door leaves or strays) and ${L.loose > 1 ? "were" : "was"} left out.`);
  onStep("Reading the lettering"); const words: Word[] = [];
  try {
    // lettering only: walls and lines painted out, and small lettering enlarged
    const grow = Math.max(1, Math.min(2, 2600 / Math.max(g.w, g.h))), c = canvasOf(Math.round(g.w * grow), Math.round(g.h * grow)), x = c.getContext("2d")!; x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); const src = grayCanvas(g), { w, h, m } = L.mask, near = canvasOf(w, h), nx = near.getContext("2d")!, d = nx.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let i = 0; i < w; i++) { let on = 0; for (let b = Math.max(0, y - 2); b <= Math.min(h - 1, y + 2) && !on; b++) for (let a = Math.max(0, i - 2); a <= Math.min(w - 1, i + 2); a++) if (m[b * w + a]) { on = 1; break; } d.data[(y * w + i) * 4 + 3] = on ? 255 : 0; } nx.putImageData(d, 0, 0);
    const cut = canvasOf(c.width, c.height), cx = cut.getContext("2d")!; cx.drawImage(near, 0, 0, cut.width, cut.height); cx.globalCompositeOperation = "source-in"; cx.drawImage(src, 0, 0, cut.width, cut.height); x.drawImage(cut, 0, 0);
    const { ocrCanvas } = await import("../ocr"), flat = await ocrCanvas(c), up = await ocrCanvas(turn(c, 1)), back = (v: number) => v / grow;
    const good = (o: OcrWord) => o.text.trim() && o.conf >= 25;
    for (const o of flat.filter(good)) words.push({ text: o.text.trim(), conf: o.conf, dir: "h", x0: back(o.x0), y0: back(o.y0), x1: back(o.x1), y1: back(o.y1) });
    // turned a quarter right, writing that ran up the page reads level; a point (X, Y) there was (Y, height - X) here
    for (const o of up.filter((z) => good(z) && /\d/.test(z.text))) { const v: Word = { text: o.text.trim(), conf: o.conf, dir: "v", x0: back(o.y0), x1: back(o.y1), y0: g.h - back(o.x1), y1: g.h - back(o.x0) }; if (!words.some((k) => k.dir === "h" && k.conf > o.conf && Math.min(k.x1, v.x1) > Math.max(k.x0, v.x0) && Math.min(k.y1, v.y1) > Math.max(k.y0, v.y0))) words.push(v); }
    // each size is read again on its own, enlarged: a second look that catches what the whole-page reading missed
    const rows = letterLines(L.text).filter((r) => { const a = r.x1 - r.x0, b = r.y1 - r.y0; return Math.max(a, b) > 14 && Math.max(a, b) < Math.max(g.w, g.h) * 0.4; }).slice(0, 90), crops = rows.map((r) => { const pad = 0.35 * Math.min(r.x1 - r.x0, r.y1 - r.y0), k = Math.min(4, 46 / Math.max(6, Math.min(r.x1 - r.x0, r.y1 - r.y0))) * 1, o = canvasOf(Math.round((r.x1 - r.x0 + 2 * pad) * k), Math.round((r.y1 - r.y0 + 2 * pad) * k)), q = o.getContext("2d")!; q.fillStyle = "#fff"; q.fillRect(0, 0, o.width, o.height); q.imageSmoothingQuality = "high"; q.drawImage(c, (r.x0 - pad) * grow, (r.y0 - pad) * grow, (r.x1 - r.x0 + 2 * pad) * grow, (r.y1 - r.y0 + 2 * pad) * grow, 0, 0, o.width, o.height); return { canvas: r.dir === "v" ? turn(o, 1) : o, digits: false }; });
    if (crops.length) { onStep("Reading the sizes"); const { ocrLines } = await import("../ocr"), read = await ocrLines(crops, (n) => onStep(`Reading the sizes, ${n} of ${crops.length}`)); rows.forEach((r, i) => { const t = (read[i] ?? "").trim(), size = parseInches(mendSize(t)) || parseBySize(t); if (!t) return; const inside = words.filter((z) => { const x = (z.x0 + z.x1) / 2, y = (z.y0 + z.y1) / 2; return x > r.x0 - 4 && x < r.x1 + 4 && y > r.y0 - 4 && y < r.y1 + 4; }); if (size) { const old = inside.length ? parseInches(mendSize(inside.map((z) => z.text).join(""))) : null; if (old) return; for (const z of inside) words.splice(words.indexOf(z), 1); words.push({ ...r, text: mendSize(t), conf: 80 }); } else if (!inside.length && r.dir === "h" && /^[A-Za-z][A-Za-z .&/'-]{2,}\d?$/.test(t)) words.push({ ...r  , text: t, conf: 60 }); }); }
  } catch { notes.push("The lettering reader couldn't start, so sizes and room names have to be typed."); }
  const xs = L.walls.flatMap((w) => [w.a.x, w.b.x]), ys = L.walls.flatMap((w) => [w.a.y, w.b.y]), s = sortWords(words, L.dimLines, { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }, Math.max(g.w, g.h));
  if (!s.dims.length && !s.sizes.length) notes.push("No sizes could be read. Handwriting is hard for the on-device reader: tap each wall and type its size.");
  return finish({ w: g.w, h: g.h, src: "read", walls: L.walls, openings: L.openings, dims: s.dims, sizes: s.sizes, rooms: s.rooms }, s.scale, paper, notes, L.wallPx);
}

/** With the AI connection. Sends one picture of the straightened drawing. */
export async function readWithAi(g: Gray, paper: number | null, onStep: (t: string) => void): Promise<ReadResult> {
  onStep("Asking the AI to read the drawing"); const { askVision } = await import("../vision/client"), k = Math.min(1, 2576 / Math.max(g.w, g.h), Math.sqrt(3_700_000 / (g.w * g.h))), c = canvasOf(Math.round(g.w * k), Math.round(g.h * k)); c.getContext("2d")!.drawImage(grayCanvas(g), 0, 0, c.width, c.height);
  const { data } = await askVision({ purpose: "sketch", images: [{ mime: "image/jpeg", base64: c.toDataURL("image/jpeg", 0.85).split(",")[1]! }], prompt: SKETCH_PROMPT, maxTokens: 8000, parse: (j) => parseVision(j, g.w, g.h) });
  const notes = ["Read by AI. Check every wall and size against the drawing."]; if (data.dropped) notes.push(`${data.dropped} item${data.dropped > 1 ? "s" : ""} in the AI's answer made no sense and ${data.dropped > 1 ? "were" : "was"} dropped.`); return finish(data, data.scale, paper, notes);
}
