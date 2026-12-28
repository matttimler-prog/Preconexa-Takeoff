import type { Pt } from "./measure";
import type { Measurement, Takeoff } from "./takeoff";
import { layerVisible, measureLabel, scaleFor, shapeOf } from "./takeoff";
import { legendRows, legendSize } from "./legend";
import { angleArc, arrowHead, circleOf, cloudPath, labelAnchor, outline, textBox } from "./shapes";

/** Neutral drawing instructions in page units (y down, origin top-left). The PDF exporter maps these onto pdf-lib calls. */
export type Op =
  | { t: "poly"; pts: { x: number; y: number }[]; closed: boolean; stroke?: string; width: number; fill?: string; opacity?: number; dash?: number[] }
  | { t: "ellipse"; cx: number; cy: number; rx: number; ry: number; stroke?: string; width: number; fill?: string; opacity?: number }
  | { t: "path"; d: string; stroke?: string; width: number; fill?: string; opacity?: number }
  | { t: "text"; x: number; y: number; size: number; text: string; color: string; angle: number; align: "left" | "center"; bold?: boolean }
  | { t: "box"; x: number; y: number; w: number; h: number; stroke?: string; width: number; fill?: string; opacity?: number }
  | { t: "image"; x: number; y: number; w: number; h: number; dataUrl: string };

const FS = 11; // text size on the sheet, in page units
const DEFAULT_COLOR = "#2563eb";

/** How a scale in feet-per-page-unit reads on the sheet, e.g. "8.00 ft per paper inch". */
export const vpScaleText = (vpScale: number) => `${(vpScale * 72).toFixed(2)} ft per paper inch`;

const rows = (s: string) => (s || " ").split("\n");

/** Everything to draw on one page, in measurement order, for visible layers only. */
export function flattenPage(t: Takeoff, page: number, opts?: { labels?: boolean }): Op[] {
  const ops: Op[] = [];
  const showLabels = opts?.labels !== false;
  for (const m of t.measurements) {
    if (m.page !== page || !m.pts.length) continue;
    const layer = t.layers.find((l) => l.id === m.layerId);
    if (!layer || !layerVisible(t, layer.id)) continue;
    const color = m.color ?? layer.color ?? DEFAULT_COLOR;
    drawMarkup(ops, m, color, t);
    if (showLabels && !m.hideLabel && m.kind !== "count" && m.kind !== "markup") {
      const text = measureLabel(m, scaleFor(t, m));
      const an = text ? labelAnchor(shapeOf(m), m.pts) : null;
      if (text && an) {
        // Nudge above the line along the reading direction (same as the white label box in the viewer).
        const a = (an.angle * Math.PI) / 180, off = an.onLine ? FS * 1.2 : 0;
        ops.push({ t: "text", x: an.pt.x + Math.sin(a) * off, y: an.pt.y - Math.cos(a) * off + (an.onLine ? 0 : FS * 0.35), size: FS, text, color: "#111111", angle: an.angle, align: "center", bold: true });
      }
    }
  }
  return ops;
}

