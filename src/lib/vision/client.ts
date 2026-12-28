/**
 * Asking Preconexa's AI connection to look at a picture of a print.
 *
 * The request goes to the Preconexa page this tool is embedded in, the same way the Residential assistant's questions do. Preconexa runs it
 * on the organization's connection and counts it against the monthly allowance. No key is ever held here.
 *
 * The picture request is its own message type on purpose: a Preconexa version that does not know it stays silent, instead of
 * answering the words without having seen the picture. `visionReady` tells the two apart.
 */
import { parentOrigin } from "../embed";

export const VISION_PING = "preconexa-takeoff:vision-ping";
export const VISION_PONG = "preconexa-takeoff:vision-pong";
export const VISION_REQUEST = "preconexa-takeoff:vision-request";
export const VISION_REPLY = "preconexa-takeoff:vision-reply";

export type VisionMime = "image/jpeg" | "image/png" | "image/webp";
export type VisionImage = { mime: VisionMime; base64: string };
export type VisionErrorCode = "not-connected" | "limit" | "unreadable" | "timeout" | "too-big" | "failed";

/** `costUsd` is set when an answer came back and was paid for but could not be used. */
export class VisionError extends Error {
  constructor(public code: VisionErrorCode, message: string, public costUsd: number | null = null) { super(message); this.name = "VisionError"; }
}

/** Preconexa refuses more than this; checked here first so the person gets a plain message. */
export const MAX_IMAGES = 4;
export const MAX_IMAGE_BASE64 = 2_000_000;
export const MAX_PROMPT = 12_000;
export const MAX_ANSWER_TOKENS = 8_000;

const NOT_CONNECTED = "Open this tool from the Takeoff page inside Preconexa, signed in, to have AI look at a print.";
const NOT_SUPPORTED = "This Preconexa version can't look at pictures yet.";

/** What Preconexa says about itself. `company` keeps what is learned on this device apart for each company; `left` is requests left this month, when known. */
export type VisionStatus = { ready: boolean; reason: string | null; company: string | null; left: number | null };

/** The window we are embedded in and its allowed origin, or null. */
function host(): { win: Window; origin: string } | null {
  if (typeof window === "undefined") return null;
  const origin = parentOrigin(window, window, document.referrer);
  return origin ? { win: window.parent, origin } : null;
}

type Wire = Record<string, unknown>;
const newId = () => `vis-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** Post one message to Preconexa and wait for the answer that carries the same id, from the same window and origin only. Null on timeout. */
function exchange(h: { win: Window; origin: string }, msg: Wire, replyType: string, ms: number): Promise<Wire | null> {
  return new Promise((resolve) => {
    const id = newId();
    const done = (v: Wire | null) => { clearTimeout(timer); window.removeEventListener("message", on); resolve(v); };
    const on = (ev: MessageEvent) => {
      if (ev.origin !== h.origin || ev.source !== h.win) return;
      const d = ev.data as Wire | null;
      if (d && typeof d === "object" && d["type"] === replyType && d["id"] === id) done(d);
    };
    const timer = setTimeout(() => done(null), ms);
    window.addEventListener("message", on);
    h.win.postMessage({ ...msg, id }, h.origin);
  });
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);

export async function visionStatus(timeoutMs = 4000): Promise<VisionStatus> {
  const h = host();
  if (!h) return { ready: false, reason: NOT_CONNECTED, company: null, left: null };
  const r = await exchange(h, { type: VISION_PING }, VISION_PONG, timeoutMs);
  if (!r) return { ready: false, reason: NOT_SUPPORTED, company: null, left: null };
  const company = typeof r["company"] === "string" && /^[A-Za-z0-9-]{1,64}$/.test(r["company"]) ? r["company"] : null;
  const ready = r["ready"] === true;
  return { ready, reason: ready ? null : typeof r["reason"] === "string" ? r["reason"].slice(0, 300) : NOT_CONNECTED, company, left: num(r["left"]) };
}

/** True when this tool is inside a signed-in Preconexa page that can look at pictures. Costs nothing. */
export async function visionReady(): Promise<boolean> { return (await visionStatus()).ready; }

/** The JSON in an answer, which may be wrapped in a code fence or a sentence. Throws when there is none or it was cut off. */
export function jsonFrom(text: string): unknown {
  const tryParse = (s: string) => { try { return { v: JSON.parse(s) as unknown }; } catch { return null; } };
  const whole = tryParse(text.trim()); if (whole) return whole.v;
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(text); if (fence) { const f = tryParse(fence[1]!.trim()); if (f) return f.v; }
  for (const [a, b] of [["{", "}"], ["[", "]"]] as const) {
    const i = text.indexOf(a), j = text.lastIndexOf(b);
    if (i >= 0 && j > i) { const p = tryParse(text.slice(i, j + 1)); if (p) return p.v; }
  }
  throw new Error("No readable data in the answer.");
}

export type AskVision<T> = {
  /** Short name of the job, for Preconexa's log: "rooms", "sketch". */
  purpose: string;
  images: VisionImage[];
  prompt: string;
  /** Check the answer. It is untrusted: throw when it is not what was asked for. */
  parse: (json: unknown) => T;
  maxTokens?: number;
  timeoutMs?: number;
  /** The answer as it came, before it is checked (to save it for repeatable tests). */
  onAnswer?: (raw: { text: string; costUsd: number | null; model: string | null }) => void;
};

/** Ask one question about up to four pictures. Each call uses one of the organization's AI requests. */
export async function askVision<T>(o: AskVision<T>): Promise<{ data: T; costUsd: number | null }> {
  const h = host();
  if (!h) throw new VisionError("not-connected", NOT_CONNECTED);
  if (!o.images.length || o.images.length > MAX_IMAGES) throw new VisionError("failed", `Send between 1 and ${MAX_IMAGES} pictures.`);
  if (o.images.some((i) => !i.base64 || i.base64.length > MAX_IMAGE_BASE64)) throw new VisionError("too-big", "That picture is too big to send.");
  if (!o.prompt || o.prompt.length > MAX_PROMPT) throw new VisionError("failed", "That question is too long to send.");
  const status = await visionStatus();
  if (!status.ready) throw new VisionError("not-connected", status.reason ?? NOT_CONNECTED);
  const r = await exchange(h, {
    type: VISION_REQUEST, purpose: o.purpose.slice(0, 40), prompt: o.prompt, images: o.images.map((i) => ({ mime: i.mime, base64: i.base64 })),
    maxTokens: Math.min(MAX_ANSWER_TOKENS, Math.max(200, Math.round(o.maxTokens ?? 4000))),
  }, VISION_REPLY, o.timeoutMs ?? 120_000);
  if (!r) throw new VisionError("timeout", "The AI took too long to answer. Try again.");
  const costUsd = num(r["costUsd"]);
  if (typeof r["error"] === "string") {
    const m = r["error"].slice(0, 300);
    throw new VisionError(r["code"] === "limit" || /AI requests/i.test(m) ? "limit" : r["code"] === "not-connected" ? "not-connected" : "failed", m, costUsd);
  }
  if (typeof r["text"] !== "string") throw new VisionError("unreadable", "The AI's answer could not be read. Try again.", costUsd);
  const text = r["text"].slice(0, 200_000);
  o.onAnswer?.({ text, costUsd, model: typeof r["model"] === "string" ? r["model"].slice(0, 100) : null });
  try { return { data: o.parse(jsonFrom(text)), costUsd }; }
  catch { throw new VisionError("unreadable", "The AI's answer could not be read. Try again.", costUsd); }
}
