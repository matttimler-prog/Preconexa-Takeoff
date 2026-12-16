import { PDFDocument } from "pdf-lib";

/** Wrap a PNG or JPEG in a one-page PDF so a photo or screenshot of a print opens like any sheet (96 dpi: 1 px = 0.75 pt). */
export async function pdfFromImage(bytes: Uint8Array, kind: "png" | "jpg"): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const img = kind === "png" ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
  const w = img.width * 0.75, h = img.height * 0.75;
  const page = pdf.addPage([w, h]);
  page.drawImage(img, { x: 0, y: 0, width: w, height: h });
  return pdf.save();
}

/** The color a sheet is drawn in for an overlay: dark ink becomes `rgb`, paper becomes see-through. Returns RGBA bytes in place. */
export function tintInk(d: Uint8ClampedArray, rgb: [number, number, number] | null): void {
  for (let i = 0; i < d.length; i += 4) {
    if (!rgb) { d[i + 3] = 255; continue; }
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    d[i] = rgb[0]; d[i + 1] = rgb[1]; d[i + 2] = rgb[2]; d[i + 3] = 255 - lum;
  }
}

/** The 4x5 feColorMatrix that turns a sheet's dark ink into `rgb` and keeps paper white. */
export function tintMatrix(rgb: [number, number, number]): string {
  const row = (c: number) => { const k = c / 255; return `${((1 - k) * 0.299).toFixed(4)} ${((1 - k) * 0.587).toFixed(4)} ${((1 - k) * 0.114).toFixed(4)} 0 ${k.toFixed(4)}`; };
  return `${row(rgb[0])} ${row(rgb[1])} ${row(rgb[2])} 0 0 0 1 0`;
}
