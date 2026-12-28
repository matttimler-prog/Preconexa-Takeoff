import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { inferOpenings } from "../lib/resi/detect";
import { area } from "../lib/resi/geom";
import { learnType, loadPrefs, savePrefs } from "../lib/resi/labelmemory";
import type { Room } from "../lib/resi/types";
import { askVision, jsonFrom, VisionError, visionStatus, type VisionStatus } from "../lib/vision/client";
import { pickView, type Box, type PageKind } from "../lib/vision/pages";
import type { SavedAnswer } from "../lib/vision/read";
import { canonicalScale } from "../lib/scaledetect";
import { parseRooms, ROOMS_PROMPT, scaleOrder, worthALook, type VisionRoom } from "../lib/vision/rooms";
import { MAX_PIXELS, capFor, cents, checkedFor, estimate, keepAnswer, keepChecked, logLook, pagesUsed, savedAnswer, setCap, spent } from "../lib/vision/store";
import { RoomConfirm, type ConfirmStart } from "./RoomConfirm";

/** What the app gives this screen about the open print. Boxes are in page units. */
export type AiPlan = {
  file: string; /** the job, or the print's name when it has none: what the page limit counts against */ project: string; learned: number;
  goPage: (n: number) => void; planPicture: (b: Box, side: number) => Promise<{ url: string; w: number; h: number; s: number }>; planPages: () => Promise<{ page: number; title: string }[]>;
  titles: () => Promise<PageKind>; pageSize: () => Promise<{ w: number; h: number }>; lastArea: () => Box | null;
};
type Args = {
  plan: AiPlan; page: number; fpu: number | undefined; open: boolean; embedded: boolean; rooms: Room[] | null; busy: boolean; setBusy: (v: boolean) => void; say: (s: string) => void;
  box: Box | undefined; drawings?: () => Promise<Box[]>;
  detectRooms: (o: { ft: number; area: Box; seen: VisionRoom[]; onDoubts: (d: Record<string, string[]>) => void; onStatus: (m: string) => void }) => Promise<Room[]>;
  printedScale: () => Promise<{ text: string; feetPerPaperInch: number } | null>; applyPrintedScale: (c: { text: string; feetPerPaperInch: number }) => void;
  learnLabels: (r: Room[]) => number; looksLikeHouse: (r: Room[]) => boolean; onLearned: () => void; accept: (rooms: Room[], ft: number) => Promise<string | null>;
};
/** The longest side of the picture sent. Bigger is shrunk on arrival by the provider, so it would only slow things down. */
const SIDE = 2576;

