/** Backup and restore of everything saved on this device (takeoffs and, optionally, the prints) as one zip. */
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { listSaved, loadPdf, loadTakeoff, savePdf, saveTakeoff, type SavedRecord } from "./library";

export const BACKUP_SCHEMA = "preconexa-takeoff-backup/1";
type Manifest = { schema: string; createdAt: string; entries: { key: string; name: string; hasPdf: boolean }[] };

export const safePart = (s: string) => s.replace(/[^\w.\- ]+/g, "_").slice(0, 80) || "takeoff";

/** Pure: pack records and print bytes into a zip. */
export function packBackup(records: SavedRecord[], pdfs: Record<string, Uint8Array | null>, now = new Date()): Uint8Array {
  const files: Record<string, Uint8Array> = {};
  const entries: Manifest["entries"] = [];
  records.forEach((r, i) => {
    const base = `${String(i + 1).padStart(3, "0")}-${safePart(r.name.replace(/\.pdf$/i, ""))}`;
    files[`${base}.takeoff.json`] = strToU8(JSON.stringify(r));
    const pdf = pdfs[r.key];
    if (pdf) files[`${base}.pdf`] = pdf;
    entries.push({ key: r.key, name: r.name, hasPdf: Boolean(pdf) });
  });
  files["manifest.json"] = strToU8(JSON.stringify({ schema: BACKUP_SCHEMA, createdAt: now.toISOString(), entries } satisfies Manifest));
  return zipSync(files, { level: 0 });
}

/** Pure: read a backup zip. Returns null when it isn't one of ours. */
export function unpackBackup(bytes: Uint8Array): { records: SavedRecord[]; pdfs: Record<string, Uint8Array> } | null {
  let files: Record<string, Uint8Array>;
  try { files = unzipSync(bytes); } catch { return null; }
  const m = files["manifest.json"]; if (!m) return null;
  try { if ((JSON.parse(strFromU8(m)) as Manifest).schema !== BACKUP_SCHEMA) return null; } catch { return null; }
  const records: SavedRecord[] = []; const pdfs: Record<string, Uint8Array> = {};
  for (const [name, data] of Object.entries(files)) {
    if (!name.endsWith(".takeoff.json")) continue;
    try {
      const r = JSON.parse(strFromU8(data)) as SavedRecord;
      if (!r || typeof r.key !== "string" || typeof r.name !== "string" || !r.takeoff) continue;
      records.push(r);
      const pdf = files[name.replace(/\.takeoff\.json$/, ".pdf")]; if (pdf) pdfs[r.key] = pdf;
    } catch { /* skip a damaged entry, keep the rest */ }
  }
  return { records, pdfs };
}

/** Browser: gather everything saved on this device. */
export async function exportEverything(withPrints: boolean): Promise<{ bytes: Uint8Array; count: number }> {
  const recs: SavedRecord[] = []; const pdfs: Record<string, Uint8Array | null> = {};
  for (const e of await listSaved()) { const r = await loadTakeoff(e.key); if (!r) continue; recs.push(r); pdfs[r.key] = withPrints ? await loadPdf(r.key) : null; }
  return { bytes: packBackup(recs, pdfs), count: recs.length };
}

/** Browser: put a backup back. Existing takeoffs with the same key are replaced by the backup copy. */
export async function restoreEverything(bytes: Uint8Array): Promise<number | null> {
  const u = unpackBackup(bytes); if (!u) return null;
  let n = 0;
  for (const r of u.records) { if (await saveTakeoff(r)) { n++; const p = u.pdfs[r.key]; if (p) await savePdf(r.key, p); } }
  return n;
}
