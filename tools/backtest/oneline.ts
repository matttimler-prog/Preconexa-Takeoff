// One-line back-test: env BT_LIB= npx vite-node tools/backtest/oneline.ts <plan.pdf> [page]
import { readFileSync } from "node:fs";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { textBoxes, type TextItem } from "../../src/lib/textboxes";
import { feederText, perFoot, readOneLine } from "../../src/lib/oneline";
const [f, pgS] = process.argv.slice(2);
const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(f!)), isEvalSupported: false, useSystemFonts: false, verbosity: 0 }).promise;
const p = await doc.getPage(Number(pgS ?? 1)), vp = p.getViewport({ scale: 1 });
const r = readOneLine(textBoxes((await p.getTextContent()).items as TextItem[], vp.transform as number[]));
for (const x of r.rows) console.log(x.breaker.padEnd(8), (x.load ?? "?").padEnd(22), String(x.kva ?? "").padEnd(6), x.feeder ? feederText(x.feeder) : x.factoryWired ? "factory wired" : "-");
console.log("feeders:"); for (const fd of r.feeders) console.log("  ", feederText(fd), "|", perFoot(fd).map((m) => `${m.ft} ft ${m.item}`).join(", "));
