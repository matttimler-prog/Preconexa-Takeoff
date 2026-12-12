// Commercial back-test: env BT_LIB= npx vite-node tools/backtest/com.ts <schedule.pdf|-> <plan.pdf> [truth.json] [page]
// Reads fixture tags from the schedule sheet (or guesses them from the plan), counts them on the plan from the PDF text, compares to truth.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { sideTextBoxes, textBoxes, tiltedTextBoxes, type TBox, type TextItem } from "../../src/lib/textboxes";
import { guessTags } from "../../src/lib/textauto";
import { countTags, discoverTags, inBubble, ringInk } from "../../src/lib/tagcount";
import { untaggedCopies } from "../../src/lib/tagblocks";
import { isExitTag, xRings } from "../../src/lib/exitsigns";
import { extractGeometry, type OpList, type OpsTable } from "../../src/lib/pdfgeom";

async function boxesOf(file: string, pg = 1) {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(file)), isEvalSupported: false, useSystemFonts: false, verbosity: 0 }).promise;
  const p = await doc.getPage(pg); const vp = p.getViewport({ scale: 1 });
  const items = (await p.getTextContent()).items as TextItem[];
  return { boxes: textBoxes(items, vp.transform as number[]), side: [...sideTextBoxes(items, vp.transform as number[]), ...tiltedTextBoxes(items, vp.transform as number[])], w: vp.width, h: vp.height };
}
function raster(file: string, pg: number, dpi: number) {
  const d = mkdtempSync(join(tmpdir(), "com")); execFileSync("pdftoppm", ["-hide-annotations", "-r", String(dpi), "-f", String(pg), "-l", String(pg), "-singlefile", file, join(d, "p")], { stdio: "ignore" });
  const b = readFileSync(join(d, "p.ppm")); rmSync(d, { recursive: true, force: true }); let p = 0; const tok = () => { while (b[p]! <= 32) p++; let s = ""; while (b[p]! > 32) s += String.fromCharCode(b[p++]!); return s; };
  tok(); const w = +tok(), h = +tok(); tok(); p++;
  const data = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) { data[i * 4] = b[p + i * 3]!; data[i * 4 + 1] = b[p + i * 3 + 1]!; data[i * 4 + 2] = b[p + i * 3 + 2]!; data[i * 4 + 3] = 255; }
  return { w, h, data };
}
const [sched, plan, truthF, pgS] = process.argv.slice(2); const pg = Number(pgS ?? 1);
const P = await boxesOf(plan!, pg);
const truth: Record<string, number> = truthF ? JSON.parse(readFileSync(truthF, "utf8")) : {};
let tags = sched && sched !== "-" ? guessTags((await boxesOf(sched)).boxes) : [];
const all: TBox[] = process.env.BT_NOSIDE ? P.boxes : [...P.boxes, ...P.side];
const disc = discoverTags(all);
console.log("schedule tags:", tags.join(" ") || "(none)"); console.log("discovered:", disc.join(" "));
if (!tags.length) tags = process.env.BT_DISC ? disc : Object.keys(truth);
const dpi = Number(process.env.BT_DPI ?? 144), img = raster(plan!, pg, dpi);
const r = countTags(all, tags, img, dpi / 72);
if (!process.env.BT_NOBARE) {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(plan!)), isEvalSupported: false, useSystemFonts: false, verbosity: 0 }).promise;
  const pp = await doc.getPage(pg);
  const geo = extractGeometry((await pp.getOperatorList({ annotationMode: pdfjs.AnnotationMode.DISABLE })) as unknown as OpList, pdfjs.OPS as unknown as OpsTable, pp.getViewport({ scale: 1 }).transform as number[]);
  const bare = untaggedCopies(geo.segs, r);
  for (const c of r) { const b = bare.get(c.tag); if (b) { console.log(`  + ${b.length} bare ${c.tag}`, b.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`).join(" ")); c.pts.push(...b); } }
}
if (!tags.some(isExitTag)) {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(plan!)), isEvalSupported: false, useSystemFonts: false, verbosity: 0 }).promise;
  const pp = await doc.getPage(pg);
  const geo = extractGeometry((await pp.getOperatorList({ annotationMode: pdfjs.AnnotationMode.DISABLE })) as unknown as OpList, pdfjs.OPS as unknown as OpsTable, pp.getViewport({ scale: 1 }).transform as number[]);
  const ex = xRings(geo, all);
  console.log(`EXIT (ringed X) ${ex.length}${truth.EXIT !== undefined ? `  truth ${truth.EXIT}` : ""}`, ex.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`).join(" "));
}
let ok = 0, n = 0, off = 0;
for (const c of r) {
  const got = c.pts.length, t = truth[c.tag];
  if (t !== undefined) { n++; if (got === t) ok++; off += Math.abs(got - t); }
  console.log(`${c.tag.padEnd(7)} got ${String(got).padStart(3)}${t !== undefined ? `  truth ${String(t).padStart(3)}${got === t ? "" : "  <<"}` : ""}${c.listed ? `  listed ${c.listed}` : ""}${c.bubbled ? `  bubbled ${c.bubbled}` : ""}`);
}
if (n) console.log(`exact ${ok}/${n}, off by ${off} in all`);
if (process.env.BT_BUB) { const want = new Set(process.env.BT_BUB.split(",")); for (const b of all) if (want.has(b.str.trim().toUpperCase())) console.log("  ", b.str, Math.round(b.x), Math.round(b.y), b.w.toFixed(1), b.h.toFixed(1), inBubble(img, b, dpi / 72) ? "BUB" : "", ringInk(img, b, dpi / 72).toFixed(2)); }
