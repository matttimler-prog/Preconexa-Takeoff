import type { TBox } from "./textboxes";

/**
 * Reading engineered panel schedules (the CKT | LOAD DESCRIPTION | TRIP | POLE | A B C | POLE | TRIP | LOAD DESCRIPTION | CKT
 * table that Revit and most engineers print) into circuits, so the breakers and branch circuits can be taken off.
 */
export type PanelCircuit = { ckt: number; desc: string; trip: number | null; poles: number; spare: boolean; space: boolean };
export type PanelSchedule = { name: string; volts: string | null; mains: string | null; mainsType: string | null; circuits: PanelCircuit[]; at: { x: number; y: number } };

const cx = (b: TBox) => b.x + b.w / 2, cy = (b: TBox) => b.y + b.h / 2;
const same = (a: TBox, b: TBox, tol = 3) => Math.abs(cy(a) - cy(b)) < tol;
const word = (re: RegExp) => (b: TBox) => re.test(b.str.trim());

/** Header cells sometimes come out merged ("Amps Poles Notes"): split a box into one box per word, placed by character position. */
export function splitWords(b: TBox): TBox[] {
  const s = b.str, len = s.length;
  if (!/\s/.test(s.trim()) || len === 0) return [b];
  const out: TBox[] = [];
  for (const m of s.matchAll(/\S+/g)) out.push({ ...b, str: m[0], x: b.x + (b.w * m.index!) / len, w: (b.w * m[0].length) / len });
  return out;
}