function drawMarkup(ops: Op[], m: Measurement, color: string, t: Takeoff): void {
  const sh = shapeOf(m), pts = m.pts, lw = m.lineWidth ?? 2, p0 = pts[0];
  const o = outline(sh, pts);
  const filled = m.kind === "area" || m.kind === "volume";
  const fillOpts = filled ? { fill: color, opacity: 0.2 } : m.kind === "cutout" ? { fill: "#ef4444", opacity: 0.2 } : {};
  const dash = m.kind === "cutout" ? [6, 3] : undefined;
  const stroked = (pp: Pt[], closed: boolean): Op => ({ t: "poly", pts: pp, closed, stroke: color, width: lw, dash, ...(closed ? fillOpts : {}) });

  if (m.kind === "count") { drawCount(ops, m, color); return; }

  switch (sh) {
    case "text": case "typewriter": case "note": case "stamp": case "callout": {
      drawTextual(ops, m, sh, color);
      return;
    }
    case "arrow": {
      if (pts.length < 2) { ops.push(stroked(pts, false)); return; }
      const a = pts[0], b = pts[pts.length - 1];
      ops.push(stroked([a, b], false));
      ops.push({ t: "poly", pts: arrowHead(a, b, 12), closed: true, stroke: color, width: 1, fill: color });
      return;
    }
    case "dimension": {
      ops.push(stroked(pts, false));
      if (pts.length >= 2) {
        const [a, b] = pts, t = Math.atan2(b.y - a.y, b.x - a.x) + Math.PI / 2, nx = Math.cos(t) * 7, ny = Math.sin(t) * 7;
        ops.push({ t: "poly", pts: [{ x: a.x - nx, y: a.y - ny }, { x: a.x + nx, y: a.y + ny }], closed: false, stroke: color, width: lw });
        ops.push({ t: "poly", pts: [{ x: b.x - nx, y: b.y - ny }, { x: b.x + nx, y: b.y + ny }], closed: false, stroke: color, width: lw });
      }
      return;
    }
    case "cloud": {
      if (pts.length < 3) { ops.push(stroked(pts, false)); return; }
      ops.push({ t: "path", d: cloudPath(pts), stroke: color, width: lw, ...fillOpts });
      if (m.text) ops.push(...textLines(m.text, { x: p0.x, y: p0.y - FS * 0.5 }, color, "left", false));
      return;
    }
    case "highlight":
      if (pts.length >= 2) ops.push({ t: "poly", pts: o.pts, closed: true, fill: "#facc15", opacity: 0.45, width: 0 });
      return;
    case "legend": {
      const rows2 = legendRows(t), sz = legendSize(rows2, FS), x = p0.x, y = p0.y;
      ops.push({ t: "box", x, y, w: sz.w, h: sz.h, stroke: "#111111", width: 1, fill: "#ffffff", opacity: 1 });
      ops.push({ t: "text", x: x + FS * 0.8, y: y + sz.rowH * 0.8, size: FS, text: "Legend", color: "#111111", angle: 0, align: "left", bold: true });
      rows2.forEach((r, i) => {
        const cy = y + sz.rowH * (i + 1) + sz.rowH * 0.55;
        ops.push({ t: "ellipse", cx: x + FS * 1.2, cy, rx: FS * 0.4, ry: FS * 0.4, stroke: r.color, width: 1.5 });
        ops.push({ t: "text", x: x + FS * 2.2, y: cy + FS * 0.35, size: FS, text: r.label, color: "#111111", angle: 0, align: "left" });
        ops.push({ t: "text", x: x + sz.w - FS * 2.4, y: cy + FS * 0.35, size: FS, text: String(r.total), color: "#111111", angle: 0, align: "left", bold: true });
      });
      return;
    }
    case "whiteout":
      if (pts.length >= 2) ops.push({ t: "poly", pts: o.pts, closed: true, fill: "#ffffff", opacity: 1, width: 0 });
      return;
    case "hltext":
      if (pts.length >= 2) ops.push({ t: "poly", pts: o.pts, closed: true, fill: "#facc15", opacity: 0.4, width: 0 });
      return;
    case "underline": case "strike": case "squiggly": {
      if (pts.length < 2) return;
      const x0 = Math.min(pts[0].x, pts[1].x), x1 = Math.max(pts[0].x, pts[1].x), y0 = Math.min(pts[0].y, pts[1].y), y1 = Math.max(pts[0].y, pts[1].y);
      if (sh === "underline") ops.push({ t: "poly", pts: [{ x: x0, y: y1 }, { x: x1, y: y1 }], closed: false, stroke: color, width: lw });
      else if (sh === "strike") { const y = (y0 + y1) / 2; ops.push({ t: "poly", pts: [{ x: x0, y }, { x: x1, y }], closed: false, stroke: color, width: lw }); }
      else {
        const zz: Pt[] = [], step = 3, amp = 1.5;
        for (let x = x0, i = 0; x <= x1; x += step, i++) zz.push({ x, y: y1 + (i % 2 ? amp : -amp) });
        if (zz.length > 1) ops.push({ t: "poly", pts: zz, closed: false, stroke: color, width: Math.max(0.75, lw / 2) });
      }
      return;
    }
    case "link": {
      if (pts.length < 2) return;
      const [a, b] = pts;
      ops.push({ t: "box", x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y), stroke: "#2563eb", width: 1 });
      return;
    }
    case "image": {
      if (pts.length < 2 || !m.image || !m.image.startsWith("data:image/")) return;
      const [a, b] = pts;
      ops.push({ t: "image", x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y), dataUrl: m.image });
      return;
    }
    case "viewport": {
      if (pts.length < 2) return;
      const [a, b] = pts, x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
      ops.push({ t: "box", x, y, w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y), stroke: "#7c3aed", width: 1 });
      if (m.vpScale != null) ops.push({ t: "text", x: x + 3, y: y + FS + 1, size: FS * 0.8, text: `scale: ${vpScaleText(m.vpScale)}`, color: "#7c3aed", angle: 0, align: "left" });
      return;
    }
    case "rect": case "ellipse": {
      if (pts.length < 2) { ops.push(stroked(pts, false)); return; }
      const [a, b] = pts;
      if (sh === "rect") ops.push({ t: "poly", pts: o.pts, closed: true, stroke: color, width: lw, dash, ...fillOpts });
      else ops.push({ t: "ellipse", cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, rx: Math.abs(b.x - a.x) / 2, ry: Math.abs(b.y - a.y) / 2, stroke: color, width: lw, ...fillOpts });
      return;
    }
    case "circle": case "diameter": {
      const k = circleOf(sh, pts);
      if (!k) { ops.push(stroked(pts, false)); return; }
      ops.push({ t: "ellipse", cx: k.c.x, cy: k.c.y, rx: k.r, ry: k.r, stroke: color, width: lw });
      ops.push({ t: "poly", pts: pts.slice(0, 2), closed: false, stroke: color, width: lw });
      return;
    }
    case "angle": {
      ops.push(stroked(pts, false));
      if (pts.length >= 3) {
        const [a, v, b] = pts, r = Math.min(Math.hypot(a.x - v.x, a.y - v.y), Math.hypot(b.x - v.x, b.y - v.y)) * 0.4;
        ops.push({ t: "poly", pts: angleArc(a, v, b, Math.min(r, 40)), closed: false, stroke: color, width: lw });
      }
      return;
    }
    case "polygon":
      ops.push(pts.length < 3 ? stroked(pts, false) : stroked(pts, true));
      return;
    case "arc": case "pen": case "line": case "polyline":
    default:
      ops.push(stroked(o.pts, false));
  }
}

