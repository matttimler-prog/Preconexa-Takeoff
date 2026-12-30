import { useEffect, useRef, useState } from "react";
import { applyPlan, chatPrompt, listing, parsePlan, type SymDef } from "../lib/cad/chat";
import type { Drawing } from "../lib/cad/model";
import { quickCad } from "../lib/cad/quick";
import { describe, type StrutAssembly } from "../lib/strut";
import { askVision, VisionError, visionStatus, type VisionStatus } from "../lib/vision/client";

type Turn = { you: string; ai: string; note?: string; bad?: boolean };
const FREE = ["Electrical room 20' x 12', office 10 x 12", 'Trapeze for four 2" EMT, 24" drop', "Stand for two 60 amp disconnects"];
const TRY = ["Draw a 20' x 12' panel room with dimensions and a 3' door", "Put six 2x4 troffers in it, evenly spaced", "Add a duplex receptacle every 6' along the bottom wall"];
/** Say what to draw. The answer is applied as one step, so one Undo takes it all back. */
export default function CadChat({ d, sel, syms, textH, view, picture, onStrut, onDraw, onUndo }: { d: Drawing; sel: string[]; syms: SymDef[]; textH: number; view: () => { x0: number; y0: number; x1: number; y1: number }; picture: () => string | null; onStrut: (a: StrutAssembly) => void; onDraw: (from: Drawing, to: Drawing, added: string[]) => boolean; onUndo: () => void }) {
  const [st, setSt] = useState<VisionStatus | null>(null), [turns, setTurns] = useState<Turn[]>([]), [text, setText] = useState(""), [busy, setBusy] = useState(false), [canUndo, setCanUndo] = useState(false), now = useRef(d), end = useRef<HTMLDivElement>(null), live = useRef(true); now.current = d;
  useEffect(() => { live.current = true; void visionStatus().then((v) => { if (live.current) setSt(v); }); return () => { live.current = false; }; }, []);
  useEffect(() => { const e = end.current; if (e) e.scrollTop = e.scrollHeight; }, [turns, busy]);
  const say = (t: Turn) => setTurns((l) => [...l.slice(-30), t]);
  const send = async () => {
    const you = text.trim(); if (!you || busy) return; const from = d, l = listing(from, sel), v = view(), q = quickCad(you, { x: (v.x0 + v.x1) / 2, y: (v.y0 + v.y1) / 2 }, `strut${Date.now().toString(36)}`, !!st?.ready);
    if (q?.k === "strut") { onStrut(q.a); setText(""); setCanUndo(true); say({ you, ai: `Drew ${describe(q.a)}.`, note: `${q.say} No AI used.`.trim() }); return; }
    if (q) { const a = applyPlan(from, q.plan, l.ids, syms, textH); if (a.added.length && onDraw(from, a.drawing, a.added)) { setText(""); setCanUndo(true); say({ you, ai: q.plan.say, note: "No AI used." }); return; } }
    if (!st?.ready) { say({ you, ai: `That one needs the AI helper. ${st?.reason?.includes("Takeoff page") ? "Open Takeoff inside Preconexa, signed in, to use it." : st?.reason ?? ""} Without it, you can type rooms with sizes, strut supports, rectangles, circles and lines.`, bad: true }); return; }
    const img = picture(); if (!img) { say({ you, ai: "Couldn't take a picture of the drawing.", bad: true }); return; } setBusy(true); setText(""); setCanUndo(false);
    try {
      const r = await askVision({ purpose: "drafting", images: [{ mime: "image/jpeg", base64: img }], prompt: chatPrompt(from, sel, you, turns.filter((t) => !t.bad), syms, view()), parse: parsePlan, maxTokens: 6000 }); if (!live.current) return;
      if (r.data.ask && !r.data.ops.length) say({ you, ai: r.data.ask });
      else {
        const a = applyPlan(from, r.data, l.ids, syms, textH), bits = [a.added.length ? `added ${a.added.length}` : "", a.changed ? `changed ${a.changed}` : "", a.erased ? `erased ${a.erased}` : ""].filter(Boolean).join(", "), left = [a.skipped ? `${a.skipped} step${a.skipped > 1 ? "s" : ""} couldn't be drawn.` : "", a.missing.length ? `No symbol called ${a.missing.join(", ")}.` : ""].filter(Boolean).join(" ");
        if (now.current !== from) say({ you, ai: "You changed the drawing while the AI was working, so nothing was drawn. Send it again.", bad: true });
        else if (a.drawing === from) say({ you, ai: r.data.say || "Nothing was drawn.", note: left || "Nothing changed." });
        else if (onDraw(from, a.drawing, a.added)) { say({ you, ai: [r.data.say || "Done.", r.data.ask].filter(Boolean).join(" "), note: `${bits.charAt(0).toUpperCase()}${bits.slice(1)}. ${left}`.trim() }); setCanUndo(true); }
      }
    } catch (e) { if (live.current) { say({ you, ai: e instanceof VisionError ? e.message : "That didn't work. Try again.", bad: true }); setText(you); } }
    finally { if (live.current) { setBusy(false); void visionStatus().then((v) => { if (live.current) setSt(v); }); } }
  };
  return (
    <div className="sk-card cad-chat"><b>Draw by asking</b>
      {!turns.length && <><p className="muted">Say what you want in plain words. Select something first to talk about it, like "copy these 10' to the right".</p>{[...FREE, ...(st?.ready ? TRY : [])].map((t) => <button key={t} className="btn cad-try" onClick={() => setText(t)}>{t}</button>)}</>}
      {turns.length > 0 && <div ref={end} className="cad-talk" aria-live="polite">{turns.map((t, i) => <div key={i}><p className="cad-you">{t.you}</p><p className={t.bad ? "sk-issue" : ""}>{t.ai}</p>{t.note && <p className="muted">{t.note}</p>}</div>)}{busy && <p className="muted">Drawing… this can take a minute.</p>}</div>}
      {<>
        <textarea aria-label="What to draw" rows={3} maxLength={1500} placeholder="Draw a 20' x 12' room…" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(); } }} />
        <div className="sk-row"><button className="btn on" disabled={busy || !text.trim()} onClick={() => void send()}>{busy ? "Working…" : "Draw it"}</button>{canUndo && !busy && <button className="btn" onClick={() => { onUndo(); setCanUndo(false); }}>Undo that</button>}</div>
        <p className="muted">Rooms, strut and simple shapes are free. {st?.ready ? <>Anything else uses 5 of your AI requests{st.left != null ? `. ${st.left} left this month` : ""}.</> : "Open Takeoff inside Preconexa with AI turned on to ask for anything else."} Check sizes before you use the drawing.</p></>}
    </div>);
}
