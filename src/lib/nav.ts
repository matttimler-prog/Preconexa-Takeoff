import { TOOLS, keyLabel } from "./tools";
/** View + input logic with no DOM dependencies, so it can be tested. */
export type WheelMode = "zoom" | "page" | "scroll";
export const WHEEL_WORD: Record<WheelMode, string> = { zoom: "Zoom", page: "Pages", scroll: "Scroll" };
export const nextWheel = (m: WheelMode): WheelMode => (m === "zoom" ? "page" : m === "page" ? "scroll" : "zoom");
/** What the wheel does on the sheet, kept on this device. "down" zooms in when you roll down, the way a page moves; "up" is the CAD way. */
export type WheelPrefs = { mode: WheelMode; zoomIn: "down" | "up" };
export const wheelPrefs = (v: unknown): WheelPrefs => { const o = (v && typeof v === "object" ? v : {}) as Partial<WheelPrefs>; return { mode: o.mode === "page" || o.mode === "scroll" ? o.mode : "zoom", zoomIn: o.zoomIn === "up" ? "up" : "down" }; };
export type WheelAction = { type: "zoom"; factor: number } | { type: "page"; dir: 1 | -1 } | { type: "scroll" };
export type WheelEvt = { deltaY: number; ctrlKey: boolean; altKey: boolean; shiftKey: boolean };

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 12;
export const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

export const zoomFactorFromDelta = (deltaY: number) => Math.exp(-Math.max(-300, Math.min(300, deltaY)) * 0.0015);

/**
 * Wheel mapping.
 *  zoom mode: wheel zooms at the cursor, in the direction the person picked; Alt/Shift+wheel scroll.
 *  scroll mode: wheel moves the sheet exactly like a page.
 *  page mode: wheel changes pages; Ctrl+wheel zooms (also what trackpad pinch sends); Alt/Shift+wheel scroll.
 * Ctrl+wheel always zooms, never flipped, so a trackpad pinch opens and closes the right way in every mode.
 */
export function resolveWheel(mode: WheelMode, e: WheelEvt, zoomIn: WheelPrefs["zoomIn"] = "up"): WheelAction {
  if (e.ctrlKey) return { type: "zoom", factor: zoomFactorFromDelta(e.deltaY) };
  if (e.altKey || e.shiftKey || mode === "scroll") return { type: "scroll" };
  if (mode === "zoom") return { type: "zoom", factor: zoomFactorFromDelta(zoomIn === "down" ? -e.deltaY : e.deltaY) };
  return { type: "page", dir: e.deltaY > 0 ? 1 : -1 };
}

/** Accumulate wheel delta so one notch / one trackpad swipe flips exactly one page. */
export function stepAccumulator(acc: number, deltaY: number, threshold = 60): { acc: number; step: -1 | 0 | 1 } {
  const next = acc + deltaY;
  if (next >= threshold) return { acc: 0, step: 1 };
  if (next <= -threshold) return { acc: 0, step: -1 };
  return { acc: next, step: 0 };
}

export type View = { zoom: number; scrollLeft: number; scrollTop: number };

/** Zoom so the content point under the cursor (cx, cy in viewport px) stays under the cursor. */
export function zoomAt(v: View, cx: number, cy: number, factor: number): View {
  const zoom = clampZoom(v.zoom * factor);
  const k = zoom / v.zoom;
  return { zoom, scrollLeft: (v.scrollLeft + cx) * k - cx, scrollTop: (v.scrollTop + cy) * k - cy };
}

export const fitWidthZoom = (viewportW: number, pageW: number, margin = 24) => clampZoom((viewportW - margin) / pageW);

export type Command =
  | `tool:${string}`
  | "page:next" | "page:prev" | "page:first" | "page:last"
  | "zoom:in" | "zoom:out" | "zoom:fit" | "wheel:toggle"
  | "undo" | "redo" | "delete" | "finish" | "cancel" | "backspace-point" | "snap:toggle" | "duplicate" | "lock:toggle" | "array" | "palette"
  | "copy:pages" | "doc:extract" | "doc:delete" | "doc:rotate" | "doc:merge" | "doc:stamp" | "compare:open" | "compare:close" | "copy" | "cut" | "paste" | "select:all" | "group" | "ungroup" | "search" | "save" | "export:pdf" | "export:pdflayers" | "autotags" | "roundsyms" | "oneline" | "panels" | "idlabels" | "autotakeoff" | "resi" | "comm" | "strut" | "import:annots" | "export:preconexa" | "export:preconexa-file" | "ocr:page" | "tab:next" | "tab:prev";

