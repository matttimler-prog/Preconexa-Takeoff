import type { Pt } from "./measure";
import { polyCircles, type Geo } from "./legendvec";
import { boxedAt, segsNear } from "./rasterlegend";
import type { TBox } from "./textboxes";

/**
 * Rings crossed by an X (⊗): two bars through the centre, square to each other and turned 45° to the sheet, each ending at the ring.
 * On a lighting plan that is the usual exit sign when the sign carries no fixture tag.
 * A ring with letters inside, a plus (⊕) or more lines across it is left out.
 */
export function xRings(geo: Geo, texts: TBox[] = [], opt: { minR?: number; maxR?: number } = {}): (Pt & { r: number })[] {
  const minR = opt.minR ?? 2.5, maxR = opt.maxR ?? 16;
  const near = segsNear(geo.segs), out: (Pt & { r: number })[] = [];
  const rings = [...geo.circles, ...polyCircles(geo.segs)].filter((c) => c.r >= minR && c.r <= maxR);
  for (const c of rings) {
    if (out.some((o) => Math.hypot(o.x - c.x, o.y - c.y) < Math.max(o.r, c.r))) continue;
    if (texts.some((t) => Math.hypot(t.x + t.w / 2 - c.x, t.y + t.h / 2 - c.y) < 0.9 * c.r && /\w/.test(t.str))) continue;
    // a sample drawn beside a line of note or legend text is the key, not a sign on the plan
    if (texts.some((t) => t.str.trim().length >= 20 && t.x > c.x + 0.5 * c.r && t.x < c.x + 10 * c.r && Math.abs(t.y + t.h / 2 - c.y) < Math.max(c.r, t.h))) continue;
    const at = (x: number, y: number) => Math.abs(Math.hypot(x - c.x, y - c.y) - c.r) < 0.2 * c.r;
    const angs: number[] = []; let other = 0;
    for (const s of near(c.x, c.y, c.r)) {
      const dx = s[2] - s[0], dy = s[3] - s[1], L = Math.hypot(dx, dy); if (L < 0.4 * c.r) continue;
      const ux = dx / L, uy = dy / L, t = (c.x - s[0]) * ux + (c.y - s[1]) * uy, h = Math.hypot(s[0] + ux * t - c.x, s[1] + uy * t - c.y);
      if (h >= 0.9 * c.r) continue; // the ring's own sides and lines passing by
      const half = Math.sqrt(Math.max(0, c.r * c.r - h * h)), inside = Math.min(L, t + half) - Math.max(0, t - half);
      if (inside < 0.6 * c.r) continue;
      if (h < 0.15 * c.r && inside > 1.6 * c.r && at(s[0], s[1]) && at(s[2], s[3])) angs.push((((Math.atan2(dy, dx) * 180) / Math.PI) % 180 + 180) % 180);
      else if (Math.hypot(s[0] - c.x, s[1] - c.y) < 1.1 * c.r || Math.hypot(s[2] - c.x, s[3] - c.y) < 1.1 * c.r) other++; // a wall or wire running on past the ring both ways is behind it
    }
    if (other || angs.length !== 2) continue;
    const diag = (a: number) => Math.abs(a - 45) < 12 || Math.abs(a - 135) < 12;
    if (!angs.every(diag) || Math.abs(Math.abs(angs[0]! - angs[1]!) - 90) > 12) continue;
    if (boxedAt(geo, c, c.r)) continue; // an X in a ring inside a box is a piece of equipment (a fan), not a sign
    out.push({ x: c.x, y: c.y, r: c.r });
  }
  return out;
}

/** Whether a fixture tag already names the exit signs (EX-B1, X1, EXIT), so ⊗ symbols beside them are not counted twice. */
export const isExitTag = (t: string) => /^(EX|X\d|EXIT|EXT)/i.test(t.trim());
