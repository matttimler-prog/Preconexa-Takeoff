import type { ReactElement } from "react";
import type { DeviceKind } from "../lib/resi/types";

/**
 * Standard residential electrical plan symbols (ANSI/IEEE 315 style), drawn centered on 0,0 with `r` as the symbol's radius.
 * Small abbreviations that the standard itself uses (GFI, WP, SD, CO, S3) are kept; the old letter-in-a-circle stand-ins are gone.
 */
export const SYMBOL_COLOR: Record<DeviceKind, string> = {
  receptacle: "#2563eb", "receptacle-gfci": "#2563eb", "receptacle-240": "#7c3aed", "receptacle-weatherproof": "#2563eb", "receptacle-dedicated": "#7c3aed",
  switch: "#16a34a", "switch-3way": "#16a34a", "switch-dimmer": "#16a34a",
  light: "#d97706", "light-recessed": "#d97706", "light-exterior": "#d97706", "fan-exhaust": "#d97706", "fan-ceiling": "#d97706",
  smoke: "#e11d48", "smoke-co": "#e11d48", co: "#e11d48", panel: "#0891b2", disconnect: "#7c3aed", junction: "#64748b",
  data: "#64748b", tv: "#64748b", thermostat: "#64748b", doorbell: "#64748b",
};

