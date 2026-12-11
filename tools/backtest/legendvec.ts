// Vector legend back-test: npx vite-node tools/backtest/legendvec.ts <plan.pdf> [page] [legend.pdf legendPage]
// Reads the symbol legend, takes each symbol's drawing from the PDF vectors and finds every copy on the plan sheet.
import { readFileSync } from "node:fs";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { extractGeometry, type OpList, type OpsTable } from "../../src/lib/pdfgeom";
import { findVecSymbol, settleOverlaps, symbolFromCell } from "../../src/lib/legendvec";
import { isCountable, legendAreas, parseLegend, shortName } from "../../src/lib/legendsyms";
import { sideTextBoxes, textBoxes, tiltedTextBoxes, type TextItem } from "../../src/lib/textboxes";
async function load(f: string, pg: number) {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(f)), isEvalSupported: false, useSystemFonts: false, verbosity: 0 }).promise;
  const p = await doc.getPage(pg), vp = p.getViewport({ scale: 1 }), vt = vp.transform as number[];
  const items = (await p.getTextContent()).items as TextItem[];
  const geo = extractGeometry((await p.getOperatorList({ annotationMode: pdfjs.AnnotationMode.DISABLE })) as unknown as OpList, pdfjs.OPS as unknown as OpsTable, vt);
  const level = textBoxes(items, vt);
  return { geo, level, all: [...level, ...sideTextBoxes(items, vt), ...tiltedTextBoxes(items, vt)] };
}
const [f, pgS, lf, lpS] = process.argv.slice(2);
const P = await load(f!, Number(pgS ?? 1)), L = lf ? await load(lf, Number(lpS ?? 1)) : P;
const es = parseLegend(L.level), area = L === P ? legendAreas(es, P.level) : [];
console.log("legend rows", es.length, "area", area.map((a) => [a.x, a.y, a.w, a.h].map((v) => v.toFixed(0)).join(",")).join(" | "));
const found = new Map<string, ReturnType<typeof findVecSymbol>>(), sizes = new Map<string, number>();
const t0 = Date.now();
for (const e of es) {
  const name = shortName(e.desc);
  if (!isCountable(e.desc) && !process.env.BT_ALL) continue;
  const sym = symbolFromCell(e.symbol, L.geo, L.all);
  if (!sym) { console.log(name.padEnd(36), "no drawing"); continue; }
  console.log(name.padEnd(36), "anchor", JSON.stringify(sym.anchor).slice(0, 50), "parts", sym.parts.map((p) => p.k[0] + (p.k === "text" ? ":" + p.str : "")).join(""));
  found.set(name, findVecSymbol(sym, P.geo, P.all, { skip: area })); sizes.set(name, sym.size);
}
const settled = settleOverlaps(found, sizes);
for (const [k, hs] of settled) console.log(k.padEnd(36), "raw", String(found.get(k)!.length).padStart(4), "settled", String(hs.length).padStart(4), process.env.BT_PTS === k ? hs.map((h) => `${h.x.toFixed(0)},${h.y.toFixed(0)}`).join(" ") : "");
console.log("ms", Date.now() - t0);
