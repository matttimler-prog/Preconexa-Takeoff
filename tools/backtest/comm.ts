// Back-test the commercial room reader: npx vite-node tools/backtest/comm.ts -- <plan.pdf> <page> <feetPerPaperInch> [out.png] [x0,y0,x1,y1]
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { textBoxes, type TextItem } from "../../src/lib/textboxes";
import { eraseBoxes } from "../../src/lib/resi/detect";
import { commArea, commScale } from "../../src/lib/comm/sheet";
import { readCommRooms } from "../../src/lib/comm/read";
import { area } from "../../src/lib/resi/geom";
const [file, pg, fpi, out, ar] = process.argv.slice(2).filter((a) => a !== "--");
const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(file)), verbosity: 0 }).promise, p = await doc.getPage(+pg), vp = p.getViewport({ scale: 1 });
const boxes = textBoxes((await p.getTextContent()).items.filter((i) => "str" in i) as unknown as TextItem[], vp.transform as number[]);
const ft = +fpi / 72, t0 = Date.now(), given = ar?.split(",").map(Number), box = given ? { x0: given[0], y0: given[1], x1: given[2], y1: given[3] } : commArea(boxes, ft, { w: vp.width, h: vp.height });
const s = commScale(box, ft); execFileSync("pdftoppm", ["-f", pg, "-l", pg, "-r", String(s * 72), "-x", String(Math.round(box.x0 * s)), "-y", String(Math.round(box.y0 * s)), "-W", String(Math.ceil((box.x1 - box.x0) * s)), "-H", String(Math.ceil((box.y1 - box.y0) * s)), "-singlefile", file, "/tmp/commbt"]);
const buf = readFileSync("/tmp/commbt.ppm"), hd = /^P6\s+(\d+)\s+(\d+)\s+255\s/.exec(buf.subarray(0, 60).toString("latin1"))!, w = +hd[1], h = +hd[2], px = buf.subarray(hd[0].length), data = new Uint8ClampedArray(w * h * 4);
for (let i = 0; i < w * h; i++) { data[i * 4] = px[i * 3]; data[i * 4 + 1] = px[i * 3 + 1]; data[i * 4 + 2] = px[i * 3 + 2]; data[i * 4 + 3] = 255; }
const inb = boxes.filter((b) => b.x < box.x1 && b.x + b.w > box.x0 && b.y < box.y1 && b.y + b.h > box.y0), rects = inb.map((b) => ({ x: (b.x - box.x0) * s, y: (b.y - box.y0) * s, w: b.w * s, h: b.h * s }));
const r = readCommRooms(eraseBoxes({ w, h, data }, rects), inb.map((b, i) => ({ str: b.str, x: rects[i].x + rects[i].w / 2, y: rects[i].y + rects[i].h / 2, w: rects[i].w, h: rects[i].h })), ft / s, { x: box.x0 * ft, y: box.y0 * ft });
console.log(`${file} p${pg}: ${r.rooms.length} rooms, ${r.named} named of ${r.labels} labels${r.thin ? " (single-line walls)" : ""}, ${w}x${h} px, ${((Date.now() - t0) / 1000).toFixed(1)}s`);
for (const m of r.rooms) console.log(`  ${m.name.padEnd(36)} ${m.type.padEnd(11)} ${Math.round(area(m.poly)).toString().padStart(6)} sf  ${m.openings.map((o) => `${o.kind} ${o.width}`).join(", ")}${m.merged ? `  [${m.merged.join(" + ")}]` : ""}`);
if (out) { const k = 1 / ft; writeFileSync("/tmp/commbt.svg", `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${r.rooms.map((m, i) => { const q = m.poly.map((v) => ({ x: (v.x * k - box.x0) * s, y: (v.y * k - box.y0) * s })); return `<polygon points="${q.map((v) => `${v.x},${v.y}`).join(" ")}" fill="hsl(${(i * 67) % 360} 80% 50%)" fill-opacity=".35" stroke="red" stroke-width="4"/>` + m.openings.map((o) => { const A = q[o.edge], B = q[(o.edge + 1) % q.length], L = Math.hypot(B.x - A.x, B.y - A.y), f = s * k, a = (o.offset * f) / L, b = ((o.offset + o.width) * f) / L; return `<line x1="${A.x + (B.x - A.x) * a}" y1="${A.y + (B.y - A.y) * a}" x2="${A.x + (B.x - A.x) * b}" y2="${A.y + (B.y - A.y) * b}" stroke="${o.kind === "exterior" ? "#00f" : "#0a0"}" stroke-width="12"/>`; }).join("") + `<text x="${q[0].x + 8}" y="${q[0].y + 30}" font-size="26" fill="#000">${m.name.replace(/&/g, "+")}</text>`; }).join("")}</svg>`);
  execFileSync("convert", ["/tmp/commbt.ppm", "(", "-background", "none", "/tmp/commbt.svg", ")", "-composite", "-resize", "1500x1500", out]); }
