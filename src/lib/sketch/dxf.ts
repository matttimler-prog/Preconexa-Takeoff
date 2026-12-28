import { dimStrings, roomLabels, sheetNotes } from "./annotate";
import { HEAD, OWNER, TAIL } from "./dxfbase";
import { fmtInches } from "./feetinches";
import type { Pt, Sketch } from "./model";
import type { Plan } from "./plan";
import type { Solved } from "./solve";

/** AutoCAD 2000 text drawing at full size, one unit to the inch. `k` is the plot scale factor (48 for 1/4"), used only for the height of the lettering. */
export function writeDxf(s: Sketch, v: Solved, plan: Plan, k: number): string {
  const o: string[] = []; let h = 0x1000, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; const H = plan.box.y1, f = (n: number) => (Math.round(n * 1e6) / 1e6).toString();
  const see = (p: Pt): Pt => { const q = { x: p.x - plan.box.x0, y: H - p.y }; x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); return q; };
  const start = (type: string, layer: string, amber = false) => { o.push("0", type, "5", (h++).toString(16).toUpperCase(), "330", OWNER, "100", "AcDbEntity", "8", layer); if (amber) o.push("62", "30"); };
  const line = (layer: string, a: Pt, b: Pt, amber = false) => { const p = see(a), q = see(b); start("LINE", layer, amber); o.push("100", "AcDbLine", "10", f(p.x), "20", f(p.y), "30", "0", "11", f(q.x), "21", f(q.y), "31", "0"); };
  const text = (layer: string, at: Pt, t: string, size: number, rot = 0, amber = false, left = false) => { const p = see(at); start("TEXT", layer, amber); const safe = t.replace(/[^\x20-\x7e]/g, "?"); o.push("100", "AcDbText", "10", f(p.x), "20", f(p.y), "30", "0", "40", f(size), "1", safe, "50", f(rot)); if (!left) o.push("72", "1", "11", f(p.x), "21", f(p.y), "31", "0"); o.push("100", "AcDbText"); if (!left) o.push("73", "2"); };
  for (const [a, b] of plan.faces) line("A-WALL", a, b);
  for (const g of plan.openings) {
    const at = (t: number, n: number): Pt => ({ x: g.a.x + g.u.x * t + g.n.x * n, y: g.a.y + g.u.y * t + g.n.y * n });
    if (g.kind === "window") { for (const n of [-g.thick / 2, 0, g.thick / 2]) line("A-GLAZ", at(0, n), at(g.width, n)); }
    if (g.kind === "door" && g.width <= 48) {
      const d = doorShape(g), c = see(d.hinge), l = see(d.tip), z = see(d.latch); line("A-DOOR", d.hinge, d.tip); let a0 = Math.atan2(l.y - c.y, l.x - c.x), a1 = Math.atan2(z.y - c.y, z.x - c.x); let sweep = a1 - a0; while (sweep < 0) sweep += 2 * Math.PI; if (sweep > Math.PI) [a0, a1] = [a1, a0]; const deg = (r: number) => f((((r * 180) / Math.PI) % 360 + 360) % 360);
      start("ARC", "A-DOOR"); o.push("100", "AcDbCircle", "10", f(c.x), "20", f(c.y), "30", "0", "40", f(g.width), "100", "AcDbArc", "50", deg(a0), "51", deg(a1));
    } else if (g.kind === "door") line("A-DOOR", at(0, 0), at(g.width, 0));
    if (g.kind !== "opening") { const side = g.flip ? 1 : -1, up = Math.abs(g.u.y) > Math.abs(g.u.x); text(g.kind === "door" ? "A-DOOR" : "A-GLAZ", at(g.width / 2, side * (g.thick / 2 + 0.07 * k)), `${g.assumed ? "~" : ""}${fmtInches(g.width)}`, 0.06 * k, up ? 90 : 0, g.assumed); }
  }
  for (const d of dimStrings(s, v, plan, k)) {
    const L = Math.hypot(d.q.x - d.p.x, d.q.y - d.p.y) || 1, u = { x: (d.q.x - d.p.x) / L, y: (d.q.y - d.p.y) / L }, t = 0.05 * k, tick = (p: Pt) => line("A-ANNO-DIMS", { x: p.x - (u.x - u.y) * t, y: p.y - (u.y + u.x) * t }, { x: p.x + (u.x - u.y) * t, y: p.y + (u.y + u.x) * t }, d.assumed);
    line("A-ANNO-DIMS", d.p, d.q, d.assumed); line("A-ANNO-DIMS", d.a, d.p, d.assumed); line("A-ANNO-DIMS", d.b, d.q, d.assumed); tick(d.p); tick(d.q); text("A-ANNO-DIMS", d.at, d.text, 0.09 * k, d.upright ? 90 : (-d.angle * 180) / Math.PI, d.assumed);
  }
  for (const r of roomLabels(plan)) r.lines.forEach((t, i) => text("A-ANNO-TEXT", { x: r.at.x, y: r.at.y + (i - (r.lines.length - 1) / 2) * 0.15 * k }, t, (i ? 0.08 : 0.1) * k, 0, r.assumed && i > 0));
  sheetNotes(s, v).forEach((t, i) => text("A-ANNO-TEXT", { x: plan.box.x0, y: plan.box.y1 + (0.35 + i * 0.16) * k }, t, 0.09 * k, 0, false, true));
  const fill = (t: string) => t.replace("@SEED", (h + 1).toString(16).toUpperCase()).replace("@X0", f(x0)).replace("@Y0", f(y0)).replace("@X1", f(x1)).replace("@Y1", f(y1));
  return `${fill(HEAD)}\n${o.join("\n")}\n${TAIL}\n`.replace(/\n/g, "\r\n");
}

/** Hinge, open leaf tip and latch of a swinging door. */
export function doorShape(g: Plan["openings"][number]): { hinge: Pt; tip: Pt; latch: Pt } {
  const k = g.flip ? -1 : 1, [h, l] = g.swing ? [g.b, g.a] : [g.a, g.b], off = (p: Pt, d: number): Pt => ({ x: p.x + g.n.x * d, y: p.y + g.n.y * d }), e = (k * g.thick) / 2, hinge = off(h, e); return { hinge, tip: off(hinge, k * g.width), latch: off(l, e) };
}
