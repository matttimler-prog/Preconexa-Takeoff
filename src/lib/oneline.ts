import type { TBox } from "./textboxes";

/**
 * Reading a commercial one-line diagram from its text: feeder callouts ("2 SETS: 3#1/0, 1#3 GND IN 2" C."), breakers
 * ("200A/3P") and the loads they feed ("RTU-1" over "(58.0 KVA)"), paired by row the way the diagram lays them out.
 */
export type Wire = { count: number; size: string; material: "CU" | "AL"; ground: boolean };
export type Feeder = { sets: number; wires: Wire[]; conduit: string | null; text: string };
export type OneLineRow = { breaker: string; load: string | null; kva: number | null; feeder: Feeder | null; factoryWired: boolean; at: { x: number; y: number } };

const SIZE = String.raw`(\d\/0|\d{3}(?:\s*KCMIL)?|\d{1,2})`;

/** Parses one feeder callout. Returns null when the text names no conductors. */
export function parseFeeder(text: string): Feeder | null {
  const t = text.toUpperCase().replace(/\s+/g, " ");
  // a P, N or G right after the size marks phase, neutral or ground ("3#3/0P+1#3/0N+1#4G")
  const re = new RegExp(String.raw`(\d+)\s*#\s*${SIZE}\s*([PNG](?![A-Z]))?\s*(AL|CU|COPPER|ALUMINUM)?[^,&#]*?(GND|GROUND|EGC)?(?=\s*(?:,|&|IN\b|$|#|\d+\s*#))`, "g");
  const wires: Wire[] = [];
  for (const m of t.matchAll(re)) {
    const mat = /AL/.test(m[4] ?? "") ? "AL" : "CU";
    wires.push({ count: Number(m[1]), size: m[2]!.replace(/\s*KCMIL/, ""), material: mat, ground: !!m[5] || m[3] === "G" });
  }
  if (!wires.length) return null;
  // a material written once after the bracketed set ("7(3#750+1#750N)4"C AL") covers every wire in it
  if (/\)\s*(AL|ALUMINUM)\b|\bC\s+AL\b|"\s*C?\s*AL\s*$/.test(t) && !/#[^#]*\b(CU|COPPER)\b/.test(t)) for (const w of wires) w.material = "AL";
  // a material named once ("4#500 AL") covers the set; a ground with no material is copper
  const sets = Number(/(\d+)\s*SETS?\b/.exec(t)?.[1] ?? /^(\d+)\s*\(/.exec(t)?.[1] ?? 1);
  const conduit = /IN\s+(\d+(?:-\d\/\d)?|\d\/\d)\s*(?:"|IN\.?)\s*(?:C\b|C\.|CONDUIT|EMT|PVC|RMC|GRC)?/.exec(t)?.[1]
    ?? /\)\s*(?:AL|CU)?\s*(\d+(?:[- ]\d\/\d)?|\d\/\d)\s*"/.exec(t)?.[1]?.replace(" ", "-") ?? null;
  return { sets, wires, conduit, text: text.trim() };
}

/** Material per foot of run: conductor feet by size and the conduit feet. */
export function perFoot(f: Feeder): { item: string; ft: number }[] {
  const out = new Map<string, number>();
  for (const w of f.wires) { const k = `#${w.size} ${w.material}${w.ground ? " ground" : ""}`; out.set(k, (out.get(k) ?? 0) + w.count * f.sets); }
  if (f.conduit) out.set(`${f.conduit}" conduit`, f.sets);
  return [...out].map(([item, ft]) => ({ item, ft }));
}

export const feederText = (f: Feeder) => `${f.sets > 1 ? `${f.sets} sets of ` : ""}${f.wires.map((w) => `${w.count} #${w.size}${w.material === "AL" ? " AL" : ""}${w.ground ? " ground" : ""}`).join(" + ")}${f.conduit ? ` in ${f.conduit}" conduit` : ""}`;

/** Breaker rows of a one-line: each breaker with the feeder on its row and the load named to its right. */
export function readOneLine(boxes: TBox[]): { rows: OneLineRow[]; feeders: (Feeder & { x: number; y: number })[] } {
  // join a callout broken over two lines ("... 4#500 AL 'XHHW'" / "IN 3-1/2" CONDUIT.")
  const used = new Set<TBox>();
  const feeders: (Feeder & { x: number; y: number })[] = [];
  // a feeder schedule's conductor column ("3 # 1/0" stacked down a table) is a lookup, not a feeder on the diagram
  const lone = (b: TBox) => /^\d+\s*#\s*[\d/]+(\s*(KCMIL|\((CU|AL)\)))?$/i.test(b.str.trim());
  const inTable = (b: TBox) => lone(b) && boxes.filter((c) => c !== b && lone(c) && Math.abs(c.x - b.x) < 3).length >= 3;
  for (const b of boxes) {
    if (used.has(b) || !/#\s*\d/.test(b.str) || /GROUND$|BUSMANN|CAT\./i.test(b.str.trim()) || /\bINDICATES\b|=/i.test(b.str) || inTable(b)) continue;
    let text = b.str;
    if (!/\bIN\s+\d/i.test(text)) {
      const nx = boxes.find((c) => c !== b && Math.abs(c.x - b.x) < 4 && c.y > b.y && c.y - b.y < 2 * b.h && /^IN\s+\d/i.test(c.str.trim()));
      if (nx) { text += " " + nx.str; used.add(nx); }
    }
    const f = parseFeeder(text); if (f) feeders.push({ ...f, x: b.x, y: b.y + b.h / 2 });
  }
  const kvas = boxes.filter((b) => /^\(\s*[\d.]+\s*KVA\s*\)$/i.test(b.str.trim()));
  const loads = kvas.map((k) => ({ k, name: boxes.find((c) => Math.abs(c.x - k.x) < 4 && k.y - c.y > 0 && k.y - c.y < 2 * k.h) })).filter((l) => l.name);
  const rows: OneLineRow[] = [];
  for (const b of boxes) {
    const m = /^(\d{2,4})\s*A\s*\/\s*([123])\s*P$/i.exec(b.str.trim()); if (!m) continue;
    const cy = b.y + b.h / 2;
    const fd = feeders.filter((f) => f.x > b.x && Math.abs(f.y - cy) < 1.2 * b.h).sort((p, q) => p.x - q.x)[0] ?? null;
    const fw = boxes.some((c) => c.x > b.x && c.x - b.x < 250 && Math.abs(c.y + c.h / 2 - cy) < 1.2 * b.h && /FACTORY WIRED/i.test(c.str));
    const ld = loads.filter((l) => l.name!.x > b.x + 100 && l.name!.y - b.y > -b.h && l.name!.y - b.y < 4 * b.h).sort((p, q) => Math.abs(p.name!.y - b.y) - Math.abs(q.name!.y - b.y))[0];
    rows.push({ breaker: `${m[1]}A/${m[2]}P`, load: ld ? ld.name!.str.trim().replace(/[`'"]/g, "") : null, kva: ld ? Number(/[\d.]+/.exec(ld.k.str)![0]) : null, feeder: fd ? (({ x: _x, y: _y, ...f }) => f)(fd) : null, factoryWired: fw, at: { x: b.x, y: cy } });
  }
  rows.sort((a, b) => a.at.y - b.at.y);
  return { rows, feeders };
}

/**
 * A run written the way an estimator lists it, conduit first: 2" EMT 3-3/0+#6Grd, (2) 2" EMT w/ (3) 1/0 +#3 Grd in each run,
 * 3/4" 4#12+Grd, 1" 12#10's+Grd, (4) 3-1/2" PVC w/ (4) 500 AL. Falls back to the one-line callout form (3#3/0 & 1#6 GND IN 2" C.).
 * A ground written with no size ("+Grd", "+IG") is taken as the size of the smallest other conductor.
 */
export function parseRun(text: string): Feeder | null {
  const t = text.toUpperCase().replace(/[’`]/g, "'").replace(/\s+/g, " ").trim();
  const lead = /^(?:\((\d+)\)\s*)?(\d+-\d\/\d|\d\/\d|\d{1,2})\s*(?:"|''|'|IN\.?)\s*(EMT|PVC|GRC|RMC|IMC|ENT|CONDUIT|C\b)?/.exec(t);
  if (!lead) return parseFeeder(text);
  const sets = Number(lead[1] ?? 1), conduit = lead[2]!;
  let rest = t.slice(lead[0].length);
  const SZ = String.raw`(\d\/0|\d{3}|\d{1,2})`;
  const wires: Wire[] = [];
  const take = (re: RegExp, f: (m: RegExpExecArray) => Wire | null) => {
    rest = rest.replace(re, (...a) => { const m = a.slice(0, -2) as unknown as RegExpExecArray; const w = f(m); if (w) wires.push(w); return " "; });
  };
  const mat = (s: string | undefined) => (/AL/.test(s ?? "") ? "AL" : "CU") as Wire["material"];
  const gnd = (s: string | undefined) => /G(RD|ND|ROUND)?\b|EGC/.test(s ?? "");
  // (3) 1/0, (3) #8, (4) 500 AL
  take(new RegExp(String.raw`\((\d+)\)\s*#?\s*${SZ}(?!\d)\s*(AL|CU)?\s*(GRD|GND|GROUND|G\b)?`, "g"), (m) => ({ count: +m[1]!, size: m[2]!, material: mat(m[3]), ground: gnd(m[4]) }));
  // 4#12, 8 #12, 12#10's, 1#6 GND
  take(new RegExp(String.raw`(\d+)\s*#\s*${SZ}(?!\d)(?:'S)?\s*(AL|CU)?\s*(GRD|GND|GROUND|G\b)?`, "g"), (m) => ({ count: +m[1]!, size: m[2]!, material: mat(m[3]), ground: gnd(m[4]) }));
  // 3-3/0, 3-500
  take(new RegExp(String.raw`\b(\d)-(\d\/0|\d{3})\b\s*(AL|CU)?`, "g"), (m) => ({ count: +m[1]!, size: m[2]!, material: mat(m[3]), ground: false }));
  // #6GRD, #10 Grd: one ground
  take(new RegExp(String.raw`#\s*${SZ}(?!\d)\s*(AL|CU)?\s*(GRD|GND|GROUND|G\b)`, "g"), (m) => ({ count: 1, size: m[1]!, material: mat(m[2]), ground: true }));
  if (!wires.length) return null;
  // + Grd / + IG with no size: one more conductor the size of the smallest
  const rank = (s: string) => (/\/0/.test(s) ? 100 + +s[0]! : +s >= 100 ? 1000 + +s : -+s);
  const small = wires.reduce((a, w) => (rank(w.size) < rank(a.size) ? w : a)).size;
  for (const m of rest.matchAll(/\+\s*(IG|GRD|GND|GROUND)\b/g)) wires.push({ count: 1, size: small, material: "CU", ground: true });
  return { sets, wires, conduit, text: text.trim() };
}
