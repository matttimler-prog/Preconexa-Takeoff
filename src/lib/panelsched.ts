import type { TBox } from "./textboxes";

/**
 * Reading engineered panel schedules (the CKT | LOAD DESCRIPTION | TRIP | POLE | A B C | POLE | TRIP | LOAD DESCRIPTION | CKT
 * table that Revit and most engineers print) into circuits, so the breakers and branch circuits can be taken off.
 */
export type PanelCircuit = { ckt: number; desc: string; trip: number | null; poles: number; spare: boolean; space: boolean; at?: { x: number; y: number } };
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

type Side = { nums: TBox[]; trip: TBox; pole: TBox; descFrom: number; descTo: number };
type Row = PanelCircuit & { side: number; pRead: boolean; dash: boolean };

/** Circuit numbers in a column, top to bottom, until the table stops. */
function column(boxes: TBox[], head: TBox, rowH: number, near: (b: TBox) => boolean): TBox[] {
  const nums = boxes.filter((b) => b.y > head.y + head.h * 0.6 && /^\d{1,3}$/.test(b.str.trim()) && near(b)).sort((a, b) => a.y - b.y);
  const keep: TBox[] = [];
  for (const n of nums) { const last = keep[keep.length - 1]; if (last && n.y - last.y > 3.2 * rowH) break; if (!last && n.y - head.y > 3 * rowH) break; if (last && Math.abs(n.y - last.y) < 2) continue; keep.push(n); }
  return keep;
}

function readRows(boxes: TBox[], sides: Side[]): Row[] {
  const rows: Row[] = [];
  sides.forEach((sd, side) => {
    for (const n of sd.nums) {
      const row = boxes.filter((b) => same(b, n, n.h * 0.65));
      const cells = row.filter((b) => b.x >= sd.descFrom && b.x < sd.descTo && !/^[\d.,]+$/.test(b.str.trim())).sort((a, b) => a.x - b.x).map((b) => b.str.trim());
      const dash = cells.length > 0 && cells.every((c) => /^-+$/.test(c));
      const desc = cells.filter((c) => !/^-+$/.test(c)).join(" ");
      const tb = row.find((b) => Math.abs(cx(b) - cx(sd.trip)) < Math.max(12, sd.trip.w) && /^\d{1,4}\s*A?$/i.test(b.str.trim()));
      const pb = row.find((b) => Math.abs(cx(b) - cx(sd.pole)) < Math.max(12, sd.pole.w) && /^[123]$/.test(b.str.trim()));
      const trip = tb ? parseInt(tb.str, 10) : null;
      rows.push({ side, at: { x: n.x + n.w / 2, y: n.y + n.h / 2 }, ckt: Number(n.str.trim()), desc, trip, poles: pb ? Number(pb.str.trim()) : trip ? 1 : 0, pRead: !!pb, dash, spare: /\bSPARE\b/i.test(desc), space: /\bSPACE\b/i.test(desc) || (!trip && !desc) });
    }
  });
  return rows;
}

/**
 * A 2- or 3-pole breaker spans rows. Engineers write it three ways: the name and size on the first row and "--" below (most Revit
 * schedules), the name in the middle row (centred over the merged cells), or the pole count on the first row and the size on the last
 * (hand-drafted tables). Fold each group into its first row so the breaker counts once and the rows under it aren't read as spaces.
 */
