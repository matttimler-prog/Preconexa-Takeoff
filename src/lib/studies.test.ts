import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { cleanPhoto, fromLayout, judge, newPhoto, roomsSaid, toLayout, typeOfKind } from "./photo/project";
import { layoutFor } from "./photo/calc";
import { photoPdf } from "./photo/photopdf";
import { labelCsv, labelPdf, LABELS, studyPdf, isFinal, type LabelSize } from "./arc/arcpdf";
import { newBus, newStudy, runStudy } from "./arc/study";
import { emptyLetterhead } from "./resi/directorypdf";
import { newCLayout } from "./comm/engine";
import { defaultCAssumptions } from "./comm/types";
describe("lighting project", () => {
  it("reads rooms and a ceiling height", () => { const r = roomsSaid("Office 20x30 with 10 ft ceiling, Corridor 6x60"); expect(r.map((x) => [x.type, x.ceiling])).toEqual([["office", 10], ["corridor", 10]]); expect(r[1]!.egress).toBe(true); expect(roomsSaid("Warehouse 80x120, 28' high")[0]!.ceiling).toBe(28); });
  it("round trips and drops junk", () => { const p = { ...newPhoto(), types: [typeOfKind("troffer24")], rooms: roomsSaid("Office 20x30") }; p.rooms[0]!.fx = layoutFor({ poly: p.rooms[0]!.poly, ceiling: 9, plane: 2.5, rc: 0.8, rw: 0.5, rf: 0.2 }, p.types[0]!.ies, 9, 0.85, 40).map((f, i) => ({ id: `f${i}`, type: p.types[0]!.id, at: f.at, rot: f.rot, em: false })); expect(cleanPhoto(JSON.parse(JSON.stringify(p)))).toEqual(p); expect(cleanPhoto({ types: [1], rooms: [{ id: 3 }] })?.rooms).toEqual([]); expect(judge(p, p.rooms[0]!).bright).toBe("good"); });
  it("comes in from the commercial design and goes back onto it", () => {
    const sq = (x: number, y: number, w: number, h: number) => [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }], l = newCLayout([{ id: "o", name: "Open office", type: "office", openings: [], poly: sq(0, 0, 40, 30) }, { id: "e", name: "Elec", type: "electrical", openings: [], poly: sq(40, 0, 10, 12) }] as never, defaultCAssumptions()), p = fromLayout(l, newPhoto()), o = p.rooms.find((r) => r.id === "o")!; expect(o.fx.length).toBeGreaterThan(2);
    const fewer = { ...o, fx: o.fx.slice(0, 2).map((f, i) => ({ ...f, em: i === 0 })) }, n = toLayout(l, fewer, p.types), again = fromLayout(n, p).rooms.find((r) => r.id === "o")!; expect(again.fx.length).toBe(2); expect(again.fx.filter((f) => f.em).length).toBe(1); expect(fromLayout(l, { ...p, rooms: p.rooms.map((r) => ({ ...r, goal: 77 })) }).rooms[0]!.goal).toBe(77);
  });
  it("makes a report", async () => { const p = { ...newPhoto(), types: [typeOfKind("troffer24")], rooms: roomsSaid("Office 20x30") }; const d = await PDFDocument.load(await photoPdf(p, emptyLetterhead(), "x")); expect(d.getPageCount()).toBe(1); });
});
describe("arc flash paper", () => {
  const s = { ...newStudy(), buses: [newBus("a", "MDP", 480), newBus("b", "=HYPERLINK(1)", 480, "a")] }, r = runStudy(s);
  it("prints every size, preliminary until signed", async () => { expect(isFinal(s, r)).toBe(false); for (const size of Object.keys(LABELS) as LabelSize[]) { const l = await labelPdf(s, r, { size, copies: 4, fault: true }); expect(l.count).toBe(12); expect((await PDFDocument.load(l.bytes)).getPageCount()).toBe(Math.ceil(12 / (LABELS[size].cols * LABELS[size].rows))); } expect(labelCsv(s, r)).toContain("PRELIMINARY"); expect(labelCsv(s, r)).not.toContain('"=HYPER'); expect((await studyPdf(s, r, emptyLetterhead(), "x")).length).toBeGreaterThan(1000); });
});
