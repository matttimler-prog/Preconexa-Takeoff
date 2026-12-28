/** What is typed on the command line: command names and points. */
import { add, polar, sub, len, type Pt } from "./model";
import { parseInches } from "../sketch/feetinches";

export type Tool = "select" | "line" | "pline" | "rect" | "circle" | "arc" | "text" | "dimh" | "dimv" | "dimal" | "dim" | "sym" | "move" | "copy" | "rotate" | "scale" | "mirror" | "trim" | "extend" | "offset" | "fillet" | "measure" | "stretch" | "break" | "chamfer" | "hatch" | "leader" | "polygon" | "ellipse" | "match" | "around" | "table" | "mkblock" | "insblock";
export type Act = "join" | "array" | "maketable" | "block" | "blocks" | "xref" | "sheets" | "view3d" | "ltype" | "erase" | "undo" | "redo" | "fit" | "save" | "dwg" | "ai" | "explode" | "layers" | "help" | "all" | "plot" | "ortho" | "osnap" | "grid";
/** The short names drafters already type. */
export const COMMANDS: { keys: string[]; tool?: Tool; act?: Act; label: string }[] = [
  { keys: ["L", "LINE"], tool: "line", label: "Line" }, { keys: ["PL", "PLINE", "POLYLINE"], tool: "pline", label: "Polyline" }, { keys: ["REC", "RECTANG", "RECTANGLE"], tool: "rect", label: "Rectangle" }, { keys: ["C", "CIRCLE"], tool: "circle", label: "Circle" }, { keys: ["A", "ARC"], tool: "arc", label: "Arc through three points" },
  { keys: ["T", "DT", "MT", "TEXT"], tool: "text", label: "Text" }, { keys: ["DIM", "DLI", "D"], tool: "dim", label: "Dimension" }, { keys: ["DAL", "DIMALIGNED"], tool: "dimal", label: "Dimension along the line" }, { keys: ["SYM", "SYMBOL"], tool: "sym", label: "Electrical symbol" },
  { keys: ["EL", "ELLIPSE"], tool: "ellipse", label: "Ellipse" }, { keys: ["POL", "POLYGON"], tool: "polygon", label: "Polygon" }, { keys: ["H", "BH", "HATCH"], tool: "hatch", label: "Hatch or fill" }, { keys: ["LE", "MLD", "LEADER", "QLEADER"], tool: "leader", label: "Note with an arrow" }, { keys: ["TB", "TABLE"], act: "maketable", label: "Table" },
  { keys: ["S", "STRETCH"], tool: "stretch", label: "Stretch" }, { keys: ["AR", "ARRAY"], act: "array", label: "Array" }, { keys: ["BR", "BREAK"], tool: "break", label: "Break" }, { keys: ["J", "JOIN"], act: "join", label: "Join" }, { keys: ["CHA", "CHAMFER"], tool: "chamfer", label: "Chamfer" }, { keys: ["MA", "MATCHPROP"], tool: "match", label: "Match layer and look" },
  { keys: ["B", "BLOCK"], act: "block", label: "Make a block" }, { keys: ["I", "INSERT"], act: "blocks", label: "Place a block" }, { keys: ["XR", "XREF", "XA", "ATTACH"], act: "xref", label: "Attach another drawing" }, { keys: ["LAYOUT", "SHEETS", "MV"], act: "sheets", label: "Sheets with scaled views" }, { keys: ["3D", "3DO", "3DORBIT"], act: "view3d", label: "3D view" }, { keys: ["LT", "LTS", "LINETYPE", "LTSCALE"], act: "ltype", label: "Linetypes and dash size" },
  { keys: ["M", "MOVE"], tool: "move", label: "Move" }, { keys: ["CO", "CP", "COPY"], tool: "copy", label: "Copy" }, { keys: ["RO", "ROTATE"], tool: "rotate", label: "Rotate" }, { keys: ["SC", "SCALE"], tool: "scale", label: "Scale" }, { keys: ["MI", "MIRROR"], tool: "mirror", label: "Mirror" },
  { keys: ["TR", "TRIM"], tool: "trim", label: "Trim" }, { keys: ["EX", "EXTEND"], tool: "extend", label: "Extend" }, { keys: ["O", "OFFSET"], tool: "offset", label: "Offset" }, { keys: ["F", "FILLET"], tool: "fillet", label: "Fillet" }, { keys: ["DI", "DIST", "MEASURE"], tool: "measure", label: "Measure" },
  { keys: ["E", "ERASE", "DELETE"], act: "erase", label: "Erase" }, { keys: ["X", "EXPLODE"], act: "explode", label: "Explode into lines" }, { keys: ["U", "UNDO"], act: "undo", label: "Undo" }, { keys: ["REDO"], act: "redo", label: "Redo" }, { keys: ["Z", "ZE", "ZOOM", "FIT"], act: "fit", label: "Zoom to everything" }, { keys: ["ALL"], act: "all", label: "Select everything" },
  { keys: ["LA", "LAYER"], act: "layers", label: "Layers" }, { keys: ["PLOT", "PRINT"], act: "plot", label: "Plot to PDF" }, { keys: ["SAVE", "QSAVE", "SAVEAS", "DWG"], act: "dwg", label: "Save DWG" }, { keys: ["DXF", "DXFOUT"], act: "save", label: "Save DXF" }, { keys: ["AI", "ASK", "CHAT"], act: "ai", label: "Draw by asking" }, { keys: ["ORTHO"], act: "ortho", label: "Straight lines only (F8)" }, { keys: ["OSNAP", "OS"], act: "osnap", label: "Snap to objects (F3)" }, { keys: ["GRID"], act: "grid", label: "Grid (F7)" }, { keys: ["?", "HELP"], act: "help", label: "List of commands" }];
export const findCommand = (s: string) => COMMANDS.find((c) => c.keys.includes(s.trim().toUpperCase()));

/** A length: 12'-6", 12.5', 6 1/2", or a bare number, which is inches as in AutoCAD. */
export function parseLen(s: string): number | null {
  const t = s.trim(), neg = t.startsWith("-"), u = neg ? t.slice(1) : t; if (!u) return null; const fr = /^(?:(\d+)[\s-]+)?(\d+)\/(\d+)$/.exec(u);
  const v = /^\d*\.?\d+$/.test(u) ? Number(u) : fr ? Number(fr[1] ?? 0) + Number(fr[2]) / Number(fr[3]) : /^0+(\.0+)?['"]?$/.test(u) ? 0 : parseInches(u); return v === null || !Number.isFinite(v) || v > 1e7 ? null : neg ? -v : v;
}
/** A point: x,y from the origin; @x,y from the last point; @length<angle; or a bare length toward the cursor. */
export function parsePoint(s: string, last: Pt | null, cursor: Pt | null): Pt | null {
  const t = s.trim(), rel = t.startsWith("@"), u = rel ? t.slice(1) : t, from = rel ? last : { x: 0, y: 0 }; if (!from) return null;
  const pol = /^(.+)<(-?\d*\.?\d+)$/.exec(u); if (pol) { const r = parseLen(pol[1]!); return r === null ? null : polar(rel ? from : last ?? from, r, Number(pol[2])); }
  const xy = u.split(","); if (xy.length === 2) { const x = parseLen(xy[0]!), y = parseLen(xy[1]!); return x === null || y === null ? null : add(from, { x, y }); }
  const d = xy.length === 1 && !rel ? parseLen(u) : null; if (d === null || !last || !cursor) return null; const v = sub(cursor, last), L = len(v); return L < 1e-9 ? null : add(last, { x: (v.x / L) * d, y: (v.y / L) * d });
}
