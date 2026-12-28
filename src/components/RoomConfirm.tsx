import { useEffect, useMemo, useRef, useState } from "react";
import { area, pointInPoly } from "../lib/resi/geom";
import { innerPoint, whyDoubtful } from "../lib/vision/rooms";
import { roomColor } from "../lib/resi/review";
import { ROOM_TYPES } from "../lib/resi/ops";
import type { Pt, Room, RoomType } from "../lib/resi/types";
import "./roomconfirm.css";

export type ConfirmStart = {
  rooms: Room[]; doubts: Record<string, string[]>;
  /** A picture of the plan and the part of the sheet it shows, in feet. */
  picture: { url: string; w: number; h: number; x0: number; y0: number; ftPerPx: number };
  note?: string;
};

const near = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/** One screen to check every room before anything is laid out: colors on the plan, doubtful rooms first, one big button when it looks right. */
export function RoomConfirm({ start, onDone, onCancel }: { start: ConfirmStart; onDone: (rooms: Room[], removed: Room[]) => void; onCancel: () => void }) {
  const { picture: pic } = start;
  const [rooms, setRooms] = useState(start.rooms), [sel, setSel] = useState<string | null>(null), [seen, setSeen] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState(false), [box, setBox] = useState<{ a: Pt; b: Pt } | null>(null), [drag, setDrag] = useState<{ id: string; i: number } | null>(null);
  const [zoom, setZoom] = useState(1), [past, setPast] = useState<Room[][]>([]), [removed, setRemoved] = useState<Room[]>([]);
  const svg = useRef<SVGSVGElement>(null), view = useRef<HTMLDivElement>(null), nameIn = useRef<HTMLInputElement>(null);
  const [fit, setFit] = useState(400);
  // `fit` is the width at which the whole plan shows
  useEffect(() => { const el = view.current; if (!el) return; const f = () => setFit(Math.max(120, Math.min(el.clientWidth, (el.clientHeight * pic.w) / pic.h))); f(); const o = new ResizeObserver(f); o.observe(el); return () => o.disconnect(); }, [pic]);
  const width = fit * zoom, k = pic.w / width; // picture pixels per screen pixel
  const px = (p: Pt): Pt => ({ x: (p.x - pic.x0) / pic.ftPerPx, y: (p.y - pic.y0) / pic.ftPerPx });
  const ft = (e: { clientX: number; clientY: number }): Pt => { const r = svg.current!.getBoundingClientRect(); return { x: pic.x0 + ((e.clientX - r.left) / r.width) * pic.w * pic.ftPerPx, y: pic.y0 + ((e.clientY - r.top) / r.height) * pic.h * pic.ftPerPx }; };
  const change = (next: Room[]) => { setPast((p) => [...p.slice(-40), rooms]); setRooms(next); };
  const patch = (id: string, p: Partial<Room>) => { change(rooms.map((r) => (r.id === id ? { ...r, ...p } : r))); ok(id); };
  const ok = (id: string) => setSeen((s) => new Set(s).add(id));
  const why = useMemo(() => new Map(rooms.map((r) => [r.id, seen.has(r.id) ? [] : whyDoubtful(r, rooms, start.doubts)])), [rooms, seen, start.doubts]);
  const list = [...rooms].sort((a, b) => Number(!!why.get(b.id)!.length) - Number(!!why.get(a.id)!.length)), open = list.filter((r) => why.get(r.id)!.length), chosen = rooms.find((r) => r.id === sel) ?? null;

  const pick = (id: string | null, show = false) => {
    setSel(id); setAdding(false); if (!id || !show) return;
    const r = rooms.find((x) => x.id === id), el = view.current; if (!r || !el) return; const c = px(innerPoint(r.poly)), q = r.poly.map(px);
    // close enough that a small room's corners can be told apart under a finger
    const size = Math.max(Math.max(...q.map((p) => p.x)) - Math.min(...q.map((p) => p.x)), Math.max(...q.map((p) => p.y)) - Math.min(...q.map((p) => p.y))) / (pic.w / fit), z = Math.min(6, Math.max(zoom, (0.45 * Math.min(el.clientWidth, el.clientHeight)) / Math.max(1, size)));
    setZoom(z); const at = pic.w / (fit * z); requestAnimationFrame(() => el.scrollTo({ left: c.x / at - el.clientWidth / 2, top: c.y / at - el.clientHeight / 2 }));
  };
  const remove = (r: Room) => { change(rooms.filter((x) => x.id !== r.id)); setRemoved((l) => [...l, r]); setSel(null); };
  const undo = () => { const p = past[past.length - 1]; if (!p) return; setPast(past.slice(0, -1)); setRooms(p); setRemoved((l) => l.filter((r) => !p.some((x) => x.id === r.id))); };
  const zoomBy = (f: number) => { const el = view.current, z = Math.min(6, Math.max(1, zoom * f)); if (!el || z === zoom) return; const cx = (el.scrollLeft + el.clientWidth / 2) / zoom, cy = (el.scrollTop + el.clientHeight / 2) / zoom; setZoom(z); requestAnimationFrame(() => el.scrollTo(cx * z - el.clientWidth / 2, cy * z - el.clientHeight / 2)); };
  useEffect(() => { const h = (e: KeyboardEvent) => { e.stopPropagation(); if (e.key === "Escape") { if (adding) setAdding(false); else if (sel) setSel(null); } if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !/^(INPUT|SELECT)$/.test((e.target as HTMLElement).tagName)) { e.preventDefault(); undo(); } }; window.addEventListener("keydown", h, true); return () => window.removeEventListener("keydown", h, true); });

  const drew = useRef(0); // the click that ends a drawn box is not a tap on the plan
  const tapPlan = (e: React.MouseEvent) => { if (adding || Date.now() - drew.current < 400) return; const p = ft(e), hit = rooms.filter((r) => pointInPoly(p, r.poly)).sort((a, b) => area(a.poly) - area(b.poly))[0]; pick(hit?.id ?? null); };
  const endBox = () => {
    const b = box; setBox(null); if (!b) return; drew.current = Date.now(); const x0 = Math.min(b.a.x, b.b.x), x1 = Math.max(b.a.x, b.b.x), y0 = Math.min(b.a.y, b.b.y), y1 = Math.max(b.a.y, b.b.y); if (x1 - x0 < 1.5 || y1 - y0 < 1.5) return;
    const id = `r${Math.max(0, ...rooms.map((r) => Number(r.id.replace(/\D/g, "")) || 0), ...removed.map((r) => Number(r.id.replace(/\D/g, "")) || 0)) + 1}`;
    change([...rooms, { id, name: "New room", type: "other", poly: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }], openings: [] }]); ok(id); setSel(id); setAdding(false); setTimeout(() => nameIn.current?.select(), 50);
  };
  const hr = 9 * k;

  return (
    <div className="rc" role="dialog" aria-modal="true" aria-label="Check the rooms">
      <header className="rc-head">
        <div className="rc-title"><b>Check the rooms</b><span>{open.length ? `${rooms.length} room${rooms.length === 1 ? "" : "s"}, ${open.length} to look at` : `${rooms.length} room${rooms.length === 1 ? "" : "s"}`}</span></div>
        <button className="rc-btn" disabled={!past.length} onClick={undo}>Undo</button>
        <button className="rc-btn" onClick={onCancel}>Cancel</button>
      </header>
      <div className="rc-body">
        <div className="rc-plan">
          <div className="rc-view" ref={view} data-adding={adding || undefined}>
            <svg ref={svg} width={width} height={(width * pic.h) / pic.w} viewBox={`0 0 ${pic.w} ${pic.h}`} onClick={tapPlan} style={{ touchAction: adding || drag ? "none" : "pan-x pan-y" }}
              onPointerDown={(e) => { if (!adding) return; e.currentTarget.setPointerCapture(e.pointerId); const p = ft(e); setBox({ a: p, b: p }); }} onPointerMove={(e) => { if (box) setBox({ a: box.a, b: ft(e) }); }} onPointerUp={endBox} onPointerCancel={() => setBox(null)}>
              <image href={pic.url} width={pic.w} height={pic.h} />
              {rooms.map((r) => { const c = px(innerPoint(r.poly)), col = roomColor(rooms, r.id), d = why.get(r.id)!.length > 0, on = r.id === sel, wide = (Math.max(...r.poly.map((p) => p.x)) - Math.min(...r.poly.map((p) => p.x))) / pic.ftPerPx / k; return (
                <g key={r.id} pointerEvents="none">
                  <polygon data-room={r.name} points={r.poly.map((p) => { const q = px(p); return `${q.x},${q.y}`; }).join(" ")} fill={col} fillOpacity={on ? 0.45 : 0.26} stroke={d ? "#b45309" : col} strokeWidth={(on || d ? 3 : 2) * k} strokeDasharray={d ? `${7 * k} ${4 * k}` : undefined} />
                  {(on || wide > r.name.length * 5.5) && <text x={c.x} y={c.y} textAnchor="middle" dominantBaseline="middle" fontSize={(on ? 14 : 12) * k} fontWeight={700} fill="#0f172a" stroke="#fff" strokeWidth={3.5 * k} style={{ paintOrder: "stroke" }}>{r.name}</text>}
                </g>); })}
              {chosen && !adding && chosen.poly.map((p, i) => { const q = px(p); return (
                <g key={i} style={{ cursor: "move", touchAction: "none" }} onClick={(e) => e.stopPropagation()}
                  onPointerDown={(e) => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); setPast((h) => [...h.slice(-40), rooms]); setDrag({ id: chosen.id, i }); }}
                  onPointerMove={(e) => { if (drag?.i !== i) return; const to = ft(e), n = chosen.poly.length, prev = chosen.poly[(i + n - 1) % n]!, next = chosen.poly[(i + 1) % n]!, t = 8 * k * pic.ftPerPx; const at = { x: Math.abs(to.x - prev.x) < t ? prev.x : Math.abs(to.x - next.x) < t ? next.x : to.x, y: Math.abs(to.y - prev.y) < t ? prev.y : Math.abs(to.y - next.y) < t ? next.y : to.y }; setRooms((rs) => rs.map((r) => (r.id === chosen.id ? { ...r, poly: r.poly.map((v, j) => (j === i ? at : v)) } : r))); }}
                  onPointerUp={() => { if (!drag) return; setDrag(null); const was = past[past.length - 1]?.find((r) => r.id === chosen.id); if (was && near(was.poly[i]!, chosen.poly[i]!) < 0.05) setPast((h) => h.slice(0, -1)); else ok(chosen.id); }} onPointerCancel={() => { if (drag) { setDrag(null); undo(); } }}>
                  <circle cx={q.x} cy={q.y} r={hr * 2.2} fill="transparent" /><circle data-corner={i} cx={q.x} cy={q.y} r={hr * 0.85} fill="#0f172a" stroke="#fff" strokeWidth={2 * k} />
                </g>); })}
              {box && (() => { const a = px(box.a), b = px(box.b); return <rect x={Math.min(a.x, b.x)} y={Math.min(a.y, b.y)} width={Math.abs(a.x - b.x)} height={Math.abs(a.y - b.y)} fill="#2f6fed33" stroke="#2f6fed" strokeWidth={2 * k} />; })()}
            </svg>
          </div>
          <div className="rc-tools">
            <button className="rc-btn" aria-label="Zoom out" disabled={zoom <= 1} onClick={() => zoomBy(1 / 1.5)}>−</button>
            <button className="rc-btn" aria-label="Zoom in" disabled={zoom >= 6} onClick={() => zoomBy(1.5)}>+</button>
            <button className={"rc-btn" + (adding ? " on" : "")} onClick={() => { setAdding(!adding); setSel(null); }}>{adding ? "Drag a box over the room" : "Add a room"}</button>
          </div>
        </div>
        <aside className="rc-side">
          {chosen && <div className="rc-edit">
            {why.get(chosen.id)!.map((w, i) => <p key={i} className="rc-why">{w[0]!.toUpperCase() + w.slice(1)}.</p>)}
            <label>Name<input ref={nameIn} value={chosen.name} maxLength={60} onChange={(e) => patch(chosen.id, { name: e.target.value })} /></label>
            <label>Kind<select value={chosen.type} onChange={(e) => patch(chosen.id, { type: e.target.value as RoomType })}>{ROOM_TYPES.map((t) => <option key={t}>{t}</option>)}</select></label>
            <div className="rc-row"><span>{Math.round(area(chosen.poly))} sq ft. Drag its corners to fix the shape.</span></div>
            <div className="rc-row"><button className="rc-btn" onClick={() => { ok(chosen.id); const n = open.find((r) => r.id !== chosen.id); pick(n?.id ?? null, true); }}>{open.some((r) => r.id !== chosen.id) ? "This one is right, next" : "This one is right"}</button><button className="rc-btn danger" onClick={() => remove(chosen)}>Delete room</button></div>
          </div>}
          {start.note && !chosen && <p className="rc-note">{start.note}</p>}
          <ul className="rc-list">
            {list.map((r) => { const w = why.get(r.id)!; return <li key={r.id}><button className={r.id === sel ? "on" : ""} onClick={() => pick(r.id, true)}><i style={{ background: roomColor(rooms, r.id) }} /><span><b>{r.name || "No name"}</b>{w.length > 0 && <em>{w[0]}</em>}</span><small>{Math.round(area(r.poly))} sq ft</small></button></li>; })}
          </ul>
        </aside>
      </div>
      <footer className="rc-foot"><button className="rc-go" disabled={!rooms.length} onClick={() => onDone(rooms.map((r) => ({ ...r, name: r.name.trim() || "Room", confirmed: true })), removed)}>Looks right</button></footer>
    </div>
  );
}
