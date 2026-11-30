import type { Pt } from "./measure";
import type { TBox } from "./textboxes";

/** A circuit label such as "LP-1/12", "LP1-12", "A 12,14" or a bare home-run destination such as "LP-30". */
export type CircuitLabel = { panel: string; circuits: number[] };

const PANEL = "[A-Z]{1,4}-?\\d{0,2}[A-Z]?";
const CIRCUITS = "\\d{1,2}(?:\\s*[,&/]\\s*\\d{1,2})*";
const WITH = new RegExp(`^(${PANEL})\\s*[-/ :.,]\\s*(${CIRCUITS})$`);
const BARE = new RegExp(`^(${PANEL.replace("\\d{0,2}", "\\d{1,2}")})$`);

export function parseCircuitLabel(raw: string): CircuitLabel | null {
  const s = raw.trim().toUpperCase().replace(/[“”"]/g, "");
  if (!s || s.length > 14) return null;
  const m = WITH.exec(s);
  // "LP-30" is a panel name (a home-run destination); only a panel that already has its own number, or a slash/space/comma, reads as panel + circuit.
  if (m && /^[A-Z]+-\d{1,2}$/.test(s) && !/\d/.test(m[1]!.replace(/-$/, ""))) return { panel: s, circuits: [] };
  if (m) return { panel: m[1]!.replace(/-$/, ""), circuits: m[2]!.split(/[,&/]/).map((n) => Number(n.trim())).filter((n) => n > 0 && n <= 84) };
  const b = BARE.exec(s);
  return b && /\d/.test(b[1]!) ? { panel: b[1]!, circuits: [] } : null;
}

export type LabeledDevice = { at: Pt; label: CircuitLabel | null; raw: string | null };

/** Pairs each device with the nearest text on the sheet that reads as a circuit label (within `maxDist` page units). */
export function attachLabels(devices: Pt[], boxes: TBox[], maxDist = 36): LabeledDevice[] {
  const cands = boxes.map((b) => ({ b, l: parseCircuitLabel(b.str) })).filter((c): c is { b: TBox; l: CircuitLabel } => !!c.l && c.l.circuits.length > 0);
  return devices.map((d) => {
    let best: { b: TBox; l: CircuitLabel } | null = null, bd = maxDist;
    for (const c of cands) {
      const cx = Math.max(c.b.x, Math.min(d.x, c.b.x + c.b.w)), cy = Math.max(c.b.y, Math.min(d.y, c.b.y + c.b.h)), dist = Math.hypot(cx - d.x, cy - d.y);
      if (dist < bd) { bd = dist; best = c; }
    }
    return { at: d, label: best?.l ?? null, raw: best?.b.str.trim() ?? null };
  });
}

/** Where each named panel is drawn: text that is exactly the panel's name. Names come from the labels found on devices. */
export function panelSpots(boxes: TBox[], names: Iterable<string>): Map<string, Pt[]> {
  const out = new Map<string, Pt[]>();
  const want = new Set([...names].map((n) => n.toUpperCase()));
  for (const b of boxes) {
    const t = b.str.trim().toUpperCase();
    if (want.has(t)) out.set(t, [...(out.get(t) ?? []), { x: b.x + b.w / 2, y: b.y + b.h / 2 }]);
  }
  return out;
}

/** Counts per panel and circuit, from labeled devices. Unlabeled devices are returned separately. */
export function circuitSummary(ds: LabeledDevice[]): { rows: { panel: string; circuit: number; devices: number }[]; unlabeled: number } {
  const m = new Map<string, number>();
  let unlabeled = 0;
  for (const d of ds) {
    if (!d.label) { unlabeled++; continue; }
    for (const c of d.label.circuits) m.set(`${d.label.panel}#${c}`, (m.get(`${d.label.panel}#${c}`) ?? 0) + 1);
  }
  const rows = [...m.entries()].map(([k, devices]) => { const [panel, c] = k.split("#"); return { panel: panel!, circuit: Number(c), devices }; });
  rows.sort((a, b) => a.panel.localeCompare(b.panel) || a.circuit - b.circuit);
  return { rows, unlabeled };
}
