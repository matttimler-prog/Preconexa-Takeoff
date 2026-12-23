// Commercial layout from a room-reader JSON of the sample office: prints circuits and writes the PDF and one-line.
import { writeFileSync } from "node:fs";
import { emptyLetterhead } from "../../src/lib/resi/directorypdf";
import { newCLayout, serviceCalc } from "../../src/lib/comm/engine";
import { oneLineSvg } from "../../src/lib/comm/oneline";
import { commPdf } from "../../src/lib/comm/pdf";
import { defaultCAssumptions, type CRoom } from "../../src/lib/comm/types";
const R = (id: string, name: string, type: CRoom["type"], x: number, y: number, w: number, h: number): CRoom => ({ id, name, type, poly: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }], openings: [{ edge: y < 25 ? 2 : 0, offset: 2, width: 3, kind: "door" }] });
const l = newCLayout([R("r1", "Office 101", "office", 0, 0, 12, 25), R("r2", "Office 102", "office", 12, 0, 12, 25), R("r3", "Conference 104", "conference", 24, 0, 24, 25), R("r4", "IT Room 105", "itroom", 48, 0, 12, 25), R("r5", "Break Room 106", "breakroom", 60, 0, 16, 25), R("r6", "Electrical 107", "electrical", 76, 0, 24, 25), R("r7", "Corridor 108", "corridor", 0, 25, 100, 7), R("r8", "Open Office 110", "openoffice", 0, 32, 40, 30), R("r9", "Lobby 100", "lobby", 40, 32, 20, 30), R("r10", "Men 111", "restroom", 60, 32, 10, 30), R("r11", "Women 112", "restroom", 70, 32, 10, 30), R("r12", "Janitor 113", "janitor", 80, 32, 8, 30), R("r13", "Storage 114", "storage", 88, 32, 12, 30)], defaultCAssumptions());
for (const c of l.circuits) console.log(c.id, c.panelId, `${c.amps}/${c.poles}`, c.volts, c.name, c.va, "VA", c.wire, c.conduit, c.lengthFt, "ft", c.vdPct, "%", c.warnings.join(" "));
for (const p of l.panels) console.log(p.name, p.system, p.busAmps, p.mainAmps, p.mlo ? "MLO" : "MCB", p.feeder, p.feederAmps, "A");
console.log(l.xfmrs, serviceCalc(l));
writeFileSync("/tmp/claude-0/c/one.svg", oneLineSvg(l, "Sample office")); writeFileSync("/tmp/claude-0/c/comm.pdf", await commPdf(l, { ...emptyLetterhead(), company: "Sample Electric Co." }, "Sample office"));
