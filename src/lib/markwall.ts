import type { Pt } from "./measure";
import type { Seg } from "./snapindex";

/** Tool Chest symbols that mount on a wall, told from their drawing: receptacles, switches, wall fixtures, panels, data outlets and the wall boxes. */
export function mountsOnWall(std: string | undefined): boolean {
  if (!std) return false;
  const [base, inner = ""] = std.split("/");
  return (base === "circle" && ["1", "2", "4", "tri"].includes(inner)) || inner === "dollar" || ["wall", "wallpack", "panel", "panelh", "swbd", "tri", "trif", "hornstrobe", "emunit"].includes(base) || (base === "square" && ["diag", "t:F", "t:V", "t:CR"].includes(inner));
}
export const turn = (rot: number | undefined, by: number): number | undefined => { const v = (((Math.round((rot ?? 0) + by) % 360) + 360) % 360); return v || undefined; };

/**
 * The nearest long drawn line (a wall, not a door swing or a symbol's stroke) within `rad`. The marker lands on the side the cursor is on, `off` away
 * from the line, turned so its tail points at the wall. All in page units.
 */
export function wallPlace(p: Pt, segs: Seg[], minLen: number, rad: number, off: number): { at: Pt; rot: number | undefined } | null {
  let best: { x: number; y: number; d: number; nx: number; ny: number } | null = null;
  for (const [x0, y0, x1, y1] of segs) {
    if (Math.min(x0, x1) - rad > p.x || Math.max(x0, x1) + rad < p.x || Math.min(y0, y1) - rad > p.y || Math.max(y0, y1) + rad < p.y) continue;
    const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy); if (L < minLen) continue;
    const u = ((p.x - x0) * dx + (p.y - y0) * dy) / (L * L); if (u < 0 || u > 1) continue;
    const x = x0 + dx * u, y = y0 + dy * u, d = Math.hypot(p.x - x, p.y - y); if (d > rad || (best && d >= best.d)) continue;
    const s = (p.x - x) * -dy + (p.y - y) * dx >= 0 ? 1 : -1;
    best = { x, y, d, nx: (-dy / L) * s, ny: (dx / L) * s };
  }
  if (!best) return null;
  return { at: { x: best.x + best.nx * off, y: best.y + best.ny * off }, rot: turn((Math.atan2(best.nx, -best.ny) * 180) / Math.PI, 0) };
}
