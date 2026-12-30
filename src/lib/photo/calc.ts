/**
 * Footcandles in a room, point by point: direct light from each fixture's own photometric file, plus light bounced off the ceiling, walls and floor.
 * Lengths in feet. The bounce treats the room as a box with even surfaces, which is the usual method for general lighting.
 */
import type { Pt } from "../measure";
import { area, pointInPoly } from "../resi/geom";
import { candela, lumensOf, type Ies } from "./ies";
import type { CRoomType } from "../comm/names";

export type Fix = { at: Pt; /** degrees; 0 runs the long side left to right */ rot: number; ies: Ies; /** bottom of the fixture above the floor */ z: number; llf: number; em?: boolean };
export type RoomIn = { poly: Pt[]; ceiling: number; plane: number; rc: number; rw: number; rf: number };
export type Grid = { pts: { x: number; y: number; fc: number }[]; step: number; avg: number; min: number; max: number; bounce: number };
const RAD = Math.PI / 180;
const cross = (a: Pt, b: Pt, c: Pt) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x), bent = (P: Pt[]) => { let s = 0; for (let i = 0; i < P.length; i++) { const c = cross(P[i]!, P[(i + 1) % P.length]!, P[(i + 2) % P.length]!); if (Math.abs(c) < 1e-6) continue; if (s && Math.sign(c) !== s) return true; s = Math.sign(c); } return false; };
/** A wall between a light and a point blocks it. Only rooms with inside corners need the check. */
const sees = (P: Pt[], a: Pt, b: Pt) => { for (let i = 0; i < P.length; i++) { const c = P[i]!, d = P[(i + 1) % P.length]!, u = cross(a, b, c), v = cross(a, b, d), s = cross(c, d, a), t = cross(c, d, b); if (((u > 1e-9 && v < -1e-9) || (u < -1e-9 && v > 1e-9)) && ((s > 1e-9 && t < -1e-9) || (s < -1e-9 && t > 1e-9))) return false; } return true; };

/** Direct footcandles on a level surface at height `h`. A fixture close to the point is split into small pieces, so a 2x4 isn't treated as a dot. */
export function direct(fx: Fix[], x: number, y: number, h: number, wall: Pt[] | null): number {
  let e = 0; for (const f of fx) {
    const dz = f.z - h; if (dz <= 0.02) continue; const r = Math.hypot(x - f.at.x, y - f.at.y, dz), n = (s: number) => Math.min(8, Math.max(1, Math.ceil((s * 5) / r))), nl = n(f.ies.l), nw = n(f.ies.w), c = Math.cos(f.rot * RAD), s = Math.sin(f.rot * RAD); if (wall && !sees(wall, f.at, { x, y })) continue;
    for (let i = 0; i < nl; i++) for (let j = 0; j < nw; j++) { const u = f.ies.l * ((i + 0.5) / nl - 0.5), v = f.ies.w * ((j + 0.5) / nw - 0.5), dx = x - (f.at.x + u * c - v * s), dy = y - (f.at.y + u * s + v * c), d2 = dx * dx + dy * dy + dz * dz, d = Math.sqrt(d2), cos = dz / d; e += (candela(f.ies, Math.acos(cos) / RAD, Math.atan2(-dx * s + dy * c, dx * c + dy * s) / RAD) * cos * f.llf) / d2 / (nl * nw); }
  } return e;
}
/** Share of light leaving one flat surface that lands on the matching one across the room. */
export function facing(a: number, b: number, c: number): number { const X = a / c, Y = b / c, x = 1 + X * X, y = 1 + Y * Y; return Math.max(0, Math.min(1, (2 / (Math.PI * X * Y)) * (Math.log(Math.sqrt((x * y) / (x + Y * Y))) + X * Math.sqrt(y) * Math.atan(X / Math.sqrt(y)) + Y * Math.sqrt(x) * Math.atan(Y / Math.sqrt(x)) - X * Math.atan(X) - Y * Math.atan(Y)))); }
const spots = (P: Pt[], most: number, step0: number) => { const X = P.map((p) => p.x), Y = P.map((p) => p.y), x0 = Math.min(...X), y0 = Math.min(...Y), w = Math.max(...X) - x0, h = Math.max(...Y) - y0; let step = step0; while ((w / step) * (h / step) > most) step *= 1.25; const nx = Math.max(1, Math.round(w / step)), ny = Math.max(1, Math.round(h / step)), out: Pt[] = []; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const p = { x: x0 + (w * (i + 0.5)) / nx, y: y0 + (h * (j + 0.5)) / ny }; if (pointInPoly(p, P)) out.push(p); } return { out, step }; };

