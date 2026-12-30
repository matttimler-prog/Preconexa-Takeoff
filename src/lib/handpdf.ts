/** The handwriting pad: pages of pen strokes, saved as a real PDF with ink that stays sharp. Page points, y down. */
export type Ink = { k: "pen" | "mark" | "line"; c: string; w: number; pts: number[] } | { k: "text"; c: string; w: number; x: number; y: number; s: string };
export type HandPage = { ink: Ink[] };
export type Paper = "blank" | "lined" | "grid";
export type Hand = { size: string; tall: boolean; paper: Paper; /** inches of building per 1/4" square, or 0 for no scale */ sq: number; pages: HandPage[] };
export const PAGE: Record<string, { label: string; w: number; h: number }> = { letter: { label: 'Letter, 8 1/2 x 11"', w: 612, h: 792 }, tabloid: { label: 'Tabloid, 11 x 17"', w: 792, h: 1224 }, archc: { label: 'Arch C, 18 x 24"', w: 1296, h: 1728 } };
export const SQUARES: [number, string][] = [[0, "No scale"], [2, 'Each square is 2"'], [3, 'Each square is 3"'], [6, 'Each square is 6"'], [12, "Each square is 1 ft"], [24, "Each square is 2 ft"], [48, "Each square is 4 ft"]];
export const newHand = (): Hand => ({ size: "letter", tall: false, paper: "grid", sq: 12, pages: [{ ink: [] }] });
export const sizeOf = (h: Hand) => { const p = PAGE[h.size] ?? PAGE["letter"]!; return h.tall ? { w: p.w, h: p.h } : { w: p.h, h: p.w }; };
/** Feet per inch of paper, or 0 with no scale. */
export const scaleOf = (h: Hand) => (h.paper === "grid" && h.sq ? (h.sq * 4) / 12 : 0);
const f = (n: number) => String(+n.toFixed(2));
/** A smooth line through the points. */
export function inkPath(p: number[]): string {
  if (p.length < 4) return `M ${f(p[0]!)} ${f(p[1]!)} L ${f(p[0]! + 0.01)} ${f(p[1]!)}`; let s = `M ${f(p[0]!)} ${f(p[1]!)}`;
  for (let i = 2; i < p.length - 2; i += 2) s += ` Q ${f(p[i]!)} ${f(p[i + 1]!)} ${f((p[i]! + p[i + 2]!) / 2)} ${f((p[i + 1]! + p[i + 3]!) / 2)}`; return `${s} L ${f(p[p.length - 2]!)} ${f(p[p.length - 1]!)}`;
}
/** Drops points that add nothing, so a page of writing stays small. */
export function thin(p: number[], tol = 0.35): number[] { const out = [p[0]!, p[1]!]; for (let i = 2; i < p.length - 2; i += 2) { const x = out[out.length - 2]!, y = out[out.length - 1]!; if (Math.hypot(p[i]! - x, p[i + 1]! - y) >= tol * 2) out.push(p[i]!, p[i + 1]!); } if (p.length >= 4) out.push(p[p.length - 2]!, p[p.length - 1]!); return out.map((v) => +v.toFixed(1)); }
export const near = (k: Ink, x: number, y: number, r: number): boolean => { if (k.k === "text") return x > k.x - r && x < k.x + k.s.length * k.w * 0.55 + r && y > k.y - k.w - r && y < k.y + r; for (let i = 0; i < Math.max(2, k.pts.length - 2); i += 2) { const ax = k.pts[i]!, ay = k.pts[i + 1]!, bx = k.pts[i + 2] ?? ax, by = k.pts[i + 3] ?? ay, dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)) : 0; if (Math.hypot(x - ax - t * dx, y - ay - t * dy) <= r + k.w / 2) return true; } return false; };
export const isEmpty = (h: Hand) => h.pages.every((p) => !p.ink.length);

