// Reads the device stamps a designer drew on a plan page, using the sheet's own symbol legend (see src/lib/resi/drawn.ts).
//   BT_LIB=1 BT_DRAWN_MAIN=1 npx vite-node tools/backtest/drawn.ts <plan.pdf> <page>
import { readFileSync } from "node:fs";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { renderCrop } from "./rooms";
import { classifyStamps, type LegendRow, type PBox } from "../../src/lib/resi/drawn";
import type { Img } from "../../src/lib/automatch";

type Ann = { subtype?: string; rect?: number[]; contentsObj?: { str?: string } };

export async function readDrawn(pdfPath: string, pg: number, s = 150 / 72) {
  const data = new Uint8Array(readFileSync(pdfPath));
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false, useSystemFonts: false, verbosity: 0 }).promise;
  const p = await doc.getPage(pg), vp = p.getViewport({ scale: 1 });
  const anns = (await p.getAnnotations({ intent: "display" })) as unknown as Ann[];
  const boxOf = (r: number[]): PBox => {
    const [x0, y0] = vp.convertToViewportPoint(r[0], r[1]), [x1, y1] = vp.convertToViewportPoint(r[2], r[3]);
    return { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) };
  };
  const stamps = anns.filter((a) => a.subtype === "Stamp" && a.rect).map((a) => boxOf(a.rect!));
  const rows: LegendRow[] = anns.filter((a) => a.subtype === "FreeText" && a.rect && a.contentsObj?.str?.trim()).map((a) => ({ text: a.contentsObj!.str!, box: boxOf(a.rect!) }));
  if (!stamps.length) return { stamps: 0, result: classifyStamps([], rows, () => ({ a: new Float32Array(0), w: 0, h: 0 })) };
  const whole = { x0: 0, y0: 0, x1: vp.width, y1: vp.height };
  const on = renderCrop(pdfPath, pg, whole, s), off = renderCrop(pdfPath, pg, whole, s, true);
  const inkOf = (b: PBox): Img => {
    const x0 = Math.max(0, Math.round(b.x * s) - 1), y0 = Math.max(0, Math.round(b.y * s) - 1);
    const x1 = Math.min(on.w, Math.round((b.x + b.w) * s) + 1), y1 = Math.min(on.h, Math.round((b.y + b.h) * s) + 1);
    const w = Math.max(0, x1 - x0), h = Math.max(0, y1 - y0), a = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = ((y0 + y) * on.w + x0 + x) * 4; a[y * w + x] = Math.abs(on.data[i] - off.data[i]) / 255; }
    return { a, w, h };
  };
  return { stamps: stamps.length, result: classifyStamps(stamps, rows, inkOf) };
}

if (process.env.BT_DRAWN_MAIN) {
  const [file, pg] = process.argv.slice(2).filter((a) => a !== "--");
  const { stamps, result } = await readDrawn(file, +pg, process.env.BT_S ? +process.env.BT_S : undefined);
  console.log(`${stamps} stamps, ${result.samples.length} legend rows, ${result.symbols.length} symbols on the plan`);
  const m: Record<string, number> = {};
  for (const x of result.symbols) { const k = x.desc ?? "(no match)"; m[k] = (m[k] ?? 0) + 1; }
  for (const [k, v] of Object.entries(m).sort((a, b) => b[1] - a[1])) console.log(`  ${v} ${k}`);
  if (process.env.BT_JSON) console.log(JSON.stringify(result.symbols.map((x) => [Math.round(x.box.x), Math.round(x.box.y), x.desc, x.score])));
}
