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
 * Reads the text on a rendered sheet in the browser (tesseract.js, loaded only when you ask for it; its engine and English data are saved with the app, so it works offline). Accuracy on small drawing text is limited.
 */
export async function ocrCanvas(canvas: HTMLCanvasElement, onProgress?: (p: number) => void): Promise<OcrWord[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const T: any = await import("tesseract.js");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const base = new URL("./ocr/", document.baseURI).href;
  // The engine and English data are saved next to the app, so this works with no internet.
  const local = { workerPath: base + "worker.min.js", corePath: base, langPath: base, gzip: true };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const worker: any = await T.createWorker("eng", 1, { ...local, logger: (m: { status?: string; progress?: number }) => { if (m.status === "recognizing text" && onProgress && typeof m.progress === "number") onProgress(m.progress); } });
  try {
    // Sparse text: a drawing's labels are scattered words, not paragraphs. On the test plans this finds more room names than page layout mode.
    await worker.setParameters({ tessedit_pageseg_mode: "11" });
    const r = await worker.recognize(canvas);
    const words = (r?.data?.words ?? []) as { text: string; confidence: number; bbox: { x0: number; y0: number; x1: number; y1: number } }[];
    return words.map((w) => ({ text: w.text, conf: w.confidence, x0: w.bbox.x0, y0: w.bbox.y0, x1: w.bbox.x1, y1: w.bbox.y1 }));
  } finally {
    try { await worker.terminate(); } catch { /* already closed */ }
  }
}
