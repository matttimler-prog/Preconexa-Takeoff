import type { CLayout, CPanel, CXfmr } from "./types";
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
/** One-line diagram of the service: utility, main, feeders, transformers and panels, laid out as a tree. */
export function oneLineSvg(l: CLayout, title: string): string {
  type N = { kind: "p" | "x"; p?: CPanel; x?: CXfmr; kids: N[]; w: number; cx: number; y: number };
  const seen = new Set<string>();
  const kids = (id: string): N[] => [...l.xfmrs.filter((t) => t.fedFrom === id).map((t): N => ({ kind: "x", x: t, kids: [], w: 1, cx: 0, y: 0 })), ...l.panels.filter((p) => p.fedFrom === id).map((p): N => ({ kind: "p", p, kids: [], w: 1, cx: 0, y: 0 }))].filter((n) => { const k = n.p?.id ?? n.x!.id; if (seen.has(k)) return false; seen.add(k); return true; });
  const grow = (n: N): N => { n.kids = kids(n.p?.id ?? n.x!.id).map(grow); n.w = Math.max(1, n.kids.reduce((s, k) => s + k.w, 0)); return n; };
  const roots = kids("service").map(grow), CW = 230, RH = 170, total = Math.max(1, roots.reduce((s, r) => s + r.w, 0));
  let depth = 0; const place = (n: N, x: number, d: number) => { n.cx = (x + n.w / 2) * CW; n.y = 150 + d * RH; depth = Math.max(depth, d); let k = x; for (const c of n.kids) { place(c, k, d + 1); k += c.w; } };
  let x = 0; for (const r of roots) { place(r, x, 0); x += r.w; }
  const W = Math.max(520, total * CW + 20), H = 150 + (depth + 1) * RH, out: string[] = [];
  const T = (tx: number, ty: number, s: string, z = 11, b = false, a = "start") => out.push(`<text x="${tx}" y="${ty}" font-size="${z}" font-weight="${b ? 700 : 400}" text-anchor="${a}">${esc(s)}</text>`);
  const L = (x1: number, y1: number, x2: number, y2: number, w = 1.6) => out.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#111" stroke-width="${w}"/>`);
  const brk = (bx: number, by: number, s: string) => { out.push(`<rect x="${bx - 6}" y="${by - 9}" width="12" height="18" fill="#fff" stroke="#111" stroke-width="1.4"/>`); T(bx + 11, by + 4, s, 10); };
  const wrap = (s: string) => { const i = s.indexOf(", "); return i > 0 && s.length > 30 ? [s.slice(0, i + 1), s.slice(i + 2)] : [s]; };
  const draw = (n: N) => {
    const { cx, y } = n;
    if (n.p) { const p = n.p, big = p.role === "main", w = big ? 150 : 104;
      out.push(`<rect x="${cx - w / 2}" y="${y}" width="${w}" height="46" fill="#fff" stroke="#111" stroke-width="${big ? 2.6 : 1.8}"/>`);
      T(cx, y + 18, p.name, 14, true, "middle"); T(cx, y + 34, `${p.busAmps} A, ${p.system} V`, 10, false, "middle"); T(cx + w / 2 + 6, y + 14, `${(p.demandVA / 1000).toFixed(1)} kVA`, 10); T(cx + w / 2 + 6, y + 27, `${Math.round(p.feederAmps)} A demand`, 10); if (p.mlo) T(cx + w / 2 + 6, y + 40, "MLO", 10);
    } else { const t = n.x!; out.push(`<circle cx="${cx}" cy="${y + 14}" r="13" fill="#fff" stroke="#111" stroke-width="1.8"/><circle cx="${cx}" cy="${y + 32}" r="13" fill="none" stroke="#111" stroke-width="1.8"/>`); T(cx + 20, y + 16, `${t.name}  ${t.kva} kVA`, 13, true); T(cx + 20, y + 31, "480 V delta to 208Y/120 V", 10); T(cx + 20, y + 44, `${(t.loadVA / 1000).toFixed(1)} kVA load`, 10); }
    if (n.kids.length) { const by = y + 62; L(cx, y + 45, cx, by); if (n.kids.length > 1) L(n.kids[0].cx, by, n.kids[n.kids.length - 1].cx, by, 3);
      for (const k of n.kids) { L(k.cx, by, k.cx, k.y + (k.x ? 1 : 0));
        if (n.p && !(k.p && k.p.mlo)) brk(k.cx, by + 24, `${k.p ? k.p.mainAmps : k.x!.primaryOcp} A 3P`);
        const f = k.x ? k.x.primaryWire : n.x ? n.x.secondaryWire : k.p!.feeder; wrap(f).forEach((s, i) => T(k.cx + 11, by + 48 + i * 13, s, 9.5)); draw(k); } }
  };
  for (const r of roots) { out.push(`<circle cx="${r.cx}" cy="34" r="15" fill="#fff" stroke="#111" stroke-width="1.6"/>`); T(r.cx, 38, "M", 13, true, "middle"); T(r.cx + 24, 30, `Utility service, ${l.assumptions.service} V, 3-phase, 4-wire`, 11, true); L(r.cx, 49, r.cx, r.y); brk(r.cx, 100, `${r.p?.mainAmps ?? ""} A main`); wrap(r.p?.feeder ?? "").forEach((s, i) => T(r.cx + 24, 62 + i * 13, s, 9.5)); draw(r); }
  T(12, H - 12, `${title}: one-line diagram for planning. Fault current, grounding and selective coordination are not calculated.`, 10);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="Arial, sans-serif" fill="#111"><rect width="${W}" height="${H}" fill="#fff"/>${out.join("")}</svg>`;
}
