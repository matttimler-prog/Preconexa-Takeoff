import { RULES, editionOf, type Edition } from "./editions";
import type { Layout } from "./types";
import { applyOps, ASSUMPTION_PATHS, DEVICE_KINDS, ROOM_TYPES, type Op } from "./ops";
import { loadCalc } from "./loadcalc";
import { area } from "./geom";

/**
 * The chat box never edits anything itself. The model reads a summary of the layout and answers with a message plus a list of
 * operations from the same fixed list a click uses. Each one is validated, applied to a copy, and shown as a before and after
 * for a person to accept. Anything unknown is dropped and reported.
 */
export type AiMessage = { role: "system" | "user" | "assistant"; content: string };
export type AiReply = { message: string; ops: Op[]; dropped: string[] };

const OP_NAMES = ["addDevice", "moveDevice", "deleteDevice", "updateDevice", "setAssumption", "setRoomType", "updateRoom", "deleteRoom", "regenerate", "autoCircuits", "moveToCircuit", "setHomeRun", "reorder", "tieIn", "setCircuit", "deleteCircuit"] as const;

export function rulesSummary(ed: Edition): string {
  const r = RULES[ed], art = r.loadArticle;
  return [
    `This job follows the ${ed} NEC.`,
    "Receptacles: wall spaces get one so no point is more than 6 ft from one (210.52(A)); kitchen counters every 4 ft, GFCI (210.52(C), 210.8); bath within 3 ft of the basin (210.52(D)); laundry 20 A (210.52(F)); garage one per bay (210.52(G)); outdoor front and rear (210.52(E)); halls of 10 ft or more (210.52(H)); foyers over 60 sq ft (210.52(I)).",
    "Lighting: a switched lighting outlet in every room, in halls and at exterior doors (210.70); 3-way switches where a room has two doors.",
    "Circuits: two 20 A small-appliance circuits (210.11(C)(1)), one 20 A laundry (210.11(C)(2)), one 20 A per bath, one 20 A garage, dedicated circuits for range, dryer, water heater, dishwasher, disposal, microwave, refrigerator, furnace, A/C and EV.",
    `Service: optional method for dwellings, ${r.lightingVaPerSf} VA per sq ft plus 3000 VA small appliance plus 1500 VA laundry plus appliances, first ${r.firstKva} kVA at 100 percent and the rest at 40 percent, then the larger of cooling at 100 percent or electric heat at 65 percent added on top without the 40 percent${r.evAfter ? ", and an EV charger at its full rating on top" : ""} (${art}.82).`,
    `What this edition changes: ${r.changes.join(" ")}`,
  ].join(" ");
}

export const systemPrompt = (ed: Edition): string => `You help a licensed electrical contractor edit a residential electrical layout. You do not draw anything. You answer in JSON only:
{"message": "<plain-language answer, 1-4 sentences>", "ops": [ ...zero or more operations... ]}
Use ops=[] for a question. Never invent device, circuit or room ids: use only ids from the layout summary. Positions are feet on the plan, y grows downward.
Operations (op field plus these):
- addDevice {kind, at:{x,y}, roomId?, label?, amps?, volts?}
- moveDevice {id, at:{x,y}}   deleteDevice {id}   updateDevice {id, patch:{kind?, label?, amps?, volts?, gfci?, afci?}}
- setAssumption {key, value}  keys: ${ASSUMPTION_PATHS.join(", ")}
- setRoomType {roomId, type}  types: ${ROOM_TYPES.join(", ")}
- updateRoom {roomId, patch:{name?, type?, islandFt?, bays?, sleeping?}}   deleteRoom {roomId}
- regenerate {}   autoCircuits {}
- moveToCircuit {deviceId, circuitId | "new"}   setHomeRun {circuitId, deviceId}   reorder {circuitId, deviceIds}   tieIn {circuitId, deviceId, after}
- setCircuit {circuitId, patch:{name?, amps?}}   deleteCircuit {circuitId}
Device kinds: ${DEVICE_KINDS.join(", ")}.
Rules this tool applies (paraphrased): ${rulesSummary(ed)}
When you answer a code question, cite the section, say it is a summary, and tell them to verify against the adopted edition and the local authority. Say plainly when something is a guess or depends on an assumption. If a request is unclear, ask one short question and send ops=[]. If a request cannot be done with the operations above, say so and send ops=[]. Do not claim an edit was made: the person reviews and applies your operations.`;

