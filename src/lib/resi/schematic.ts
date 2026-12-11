import type { Device, DeviceKind, Layout } from "./types";
import type { Schedule } from "./schedule";

/**
 * Circuiting schematic: one line per breaker, in panel order, with its devices in the order the cable ties them in,
 * grouped by room. Plain SVG so it can be shown in the app, downloaded and printed.
 */
type Sym = { code: string; shape: "circle" | "square" | "hex" };
const SYM: Record<DeviceKind, Sym> = {
  receptacle: { code: "R", shape: "circle" }, "receptacle-gfci": { code: "GF", shape: "circle" }, "receptacle-240": { code: "240", shape: "circle" },
  "receptacle-weatherproof": { code: "WP", shape: "circle" }, "receptacle-dedicated": { code: "D", shape: "circle" },
  switch: { code: "S", shape: "square" }, "switch-3way": { code: "S3", shape: "square" }, "switch-dimmer": { code: "DM", shape: "square" },
  light: { code: "L", shape: "hex" }, "light-recessed": { code: "LR", shape: "hex" }, "light-exterior": { code: "LX", shape: "hex" },
  "fan-exhaust": { code: "EF", shape: "hex" }, "fan-ceiling": { code: "CF", shape: "hex" },
  smoke: { code: "SM", shape: "hex" }, "smoke-co": { code: "SC", shape: "hex" }, co: { code: "CO", shape: "hex" },
  panel: { code: "P", shape: "square" }, disconnect: { code: "DS", shape: "square" }, junction: { code: "J", shape: "square" },
  data: { code: "DT", shape: "square" }, tv: { code: "TV", shape: "square" }, thermostat: { code: "T", shape: "square" }, doorbell: { code: "DB", shape: "square" },
};
export const symbolFor = (k: DeviceKind): Sym => SYM[k];

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export type SchematicOpts = { maxPerRow?: number; title?: string };

