/** Which pages, and which drawing on a page, are floor plans worth a paid look. Read from the titles printed on the sheet. */
export type Text = { str: string; x: number; y: number; w: number; h: number }; // page units, top-left corner
export type Box = { x0: number; y0: number; x1: number; y1: number };
export type Title = { kind: "plan" | "skip"; text: string; x: number; y: number; h: number };
export type PageKind = { kind: "plan" | "skip" | "unknown"; title: string | null; titles: Title[] };

const PLAN = /\b(floor|level|story|storey|unit|apartment|basement|loft|house|dwelling|electrical|lighting|power)\b[\s\w&/#.-]{0,24}\bplans?\b|^\s*plan\s*$/i;
const SKIP = /\b(elevations?|sections?|details?|schedules?|(roof|framing|truss|joist|site|plot|foundation|footing|drainage|landscape|grading|reflected ceiling|ceiling|demolition|erosion)\b[\s\w&/-]{0,16}\bplans?|general notes|cover sheet|sheet index|drawing index|legend|diagram|riser|one[- ]line)\b/i;
const SHEET_NO = /^\s*[A-Z]{1,2}-?\d{1,3}(\.\d+)?\b/;

/** Text on one line, joined: "MAIN", "FLOOR", "PLAN" set as three pieces read as one title. */
function lines(t: Text[]): Text[] {
  const out: Text[] = [];
  for (const b of [...t].filter((q) => q.str.trim()).sort((p, q) => p.y - q.y || p.x - q.x)) {
    const l = out.find((o) => Math.abs(o.y + o.h / 2 - b.y - b.h / 2) < 0.4 * Math.max(o.h, b.h) && Math.max(o.h, b.h) < 1.7 * Math.min(o.h, b.h) && b.x - (o.x + o.w) < 1.6 * b.h && b.x > o.x);
    if (l) { l.str += ` ${b.str.trim()}`; l.w = Math.max(l.x + l.w, b.x + b.w) - l.x; } else out.push({ ...b, str: b.str.trim() });
  }
  return out;
}

export function pageKind(texts: Text[]): PageKind {
  const titles: Title[] = [];
  for (const l of lines(texts)) {
    if (l.str.length > 60) continue; // a sentence in the notes, not a title
    const skip = SKIP.test(l.str), plan = !skip && PLAN.test(l.str);
    if (skip || plan) titles.push({ kind: plan ? "plan" : "skip", text: l.str, x: l.x + l.w / 2, y: l.y + l.h / 2, h: l.h });
  }
  // a cover sheet lists every sheet by number: its "A004 MAIN FLOOR PLAN" is a line in a list, not a drawing
  const listed = titles.filter((t) => SHEET_NO.test(t.text));
  const own = listed.length >= 4 ? titles.filter((t) => !listed.includes(t)) : titles;
  const tall = Math.max(0, ...own.map((t) => t.h)), big = own.filter((t) => t.h >= 0.55 * tall);
  const plan = big.filter((t) => t.kind === "plan").sort((a, b) => b.h - a.h)[0];
  if (plan) return { kind: "plan", title: plan.text, titles: big };
  if (big.length || listed.length >= 4) return { kind: "skip", title: big[0]?.text ?? "sheet list", titles: big };
  return { kind: "unknown", title: null, titles: [] };
}

/** The drawing to look at: the one with a floor plan title in or just under it, else the largest that is not titled as something else. */
export function pickView(drawings: Box[], titles: Title[]): Box | null {
  const size = (b: Box) => (b.x1 - b.x0) * (b.y1 - b.y0);
  const under = (b: Box, t: Title) => t.x > b.x0 - 20 && t.x < b.x1 + 20 && t.y > (b.y0 + b.y1) / 2 && t.y < b.y1 + 130;
  // a title belongs to the drawing whose bottom edge is nearest above it
  const owner = new Map<Title, Box | undefined>(titles.map((t) => [t, drawings.filter((b) => under(b, t)).sort((a, b) => Math.abs(t.y - a.y1) - Math.abs(t.y - b.y1) || size(b) - size(a))[0]]));
  const has = (b: Box, k: Title["kind"]) => titles.some((t) => t.kind === k && owner.get(t) === b), order = [...drawings].sort((a, b) => size(b) - size(a));
  return order.find((b) => has(b, "plan")) ?? order.find((b) => !has(b, "skip")) ?? null;
}
