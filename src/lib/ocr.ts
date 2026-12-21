import type { TBox } from "./textboxes";

/** One word the OCR engine read, in image pixels. */
export type OcrWord = { text: string; x0: number; y0: number; x1: number; y1: number; conf: number };

/**
 * Words read from a rendered sheet, turned into text boxes in page units (so search and the text markups work on scans).
 * Low-confidence words and empty ones are dropped; `s` is the render scale (pixels per page unit).
 */
/** Room words that small drawing lettering often comes back garbled (Roo™M): kept at low confidence when the letters match one exactly. */
const ROOM_WORDS = new Set(["ROOM", "BATH", "CLOSET", "PANTRY", "LAUNDRY", "TOILET", "BEDROOM", "OFFICE", "FOYER", "ENTRY", "STORAGE", "MECH", "UTILITY"]);

export function wordsToBoxes(words: OcrWord[], s: number, minConf = 55): TBox[] {
  const out: TBox[] = [];
  for (let w of words) {
    let str = (w.text ?? "").trim();
    if (str && w.conf < minConf && w.conf >= 25) { const letters = str.replace(/[^A-Za-z]/g, "").toUpperCase(); if (letters.length >= 4 && ROOM_WORDS.has(letters)) { str = letters; w = { ...w, conf: minConf }; } }
    if (!str || !(w.conf >= minConf) || w.x1 <= w.x0 || w.y1 <= w.y0) continue;
    out.push({ x: w.x0 / s, y: w.y0 / s, w: (w.x1 - w.x0) / s, h: (w.y1 - w.y0) / s, str });
  }
  return out;
}

/**
 * Erases drawn lines from a rendered sheet: every dark run, across or down, at least `minRun` pixels long. Room names on a plan
 * are often underlined or set against a wall, and the reader then takes the line for part of the word ("BATH" comes back "BH").
 * Lettering strokes are much shorter than that, so the words survive. Works in place on RGBA pixels.
 */
export function eraseLongRuns(data: Uint8ClampedArray, w: number, h: number, minRun = 40): void {
  const dark = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) dark[i] = data[i * 4]! + data[i * 4 + 1]! + data[i * 4 + 2]! < 384 ? 1 : 0;
  const wipe = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; ) { if (!dark[y * w + x]) { x++; continue; } let e = x; while (e < w && dark[y * w + e]) e++; if (e - x >= minRun) for (let k = x; k < e; k++) wipe[y * w + k] = 1; x = e; }
  for (let x = 0; x < w; x++) for (let y = 0; y < h; ) { if (!dark[y * w + x]) { y++; continue; } let e = y; while (e < h && dark[e * w + x]) e++; if (e - y >= minRun) for (let k = y; k < e; k++) wipe[k * w + x] = 1; y = e; }
  for (let i = 0; i < w * h; i++) if (wipe[i]) { data[i * 4] = 255; data[i * 4 + 1] = 255; data[i * 4 + 2] = 255; }
}

/** Whole room names a second reading may add. */
const SECOND_READ_ROOMS = new Set(["BATH", "BATHROOM", "BEDROOM", "KITCHEN", "CLOSET", "LAUNDRY", "GARAGE", "FOYER", "LIVING", "DINING", "PANTRY", "PORCH", "PATIO", "OFFICE", "ENTRY", "DEN", "LOFT", "NOOK", "DINETTE", "MUDROOM", "STUDY", "UTILITY", "MECHANICAL", "STORAGE"]);
const letters = (t: string) => (t ?? "").replace(/[^A-Za-z]/g, "").toUpperCase();

/**
 * Room names from the second reading (lines erased), merged into the first. Only whole room names read with confidence are taken,
 * and only where the first reading has not got the same name already; they replace whatever fragments the first reading made of
 * them there ("BH" for an underlined BATH, "BE" "DROOM" for a BEDROOM split by a wall). Everything else stays as first read.
 */
export function mergeWords(first: OcrWord[], second: OcrWord[], minConf = 60): OcrWord[] {
  const add = second.filter((w) => w.conf >= minConf && SECOND_READ_ROOMS.has(letters(w.text)) && !first.some((k) => {
    const h = w.y1 - w.y0;
    return letters(k.text) === letters(w.text) && Math.abs((k.x0 + k.x1) / 2 - (w.x0 + w.x1) / 2) < 4 * h && Math.abs((k.y0 + k.y1) / 2 - (w.y0 + w.y1) / 2) < 2 * h;
  }));
  const under = (k: OcrWord, w: OcrWord) => {
    const p = 0.3 * (w.y1 - w.y0), cx = (k.x0 + k.x1) / 2, cy = (k.y0 + k.y1) / 2;
    return cx >= w.x0 - p && cx <= w.x1 + p && cy >= w.y0 - p && cy <= w.y1 + p;
  };
  return [...first.filter((k) => !add.some((w) => under(k, w))), ...add];
}

