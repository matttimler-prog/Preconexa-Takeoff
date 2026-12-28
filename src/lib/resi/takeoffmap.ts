import type { Layer, Measurement } from "../takeoff";
import type { Layout, Pt } from "./types";
import { DEVICE_LABEL, FIXTURE, hasDeviceBox, layoutOutputs } from "./output";
import { panelPoint } from "./circuits";

export const RESI_PREFIX = "resi-";
export const RESI_LAYERS = { devices: "resi-l-devices", wire: "resi-l-wire", panel: "resi-l-panel", boxes: "resi-l-boxes" } as const;
const COLORS: Record<string, string> = { devices: "#2563eb", wire: "#d97706", panel: "#0891b2", boxes: "#64748b" };

export const isResi = (m: { id: string }) => m.id.startsWith(RESI_PREFIX);

/**
 * Turn the layout into ordinary takeoff markups so the existing "Send to Preconexa" and estimate import carry every quantity:
 * device counts at their positions, one cable run per circuit (traced the way the cable is counted), and fixed-quantity markers for
 * the vertical and waste allowance, the breakers and the service gear. Anything marked with the resi- prefix is replaced on every refresh.
 * `fpu` is feet per page unit; the layout is in feet.
 */
export function layoutToTakeoff(l: Layout, page: number, fpu: number): { layers: Layer[]; measurements: Measurement[] } {
  const px = (p: Pt): Pt => ({ x: p.x / fpu, y: p.y / fpu });
  const layers: Layer[] = [
    { id: RESI_LAYERS.devices, name: "Residential – Devices", color: COLORS.devices, visible: true },
    { id: RESI_LAYERS.wire, name: "Residential – Wire", color: COLORS.wire, visible: true },
    { id: RESI_LAYERS.panel, name: "Residential – Panel", color: COLORS.panel, visible: true },
    { id: RESI_LAYERS.boxes, name: "Residential – Boxes", color: COLORS.boxes, visible: false },
  ];
  const ms: Measurement[] = [];
  let n = 0;
  const id = () => `${RESI_PREFIX}${++n}`;
  const out = layoutOutputs(l);
  const panel = panelPoint(l);

  const byLabel = new Map<string, Pt[]>();
  for (const d of l.devices) { const k = DEVICE_LABEL[d.kind]; byLabel.set(k, [...(byLabel.get(k) ?? []), px(d.at)]); }
  for (const [label, pts] of [...byLabel].sort((a, b) => a[0].localeCompare(b[0])))
    ms.push({ id: id(), layerId: RESI_LAYERS.devices, kind: "count", page, label, pts, comment: "From the Residential layout." });

  for (const row of out.rows.filter((r) => r.section === "Boxes and plates")) {
    const pts = (row.label === "Fixture box" ? l.devices.filter((d) => FIXTURE.has(d.kind)) : l.devices.filter(hasDeviceBox)).map((d) => px(d.at));
    if (pts.length) ms.push({ id: id(), layerId: RESI_LAYERS.boxes, kind: "count", page, label: row.label, pts, comment: row.note });
  }
  const dev = new Map(l.devices.map((d) => [d.id, d]));

  // one run per circuit, elbowed the way the length is counted (across, then down)
  for (const c of l.circuits) {
    const ids = c.deviceIds.filter((i) => dev.has(i));
    if (!ids.length) continue;
    const route: Pt[] = [panel];
    for (const i of ids) { const q = dev.get(i)!.at, p = route[route.length - 1]; if (p.x !== q.x && p.y !== q.y) route.push({ x: q.x, y: p.y }); route.push(q); }
    ms.push({ id: id(), layerId: RESI_LAYERS.wire, kind: "length", shape: "polyline", page, label: c.wire, pts: route.map(px), hideLabel: true, comment: `${c.id} ${c.name} (${c.amps} A)` });
  }
  // allowance and waste: a short marker per cable type that carries the footage
  let row = 0;
  for (const w of out.wire) {
    const extra = w.allowanceFt + w.wasteFt;
    const at = { x: panel.x, y: panel.y + 3 + row * 1.5 }; row++;
    if (extra > 0) ms.push({ id: id(), layerId: RESI_LAYERS.wire, kind: "length", shape: "polyline", page, label: w.spec, pts: [px(at), px({ x: at.x + 2, y: at.y })], qty: extra, hideLabel: true, comment: "Vertical runs, home runs and waste. The line is only a marker; its footage is fixed by the Residential layout." });
  }
  // breakers and the panel itself: counts stacked beside the panel
  let k = 0;
  for (const b of out.breakers) {
    const pts: Pt[] = Array.from({ length: b.qty }, (_, i) => px({ x: panel.x + 2 + (k++ % 6) * 0.6, y: panel.y - 1 + Math.floor(i / 6) * 0.6 }));
    ms.push({ id: id(), layerId: RESI_LAYERS.panel, kind: "count", page, label: b.label, pts, comment: "Breaker from the Residential panel directory." });
  }
  // the panel, meter, service cable, grounding and bonding: the same rows the budget prices
  let g = 0;
  for (const r of out.rows.filter((x) => x.section === "Panel")) {
    const at = { x: panel.x - 4, y: panel.y - 3 + g++ * 0.8 }, comment = r.note ?? "From the Residential layout.";
    if (r.unit === "LF") ms.push({ id: id(), layerId: RESI_LAYERS.panel, kind: "length", shape: "polyline", page, label: r.label, pts: [px(at), px({ x: at.x + 2, y: at.y })], qty: r.qty, hideLabel: true, comment });
    else ms.push({ id: id(), layerId: RESI_LAYERS.panel, kind: "count", page, label: r.label, pts: Array.from({ length: r.qty }, (_, i) => px({ x: at.x + i * 0.6, y: at.y })), comment });
  }
  return { layers, measurements: ms };
}

/** Replace the Residential markups in a takeoff with fresh ones. Everything else is untouched. */
export function applyToTakeoff<T extends { layers: Layer[]; measurements: Measurement[] }>(t: T, l: Layout, page: number, fpu: number): T {
  const fresh = layoutToTakeoff(l, page, fpu);
  const keepLayers = t.layers.filter((x) => !x.id.startsWith(RESI_PREFIX));
  const old = new Map(t.layers.filter((x) => x.id.startsWith(RESI_PREFIX)).map((x) => [x.id, x]));
  return {
    ...t,
    layers: [...keepLayers, ...fresh.layers.map((x) => ({ ...x, visible: old.get(x.id)?.visible ?? x.visible }))],
    measurements: [...t.measurements.filter((m) => !isResi(m)), ...fresh.measurements],
  };
}
