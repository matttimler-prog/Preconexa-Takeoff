import { fmtInches } from "./feetinches";
import type { Pt, Sketch } from "./model";
import { inPoly, type Plan } from "./plan";
import type { Solved } from "./solve";

/** Dimension strings and room labels in real inches, shared by the PDF and the DXF. `k` is real inches per paper inch at the chosen scale. */
export type DimLine = { a: Pt; b: Pt; /** the line itself, and where its text sits */ p: Pt; q: Pt; at: Pt; upright: boolean; angle: number; text: string; assumed: boolean };
export type RoomLabel = { at: Pt; lines: string[]; assumed: boolean; width: number };
export const NOTE = "Drawn from a hand sketch. Verify dimensions on site.";
export const PAPER = { first: 0.32, second: 0.62, all: 0.85 }; // paper inches the strings stand off the building

export function dimStrings(s: Sketch, v: Solved, plan: Plan, k: number): DimLine[] {
  const out: DimLine[] = [];
  for (const ax of ["x", "y"] as const) {
    const at: { p: number; g: Set<number> }[] = [], ids = new Set(s.walls.flatMap((w) => (w.dir === (ax === "x" ? "v" : "h") || w.dir === "a" ? [w.a, w.b] : [])));
    for (const j of [...ids].map((id) => ({ p: v.pos.get(id)![ax], g: v.group.get(id)![ax] })).sort((a, b) => a.p - b.p)) { const l = at[at.length - 1]; if (l && j.p - l.p < 0.5) l.g.add(j.g); else at.push({ p: j.p, g: new Set([j.g]) }); }
    if (at.length < 2) continue;
    const base = ax === "x" ? plan.box.y0 : plan.box.x0, mk = (p0: number, p1: number, off: number, assumed: boolean, up: number): DimLine => { const o = base - off * k, P = (t: number, u: number): Pt => (ax === "x" ? { x: t, y: u } : { x: u, y: t }); return { a: P(p0, base - 0.08 * k), b: P(p1, base - 0.08 * k), p: P(p0, o), q: P(p1, o), at: P((p0 + p1) / 2, o - (0.07 + up) * k), upright: ax === "y", angle: 0, text: `${assumed ? "~" : ""}${fmtInches(p1 - p0, assumed ? 1 : 16)}`, assumed }; };
    let raised = false;
    if (at.length > 2) for (let i = 1; i < at.length; i++) { const a = at[i - 1]!, b = at[i]!, tight = (b.p - a.p) / k < 0.42; raised = tight && !raised; out.push(mk(a.p, b.p, PAPER.first, ![...a.g].some((g) => b.g.has(g)), raised ? 0.11 : 0)); }
    const f = at[0]!, l = at[at.length - 1]!, outer = s.measure === "inside", lo = outer ? (ax === "x" ? plan.box.x0 : plan.box.y0) : f.p, hi = outer ? (ax === "x" ? plan.box.x1 : plan.box.y1) : l.p, broke = at.some((e, i) => i > 0 && ![...at[i - 1]!.g].some((g) => e.g.has(g))) && ![...f.g].some((g) => l.g.has(g));
    out.push(mk(lo, hi, at.length > 2 ? PAPER.second : PAPER.first, broke, 0));
  }
  for (const w of s.walls) if (w.dir === "a") {
    let p = v.pos.get(w.a)!, q = v.pos.get(w.b)!; if (p.x > q.x) [p, q] = [q, p]; const L = Math.hypot(q.x - p.x, q.y - p.y); if (L < 1) continue; const n = { x: -(q.y - p.y) / L, y: (q.x - p.x) / L }, m = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }, side = plan.rooms.some((r) => inPoly({ x: m.x + n.x * 8, y: m.y + n.y * 8 }, r.poly)) ? -1 : 1, off = side * ((v.thick.get(w.id) ?? 4.5) / 2 + 0.1 * k), A = v.assumed.has(w.id), P = (z: Pt): Pt => ({ x: z.x + n.x * off, y: z.y + n.y * off });
    out.push({ a: p, b: q, p: P(p), q: P(q), at: { x: m.x + n.x * (off + side * 0.09 * k), y: m.y + n.y * (off + side * 0.09 * k) }, upright: false, angle: Math.atan2(q.y - p.y, q.x - p.x), text: `${A ? "~" : ""}${fmtInches(L, A ? 1 : 16)}`, assumed: A });
  }
  return out;
}

export function roomLabels(plan: Plan): RoomLabel[] {
  return plan.rooms.filter((r) => r.name || r.sqft >= 12).map((r) => { const m = r.assumed ? "~" : "", t = r.assumed ? 1 : 16; return { at: r.at, assumed: r.assumed, width: Math.max(...r.poly.map((p) => p.x)) - Math.min(...r.poly.map((p) => p.x)), lines: [r.name.toUpperCase() || "ROOM", ...(r.size ? [`${m}${fmtInches(r.size.x, t)} x ${m}${fmtInches(r.size.y, t)}`] : []), `${m}${Math.round(r.sqft)} SF`] }; });
}
/** The notes that go on every sheet. */
export function sheetNotes(s: Sketch, v: Solved): string[] {
  const bad = v.issues.filter((i) => i.kind === "conflict" || i.kind === "flipped").length, n = [NOTE, s.measure === "inside" ? "Strings run to wall centers; the overall is outside face to outside face. Room sizes are clear inside." : "All strings run to wall centers. Room sizes are clear inside."];
  if (v.scaleFrom === "none") n.push("NO SIZE WAS GIVEN ON THE SKETCH. EVERY SIZE HERE IS A GUESS."); else if (v.assumed.size) n.push("~ marks a size that was not written on the sketch and was taken from how it was drawn.");
  if (s.openings.some((o) => o.assumed)) n.push("Door and window widths marked ~ are assumed."); if (s.thickAssumed) n.push(`Wall thickness is assumed: ${fmtInches(s.extThick)} outside, ${fmtInches(s.intThick)} inside.`);
  if (bad) n.push(`${bad} written size${bad > 1 ? "s disagree" : " disagrees"} with the others and ${bad > 1 ? "were" : "was"} not used.`); return n;
}
