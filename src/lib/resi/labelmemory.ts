import { companyKey } from "../vision/company";
import type { RoomType } from "./types";

/**
 * What the person has taught the detector about this kind of plan: a label that means a different room than its words suggest, and a label
 * that is not a room at all. Kept in the browser, keyed by the label's text, and applied the next time rooms are found.
 */
export type LabelPrefs = { types: Record<string, RoomType>; ignore: string[] };
export const emptyPrefs = (): LabelPrefs => ({ types: {}, ignore: [] });
const KEY = "preconexa-takeoff:label-prefs";

export const normLabel = (s: string) => s.toLowerCase().replace(/[^a-z0-9/]+/g, " ").trim();

export function loadPrefs(): LabelPrefs {
  try {
    const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(companyKey(KEY));
    if (!raw) return emptyPrefs();
    const v = JSON.parse(raw);
    return { types: v && typeof v.types === "object" && v.types ? v.types : {}, ignore: Array.isArray(v?.ignore) ? v.ignore.filter((x: unknown) => typeof x === "string") : [] };
  } catch { return emptyPrefs(); }
}
export function savePrefs(p: LabelPrefs) { try { localStorage.setItem(companyKey(KEY), JSON.stringify(p)); } catch { /* private mode: the lesson lasts until the page closes */ } }

/** A room's type was changed by hand: remember it for this label. */
export function learnType(p: LabelPrefs, label: string, type: RoomType): LabelPrefs {
  const k = normLabel(label); if (!k) return p;
  return { types: { ...p.types, [k]: type }, ignore: p.ignore.filter((x) => x !== k) };
}
/** A room grown from this label was deleted: stop treating the label as a room. */
export function learnIgnore(p: LabelPrefs, label: string): LabelPrefs {
  const k = normLabel(label); if (!k || p.ignore.includes(k)) return p;
  const { [k]: _gone, ...types } = p.types;
  return { types, ignore: [...p.ignore, k] };
}
export const prefCount = (p: LabelPrefs) => Object.keys(p.types).length + p.ignore.length;