function textLines(text: string, at: Pt, color: string, align: "left" | "center", bold: boolean): Op[] {
  return rows(text).map((r, i) => ({ t: "text", x: at.x, y: at.y + FS * 1.15 + FS * 1.25 * i, size: FS, text: r, color, angle: 0, align, bold }) as Op);
}

function drawTextual(ops: Op[], m: Measurement, sh: string, color: string): void {
  const pts = m.pts, p0 = pts[0], text = m.text ?? "";
  if (sh === "typewriter") { ops.push(...textLines(text, { x: p0.x, y: p0.y - FS * 0.4 }, color, "left", false)); return; }
  if (sh === "note") {
    const s = 16;
    ops.push({ t: "box", x: p0.x, y: p0.y, w: s, h: s, stroke: "#a16207", width: 1, fill: "#fde047" });
    if (text) ops.push(...textLines(text, { x: p0.x + s + 3, y: p0.y }, "#111111", "left", false));
    return;
  }
  if (sh === "stamp") {
    const label = text.toUpperCase(), b = textBox(label, p0, FS * 1.3);
    ops.push({ t: "box", x: b.x, y: b.y, w: b.w, h: b.h, stroke: color, width: 2 });
    ops.push(...textLines(label, { x: b.x + (FS * 1.3 * 0.4), y: b.y + (FS * 1.3 - FS) * 0.5 }, color, "left", true));
    return;
  }
  if (sh === "callout") {
    if (pts.length < 2) return;
    const b = textBox(text, pts[1], FS);
    ops.push({ t: "poly", pts: [pts[0], { x: b.x, y: b.y + b.h / 2 }], closed: false, stroke: color, width: m.lineWidth ?? 2 });
    ops.push({ t: "box", x: b.x, y: b.y, w: b.w, h: b.h, stroke: color, width: m.lineWidth ?? 2, fill: "#ffffff" });
    ops.push(...textLines(text, { x: b.x + FS * 0.4, y: b.y }, "#111111", "left", false));
    return;
  }
  // text box
  const b = textBox(text, p0, FS);
  ops.push({ t: "box", x: b.x, y: b.y, w: b.w, h: b.h, stroke: color, width: 1, fill: "#ffffff", opacity: 0.88 });
  ops.push(...textLines(text, { x: b.x + FS * 0.4, y: b.y }, color, "left", false));
}

