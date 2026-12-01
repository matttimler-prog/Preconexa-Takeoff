import type { Pt } from "./measure";

/** Turn angles (degrees, 0 to 180) at each interior vertex of a drawn run. Turns under minDeg are treated as drawing wobble, not bends. */
export function turnAngles(pts: Pt[], minDeg = 20): number[] {
  const out: number[] = [];
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1]!, b = pts[i]!, c = pts[i + 1]!;
    const v1x = b.x - a.x, v1y = b.y - a.y, v2x = c.x - b.x, v2y = c.y - b.y;
    const l1 = Math.hypot(v1x, v1y), l2 = Math.hypot(v2x, v2y);
    if (l1 < 1e-6 || l2 < 1e-6) continue;
    const cos = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (l1 * l2)));
    const deg = (Math.acos(cos) * 180) / Math.PI;
    if (deg >= minDeg) out.push(Math.round(deg));
  }
  return out;
}
/** Snap to the usual conduit bends (45 and 90) when close, otherwise keep the angle. */
export const snapBend = (deg: number) => (Math.abs(deg - 90) <= 12 ? 90 : Math.abs(deg - 45) <= 8 ? 45 : deg);
export const bendDegrees = (pts: Pt[], minDeg = 20) => turnAngles(pts, minDeg).reduce((n, d) => n + snapBend(d), 0);
