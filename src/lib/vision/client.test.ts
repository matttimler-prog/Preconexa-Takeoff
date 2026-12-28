import { afterEach, describe, expect, it, vi } from "vitest";
import { askVision, jsonFrom, VISION_PING, VISION_PONG, VISION_REPLY, visionReady, type VisionError } from "./client";

/** A stand-in for the browser window with a Preconexa parent that answers as told. */
function embed(answer: (d: Record<string, unknown>) => Record<string, unknown> | null, from = "https://app.preconexa.com") {
  const ls = new Set<(e: unknown) => void>(); const sent: Record<string, unknown>[] = [];
  const parent = { postMessage: (d: Record<string, unknown>) => { sent.push(d); const a = answer(d); if (a) queueMicrotask(() => ls.forEach((l) => l({ origin: from, source: parent, data: { id: d["id"], ...a } }))); } };
  vi.stubGlobal("window", { parent, location: { ancestorOrigins: ["https://app.preconexa.com"] }, addEventListener: (_: string, f: (e: unknown) => void) => ls.add(f), removeEventListener: (_: string, f: (e: unknown) => void) => ls.delete(f) });
  vi.stubGlobal("document", { referrer: "" });
  return sent;
}
const pong = { type: VISION_PONG, ready: true };
const app = (reply: Record<string, unknown>) => (d: Record<string, unknown>) => (d["type"] === VISION_PING ? pong : { type: VISION_REPLY, ...reply });
const ask = () => askVision({ purpose: "t", images: [{ mime: "image/png", base64: "AAAA" }], prompt: "p", parse: (j) => { if (!Array.isArray(j)) throw new Error("x"); return j as number[]; } });
const code = async (p: Promise<unknown>) => { try { await p; return "ok"; } catch (e) { return (e as VisionError).code; } };
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("vision client", () => {
  it("returns the checked answer and what it cost", async () => {
    const sent = embed(app({ text: "Here you go:\n```json\n[1,2]\n```", costUsd: 0.004 }));
    expect(await ask()).toEqual({ data: [1, 2], costUsd: 0.004 });
    expect(sent[1]).toMatchObject({ purpose: "t", prompt: "p", maxTokens: 4000 });
  });
  it("says when it is not inside Preconexa, or Preconexa is too old to answer", async () => {
    const w: Record<string, unknown> = { location: {} }; w["parent"] = w; vi.stubGlobal("window", w); vi.stubGlobal("document", { referrer: "" });
    expect(await visionReady()).toBe(false); expect(await code(ask())).toBe("not-connected");
    vi.useFakeTimers(); const sent = embed(() => null); const p = code(ask()); await vi.advanceTimersByTimeAsync(5000);
    expect(await p).toBe("not-connected"); expect(sent).toHaveLength(1); // the picture was never sent
  });
  it("tells a used-up allowance from an unreadable answer", async () => {
    embed(app({ error: "You've used this month's 50 free AI requests.", code: "limit" })); expect(await code(ask())).toBe("limit");
    embed(app({ text: "I cannot see any rooms." })); expect(await code(ask())).toBe("unreadable");
    embed(app({ text: '[1,2,{"a":' })); expect(await code(ask())).toBe("unreadable");
    embed(app({ text: '{"a":1}' })); expect(await code(ask())).toBe("unreadable");
  });
  it("ignores answers from another site", async () => { vi.useFakeTimers(); embed(app({ text: "[1]" }), "https://evil.example"); const p = visionReady(); await vi.advanceTimersByTimeAsync(5000); expect(await p).toBe(false); });
  it("refuses a huge picture before sending", async () => { const s = embed(app({ text: "[]" })); expect(await code(askVision({ purpose: "t", images: [{ mime: "image/png", base64: "A".repeat(2_000_001) }], prompt: "p", parse: (x) => x }))).toBe("too-big"); expect(s).toHaveLength(0); });
  it("finds JSON in prose", () => { expect(jsonFrom('Sure. {"a":[1]} Hope that helps')).toEqual({ a: [1] }); expect(() => jsonFrom("")).toThrow(); });
});
