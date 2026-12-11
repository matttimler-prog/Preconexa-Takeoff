// OCR a rendered sheet in Node, for back-testing plans that have no text layer (the app does the same in the browser with
// "Read this scanned sheet"). Usage:
//   pdftoppm -f <page> -l <page> -r 200 -gray -singlefile plan.pdf /tmp/sheet && node tools/backtest/ocr.mjs /tmp/sheet.pgm words.json
//   BT_OCR=words.json@200 npx vite-node tools/backtest/rooms.ts plan.pdf <page> auto
import { createWorker } from "tesseract.js";
import { writeFileSync } from "node:fs";
const [img, out] = process.argv.slice(2);
const w = await createWorker("eng", 1, { langPath: process.cwd() + "/node_modules/@tesseract.js-data/eng/4.0.0", gzip: true, cachePath: process.env.TMPDIR ?? "/tmp" });
await w.setParameters({ tessedit_pageseg_mode: "11" }); // sparse text: labels scattered over a drawing
const r = await w.recognize(img, {}, { blocks: true });
const words = [];
for (const b of r.data.blocks ?? []) for (const p of b.paragraphs) for (const l of p.lines) for (const x of l.words) words.push({ text: x.text, conf: x.confidence, ...x.bbox });
writeFileSync(out, JSON.stringify(words));
console.log(`${words.length} words`);
await w.terminate();