export const SYSTEM_PROMPT = systemPrompt("2023");

/** A compact picture of the layout for the model. Capped so it fits in a prompt. */
export function summarizeLayout(l: Layout, maxDevices = 260) {
  const lc = loadCalc(l);
  const round = (n: number) => Math.round(n * 10) / 10;
  return {
    assumptions: l.assumptions,
    rooms: l.rooms.map((r) => ({ id: r.id, name: r.name, type: r.type, sqft: Math.round(area(r.poly)), doors: r.openings.length })),
    circuits: l.circuits.map((c) => ({ id: c.id, name: c.name, kind: c.kind, amps: c.amps, poles: c.poles, wire: c.wire, protection: c.protection, devices: c.deviceIds.length, lengthFt: c.lengthFt, homeRun: c.homeRunDeviceId ?? null })),
    devices: l.devices.slice(0, maxDevices).map((d) => ({ id: d.id, kind: d.kind, room: d.roomId, x: round(d.at.x), y: round(d.at.y), ...(d.label ? { label: d.label } : {}), ...(d.assumed ? { assumed: true } : {}) })),
    devicesTotal: l.devices.length,
    load: { areaSf: lc.areaSf, demandVA: lc.demandVA, demandAmps: lc.demandAmps, serviceAmps: lc.serviceAmps, spacesUsed: lc.spacesUsed },
    openQuestions: l.questions.map((q) => q.text),
  };
}

/** The provider caps one message at 20000 characters, so the device list shrinks until the summary fits. */
export function fittedSummary(l: Layout, limit = 17000): string {
  for (let n = 260; n >= 0; n = n > 40 ? n - 40 : n - 10) { const j = JSON.stringify(summarizeLayout(l, Math.max(0, n))); if (j.length <= limit || n === 0) return j; }
  return "{}";
}

export function buildMessages(l: Layout, userText: string, history: AiMessage[] = []): AiMessage[] {
  const recent = history.filter((m) => m.role !== "system").slice(-6).map((m) => ({ ...m, content: m.content.slice(0, 1500) }));
  return [
    { role: "system", content: systemPrompt(editionOf(l.assumptions)) },
    { role: "user", content: `Current layout (JSON):\n${fittedSummary(l)}` },
    { role: "assistant", content: '{"message":"Got it. What would you like to change or ask?","ops":[]}' },
    ...recent,
    { role: "user", content: userText.slice(0, 2000) },
  ];
}

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isPt = (v: unknown): v is { x: number; y: number } => !!v && typeof v === "object" && isNum((v as { x?: unknown }).x) && isNum((v as { y?: unknown }).y);
const isStr = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length < 200;

