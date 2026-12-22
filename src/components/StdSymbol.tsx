import type { ReactElement } from "react";

/**
 * Standard electrical plan symbols, drawn (not letters in a circle), centred on 0,0 with `r` as the body radius.
 * A spec is "base/inner/sub":
 *   base   circle, dcircle (dashed), square, rect (wide box), tri, trif (filled triangle), hex, wall (box on a stem), floor (circle in a box),
 *          panel, xf (transformer), gnd (ground), none
 *   inner  x (ceiling outlet X), 1 / 2 / 4 (receptacle blade lines), diag (disconnect slash), dollar (switch), burst (chandelier), t:TEXT, t2:TOP:BOTTOM,
 *          dot, spk (speaker), lens (flood)
 *   sub    small subscript beside the symbol (GFCI, WP, 3, D ...), as the plan standards do
 * Receptacles and switches follow the commercial legend already used by the Residential layout: a circle with blade lines and a tail below, and a "$" with a subscript.
 */
export function StdSymbol({ spec, r, color, sw }: { spec: string; r: number; color: string; sw: number }): ReactElement {
  const [base = "circle", inner = "", sub = ""] = spec.split("/");
  const f = "#fff", st = { stroke: color, strokeWidth: sw, fill: f, vectorEffect: "non-scaling-stroke" as const };
  const ln = (x1: number, y1: number, x2: number, y2: number, k = 1) => <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth={sw * k} strokeLinecap="round" vectorEffect="non-scaling-stroke" />;
  const tx = (t: string, x: number, y: number, size: number) => <text x={x} y={y} fontSize={size} fontWeight={700} fill={color} textAnchor="middle" dominantBaseline="central" style={{ fontFamily: "Arial, sans-serif", pointerEvents: "none", userSelect: "none" }}>{t}</text>;
  const fit = (t: string) => r * (t.length <= 1 ? 1.15 : t.length === 2 ? 0.85 : t.length === 3 ? 0.62 : 0.5);
  const x = r * 0.7;
  const stems = (n: number) => (n === 1 ? [0] : n === 2 ? [-r * 0.3, r * 0.3] : [-r * 0.6, -r * 0.2, r * 0.2, r * 0.6]).map((dx) => <line key={dx} x1={dx} y1={-r * 0.75} x2={dx} y2={r * 1.7} stroke={color} strokeWidth={sw} strokeLinecap="round" vectorEffect="non-scaling-stroke" />);
  let body: ReactElement;
  switch (base) {
    case "square": body = <rect x={-r} y={-r} width={r * 2} height={r * 2} {...st} />; break;
    case "rect": body = <rect x={-r * 1.25} y={-r * 0.7} width={r * 2.5} height={r * 1.4} {...st} />; break;
    case "tri": body = <polygon points={`0,${-r * 1.05} ${r * 1.05},${r * 0.85} ${-r * 1.05},${r * 0.85}`} {...st} strokeLinejoin="round" />; break;
    case "trif": body = <polygon points={`0,${-r * 1.05} ${r * 1.05},${r * 0.85} ${-r * 1.05},${r * 0.85}`} {...st} fill={color} strokeLinejoin="round" />; break;
    case "hex": body = <polygon points={[0, 1, 2, 3, 4, 5].map((i) => `${Math.cos((i * Math.PI) / 3) * r * 1.1},${Math.sin((i * Math.PI) / 3) * r * 1.1}`).join(" ")} {...st} />; break;
    case "dcircle": body = <circle r={r} {...st} strokeDasharray={`${r * 0.4} ${r * 0.3}`} />; break;
    case "wall": body = <g><rect x={-r * 1.1} y={-r * 1.1} width={r * 2.2} height={r * 1.15} {...st} />{ln(0, 0.05 * r, 0, r * 0.75)}{ln(-r * 0.75, r * 0.75, r * 0.75, r * 0.75, 1.6)}</g>; break;
    case "floor": body = <g><rect x={-r * 1.1} y={-r * 1.1} width={r * 2.2} height={r * 2.2} {...st} /><circle r={r * 0.62} {...st} />{ln(-r * 0.2, -r * 0.45, -r * 0.2, r * 0.45)}{ln(r * 0.2, -r * 0.45, r * 0.2, r * 0.45)}</g>; break;
    case "panel": body = <g><rect x={-r * 0.8} y={-r * 1.2} width={r * 1.6} height={r * 2.4} fill={color} stroke={color} strokeWidth={sw} vectorEffect="non-scaling-stroke" /><line x1={0} y1={-r * 1.2} x2={0} y2={r * 1.2} stroke="#fff" strokeWidth={sw} vectorEffect="non-scaling-stroke" /></g>; break;
    case "xf": body = <g><circle cx={-r * 0.55} r={r * 0.85} {...st} /><circle cx={r * 0.55} r={r * 0.85} {...st} /></g>; break;
    case "gnd": body = <g>{ln(0, -r, 0, 0)}{ln(-r * 0.9, 0, r * 0.9, 0)}{ln(-r * 0.6, r * 0.4, r * 0.6, r * 0.4)}{ln(-r * 0.3, r * 0.8, r * 0.3, r * 0.8)}</g>; break;
    case "none": body = <g />; break;
    default: body = <circle r={r} {...st} />;
  }
  let mark: ReactElement | null = null;
  if (inner === "x") mark = <g>{ln(-x, -x, x, x)}{ln(-x, x, x, -x)}</g>;
  else if (inner === "1" || inner === "2" || inner === "4") mark = <g>{stems(Number(inner))}</g>;
  else if (inner === "diag") mark = ln(-r * 0.7, r * 0.7, r * 0.7, -r * 0.7);
  else if (inner === "dollar") mark = <text x={-r * 0.15} y={0} fontSize={r * 2.1} fill={color} textAnchor="middle" dominantBaseline="central" style={{ fontFamily: "Arial, sans-serif", pointerEvents: "none" }}>$</text>;
  else if (inner === "burst") mark = <g>{[0, 45, 90, 135].map((a) => <line key={a} x1={-r * 0.85} y1={0} x2={r * 0.85} y2={0} stroke={color} strokeWidth={sw} transform={`rotate(${a})`} vectorEffect="non-scaling-stroke" />)}</g>;
  else if (inner === "dot") mark = <circle r={r * 0.35} fill={color} />;
  else if (inner === "lens") mark = <g><circle r={r * 0.4} fill="none" stroke={color} strokeWidth={sw} vectorEffect="non-scaling-stroke" />{ln(-x, -x, x, x)}{ln(-x, x, x, -x)}</g>;
  else if (inner === "spk") mark = <g><polygon points={`${-r * 0.7},${-r * 0.25} ${-r * 0.2},${-r * 0.25} ${r * 0.3},${-r * 0.7} ${r * 0.3},${r * 0.7} ${-r * 0.2},${r * 0.25} ${-r * 0.7},${r * 0.25}`} fill={color} /></g>;
  else if (inner.startsWith("t2:")) { const [, a, b] = inner.split(":"); mark = <g>{tx(a, 0, -r * 0.3, r * 0.6)}{tx(b, 0, r * 0.4, r * 0.6)}</g>; }
  else if (inner.startsWith("t:")) { const t = inner.slice(2); mark = tx(t, 0, 0, fit(t) * (base === "rect" ? 0.95 : 1)); }
  const wide = base === "rect" ? r * 1.25 : base === "xf" ? r * 1.4 : r * 1.1;
  const tail = inner === "1" || inner === "2" || inner === "4";
  return (
    <g>
      {body}{mark}
      {sub && tx(sub, wide + (sub.length * r * 0.4) + r * 0.25, tail ? -r * 0.1 : r * 0.1, r * (sub.length > 3 ? 0.72 : sub.length > 1 ? 0.82 : 0.95))}
    </g>
  );
}

/** Rough half-width of the whole symbol incl. its subscript, in units of r — used to centre and size icons. */
export const stdExtent = (spec: string, r: number): number => {
  const [base = "circle", , sub = ""] = spec.split("/");
  const wide = base === "rect" ? 1.25 : base === "xf" ? 1.4 : 1.1;
  return r * (wide + (sub ? sub.length * 0.4 + 0.25 + sub.length * 0.4 : 0));
};
