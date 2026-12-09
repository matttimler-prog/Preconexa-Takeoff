import type { Circuit } from "./types";

/**
 * Panel directory. Two-column panel: slots 1, 3, 5 ... run down the left, 2, 4, 6 ... down the right.
 * A two-pole breaker takes two vertically adjacent slots on one side (for example 1 and 3).
 */
export type Slot = { n: number; circuitId: string | null; label: string; amps: number | null; protection: string; poles: 1 | 2; continued: boolean };
export type DirectoryRow = { row: number; left: Slot; right: Slot };
export type Directory = { slots: Slot[]; rows: DirectoryRow[]; spaces: number; used: number; spare: number };

const empty = (n: number): Slot => ({ n, circuitId: null, label: "", amps: null, protection: "", poles: 1, continued: false });

export function buildDirectory(circuits: Circuit[], spaces: number): Directory {
  const total = Math.max(spaces, 2 * Math.ceil((circuits.reduce((s, c) => s + c.poles, 0)) / 2));
  const slots: Slot[] = Array.from({ length: total }, (_, i) => empty(i + 1));
  const free = (n: number) => n <= total && slots[n - 1].circuitId === null;
  const take = (c: Circuit, ns: number[]) => ns.forEach((n, i) => { slots[n - 1] = { n, circuitId: c.id, label: c.name, amps: c.amps, protection: c.protection, poles: c.poles, continued: i > 0 }; });
  // Two-pole first (largest first) at the top, then single-pole in circuit order.
  const two = circuits.filter((c) => c.poles === 2).sort((a, b) => b.amps - a.amps);
  for (const c of two) {
    for (let r = 1; r < total; r++) {
      const l = 2 * r - 1, rt = 2 * r;
      if (free(l) && free(l + 2)) { take(c, [l, l + 2]); break; }
      if (free(rt) && free(rt + 2)) { take(c, [rt, rt + 2]); break; }
    }
  }
  const one = circuits.filter((c) => c.poles === 1);
  let n = 1;
  for (const c of one) { while (n <= total && !free(n)) n++; if (n <= total) take(c, [n]); }
  const rows: DirectoryRow[] = [];
  for (let r = 1; r <= total / 2; r++) rows.push({ row: r, left: slots[2 * r - 2], right: slots[2 * r - 1] });
  const used = slots.filter((s) => s.circuitId).length;
  return { slots, rows, spaces: total, used, spare: total - used };
}

/** Plain text directory for printing or pasting onto the panel door. */
export function directoryText(d: Directory): string {
  const cell = (s: Slot) => (s.circuitId ? (s.continued ? "  ↓ (2-pole)" : `${s.amps}A ${s.label}${s.protection && s.protection !== "Standard" ? ` [${s.protection}]` : ""}`) : "SPARE");
  return d.rows.map((r) => `${String(r.left.n).padStart(2)}  ${cell(r.left).padEnd(48)} | ${String(r.right.n).padStart(2)}  ${cell(r.right)}`).join("\n");
}
