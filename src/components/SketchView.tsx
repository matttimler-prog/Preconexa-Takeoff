import { useEffect, useMemo, useRef, useState } from "react";
import { dimStrings } from "../lib/sketch/annotate";
import { doorShape } from "../lib/sketch/dxf";
import { fmtInches } from "../lib/sketch/feetinches";
import { jointMap, onSeg, type Pt, type Sketch } from "../lib/sketch/model";
import { heldBy, lineOf } from "../lib/sketch/ops";
import { unwarp, warp, type Plan } from "../lib/sketch/plan";
import type { Solved } from "../lib/sketch/solve";

export type Tool = "move" | "wall" | "door" | "window" | "opening" | "room" | "size";
export type Pick = { kind: "wall" | "opening" | "room" | "dim" | "loose"; id: string } | null;
type P = { s: Sketch; v: Solved; plan: Plan; img: string; view: "true" | "sketch"; tool: Tool; pick: Pick; faint: number; mark: Pt | null; sizeFrom: string | null; onPick: (p: Pick) => void; onTap: (p: Pt) => void; onWall: (a: Pt, b: Pt) => void; onMove: (joint: string, ax: "x" | "y", to: number) => void; onHeld: (t: string) => void; onSlide: (id: string, at: number) => void };

/** The plan on screen. "True scale" shows solved inches; "On the sketch" lays the walls over the drawing. Touches come back as drawn pixels. */
export default function SketchView(o: P) {
  const { s, v, plan } = o, tru = o.view === "true", svg = useRef<SVGSVGElement>(null), [cam, setCam] = useState({ x: 0, y: 0, z: 1 }), touches = useRef(new Map<number, Pt>()), pinch = useRef<{ d: number; m: Pt; cam: typeof cam } | null>(null), act = useRef<{ kind: "pan" | "wall" | "line" | "slide"; at: Pt; raw: Pt; id?: string; ax?: "x" | "y"; joint?: string; cam: typeof cam; moved: boolean; told?: boolean } | null>(null), [ghost, setGhost] = useState<{ a: Pt; b: Pt } | null>(null), [slide, setSlide] = useState<{ joint: string; ax: "x" | "y"; to: number } | null>(null);
  const [size, setSize] = useState({ w: 700, h: 500 }); useEffect(() => { const e = svg.current!, r = new ResizeObserver(() => { const b = e.getBoundingClientRect(); if (b.width > 20 && b.height > 20) setSize({ w: b.width, h: b.height }); }); r.observe(e); return () => r.disconnect(); }, []);
  const to = useMemo(() => (tru ? warp(s, v) : (p: Pt) => p), [s, v, tru]), from = useMemo(() => (tru ? unwarp(s, v) : (p: Pt) => p), [s, v, tru]), by = useMemo(() => jointMap(s), [s]), at = (id: string): Pt => (tru ? v.pos.get(id)! : by.get(id)!);
  // the drawing behind the true plan: stretched to sit on it as well as an even stretch can
  const back = useMemo(() => { if (!tru) return { x: 0, y: 0, w: s.w, h: s.h }; const m = (ax: "x" | "y") => { const l = s.joints; if (!l.length) return { k: 1, o: 0 }; const a = l.reduce((t, j) => t + j[ax], 0) / l.length, b = l.reduce((t, j) => t + v.pos.get(j.id)![ax], 0) / l.length; let n = 0, d = 0; for (const j of l) { n += (j[ax] - a) * (v.pos.get(j.id)![ax] - b); d += (j[ax] - a) ** 2; } const k = d ? n / d : v.inPerPx[ax]; return { k, o: b - a * k }; }, X = m("x"), Y = m("y"); return { x: X.o, y: Y.o, w: s.w * X.k, h: s.h * Y.k }; }, [s, v, tru]);
  const span = tru ? Math.max(plan.box.x1 - plan.box.x0, plan.box.y1 - plan.box.y0, 60) : Math.max(s.w, s.h), k = tru ? span / 7.5 : 0, pad = tru ? span * 0.17 : 0, base = tru && s.walls.length ? { x: plan.box.x0 - pad, y: plan.box.y0 - pad, w: plan.box.x1 - plan.box.x0 + pad * 1.35, h: plan.box.y1 - plan.box.y0 + pad * 1.35 } : { x: 0, y: 0, w: s.w, h: s.h };
  const vb = { x: base.x + cam.x, y: base.y + cam.y, w: base.w / cam.z, h: base.h / cam.z }, u = Math.max(base.w / size.w, base.h / size.h) / Math.sqrt(cam.z); // about one screen pixel, growing gently as you zoom in
  const pt = (e: { clientX: number; clientY: number }): Pt => { const m = svg.current!.getScreenCTM()!; const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse()); return { x: q.x, y: q.y }; }, px = () => 1 / (svg.current?.getScreenCTM()?.a || 1);
  const zoom = (f: number, c?: Pt) => setCam((q) => { const z = Math.max(1, Math.min(12, q.z * f)), w0 = base.w / q.z, h0 = base.h / q.z, w1 = base.w / z, h1 = base.h / z, fx = c ? (c.x - base.x - q.x) / w0 : 0.5, fy = c ? (c.y - base.y - q.y) / h0 : 0.5; return z === 1 ? { x: 0, y: 0, z } : { z, x: q.x + (w0 - w1) * fx, y: q.y + (h0 - h1) * fy }; });
  const wallAt = (p: Pt, r: number) => s.walls.map((w) => ({ w, d: onSeg(p, at(w.a), at(w.b)) })).filter((e) => e.d.d < r).sort((a, b) => a.d.d - b.d.d)[0];
  const down = (e: React.PointerEvent) => {
    touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); svg.current!.setPointerCapture(e.pointerId);
    if (touches.current.size === 2) { const [a, b] = [...touches.current.values()] as [Pt, Pt]; pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y), m: pt({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 }), cam }; act.current = null; setGhost(null); setSlide(null); return; }
    const p = pt(e), r = 16 * px(), raw = { x: e.clientX, y: e.clientY }; if (o.tool === "wall") { act.current = { kind: "wall", at: p, raw, cam, moved: false }; return; }
    if (o.tool === "move") {
      const g = plan.openings.length ? s.openings.map((q) => { const w = s.walls.find((z) => z.id === q.wall); if (!w) return null; const a = at(w.a), b = at(w.b), m = { x: a.x + (b.x - a.x) * q.at, y: a.y + (b.y - a.y) * q.at }; return { q, d: Math.hypot(m.x - p.x, m.y - p.y) }; }).filter((x) => x && x.d < r * 1.2).sort((a, b) => a!.d - b!.d)[0] : null; if (g) { act.current = { kind: "slide", id: g.q.id, at: p, raw, cam, moved: false }; return; }
      const hit = wallAt(p, r); if (hit) { const { w } = hit, end = w.dir === "a" ? (hit.d.t < 0.5 ? w.a : w.b) : w.a; act.current = { kind: "line", id: w.id, joint: end, ...(w.dir === "a" ? {} : { ax: w.dir === "h" ? ("y" as const) : ("x" as const) }), at: p, raw, cam, moved: false }; return; }
    }
    act.current = { kind: "pan", at: p, raw, cam, moved: false };
  };
  const move = (e: React.PointerEvent) => {
    if (!touches.current.has(e.pointerId)) return; touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current && touches.current.size === 2) { const [a, b] = [...touches.current.values()] as [Pt, Pt]; zoom(Math.hypot(a.x - b.x, a.y - b.y) / pinch.current.d, pinch.current.m); pinch.current.d = Math.hypot(a.x - b.x, a.y - b.y); return; }
    const a = act.current; if (!a) return; if (!a.moved && Math.hypot(e.clientX - a.raw.x, e.clientY - a.raw.y) < 5) return; a.moved = true;
    if (a.kind === "pan") { const f = px(); setCam((c) => ({ ...c, x: a.cam.x - (e.clientX - a.raw.x) * f, y: a.cam.y - (e.clientY - a.raw.y) * f })); return; } const p = pt(e);
    if (a.kind === "wall") { let b = p; if (Math.abs(b.y - a.at.y) < Math.abs(b.x - a.at.x) * 0.16) b = { x: b.x, y: a.at.y }; else if (Math.abs(b.x - a.at.x) < Math.abs(b.y - a.at.y) * 0.16) b = { x: a.at.x, y: b.y }; setGhost({ a: a.at, b }); return; }
    if (a.kind === "slide") { const q = s.openings.find((z) => z.id === a.id), w = q && s.walls.find((z) => z.id === q.wall); if (w) o.onSlide(a.id!, onSeg(p, at(w.a), at(w.b)).t); return; }
    const ax = a.ax ?? (Math.abs(p.x - a.at.x) > Math.abs(p.y - a.at.y) ? "x" : "y"), held = heldBy(s, v, a.joint!, ax); if (held.length) { if (!a.told) { a.told = true; o.onPick({ kind: "wall", id: a.id! }); o.onHeld(`This wall is held by ${held.slice(0, 3).map((d) => fmtInches(d.inches)).join(" and ")}. Change that size to move it.`); } return; }
    setSlide({ joint: a.joint!, ax, to: p[ax] });
  };
  const up = (e: React.PointerEvent) => {
    touches.current.delete(e.pointerId); if (pinch.current) { if (!touches.current.size) pinch.current = null; return; } const a = act.current; act.current = null; if (!a) return; const p = pt(e);
    if (a.kind === "wall") { if (ghost) o.onWall(from(ghost.a), from(ghost.b)); setGhost(null); return; }
    if (slide) { const q = from({ x: slide.to, y: slide.to }); o.onMove(slide.joint, slide.ax, q[slide.ax]); setSlide(null); return; }
    if (a.moved) return; if (o.tool !== "move" && o.tool !== "size") { o.onTap(from(p)); return; }
    if (a.kind === "slide") { o.onPick({ kind: "opening", id: a.id! }); return; }
    const room = o.tool === "move" ? s.rooms.map((r) => ({ r, q: to(r) })).find((x) => Math.hypot(x.q.x - p.x, x.q.y - p.y) < 30 * px()) : null, hit = wallAt(p, 16 * px()); if (hit) o.onPick({ kind: "wall", id: hit.w.id }); else o.onPick(room ? { kind: "room", id: room.r.id } : null);
  };
  const moving = slide ? lineOf(s, slide.joint, slide.ax) : null, show = (id: string): Pt => (moving?.has(id) ? { ...at(id), [slide!.ax]: slide!.to } : at(id)), strings = tru ? dimStrings(s, v, plan, k) : [], sw = tru ? 1.2 * u : 1.6 * u, fs = 11.5 * u;
  const amber = "#c2570c", txt = (p: Pt, t: string, size: number, c = "#111827", rot = 0, b = false) => <text x={p.x} y={p.y} fontSize={size} fill={c} textAnchor="middle" dominantBaseline="central" fontWeight={b ? 700 : 400} transform={rot ? `rotate(${rot} ${p.x} ${p.y})` : undefined} style={{ paintOrder: "stroke", stroke: "#fff", strokeWidth: size * 0.22 }}>{t}</text>;
  return (
    <div className="sk-view">
      <svg ref={svg} data-testid="sketch-svg" viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} preserveAspectRatio="xMidYMid meet" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={(e) => { touches.current.delete(e.pointerId); act.current = null; pinch.current = null; setGhost(null); setSlide(null); }} onWheel={(e) => zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, pt(e))} style={{ cursor: o.tool === "move" ? "default" : "crosshair" }}>
        <image href={o.img} x={back.x} y={back.y} width={Math.max(1, back.w)} height={Math.max(1, back.h)} preserveAspectRatio="none" opacity={tru ? o.faint * 0.6 : o.faint} />
        {tru && !slide && plan.rooms.map((r, i) => <polygon key={i} points={r.poly.map((p) => `${p.x},${p.y}`).join(" ")} fill={r.assumed ? "rgba(194,87,12,.07)" : "rgba(29,78,216,.05)"} />)}
        {tru && !slide ? plan.pieces.map((w, i) => <polygon key={i} points={w.poly.map((p) => `${p.x},${p.y}`).join(" ")} fill={o.pick?.id === w.wall ? "#2563eb" : w.assumed ? amber : "#1f2937"} />)
          : s.walls.map((w) => { const a = show(w.a), b = show(w.b); return <line key={w.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={o.pick?.id === w.id || (moving && (moving.has(w.a) && moving.has(w.b))) ? "#2563eb" : v.assumed.has(w.id) ? amber : "#0f172a"} strokeWidth={tru ? 4 * u : 3.2 * u} strokeLinecap="round" opacity={0.85} />; })}
        {o.sizeFrom && s.walls.filter((w) => w.id === o.sizeFrom).map((w) => <line key="sf" x1={at(w.a).x} y1={at(w.a).y} x2={at(w.b).x} y2={at(w.b).y} stroke="#16a34a" strokeWidth={6 * u} opacity={0.7} />)}
        {tru && !slide && plan.openings.map((g) => { const c = o.pick?.id === g.id ? "#2563eb" : g.assumed ? amber : "#1f2937", q = (t: number, n: number) => ({ x: g.a.x + g.u.x * t + g.n.x * n, y: g.a.y + g.u.y * t + g.n.y * n }), l = (a: Pt, b: Pt, key: number, w = sw) => <line key={key} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={c} strokeWidth={w} />, d = doorShape(g), cr = (d.tip.x - d.hinge.x) * (d.latch.y - d.hinge.y) - (d.tip.y - d.hinge.y) * (d.latch.x - d.hinge.x);
          return <g key={g.id}>{g.kind === "window" ? [-g.thick / 2, 0, g.thick / 2].map((n, i) => l(q(0, n), q(g.width, n), i)) : g.kind === "door" && g.width <= 48 ? <>{l(d.hinge, d.tip, 0, sw * 1.6)}<path d={`M${d.tip.x} ${d.tip.y}A${g.width} ${g.width} 0 0 ${cr > 0 ? 1 : 0} ${d.latch.x} ${d.latch.y}`} fill="none" stroke={c} strokeWidth={sw * 0.7} /></> : <line x1={g.a.x} y1={g.a.y} x2={g.b.x} y2={g.b.y} stroke={c} strokeWidth={sw} strokeDasharray={`${5 * u} ${4 * u}`} />}</g>; })}
        {!tru && s.openings.map((g) => { const w = s.walls.find((z) => z.id === g.wall); if (!w) return null; const a = at(w.a), b = at(w.b), p = { x: a.x + (b.x - a.x) * g.at, y: a.y + (b.y - a.y) * g.at }; return <g key={g.id}><circle cx={p.x} cy={p.y} r={9 * u} fill="#fff" stroke={o.pick?.id === g.id ? "#2563eb" : "#0f766e"} strokeWidth={2 * u} />{txt(p, g.kind === "door" ? "D" : g.kind === "window" ? "W" : "O", 11 * u, "#0f766e", 0, true)}</g>; })}
        {!slide && strings.map((d, i) => <g key={i} stroke={d.assumed ? amber : "#475569"} strokeWidth={0.8 * u}><line x1={d.p.x} y1={d.p.y} x2={d.q.x} y2={d.q.y} /><line x1={d.a.x} y1={d.a.y} x2={d.p.x} y2={d.p.y} opacity={0.4} /><line x1={d.b.x} y1={d.b.y} x2={d.q.x} y2={d.q.y} opacity={0.4} /><g stroke="none">{txt(d.at, d.text, fs * 0.92, d.assumed ? amber : "#111827", d.upright ? -90 : (d.angle * 180) / Math.PI)}</g></g>)}
        {tru && !slide ? plan.rooms.map((r, i) => <g key={i}>{txt({ x: r.at.x, y: r.at.y - fs * 0.6 }, r.name || "Room", fs * 1.1, r.name ? "#1d4ed8" : "#94a3b8", 0, true)}{txt({ x: r.at.x, y: r.at.y + fs * 0.7 }, `${r.assumed ? "~" : ""}${Math.round(r.sqft)} sq ft`, fs * 0.9, r.assumed ? amber : "#334155")}</g>) : s.rooms.map((r) => <g key={r.id}>{txt(to(r), r.name, fs * 1.1, "#1d4ed8", 0, true)}</g>)}
        {!tru && s.dims.map((d) => { const a = by.get(d.a)!, b = by.get(d.b)!, m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; if (d.axis === "x") return <g key={d.id}><line x1={a.x} x2={b.x} y1={m.y} y2={m.y} stroke="#16a34a" strokeWidth={u} strokeDasharray={`${4 * u} ${4 * u}`} />{txt(m, fmtInches(d.inches), fs, "#15803d")}</g>; if (d.axis === "y") return <g key={d.id}><line x1={m.x} x2={m.x} y1={a.y} y2={b.y} stroke="#16a34a" strokeWidth={u} strokeDasharray={`${4 * u} ${4 * u}`} />{txt(m, fmtInches(d.inches), fs, "#15803d", -90)}</g>; return <g key={d.id}>{txt(m, fmtInches(d.inches), fs, "#15803d")}</g>; })}
        {ghost && <line x1={ghost.a.x} y1={ghost.a.y} x2={ghost.b.x} y2={ghost.b.y} stroke="#2563eb" strokeWidth={4 * u} strokeLinecap="round" opacity={0.7} />}
        {o.mark && (() => { const m = to(o.mark); return <circle cx={m.x} cy={m.y} r={16 * u} fill="none" stroke="#dc2626" strokeWidth={2.5 * u} />; })()}
      </svg>
      <div className="sk-zoom"><button className="tbtn" title="Zoom in" onClick={() => zoom(1.4)}>+</button><button className="tbtn" title="Zoom out" onClick={() => zoom(1 / 1.4)}>−</button><button className="tbtn" title="Fit the plan" onClick={() => setCam({ x: 0, y: 0, z: 1 })}>Fit</button></div>
    </div>
  );
}
