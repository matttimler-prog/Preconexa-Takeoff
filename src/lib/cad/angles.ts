import type { Pt } from "./model";
/** Which way lines may go: "any", "straight" (level and plumb), or a set of angles. */
export type AngleMode = "any" | "straight" | "45" | "30" | "22.5" | "15" | "own";
export type AngleSettings = { draw: AngleMode; shift: Exclude<AngleMode, "any">; own: string };
export const ANGLES: AngleSettings = { draw: "any", shift: "15", own: "10, 22.5, 30, 45, 60, 90" };
export const MODES: { v: AngleMode; label: string }[] = [
  { v: "any", label: "Any angle" }, { v: "straight", label: "Straight only, level and plumb" }, { v: "45", label: "Every 45°" }, { v: "30", label: "Every 30°" }, { v: "22.5", label: "Every 22.5°" }, { v: "15", label: "Every 15°" }, { v: "own", label: "My own angles" }];
/** "10, 22.5, 90" as numbers from 0 to 90. Anything that isn't an angle is left out. */
export const readOwn = (s: string): number[] => [...new Set(s.split(/[\s,;°]+/).filter(Boolean).map(Number).filter((n) => Number.isFinite(n) && n >= 0 && n <= 90))].sort((a, b) => a - b);
/** The allowed directions, 0 to 360. Your own angles count up or down from level, to the left and the right. Level and plumb always work. */
export function directions(mode: AngleMode, own: string): number[] | null {
  if (mode === "any") return null; if (mode !== "own") { const by = mode === "straight" ? 90 : Number(mode); return Array.from({ length: Math.round(360 / by) }, (_, i) => i * by); }
  return [...new Set([0, 90, ...readOwn(own)].flatMap((a) => [a, 180 - a, 180 + a, (360 - a) % 360]))].sort((a, b) => a - b);
}
/** The closest allowed direction from `from` toward `to`, and the point on it nearest `to`. */
export function lockAngle(from: Pt, to: Pt, dirs: number[]): { p: Pt; deg: number } {
  const x = to.x - from.x, y = to.y - from.y, now = (Math.atan2(y, x) * 180) / Math.PI; let best = 0, off = Infinity;
  for (const a of dirs) { const o = Math.abs(((((now - a) % 360) + 540) % 360) - 180); if (o < off - 1e-9) { off = o; best = a; } }
  const c = best % 180 === 90 ? 0 : Math.cos((best * Math.PI) / 180), s = best % 180 === 0 ? 0 : Math.sin((best * Math.PI) / 180), d = Math.max(0, x * c + y * s);
  return { p: { x: from.x + c * d, y: from.y + s * d }, deg: best };
}
/** Shift on a rectangle makes it square, toward the cursor. */
export const square = (a: Pt, b: Pt): Pt => { const s = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)); return { x: a.x + (b.x < a.x ? -s : s), y: a.y + (b.y < a.y ? -s : s) }; };
const KEY = "pcx.cad-angles";
export function loadAngles(): AngleSettings { try { const o = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<AngleSettings> | null, ok = (v: unknown) => MODES.some((m) => m.v === v); return o ? { draw: ok(o.draw) ? o.draw! : ANGLES.draw, shift: ok(o.shift) && (o.shift as string) !== "any" ? o.shift! : ANGLES.shift, own: typeof o.own === "string" ? o.own.slice(0, 200) : ANGLES.own } : ANGLES; } catch { return ANGLES; } }
export function saveAngles(a: AngleSettings) { try { localStorage.setItem(KEY, JSON.stringify(a)); } catch { /* not kept, still works now */ } }