export function readPanelSchedules(boxes: TBox[]): PanelSchedule[] {
  const out: PanelSchedule[] = [];
  const ckts = boxes.filter(word(/^(CKT|CIR|CIRC|CKT\.?\s*#|NO\.?)$/i));
  const used = new Set<TBox>();
  for (const head of ckts) {
    if (used.has(head)) continue;
    // the heading line, plus a second heading line just above it (Trip over Amps), split into words
    const line = boxes.filter((b) => b.x > head.x && b.x - head.x < 1100 && (same(b, head) || (cy(head) - cy(b) > 0 && cy(head) - cy(b) < head.h * 1.8)))
      .flatMap(splitWords).sort((a, b) => a.x - b.x);
    const uniq = (xs: TBox[]) => xs.filter((b, i) => !xs.slice(0, i).some((o) => Math.abs(cx(o) - cx(b)) < 14));
    const trips = uniq(line.filter(word(/^(TRIP|BKR|AMPS?|BREAKER)$/i))), poles = uniq(line.filter(word(/^(POLES?|P)$/i)));
    if (trips.length < 2 || poles.length < 2) continue;
    const right = line.find((b) => /^(CKT|CIR|CIRC|NO\.?)$/i.test(b.str.trim()) && b.x > trips[1]!.x);
    if (right) used.add(right);
    const rowH = head.h * 1.35;
    // circuit numbers in a CKT column, top to bottom, until the table stops
    const colNums = (col: TBox | null, near: (b: TBox) => boolean) => {
      const nums = boxes.filter((b) => b.y > head.y + head.h * 0.6 && /^\d{1,3}$/.test(b.str.trim()) && near(b)).sort((a, b) => a.y - b.y);
      const keep: TBox[] = [];
      for (const n of nums) { const last = keep[keep.length - 1]; if (last && n.y - last.y > 3.2 * rowH) break; if (!last && n.y - head.y > 3 * rowH) break; keep.push(n); }
      void col; return keep;
    };
    const leftNums = colNums(head, (b) => Math.abs(cx(b) - cx(head)) < Math.max(10, head.w));
    // the right CKT column: given by its heading, else the numbers just right of the right-hand description
    const rDesc = line.filter(word(/DESCRIPTION|LOAD|SERVES?/i)).find((b) => b.x > trips[1]!.x);
    const rightNums = right ? colNums(right, (b) => Math.abs(cx(b) - cx(right)) < Math.max(10, right.w))
      : colNums(null, (b) => b.x > (rDesc ? rDesc.x + rDesc.w : trips[1]!.x + 60) && b.x - trips[1]!.x < 400 && leftNums.some((n) => same(n, b)));
    const circuits: PanelCircuit[] = [];
    const read = (n: TBox, trip: TBox, pole: TBox, descFrom: number, descTo: number) => {
      const row = boxes.filter((b) => same(b, n, rowH * 0.45));
      const desc = row.filter((b) => b.x >= descFrom && b.x + b.w <= descTo + 2 && !/^\d+(\.\d+)?$/.test(b.str.trim())).sort((a, b) => a.x - b.x).map((b) => b.str.trim()).join(" ");
      const tb = row.find((b) => Math.abs(cx(b) - cx(trip)) < Math.max(12, trip.w) && /^\d{1,4}\s*A?$/i.test(b.str.trim()));
      const pb = row.find((b) => Math.abs(cx(b) - cx(pole)) < Math.max(12, pole.w) && /^[123]$/.test(b.str.trim()));
      circuits.push({ ckt: Number(n.str.trim()), desc, trip: tb ? parseInt(tb.str, 10) : null, poles: pb ? Number(pb.str.trim()) : tb ? 1 : 0, spare: /\bSPARE\b/i.test(desc), space: /\bSPACE\b/i.test(desc) || (!tb && !desc) });
    };
    for (const n of leftNums) read(n, trips[0]!, poles[0]!, head.x + head.w, trips[0]!.x);
    for (const n of rightNums) read(n, trips[1]!, poles[1]!, (trips[1]!.x + trips[1]!.w), right ? right.x : rDesc ? rDesc.x + rDesc.w + 40 : trips[1]!.x + 300);
    if (!circuits.length) continue;
    // title and ratings above the table
    const above = boxes.filter((b) => b.y < head.y && head.y - b.y < 230 && b.x > head.x - 120 && b.x < head.x + 900);
    const title = above.filter((b) => /\bPANEL(BOARD)?\s*(NAME)?\s*([:'"`]|$|\s+[A-Z0-9][A-Z0-9-]{0,9}['"`]?$)/i.test(b.str.trim()) && b.str.trim().length < 60).sort((a, b) => Math.abs(a.x - head.x) + (head.y - a.y) - (Math.abs(b.x - head.x) + (head.y - b.y)))[0];
    let name = title ? title.str.replace(/^.*?PANEL(BOARD)?\s*(NAME)?\s*[:'"`]?\s*/i, "").replace(/['"`]/g, "").trim() : "";
    if (title && !name) { const nx = above.filter((b) => same(b, title, title.h * 0.4) && b.x > title.x + title.w - 2 && b.x - (title.x + title.w) < 200).sort((a, b) => a.x - b.x)[0]; name = nx ? nx.str.replace(/['"`]/g, "").trim() : ""; }
    name ||= "?";
    const after = (re: RegExp) => { const k = above.find((b) => re.test(b.str.trim())); if (!k) return null; const v = above.filter((b) => same(b, k) && b.x > k.x && b.x - (k.x + k.w) < 80).sort((a, b) => a.x - b.x)[0]; return v ? v.str.trim() : null; };
    out.push({ name, volts: after(/^VOLTS?:?$/i), mains: after(/^MAINS RATING:?$/i) ?? after(/^(MAIN BREAKER|MCB RATING|MLO RATING|BUS RATING):?$/i), mainsType: after(/^MAINS TYPE:?$/i), circuits: circuits.sort((a, b) => a.ckt - b.ckt), at: { x: head.x, y: head.y } });
  }
  return out;
}

/** Breakers to buy for a schedule: count by size and pole, leaving out spaces (a spare is a breaker). Multi-pole breakers count once. */
export function breakerList(p: PanelSchedule): { size: string; count: number }[] {
  const m = new Map<string, number>();
  for (const c of p.circuits) { if (c.space || !c.trip) continue; const k = `${c.trip}A ${c.poles || 1}P`; m.set(k, (m.get(k) ?? 0) + 1); }
  return [...m].map(([size, count]) => ({ size, count })).sort((a, b) => parseInt(a.size) - parseInt(b.size) || a.size.localeCompare(b.size));
}
