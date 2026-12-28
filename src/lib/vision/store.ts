/** What is kept on this device about AI looks: what each one cost, the answers themselves, and rooms a person has checked. All of it per company. */
import { companyKey } from "./company";
import type { SavedAnswer } from "./read";
import type { Room, RoomType } from "../resi/types";

const LOG = "preconexa-takeoff:ai-log", ANSWERS = "preconexa-takeoff:ai-answers", CHECKED = "preconexa-takeoff:checked-rooms", CAP = "preconexa-takeoff:ai-cap";
export const DEFAULT_CAP = 30;

const read = <T>(k: string, ok: (v: unknown) => v is T, d: T): T => { try { const v: unknown = JSON.parse(localStorage.getItem(companyKey(k)) ?? "null"); return ok(v) ? v : d; } catch { return d; } };
const write = (k: string, v: unknown): boolean => { try { localStorage.setItem(companyKey(k), JSON.stringify(v)); return true; } catch { return false; } };
const isList = <T>(v: unknown): v is T[] => Array.isArray(v);

/** One paid look. `costUsd` is what Preconexa reported; null means it did not say (an own key, or no answer came back). */
export type Look = { at: string; project: string; page: number; purpose: string; costUsd: number | null; model: string | null };
export const loadLog = () => read<Look[]>(LOG, isList, []);
export function logLook(l: Look) { write(LOG, [...loadLog(), l].slice(-600)); }
export const pagesUsed = (project: string, log = loadLog()) => log.filter((l) => l.project === project).length;
export const spent = (project: string, log = loadLog()) => { const own = log.filter((l) => l.project === project); return { usd: own.reduce((t, l) => t + (l.costUsd ?? 0), 0), unknown: own.filter((l) => l.costUsd === null).length }; };

const isNum = (v: unknown): v is Record<string, number> => !!v && typeof v === "object" && !Array.isArray(v);
export const capFor = (project: string) => { const n = read<Record<string, number>>(CAP, isNum, {})[project]; return Number.isInteger(n) && n! >= 0 ? n! : DEFAULT_CAP; };
export function setCap(project: string, n: number) { const all = read<Record<string, number>>(CAP, isNum, {}); write(CAP, { ...all, [project]: Math.max(0, Math.min(1000, Math.round(n) || 0)) }); }

/** What one look is likely to cost, in dollars. From this company's own recorded costs once there are three, else worked out from the picture's size at Claude Opus's price ($4 and $20 a million tokens in and out). Looks made with an earlier model are left out. */
/** Pictures over this many pixels are shrunk on arrival (4,784 patches of 28 x 28), so nothing bigger is sent. */
export const MAX_PIXELS = 3_700_000;
export function estimate(px: { w: number; h: number }, log = loadLog()): { low: number; high: number; from: "recorded" | "guess" } {
  const real = log.filter((l) => !/haiku/i.test(l.model ?? "")).map((l) => l.costUsd).filter((c): c is number => c !== null && c > 0).slice(-20);
  if (real.length >= 3) return { low: Math.min(...real), high: Math.max(...real), from: "recorded" };
  const inTok = Math.ceil(px.w / 28) * Math.ceil(px.h / 28) + 900;
  return { low: (inTok * 4 + 1500 * 20) / 1e6, high: (inTok * 4 + 10000 * 20) / 1e6, from: "guess" };
}
export const cents = (usd: number) => (usd >= 1 ? `$${usd.toFixed(2)}` : usd >= 0.0995 ? `${Math.round(usd * 100)}¢` : `${(usd * 100).toFixed(1)}¢`);

const sameArea = (a: SavedAnswer["area"], b: SavedAnswer["area"]) => Math.max(Math.abs(a.x0 - b.x0), Math.abs(a.y0 - b.y0), Math.abs(a.x1 - b.x1), Math.abs(a.y1 - b.y1)) < 0.02 * Math.max(a.x1 - a.x0, a.y1 - a.y0);
export const loadAnswers = () => read<SavedAnswer[]>(ANSWERS, isList, []);
/** The answer already paid for on this page and plan area, if there is one. */
export const savedAnswer = (file: string, page: number, area?: SavedAnswer["area"]) => [...loadAnswers()].reverse().find((a) => a.file === file && a.page === page && (!area || sameArea(a.area, area))) ?? null;
export function keepAnswer(a: SavedAnswer) {
  let list = [...loadAnswers().filter((o) => !(o.file === a.file && o.page === a.page && sameArea(o.area, a.area))), a].slice(-60);
  while (!write(ANSWERS, list) && list.length > 1) list = list.slice(Math.ceil(list.length / 2)); // storage full: the oldest go first
}

/** Rooms a person has checked, by print and page, in page units so they still fit if the scale is corrected later. */
export type Checked = { file: string; page: number; at: string; rooms: { name: string; type: RoomType; src?: string; poly: { x: number; y: number }[] }[] };
export const loadChecked = () => read<Checked[]>(CHECKED, isList, []);
const mid = (rs: { poly: { x: number; y: number }[] }[]) => { const p = rs.flatMap((r) => r.poly); return { x: (Math.min(...p.map((q) => q.x)) + Math.max(...p.map((q) => q.x))) / 2, y: (Math.min(...p.map((q) => q.y)) + Math.max(...p.map((q) => q.y))) / 2, w: Math.max(...p.map((q) => q.x)) - Math.min(...p.map((q) => q.x)) }; };
export function keepChecked(file: string, page: number, rooms: Room[], fpu: number) {
  const poly = rooms.map((r) => ({ name: r.name, type: r.type, ...(r.src ? { src: r.src } : {}), poly: r.poly.map((p) => ({ x: +(p.x / fpu).toFixed(1), y: +(p.y / fpu).toFixed(1) })) })); if (!poly.length) return;
  const m = mid(poly), others = loadChecked().filter((c) => { if (c.file !== file || c.page !== page) return true; const o = mid(c.rooms); return Math.hypot(o.x - m.x, o.y - m.y) > 0.5 * m.w; }); // a second drawing on the same page is kept too
  let list = [...others, { file, page, at: new Date().toISOString(), rooms: poly }].slice(-80);
  while (!write(CHECKED, list) && list.length > 1) list = list.slice(Math.ceil(list.length / 2));
}
export const checkedFor = (file: string, page: number) => [...loadChecked()].reverse().find((c) => c.file === file && c.page === page && c.rooms.length > 0) ?? null;