export type KeyEvt = { key: string; code?: string; shiftKey: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean };

/**
 * Shortcut map. Letters follow the common PDF-markup conventions: plain letters draw markups (L line, R rectangle,
 * C cloud...), Shift+Alt+letter measures (Shift+Alt+A area, Shift+Alt+C count), and 1-9 are one-key shortcuts for the measure tools.
 */
export function commandForKey(e: KeyEvt): Command | null {
  // With Alt held, e.key can be a symbol on some keyboards, so read the physical key when we have it.
  const k = e.altKey && e.code?.startsWith("Key") ? e.code.slice(3).toLowerCase() : e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const mod = e.ctrlKey || e.metaKey;
  if (mod) {
    if (k === "z") return e.shiftKey ? "redo" : "undo";
    if (k === "y") return "redo";
    if (e.altKey && k === "ArrowRight") return "tab:next";
    if (e.altKey && k === "ArrowLeft") return "tab:prev";
    if (k === "ArrowRight") return "page:next";
    if (k === "ArrowLeft") return "page:prev";
    if (k === "0") return "zoom:fit";
    if (k === "d") return "duplicate";
    if (k === "l") return "lock:toggle";
    if (k === "k") return "palette";
    if (k === "c") return "copy";
    if (k === "x") return "cut";
    if (k === "v") return "paste";
    if (k === "a") return "select:all";
    if (k === "g") return e.shiftKey ? "ungroup" : "group";
    if (k === "f") return "search";
    if (k === "s") return "save";
    return null;
  }
  if (e.altKey && !e.shiftKey) return null;
  if (e.shiftKey && e.altKey && k === "k") return "tool:calibrate";
  const hit = TOOLS.find((t) => t.key && t.key.key === k && !!t.key.shift === e.shiftKey && !!t.key.alt === e.altKey);
  if (hit) return `tool:${hit.id}`;
  if (e.shiftKey || e.altKey) {
    if (!e.altKey && k === "v") return "tool:pan";
    if (!e.altKey && k === "s") return "tool:capture";
    if (!e.altKey && k === "e") return "tool:eraser";
    return null;
  }
  const al = TOOLS.find((t) => t.alias === k);
  if (al) return `tool:${al.id}`;
  switch (k) {
    case "v": return "tool:select";
    case "w": return "wheel:toggle";
    case "s": return "snap:toggle";
    case "+": case "=": return "zoom:in";
    case "-": case "_": return "zoom:out";
    case "PageDown": return "page:next";
    case "PageUp": return "page:prev";
    case "Home": return "page:first";
    case "End": return "page:last";
    case "Delete": return "delete";
    case "Backspace": return "backspace-point";
    case "Enter": return "finish";
    case "Escape": return "cancel";
    default: return null;
  }
}

export const SHORTCUT_HELP: [string, string][] = [
  ["Wheel", "Zoom at cursor, change pages or scroll the sheet"], ["W", "Switch the wheel: zoom / pages / scroll"], ["Ctrl+Wheel", "Always zoom"],
  ["Alt/Shift+Wheel", "Scroll"], ["Space+drag / middle drag", "Pan"], ["V", "Select"], ["Shift+V", "Pan tool"], ["Ctrl+K", "Search every command"],
  ...TOOLS.map((t): [string, string] => [`${keyLabel(t.key)}${t.alias ? ` or ${t.alias}` : ""}`.replace(/^ or /, ""), t.label]).filter(([k]) => k !== ""),
  ["Shift+Alt+K", "Calibrate scale"], ["S", "Snap on / off"], ["Shift+S", "Capture symbol from print"], ["Ctrl+L", "Lock / unlock selected"], ["Shift+E", "Eraser"], ["Ctrl+C / X / V", "Copy / cut / paste markups"], ["Ctrl+A", "Select all on this page"], ["Ctrl+G / Ctrl+Shift+G", "Group / ungroup"], ["Ctrl+F", "Search the drawing text"], ["Ctrl+S", "Save takeoff"], ["Shift+click, drag a box", "Select several markups"], ["Ctrl+D", "Duplicate selected"], ["Right-click", "Markup options"], ["Shift", "Hold to constrain 0/45/90°"],
  ["Enter / double-click", "Finish"], ["Backspace", "Remove last point"], ["Esc", "Cancel"], ["Delete", "Delete selected"],
  ["Ctrl+Z / Ctrl+Y", "Undo / Redo"], ["Ctrl+←/→, PgUp/PgDn", "Previous / next page"], ["Home / End", "First / last page"],
  ["+ / -", "Zoom"], ["Ctrl+0", "Fit width"],
];