export function circuitSchematicSvg(l: Pick<Layout, "circuits" | "devices" | "rooms">, sched: Schedule, o: SchematicOpts = {}): string {
  const maxPer = o.maxPerRow ?? 22;
  const devs = new Map(l.devices.map((d) => [d.id, d]));
  const roomName = new Map(l.rooms.map((r) => [r.id, r.name]));
  // Circuits in panel order (first slot each one takes).
  const firstSlot = new Map<string, number>();
  for (const s of sched.slots) if (s.circuitId && !firstSlot.has(s.circuitId)) firstSlot.set(s.circuitId, s.n);
  const circuits = [...l.circuits].sort((a, b) => (firstSlot.get(a.id) ?? 999) - (firstSlot.get(b.id) ?? 999));

  const rowH = 52, top = 74, left = 20, busX = 70, startX = busX + 330, step = 36;
  const widest = Math.min(maxPer, Math.max(1, ...circuits.map((c) => c.deviceIds.length)));
  const W = Math.max(760, startX + widest * step + 60);
  const legendH = 70;
  const H = top + circuits.length * rowH + 20 + legendH;
  const out: string[] = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Arial, Helvetica, sans-serif">`);
  out.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="#ffffff"/>`);
  out.push(`<text x="${left}" y="24" font-size="16" font-weight="bold" fill="#111">${esc(o.title ?? "Circuiting schematic")}</text>`);
  out.push(`<text x="${left}" y="42" font-size="11" fill="#555">${circuits.length} circuits · ${sched.used} of ${sched.spaces} spaces · Leg A ${sched.legA.toLocaleString()} VA, Leg B ${sched.legB.toLocaleString()} VA</text>`);
  // Panel bus
  const busTop = top - 6, busBot = top + circuits.length * rowH - 14;
  out.push(`<rect x="${left}" y="${busTop}" width="${busX - left}" height="${Math.max(20, busBot - busTop)}" fill="#f1f5f9" stroke="#334155" stroke-width="1.5"/>`);
  out.push(`<text x="${(left + busX) / 2}" y="${busTop - 4}" font-size="10" text-anchor="middle" fill="#334155">PANEL</text>`);

  circuits.forEach((c, i) => {
    const y = top + i * rowH + 12;
    const slots = sched.slots.filter((s) => s.circuitId === c.id).map((s) => s.n);
    const legs = [...new Set(sched.slots.filter((s) => s.circuitId === c.id).map((s) => s.leg))].join("+");
    const va = sched.slots.filter((s) => s.circuitId === c.id).reduce((s, x) => s + x.va, 0);
    out.push(`<g>`);
    out.push(`<line x1="${busX}" y1="${y}" x2="${busX + 14}" y2="${y}" stroke="#334155" stroke-width="1.5"/>`);
    // breaker
    out.push(`<rect x="${busX + 14}" y="${y - 9}" width="22" height="18" rx="3" fill="#fff" stroke="#111" stroke-width="1.2"/>`);
    out.push(`<text x="${busX + 25}" y="${y + 4}" font-size="9" text-anchor="middle" fill="#111">${c.amps}</text>`);
    out.push(`<text x="${left + 4}" y="${y + 4}" font-size="9" fill="#334155">${esc(slots.join(","))}${legs ? ` ${legs}` : ""}</text>`);
    out.push(`<text x="${busX + 42}" y="${y - 4}" font-size="11" font-weight="bold" fill="#111">${esc(cut(c.name, 40))}</text>`);
    out.push(`<text x="${busX + 42}" y="${y + 10}" font-size="9" fill="#555">${esc(`${c.poles}P ${c.volts}V ${c.protection !== "Standard" ? c.protection + " · " : ""}${c.wire}${c.lengthFt ? ` · ${Math.round(c.lengthFt)} ft` : ""}${va ? ` · ${va.toLocaleString()} VA` : ""}`)}</text>`);
    const ids = c.deviceIds.filter((d) => devs.has(d));
    const shown = ids.slice(0, maxPer);
    if (shown.length) out.push(`<line x1="${busX + 36}" y1="${y}" x2="${startX + (shown.length - 1) * step}" y2="${y}" stroke="#111" stroke-width="1"/>`);
    let lastRoom = "", lastLabelX = -1e9, below = false;
    shown.forEach((id, k) => {
      const d = devs.get(id) as Device; const x = startX + k * step;
      if (d.roomId !== lastRoom) {
        lastRoom = d.roomId;
        out.push(`<line x1="${x - step / 2}" y1="${y - 20}" x2="${x - step / 2}" y2="${y + 18}" stroke="#cbd5e1" stroke-dasharray="2,2"/>`);
        below = x - lastLabelX < 84 ? !below : false; lastLabelX = x;
        out.push(`<text x="${x - 12}" y="${below ? y + 22 : y - 14}" font-size="9" fill="#2563eb">${esc(cut(roomName.get(d.roomId) ?? "", 14))}</text>`);
      }
      const s = SYM[d.kind]; const r = 10;
      if (s.shape === "circle") out.push(`<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" stroke="#111"/>`);
      else if (s.shape === "square") out.push(`<rect x="${x - r}" y="${y - r}" width="${2 * r}" height="${2 * r}" fill="#fff" stroke="#111"/>`);
      else out.push(`<polygon points="${[0, 60, 120, 180, 240, 300].map((a) => `${(x + r * Math.cos((a * Math.PI) / 180)).toFixed(1)},${(y + r * Math.sin((a * Math.PI) / 180)).toFixed(1)}`).join(" ")}" fill="#fff" stroke="#111"/>`);
      out.push(`<text x="${x}" y="${y + 3}" font-size="${s.code.length > 2 ? 7 : 8}" text-anchor="middle" fill="#111">${s.code}</text>`);
      if (d.label && c.kind === "dedicated") out.push(`<text x="${x + 14}" y="${y + 4}" font-size="10" fill="#111">${esc(d.label)}</text>`);
    });
    if (ids.length > shown.length) out.push(`<text x="${startX + shown.length * step - 8}" y="${y + 4}" font-size="10" fill="#555">+${ids.length - shown.length} more</text>`);
    if (!ids.length) out.push(`<text x="${startX}" y="${y + 4}" font-size="10" fill="#94a3b8">No devices</text>`);
    out.push(`</g>`);
  });

  // Legend
  const ly = top + circuits.length * rowH + 20;
  out.push(`<text x="${left}" y="${ly}" font-size="11" font-weight="bold" fill="#111">Legend</text>`);
  const kinds = [...new Set(l.devices.map((d) => d.kind))].filter((k) => k !== "panel");
  const names: Partial<Record<DeviceKind, string>> = {
    receptacle: "Receptacle", "receptacle-gfci": "GFCI receptacle", "receptacle-240": "240 V receptacle", "receptacle-weatherproof": "Weatherproof GFCI",
    "receptacle-dedicated": "Dedicated outlet", switch: "Switch", "switch-3way": "3-way switch", "switch-dimmer": "Dimmer", light: "Light", "light-recessed": "Recessed light",
    "light-exterior": "Exterior light", "fan-exhaust": "Exhaust fan", "fan-ceiling": "Ceiling fan", smoke: "Smoke alarm", "smoke-co": "Smoke/CO alarm", co: "CO alarm",
    disconnect: "Disconnect", junction: "Junction box",
  };
  kinds.forEach((k, i) => {
    const col = i % 6, row = Math.floor(i / 6), x = left + col * 125, y = ly + 18 + row * 22;
    out.push(`<text x="${x}" y="${y}" font-size="10" fill="#111"><tspan font-weight="bold">${SYM[k].code}</tspan> ${esc(names[k] ?? k)}</text>`);
  });
  out.push(`</svg>`);
  return out.join("\n");
}
