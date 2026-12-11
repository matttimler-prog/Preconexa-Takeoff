// Round-symbol inventory back-test: env BT_LIB= npx vite-node tools/backtest/round.ts <plan.pdf> [page]
import { readFileSync } from "node:fs";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { extractGeometry, type OpList, type OpsTable } from "../../src/lib/pdfgeom";
import { sideTextBoxes, textBoxes, tiltedTextBoxes, type TextItem } from "../../src/lib/textboxes";
import { groupName, roundSymbols } from "../../src/lib/vecsyms";
const [f, pgS] = process.argv.slice(2);
const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(f!)), isEvalSupported: false, useSystemFonts: false, verbosity: 0 }).promise;
const p = await doc.getPage(Number(pgS ?? 1)), vp = p.getViewport({ scale: 1 });
const g = extractGeometry((await p.getOperatorList({ annotationMode: pdfjs.AnnotationMode.DISABLE })) as unknown as OpList, pdfjs.OPS as unknown as OpsTable, vp.transform as number[]);
const items = (await p.getTextContent()).items as TextItem[], vt = vp.transform as number[];
const boxes = [...textBoxes(items, vt), ...sideTextBoxes(items, vt), ...tiltedTextBoxes(items, vt)];
for (const s of roundSymbols(g.circles, boxes, { segs: g.segs as [number, number, number, number][], solid: g.tris })) console.log(String(s.pts.length).padStart(4), groupName(s));