/** The drawn standard symbols, reduced to the shapes the PDF writer has: body, blade lines, X, "$" or lettering, and the subscript. */
export function drawStd(ops: Op[], spec: string, c: Pt, r: number, rot: number, color: string): void {
  const [base = "circle", inner = "", sub = ""] = spec.split("/"), th = (rot * Math.PI) / 180, co = Math.cos(th), si = Math.sin(th);
  const at = (x: number, y: number): Pt => ({ x: c.x + (x * co - y * si) * r, y: c.y + (x * si + y * co) * r });
  const poly = (pts: [number, number][], closed: boolean, fill?: string) => ops.push({ t: "poly", pts: pts.map(([x, y]) => at(x, y)), closed, stroke: color, width: 1.2, ...(closed ? { fill: fill ?? "#ffffff" } : {}) });
  const text = (t: string, x: number, y: number, z: number) => { const p = at(x, y); ops.push({ t: "text", x: p.x, y: p.y + z * r * 0.35, size: z * r, text: t, color, angle: 0, align: "center", bold: true }); };
  const box = (w: number, h: number, fill?: string) => poly([[-w, -h], [w, -h], [w, h], [-w, h]], true, fill);
  const wide: Record<string, [number, number]> = { square: [1, 1], rect: [1.25, 0.7], wall: [1.1, 0.7], floor: [1.1, 1.1], troffer24: [1.7, 0.85], troffer22: [0.95, 0.95], strip: [1.8, 0.35], swbd: [1.8, 0.8], xfbox: [1.1, 1.1], hornstrobe: [1, 1], camera: [0.9, 0.55], panelh: [0.8, 1.2], emunit: [0.9, 0.6], polelight: [0.6, 0.6], wallpack: [1, 0.5] };
  if (base === "panel") box(0.8, 1.2, color); else if (wide[base]) box(...wide[base]); else if (base === "tri" || base === "trif") poly([[0, -1.05], [1.05, 0.85], [-1.05, 0.85]], true, base === "trif" ? color : undefined);
  else if (base === "hex") poly([0, 1, 2, 3, 4, 5].map((i): [number, number] => [1.1 * Math.cos((i * Math.PI) / 3), 1.1 * Math.sin((i * Math.PI) / 3)]), true);
  else if (base === "gnd") for (const [w, y] of [[0.9, 0], [0.6, 0.4], [0.3, 0.8]]) poly([[-w, y], [w, y]], false);
  else if (base === "strut") { box(1.9, 0.3); for (const x of [-1.55, 1.55]) { const q = at(x, 0); ops.push({ t: "ellipse", cx: q.x, cy: q.y, rx: r * 0.24, ry: r * 0.24, stroke: color, width: 0.5, fill: color }); } }
  else if (base !== "none") ops.push({ t: "ellipse", cx: c.x, cy: c.y, rx: r, ry: r, stroke: color, width: 1.2, fill: "#ffffff" });
  if (["1", "2", "4"].includes(inner)) for (const x of inner === "1" ? [0] : inner === "2" ? [-0.3, 0.3] : [-0.6, -0.2, 0.2, 0.6]) poly([[x, -0.75], [x, 1.7]], false);
  else if (inner === "x" || inner === "lens" || inner === "burst" || base === "highbay") { poly([[-0.7, -0.7], [0.7, 0.7]], false); poly([[-0.7, 0.7], [0.7, -0.7]], false); }
  else if (inner === "diag") poly([[-0.7, 0.7], [0.7, -0.7]], false);
  else if (inner === "tri") poly([[0, -0.75], [0.68, 0.45], [-0.68, 0.45]], true, color);
  else if (inner === "dollar") text("$", 0, 0, 2);
  else if (inner.startsWith("t2:")) { const [, a, b] = inner.split(":"); text(a, 0, -0.35, 0.6); text(b, 0, 0.4, 0.6); }
  else if (inner.startsWith("t:")) { const t = inner.slice(2); text(t, 0, 0, t.length <= 1 ? 1.15 : t.length === 2 ? 0.85 : 0.6); }
  if (base === "troffer24" || base === "troffer22") poly([[-(base === "troffer24" ? 1.7 : 0.95), 0], [base === "troffer24" ? 1.7 : 0.95, 0]], false);
  if (base === "wall") { poly([[0, 0.7], [0, 1.1]], false); poly([[-0.75, 1.1], [0.75, 1.1]], false); }
  if (sub) { const p = at(1.5 + sub.length * 0.35, 0); ops.push({ t: "text", x: p.x, y: p.y + r * 0.3, size: r * 0.85, text: sub, color, angle: 0, align: "center", bold: true }); }
}

