import { describe, expect, it } from "vitest";
import { acceptOpenMessage, allowedParentOrigin, appOrigin, OPEN_MESSAGE, parentOrigin } from "./embed";

describe("embed origin allow-list", () => {
  it("accepts Preconexa and local dev, rejects others", () => {
    expect(allowedParentOrigin("https://app.preconexa.com")).toBe("https://app.preconexa.com");
    expect(allowedParentOrigin("http://localhost:5173")).toBe("http://localhost:5173");
    expect(allowedParentOrigin("https://evil.example.com")).toBeNull();
    expect(allowedParentOrigin("https://preconexa.com.evil.io")).toBeNull();
    expect(allowedParentOrigin(null)).toBeNull();
  });
  it("is null when not embedded", () => {
    const w: any = { location: {} }; w.parent = w;
    expect(parentOrigin(w, w, "")).toBeNull();
  });
  it("prefers ancestorOrigins, falls back to referrer", () => {
    const top = {}; const w: any = { parent: top, location: { ancestorOrigins: ["https://app.preconexa.com"] } };
    expect(parentOrigin(w, {}, "")).toBe("https://app.preconexa.com");
    const w2: any = { parent: top, location: {} };
    expect(parentOrigin(w2, {}, "https://app.preconexa.com/takeoff")).toBe("https://app.preconexa.com");
    expect(parentOrigin(w2, {}, "https://other.com/x")).toBeNull();
  });
});

describe("reopen messages and the send address", () => {
  const parent = {};
  const takeoff = { layers: [{ id: "l", name: "L", color: "#000", visible: true }], measurements: [], feetPerUnit: {} };
  it("accepts a well-formed reopen from the right window and origin", () => {
    const r = acceptOpenMessage({ origin: "https://app.preconexa.com", source: parent, data: { type: OPEN_MESSAGE, takeoff, file: { name: "a.pdf", size: 3 }, job: { id: "j", name: "Job" } } }, parent, "https://app.preconexa.com");
    expect(r?.file).toEqual({ name: "a.pdf", size: 3 });
    expect(r?.job).toEqual({ id: "j", name: "Job" });
  });
  it("ignores other windows, other origins and broken takeoffs", () => {
    const ok = { type: OPEN_MESSAGE, takeoff };
    expect(acceptOpenMessage({ origin: "https://evil.example", source: parent, data: ok }, parent, "https://app.preconexa.com")).toBe(null);
    expect(acceptOpenMessage({ origin: "https://app.preconexa.com", source: {}, data: ok }, parent, "https://app.preconexa.com")).toBe(null);
    expect(acceptOpenMessage({ origin: "https://app.preconexa.com", source: parent, data: { type: OPEN_MESSAGE, takeoff: { layers: [] } } }, parent, "https://app.preconexa.com")).toBe(null);
  });
  it("sends to app.preconexa.com unless a Preconexa test address is given", () => {
    expect(appOrigin("")).toBe("https://app.preconexa.com");
    expect(appOrigin("?app=https://preconexa-staging-x.vercel.app/takeoff")).toBe("https://preconexa-staging-x.vercel.app");
    expect(appOrigin("?app=https://evil.example")).toBe("https://app.preconexa.com");
    expect(appOrigin("?app=http://localhost:3000")).toBe("https://app.preconexa.com");
  });
});

import { acceptAiReply, AI_REPLY } from "./embed";
describe("acceptAiReply", () => {
  const win = {};
  const ok = (data: unknown, o = { origin: "https://app.preconexa.com", source: win }) => acceptAiReply({ ...o, data }, win, "https://app.preconexa.com");
  it("accepts a text or error reply from the parent only", () => {
    expect(ok({ type: AI_REPLY, id: "a", text: "hi" })).toEqual({ id: "a", text: "hi", error: undefined });
    expect(ok({ type: AI_REPLY, id: "a", error: "no" })?.error).toBe("no");
    expect(ok({ type: AI_REPLY, id: "a", text: "hi" }, { origin: "https://evil.example", source: win })).toBeNull();
    expect(ok({ type: AI_REPLY, id: "a", text: "hi" }, { origin: "https://app.preconexa.com", source: {} })).toBeNull();
    expect(ok({ type: AI_REPLY, text: "hi" })).toBeNull();
    expect(ok({ type: "other", id: "a", text: "hi" })).toBeNull();
    expect(ok({ type: AI_REPLY, id: "a" })).toBeNull();
  });
});
