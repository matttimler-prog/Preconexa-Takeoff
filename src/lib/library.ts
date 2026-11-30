/**
 * Saved prints and takeoffs in this browser (IndexedDB), so work survives closing the tab, works without a connection,
 * and can be picked up again from the start screen. Nothing here leaves the device.
 */
import type { Takeoff } from "./takeoff";
import type { TitleBlock } from "./titleblock";

/** The Preconexa job this takeoff was saved to, if any. */
export type JobLink = { id: string; name: string };
export type SavedEntry = { key: string; name: string; size: number; savedAt: string; items: number; titleBlock: TitleBlock | null; job: JobLink | null };
export type SavedRecord = SavedEntry & { takeoff: Takeoff };

const DB = "preconexa-takeoff", VERSION = 1, TAKEOFFS = "takeoffs", PDFS = "pdfs";

/** The key a takeoff is saved under: the same print (name and size) opens the same takeoff. */
export const keyFor = (name: string, size: number) => `preconexa.takeoff.v1:${name}:${size}`;

function openDb(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    if (typeof indexedDB === "undefined") { rej(new Error("This browser can't save takeoffs.")); return; }
    const r = indexedDB.open(DB, VERSION);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains(TAKEOFFS)) d.createObjectStore(TAKEOFFS, { keyPath: "key" });
      if (!d.objectStoreNames.contains(PDFS)) d.createObjectStore(PDFS);
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

async function run<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const d = await openDb();
  return new Promise<T>((res, rej) => {
    const t = d.transaction(store, mode), q = fn(t.objectStore(store));
    t.oncomplete = () => { d.close(); res(q.result as T); };
    t.onerror = () => { d.close(); rej(t.error); };
    t.onabort = () => { d.close(); rej(t.error); };
  });
}

/** Ask the browser not to clear saved prints when space runs low. Harmless if it says no. */
export async function askToKeep(): Promise<boolean> {
  try { return (await navigator.storage?.persist?.()) ?? false; } catch { return false; }
}

export async function savePdf(key: string, bytes: Uint8Array): Promise<boolean> {
  try { await run(PDFS, "readwrite", (s) => s.put(bytes, key)); return true; } catch { return false; }
}

export async function loadPdf(key: string): Promise<Uint8Array | null> {
  try { const v = await run<unknown>(PDFS, "readonly", (s) => s.get(key)); return v instanceof Uint8Array ? v : v instanceof ArrayBuffer ? new Uint8Array(v) : null; } catch { return null; }
}

export async function saveTakeoff(rec: SavedRecord): Promise<boolean> {
  try { await run(TAKEOFFS, "readwrite", (s) => s.put(rec)); return true; } catch { return false; }
}

export async function loadTakeoff(key: string): Promise<SavedRecord | null> {
  try { return (await run<SavedRecord | undefined>(TAKEOFFS, "readonly", (s) => s.get(key))) ?? null; } catch { return null; }
}

/** Everything saved in this browser, newest first (without the markups, so the list is quick). */
export async function listSaved(): Promise<SavedEntry[]> {
  let all: SavedRecord[] = [];
  try { all = (await run<SavedRecord[]>(TAKEOFFS, "readonly", (s) => s.getAll())) ?? []; } catch { return []; }
  return all
    .map((r) => ({ key: r.key, name: r.name, size: r.size, savedAt: r.savedAt, items: r.items, titleBlock: r.titleBlock ?? null, job: r.job ?? null }))
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

export async function hasPdf(key: string): Promise<boolean> {
  try { return (await run<number>(PDFS, "readonly", (s) => s.count(key))) > 0; } catch { return false; }
}

export async function removeSaved(key: string): Promise<boolean> {
  try { await run(TAKEOFFS, "readwrite", (s) => s.delete(key)); await run(PDFS, "readwrite", (s) => s.delete(key)); return true; } catch { return false; }
}

/** Count of markups that carry a quantity (what the start screen shows). */
export const itemCount = (t: Takeoff) => t.measurements.filter((m) => m.kind !== "markup").length;
