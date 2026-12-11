// Legend back-test: npx vite-node tools/backtest/legend.ts <plan.pdf> [page] [truth.json]
// Reads the sheet's symbol legend, cuts each symbol out and counts copies on the same sheet (legend left out), like Auto takeoff does.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { findMatchesTpl, templateFrom, trimTemplate } from "../../src/lib/automatch";
import { isCountable, legendAreas, parseLegend, shortName } from "../../src/lib/legendsyms";
import { textBoxes, type TextItem } from "../../src/lib/textboxes";
const [f, pgS, truthF] = process.argv.slice(2); const pg = Number(pgS ?? 1);
const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(f!)), isEvalSupported: false, useSystemFonts: false, verbosity: 0 }).promise;
const p = await doc.getPage(pg), vp = p.getViewport({ scale: 1 });
const boxes = textBoxes((await p.getTextContent()).items as TextItem[], vp.transform as number[]);
const es = parseLegend(boxes), area = legendAreas(es, boxes);
const s = Number(process.env.BT_S ?? Math.min(3, 3200 / Math.max(vp.width, vp.height))), dpi = 72 * s;
const d = mkdtempSync(join(tmpdir(), "lg")); execFileSync("pdftoppm", ["-hide-annotations", "-r", String(dpi), "-f", String(pg), "-l", String(pg), "-singlefile", f!, join(d, "p")], { stdio: "ignore" });
const b = readFileSync(join(d, "p.ppm")); rmSync(d, { recursive: true, force: true }); let q = 0; const tok = () => { while (b[q]! <= 32) q++; let t = ""; while (b[q]! > 32) t += String.fromCharCode(b[q++]!); return t; };
tok(); const w = +tok(), h = +tok(); tok(); q++;
const data = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) { data[i * 4] = b[q + i * 3]!; data[i * 4 + 1] = b[q + i * 3 + 1]!; data[i * 4 + 2] = b[q + i * 3 + 2]!; data[i * 4 + 3] = 255; }
const img = { w, h, data };
const truth: Record<string, number> = truthF ? JSON.parse(readFileSync(truthF, "utf8")) : {};
console.log("legend area", area.map((a) => [a.x, a.y, a.w, a.h].map((v) => v.toFixed(0)).join(",")).join(" | "));
const thr = Number(process.env.BT_THR ?? 0.78);
for (const e of es) {
  const tpl = trimTemplate(templateFrom(img, { x: e.symbol.x * s, y: e.symbol.y * s, w: e.symbol.w * s, h: e.symbol.h * s }));
  if (!isCountable(e.desc) && !process.env.BT_ALL) continue;
  if (tpl.w < 6 || tpl.h < 6) { console.log(shortName(e.desc).padEnd(40), "too small", tpl.w, tpl.h); continue; }
  const ms = findMatchesTpl(img, tpl, { threshold: thr, rotations: true, maxMatches: 600 }).map((m) => ({ x: (m.x + m.w / 2) / s, y: (m.y + m.h / 2) / s, sc: m.score }))
    .filter((m) => !area.some((a) => m.x >= a.x && m.x <= a.x + a.w && m.y >= a.y && m.y <= a.y + a.h));
  const name = shortName(e.desc), t = truth[name];
  console.log(name.padEnd(40), `tpl ${tpl.w}x${tpl.h}`, "got", String(ms.length).padStart(4), t !== undefined ? `truth ${t}` : "", process.env.BT_PTS ? ms.map((m) => `${m.x.toFixed(0)},${m.y.toFixed(0)}:${m.sc.toFixed(2)}`).join(" ") : "");
}
