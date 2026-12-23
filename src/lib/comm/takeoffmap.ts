import type { Layer, Measurement } from "../takeoff";
import { KINDS } from "./kinds";
import { quantities } from "./engine";
import type { CLayout, Pt } from "./types";

export const COMM_PREFIX = "comm-";
const L = { dev: "comm-l-devices", wire: "comm-l-wire", gear: "comm-l-gear" };
/** Put the commercial layout into the takeoff as ordinary markups, so "Send to Preconexa" and the estimate import carry it. Replaces only this page's earlier ones. */
export function commToTakeoff<T extends { layers: Layer[]; measurements: Measurement[] }>(t: T, l: CLayout, page: number, fpu: number): T {
  const px = (p: Pt) => ({ x: p.x / fpu, y: p.y / fpu }), pre = `${COMM_PREFIX}${page}-`, ms: Measurement[] = []; let n = 0;
  const count = (layerId: string, label: string, pts: Pt[], color: string, comment: string, std?: string) => ms.push({ id: `${pre}${++n}`, layerId, kind: "count", page, label, pts: pts.map(px), color, comment, ...(std ? { symbol: { shape: "circle", std, size: 14 } } : {}) });
  const by = new Map<string, Pt[]>(); for (const d of l.devices) by.set(d.kind, [...(by.get(d.kind) ?? []), d.at]);
  for (const [k, pts] of by) { const i = KINDS[k as keyof typeof KINDS]; count(L.dev, i.label, pts, i.color, "From the Commercial layout."); }
  const at = l.panels[0]?.at ?? { x: 0, y: 0 }; let row = 0;
  // lengths and gear carry a fixed quantity; the short line or mark beside the main panel only holds the number
  for (const q of quantities(l)) {
    const y = at.y + 3 + row * 1.2;
    if (q.unit === "ft") { row++; ms.push({ id: `${pre}${++n}`, layerId: L.wire, kind: "length", shape: "polyline", page, label: q.label, pts: [px({ x: at.x, y }), px({ x: at.x + 2, y })], qty: q.qty, hideLabel: true, comment: `${q.section} from the Commercial layout, with waste. The line only marks the quantity.` }); }
    else if (q.section === "Breakers" || q.section === "Gear") count(L.gear, q.label, Array.from({ length: q.qty }, (_, i) => ({ x: at.x + 2.5 + (i % 8) * 0.5, y: at.y - 1 - row * 0.2 })), "#0891b2", `${q.section} from the Commercial layout.`);
  }
  const names: [string, string, string][] = [[L.dev, "Commercial – Devices", "#2563eb"], [L.wire, "Commercial – Conduit and wire", "#d97706"], [L.gear, "Commercial – Gear and breakers", "#0891b2"]];
  return { ...t, layers: [...t.layers.filter((x) => !names.some(([id]) => id === x.id)), ...names.map(([id, name, color]) => ({ id, name, color, visible: t.layers.find((x) => x.id === id)?.visible ?? false }))], measurements: [...t.measurements.filter((m) => !m.id.startsWith(pre)), ...ms] };
}
