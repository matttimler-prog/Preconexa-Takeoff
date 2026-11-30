import { describe, expect, it } from "vitest";
import { PDFDocument, PDFName, PDFDict, PDFArray, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import { exportMarkedUpPdf } from "./exportpdf";
import type { Takeoff } from "./takeoff";

const blank = async () => { const d = await PDFDocument.create(); d.addPage([600, 400]); return new Uint8Array(await d.save()); };
const tk: Takeoff = {
  layers: [{ id: "a", name: "Fixtures", color: "#16a34a", visible: true }, { id: "b", name: "Conduit", color: "#2563eb", visible: false }],
  measurements: [
    { id: "1", layerId: "a", kind: "count", page: 1, label: "LF", pts: [{ x: 100, y: 100 }, { x: 150, y: 100 }] },
    { id: "2", layerId: "b", kind: "length", page: 1, label: '3/4" EMT', pts: [{ x: 10, y: 10 }, { x: 300, y: 10 }] },
  ],
  feetPerUnit: { 1: 0.1 },
};
const pageContent = (doc: PDFDocument): string => {
  const c = doc.getPage(0).node.Contents(); let out = "";
  const streams = c instanceof PDFArray ? Array.from({ length: c.size() }, (_, i) => c.lookup(i)) : [c];
  for (const st of streams) if (st instanceof PDFRawStream) out += new TextDecoder("latin1").decode(decodePDFRawStream(st).decode()) + "\n";
  return out;
};
describe("export with PDF layers", () => {
  it("writes one layer per takeoff layer, hidden ones off", async () => {
    const { bytes } = await exportMarkedUpPdf(await blank(), tk, { layers: true });
    const doc = await PDFDocument.load(bytes);
    const oc = doc.catalog.lookup(PDFName.of("OCProperties"), PDFDict);
    expect(oc.lookup(PDFName.of("OCGs"), PDFArray).size()).toBe(2);
    const d = oc.lookup(PDFName.of("D"), PDFDict);
    expect(d.lookup(PDFName.of("ON"), PDFArray).size()).toBe(1);
    expect(d.lookup(PDFName.of("OFF"), PDFArray).size()).toBe(1);
    expect(pageContent(doc)).toContain("/OC0 BDC");
  });
  it("without layers there is no layer data (old behavior)", async () => {
    const { bytes } = await exportMarkedUpPdf(await blank(), tk, {});
    expect(pageContent(await PDFDocument.load(bytes))).not.toContain("BDC");
    expect((await PDFDocument.load(bytes)).catalog.has(PDFName.of("OCProperties"))).toBe(false);
  });
});
