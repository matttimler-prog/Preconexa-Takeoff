/**
 * Hand-off to a Preconexa window that embeds this tool in an iframe.
 * We only ever post to an origin on the allow-list, never "*".
 */
import type { Takeoff } from "./takeoff";
import { cleanAssemblies } from "./strut";
import { cleanPhoto } from "./photo/project";
import { cleanStudy } from "./arc/study";

export const EMBED_MESSAGE = "preconexa-takeoff:export";

const ALLOWED = [
  /^https:\/\/app\.preconexa\.com$/,
  /^https:\/\/([a-z0-9-]+\.)*preconexa\.com$/,
  /^https:\/\/[a-z0-9-]+\.lovable\.app$/,
  /^https:\/\/[a-z0-9-]+\.vercel\.app$/,
  /^http:\/\/localhost(:\d+)?$/,
];

export function allowedParentOrigin(origin: string | null | undefined): string | null {
  if (!origin) return null;
  return ALLOWED.some((r) => r.test(origin)) ? origin : null;
}

/** Origin of the embedding page, from the browser's ancestor list or the referrer. Null when not embedded or not allowed. */
export function parentOrigin(w: { parent: unknown; location: { ancestorOrigins?: ArrayLike<string> } }, self: unknown, referrer: string): string | null {
  if (w.parent === self) return null;
  const anc = w.location.ancestorOrigins?.[0];
  if (anc) return allowedParentOrigin(anc);
  try { return allowedParentOrigin(new URL(referrer).origin); } catch { return null; }
}

/** The tool tells Preconexa it is loaded and listening (embedded, or in a window Preconexa opened). */
export const READY_MESSAGE = "preconexa-takeoff:ready";
/** Preconexa asks the tool to reopen a saved takeoff. */
export const OPEN_MESSAGE = "preconexa-takeoff:open";
/** Where "Send to Preconexa" goes when the tool runs on its own (offline copy). */
export const DEFAULT_APP_ORIGIN = "https://app.preconexa.com";

/** The Preconexa address to send to: app.preconexa.com unless `?app=` names another allowed Preconexa address (for test versions). */
export function appOrigin(search: string): string {
  try {
    const a = new URLSearchParams(search).get("app");
    if (a) { const o = new URL(a).origin; if (allowedParentOrigin(o) && !o.startsWith("http://")) return o; }
  } catch { /* fall through */ }
  return DEFAULT_APP_ORIGIN;
}

export type OpenRequest = { takeoff: Takeoff; file: { name: string; size: number } | null; job: { id: string; name: string } | null };

/** A reopen request from Preconexa: only from the expected window and origin, and only a well-formed takeoff. */
export function acceptOpenMessage(ev: { origin: string; source: unknown; data: unknown }, from: unknown, origin: string | null): OpenRequest | null {
  if (!origin || ev.origin !== origin || !from || ev.source !== from) return null;
  const d = ev.data as Record<string, unknown> | null;
  if (!d || typeof d !== "object" || d["type"] !== OPEN_MESSAGE) return null;
  const t = d["takeoff"] as Record<string, unknown> | null;
  if (!t || typeof t !== "object" || !Array.isArray(t["layers"]) || !(t["layers"] as unknown[]).length || !Array.isArray(t["measurements"]) || !t["feetPerUnit"] || typeof t["feetPerUnit"] !== "object") return null;
  const f = d["file"] as Record<string, unknown> | null;
  const file = f && typeof f === "object" && typeof f["name"] === "string" && typeof f["size"] === "number" ? { name: (f["name"] as string).slice(0, 300), size: f["size"] as number } : null;
  const j = d["job"] as Record<string, unknown> | null;
  const job = j && typeof j === "object" && typeof j["id"] === "string" && typeof j["name"] === "string" ? { id: j["id"] as string, name: (j["name"] as string).slice(0, 200) } : null;
  if (t["photo"]) t["photo"] = cleanPhoto(t["photo"]) ?? undefined; if (t["arc"]) t["arc"] = cleanStudy(t["arc"]) ?? undefined;
  if (t["strut"]) { const st = t["strut"] as Record<string, unknown>; t["strut"] = { assemblies: cleanAssemblies(st["assemblies"]), addToPdf: st["addToPdf"] !== false }; }
  return { takeoff: t as unknown as OpenRequest["takeoff"], file, job };
}

/** The tool asks the embedding Preconexa page to run one assistant request through the organization's AI connection. */
export const AI_REQUEST = "preconexa-takeoff:ai-request";
/** Preconexa's answer to an AI_REQUEST. */
export const AI_REPLY = "preconexa-takeoff:ai-reply";
export type AiWire = { role: "system" | "user" | "assistant"; content: string };

/** An assistant reply, only from the embedding window and origin, with the id of a request we sent. */
export function acceptAiReply(ev: { origin: string; source: unknown; data: unknown }, from: unknown, origin: string | null): { id: string; text?: string; error?: string } | null {
  if (!origin || ev.origin !== origin || !from || ev.source !== from) return null;
  const d = ev.data as Record<string, unknown> | null;
  if (!d || typeof d !== "object" || d["type"] !== AI_REPLY || typeof d["id"] !== "string") return null;
  const text = typeof d["text"] === "string" ? (d["text"] as string).slice(0, 60000) : undefined;
  const error = typeof d["error"] === "string" ? (d["error"] as string).slice(0, 500) : undefined;
  if (text === undefined && error === undefined) return null;
  return { id: d["id"] as string, text, error };
}
