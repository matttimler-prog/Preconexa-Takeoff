import { useEffect, useRef, useState } from "react";
import { Icon, type IconName } from "./Icons";
import "./stepbar.css";

/** One thing you can do, by name. */
export type StepItem = { icon: IconName; label: string; tip?: string; on?: boolean; off?: boolean; go: () => void };
export type Step = { id: string; label: string; main: StepItem[]; more?: StepItem[] };

/** Everything in Takeoff, sorted by the order a job goes in. Every button says what it is. */
export default function StepBar({ steps, step, setStep, needsPrint }: { steps: Step[]; step: string; setStep: (id: string) => void; needsPrint: boolean }) {
  const [more, setMore] = useState(false), box = useRef<HTMLDivElement>(null), row = useRef<HTMLDivElement>(null), s = steps.find((x) => x.id === step) ?? steps[0]!;
  useEffect(() => { if (!more) return; const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setMore(false); }, esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setMore(false); } }; window.addEventListener("pointerdown", away); window.addEventListener("keydown", esc, true); return () => { window.removeEventListener("pointerdown", away); window.removeEventListener("keydown", esc, true); }; }, [more]);
  useEffect(() => { setMore(false); row.current?.scrollTo({ left: 0 }); }, [step]);
  const b = (i: StepItem, list = false) => <button key={i.label} type="button" className={`${list ? "step-more-item" : "step-tool"}${i.on ? " on" : ""}`} aria-pressed={i.on} title={i.tip ?? i.label} disabled={i.off} onClick={() => { setMore(false); i.go(); }}><Icon name={i.icon} size={list ? 18 : 22} /><span>{i.label}</span></button>;
  return (
    <div className="steps">
      <div className="step-tabs" role="tablist" aria-label="Steps of a takeoff">{steps.map((x) => <button key={x.id} type="button" role="tab" id={`step-${x.id}`} aria-selected={x.id === s.id} className={x.id === s.id ? "on" : ""} onClick={(e) => { setStep(x.id); e.currentTarget.scrollIntoView({ inline: "center", block: "nearest" }); }}>{x.label}</button>)}</div>
      <div className="step-row" role="tabpanel" aria-labelledby={`step-${s.id}`} ref={box}>
        <div className="step-tools" ref={row}>{s.main.map((i) => b(i))}</div>
        {!!s.more?.length && <div className="step-morewrap"><button type="button" className={`step-tool${more || s.more.some((i) => i.on) ? " on" : ""}`} aria-expanded={more} onClick={() => setMore(!more)}><Icon name="plus" size={22} /><span>More</span></button>{more && <div className="step-pop">{s.more.map((i) => b(i, true))}</div>}</div>}
      </div>
      {needsPrint && s.main.some((i) => i.off) && <p className="step-note">Open a print to use the grayed-out tools.</p>}
    </div>);
}

/** The strip under the steps: what to do next, or how the picked tool works. */
export const Guide = ({ text, action, quiet }: { text: string; action?: { label: string; go: () => void }; quiet?: boolean }) => <div className={`step-guide${quiet ? " quiet" : ""}`} role="status"><span>{text}</span>{action && <button type="button" className="btn primary" onClick={action.go}>{action.label}</button>}</div>;
