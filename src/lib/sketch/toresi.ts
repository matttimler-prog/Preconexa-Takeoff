import { classify } from "../resi/detect";
import { regenerate } from "../resi/ops";
import { defaultAssumptions, type Layout, type Room } from "../resi/types";
import type { Pt } from "./model";
import { placeOn, type Sheet } from "./pdf";
import type { Plan } from "./plan";

/** The plan's own rooms and drawn doors as a residential layout on its sheet (feet from the top left), so nothing has to be found again. Doors that were not drawn are not invented. */
export function toResi(plan: Plan, sheet: Sheet, fpi: number): Layout {
  const at = placeOn(plan, sheet, fpi), ft = (p: Pt): Pt => { const q = at(p); return { x: (q.x / 72) * fpi, y: ((sheet.h * 72 - q.y) / 72) * fpi }; }, on = (p: Pt, a: Pt, b: Pt) => { const L = Math.hypot(b.x - a.x, b.y - a.y) || 1, t = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / L; return { t, L, d: Math.abs((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) / L }; };
  const hits = plan.openings.filter((o) => o.kind !== "window").map((o) => { const m = { x: (o.a.x + o.b.x) / 2, y: (o.a.y + o.b.y) / 2 }; return { o, at: plan.rooms.flatMap((r, i) => { const e = r.poly.map((a, k) => ({ k, ...on(m, a, r.poly[(k + 1) % r.poly.length]!) })).filter((x) => x.d < o.thick / 2 + 1 && x.t > 0 && x.t < x.L).sort((a, b) => a.d - b.d)[0]; return e ? [{ i, e }] : []; }) }; });
  const rooms: Room[] = plan.rooms.map((r, i) => { const c = classify(r.name); return { id: `sk-${i + 1}`, name: r.name || "Room", type: c?.type ?? "living", poly: r.poly.map(ft), src: r.name || undefined, openings: hits.flatMap((h) => h.at.filter((x) => x.i === i).map((x) => ({ edge: x.e.k, offset: Math.max(0, (x.e.t - h.o.width / 2) / 12), width: h.o.width / 12, kind: h.at.length < 2 ? (h.o.width >= 90 ? ("garage-overhead" as const) : ("exterior" as const)) : h.o.kind === "door" ? ("door" as const) : ("opening" as const) }))) }; });
  return regenerate({ rooms, devices: [], circuits: [], assumptions: defaultAssumptions(), questions: [], notes: [], suppressed: [] });
}
