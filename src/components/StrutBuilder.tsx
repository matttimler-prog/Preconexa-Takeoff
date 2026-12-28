import { useEffect, useMemo, useRef, useState } from "react";
import { CHANNEL, fmtIn, type Channel, type StrutAssembly } from "../lib/strut";
import { addBox, addPost, addRail, BASE_LABEL, bounds, checkBuild, dragPiece, drawBuild, fit, GEAR, HALF, partsBuild, refit, removePiece, sized, STARTERS, stretch, type Base, type Build, type Edit } from "../lib/strutbuild";
import { STRUT_NOTE } from "../lib/strutpdf";
import "./sketch.css";
import "./cad.css";

function Num({ value, onChange, min, max, label }: { value: number; onChange: (n: number) => void; min: number; max: number; label: string }) {
  const [v, setV] = useState(String(value)); useEffect(() => setV(String(Math.round(value * 1000) / 1000)), [value]);
  const done = () => { const n = Number(v); if (v.trim() && Number.isFinite(n)) { const q = Math.min(max, Math.max(min, Math.round(n * 8) / 8)); if (q !== value) onChange(q); setV(String(q)); } else setV(String(value)); };
  return <label className="sb-num"><span>{label}</span><input type="number" inputMode="decimal" step={0.125} min={min} max={max} value={v} onChange={(e) => setV(e.target.value)} onBlur={done} onKeyDown={(e) => { if (e.key === "Enter") done(); }} /></label>;
}
type Drag = { k: "piece"; e: Edit } | { k: "side"; side: "left" | "right" | "up" };