export function light(room: RoomIn, fx: Fix[], o: { step?: number; bounce?: boolean; most?: number } = {}): Grid {
  const P = room.poly, A = Math.abs(area(P)), wall = bent(P) ? P : null, { out, step } = spots(P, o.most ?? 1600, o.step ?? 2); let bounce = 0;
  if (o.bounce !== false && fx.length && A > 1) {
    const per = P.reduce((s, p, i) => { const q = P[(i + 1) % P.length]!; return s + Math.hypot(q.x - p.x, q.y - p.y); }, 0), H = room.ceiling, disc = Math.max(0, (per * per) / 16 - A), a = per / 4 + Math.sqrt(disc), b = A / a, F = facing(a, b, H), Aw = per * H;
    const fl = spots(P, 400, 2).out, total = fx.reduce((s, f) => s + f.ies.lumens * f.llf, 0), up = fx.reduce((s, f) => s + lumensOf(f.ies, 90, 180) * f.llf, 0), toFloor = Math.min(total - up, (fl.reduce((s, p) => s + direct(fx, p.x, p.y, 0, wall), 0) / Math.max(1, fl.length)) * A), gap = fx.reduce((s, f) => s + Math.max(0, H - f.z), 0) / fx.length, toCeil = up * (gap < 0.5 ? 1 : facing(a, b, gap)), toWall = Math.max(0, total - toFloor - toCeil);
    // three surfaces trade light until it settles
    const Fw = (A * (1 - F)) / Aw, Fww = 1 - 2 * Fw; let mf = 0, mc = 0, mw = 0; for (let k = 0; k < 200; k++) { const ef = toFloor / A + mc * F + mw * (1 - F), ec = toCeil / A + mf * F + mw * (1 - F), ew = toWall / Aw + (mf + mc) * Fw + mw * Fww; mf = ef * room.rf; mc = ec * room.rc; mw = ew * room.rw; }
    const Fp = facing(a, b, Math.max(0.5, H - room.plane)); bounce = mc * Fp + mw * (1 - Fp);
  }
  const pts = out.map((p) => ({ x: p.x, y: p.y, fc: direct(fx, p.x, p.y, room.plane, wall) + bounce })), v = pts.map((p) => p.fc); return { pts, step, avg: v.length ? v.reduce((s, x) => s + x, 0) / v.length : 0, min: v.length ? Math.min(...v) : 0, max: v.length ? Math.max(...v) : 0, bounce };
}
/** Common design levels in footcandles, the height they are measured at, and the 2021 IECC lighting power (W per sq ft). Every one can be changed. */
export const GOAL: Record<CRoomType, { fc: number; plane: number; lpd: number }> = {
  office: { fc: 40, plane: 2.5, lpd: 0.74 }, openoffice: { fc: 40, plane: 2.5, lpd: 0.61 }, conference: { fc: 30, plane: 2.5, lpd: 0.97 }, corridor: { fc: 10, plane: 0, lpd: 0.41 }, lobby: { fc: 15, plane: 0, lpd: 0.84 }, vestibule: { fc: 10, plane: 0, lpd: 0.84 }, restroom: { fc: 15, plane: 0, lpd: 0.63 }, breakroom: { fc: 20, plane: 2.5, lpd: 0.59 }, storage: { fc: 10, plane: 0, lpd: 0.38 }, janitor: { fc: 10, plane: 0, lpd: 0.38 },
  electrical: { fc: 30, plane: 2.5, lpd: 0.43 }, mechanical: { fc: 20, plane: 2.5, lpd: 0.43 }, itroom: { fc: 40, plane: 2.5, lpd: 0.94 }, stair: { fc: 10, plane: 0, lpd: 0.49 }, elevator: { fc: 5, plane: 0, lpd: 0.65 }, retail: { fc: 40, plane: 2.5, lpd: 1.05 }, warehouse: { fc: 20, plane: 2.5, lpd: 0.33 }, shop: { fc: 50, plane: 2.5, lpd: 1.26 }, classroom: { fc: 40, plane: 2.5, lpd: 0.71 }, exam: { fc: 50, plane: 2.5, lpd: 1.4 }, kitchen: { fc: 50, plane: 3, lpd: 1.09 }, dining: { fc: 20, plane: 2.5, lpd: 0.6 }, process: { fc: 30, plane: 2.5, lpd: 0.86 }, exterior: { fc: 1, plane: 0, lpd: 0 }, other: { fc: 30, plane: 2.5, lpd: 0.6 },
};
/** Path of egress on emergency power: 1 fc on average, 0.1 at the lowest point, and no more than 40 to 1. Bounced light is left out, so the answer leans safe. */
export function egress(room: RoomIn, fx: Fix[]): { ok: boolean; avg: number; min: number; ratio: number; grid: Grid; why: string[] } { const grid = light({ ...room, plane: 0 }, fx.filter((f) => f.em), { bounce: false, step: 2 }), ratio = grid.min > 0 ? grid.max / grid.min : Infinity, why: string[] = []; if (grid.avg < 1) why.push(`averages ${grid.avg.toFixed(2)} fc, needs 1.0`); if (grid.min < 0.1) why.push(`drops to ${grid.min.toFixed(2)} fc, needs 0.1`); if (ratio > 40) why.push(Number.isFinite(ratio) ? `is ${Math.round(ratio)} to 1 from bright to dark, over 40 to 1` : "has dark spots"); return { ok: !why.length, avg: grid.avg, min: grid.min, ratio, grid, why }; }
/** How many fixtures reach the goal, in the most even rows that fit. */
export function layoutFor(room: RoomIn, ies: Ies, z: number, llf: number, goal: number, rot = 0): { at: Pt; rot: number }[] {
  const P = room.poly, X = P.map((p) => p.x), Y = P.map((p) => p.y), x0 = Math.min(...X), y0 = Math.min(...Y), w = Math.max(...X) - x0, h = Math.max(...Y) - y0, make = (c: number, r: number) => Array.from({ length: c * r }, (_, i) => ({ at: { x: x0 + (w * ((i % c) + 0.5)) / c, y: y0 + (h * (Math.floor(i / c) + 0.5)) / r }, rot })).filter((q) => pointInPoly(q.at, P));
  const opts: [number, number][] = []; for (let c = 1; c <= 30; c++) for (let r = 1; r <= 30; r++) if (c * r <= 300) { const a = w / c, b = h / r; if (Math.max(a, b) / Math.min(a, b) < 2.6 || c * r <= 2) opts.push([c, r]); }
  opts.sort((p, q) => p[0] * p[1] - q[0] * q[1] || Math.abs(w / p[0] - h / p[1]) - Math.abs(w / q[0] - h / q[1])); const lm = ies.lumens * llf, need = (goal * Math.abs(area(P))) / Math.max(1, lm); let best: { at: Pt; rot: number }[] = [];
  let tries = 0; for (const [c, r] of opts) { const l = make(c, r); if (!l.length || l.length < need * 0.9) continue; best = l; if (++tries > 40 || light(room, l.map((q) => ({ ...q, ies, z, llf })), { step: 3, most: 200 }).avg >= goal) return l; } return best;
}
