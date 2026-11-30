// After `vite build`: copy the OCR engine and English data next to the app (so OCR works with no internet),
// then write dist/precache.json, the list of files the offline copy keeps. Runs in Node, no extra packages.
import { cpSync, mkdirSync, readdirSync, statSync, writeFileSync, existsSync } from "node:fs";
import { join, relative, sep } from "node:path";
const dist = "dist", ocr = join(dist, "ocr");
mkdirSync(ocr, { recursive: true });
const copy = (from, to) => { if (!existsSync(from)) { console.warn("missing", from); return false; } cpSync(from, join(ocr, to)); return true; };
copy("node_modules/tesseract.js/dist/worker.min.js", "worker.min.js");
for (const f of ["tesseract-core-simd-lstm.wasm.js", "tesseract-core-lstm.wasm.js"]) copy(join("node_modules/tesseract.js-core", f), f);
copy("node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz", "eng.traineddata.gz");
const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
const all = walk(dist).map((p) => relative(dist, p).split(sep).join("/")).filter((p) => p !== "precache.json" && p !== "sw.js");
const core = all.filter((p) => !p.startsWith("ocr/")), extra = all.filter((p) => p.startsWith("ocr/"));
writeFileSync(join(dist, "precache.json"), JSON.stringify({ version: Date.now().toString(36), core, extra }));
console.log(`precache: ${core.length} app files, ${extra.length} OCR files`);
