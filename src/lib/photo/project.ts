/** The lighting project: fixture types with their photometric files, and rooms with fixtures in them. */
import type { CLayout } from "../comm/types";
import { applyC } from "../comm/engine";
import { isLight, KINDS, type CKind } from "../comm/kinds";
import { commClassify, ROOM_LABEL, type CRoomType } from "../comm/names";
import type { Pt } from "../measure";
import { area } from "../resi/geom";
import { roomsFromText } from "../roomtext";
import { egress, GOAL, light, type Fix, type Grid, type RoomIn } from "./calc";
import { cleanIes, genericIes, type Ies } from "./ies";

export type FType = { id: string; label: string; catalog: string; ies: Ies; kind?: CKind; /** light output on emergency power, percent */ em: number };
export type PFix = { id: string; type: string; at: Pt; rot: number; em: boolean };
export type PRoom = { id: string; name: string; type: CRoomType; poly: Pt[]; ceiling: number; /** bottom of fixture above floor; 0 = at the ceiling */ mount: number; plane: number; goal: number; lpd: number; rc: number; rw: number; rf: number; egress: boolean; fx: PFix[]; design?: boolean };
export type Photo = { v: 1; types: FType[]; rooms: PRoom[]; llf: number };
export const newPhoto = (): Photo => ({ v: 1, types: [], rooms: [], llf: 0.85 });
let made = 0; export const pid = (p: string) => `${p}${Date.now().toString(36)}${(made++).toString(36)}`;
const LOOK: Partial<Record<CKind, [number, number, number, number]>> = { troffer24: [125, 2, 4, 1], troffer22: [120, 2, 2, 1], downlight: [85, 0.5, 0.5, 2], strip: [130, 0.3, 4, 1], highbay: [140, 1, 1.5, 1.4], pendant: [100, 1, 1, 1], sconce: [70, 0.3, 0.6, 1], emunit: [100, 0.5, 0.5, 1] };
/** A planning fixture for a symbol on the design, until the maker's file is loaded. */
export const typeOfKind = (k: CKind, va?: number): FType => { const [lmW, w, l, tight] = LOOK[k] ?? [110, 1, 1, 1], W = va || KINDS[k].va || 30; return { id: `k-${k}`, label: KINDS[k].label, catalog: "", kind: k, em: 100, ies: genericIes(KINDS[k].label, Math.round((lmW * W) / 50) * 50, W, w, l, tight) }; };
const EGRESS = new Set<CRoomType>(["corridor", "stair", "lobby", "vestibule"]);
export const newRoom = (name: string, type: CRoomType, poly: Pt[], ceiling = 9): PRoom => ({ id: pid("r"), name, type, poly, ceiling: type === "warehouse" ? Math.max(ceiling, 20) : ceiling, mount: 0, plane: GOAL[type].plane, goal: GOAL[type].fc, lpd: GOAL[type].lpd, rc: type === "warehouse" ? 0.5 : 0.8, rw: type === "warehouse" ? 0.3 : 0.5, rf: 0.2, egress: EGRESS.has(type), fx: [] });
const LIT = (k: CKind) => isLight(k) && k !== "exit" && k !== "polelight" && k !== "wallpack";

