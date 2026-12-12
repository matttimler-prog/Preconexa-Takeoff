// Picture-legend back-test, the app's path: npx vite-node tools/backtest/piclegend.ts <set.pdf> <legendPage> <planPage,planPage,...>
// Reads the legend rows from text, renders their symbol cells at 4 px a point, groups each plan's ringed symbols into kinds and names them.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { extractGeometry, type OpList, type OpsTable } from "../../src/lib/pdfgeom";
import { legendAreas, parseLegend, shortName } from "../../src/lib/legendsyms";
import { circleKinds, legendPics, letterKinds, nameKinds, type Gray, type SymbolKind } from "../../src/lib/rasterlegend";
import { sideTextBoxes, textBoxes, tiltedTextBoxes, type TextItem } from "../../src/lib/textboxes";
const [f, lpS, pagesS] = process.argv.slice(2);
const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(f!)), isEvalSupported: false, useSystemFonts: false, verbosity: 0 }).promise;
async function load(pg: number) {
  const p = await doc.getPage(pg), vt = p.getViewport({ scale: 1 }).transform as number[];
  const geo = extractGeometry((await p.getOperatorList({ annotationMode: pdfjs.AnnotationMode.DISABLE })) as unknown as OpList, pdfjs.OPS as unknown as OpsTable, vt);
  const items = (await p.getTextContent()).items as TextItem[];
  return { geo, boxes: textBoxes(items, vt), turned: [...sideTextBoxes(items, vt), ...tiltedTextBoxes(items, vt)] };
}
const lp = Number(lpS), L = await load(lp), es = parseLegend(L.boxes);
const onImage = es.filter((e) => L.geo.images.some((im) => e.symbol.x + e.symbol.w / 2 > im.x && e.symbol.x + e.symbol.w / 2 < im.x + im.w && e.symbol.y + e.symbol.h / 2 > im.y && e.symbol.y + e.symbol.h / 2 < im.y + im.h)).length;
console.log(`legend rows ${es.length}, on a picture ${onImage}`);
const S = 4, x0 = Math.min(...es.map((e) => e.symbol.x)) - 4, y0 = Math.min(...es.map((e) => e.symbol.y)) - 4;
const x1 = Math.max(...es.map((e) => e.symbol.x + e.symbol.w)) + 4, y1 = Math.max(...es.map((e) => e.symbol.y + e.symbol.h)) + 4;
const out = join(mkdtempSync(join(tmpdir(), "pl")), "leg");
execFileSync("pdftoppm", ["-f", lpS!, "-l", lpS!, "-gray", "-r", String(72 * S), "-x", String(Math.floor(x0 * S)), "-y", String(Math.floor(y0 * S)), "-W", String(Math.ceil((x1 - x0) * S)), "-H", String(Math.ceil((y1 - y0) * S)), "-singlefile", f!, out]);
const pgm = readFileSync(out + ".pgm"), hdr = pgm.toString("latin1", 0, 40).split(/\s+/), W = +hdr[1]!, H = +hdr[2]!;
const g: Gray = { w: W, h: H, data: pgm.subarray(pgm.length - W * H), ch: 1, x0: Math.floor(x0 * S) / S, y0: Math.floor(y0 * S) / S, s: S };
const pics = legendPics(g, es.map((e) => e.symbol), L.boxes);
console.log(`pictured symbols with a ring: ${pics.length}`);
const kinds: { page: number; k: SymbolKind }[] = [];
for (const pg of (pagesS ?? String(lp)).split(",").map(Number)) {
  const P = pg === lp ? L : await load(pg), own = pg === lp ? legendAreas(es, L.boxes) : [];
  for (const k of circleKinds(P.geo, { skip: own })) kinds.push({ page: pg, k });
}
const pageOf = new Map(kinds.map((x) => [x.k, x.page])), tot = new Map<number, number>();
const boxesBy = new Map<number, Awaited<ReturnType<typeof load>>["boxes"]>();
for (const pg of new Set(kinds.map((x) => x.page))) { const P = await load(pg); boxesBy.set(pg, [...P.boxes, ...P.turned]); }
const lettered = letterKinds(kinds.map((x) => x.k), (k) => boxesBy.get(pageOf.get(k)!) ?? [], es.map((e, key) => ({ key, desc: e.desc })));
for (const l of lettered) { tot.set(l.key, (tot.get(l.key) ?? 0) + l.kind.at.length); if (process.env.BT_KINDS) console.log(`  p${pageOf.get(l.kind)} ${String(l.kind.at.length).padStart(3)} letter ${l.letter} → ${shortName(es[l.key]!.desc).slice(0, 40)}`); }
const byLetter = new Set(lettered.map((l) => l.kind));
const dump: { page: number; name: string; x: number; y: number }[] = [];
for (const n of nameKinds(kinds.map((x) => x.k).filter((k) => !byLetter.has(k)), pics)) {
  for (const a of n.kind.at) dump.push({ page: pageOf.get(n.kind)!, name: shortName(es[n.key]!.desc).slice(0, 24), x: a.x, y: a.y });
  tot.set(n.key, (tot.get(n.key) ?? 0) + n.kind.at.length);
  if (process.env.BT_KINDS) console.log(`  p${pageOf.get(n.kind)} ${String(n.kind.at.length).padStart(3)} r${n.kind.r.toFixed(2)} w${n.kind.ways} @${n.kind.at[0]!.x.toFixed(0)},${n.kind.at[0]!.y.toFixed(0)} → ${shortName(es[n.key]!.desc).slice(0, 40)} d${n.d.toFixed(2)} alts ${n.alts.map((a) => shortName(es[a]!.desc).slice(0, 20)).join(" / ")}`);
}
for (const [k, n] of [...tot].sort((a, b) => b[1] - a[1])) console.log(`${String(n).padStart(4)}  ${shortName(es[k]!.desc).slice(0, 60)}`);
if (process.env.BT_DUMP) (await import("node:fs")).writeFileSync(process.env.BT_DUMP, JSON.stringify(dump));
