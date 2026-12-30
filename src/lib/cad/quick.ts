/** Typed drafting that needs no AI: rooms with sizes, strut supports, rectangles, circles and lines. Anything else is left to the AI helper. */
import { roomsFromText } from "../roomtext";
import { strutFromText } from "../struttext";
import type { StrutAssembly } from "../strut";
import type { Plan } from "./chat";

export type Quick = { k: "ops"; plan: Plan } | { k: "strut"; a: StrutAssembly; say: string } | null;
const more = /\b(doors?|windows?|receptacles?|outlets?|troffers?|lights?|switch(?:es)?|symbols?|home ?runs?|circuits?|move|copy|rotate|mirror|erase|delete|dimension|text|label|note|inside|every|evenly|centered)\b/i;
const L = (f?: string, i?: string, b?: string) => (f !== undefined ? Number(f) * 12 + Number(i ?? 0) : Number(b)), LEN = String.raw`(?:(\d+(?:\.\d+)?)\s*(?:'|ft|feet|foot)\s*-?\s*(?:(\d+(?:\.\d+)?)\s*(?:"|in\b|inch(?:es)?))?|(\d+(?:\.\d+)?)\s*(?:"|in\b|inch(?:es)?))`;

/** `at` is where new work goes: the middle of the screen. `simple` skips anything the AI would do better. */
export function quickCad(text: string, at: { x: number; y: number }, id: string, aiReady: boolean): Quick {
  const s = text.replace(/[“”″]/g, '"').replace(/[‘’′]/g, "'").replace(/×/g, "x");
  if (/\b(strut|unistrut|trapeze?s?|hangers?|racks?|(?:floor|panel|disconnect|equipment|post) stand|stand (?:for|with))\b/i.test(s) && !/\bdata rack\b/i.test(s)) { const r = strutFromText(s, id, "Strut"); if (!("error" in r)) return { k: "strut", a: r.a, say: r.assumed.length ? `You didn't say, so: ${r.assumed.join(", ")}.` : "" }; }
  if (more.test(s) && aiReady) return null; const left = more.exec(s)?.[0], tail = left ? ` The ${left.toLowerCase()} part needs the AI helper, or the tools above.` : "";
  const c = new RegExp(`\\bcircles?\\b`, "i").test(s) ? new RegExp(LEN, "i").exec(s) : null; if (c) { const v = L(c[1], c[2], c[3]), r = /\bradius\b/i.test(s) ? v : v / 2; return r > 0 ? { k: "ops", plan: { say: `Circle, ${+(r * 2).toFixed(2)}" across.${tail}`, ask: null, ops: [{ op: "circle", at: [at.x, at.y], r }] } } : null; }
  const rooms = roomsFromText(s); if (rooms.length) {
    const plain = /\b(rectangle|rect|square|box|pad|slab)\b/i.test(s) && rooms.length === 1, w = rooms.reduce((n, r) => n + r.w + 5, -5); let x = at.x - w / 2;
    return { k: "ops", plan: { say: `${plain ? "Drew it" : `Drew ${rooms.length === 1 ? rooms[0]!.name : `${rooms.length} rooms`}`} at the size you typed.${tail}`, ask: null, ops: rooms.map((r) => { const o = plain ? { op: "rect", at: [x, at.y - r.h / 2], w: r.w, h: r.h } : { op: "room", at: [x, at.y - r.h / 2], w: r.w, h: r.h, name: r.name, dims: true }; x += r.w + 5; return o; }) } };
  }
  const l = /\bline\b/i.test(s) ? new RegExp(LEN, "i").exec(s) : null; if (l) { const v = L(l[1], l[2], l[3]) / 2, up = /\b(vertical|up|down|upright)\b/i.test(s); return v > 0 ? { k: "ops", plan: { say: `Line, ${+(v * 2).toFixed(2)}" long.${tail}`, ask: null, ops: [{ op: "line", from: up ? [at.x, at.y - v] : [at.x - v, at.y], to: up ? [at.x, at.y + v] : [at.x + v, at.y] }] } } : null; }
  return null;
}