/**
 * Reads the text on a rendered sheet in the browser (tesseract.js, loaded only when you ask for it; its engine and English data are saved with the app, so it works offline). Accuracy on small drawing text is limited.
 */
export async function ocrCanvas(canvas: HTMLCanvasElement, onProgress?: (p: number) => void, opt: { linesErased?: boolean; minRun?: number } = {}): Promise<OcrWord[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const T: any = await import("tesseract.js");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const base = new URL("./ocr/", document.baseURI).href;
  // The engine and English data are saved next to the app, so this works with no internet.
  const local = { workerPath: base + "worker.min.js", corePath: base, langPath: base, gzip: true };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let pass = 0; const passes = opt.linesErased ? 2 : 1;
  const worker: any = await T.createWorker("eng", 1, { ...local, logger: (m: { status?: string; progress?: number }) => { if (m.status === "recognizing text" && onProgress && typeof m.progress === "number") onProgress((pass + m.progress) / passes); } });
  try {
    // Sparse text: a drawing's labels are scattered words, not paragraphs. On the test plans this finds more room names than page layout mode.
    await worker.setParameters({ tessedit_pageseg_mode: "11" });
    const read = async (c: HTMLCanvasElement) => {
      const r = await worker.recognize(c);
      const words = (r?.data?.words ?? []) as { text: string; confidence: number; bbox: { x0: number; y0: number; x1: number; y1: number } }[];
      return words.map((w) => ({ text: w.text, conf: w.confidence, x0: w.bbox.x0, y0: w.bbox.y0, x1: w.bbox.x1, y1: w.bbox.y1 }));
    };
    const first = await read(canvas);
    if (!opt.linesErased) return first;
    // A second reading with the drawn lines erased finds underlined room names and names set against a wall.
    pass = 1;
    const c2 = document.createElement("canvas"); c2.width = canvas.width; c2.height = canvas.height;
    const x = c2.getContext("2d", { willReadFrequently: true })!; x.drawImage(canvas, 0, 0);
    const img = x.getImageData(0, 0, c2.width, c2.height); eraseLongRuns(img.data, c2.width, c2.height, opt.minRun ?? Math.max(20, Math.round(canvas.width / 170))); x.putImageData(img, 0, 0);
    return mergeWords(first, await read(c2));
  } finally {
    try { await worker.terminate(); } catch { /* already closed */ }
  }
}

/**
 * Reads a list of single-line crops (a legend's description and count cells). One worker is shared; each crop says whether it holds digits only.
 * The crops should be dark text on white with the table rules already cropped away.
 */
export async function ocrLines(crops: { canvas: HTMLCanvasElement; digits: boolean }[], onProgress?: (done: number) => void): Promise<string[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const T: any = await import("tesseract.js");
  const base = new URL("./ocr/", document.baseURI).href;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const worker: any = await T.createWorker("eng", 1, { workerPath: base + "worker.min.js", corePath: base, langPath: base, gzip: true });
  const out: string[] = [];
  try {
    for (const [i, c] of crops.entries()) {
      // the digit whitelist has to be cleared again for text, or the letters come back empty
      await worker.setParameters({ tessedit_pageseg_mode: "7", tessedit_char_whitelist: c.digits ? "0123456789" : "" });
      // digits are read at three sizes and the answer most of them agree on is kept, because one size can drop a digit ("11" read as "1")
      const sizes = c.digits ? [1, 1.6, 2.4] : [1];
      const reads: string[] = [];
      for (const k of sizes) {
        let cv = c.canvas;
        if (k !== 1) { cv = document.createElement("canvas"); cv.width = Math.round(c.canvas.width * k); cv.height = Math.round(c.canvas.height * k); const x = cv.getContext("2d")!; x.imageSmoothingQuality = "high"; x.drawImage(c.canvas, 0, 0, cv.width, cv.height); }
        reads.push(((await worker.recognize(cv))?.data?.text ?? "").trim().replace(/\s+/g, " "));
      }
      const tally = new Map<string, number>(); for (const r of reads) if (r) tally.set(r, (tally.get(r) ?? 0) + 1);
      const top = [...tally.entries()].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)[0];
      out.push(c.digits && top && top[1] < 2 ? "" : top ? top[0] : "");
      onProgress?.(i + 1);
    }
  } finally { try { await worker.terminate(); } catch { /* already closed */ } }
  return out;
}