function joinPoles(rows: Row[]): PanelCircuit[] {
  const done = new Set<Row>();
  for (const side of [0, 1]) {
    const col = rows.filter((r) => r.side === side).sort((a, b) => a.ckt - b.ckt);
    const empty = (r: Row | undefined) => !!r && !done.has(r) && !r.pRead && !r.desc && !r.trip;
    const free = (r: Row | undefined, main: Row) => !!r && !done.has(r) && !r.pRead && (!r.trip || !main.trip);
    for (let i = 0; i < col.length; i++) {
      const m = col[i]!; const k = m.poles;
      if (k < 2 || !m.pRead || done.has(m)) continue;
      let win: Row[] | null = null;
      const centred = k === 3 && i >= 1 ? [col[i - 1], col[i + 1]] : null;
      if (centred && centred.every(empty) && centred.every((r) => !r!.dash || true) && !(col[i + 1]?.dash && !col[i - 1]?.dash && (m.trip ?? 0) > 0 && false)) win = centred as Row[];
      const after = col.slice(i + 1, i + k);
      if (after.length === k - 1 && after.every((r) => free(r, m)) && (!win || after.some((r) => r.dash) || !m.trip)) win = after;
      if (!win) continue;
      for (const r of win) {
        done.add(r);
        if (!m.trip && r.trip) m.trip = r.trip;
        if (r.desc && !/^\d+#/.test(r.desc)) m.desc = `${m.desc} ${r.desc}`.trim();
      }
      m.space = /\bSPACE\b/i.test(m.desc) || (!m.trip && !m.desc); m.spare = /\bSPARE\b/i.test(m.desc);
    }
  }
  return rows.filter((r) => !done.has(r)).map(({ side: _s, pRead: _p, dash: _d, ...c }) => c).sort((a, b) => a.ckt - b.ckt);
}

/** Panel name and ratings, from the title block above the table and the totals block under it. */
function meta(boxes: TBox[], head: TBox, bottom: number, x0: number, x1: number) {
  const above = boxes.filter((b) => b.y < head.y && head.y - b.y < 230 && b.x > x0 && b.x < x1);
  const near = [...above, ...boxes.filter((b) => b.y > bottom && b.y - bottom < 120 && b.x > x0 && b.x < x1)];
  const nextOn = (k: TBox, pool: TBox[], gap = 200) => pool.filter((b) => same(b, k, k.h * 0.4) && b.x > k.x + k.w - 2 && b.x - (k.x + k.w) < gap).sort((a, b) => a.x - b.x)[0];
  const dist = (a: TBox) => Math.abs(a.x - x0) + (head.y - a.y);
  let name = above.filter((b) => /^PANEL(BOARD)?\s*['"`][^'"`]{1,24}['"`]$/i.test(b.str.trim())).sort((a, b) => dist(a) - dist(b))[0]?.str.trim().replace(/^PANEL(BOARD)?\s*/i, "") ?? "";
  const tag = name ? undefined : above.filter(word(/^(PANEL\s*)?(TAG|DESIGNATION|NAME|MARK):?$/i)).sort((a, b) => dist(a) - dist(b))[0];
  if (tag) name = nextOn(tag, above)?.str.trim() ?? "";
  if (!name) {
    const title = above.filter((b) => /\bPANEL(BOARD)?\s*(NAME)?\s*([:'"`]|$|\s+[A-Z0-9][A-Z0-9-]{0,9}['"`]?$)/i.test(b.str.trim()) && !/SCHEDULES?\s*$/i.test(b.str.trim()) && b.str.trim().length < 60).sort((a, b) => dist(a) - dist(b))[0];
    name = title ? title.str.replace(/^.*?PANEL(BOARD)?\s*(NAME)?\s*[:'"`]?\s*/i, "").trim() : "";
    if (title && !name) name = nextOn(title, above)?.str.trim() ?? "";
  }
  const after = (re: RegExp) => { const k = near.find((b) => re.test(b.str.trim())); if (!k) return null; const vs = near.filter((b) => same(b, k, k.h * 0.6) && b.x > k.x && b.x - (k.x + k.w) < 120).sort((a, b) => a.x - b.x); return vs.length ? vs.slice(0, 4).map((v) => v.str.trim()).join(" ").replace(/\s+(BALANCED|TOTAL).*$/i, "") : null; };
  // "VOLTAGE:208Y/120" written as one cell
  const inline = (re: RegExp) => { for (const b of near) { const m = b.str.trim().match(re); if (m) return [...m].reverse().find((g) => g !== undefined)!.trim(); } return null; };
  return {
    name: name.replace(/['"`]/g, "").trim() || "?",
    volts: after(/^VOLT(S|AGE)?:?$/i) ?? inline(/^VOLT(S|AGE)?\s*:\s*(\S.*)$/i),
    mains: after(/^MAINS RATING:?$/i) ?? after(/^(MAIN|MAIN BREAKER|MCB RATING|MLO RATING|BUS RATING):?$/i) ?? inline(/^(MAIN BUS|MAINS RATING|BUS RATING)\s*(\(A\))?\s*:\s*(\S.*)$/i),
    mainsType: after(/^MAINS TYPE:?$/i) ?? inline(/^MAINS(\s+TYPE)?\s*:\s*(MLO|MCB|MAIN\s+(LUGS|BREAKER).*)$/i),
  };
}

export function readPanelSchedules(boxes: TBox[]): PanelSchedule[] {
  const out: PanelSchedule[] = [];
  const used = new Set<TBox>();
  const push = (head: TBox, sides: Side[], x0 = head.x - 120, x1 = head.x + 900) => {
    const circuits = joinPoles(readRows(boxes, sides));
    if (!circuits.length) return;
    const bottom = Math.max(...sides.flatMap((s) => s.nums.map((n) => n.y + n.h)));
    out.push({ ...meta(boxes, head, bottom, x0, x1), circuits, at: { x: head.x, y: head.y } });
  };
  // 1) circuit numbers down both outside edges: CKT | DESCRIPTION | TRIP | POLE | A B C | POLE | TRIP | DESCRIPTION | CKT
  for (const head of boxes.filter(word(/^(CKT|CIR|CIRC|CKT\.?\s*#|NO\.?)$/i))) {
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
    const leftNums = column(boxes, head, rowH, (b) => Math.abs(cx(b) - cx(head)) < Math.max(10, head.w));
    // the right CKT column: given by its heading, else the numbers just right of the right-hand description
    const rDesc = line.filter(word(/DESCRIPTION|LOAD|SERVES?/i)).find((b) => b.x > trips[1]!.x);
    const rightNums = right ? column(boxes, head, rowH, (b) => Math.abs(cx(b) - cx(right)) < Math.max(10, right.w))
      : column(boxes, head, rowH, (b) => b.x > (rDesc ? rDesc.x + rDesc.w : trips[1]!.x + 60) && b.x - trips[1]!.x < 400 && leftNums.some((n) => same(n, b)));
    push(head, [
      { nums: leftNums, trip: trips[0]!, pole: poles[0]!, descFrom: head.x + head.w, descTo: trips[0]!.x },
      { nums: rightNums, trip: trips[1]!, pole: poles[1]!, descFrom: trips[1]!.x + trips[1]!.w, descTo: right ? right.x : rDesc ? rDesc.x + rDesc.w + 40 : trips[1]!.x + 300 },
    ]);
  }
  // 2) circuit numbers in the middle: LOAD NOTES VA P A | CCT (odd, even) | A P VA LOAD NOTES
  for (const head of boxes.filter(word(/^(CCT|CKTS?|CIRCUITS?)$/i))) {
    if (used.has(head) || out.some((p) => Math.abs(p.at.y - head.y) < 3 && Math.abs(p.at.x - head.x) < 1)) continue;
    const line = boxes.filter((b) => same(b, head) && Math.abs(b.x - head.x) < 700).flatMap(splitWords).sort((a, b) => a.x - b.x);
    const L = line.filter((b) => b.x < head.x), R = line.filter((b) => b.x > head.x + head.w);
    const last = (xs: TBox[], re: RegExp) => xs.filter(word(re)).pop(), first = (xs: TBox[], re: RegExp) => xs.find(word(re));
    const tL = last(L, /^(A|AMPS?|TRIP)$/i), pL = last(L, /^(P|POLES?)$/i), tR = first(R, /^(A|AMPS?|TRIP)$/i), pR = first(R, /^(P|POLES?)$/i);
    if (!tL || !pL || !tR || !pR) continue;
    const lLoad = last(L.filter((b) => b.x < pL.x - 100), /^(LOAD|DESCRIPTION|CIRCUIT)$/i), lNotes = L.find((b) => lLoad && b.x > lLoad.x && /^(NOTES?|REMARKS)$/i.test(b.str.trim()));
    const rLoad = first(R, /^(LOAD|DESCRIPTION|CIRCUIT)$/i), rNotes = R.find((b) => rLoad && b.x > rLoad.x && /^(NOTES?|REMARKS)$/i.test(b.str.trim()));
    if (!lLoad || !rLoad) continue;
    const rowH = head.h * 1.35, mid = cx(head);
    const nums = (left: boolean) => column(boxes, head, rowH, (b) => (left ? cx(b) < mid && cx(b) > head.x - 12 : cx(b) > mid && cx(b) < head.x + head.w + 12));
    push(head, [
      { nums: nums(true), trip: tL, pole: pL, descFrom: lLoad.x - 2, descTo: lNotes ? lNotes.x - 4 : pL.x - 60 },
      { nums: nums(false), trip: tR, pole: pR, descFrom: rLoad.x - 2, descTo: rNotes ? rNotes.x - 4 : rLoad.x + 250 },
    ], lLoad.x - 20, (rNotes ?? rLoad).x + 120);
  }
  // 3) odd and even circuit numbers side by side in the middle, with the trip and poles in one cell ("20/1P(AFCI)"):
  // LOAD DESCRIPTION | A B LOAD | TRIP POLE | WIRE | CONDUIT | CKT NO. | CKT NO. | WIRE | CONDUIT | TRIP POLE | A B LOAD | LOAD DESCRIPTION.
  // A 2- or 3-pole breaker's cell sits centred across the rows it takes.
  const ckHeads = boxes.flatMap((b) => {
    const t = b.str.trim();
    if (/^CKT\.?\s*(NO\.?|#)\s+CKT\.?\s*(NO\.?|#)$/i.test(t)) return [{ ...b, w: b.w / 2 }, { ...b, x: b.x + b.w / 2, w: b.w / 2 }];
    return /^CKT\.?\s*(NO\.?|#)$/i.test(t) ? [b] : [];
  }).sort((a, b) => a.y - b.y || a.x - b.x);
  for (const L of ckHeads) {
    const R = ckHeads.find((o) => o !== L && same(o, L) && o.x > L.x && o.x - (L.x + L.w) < 60);
    if (!R || out.some((p) => Math.abs(p.at.y - L.y) < 3 && Math.abs(p.at.x - L.x) < 1)) continue;
    const line = boxes.filter((b) => Math.abs(cy(b) - cy(L)) < L.h * 1.2 && Math.abs(cx(b) - cx(L)) < 900);
    const tp = line.filter(word(/^TRIP\s*(\/\s*)?POLES?$/i));
    const tL = tp.filter((b) => b.x < L.x).sort((a, b) => b.x - a.x)[0], tR = tp.filter((b) => b.x > R.x).sort((a, b) => a.x - b.x)[0];
    if (!tL || !tR) continue;
    const dsc = line.filter(word(/^(LOAD\s+)?DESCRIPTION$/i));
    const dL = dsc.filter((b) => b.x < tL.x).sort((a, b) => b.x - a.x)[0], dR = dsc.filter((b) => b.x > tR.x).sort((a, b) => a.x - b.x)[0];
    const rowH = L.h * 1.35;
    // the table's left edge is where its title block starts (SERVICE:, VOLTAGE:), else a little left of the centred heading
    const edge = boxes.filter((b) => b.y < L.y && L.y - b.y < 150 && /^(SERVICE|VOLTAGE|MOUNTING|TYPE)\s*:/i.test(b.str.trim()) && b.x < tL.x && (!dL || b.x > dL.x - 200));
    const x0 = edge.length ? Math.min(...edge.map((b) => b.x)) - 4 : dL ? dL.x - 80 : tL.x - 330, x1r = dR ? dR.x + dR.w + 120 : tR.x + tR.w + 330;
    // ...and its right edge stops short of the next table's title block
    const nextEdge = boxes.filter((b) => b.y < L.y && L.y - b.y < 150 && /^(SERVICE|VOLTAGE|MOUNTING|TYPE)\s*:/i.test(b.str.trim()) && b.x > tR.x + tR.w);
    const x1 = Math.min(x1r, ...nextEdge.map((b) => b.x - 4));
    // the table ends at its subtotal line; numbers under it are loads and amps
    const stop = Math.min(Infinity, ...boxes.filter((b) => b.y > L.y && b.x >= x0 && b.x < x1 && /^(SUB-?TOTAL|TOTAL\s+(VA|LOAD|CONNECTED))/i.test(b.str.trim())).map((b) => b.y - 2));
    const nL = column(boxes, L, rowH, (b) => b.y < stop && Math.abs(cx(b) - cx(L)) < Math.max(10, L.w * 0.6));
    const nR = column(boxes, R, rowH, (b) => b.y < stop && Math.abs(cx(b) - cx(R)) < Math.max(10, R.w * 0.6));
    if (nL.length < 2 && nR.length < 2) continue;
    const all = [...nL, ...nR], bottom = Math.max(...all.map((n) => n.y + n.h));
    const pitch = nL.length > 1 ? (cy(nL[nL.length - 1]!) - cy(nL[0]!)) / (nL.length - 1) : rowH;
    const side = (nums: TBox[], trip: TBox, descX0: number, descX1: number, top: number, bottom: number): PanelCircuit[] => {
      if (!nums.length) return [];
      const inRows = (b: TBox) => b.y > top && b.y < bottom + pitch * 0.6;
      const cells = boxes.filter((b) => inRows(b) && Math.abs(cx(b) - cx(trip)) < Math.max(45, trip.w) && /^\d{1,4}\s*A?\s*\/\s*[123]\s*P/i.test(b.str.trim()));
      const rows = nums.map((n) => ({ n, ckt: Number(n.str.trim()), y: cy(n), trip: null as number | null, poles: 0, taken: false, desc: [] as string[], anchor: cy(n) }));
      for (const c of cells.sort((a, b) => a.y - b.y)) {
        const m = c.str.trim().match(/^(\d{1,4})\s*A?\s*\/\s*([123])\s*P/i)!;
        const k = Number(m[2]), y = cy(c);
        let best = -1, bd = Infinity;
        for (let i = 0; i + k <= rows.length; i++) { const g = rows.slice(i, i + k); if (g.some((r) => r.taken)) continue; const d = Math.abs(g.reduce((s, r) => s + r.y, 0) / k - y); if (d < bd) { bd = d; best = i; } }
        if (best < 0 || bd > pitch * 0.7) continue;
        const g = rows.slice(best, best + k);
        g.forEach((r) => (r.taken = true));
        g[0]!.trip = Number(m[1]); g[0]!.poles = k; g[0]!.anchor = y;
        for (const r of g.slice(1)) r.poles = -1;
      }
      const heads = rows.filter((r) => r.poles >= 0);
      for (const b of boxes.filter((b) => inRows(b) && b.x >= descX0 && b.x + b.w <= descX1 + 2 && /[A-Z]{2}/i.test(b.str) && !/^(SUBTOTAL|INDIVIDUAL|TOTAL|PHASE)\b/i.test(b.str.trim()))) {
        let r: (typeof rows)[number] | undefined, bd = Infinity;
        for (const h of heads) { const d = Math.abs(h.anchor - cy(b)); if (d < bd) { bd = d; r = h; } }
        if (r && bd < pitch * 0.85) r.desc.push(b.str.trim());
      }
      return heads.map((r) => {
        const desc = r.desc.filter((d, i) => r.desc.indexOf(d) === i).join(" ").replace(/\s+/g, " ").trim();
        return { ckt: r.ckt, desc, trip: r.trip, poles: r.trip ? r.poles : 0, spare: /\bSPARE\b/i.test(desc), space: /\bSPACE\b/i.test(desc) || (!r.trip && !/\bSPARE\b/i.test(desc)), at: { x: cx(r.n), y: r.anchor } };
      });
    };
    const lDesc1 = Math.min(tL.x - 4, ...boxes.filter((b) => same(b, L, L.h * 1.2) && /^LOAD$/i.test(b.str.trim()) && b.x > x0 && b.x < tL.x).map((b) => b.x - 4));
    const rDesc0 = Math.max(tR.x + tR.w + 4, ...boxes.filter((b) => Math.abs(cy(b) - cy(L)) < L.h * 1.8 && /LOAD$/i.test(b.str.trim()) && !/DESCRIPTION/i.test(b.str) && b.x > tR.x && b.x < (dR ? dR.x : Infinity)).map((b) => b.x + b.w + 4));
    // a two-section board numbers each section from 1 again, under a "SECTION-2 'HLA'" line
    const runs = (ns: TBox[]) => ns.reduce<TBox[][]>((acc, n) => { const r = acc[acc.length - 1]; if (r && Number(n.str.trim()) > Number(r[r.length - 1]!.str.trim())) r.push(n); else acc.push([n]); return acc; }, []);
    const rl = runs(nL), rr = runs(nR), info = meta(boxes, L, bottom, x0, x1);
    let top = L.y + L.h;
    for (let i = 0; i < Math.max(rl.length, rr.length); i++) {
      const a = rl[i] ?? [], b = rr[i] ?? [], ns = [...a, ...b];
      if (!ns.length) continue;
      const first = Math.min(...ns.map((n) => n.y)), last = Math.max(...ns.map((n) => n.y + n.h));
      const label = boxes.filter((t) => /^SECTION\b/i.test(t.str.trim()) && t.y >= top - 2 && t.y < first && t.x >= x0 && t.x < x1).sort((p, q) => q.y - p.y)[0];
      const t0 = label ? label.y + label.h : top;
      const circuits = [...side(a, tL, x0, lDesc1, t0, last), ...side(b, tR, rDesc0, x1, t0, last)].sort((p, q) => p.ckt - q.ckt);
      top = last + 1;
      if (!circuits.length) continue;
      const sec = label?.str.match(/['"`]([^'"`]+)['"`]/)?.[1]?.trim();
      const many = Math.max(rl.length, rr.length) > 1;
      out.push({ ...info, name: sec ?? (many ? `${info.name} section ${i + 1}` : info.name), circuits, at: { x: L.x, y: i ? first : L.y } });
    }
  }
  return out;
}

/** Breakers to buy for a schedule: count by size and pole, leaving out spaces (a spare is a breaker). Multi-pole breakers count once. */
export function breakerList(p: PanelSchedule): { size: string; count: number }[] {
  const m = new Map<string, number>();
  for (const c of p.circuits) { if (c.space || !c.trip) continue; const k = `${c.trip}A ${c.poles || 1}P`; m.set(k, (m.get(k) ?? 0) + 1); }
  return [...m].map(([size, count]) => ({ size, count })).sort((a, b) => parseInt(a.size) - parseInt(b.size) || a.size.localeCompare(b.size));
}