/** Rooms and lights from the commercial design. Fixture types, goals and heights a person set are kept. */
export function fromLayout(l: CLayout, was: Photo): Photo {
  const types = [...was.types]; const typeFor = (k: CKind, va: number) => { let t = types.find((x) => x.kind === k); if (!t) { t = typeOfKind(k, va); types.push(t); } return t.id; };
  const rooms = l.rooms.filter((r) => r.type !== "exterior" && r.type !== "elevator").map((r): PRoom => { const old = was.rooms.find((x) => x.id === r.id && x.design), base = old ?? { ...newRoom(r.name || ROOM_LABEL[r.type], r.type, r.poly, l.assumptions.ceilingFt), id: r.id, design: true }; return { ...base, name: r.name || ROOM_LABEL[r.type], poly: r.poly, fx: l.devices.filter((d) => d.roomId === r.id && LIT(d.kind)).map((d) => ({ id: d.id, type: typeFor(d.kind, d.va), at: d.at, rot: d.rot ?? 0, em: !!d.em || d.kind === "emunit" })) }; });
  return { ...was, types, rooms: [...rooms, ...was.rooms.filter((r) => !r.design)] };
}
/** Puts one room's fixtures onto the commercial design in place of the lights that are there. */
export function toLayout(l: CLayout, room: PRoom, types: FType[]): CLayout {
  let cur = l; const step = (o: Parameters<typeof applyC>[1]) => { const r = applyC(cur, o); if (!r.error) cur = r.layout; return r.made; };
  for (const d of l.devices.filter((d) => d.roomId === room.id && LIT(d.kind) && d.kind !== "emunit")) step({ op: "deleteDevice", id: d.id });
  const em = new Set<string>(); for (const f of room.fx) { const t = types.find((x) => x.id === f.type), kind = t?.kind ?? (t && t.ies.l > 3 ? "troffer24" : t && t.ies.l > 1.5 ? "troffer22" : "downlight"); if (kind === "emunit") continue; const had = new Set(cur.devices.map((d) => d.id)); step({ op: "addDevice", kind, at: f.at, roomId: room.id, rot: f.rot }); const n = cur.devices.find((d) => !had.has(d.id)); if (n && f.em) em.add(n.id); }
  return em.size ? { ...cur, devices: cur.devices.map((d) => (em.has(d.id) ? { ...d, em: true } : d)) } : cur;
}
/** "Office 20x30 with 10 ft ceiling, 2 classrooms 30x30" */
export function roomsSaid(text: string): PRoom[] {
  const c = /(\d+(?:\.\d+)?)\s*(?:'|ft|foot|feet)?\s*-?\s*(?:high\s+|tall\s+)?(?:ceilings?|high|tall)\b/i.exec(text) ?? /ceilings?\s*(?:at|of|height|is)*\s*(\d+(?:\.\d+)?)\s*(?:'|ft|feet)?/i.exec(text), h = c ? Math.min(100, Math.max(7, Number(c[1]))) : 9, rest = c ? text.replace(c[0], " ") : text;
  let x = 0; return roomsFromText(rest).map((r) => { const w = r.w / 12, d = r.h / 12, type = commClassify(r.name)?.type ?? "other", room = newRoom(r.name, type, [{ x, y: 0 }, { x: x + w, y: 0 }, { x: x + w, y: d }, { x, y: d }], h); if (c) room.ceiling = h; x += w + 5; return room; });
}
export const roomIn = (r: PRoom): RoomIn => ({ poly: r.poly, ceiling: r.ceiling, plane: r.plane, rc: r.rc, rw: r.rw, rf: r.rf });
export const mountOf = (r: PRoom) => (r.mount > 0 ? Math.min(r.mount, r.ceiling) : r.ceiling);
export const fixesOf = (p: Photo, r: PRoom): Fix[] => r.fx.flatMap((f) => { const t = p.types.find((x) => x.id === f.type); return t ? [{ at: f.at, rot: f.rot, ies: t.ies, z: mountOf(r), llf: p.llf, em: f.em }] : []; });
export type Verdict = { grid: Grid; sf: number; watts: number; lpd: number; bright: "low" | "good" | "high" | "none"; overPower: boolean; generic: boolean; egress: ReturnType<typeof egress> | null };
export function judge(p: Photo, r: PRoom, most = 900): Verdict {
  const fx = fixesOf(p, r), grid = light(roomIn(r), fx.filter((f) => !(f.em && f.ies === p.types.find((t) => t.kind === "emunit")?.ies)), { most }), sf = Math.abs(area(r.poly)), watts = r.fx.reduce((s, f) => { const t = p.types.find((x) => x.id === f.type); return s + (t && t.kind !== "emunit" ? t.ies.watts : 0); }, 0), lpd = sf ? watts / sf : 0;
  const em = r.fx.some((f) => f.em) || r.egress ? egress(roomIn(r), r.fx.flatMap((f) => { const t = p.types.find((x) => x.id === f.type); return t && f.em ? [{ at: f.at, rot: f.rot, ies: t.ies, z: mountOf(r), llf: p.llf * (t.em / 100), em: true }] : []; })) : null;
  return { grid, sf, watts, lpd, bright: !r.fx.length ? "none" : grid.avg < r.goal * 0.95 ? "low" : grid.avg > r.goal * 1.6 ? "high" : "good", overPower: r.lpd > 0 && lpd > r.lpd + 0.005, generic: r.fx.some((f) => p.types.find((t) => t.id === f.type)?.ies.generic), egress: em };
}
export function cleanPhoto(v: unknown): Photo | null {
  const o = v as Photo | null; if (!o || typeof o !== "object" || !Array.isArray(o.types) || !Array.isArray(o.rooms)) return null; const num = (x: unknown, lo: number, hi: number, d: number) => (typeof x === "number" && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d), str = (x: unknown, n = 80) => (typeof x === "string" ? x.slice(0, n) : ""), pt = (q: unknown): q is Pt => !!q && Number.isFinite((q as Pt).x) && Number.isFinite((q as Pt).y);
  const types = o.types.slice(0, 100).flatMap((t): FType[] => { const ies = cleanIes(t?.ies); return ies && typeof t.id === "string" ? [{ id: t.id, label: str(t.label) || ies.name, catalog: str(t.catalog, 120), ies, em: num(t.em, 0, 100, 100), ...(t.kind && t.kind in KINDS ? { kind: t.kind } : {}) }] : []; });
  const rooms = o.rooms.slice(0, 500).flatMap((r): PRoom[] => { if (!r || typeof r.id !== "string" || !Array.isArray(r.poly) || r.poly.length < 3 || !r.poly.every(pt)) return []; const type = r.type in GOAL ? r.type : "other", b = newRoom(str(r.name) || "Room", type, r.poly.map((q) => ({ x: q.x, y: q.y }))); return [{ ...b, id: r.id, ceiling: num(r.ceiling, 6, 150, 9), mount: num(r.mount, 0, 150, 0), plane: num(r.plane, 0, 20, b.plane), goal: num(r.goal, 0, 500, b.goal), lpd: num(r.lpd, 0, 20, b.lpd), rc: num(r.rc, 0, 0.95, 0.8), rw: num(r.rw, 0, 0.95, 0.5), rf: num(r.rf, 0, 0.95, 0.2), egress: r.egress === true, fx: (Array.isArray(r.fx) ? r.fx : []).slice(0, 2000).filter((f) => f && typeof f.id === "string" && pt(f.at) && types.some((t) => t.id === f.type)).map((f) => ({ id: f.id, type: f.type, at: { x: f.at.x, y: f.at.y }, rot: num(f.rot, -720, 720, 0), em: f.em === true })), ...(r.design ? { design: true } : {}) }]; });
  return { v: 1, types, rooms, llf: num(o.llf, 0.3, 1, 0.85) };
}