function drawCount(ops: Op[], m: Measurement, color: string): void {
  for (const p of m.pts) {
    const sy = m.symbol;
    if (!sy) { ops.push({ t: "ellipse", cx: p.x, cy: p.y, rx: 4, ry: 4, stroke: color, width: 1, fill: color }); continue; }
    if (sy.std) { drawStd(ops, sy.std, p, sy.size * 0.42, m.rot ?? 0, color); continue; }
    const s = sy.size / 2;
    if (sy.shape === "image") {
      if (sy.image && sy.image.startsWith("data:image/")) ops.push({ t: "image", x: p.x - s, y: p.y - s, w: sy.size, h: sy.size, dataUrl: sy.image });
      else ops.push({ t: "ellipse", cx: p.x, cy: p.y, rx: 4, ry: 4, stroke: color, width: 1, fill: color });
      continue;
    }
    switch (sy.shape) {
      case "circle": ops.push({ t: "ellipse", cx: p.x, cy: p.y, rx: s, ry: s, stroke: color, width: 1.5, fill: "#ffffff" }); break;
      case "square": ops.push({ t: "box", x: p.x - s, y: p.y - s, w: sy.size, h: sy.size, stroke: color, width: 1.5, fill: "#ffffff" }); break;
      case "triangle": ops.push({ t: "poly", pts: [{ x: p.x, y: p.y - s }, { x: p.x + s, y: p.y + s }, { x: p.x - s, y: p.y + s }], closed: true, stroke: color, width: 1.5, fill: "#ffffff" }); break;
      case "diamond": ops.push({ t: "poly", pts: [{ x: p.x, y: p.y - s }, { x: p.x + s, y: p.y }, { x: p.x, y: p.y + s }, { x: p.x - s, y: p.y }], closed: true, stroke: color, width: 1.5, fill: "#ffffff" }); break;
      default:
        ops.push({ t: "poly", pts: [{ x: p.x - s, y: p.y }, { x: p.x + s, y: p.y }], closed: false, stroke: color, width: 2 });
        ops.push({ t: "poly", pts: [{ x: p.x, y: p.y - s }, { x: p.x, y: p.y + s }], closed: false, stroke: color, width: 2 });
    }
    if (sy.text && sy.shape !== "cross") ops.push({ t: "text", x: p.x, y: p.y + sy.size * 0.2, size: sy.size * 0.6, text: sy.text, color, angle: 0, align: "center", bold: true });
  }
}
