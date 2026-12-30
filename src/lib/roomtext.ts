/** Typed rooms to a plan: "Kitchen 12x14, 2 offices 10 x 12, Hall 4x20". Rooms go in rows that share walls, and every size typed is a real size on the plan. */
import { planar } from "./sketch/assemble";
import { emptySketch, uid, type Sketch } from "./sketch/model";

export type SaidRoom = { name: string; w: number; h: number };
const N: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const D = String.raw`(\d+(?:\.\d+)?)\s*(?:'|ft\.?|feet|foot|-foot)?\s*-?\s*(?:(\d+(?:\.\d+)?)\s*(?:"|in\b|inch(?:es)?))?`, SIZE = new RegExp(`${D}\\s*(?:x|by)\\s*${D}(?:\\s*(?:'|ft|feet|foot))?`, "i");
const cap = (s: string) => s.replace(/\b[a-z]/g, (c) => c.toUpperCase());

/** Rooms with sizes in inches. Bare numbers are feet. */
export function roomsFromText(text: string): SaidRoom[] {
  const s = text.replace(/[“”″]/g, '"').replace(/[‘’′]/g, "'").replace(/×/g, "x"), out: SaidRoom[] = [], parts: string[] = [];
  // a comma or "and" only ends a room once its size has been said
  for (const p of s.split(/[;\n,]|\band\b|&/i)) { if (!p.trim()) continue; const last = parts[parts.length - 1]; if (last && !SIZE.test(last)) parts[parts.length - 1] = `${last} ${p}`; else parts.push(p); }
  for (const p of parts) {
    const m = SIZE.exec(p); if (!m) continue; const w = Number(m[1]) * 12 + Number(m[2] ?? 0), h = Number(m[3]) * 12 + Number(m[4] ?? 0); if (!(w >= 24 && h >= 24 && w <= 6000 && h <= 6000)) continue;
    let name = `${p.slice(0, m.index)} ${p.slice(m.index + m[0].length)}`.replace(/\b(?:draw|make|add|create|build|me|a|an|the|with|that is|is|are|at|each|room called|called|named|please|i need|plan|of|for)\b/gi, " ").replace(/[^\w\s/.#'-]/g, " ").replace(/\s+/g, " ").trim(), n = 1;
    const k = /^(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?=[a-z])/i.exec(name); if (k) { n = Math.min(20, N[k[1]!.toLowerCase()] ?? Number(k[1])); name = name.slice(k[0].length); if (n > 1) name = name.replace(/ies$/i, "y").replace(/(ch|sh|x)es$/i, "$1").replace(/([^s])s$/i, "$1"); }
    name = cap(name.slice(0, 40).toLowerCase()) || "Room"; for (let i = 1; i <= Math.max(1, n) && out.length < 40; i++) out.push({ name: n > 1 ? `${name} ${i}` : name, w, h });
  }
  return out;
}

export function planFromRooms(rooms: SaidRoom[]): { sketch: Sketch; notes: string[] } | null {
  if (!rooms.length) return null; const T = 4.5, wide = Math.max(...rooms.map((r) => r.w), Math.sqrt(rooms.reduce((n, r) => n + r.w * r.h, 0) * 1.6)), rows: SaidRoom[][] = [[]];
  for (const r of rooms) { const row = rows[rows.length - 1]!; if (row.length && row.reduce((n, q) => n + q.w + T, 0) + r.w > wide * 1.08) rows.push([r]); else row.push(r); }
  const width = (l: SaidRoom[]) => l.reduce((n, q) => n + q.w + T, 0), full = Math.max(...rows.map(width)), PAD = 60, segs: Parameters<typeof planar>[0] = [], put: { r: SaidRoom; x0: number; y0: number; x1: number; y1: number; free: boolean }[] = []; let y = PAD, grew = "";
  for (const row of rows) {
    const deep = Math.max(...row.map((q) => q.h)) + T, near = full - width(row), stretch = near > 0 && near <= 18; let x = PAD;
    row.forEach((r, i) => { const last = i === row.length - 1, x1 = x + r.w + T + (last && stretch ? near : 0), y1 = y + r.h + T; if (last && stretch && near > T) grew = r.name; put.push({ r, x0: x, y0: y, x1, y1, free: last && stretch }); segs.push({ a: { x, y }, b: { x: x1, y }, dir: "h" }, { a: { x, y: y1 }, b: { x: x1, y: y1 }, dir: "h" }, { a: { x, y }, b: { x, y: y1 }, dir: "v" }, { a: { x: x1, y }, b: { x: x1, y: y1 }, dir: "v" }); x = x1; }); y += deep;
  }
  const g = planar(segs, 0.5), s = { ...emptySketch(full + 2 * PAD, y + PAD), extThick: T, intThick: T, ...g }, at = (px: number, py: number) => g.joints.reduce((b, j) => (Math.hypot(j.x - px, j.y - py) < Math.hypot(b.x - px, b.y - py) ? j : b)).id;
  const ft = (n: number) => { const f = Math.floor(n / 12), i = +(n - f * 12).toFixed(2); return i ? `${f}'-${i}"` : `${f}'`; };
  for (const p of put) { s.rooms.push({ id: uid("r"), name: p.r.name, x: (p.x0 + p.x1) / 2, y: (p.y0 + p.y1) / 2 }); if (!p.free) s.dims.push({ id: uid("d"), a: at(p.x0, p.y0), b: at(p.x1, p.y0), axis: "x", inches: p.r.w, text: ft(p.r.w), src: "typed" }); s.dims.push({ id: uid("d"), a: at(p.x0, p.y0), b: at(p.x0, p.y1), axis: "y", inches: p.r.h, text: ft(p.r.h), src: "typed" }); }
  // the same span asked for twice is one size
  const seen = new Set<string>(), J = new Map(g.joints.map((j) => [j.id, j])); s.dims = s.dims.filter((d) => { const k = `${d.axis}${[J.get(d.a)![d.axis as "x"], J.get(d.b)![d.axis as "x"]].map(Math.round).sort().join("-")}`; if (seen.has(k)) return false; seen.add(k); return true; });
  return { sketch: s, notes: [`${rooms.length} room${rooms.length === 1 ? "" : "s"} drawn at the sizes you typed, inside wall to inside wall. Drag walls to move them, then add doors and windows.`, ...(grew ? [`${grew} was stretched a little so the outside wall is straight.`] : [])] };
}