/** Shape-check one operation. Returns the cleaned op or the reason it was refused. Ids and values are checked again by applyOps. */
export function cleanOp(o: unknown): { op: Op } | { error: string } {
  if (!o || typeof o !== "object") return { error: "not an object" };
  const r = o as Record<string, unknown>, name = r["op"];
  if (typeof name !== "string" || !(OP_NAMES as readonly string[]).includes(name)) return { error: `unknown operation "${String(name)}"` };
  const need = (ok: boolean, what: string) => (ok ? null : { error: `${name}: ${what}` });
  switch (name) {
    case "addDevice": return need(isStr(r["kind"]) && isPt(r["at"]), "needs kind and at") ?? { op: { op: "addDevice", kind: r["kind"] as never, at: r["at"] as never, roomId: isStr(r["roomId"]) ? r["roomId"] : undefined, label: isStr(r["label"]) ? r["label"] : undefined, amps: isNum(r["amps"]) ? r["amps"] : undefined, volts: r["volts"] === 240 ? 240 : r["volts"] === 120 ? 120 : undefined } };
    case "moveDevice": return need(isStr(r["id"]) && isPt(r["at"]), "needs id and at") ?? { op: { op: "moveDevice", id: r["id"] as string, at: r["at"] as never } };
    case "deleteDevice": return need(isStr(r["id"]), "needs id") ?? { op: { op: "deleteDevice", id: r["id"] as string } };
    case "updateDevice": { const p = r["patch"] as Record<string, unknown> | undefined; return need(isStr(r["id"]) && !!p && typeof p === "object", "needs id and patch") ?? { op: { op: "updateDevice", id: r["id"] as string, patch: { ...(isStr(p!["kind"]) ? { kind: p!["kind"] as never } : {}), ...(isStr(p!["label"]) ? { label: p!["label"] as string } : {}), ...(isNum(p!["amps"]) ? { amps: p!["amps"] as number } : {}), ...(p!["volts"] === 240 || p!["volts"] === 120 ? { volts: p!["volts"] as 120 | 240 } : {}), ...(typeof p!["gfci"] === "boolean" ? { gfci: p!["gfci"] as boolean } : {}), ...(typeof p!["afci"] === "boolean" ? { afci: p!["afci"] as boolean } : {}) } } }; }
    case "setAssumption": return need(isStr(r["key"]) && (typeof r["value"] === "string" || isNum(r["value"]) || typeof r["value"] === "boolean"), "needs key and value") ?? { op: { op: "setAssumption", key: r["key"] as string, value: r["value"] as never } };
    case "setRoomType": return need(isStr(r["roomId"]) && isStr(r["type"]), "needs roomId and type") ?? { op: { op: "setRoomType", roomId: r["roomId"] as string, type: r["type"] as never } };
    case "updateRoom": { const p = r["patch"] as Record<string, unknown> | undefined; return need(isStr(r["roomId"]) && !!p && typeof p === "object", "needs roomId and patch") ?? { op: { op: "updateRoom", roomId: r["roomId"] as string, patch: { ...(isStr(p!["name"]) ? { name: p!["name"] as string } : {}), ...(isStr(p!["type"]) ? { type: p!["type"] as never } : {}), ...(isNum(p!["islandFt"]) ? { islandFt: p!["islandFt"] as number } : {}), ...(isNum(p!["bays"]) ? { bays: p!["bays"] as number } : {}), ...(typeof p!["sleeping"] === "boolean" ? { sleeping: p!["sleeping"] as boolean } : {}) } } }; }
    case "deleteRoom": return need(isStr(r["roomId"]), "needs roomId") ?? { op: { op: "deleteRoom", roomId: r["roomId"] as string } };
    case "regenerate": return { op: { op: "regenerate" } };
    case "autoCircuits": return { op: { op: "autoCircuits" } };
    case "moveToCircuit": return need(isStr(r["deviceId"]) && isStr(r["circuitId"]), "needs deviceId and circuitId") ?? { op: { op: "moveToCircuit", deviceId: r["deviceId"] as string, circuitId: r["circuitId"] as string } };
    case "setHomeRun": return need(isStr(r["circuitId"]) && isStr(r["deviceId"]), "needs circuitId and deviceId") ?? { op: { op: "setHomeRun", circuitId: r["circuitId"] as string, deviceId: r["deviceId"] as string } };
    case "reorder": return need(isStr(r["circuitId"]) && Array.isArray(r["deviceIds"]) && (r["deviceIds"] as unknown[]).every(isStr), "needs circuitId and deviceIds") ?? { op: { op: "reorder", circuitId: r["circuitId"] as string, deviceIds: r["deviceIds"] as string[] } };
    case "tieIn": return need(isStr(r["circuitId"]) && isStr(r["deviceId"]) && isStr(r["after"]), "needs circuitId, deviceId and after") ?? { op: { op: "tieIn", circuitId: r["circuitId"] as string, deviceId: r["deviceId"] as string, after: r["after"] as string } };
    case "setCircuit": { const p = r["patch"] as Record<string, unknown> | undefined; return need(isStr(r["circuitId"]) && !!p && typeof p === "object", "needs circuitId and patch") ?? { op: { op: "setCircuit", circuitId: r["circuitId"] as string, patch: { ...(isStr(p!["name"]) ? { name: p!["name"] as string } : {}), ...(isNum(p!["amps"]) ? { amps: p!["amps"] as number } : {}) } } }; }
    case "deleteCircuit": return need(isStr(r["circuitId"]), "needs circuitId") ?? { op: { op: "deleteCircuit", circuitId: r["circuitId"] as string } };
  }
  return { error: "unhandled" };
}

