import { useState } from "react";
import "./saybox.css";

/** Type what you want and it gets made. Every design tool has one of these at the top. */
export default function SayBox({ label, placeholder, examples, button = "Make it", onSay, note, rows = 2 }: { label: string; placeholder: string; examples?: string[]; button?: string; rows?: number; note?: string; /** Does it, and says what happened. */ onSay: (text: string) => { ok: boolean; msg: string } | Promise<{ ok: boolean; msg: string }> }) {
  const [t, setT] = useState(""), [r, setR] = useState<{ ok: boolean; msg: string } | null>(null), [busy, setBusy] = useState(false);
  const go = async (s = t) => { if (!s.trim() || busy) return; setBusy(true); try { const x = await onSay(s.trim()); setR(x.msg ? x : null); if (x.ok) setT(""); } catch { setR({ ok: false, msg: "That didn't work. Try saying it another way." }); } finally { setBusy(false); } };
  return (
    <form className="saybox" onSubmit={(e) => { e.preventDefault(); void go(); }}><label><b>{label}</b><textarea rows={rows} maxLength={1500} value={t} placeholder={placeholder} onChange={(e) => setT(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void go(); } }} /></label>
      <div className="saybox-row"><button type="submit" className="btn on" disabled={!t.trim() || busy}>{busy ? "Working…" : button}</button>{note && <span className="muted">{note}</span>}</div>
      {r && <p role="status" className={r.ok ? "saybox-ok" : "saybox-bad"}>{r.msg}</p>}
      {!!examples?.length && !r?.ok && <div className="saybox-eg">{examples.map((x) => <button type="button" key={x} onClick={() => setT(x)}>{x}</button>)}</div>}
    </form>);
}
