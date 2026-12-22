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

/** The symbol, turned `rot` degrees clockwise. Lettering stays upright so it can still be read. */
export function ElecSymbol({ kind, r, w, ring, dash, rot }: { kind: DeviceKind; r: number; w: number; ring?: string; dash?: boolean; rot?: number }): ReactElement {
  const inner = <ElecSymbolBody kind={kind} r={r} w={w} ring={ring} dash={dash} rot={rot ?? 0} />;
  return rot ? <g transform={`rotate(${rot})`}>{inner}</g> : inner;
}

function ElecSymbolBody({ kind, r, w, ring, dash, rot }: { kind: DeviceKind; r: number; w: number; ring?: string; dash?: boolean; rot: number }): ReactElement {
  const col = ring ?? SYMBOL_COLOR[kind], sw = w, f = "#fff", d = dash ? `${r * 0.35} ${r * 0.28}` : undefined;
  const base = { stroke: col, strokeWidth: sw, fill: f, strokeDasharray: d } as const;
  const line = (x1: number, y1: number, x2: number, y2: number, k = 1) => <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={col} strokeWidth={sw * k} strokeLinecap="round" />;
  const up = (dx: number, dy: number) => (rot ? `translate(${dx} ${dy}) rotate(${-rot})` : `translate(${dx} ${dy})`);
  const tag = (t: string, dx: number, dy: number, size = 0.75) => <g transform={up(dx, dy)}><text x={0} y={0} fontSize={r * size} fontWeight={700} fill={col} textAnchor="middle" dominantBaseline="middle" style={{ fontFamily: "Arial, sans-serif" }}>{t}</text></g>;
  const x = r * 0.7;
  const stems = (n: 1 | 2) => <><circle r={r} {...base} />{(n === 1 ? [0] : [-r * 0.3, r * 0.3]).map((dx) => <line key={dx} x1={dx} y1={-r * 0.75} x2={dx} y2={r * 1.7} stroke={col} strokeWidth={sw} strokeLinecap="round" />)}</>;
  const dollar = (sub: string) => <g transform={up(0, 0)}><text x={-r * 0.15} y={0} fontSize={r * 2.1} fontWeight={400} fill={col} textAnchor="middle" dominantBaseline="central" style={{ fontFamily: "Arial, sans-serif" }}>$</text>{sub && <text x={r * 0.55} y={r * 0.55} fontSize={r * 0.95} fill={col} textAnchor="start" dominantBaseline="central" style={{ fontFamily: "Arial, sans-serif" }}>{sub}</text>}</g>;
  switch (kind) {
    // receptacles and switches follow the commercial legend: a circle with the blade lines through it and a tail below (one line single, two duplex);
    // a switch is a "$" with its suffix as a subscript
    case "receptacle": return <g>{stems(2)}</g>; // duplex NEMA 5-20R
    case "receptacle-gfci": return <g>{stems(2)}{tag("GFCI", r * 2.5, -r * 0.1, 0.7)}</g>;
    case "receptacle-weatherproof": return <g>{stems(2)}{tag("WP", r * 2.0, -r * 0.1, 0.75)}</g>;
    case "receptacle-240": return <g>{stems(1)}{tag("240", r * 2.1, -r * 0.1, 0.75)}</g>;
    case "receptacle-dedicated": return <g>{stems(1)}</g>; // single NEMA 5-20R
    case "switch": return <g>{dollar("")}</g>;
    case "switch-3way": return <g>{dollar("3")}</g>;
    case "switch-dimmer": return <g>{dollar("D")}</g>;
    case "light": // ceiling outlet: a circle with an X
      return <g><circle r={r} {...base} />{line(-x, -x, x, x)}{line(-x, x, x, -x)}</g>;
    case "light-recessed": // recessed fixture: dashed outer circle around the X
      return <g><circle r={r} {...base} strokeDasharray={`${r * 0.4} ${r * 0.3}`} />{line(-x, -x, x, x)}{line(-x, x, x, -x)}<circle r={r * 0.4} stroke={col} strokeWidth={sw} fill="none" /></g>;
    case "light-exterior": // wall-mounted fixture (sconce, exterior or vanity light): the legend's box on a stem and base bar
      return <g><rect x={-r * 1.1} y={-r * 1.1} width={r * 2.2} height={r * 1.15} {...base} />{line(0, 0.05 * r, 0, r * 0.75)}{line(-r * 0.75, r * 0.75, r * 0.75, r * 0.75, 1.6)}</g>;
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
