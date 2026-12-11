// Panel schedule back-test: env BT_LIB= npx vite-node tools/backtest/panels.ts <sheet.pdf> [page]
import { readFileSync } from "node:fs";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { textBoxes, type TextItem } from "../../src/lib/textboxes";
import { breakerList, readPanelSchedules } from "../../src/lib/panelsched";
const [f, pgS] = process.argv.slice(2);
const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(f!)), isEvalSupported: false, useSystemFonts: false, verbosity: 0 }).promise;
const p = await doc.getPage(Number(pgS ?? 1)), vp = p.getViewport({ scale: 1 });
for (const s of readPanelSchedules(textBoxes((await p.getTextContent()).items as TextItem[], vp.transform as number[]))) {
  console.log(`== ${s.name} ${s.volts ?? ""} ${s.mains ?? ""} ${s.mainsType ?? ""}: ${s.circuits.length} circuits, ckts ${s.circuits[0]?.ckt}-${s.circuits[s.circuits.length - 1]?.ckt}`);
  console.log("   breakers:", breakerList(s).map((b) => `${b.count}×${b.size}`).join(", "));
  if (process.env.V) for (const c of s.circuits) console.log("    ", c.ckt, c.trip, c.poles, c.spare ? "SPARE" : c.space ? "SPACE" : "", c.desc);
}
