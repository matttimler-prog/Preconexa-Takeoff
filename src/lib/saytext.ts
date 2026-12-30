/** Typed changes to a house or commercial layout: "add 4 receptacles in the break room", "smoke detector in every bedroom", "remove the exit sign from the lobby", "rename Office 1 to Manager". Fixed rules, no AI. */
import type { Pt } from "./measure";
import { pointInPoly } from "./resi/geom";
import { wallSnap } from "./resi/snap";
import type { Room } from "./resi/types";

export type Thing = { key: string; wall: boolean; names: string[] };
export type Say = { do: "add"; key: string; n: number; rooms: string[] } | { do: "remove"; key: string; rooms: string[]; n: number | null } | { do: "rename"; room: string; to: string };
type R = { id: string; name: string; type?: string };
const N: Record<string, number> = { a: 1, an: 1, one: 1, another: 1, two: 2, "a couple of": 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12 };
const plain = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9/]+/g, " ").trim()} `, one = (w: string) => (/(?:ch|sh|x|ss)es$/.test(w) ? w.slice(0, -2) : /ies$/.test(w) ? `${w.slice(0, -3)}y` : /[^s]s$/.test(w) ? w.slice(0, -1) : w), stem = (s: string) => ` ${plain(s).trim().split(" ").map(one).join(" ")} `;

/** Rooms a phrase means: by name, "every bedroom", or "every room". */
function whichRooms(q: string, rooms: R[]): R[] | string {
  const s = stem(q), all = / (every|each|all|both) /.test(s); if (/ (?:every|each|all) (?:the )?(room|space|area)? ?$/.test(s) || / everywhere /.test(s)) return rooms;
  const exact = rooms.filter((r) => s.includes(stem(r.name))).sort((a, b) => stem(b.name).length - stem(a.name).length); if (exact.length && !all) { const top = stem(exact[0]!.name); const l = exact.filter((r) => stem(r.name) === top); return / and /.test(s) ? exact.filter((r) => !exact.some((o) => o !== r && stem(o.name).includes(stem(r.name)) && stem(o.name) !== stem(r.name))) : l.slice(0, 1); }
  const want = s.replace(/ (?:every|each|all|both|the|in|of|to|my|room|space) (?=)/g, " ").replace(/ (?:every|each|all|both|the|in|of|to|my) /g, " ").trim(); if (!want) return "Say which room.";
  const hit = rooms.filter((r) => { const n = stem(r.name).replace(/ \d+ /, " "); return n.includes(` ${want} `) || ` ${want} `.includes(n) || (r.type && stem(r.type).includes(` ${want} `)); }); if (!hit.length) return `There's no room called "${want}" on this page.`;
  return all || hit.length === 1 ? hit : `There are ${hit.length} rooms like that: ${hit.slice(0, 5).map((r) => r.name).join(", ")}. Say which one, or say "every ${want}".`;
}
export function sayText(text: string, things: Thing[], rooms: R[], here: string | null): Say[] | { error: string } {
  const ren = /^\s*(?:rename|call|change the name of)\s+(.+?)\s+(?:to|as)\s+(.+?)\s*$/i.exec(text); if (ren) { const r = whichRooms(ren[1]!, rooms); return typeof r === "string" ? { error: r } : [{ do: "rename", room: r[0]!.id, to: ren[2]!.replace(/["“”]/g, "").slice(0, 60) }]; }
  const out: Say[] = [], names = things.flatMap((t) => t.names.map((n) => ({ key: t.key, n: stem(n) }))).sort((a, b) => b.n.length - a.n.length);
  const off = /^\s*(?:please )?(?:remove|delete|take (?:out|off|away)|get rid of|erase|no)\b/i.test(text), body = text.replace(/^\s*(?:please\s+)?(?:can you\s+)?(?:remove|delete|take (?:out|off|away)|get rid of|erase|no|add|put|place|install|give me|i need|i want|need|draw|set)\b/i, " ");
  const cut = / (?:in|into|inside|to|from|on|for|at) (?=(?:the |every |each |all |both |my )?[^]*$)/i.exec(` ${body}`), where = cut ? ` ${body}`.slice(cut.index + cut[0].length) : null; let what = stem(cut ? ` ${body}`.slice(0, cut.index) : body), at: string[] | null = null;
  // "every bedroom needs a smoke detector" puts the place first
  if (where) { const r = whichRooms(where, rooms); if (typeof r === "string") return { error: r }; at = r.map((x) => x.id); } else if (here) at = [here];
  for (let k = 0; k < 8; k++) { const f = names.map((x) => ({ ...x, i: what.indexOf(x.n) })).filter((x) => x.i >= 0).sort((a, b) => b.n.length - a.n.length)[0]; if (!f) break; const lead = what.slice(0, f.i + 1), m = /(?:^| )(\d{1,3}|a couple of|another|an?|one|two|three|four|five|six|seven|eight|nine|ten|twelve) (?:more |new |extra )?$/.exec(lead), n = m ? N[m[1]!] ?? Number(m[1]) : null; what = `${m ? what.slice(0, m.index) : lead} | ${what.slice(f.i + f.n.length)}`; if (!at) return { error: "Say which room, like: in the kitchen. Or select a room first." }; if (off) out.push({ do: "remove", key: f.key, rooms: at, n }); else if (n !== 0) out.push({ do: "add", key: f.key, n: Math.min(200, n ?? 1), rooms: at }); }
  return out.length ? out : { error: `I didn't find a device in that. Try "add 4 receptacles in the ${rooms[0]?.name ?? "kitchen"}".` };
}

/** Where new devices go: evenly along the walls and clear of what is there, or in an even grid across the ceiling. Feet. */
export function spotsIn(room: Room, n: number, wall: boolean, taken: Pt[]): { at: Pt; rot?: number }[] {
  const P = room.poly, clear = (p: Pt) => taken.every((q) => Math.hypot(p.x - q.x, p.y - q.y) > 1.2);
  if (wall) {
    const edges = P.map((a, i) => { const b = P[(i + 1) % P.length]!; return { a, b, L: Math.hypot(b.x - a.x, b.y - a.y) }; }), per = edges.reduce((s, e) => s + e.L, 0), M = Math.max(n * 12, 96), all: { at: Pt; rot: number }[] = [];
    for (let i = 0; i < M; i++) { let d = (per * (i + 0.5)) / M, e = edges[0]!; for (e of edges) { if (d <= e.L) break; d -= e.L; } if (d < 0.75 || d > e.L - 0.75) continue; const h = wallSnap([room], { x: e.a.x + ((e.b.x - e.a.x) * d) / e.L, y: e.a.y + ((e.b.y - e.a.y) * d) / e.L }, 0.6); if (h) all.push({ at: h.at, rot: h.rot }); }
    // each one goes to the open spot farthest from every other device
    const out: { at: Pt; rot: number }[] = []; for (let k = 0; k < n && all.length; k++) { const on = [...taken, ...out.map((o) => o.at)], far = (p: Pt) => (on.length ? Math.min(...on.map((q) => Math.hypot(p.x - q.x, p.y - q.y))) : 0), b = all.reduce((x, y) => (far(y.at) > far(x.at) + 1e-6 ? y : x)); out.push(b); all.splice(all.indexOf(b), 1); } return out;
  }
  const xs = P.map((p) => p.x), ys = P.map((p) => p.y), x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0; let best: Pt[] = [];
  for (let c = 1; c <= n + 8; c++) { const cols = Math.max(1, Math.min(n, Math.round(Math.sqrt((n * w) / Math.max(0.1, h))))) + ((c % 2 ? -1 : 1) * Math.floor(c / 2)); if (cols < 1) continue; for (let rows = Math.ceil(n / cols); rows < Math.ceil(n / cols) + 6; rows++) { const l = Array.from({ length: cols * rows }, (_, i) => ({ x: x0 + (w * ((i % cols) + 0.5)) / cols, y: y0 + (h * (Math.floor(i / cols) + 0.5)) / rows })).filter((p) => pointInPoly(p, P) && clear(p)); if (l.length >= n) { const pick = l.length === n ? l : Array.from({ length: n }, (_, i) => l[Math.floor(((i + 0.5) * l.length) / n)]!); return pick.map((at) => ({ at })); } if (l.length > best.length) best = l; } }
  return best.map((at) => ({ at }));
}
export const saidBack = (l: { n: number; label: string }[]) => l.map((x) => `${x.n} ${x.label}`).join(", ");
