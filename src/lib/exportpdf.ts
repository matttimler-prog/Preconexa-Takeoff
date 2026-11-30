import type { Takeoff } from "./takeoff";
import { layerVisible } from "./takeoff";
import { flattenPage } from "./flatten";
import type { Op } from "./flatten";
import { displayTransform } from "./pagexform";

const hex = (c: string | undefined): [number, number, number] | null => {
  const m = /^#([0-9a-f]{6})$/i.exec(c ?? "");
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
const svgPath = (pts: { x: number; y: number }[], closed: boolean) =>
  pts.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(3)},${p.y.toFixed(3)}`).join("") + (closed ? "Z" : "");
const decode = (dataUrl: string): { bytes: Uint8Array; png: boolean } | null => {
  const m = /^data:image\/(png|jpe?g);base64,(.*)$/i.exec(dataUrl);
  if (!m) return null;
  const bin = atob(m[2]), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return { bytes: out, png: m[1].toLowerCase() === "png" };
};

/**
 * Draws the takeoff's markups into a copy of the original PDF.
 * Rotated pages and pages whose crop box doesn't start at 0,0 are handled by wrapping the drawing in one transform
 * (see pagexform.ts). skippedRotated is kept for compatibility and is always empty now.
 */
export async function exportMarkedUpPdf(original: Uint8Array, t: Takeoff, opts?: { labels?: boolean; dropNative?: boolean; layers?: boolean }): Promise<{ bytes: Uint8Array; skippedRotated: number[] }> {
  const { PDFDocument, StandardFonts, rgb, degrees, pushGraphicsState, popGraphicsState, concatTransformationMatrix, PDFName, PDFDict, PDFHexString, PDFOperator } = await import("pdf-lib");
  const doc = await PDFDocument.load(original, { ignoreEncryption: true });
  const font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const col = (c: string | undefined) => { const k = hex(c); return k ? rgb(k[0], k[1], k[2]) : undefined; };
  const skippedRotated: number[] = [];
  if (opts?.dropNative) {
    // The PDF's own markups were imported as editable markups; leave the old copies out so nothing is drawn twice.
    // Links and form fields stay.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { PDFName } = (await import("pdf-lib")) as any;
    for (const page of doc.getPages()) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const node: any = page.node, annots = node.Annots?.();
      if (!annots) continue;
      const keep = [];
      for (let i = 0; i < annots.size(); i++) {
        const ref = annots.get(i), d = doc.context.lookup(ref);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const st = String((d as any)?.get?.(PDFName.of("Subtype")) ?? "");
        if (st === "/Link" || st === "/Widget") keep.push(ref);
      }
      node.set(PDFName.of("Annots"), doc.context.obj(keep));
    }
  }
  // Real PDF layers: one optional-content group per takeoff layer, so any viewer can switch them on and off.
  // Without `layers`, the visible layers are drawn flat (the old behavior).
  type Group = { name: string | null; ops: Op[] };
  const ocgRefs = new Map<string, import("pdf-lib").PDFRef>();
  if (opts?.layers) {
    t.layers.forEach((l) => ocgRefs.set(l.id, doc.context.register(doc.context.obj({ Type: "OCG", Name: PDFHexString.fromText(l.name), Intent: "View" }))));
    const refs = t.layers.map((l) => ocgRefs.get(l.id)!);
    // Nested layers: a layer's ref is followed by an array of the layers inside it (the PDF layer-panel tree).
    const ids = new Set(t.layers.map((l) => l.id));
    const orderOf = (parent: string | undefined, seen: Set<string>): unknown[] => {
      const out: unknown[] = [];
      for (const l of t.layers) {
        if ((l.parentId && ids.has(l.parentId) ? l.parentId : undefined) !== parent || seen.has(l.id)) continue;
        seen.add(l.id); out.push(ocgRefs.get(l.id)!);
        const kids = orderOf(l.id, seen); if (kids.length) out.push(kids);
      }
      return out;
    };
    const order = orderOf(undefined, new Set());
    doc.catalog.set(PDFName.of("OCProperties"), doc.context.obj({
      OCGs: refs,
      D: { Order: order as never, ON: t.layers.filter((l) => layerVisible(t, l.id)).map((l) => ocgRefs.get(l.id)!), OFF: t.layers.filter((l) => !layerVisible(t, l.id)).map((l) => ocgRefs.get(l.id)!), ListMode: "AllPages" },
    }));
  }
  const groupsFor = (pageNo: number): Group[] => {
    if (!opts?.layers) return [{ name: null, ops: flattenPage(t, pageNo, opts) }];
    const allOn = t.layers.map((l) => ({ ...l, visible: true }));
    return t.layers.map((l) => ({ name: l.id, ops: flattenPage({ ...t, layers: allOn, measurements: t.measurements.filter((m) => m.layerId === l.id) }, pageNo, opts) })).filter((g) => g.ops.length);
  };
  const openGroup = (page: import("pdf-lib").PDFPage, name: string | null, idx: number) => {
    if (!name) return;
    const res = page.node.normalizedEntries().Resources;
    let props = res.lookupMaybe(PDFName.of("Properties"), PDFDict);
    if (!props) { props = doc.context.obj({}); res.set(PDFName.of("Properties"), props); }
    props.set(PDFName.of(`OC${idx}`), ocgRefs.get(name)!);
    page.pushOperators(PDFOperator.of("BDC" as never, [PDFName.of("OC"), PDFName.of(`OC${idx}`)]));
  };
  const closeGroup = (page: import("pdf-lib").PDFPage, name: string | null) => { if (name) page.pushOperators(PDFOperator.of("EMC" as never)); };
  const pageTransform = (page: { getRotation: () => { angle: number }; getCropBox: () => { x: number; y: number; width: number; height: number } }) => displayTransform(page.getRotation().angle, page.getCropBox());

  doc.getPages().forEach((page, i) => {
    const groups = groupsFor(i + 1);
    if (!groups.some((g) => g.ops.length)) return;
    const dt = pageTransform(page);
    const H = dt.height;
    page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...dt.matrix));
    groups.forEach((g, gi) => {
    openGroup(page, g.name, gi);
    for (const op of g.ops) {
      try {
        const stroke = "stroke" in op ? col(op.stroke) : undefined;
        const fill = "fill" in op ? col(op.fill) : undefined;
        switch (op.t) {
          case "poly": {
            if (op.pts.length < 2) break;
            const d = svgPath(op.pts, op.closed);
            page.drawSvgPath(d, {
              x: 0, y: H, borderColor: stroke, borderWidth: stroke ? op.width : 0, color: fill, opacity: op.opacity, borderOpacity: 1,
              borderDashArray: op.dash,
            });
            break;
          }
          case "path":
            page.drawSvgPath(op.d, { x: 0, y: H, borderColor: stroke, borderWidth: stroke ? op.width : 0, color: fill, opacity: op.opacity, borderOpacity: 1 });
            break;
          case "ellipse":
            page.drawEllipse({ x: op.cx, y: H - op.cy, xScale: Math.max(op.rx, 0.01), yScale: Math.max(op.ry, 0.01), borderColor: stroke, borderWidth: stroke ? op.width : 0, color: fill, opacity: op.opacity, borderOpacity: 1 });
            break;
          case "box":
            page.drawRectangle({ x: op.x, y: H - op.y - op.h, width: op.w, height: op.h, borderColor: stroke, borderWidth: stroke ? op.width : 0, color: fill, opacity: op.opacity, borderOpacity: 1 });
            break;
          case "text": {
            const f = op.bold ? bold : font, w = f.widthOfTextAtSize(op.text, op.size), a = (op.angle * Math.PI) / 180;
            // Page space is y-down, so a clockwise angle a moves "along the text" by (cos a, sin a); PDF space flips y.
            const shift = op.align === "center" ? -w / 2 : 0;
            const x = op.x + Math.cos(a) * shift, y = op.y + Math.sin(a) * shift;
            page.drawText(op.text, { x, y: H - y, size: op.size, font: f, color: col(op.color) ?? rgb(0, 0, 0), rotate: degrees(-op.angle) });
            break;
          }
          case "image": break; // drawn in the second pass (embedding is async)
        }
      } catch { /* one bad markup must not abort the export */ }
    }
    closeGroup(page, g.name);
    });
    page.pushOperators(popGraphicsState());
  });

  // Images need async embedding, so draw them in a second pass.
  const pages = doc.getPages();
  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    const dt = pageTransform(page), H = dt.height;
    const igroups = groupsFor(i + 1).map((g) => ({ ...g, ops: g.ops.filter((op) => op.t === "image") })).filter((g) => g.ops.length);
    if (!igroups.length) continue;
    page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...dt.matrix));
    for (const [gi, g] of igroups.entries()) {
      openGroup(page, g.name, 1000 + gi);
      for (const op of g.ops) {
        if (op.t !== "image") continue;
        try {
          const d = decode(op.dataUrl); if (!d) continue;
          const img = d.png ? await doc.embedPng(d.bytes) : await doc.embedJpg(d.bytes);
          page.drawImage(img, { x: op.x, y: H - op.y - op.h, width: op.w, height: op.h });
        } catch { /* skip an unreadable picture */ }
      }
      closeGroup(page, g.name);
    }
    page.pushOperators(popGraphicsState());
  }
  return { bytes: await doc.save(), skippedRotated };
}
