import type { Pt } from "./measure";

export type Run = { panel: string; circuit: number | null; pts: Pt[]; length: number; devices: number; homeRun: boolean };

const dist = (a: Pt, b: Pt) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

/** Walks from the start through every device, always to the nearest one left. */
export function chain(start: Pt, devices: Pt[]): Pt[] {
  const left = [...devices], out: Pt[] = [];
  let cur = start;
  while (left.length) {
    let bi = 0;
    for (let i = 1; i < left.length; i++) if (dist(cur, left[i]!) < dist(cur, left[bi]!)) bi = i;
    cur = left.splice(bi, 1)[0]!; out.push(cur);
  }
  return out;
}

/** Right-angle path between two points, bending at whichever corner stays closer to the straight line's middle. */
function elbow(a: Pt, b: Pt, horizFirst: boolean): Pt[] {
  if (Math.abs(a.x - b.x) < 0.5 || Math.abs(a.y - b.y) < 0.5) return [b];
  return horizFirst ? [{ x: b.x, y: a.y }, b] : [{ x: a.x, y: b.y }, b];
}

/**
 * One proposed run per panel circuit: from the panel through every device on that circuit, in right angles (the way conduit is run).
 * Circuits are strings of devices from the nearest to the farthest; a home run goes back to the panel.
 */
export function proposeRuns(groups: { panel: string; circuit: number | null; devices: Pt[] }[], panels: Map<string, Pt[]>): { runs: Run[]; noPanel: string[] } {
  const runs: Run[] = [], noPanel: string[] = [];
  for (const g of groups) {
    if (!g.devices.length) continue;
    const spots = panels.get(g.panel.toUpperCase());
    if (!spots?.length) { if (!noPanel.includes(g.panel)) noPanel.push(g.panel); continue; }
    // The panel drawn closest to this circuit's devices is the one it homes to.
    const cx = g.devices.reduce((s, d) => s + d.x, 0) / g.devices.length, cy = g.devices.reduce((s, d) => s + d.y, 0) / g.devices.length;
    const p = [...spots].sort((a, b) => dist(a, { x: cx, y: cy }) - dist(b, { x: cx, y: cy }))[0]!;
    const order = chain(p, g.devices);
    const pts: Pt[] = [p];
    let horiz = true;
    for (const d of order) { pts.push(...elbow(pts[pts.length - 1]!, d, horiz)); horiz = !horiz; }
    let length = 0;
    for (let i = 1; i < pts.length; i++) length += Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y);
    runs.push({ panel: g.panel, circuit: g.circuit, pts, length, devices: g.devices.length, homeRun: true });
  }
  return { runs, noPanel };
}