/** Builds a stand from strut by dragging. Pieces move in slot steps, and the frame refits itself to the boxes. */
export default function StrutBuilder({ a, onChange, onClose }: { a: StrutAssembly; onChange: (p: Partial<StrutAssembly>) => void; onClose: () => void }) {
  const [b, setB] = useState<Build>(a.build!), [past, setPast] = useState<Build[]>([]), [ahead, setAhead] = useState<Build[]>([]), [sel, setSel] = useState<string | null>(null), [msg, setMsg] = useState("Drag a box, a strut or a round handle. Everything moves in slot steps.");
  const svg = useRef<SVGSVGElement>(null), wrap = useRef<HTMLDivElement>(null), [size, setSize] = useState({ w: 700, h: 500 }), drag = useRef<{ d: Drag; from: Build; x: number; y: number; k: number; id: number; box: string; moved: boolean } | null>(null), [frozen, setFrozen] = useState<{ vb: [number, number, number, number]; top: number } | null>(null);
  useEffect(() => { const el = wrap.current; if (!el) return; const ro = new ResizeObserver(() => setSize({ w: Math.max(50, el.clientWidth), h: Math.max(50, el.clientHeight) })); ro.observe(el); return () => ro.disconnect(); }, []);
  const commit = (n: Build, from = b) => { if (n === from) return; setPast((p) => [...p, from].slice(-60)); setAhead([]); setB(n); onChange({ build: n }); };
  const undo = () => { const p = past[past.length - 1]; if (!p) return; setPast(past.slice(0, -1)); setAhead([b, ...ahead]); setB(p); onChange({ build: p }); setMsg("Undone."); }, redo = () => { const n = ahead[0]; if (!n) return; setAhead(ahead.slice(1)); setPast([...past, b]); setB(n); onChange({ build: n }); };

  const d = useMemo(() => drawBuild(b, true), [b]), chk = useMemo(() => checkBuild(b, a.channel), [b, a.channel]), parts = useMemo(() => partsBuild(b, a.channel, a.endCaps), [b, a.channel, a.endCaps]);
  // the view fits the stand with room for the handles, and holds still while something is being dragged
  const pad = Math.max(8, Math.max(d.w, d.h) * 0.09), live: [number, number, number, number] = [d.x0 - pad, d.y0 - pad, d.w + 2 * pad, d.h + 2 * pad], vb = frozen?.vb ?? live, k = Math.min(size.w / vb[2], size.h / vb[3]), shift = frozen ? frozen.top - d.top : 0, Y = (v: number) => d.top - v, z = bounds(b);

  const begin = (e: React.PointerEvent, q: Drag) => { if (e.button) return; e.stopPropagation(); if (q.k === "piece") setSel(q.e.piece); svg.current?.setPointerCapture(e.pointerId); drag.current = { d: q, from: b, x: e.clientX, y: e.clientY, k, id: e.pointerId, box: "", moved: false }; setFrozen({ vb: live, top: d.top }); };
  const move = (e: React.PointerEvent) => { const g = drag.current; if (!g || g.id !== e.pointerId) return; const dx = (e.clientX - g.x) / g.k, dy = -(e.clientY - g.y) / g.k; if (!g.moved && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 4) return; g.moved = true; setB(g.d.k === "piece" ? dragPiece(g.from, g.d.e, dx, dy) : stretch(g.from, g.d.side, g.d.side === "up" ? dy : dx)); };
  const drop = (e: React.PointerEvent, cancel = false) => { const g = drag.current; if (!g || g.id !== e.pointerId) return; drag.current = null; setFrozen(null); if (cancel || !g.moved) { setB(g.from); return; } if (g.from.auto && !b.auto) setMsg("You moved the strut yourself, so it no longer refits to the boxes. Press Fit to the boxes to go back."); commit(b, g.from); };
  const del = () => { if (sel) { commit(removePiece(b, sel)); setSel(null); } };
  useEffect(() => { const h = (e: KeyboardEvent) => {
    const el = e.target as HTMLElement | null, typing = !!el && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName); e.stopPropagation(); if (typing) return; const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
    if (e.key === "Escape") { if (sel) setSel(null); else onClose(); } else if ((e.key === "Delete" || e.key === "Backspace") && sel) { e.preventDefault(); del(); } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); }
    else if (step && sel) { e.preventDefault(); const m = b.boxes.some((g) => g.id === sel) ? 1 : 2; commit(dragPiece(b, { piece: sel, grip: "move" }, step[0]! * m, step[1]!)); } };
    window.addEventListener("keydown", h, true); return () => window.removeEventListener("keydown", h, true); });

  const box = b.boxes.find((g) => g.id === sel), rail = b.rails.find((r) => r.id === sel), post = b.posts.find((p) => p.id === sel), wall = b.base === "wall";
  const setBox = (p: Partial<typeof b.boxes[number]>) => commit(refit({ ...b, boxes: b.boxes.map((g) => (g.id === sel ? sized({ ...g, ...p }) : g)) })), setRail = (p: object) => commit({ ...b, auto: false, rails: b.rails.map((r) => (r.id === sel ? { ...r, ...p } : r)) }), setPost = (p: object) => commit({ ...b, auto: false, posts: b.posts.map((r) => (r.id === sel ? { ...r, ...p } : r)) });
  const R = 8 / k, HIT = 20 / k, grip = (key: string, x: number, y: number, q: Drag, label: string, cursor: string, big = false) => <g key={key} role="button" aria-label={label} style={{ cursor }} onPointerDown={(e) => begin(e, q)}><title>{label}</title><circle cx={x} cy={y} r={HIT} fill="transparent" /><circle cx={x} cy={y} r={big ? R * 1.25 : R} fill={big ? "#1d4ed8" : "#fff"} stroke={big ? "#fff" : "#c026d3"} strokeWidth={2 / k} /></g>;
  const hot = "#c026d3", midY = Y((z.y0 + z.y1) / 2);

  return (
    <div className="sk cad sb" role="dialog" aria-modal="true" aria-label="Strut builder">
      <div className="sk-head"><b>Strut builder</b><input className="cad-name" aria-label="Name" value={a.name} maxLength={80} onChange={(e) => onChange({ name: e.target.value })} />
        <button className="btn" disabled={!past.length} onClick={undo}>Undo</button><button className="btn" disabled={!ahead.length} onClick={redo}>Redo</button><span style={{ flex: 1 }} /><button className="btn on" onClick={onClose}>Done</button></div>
      <div className="sk-tools">
        <select aria-label="Start from" value="" onChange={(e) => { const s = STARTERS.find((q) => q.key === e.target.value); if (s) { commit(s.make()); setSel(null); setMsg(`${s.label}. Change the boxes and it refits.`); } }}><option value="">Start from…</option>{STARTERS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select>
        <select aria-label="Add a box" value="" onChange={(e) => { const g = GEAR.find((q) => q.name === e.target.value); if (g) { const r = addBox(b, g); commit(r.b); setSel(r.id); } }}><option value="">+ Box or gear…</option>{GEAR.map((g) => <option key={g.name}>{g.name}</option>)}</select>
        <span className="sk-sep" /><button className="tbtn" onClick={() => { const r = addRail(b); commit(r.b); setSel(r.id); }}>+ Rail</button>{!wall && <button className="tbtn" onClick={() => { const r = addPost(b); commit(r.b); setSel(r.id); }}>+ Post</button>}
        <button className={`tbtn${b.auto ? " on" : ""}`} aria-pressed={b.auto} disabled={!b.boxes.length} title="Keeps the posts and rails sized to the boxes" onClick={() => { commit(b.auto ? { ...b, auto: false } : fit({ ...b, auto: true })); setMsg(b.auto ? "The strut stays as it is when boxes change." : "The strut refits whenever a box changes."); }}>Fit to the boxes</button><button className="tbtn" disabled={!sel} onClick={del}>Remove</button>
      </div>
      <div className="sk-body">
        <div className="sk-view" ref={wrap}>
          <svg ref={svg} viewBox={vb.join(" ")} style={{ position: "absolute", inset: 0 }} onPointerDown={() => setSel(null)} onPointerMove={move} onPointerUp={(e) => drop(e)} onPointerCancel={(e) => drop(e, true)} aria-label={`Front view of ${a.name}`}>
            <g transform={`translate(0 ${shift})`}>
              {d.prims.map((p, i) => p.t === "rect" ? <rect key={i} x={p.x} y={p.y} width={p.w} height={p.h} fill={p.fill === "ground" ? "#b8bec7" : p.fill === "box" ? "#fff" : p.fill === "none" ? "none" : "#dfe7f0"} stroke="#1e293b" strokeWidth={0.12} /> : p.t === "circle" ? <circle key={i} cx={p.x} cy={p.y} r={p.r} fill="#1e293b" /> : p.t === "line" ? <line key={i} x1={p.x1} y1={p.y1} x2={p.x2} y2={p.y2} stroke="#64748b" strokeWidth={0.08} /> : <text key={i} x={p.x} y={p.y} fontSize={p.size} fontFamily="Arial, sans-serif" fill="#0f172a" textAnchor="middle" dominantBaseline="central">{p.s}</text>)}
              {!wall && b.posts.map((p) => <rect key={p.id} data-piece="post" x={p.x - HALF - 4 / k} y={Y(p.y + p.len)} width={2 * HALF + 8 / k} height={p.len} fill="transparent" stroke={sel === p.id ? hot : "none"} strokeWidth={2 / k} style={{ cursor: "ew-resize" }} onPointerDown={(e) => begin(e, { k: "piece", e: { piece: p.id, grip: "move" } })} />)}
              {b.rails.map((r) => <rect key={r.id} data-piece="rail" x={r.x} y={Y(r.y + HALF) - 4 / k} width={r.len} height={2 * HALF + 8 / k} fill="transparent" stroke={sel === r.id ? hot : "none"} strokeWidth={2 / k} style={{ cursor: "move" }} onPointerDown={(e) => begin(e, { k: "piece", e: { piece: r.id, grip: "move" } })} />)}
              {b.boxes.map((g) => <rect key={g.id} data-piece="box" x={g.x} y={Y(g.y + g.h)} width={g.w} height={g.h} fill="transparent" stroke={sel === g.id ? hot : "none"} strokeWidth={2 / k} style={{ cursor: "move" }} onPointerDown={(e) => begin(e, { k: "piece", e: { piece: g.id, grip: "move" } })} />)}
              {rail && <>{grip("a", rail.x, Y(rail.y), { k: "piece", e: { piece: rail.id, grip: "a" } }, "Stretch this end", "ew-resize")}{grip("b", rail.x + rail.len, Y(rail.y), { k: "piece", e: { piece: rail.id, grip: "b" } }, "Stretch this end", "ew-resize")}<text x={rail.x + rail.len / 2} y={Y(rail.y) - HALF - 12 / k} fontSize={14 / k} textAnchor="middle" fill={hot} stroke="#fff" strokeWidth={3 / k} paintOrder="stroke">{fmtIn(rail.len)} long, {fmtIn(rail.y)} up</text></>}
              {post && !wall && <>{grip("a", post.x, Y(post.y), { k: "piece", e: { piece: post.id, grip: "a" } }, "Stretch the bottom", "ns-resize")}{grip("b", post.x, Y(post.y + post.len), { k: "piece", e: { piece: post.id, grip: "b" } }, "Stretch the top", "ns-resize")}<text x={post.x + 14 / k} y={Y(post.y + post.len / 2)} fontSize={14 / k} fill={hot} stroke="#fff" strokeWidth={3 / k} paintOrder="stroke">{fmtIn(post.len)}</text></>}
              {box && grip("b", box.x + box.w, Y(box.y + box.h), { k: "piece", e: { piece: box.id, grip: "b" } }, "Resize this box", "nesw-resize")}
              {(b.rails.length > 0 || b.posts.length > 1) && <>{grip("L", z.x0 - 30 / k, midY, { k: "side", side: "left" }, "Stretch the whole stand to the left", "ew-resize", true)}{grip("R", z.x1 + 30 / k, midY, { k: "side", side: "right" }, "Stretch the whole stand to the right", "ew-resize", true)}</>}
              {grip("U", (z.x0 + z.x1) / 2, Y(z.y1) - 30 / k, { k: "side", side: "up" }, "Raise or lower everything", "ns-resize", true)}
              <text x={(z.x0 + z.x1) / 2} y={Y(z.y0) + (b.base === "roof" ? 3 : 1.2) + 20 / k} fontSize={14 / k} textAnchor="middle" fill="#334155">{b.rails.length ? `${fmtIn(Math.max(...b.rails.map((r) => r.x + r.len)) - Math.min(...b.rails.map((r) => r.x)))} wide, ` : ""}{fmtIn(wall ? z.y1 - z.y0 : z.y1)} high</text>
            </g>
          </svg>
        </div>
        <div className="sk-side">
          <p className="muted" role="status">{msg}</p>
          {box && <div className="sk-card"><b>Box</b><label className="sb-num"><span>Name</span><input value={box.name} maxLength={60} onChange={(e) => setB({ ...b, boxes: b.boxes.map((g) => (g.id === sel ? { ...g, name: e.target.value } : g)) })} onBlur={() => onChange({ build: b })} /></label><div className="sb-two"><Num label="Wide, in" value={box.w} min={2} max={240} onChange={(w) => setBox({ w })} /><Num label="High, in" value={box.h} min={2} max={240} onChange={(h) => setBox({ h })} /><Num label="Weight, lb" value={box.lb} min={0} max={20000} onChange={(lb) => setBox({ lb })} /><Num label={wall ? "Bottom, in up" : "Off the floor, in"} value={box.y} min={0} max={400} onChange={(y) => setBox({ y })} /></div><p className="muted">Typical size and weight. Type the real ones from the cut sheet, and check the rails against its mounting holes.</p></div>}
          {rail && <div className="sk-card"><b>Rail</b><div className="sb-two"><Num label="Length, in" value={rail.len} min={4} max={240} onChange={(len) => setRail({ len })} /><Num label="Height to center, in" value={rail.y} min={1} max={400} onChange={(y) => setRail({ y })} /></div><p className="muted">Works at {chk.rails.find((r) => r.id === rail.id)?.pct ?? 0}% of the channel's rating.</p></div>}
          {post && !wall && <div className="sk-card"><b>Post</b><div className="sb-two"><Num label="Length, in" value={post.len} min={4} max={480} onChange={(len) => setPost({ len })} /></div><p className="muted">Carries {Math.round(chk.posts.find((p) => p.id === post.id)?.lb ?? 0)} lb.</p></div>}
          <div className="sk-card"><b>How it's built</b>
            <label className="sb-num"><span>Held</span><select value={b.base} onChange={(e) => { const base = e.target.value as Base; commit(b.boxes.length ? fit({ ...b, base, auto: true }) : { ...b, base }); setSel(null); }}>{(Object.keys(BASE_LABEL) as Base[]).map((q) => <option key={q} value={q}>{BASE_LABEL[q]}</option>)}</select></label>
            {b.base === "deck" && <Num label="Floor to structure, in" value={b.clearIn} min={24} max={480} onChange={(clearIn) => commit(b.boxes.length ? fit({ ...b, clearIn }) : { ...b, clearIn, posts: b.posts.map((p) => ({ ...p, len: clearIn })) })} />}
            {!wall && <label className="sb-num"><span>Posts</span><select value={b.single ? "1" : "2"} disabled={!b.boxes.length} onChange={(e) => { const single = e.target.value === "1"; commit(fit({ ...b, single, auto: true, ...(single ? { joint: "fitting" as const } : {}) })); setSel(null); }}><option value="2">Two, and one more every 4 ft</option><option value="1">One in the middle</option></select></label>}
            {!wall && <label className="sb-num"><span>Rail to post</span><select value={b.joint} onChange={(e) => commit({ ...b, joint: e.target.value as Build["joint"] })}><option value="bolt">1/2" bolt through the slot</option><option value="fitting">U-shaped crossing fitting</option></select></label>}
            <label className="sb-num"><span>Channel</span><select value={a.channel} onChange={(e) => onChange({ channel: e.target.value as Channel })}>{(Object.keys(CHANNEL) as Channel[]).map((c) => <option key={c} value={c}>{CHANNEL[c].label}</option>)}</select></label>
            {(b.base === "floor" || b.base === "roof") && <label className="cad-check"><input type="checkbox" checked={b.braces} onChange={(e) => commit({ ...b, braces: e.target.checked })} /> Back brace behind each post</label>}
            <label className="cad-check"><input type="checkbox" checked={a.endCaps} onChange={(e) => onChange({ endCaps: e.target.checked })} /> End caps</label></div>
          <div className="sk-card"><b>Load details</b>{chk.notes?.map((q) => <p key={q}>{q}</p>)}{chk.warnings.map((w) => <p key={w} className="sk-issue">{w}</p>)}<p className="muted">{STRUT_NOTE}</p></div>
          <div className="sk-card"><b>Cut and parts</b>{parts.cuts.map((c) => <p key={c.lenIn}>{c.qty} × strut, {fmtIn(c.lenIn)}</p>)}{parts.parts.filter((p) => p.unit === "ea").map((p) => <p key={p.name}>{p.qty} × {p.name}</p>)}<p className="muted">Cut halfway between slots, so every piece starts 1" from a slot's center.</p></div>
        </div>
      </div>
    </div>
  );
}