export function useAiLook(o: Args) {
  const { plan, page, say } = o;
  const [status, setStatus] = useState<VisionStatus | null>(null), [pages, setPages] = useState<{ page: number; title: string }[]>([]), [bump, setBump] = useState(0);
  const [start, setStart] = useState<{ s: ConfirmStart; ft: number; page: number; answer: SavedAnswer | null } | null>(null);
  useEffect(() => { if (!o.open || !o.embedded) return; let dead = false; void visionStatus().then((v) => { if (!dead) setStatus(v); }); return () => { dead = true; }; }, [o.open, o.embedded, bump]);
  useEffect(() => { if (!o.open || !plan.file) return; let dead = false; setPages([]); void plan.planPages().then((p) => { if (!dead) setPages(p); }); return () => { dead = true; }; /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [o.open, plan.file]);
  const have = plan.file ? savedAnswer(plan.file, page) : null, before = plan.file ? checkedFor(plan.file, page) : null;

  /** Which part of the sheet to send: the area the person set, else where the rules found the rooms, else the drawing titled as a floor plan. */
  async function viewOf(kind: PageKind, ft: number | undefined): Promise<Box> {
    if (o.box && o.fpu) return { x0: o.box.x0 / o.fpu, y0: o.box.y0 / o.fpu, x1: o.box.x1 / o.fpu, y1: o.box.y1 / o.fpu };
    const last = plan.lastArea(), size = await plan.pageSize(), inPage = (b: Box, pad = 0): Box => ({ x0: Math.max(0, b.x0 - pad), y0: Math.max(0, b.y0 - pad), x1: Math.min(size.w, b.x1 + pad), y1: Math.min(size.h, b.y1 + pad) });
    if (last && (o.rooms?.length ?? 0) >= 3) return inPage(last);
    let d: Box[] = []; try { d = (await o.drawings?.()) ?? []; } catch { /* no vector lines, as on a scan */ }
    // too small for a house: 14 ft at the set scale, or a sixth of the sheet when there is no scale yet
    const least = (side: number) => (ft ? Math.min(14 / ft, side / 3) : side / 6);
    return inPage(pickView(d.filter((b) => b.x1 - b.x0 > least(size.w) && b.y1 - b.y0 > least(size.h)), kind.titles) ?? { x0: 0, y0: 0, x1: size.w, y1: size.h }, 12);
  }
  const show = async (rooms: Room[], doubts: Record<string, string[]>, view: Box, ft: number, answer: SavedAnswer | null, note?: string) => {
    const pic = await plan.planPicture(view, 2400);
    setStart({ s: { rooms, doubts, note, picture: { url: pic.url, w: pic.w, h: pic.h, x0: view.x0 * ft, y0: view.y0 * ft, ftPerPx: ft / pic.s } }, ft, page, answer });
  };

  async function run(again = false) {
    if (o.busy) return; o.setBusy(true);
    try {
      let ft = o.fpu;
      if (!ft) { const c = await o.printedScale(); if (c) { o.applyPrintedScale(c); ft = c.feetPerPaperInch / 72; } }
      const kind = await plan.titles(), view = await viewOf(kind, ft), across = Math.max(view.x1 - view.x0, view.y1 - view.y0) * (ft ?? 0);
      // caught before anything is paid for
      if (ft && (across < 14 || across > 1200)) { say(`At this sheet's scale the plan would be ${across < 14 ? "only " : ""}${Math.round(across)} ft across, so the scale is wrong. Fix the scale, then try again. Nothing was sent.`); return; }
      let ans = again ? null : have, seen: VisionRoom[];
      if (ans) { say("Using the AI answer you already have for this page. No charge."); seen = parseRooms(jsonFrom(ans.text)); }
      else {
        if (kind.kind === "skip" && !confirm(`This page looks like "${kind.title}", not a floor plan. Pay for an AI look at it anyway?`)) return;
        const st = await visionStatus(); setStatus(st); if (!st.ready) { say(st.reason ?? "AI is not available."); return; }
        if (st.left === 0) { say("This month's included AI is used up. The rooms the rules found are still here to fix by hand."); return; }
        const used = pagesUsed(plan.project), cap = capFor(plan.project);
        if (used >= cap && !confirm(`This project has used ${used} AI looks and its limit is ${cap}. Look at one more page anyway?`)) return;
        say("The AI is looking at the plan. This usually takes under a minute…");
        const pic = await plan.planPicture(view, SIDE); let raw: { text: string; model: string | null } | null = null;
        const log = (costUsd: number | null) => logLook({ at: new Date().toISOString(), project: plan.project, page, purpose: "rooms", costUsd, model: raw?.model ?? null });
        try {
          const r = await askVision({ purpose: "rooms", images: [{ mime: "image/jpeg", base64: pic.url.slice(pic.url.indexOf(",") + 1) }], prompt: ROOMS_PROMPT, parse: parseRooms, maxTokens: 6000, onAnswer: (x) => { raw = x; } });
          log(r.costUsd); seen = r.data;
          ans = { kind: "preconexa-vision-answer", v: 1, source: "app", file: plan.file, page, area: view, ft: ft ?? 0, model: (raw as { model: string | null } | null)?.model ?? null, costUsd: r.costUsd, at: new Date().toISOString(), text: (raw as { text: string } | null)?.text ?? "" };
        } catch (e) { if (e instanceof VisionError) { if (e.costUsd !== null || e.code === "timeout" || e.code === "unreadable") log(e.costUsd); say(e.message); return; } throw e; }
        finally { setBump((n) => n + 1); }
        if (!seen.length) { say("The AI did not find a floor plan in that part of the sheet. Use Set plan area around the floor plan and try again."); return; }
      }
      say("Matching what the AI saw to the walls on the sheet…");
      let doubts: Record<string, string[]> = {}, rooms: Room[] = [], guessed = false; const at = ans.area, list = seen, read = (f: number) => o.detectRooms({ ft: f, area: at, seen: list, onDoubts: (d) => { doubts = d; }, onStatus: say });
      if (ft) rooms = await read(ft);
      else {
        // no scale printed or set: the one look tells how big the bedrooms are on paper, which settles the scale without asking again
        for (const f of scaleOrder(seen, at.x1 - at.x0, at.y1 - at.y0)) { say(`No scale is set. Trying ${canonicalScale(f)}…`); rooms = await read(f / 72); if (o.looksLikeHouse(rooms)) { ft = f / 72; guessed = true; o.applyPrintedScale({ text: canonicalScale(f), feetPerPaperInch: f }); break; } }
      }
      if (ans !== have) keepAnswer({ ...ans, ft: ft ?? 4 / 72 });
      if (!ft) { say("The AI answered, but none of the usual house scales fit. Set the sheet's scale, then use the answer again at no charge."); return; }
      if (!rooms.length) { say("No rooms could be placed on this sheet. Trace them by hand, or set the plan area and try again."); return; }
      await show(rooms, doubts, ans.area, ft, ans, (guessed ? `No scale was set, so I used ${canonicalScale(ft * 72)} because it gives rooms of a believable size. Check one printed dimension. ` : "") + "The AI suggested names and places. Shapes come from the walls on the sheet. Look over the ones listed first.");
      say("Check the rooms, then press Looks right.");
    } catch { say("That page could not be read. Try again."); } finally { o.setBusy(false); }
  }

  /** The same check screen for rooms the rules found, with no AI. */
  async function check(rooms: Room[], ft: number) {
    o.setBusy(true);
    try {
      const xs = rooms.flatMap((r) => r.poly.map((p) => p.x / ft)), ys = rooms.flatMap((r) => r.poly.map((p) => p.y / ft)), pad = 4 / ft, size = await plan.pageSize();
      await show(rooms, {}, { x0: Math.max(0, Math.min(...xs) - pad), y0: Math.max(0, Math.min(...ys) - pad), x1: Math.min(size.w, Math.max(...xs) + pad), y1: Math.min(size.h, Math.max(...ys) + pad) }, ft, null);
    } catch { say("Could not draw this page."); } finally { o.setBusy(false); }
  }

  async function done(rooms: Room[]) {
    if (!start) return; const { s, ft, answer } = start;
    const how = await o.accept(rooms, ft); if (how === null) return;
    // lessons for this company only, on this device
    let prefs = loadPrefs(); for (const r of rooms) { const was = s.rooms.find((x) => x.id === r.id); if (was && r.src && was.type !== r.type) prefs = learnType(prefs, r.src, r.type); } savePrefs(prefs);
    const n = o.learnLabels(rooms); keepChecked(plan.file, start.page, rooms, ft);
    if (answer) keepAnswer({ ...answer, confirmed: rooms.map((r) => ({ name: r.name, type: r.type, sqft: Math.round(area(r.poly)), poly: r.poly.map((p) => ({ x: +p.x.toFixed(2), y: +p.y.toFixed(2) })) })) });
    o.onLearned(); setStart(null); setBump((v) => v + 1);
    say(`${rooms.length} rooms confirmed.${n ? ` ${n} label picture${n === 1 ? "" : "s"} saved, so later prints like this need less help.` : ""}${how}`);
  }
  const useBefore = () => { if (!before || !o.fpu) return; const ft = o.fpu; void check(inferOpenings(before.rooms.map((r, i) => ({ id: `r${i + 1}`, name: r.name, type: r.type, ...(r.src ? { src: r.src } : {}), poly: r.poly.map((p) => ({ x: p.x * ft, y: p.y * ft })), openings: [] }))), ft); };
  const save = () => { if (!have) return; const el = document.createElement("a"), u = URL.createObjectURL(new Blob([JSON.stringify(have, null, 1)], { type: "application/json" })); el.href = u; el.download = `ai-answer-page-${page}.json`; el.click(); URL.revokeObjectURL(u); };
  const screen: ReactNode = start && createPortal(<RoomConfirm key={start.s.picture.url.length + start.page} start={start.s} onDone={(r) => void done(r)} onCancel={() => { setStart(null); say("Nothing was changed."); }} />, document.body);
  return { screen, run, check: () => { if (o.rooms && o.fpu) void check(o.rooms, o.fpu); }, useBefore, save, status, pages, have, before, args: o, refresh: () => setBump((n) => n + 1) };
}

export function AiLook({ look }: { look: ReturnType<typeof useAiLook> }) {
  const { args: o, status, have, pages } = look, project = o.plan.project, used = pagesUsed(project), cap = capFor(project), sum = spent(project), why = o.rooms ? worthALook(o.rooms) : null, est = estimate({ w: SIDE, h: Math.round(MAX_PIXELS / SIDE) });
  const can = !!status?.ready, others = pages.filter((p) => p.page !== o.page);
  return (
    <div style={{ border: `1px solid ${why && can ? "#f59e0b" : "#cbd5e1"}`, borderRadius: 4, padding: 8, margin: "8px 0", background: why && can ? "#fffbeb" : "#f8fafc", display: "grid", gap: 6 }}>
      {o.rooms && o.rooms.length > 0 && <button className="btn" disabled={o.busy || !o.fpu} onClick={look.check}>Check the rooms on one screen</button>}
      {!o.rooms && look.before && o.fpu && <button className="btn" disabled={o.busy} onClick={look.useBefore}>Use the {look.before.rooms.length} rooms you checked before</button>}
      {why && can && <div style={{ color: "#92400e" }}>{why} An AI look may help.</div>}
      {!o.embedded ? <div className="muted">Open Takeoff inside Preconexa to have AI look at a plan the rules can't read.</div>
        : !status ? null
        : !can && !have ? <div className="muted">AI look: {status.reason}</div>
        : <>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button className="btn" disabled={o.busy} onClick={() => void look.run()}>{have ? "Use the AI answer you have (no charge)" : "Have AI look at this plan"}</button>
            {have && can && <button className="btn" disabled={o.busy} onClick={() => void look.run(true)}>Ask again</button>}
          </div>
          {can && <div className="muted">{status.left === null ? "A new look is billed by your own AI provider" : `A new look costs ${est.from === "recorded" ? `${cents(est.low)} to ${cents(est.high)} going by your past looks` : `roughly ${cents(est.low)} to ${cents(est.high)} (an estimate)`} and counts as 5 AI requests. You have about ${status.left} look${status.left === 1 ? "" : "s"} left this month, and AI stops there, so you are never billed extra`}. It sends a picture of the plan to the AI provider.</div>}
          <div className="muted" style={{ display: "flex", gap: 4, alignItems: "center", flexWrap: "wrap" }}>This project: {used} of <input type="number" min={0} max={1000} aria-label="AI looks allowed for this project before it asks" defaultValue={cap} key={project} style={{ width: 52 }} onChange={(e) => { if (e.target.value !== "") { setCap(project, Number(e.target.value)); } }} /> looks{sum.usd > 0 ? `, ${cents(sum.usd)} so far` : ""}{sum.unknown ? `, ${sum.unknown} with no cost reported` : ""}. It asks before going over.</div>
          {have && <button className="btn" style={{ justifySelf: "start" }} title="A file for the room-reading tests: the AI's answer, and your checked rooms once you have pressed Looks right" onClick={look.save}>Save this AI answer for testing</button>}
        </>}
      {others.length > 0 && <div className="muted">Floor plans in this set: {others.slice(0, 12).map((p) => <button key={p.page} className="btn" style={{ height: 24, marginRight: 4 }} title={p.title} onClick={() => o.plan.goPage(p.page)}>Page {p.page}</button>)}</div>}
    </div>
  );
}