/** Pull the JSON out of a model reply (it may be wrapped in a code fence or have text around it) and clean it. */
export function parseReply(text: string, maxOps = 60): AiReply {
  const dropped: string[] = [];
  const grab = (s: string): unknown => {
    const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const body = fence ? fence[1] : s;
    const a = body.indexOf("{"), b = body.lastIndexOf("}");
    if (a < 0 || b <= a) return null;
    try { return JSON.parse(body.slice(a, b + 1)); } catch { return null; }
  };
  const j = grab(text) as { message?: unknown; ops?: unknown } | null;
  if (!j || typeof j !== "object") return { message: text.trim().slice(0, 1500) || "I could not read that answer. Try rephrasing.", ops: [], dropped: ["The answer was not in the expected format, so no changes were proposed."] };
  const ops: Op[] = [];
  const list = Array.isArray(j.ops) ? j.ops : [];
  if (list.length > maxOps) dropped.push(`Only the first ${maxOps} of ${list.length} operations were kept.`);
  for (const o of list.slice(0, maxOps)) { const c = cleanOp(o); if ("op" in c) ops.push(c.op); else dropped.push(c.error); }
  return { message: typeof j.message === "string" ? j.message.slice(0, 1500) : "", ops, dropped };
}

export type Preview = { layout: Layout; errors: string[]; applied: number; summary: string[] };

/** Try the operations on a copy and describe what would change, so a person can accept or discard. */
export function previewOps(l: Layout, ops: Op[]): Preview {
  const r = applyOps(l, ops);
  const a = new Set(l.devices.map((d) => d.id)), b = new Set(r.layout.devices.map((d) => d.id));
  const added = r.layout.devices.filter((d) => !a.has(d.id)).length, removed = l.devices.filter((d) => !b.has(d.id)).length;
  const moved = r.layout.devices.filter((d) => { const o = l.devices.find((x) => x.id === d.id); return o && (o.at.x !== d.at.x || o.at.y !== d.at.y || o.kind !== d.kind); }).length;
  const s: string[] = [];
  if (added) s.push(`${added} device${added === 1 ? "" : "s"} added`);
  if (removed) s.push(`${removed} removed`);
  if (moved) s.push(`${moved} moved or changed`);
  if (r.layout.circuits.length !== l.circuits.length) s.push(`circuits ${l.circuits.length} → ${r.layout.circuits.length}`);
  const l0 = loadCalc(l), l1 = loadCalc(r.layout);
  if (l0.serviceAmps !== l1.serviceAmps) s.push(`service ${l0.serviceAmps} A → ${l1.serviceAmps} A`);
  else if (l0.demandVA !== l1.demandVA) s.push(`demand ${l0.demandAmps} A → ${l1.demandAmps} A`);
  if (!s.length && !r.errors.length) s.push("no visible change");
  return { layout: r.layout, errors: r.errors, applied: r.applied, summary: s };
}