export function ElecSymbol({ kind, r, w, ring, dash }: { kind: DeviceKind; r: number; w: number; ring?: string; dash?: boolean }): ReactElement {
  const col = ring ?? SYMBOL_COLOR[kind], sw = w, f = "#fff", d = dash ? `${r * 0.35} ${r * 0.28}` : undefined;
  const base = { stroke: col, strokeWidth: sw, fill: f, strokeDasharray: d } as const;
  const line = (x1: number, y1: number, x2: number, y2: number, k = 1) => <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={col} strokeWidth={sw * k} strokeLinecap="round" />;
  const tag = (t: string, dx: number, dy: number, size = 0.75) => <text x={dx} y={dy} fontSize={r * size} fontWeight={700} fill={col} textAnchor="middle" dominantBaseline="middle" style={{ fontFamily: "Arial, sans-serif" }}>{t}</text>;
  const x = r * 0.7;
  switch (kind) {
    case "receptacle": // duplex: a circle with the blades through it
      return <g><circle r={r} {...base} />{line(-r * 1.25, 0, r * 1.25, 0)}</g>;
    case "receptacle-gfci":
      return <g><circle r={r} {...base} />{line(-r * 1.25, 0, r * 1.25, 0)}{tag("GFI", r * 2.1, -r * 0.1, 0.8)}</g>;
    case "receptacle-weatherproof":
      return <g><circle r={r} {...base} />{line(-r * 1.25, 0, r * 1.25, 0)}{tag("WP", r * 2.0, -r * 0.1, 0.8)}</g>;
    case "receptacle-240": // a 240 V outlet: circle with a triangle-ish blade set and the voltage
      return <g><circle r={r} {...base} />{line(-r * 1.25, 0, r * 1.25, 0)}{line(0, -r * 0.85, 0, r * 0.85)}{tag("240", r * 2.1, -r * 0.1, 0.75)}</g>;
    case "receptacle-dedicated": // single receptacle: a filled-half circle
      return <g><circle r={r} {...base} /><path d={`M ${-r} 0 A ${r} ${r} 0 0 1 ${r} 0 Z`} fill={col} stroke={col} strokeWidth={sw} />{line(-r * 1.25, 0, r * 1.25, 0)}</g>;
    case "switch": return <g>{tag("S", 0, 0, 1.6)}</g>;
    case "switch-3way": return <g>{tag("S", 0, 0, 1.6)}{tag("3", r * 0.95, r * 0.55, 0.8)}</g>;
    case "switch-dimmer": return <g>{tag("S", 0, 0, 1.6)}{tag("D", r * 0.95, r * 0.55, 0.8)}</g>;
    case "light": // ceiling outlet: a circle with an X
      return <g><circle r={r} {...base} />{line(-x, -x, x, x)}{line(-x, x, x, -x)}</g>;
    case "light-recessed": // recessed fixture: dashed outer circle around the X
      return <g><circle r={r} {...base} strokeDasharray={`${r * 0.4} ${r * 0.3}`} />{line(-x, -x, x, x)}{line(-x, x, x, -x)}<circle r={r * 0.4} stroke={col} strokeWidth={sw} fill="none" /></g>;
    case "light-exterior": // wall-mounted fixture: the X circle with a short bar on the wall side
      return <g><circle r={r} {...base} />{line(-x, -x, x, x)}{line(-x, x, x, -x)}{line(-r * 1.25, -r * 1.25, r * 1.25, -r * 1.25, 1.4)}</g>;
    case "fan-exhaust": // exhaust fan: a square with a circle in it
      return <g><rect x={-r} y={-r} width={r * 2} height={r * 2} {...base} /><circle r={r * 0.62} stroke={col} strokeWidth={sw} fill="none" />{line(-r * 0.62, 0, r * 0.62, 0)}</g>;
    case "fan-ceiling": // ceiling fan: a circle with four blades
      return <g><circle r={r * 0.28} {...base} />{[0, 90, 180, 270].map((a) => <ellipse key={a} cx={0} cy={-r * 0.72} rx={r * 0.28} ry={r * 0.62} transform={`rotate(${a + 20})`} stroke={col} strokeWidth={sw} fill={f} />)}</g>;
    case "smoke": return <g><circle r={r} {...base} />{tag("SD", 0, 0, 0.78)}</g>;
    case "smoke-co": return <g><circle r={r * 1.15} {...base} />{tag("SD", 0, -r * 0.28, 0.6)}{tag("CO", 0, r * 0.4, 0.6)}</g>;
    case "co": return <g><circle r={r} {...base} />{tag("CO", 0, 0, 0.78)}</g>;
    case "panel": return <g><rect x={-r * 0.8} y={-r * 1.2} width={r * 1.6} height={r * 2.4} fill={col} stroke={col} strokeWidth={sw} /><line x1={0} y1={-r * 1.2} x2={0} y2={r * 1.2} stroke="#fff" strokeWidth={sw * 0.8} /></g>;
    case "disconnect": return <g><rect x={-r} y={-r} width={r * 2} height={r * 2} {...base} />{line(-r * 0.7, r * 0.7, r * 0.7, -r * 0.7)}{tag("S", -r * 0.4, -r * 0.35, 0.7)}</g>;
    case "junction": return <g><circle r={r} {...base} />{tag("J", 0, 0, 0.95)}</g>;
    case "data": // data outlet: a triangle
      return <g><polygon points={`0,${-r * 1.05} ${r * 1.05},${r * 0.85} ${-r * 1.05},${r * 0.85}`} fill={col} stroke={col} strokeWidth={sw} strokeLinejoin="round" /></g>;
    case "tv": return <g><rect x={-r * 1.1} y={-r * 0.8} width={r * 2.2} height={r * 1.6} {...base} />{tag("TV", 0, 0, 0.7)}</g>;
    case "thermostat": return <g>{tag("T", 0, 0, 1.5)}</g>;
    case "doorbell": return <g><rect x={-r * 1.1} y={-r * 0.7} width={r * 2.2} height={r * 1.4} {...base} />{tag("CH", 0, 0, 0.65)}</g>;
  }
}

/** The symbol on its own, as a small icon for buttons and lists. */
export function SymbolIcon({ kind, size = 22 }: { kind: DeviceKind; size?: number }): ReactElement {
  return <svg width={size} height={size} viewBox="-12 -12 24 24" style={{ verticalAlign: "middle", overflow: "visible" }}><ElecSymbol kind={kind} r={6} w={1.3} /></svg>;
}