const hex = (c: string) => { const n = parseInt(c.slice(1), 16); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255] as const; };
export function ruleLines(h: Hand): { x1: number; y1: number; x2: number; y2: number; bold: boolean }[] { const { w, h: H } = sizeOf(h), L: ReturnType<typeof ruleLines> = []; if (h.paper === "lined") for (let y = 72; y < H - 20; y += 24) L.push({ x1: 0, y1: y, x2: w, y2: y, bold: false }); if (h.paper === "grid") { for (let x = 18, i = 1; x < w; x += 18, i++) L.push({ x1: x, y1: 0, x2: x, y2: H, bold: i % 4 === 0 }); for (let y = 18, i = 1; y < H; y += 18, i++) L.push({ x1: 0, y1: y, x2: w, y2: y, bold: i % 4 === 0 }); } return L; }
export async function handPdf(h: Hand, o: { lines: boolean; title?: string }): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb, LineCapStyle } = await import("pdf-lib"), doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), { w, h: H } = sizeOf(h), rules = o.lines ? ruleLines(h) : []; if (o.title) doc.setTitle(o.title);
  for (const p of h.pages) {
    const page = doc.addPage([w, H]); for (const l of rules) page.drawLine({ start: { x: l.x1, y: H - l.y1 }, end: { x: l.x2, y: H - l.y2 }, thickness: 0.4, color: l.bold ? rgb(0.78, 0.85, 0.92) : rgb(0.89, 0.93, 0.96) });
    for (const k of [...p.ink.filter((q) => q.k === "mark"), ...p.ink.filter((q) => q.k !== "mark")]) { const c = rgb(...hex(k.c)); if (k.k === "text") { const t = k.s.replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[^\x20-\x7e\xa0-\xff]/g, ""); if (t) page.drawText(t, { x: k.x, y: H - k.y, size: k.w, font, color: c }); } else page.drawSvgPath(k.k === "line" ? `M ${f(k.pts[0]!)} ${f(k.pts[1]!)} L ${f(k.pts[2]!)} ${f(k.pts[3]!)}` : inkPath(k.pts), { x: 0, y: H, borderColor: c, borderWidth: k.w, borderLineCap: LineCapStyle.Round, ...(k.k === "mark" ? { borderOpacity: 0.35 } : {}) }); }
    if (scaleOf(h) && o.lines) page.drawText(SQUARES.find((q) => q[0] === h.sq)?.[1] ?? "", { x: 10, y: 8, size: 7, font, color: rgb(0.4, 0.45, 0.5) });
  }
  return doc.save();
}
/** Reads a saved pad back, dropping anything damaged. */
export function cleanHand(v: unknown): Hand | null {
  const o = v as Partial<Hand> | null; if (!o || typeof o !== "object" || !Array.isArray(o.pages)) return null; const ok = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n), col = (c: unknown) => (typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c) ? c : "#111827");
  const pages = o.pages.slice(0, 200).map((p): HandPage => ({ ink: (Array.isArray(p?.ink) ? p.ink : []).flatMap((k): Ink[] => k && k.k === "text" ? (ok(k.x) && ok(k.y) && typeof k.s === "string" ? [{ k: "text", c: col(k.c), w: ok(k.w) ? Math.min(72, Math.max(6, k.w)) : 14, x: k.x, y: k.y, s: k.s.slice(0, 500) }] : []) : k && ["pen", "mark", "line"].includes(k.k) && Array.isArray(k.pts) && k.pts.length >= 2 && k.pts.length % 2 === 0 && k.pts.every(ok) && (k.k !== "line" || k.pts.length === 4) ? [{ k: k.k, c: col(k.c), w: ok(k.w) ? Math.min(40, Math.max(0.3, k.w)) : 1.6, pts: k.pts }] : []) }));
  return { size: o.size && o.size in PAGE ? o.size : "letter", tall: !!o.tall, paper: o.paper === "blank" || o.paper === "lined" ? o.paper : "grid", sq: SQUARES.some((q) => q[0] === o.sq) ? o.sq! : 0, pages: pages.length ? pages : [{ ink: [] }] };
}
