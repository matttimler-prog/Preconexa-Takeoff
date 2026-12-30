import { useEffect, useMemo, useState } from "react";
import type { CtxItem } from "./ContextMenu";
import type { ReactNode, RefObject } from "react";
import type { Takeoff } from "../lib/takeoff";
import { StdSymbol } from "./StdSymbol";
import { GROUPS, KINDS, isGear, kindsOf, type CKind } from "../lib/comm/kinds";
import { ROOM_LABEL, type CRoomType } from "../lib/comm/names";
import { applyC, downstream, lineV, looseDevices, newCLayout, quantities, quantitiesCsv, schedule, serviceCalc, supplyOf, type COp } from "../lib/comm/engine";
import { oneLineSvg } from "../lib/comm/oneline";
import { commPdf } from "../lib/comm/pdf";
import { commToTakeoff } from "../lib/comm/takeoffmap";
import { defaultCAssumptions, type CCircuit, type CDevice, type CLayout, type CRoom, type CVolts, type Poles, type Pt, type System } from "../lib/comm/types";
import { STD_OCP } from "../lib/comm/wire";
import { removeVertex, roomColor, splitEdge } from "../lib/resi/review";
import { area, centerOf, dist } from "../lib/resi/geom";
import { normDeg, wallSnap } from "../lib/resi/snap";
import { loadLetterhead } from "../lib/resi/directorypdf";
import type { Room } from "../lib/resi/types";
import { sayText, spotsIn, type Thing } from "../lib/saytext";
import SayBox from "./SayBox";

const SAY_C: Partial<Record<CKind, string[]>> = { troffer24: ["troffer", "2x4", "2x4 light", "2x4 troffer", "light fixture", "light"], troffer22: ["2x2", "2x2 light", "2x2 troffer"], downlight: ["downlight", "can light", "recessed light"], strip: ["strip light", "strip fixture"], highbay: ["high bay", "high bay light"], pendant: ["pendant"], sconce: ["sconce"], wallpack: ["wall pack"], polelight: ["pole light", "site light"], emunit: ["emergency light", "battery unit", "bug eye"], duplex: ["receptacle", "outlet", "duplex", "duplex outlet", "plug"], gfci: ["gfci", "gfi", "gfci outlet"], quad: ["quad", "quad receptacle", "quad outlet", "double duplex"], ig: ["ig receptacle"], wp: ["weatherproof receptacle", "wp receptacle", "outdoor receptacle"], twist: ["twist lock"], r208: ["208v receptacle", "208 volt receptacle"], sw: ["switch", "light switch"], sw3: ["three way switch", "3 way"], sw4: ["four way switch", "4 way"], swdim: ["dimmer"], occ: ["occupancy sensor", "motion sensor"], exfan: ["exhaust fan"], disc: ["disconnect"], jbox: ["j box", "junction box"], hornstrobe: ["horn strobe"], pullsta: ["pull station"], data: ["data outlet", "data drop", "data jack"], voice: ["voice data", "phone"], wap: ["access point", "wap", "wifi"], camera: ["camera"], reader: ["card reader"], tv: ["tv"], rack: ["data rack"] };
type Box = { x0: number; y0: number; x1: number; y1: number };
export type CommArgs = {
  t: Takeoff; apply: (f: (t: Takeoff) => Takeoff) => void; page: number; fpu: number | undefined; zoom: number; svgRef: RefObject<SVGSVGElement | null>; tool: string; open: boolean; say: (s: string) => void; projectName: string;
  readRooms: (o: { ft: number; area?: Box; onStatus: (s: string) => void }) => Promise<{ rooms: CRoom[]; labels: number }>;
  printedScale: () => Promise<{ text: string; feetPerPaperInch: number } | null>; applyPrintedScale: (c: { text: string; feetPerPaperInch: number }) => void;
};
type Mode = { k: "none" } | { k: "add"; kind: CKind } | { k: "trace"; pts: Pt[] } | { k: "area"; first?: Pt } | { k: "door"; kind: "door" | "exterior" | "opening" } | { k: "wire"; circuitId?: string } | { k: "wirearea"; first?: Pt } | { k: "panel"; system: System };
type Tab = "rooms" | "devices" | "circuits" | "panels" | "oneline" | "qty" | "setup";
const COLORS = ["#e11d48", "#2563eb", "#16a34a", "#d97706", "#7c3aed", "#0891b2", "#be185d", "#4d7c0f", "#b45309", "#1d4ed8"];
const R = (r: CRoom) => r as unknown as Room;
const save = (name: string, data: BlobPart, type: string) => { const u = URL.createObjectURL(new Blob([data], { type })), el = document.createElement("a"); el.href = u; el.download = name; el.click(); setTimeout(() => URL.revokeObjectURL(u), 60000); };
const arc = (a: Pt, b: Pt, k: number) => `M ${a.x * k} ${a.y * k} Q ${((a.x + b.x) / 2 - (b.y - a.y) * 0.16) * k} ${((a.y + b.y) / 2 + (b.x - a.x) * 0.16) * k} ${b.x * k} ${b.y * k}`;
const kva = (v: number) => (v / 1000).toFixed(1);
const boxOf = (a: Pt, b: Pt): Box => ({ x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) });

export function CSymbol({ kind, r, w, rot }: { kind: CKind; r: number; w: number; rot?: number }) { const k = KINDS[kind]; return <StdSymbol spec={k.std} r={r * (k.scale ?? 1)} color={k.color} sw={w} rot={rot} />; }
const Icon = ({ kind }: { kind: CKind }) => <svg width={30} height={22} viewBox="-15 -11 30 22" style={{ verticalAlign: "middle", overflow: "visible", flex: "none" }}><StdSymbol spec={KINDS[kind].std} r={5.6} color={KINDS[kind].color} sw={1.2} /></svg>;

export function useComm(a: CommArgs) {
  const { t, apply, page, fpu, zoom, svgRef, say } = a, layout = t.comm?.[page] ?? null;
  const [mode, setMode] = useState<Mode>({ k: "none" }), [tab, setTab] = useState<Tab>("rooms"), [busy, setBusy] = useState(false), [status, setStatus] = useState("");
  const [selDev, setSelDev] = useState<string | null>(null), [selC, setSelC] = useState<string | null>(null), [selRoom, setSelRoom] = useState<string | null>(null), [selPanel, setSelPanel] = useState<string | null>(null);
  const [planBox, setPlanBox] = useState<Record<number, Box>>({}), [layers, setLayers] = useState({ rooms: true, lighting: true, power: true, low: true, wires: "selected" as "all" | "selected" | "none" });
  const [drag, setDrag] = useState<{ id: string; at: Pt; rot?: number; moved: boolean } | null>(null), [vdrag, setVdrag] = useState<{ id: string; i: number; at: Pt } | null>(null);
  const [snap, setSnap] = useState(true), [addRot, setAddRot] = useState(0), [newC, setNewC] = useState({ name: "", type: "receptacle120" }), [find, setFind] = useState("");
  useEffect(() => { setMode({ k: "none" }); setSelDev(null); setSelC(null); setSelRoom(null); setSelPanel(null); }, [page]);

  const synced = t.measurements.some((m) => m.id.startsWith(`comm-${page}-`));
  const setLayout = (n: CLayout) => apply((x) => { const y: Takeoff = { ...x, comm: { ...(x.comm ?? {}), [page]: n } }; return synced && fpu ? commToTakeoff(y, n, page, fpu) : y; });
  const run = (op: COp) => { if (!layout) return null; const r = applyC(layout, op); if (r.error) { say(r.error); return null; } setLayout(r.layout); return r; };
  const toFt = (e: { clientX: number; clientY: number }): Pt | null => { const el = svgRef.current; if (!el || !fpu) return null; const b = el.getBoundingClientRect(); return { x: ((e.clientX - b.left) / zoom) * fpu, y: ((e.clientY - b.top) / zoom) * fpu }; };
  const tol = (px: number) => (px / zoom) * (fpu ?? 1);
  const place = (kind: CKind, p: Pt) => { const h = snap && KINDS[kind].wall && layout ? wallSnap(layout.rooms.map(R), p, Math.max(1.5, tol(22))) : null; return h ? { at: h.at, rot: h.rot as number | undefined, roomId: h.roomId as string | undefined } : { at: p, rot: undefined, roomId: undefined }; };

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (!a.open) return;
      const el = e.target as HTMLElement | null; if ((el && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "Escape" && mode.k !== "none") { setMode({ k: "none" }); return; }
      const d = layout?.devices.find((x) => x.id === selDev);
      if ((e.key === "Delete" || e.key === "Backspace") && d && mode.k === "none") { e.preventDefault(); e.stopImmediatePropagation(); run({ op: "deleteDevice", id: d.id }); setSelDev(null); return; }
      if (e.key !== "[" && e.key !== "]" && e.key !== "{" && e.key !== "}") return;
      const by = (e.key === "]" || e.key === "}" ? 1 : -1) * (e.shiftKey ? 15 : 90);
      if (mode.k === "add") { e.preventDefault(); setAddRot((v) => normDeg(v + by)); } else if (d) { e.preventDefault(); run({ op: "updateDevice", id: d.id, patch: { rot: normDeg((d.rot ?? 0) + by) } }); }
    };
    window.addEventListener("keydown", h, true); return () => window.removeEventListener("keydown", h, true);
  });

  async function findRooms() {
    if (layout && layout.devices.some((d) => d.edited) && !confirm("Read the rooms again and rebuild this page? Devices and circuits you changed will be lost.")) return;
    setBusy(true); setStatus("Reading the plan…");
    try {
      let ft = fpu;
      if (!ft) { const p = await a.printedScale(); if (!p) { setStatus("Set the scale first: calibrate on a known dimension or pick the printed scale."); return; } a.applyPrintedScale(p); ft = p.feetPerPaperInch / 72; }
      const b = planBox[page], r = await a.readRooms({ ft, area: b ? { x0: b.x0 / ft, y0: b.y0 / ft, x1: b.x1 / ft, y1: b.y1 / ft } : undefined, onStatus: setStatus });
      if (!r.rooms.length) { setStatus("No closed rooms were found. Check the scale, use Set plan area around just the floor plan, or trace rooms by hand."); return; }
      const n = newCLayout(r.rooms, layout?.assumptions ?? defaultCAssumptions()); setLayout(n); setSelDev(null); setSelC(null);
      const named = r.rooms.filter((x) => x.src).length, multi = r.rooms.filter((x) => x.merged).length;
      setStatus(`Found ${r.rooms.length} rooms, ${named} named from the sheet${multi ? `; ${multi} hold more than one room name, so check their walls` : ""}. Placed ${n.devices.length} devices on ${n.circuits.length} circuits.`);
    } catch { setStatus("Could not read this page."); } finally { setBusy(false); }
  }
  const setRooms = (rooms: CRoom[], regen = true) => { if (layout) { const r = applyC(layout, { op: "setRooms", rooms, regen }); setLayout(r.layout); } };
  const patchRoom = (id: string, p: Partial<CRoom>, regen = true) => layout && setRooms(layout.rooms.map((r) => (r.id === id ? { ...r, ...p } : r)), regen);
  const addRoom = (pts: Pt[]) => {
    const id = `r${Math.max(0, ...(layout?.rooms ?? []).map((r) => Number(r.id.slice(1)) || 0)) + 1}`, room: CRoom = { id, name: `Room ${id.slice(1)}`, type: "office", poly: pts, openings: [] };
    if (layout) setRooms([...layout.rooms, room]); else setLayout(newCLayout([room], defaultCAssumptions()));
    setMode({ k: "none" }); setSelRoom(id); setTab("rooms"); say("Room added. Set its name and type.");
  };

  // ---- clicks on the plan ----
  const active = mode.k !== "none" && mode.k !== "wire";
  function onPlanClick(p0: Pt) {
    if (!fpu) return; const p = { x: p0.x * fpu, y: p0.y * fpu };
    if (mode.k === "trace") { if (mode.pts.length >= 3 && dist(p, mode.pts[0]) < tol(10)) addRoom(mode.pts); else setMode({ k: "trace", pts: [...mode.pts, p] }); return; }
    if (mode.k === "area" || mode.k === "wirearea") {
      if (!mode.first) { setMode({ ...mode, first: p }); return; }
      const b = boxOf(mode.first, p);
      if (mode.k === "area") { setPlanBox((x) => ({ ...x, [page]: b })); setMode({ k: "none" }); setStatus("Plan area set. Press Find rooms."); return; }
      const ids = layout?.devices.filter((d) => shown(d) && d.at.x >= b.x0 && d.at.x <= b.x1 && d.at.y >= b.y0 && d.at.y <= b.y1 && supplyOf(d, layout.assumptions)).map((d) => d.id) ?? [];
      setMode({ k: "wirearea" }); if (!ids.length) { say("No powered devices in that area."); return; }
      const before = new Set(layout!.circuits.map((c) => c.id)), r = run({ op: "wireArea", deviceIds: ids }); if (r) { const made = r.layout.circuits.filter((c) => !before.has(c.id)); setSelC(made[0]?.id ?? null); setLayers((l) => ({ ...l, wires: l.wires === "none" ? "selected" : l.wires })); say(`Wired ${ids.length} devices into ${made.length} circuit${made.length === 1 ? "" : "s"} by kind of load. Select another area, or press Done.`); }
      return;
    }
    if (!layout) { say("Find or trace rooms first."); return; }
    if (mode.k === "add") { const q = place(mode.kind, p), r = run({ op: "addDevice", kind: mode.kind, at: q.at, roomId: q.roomId, rot: q.rot ?? (addRot || undefined) }); if (r?.made) setSelDev(r.made); return; }
    if (mode.k === "panel") { const r = run({ op: "addPanel", name: `P${layout.panels.length + 1}`, system: mode.system, at: p }); setMode({ k: "none" }); if (r?.made) { setSelPanel(r.made); setTab("panels"); } return; }
    if (mode.k === "door") {
      let best: { r: CRoom; e: number; off: number; d: number }[] = [];
      for (const r of layout.rooms) r.poly.forEach((A, e) => { const B = r.poly[(e + 1) % r.poly.length], L = dist(A, B) || 1, u = Math.max(0, Math.min(L, ((p.x - A.x) * (B.x - A.x) + (p.y - A.y) * (B.y - A.y)) / L)), d = Math.hypot(A.x + ((B.x - A.x) * u) / L - p.x, A.y + ((B.y - A.y) * u) / L - p.y); if (d < Math.max(1.2, tol(12))) best.push({ r, e, off: u, d }); });
      best = best.sort((x, y) => x.d - y.d).filter((x, i, l) => l.findIndex((y) => y.r.id === x.r.id) === i).slice(0, mode.kind === "exterior" ? 1 : 2);
      if (!best.length) { say("Click on a wall."); return; }
      const w = mode.kind === "opening" ? 8 : 3;
      setRooms(layout.rooms.map((r) => { const b = best.find((x) => x.r.id === r.id); if (!b) return r; const hit = r.openings.findIndex((o) => o.edge === b.e && b.off >= o.offset - 0.5 && b.off <= o.offset + o.width + 0.5); return { ...r, openings: hit >= 0 ? r.openings.filter((_, i) => i !== hit) : [...r.openings, { edge: b.e, offset: Math.max(0, b.off - w / 2), width: w, kind: mode.kind }] }; }));
    }
  }
  const shown = (d: CDevice) => { const g = KINDS[d.kind].group; return g === "Lighting" || g === "Controls" ? layers.lighting : g === "Fire alarm" || g === "Low voltage" ? layers.low : layers.power; };
  const circuitOf = (id: string) => layout?.circuits.find((c) => c.deviceIds.includes(id));
  const devClick = (d: CDevice) => {
    if (!layout) return;
    if (mode.k !== "wire") { setSelDev(d.id); setSelC(circuitOf(d.id)?.id ?? null); setSelPanel(null); return; }
    if (!supplyOf(d, layout.assumptions)) { say(`A ${KINDS[d.kind].label.toLowerCase()} has no branch circuit.`); return; }
    const c = layout.circuits.find((x) => x.id === mode.circuitId);
    if (!c) { const r = run({ op: "addCircuit", deviceIds: [d.id] }); if (r?.made) { setMode({ k: "wire", circuitId: r.made }); setSelC(r.made); } return; }
    if (c.deviceIds.includes(d.id)) run({ op: "takeOff", deviceId: d.id }); else run({ op: "putOn", circuitId: c.id, deviceIds: [d.id] });
  };

  // ---- drawn on the sheet ----
  const overlay: ReactNode = useMemo(() => {
    if (!fpu) return null; const k = 1 / fpu, bx = planBox[page], r = Math.max(5.2 / zoom, 0.42 * k), pick = a.tool === "select" || mode.k !== "none", devPick = pick && (mode.k === "none" || mode.k === "wire");
    const first = (mode.k === "area" || mode.k === "wirearea") && mode.first;
    const extra = <>{bx && <rect x={bx.x0 * k} y={bx.y0 * k} width={(bx.x1 - bx.x0) * k} height={(bx.y1 - bx.y0) * k} fill="none" stroke="#7c3aed" strokeWidth={2 / zoom} strokeDasharray={`${8 / zoom} ${5 / zoom}`} pointerEvents="none" />}
      {first && <circle cx={first.x * k} cy={first.y * k} r={5 / zoom} fill="#2563eb" pointerEvents="none" />}
      {mode.k === "trace" && <g pointerEvents="none"><polyline points={mode.pts.map((q) => `${q.x * k},${q.y * k}`).join(" ")} fill="none" stroke="#0891b2" strokeWidth={2 / zoom} />{mode.pts.map((q, i) => <circle key={i} cx={q.x * k} cy={q.y * k} r={(i ? 3 : 5) / zoom} fill="#0891b2" />)}</g>}</>;
    if (!layout) return <g>{extra}</g>;
    const devs = new Map(layout.devices.map((d) => [d.id, d])), cById = new Map(layout.circuits.flatMap((c) => c.deviceIds.map((i) => [i, c] as const))), pan = new Map(layout.panels.map((p) => [p.id, p]));
    const wires = layout.circuits.filter((c) => layers.wires === "all" ? c.deviceIds.some((i) => shown(devs.get(i)!)) : layers.wires === "selected" && (c.id === selC || (selPanel && c.panelId === selPanel)));
    const rr = roomColor as unknown as (rs: CRoom[], id: string) => string;
    return (<g>
      {layers.rooms && layout.rooms.map((m) => { const poly = vdrag?.id === m.id ? m.poly.map((p, i) => (i === vdrag.i ? vdrag.at : p)) : m.poly, c = centerOf(R(m)), on = m.id === selRoom, col = rr(layout.rooms, m.id), fs = Math.min(11 / zoom, 1.4 * k);
        return <g key={m.id}><polygon points={poly.map((p) => `${p.x * k},${p.y * k}`).join(" ")} fill={col} fillOpacity={on ? 0.34 : 0.14} stroke={col} strokeWidth={(on ? 2.6 : 1.4) / zoom} strokeDasharray={m.confirmed ? undefined : `${5 / zoom} ${3 / zoom}`} pointerEvents="none" />
          <text x={c.x * k} y={c.y * k} fontSize={fs} textAnchor="middle" fontWeight={600} fill="#111827" stroke="#fff" strokeWidth={2.4 / zoom} style={{ paintOrder: "stroke", cursor: "pointer" }} pointerEvents={mode.k === "none" && a.tool === "select" ? "all" : "none"} onClick={(e) => { e.stopPropagation(); setSelRoom(m.id); setTab("rooms"); }}>{m.name}</text>
          {m.openings.map((o, i) => { const A = m.poly[o.edge], B = m.poly[(o.edge + 1) % m.poly.length]; if (!A || !B) return null; const L = dist(A, B) || 1, at = (d: number) => ({ x: (A.x + ((B.x - A.x) * d) / L) * k, y: (A.y + ((B.y - A.y) * d) / L) * k }), p = at(o.offset), q = at(o.offset + o.width); return <line key={i} x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke={o.kind === "exterior" ? "#dc2626" : "#92400e"} strokeWidth={3 / zoom} pointerEvents="none" />; })}</g>; })}
      {wires.map((c) => { const ids = c.deviceIds.map((i) => devs.get(i)!).filter(Boolean), p0 = pan.get(c.panelId)?.at; if (!ids.length) return null; const col = COLORS[(Number(c.id.slice(1)) || 0) % COLORS.length], pts = [...(p0 ? [p0] : []), ...ids.map((d) => d.at)];
        return <g key={c.id} pointerEvents="none">{pts.slice(1).map((q, i) => <path key={i} d={arc(pts[i], q, k)} fill="none" stroke={col} strokeWidth={(i || !p0 ? 1.6 : 2.4) / zoom} strokeDasharray={i || !p0 ? undefined : `${6 / zoom} ${3 / zoom}`} />)}</g>; })}
      {layout.devices.filter(shown).map((d) => { const dr = drag?.id === d.id ? drag : null, at = dr?.at ?? d.at, c = cById.get(d.id), sel = d.id === selDev, on = mode.k === "wire" && c && c.id === mode.circuitId;
        return <g key={d.id} transform={`translate(${at.x * k},${at.y * k})`} style={{ cursor: devPick ? "pointer" : "default" }} pointerEvents={devPick ? "all" : "none"}
          onPointerDown={(e) => { if (mode.k !== "none" || e.button !== 0) return; e.stopPropagation(); (e.currentTarget as Element).setPointerCapture(e.pointerId); setDrag({ id: d.id, at: d.at, moved: false }); }}
          onPointerMove={(e) => { if (!dr) return; const p = toFt(e); if (!p) return; const moved = dr.moved || dist(p, d.at) > tol(4); if (moved) { const q = place(d.kind, p); setDrag({ id: d.id, at: q.at, rot: q.rot, moved }); } }}
          onPointerUp={() => { if (!dr) return; setDrag(null); if (dr.moved) run({ op: "updateDevice", id: d.id, patch: { at: dr.at, ...(dr.rot != null ? { rot: dr.rot } : {}) } }); }}
          onClick={(e) => { e.stopPropagation(); devClick(d); }}>
          <title>{`${KINDS[d.kind].label}${d.label ? ` (${d.label})` : ""}${d.em ? ", emergency" : ""}\n${d.reason}${d.cite ? `\n${d.cite}` : ""}${c ? `\n${pan.get(c.panelId)?.name ?? ""} ${c.id}: ${c.name}` : supplyOf(d, layout.assumptions) ? "\nNot on a circuit" : ""}`}</title>
          {(sel || on || (c && c.id === selC)) && <circle r={r * 2} fill={on || !sel ? "#16a34a22" : "#2563eb22"} stroke={sel ? "#111827" : "#16a34a"} strokeWidth={1.4 / zoom} />}
          <CSymbol kind={d.kind} r={r} w={1.3} rot={dr?.rot ?? d.rot} />
          {d.em && KINDS[d.kind].group === "Lighting" && !["exit", "emunit"].includes(d.kind) && <text x={r * 1.5} y={-r * 0.9} fontSize={r * 0.9} fontWeight={700} fill="#dc2626">EM</text>}
        </g>; })}
      {layers.power && [...layout.panels.map((p) => ({ id: p.id, at: p.at, name: p.name, kind: (p.role === "main" ? "mdp" : p.system === "480Y/277" ? "panel480" : "panel208") as CKind })), ...layout.xfmrs.map((x) => ({ id: x.id, at: x.at, name: x.name, kind: "xfmr" as CKind }))].map((g) => { const dr = drag?.id === g.id ? drag : null, at = dr?.at ?? g.at;
        return <g key={g.id} transform={`translate(${at.x * k},${at.y * k})`} style={{ cursor: devPick ? "pointer" : "default" }} pointerEvents={mode.k === "none" && pick ? "all" : "none"}
          onPointerDown={(e) => { if (mode.k !== "none" || e.button !== 0) return; e.stopPropagation(); (e.currentTarget as Element).setPointerCapture(e.pointerId); setDrag({ id: g.id, at: g.at, moved: false }); }}
          onPointerMove={(e) => { if (!dr) return; const p = toFt(e); if (p && (dr.moved || dist(p, g.at) > tol(4))) { const q = place(g.kind, p); setDrag({ id: g.id, at: q.at, moved: true }); } }}
          onPointerUp={() => { if (!dr) return; setDrag(null); if (dr.moved) run({ op: "moveGear", id: g.id, at: dr.at }); }} onClick={(e) => { e.stopPropagation(); if (g.kind !== "xfmr") { setSelPanel(g.id); setSelC(null); setSelDev(null); setTab("panels"); } }}>
          <title>{`${KINDS[g.kind].label} ${g.name}`}</title>{selPanel === g.id && <circle r={r * 2.4} fill="#2563eb22" stroke="#111827" strokeWidth={1.4 / zoom} />}<CSymbol kind={g.kind} r={r} w={1.4} />
          <text y={r * 2.9} fontSize={r * 1.35} fontWeight={700} textAnchor="middle" fill="#0e7490" stroke="#fff" strokeWidth={2 / zoom} style={{ paintOrder: "stroke" }}>{g.name}</text></g>; })}
      {layers.rooms && selRoom && mode.k === "none" && (() => { const m = layout.rooms.find((x) => x.id === selRoom); if (!m) return null; const h = 5 / zoom, cut = (n: { poly: Pt[]; openings: CRoom["openings"] }) => patchRoom(m.id, { poly: n.poly, openings: n.openings });
        return <g>{m.poly.map((p, i) => { const q = m.poly[(i + 1) % m.poly.length]; return <circle key={`m${i}`} cx={((p.x + q.x) / 2) * k} cy={((p.y + q.y) / 2) * k} r={h * 0.7} fill="#fff" stroke="#111827" strokeWidth={1 / zoom} style={{ cursor: "copy" }} pointerEvents="all" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); cut(splitEdge(R(m), i)); }}><title>Add a corner here</title></circle>; })}
          {m.poly.map((p0, i) => { const p = vdrag?.id === m.id && vdrag.i === i ? vdrag.at : p0; return <rect key={i} x={p.x * k - h} y={p.y * k - h} width={2 * h} height={2 * h} fill="#111827" stroke="#fff" strokeWidth={1 / zoom} style={{ cursor: "move" }} pointerEvents="all"
            onPointerDown={(e) => { e.stopPropagation(); (e.currentTarget as Element).setPointerCapture(e.pointerId); setVdrag({ id: m.id, i, at: p0 }); }} onPointerMove={(e) => { if (vdrag?.i !== i) return; const f = toFt(e); if (f) setVdrag({ id: m.id, i, at: f }); }}
            onPointerUp={() => { if (vdrag?.i !== i) return; const to = vdrag.at; setVdrag(null); if (dist(to, p0) > tol(2)) patchRoom(m.id, { poly: m.poly.map((q, j) => (j === i ? to : q)) }); }} onClick={(e) => e.stopPropagation()}
            onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); if (m.poly.length > 3) cut(removeVertex(R(m), i)); }}><title>Drag to move this corner. Right-click to remove it.</title></rect>; })}</g>; })()}
      {extra}
    </g>);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, fpu, zoom, mode, layers, selDev, selC, selRoom, selPanel, drag, vdrag, planBox, page, a.tool, snap]);

  // ---------------------------------------------------------------- side panel
  const need = <p className="muted">Find rooms first (Rooms tab), or trace one.</p>, loose = layout ? looseDevices(layout) : [];
  const pnames = new Map([...(layout?.panels ?? []).map((p) => [p.id, p.name] as const), ...(layout?.xfmrs ?? []).map((x) => [x.id, x.name] as const)]);
  const help: Record<string, string> = { add: mode.k === "add" ? `Click the plan to place: ${KINDS[mode.kind].label}` : "", trace: "Click the room's corners. Click the first one again to close it.", area: "Click two opposite corners around the floor plan.", wirearea: "Click two opposite corners. The devices inside are wired together, one circuit per kind of load.", door: "Click a wall to add a door there. Click a door to remove it.", panel: "Click where the panel goes.",
    wire: mode.k === "wire" && mode.circuitId ? `Wiring ${mode.circuitId}: click devices in the order the conduit runs. Click one again to take it off.` : "Click the first device, the one where the home run lands." };
  const modeBar = mode.k !== "none" && <div style={{ background: "#fef3c7", border: "1px solid #f59e0b", borderRadius: 4, padding: "5px 8px", margin: "0 0 8px" }}><div>{help[mode.k]}</div><div style={{ display: "flex", gap: 6, marginTop: 4 }}>
    {mode.k === "wire" && mode.circuitId && <button className="btn" onClick={() => setMode({ k: "wire" })}>Start next circuit</button>}{mode.k === "trace" && mode.pts.length >= 3 && <button className="btn" onClick={() => addRoom(mode.pts)}>Finish room</button>}
    {mode.k === "add" && <><button className="btn" title="[" onClick={() => setAddRot((v) => normDeg(v - 90))}>⟲</button><button className="btn" title="]" onClick={() => setAddRot((v) => normDeg(v + 90))}>⟳</button></>}<button className="btn" onClick={() => setMode({ k: "none" })}>Done</button></div></div>;

  const roomsTab = () => { const sr = layout?.rooms.find((r) => r.id === selRoom); return <div>
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}><button className="btn on" disabled={busy} onClick={() => void findRooms()}>{busy ? "Working…" : layout ? "Find rooms again" : "Find rooms on this page"}</button><button className="btn" onClick={() => setMode({ k: "area" })}>Set plan area</button>{planBox[page] && <button className="btn" onClick={() => setPlanBox((b) => { const n = { ...b }; delete n[page]; return n; })}>Clear area</button>}<button className="btn" disabled={!fpu} onClick={() => setMode({ k: "trace", pts: [] })}>Trace a room</button></div>
    {status && <p className="muted" role="status">{status}</p>}
    {!layout && <p className="muted">Reads the walls, doors and room names on a commercial floor plan. Then it lays out lighting, receptacles, controls, fire alarm and data, and builds the circuits, panels and transformers.</p>}
    {layout && <><div style={{ display: "flex", gap: 6, flexWrap: "wrap", margin: "8px 0" }}><button className="btn" onClick={() => setMode({ k: "door", kind: "door" })}>Door</button><button className="btn" onClick={() => setMode({ k: "door", kind: "exterior" })}>Exit door</button><button className="btn" onClick={() => setMode({ k: "door", kind: "opening" })}>Wide opening</button></div>
      {sr && <div style={{ border: "1px solid var(--line)", borderRadius: 4, padding: 6, margin: "0 0 8px" }}>
        <div className="field"><label>Name</label><input key={sr.id} defaultValue={sr.name} onBlur={(e) => e.target.value !== sr.name && patchRoom(sr.id, { name: e.target.value }, false)} /></div>
        <div className="field"><label>Type</label><select value={sr.type} onChange={(e) => patchRoom(sr.id, { type: e.target.value as CRoomType, confirmed: true })}>{Object.entries(ROOM_LABEL).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></div>
        {sr.merged && <p className="muted" style={{ color: "#b45309" }}>More than one name sits in this space: {sr.merged.join(", ")}. If a wall was missed, drag the corners in and trace the other room.</p>}
        <div style={{ display: "flex", gap: 6 }}><button className="btn" onClick={() => patchRoom(sr.id, { confirmed: !sr.confirmed }, false)}>{sr.confirmed ? "Unconfirm" : "Confirm"}</button><button className="btn" onClick={() => { setRooms(layout.rooms.filter((r) => r.id !== sr.id)); setSelRoom(null); }}>Delete room</button></div></div>}
      <table style={{ width: "100%" }}><tbody>{layout.rooms.map((r) => <tr key={r.id} style={{ cursor: "pointer", background: r.id === selRoom ? "#dbeafe" : undefined }} onClick={() => setSelRoom(r.id)}><td>{r.confirmed ? "✓ " : ""}{r.name}</td><td className="muted">{ROOM_LABEL[r.type]}</td><td style={{ textAlign: "right", whiteSpace: "nowrap" }}>{Math.round(area(r.poly)).toLocaleString("en-US")} sf</td></tr>)}</tbody></table>
      {layout.notes.map((n) => <p key={n} className="muted">{n}</p>)}</>}
  </div>; };

  const devicesTab = () => { if (!layout) return need; const d = layout.devices.find((x) => x.id === selDev), c = d && circuitOf(d.id), q = find.trim().toLowerCase(); return <div>
    <label style={{ display: "block", margin: "2px 0 6px" }}><input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} /> Snap wall devices to walls</label>
    {d && <div style={{ border: "1px solid var(--line)", borderRadius: 4, padding: 6, margin: "0 0 8px" }}>
      <b><Icon kind={d.kind} /> {KINDS[d.kind].label}</b><div className="muted">{d.reason}{d.cite ? ` (${d.cite})` : ""}</div>
      <div className="field"><label>Type</label><select value={d.kind} onChange={(e) => run({ op: "updateDevice", id: d.id, patch: { kind: e.target.value as CKind } })}>{GROUPS.map((g) => <optgroup key={g} label={g}>{kindsOf(g).filter((k) => !isGear(k)).map((k) => <option key={k} value={k}>{KINDS[k].label}</option>)}</optgroup>)}</select></div>
      <div className="field"><label>Tag</label><input key={`${d.id}l`} defaultValue={d.label ?? ""} placeholder="RTU-1, Copier…" onBlur={(e) => e.target.value !== (d.label ?? "") && run({ op: "updateDevice", id: d.id, patch: { label: e.target.value || undefined } })} /></div>
      {(d.va > 0 || KINDS[d.kind].group === "Power and mechanical") && <><div className="field"><label>Load, VA</label><input key={`${d.id}v${d.va}`} type="number" min={0} defaultValue={d.va} onBlur={(e) => Number(e.target.value) !== d.va && run({ op: "updateDevice", id: d.id, patch: { va: Math.max(0, Number(e.target.value) || 0) } })} /></div>
        {KINDS[d.kind].group !== "Lighting" && <div className="field"><label>Voltage</label><select value={`${d.volts ?? 120}/${d.poles ?? 1}`} onChange={(e) => { const [v, p] = e.target.value.split("/").map(Number); run({ op: "updateDevice", id: d.id, patch: { volts: v as CVolts, poles: p as Poles } }); }}><option value="120/1">120 V, 1-phase</option><option value="208/2">208 V, 1-phase</option><option value="208/3">208 V, 3-phase</option><option value="480/3">{lineV(layout.assumptions.service)} V, 3-phase</option></select></div>}
        <div className="field"><label>Circuit</label><select value={c?.id ?? ""} onChange={(e) => (e.target.value === "new" ? run({ op: "addCircuit", deviceIds: [d.id] }) : e.target.value ? run({ op: "putOn", circuitId: e.target.value, deviceIds: [d.id] }) : run({ op: "takeOff", deviceId: d.id }))}><option value="">None</option><option value="new">New circuit</option>{layout.circuits.map((x) => <option key={x.id} value={x.id}>{pnames.get(x.panelId)} {x.id}: {x.name}</option>)}</select></div></>}
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}><button className="btn" onClick={() => run({ op: "updateDevice", id: d.id, patch: { rot: normDeg((d.rot ?? 0) - 90) } })}>⟲ 90°</button><button className="btn" onClick={() => run({ op: "updateDevice", id: d.id, patch: { rot: normDeg((d.rot ?? 0) + 90) } })}>⟳ 90°</button>{KINDS[d.kind].group === "Lighting" && <button className={`btn${d.em ? " on" : ""}`} onClick={() => run({ op: "updateDevice", id: d.id, patch: { em: !d.em } })}>Emergency</button>}<button className="btn" onClick={() => { run({ op: "deleteDevice", id: d.id }); setSelDev(null); }}>Delete</button></div></div>}
    <p className="muted">Pick a symbol, then click the plan. Drag a device to move it. Press [ or ] to turn it.</p>
    <input style={{ width: "100%", marginBottom: 6 }} placeholder="Find a symbol" value={find} onChange={(e) => setFind(e.target.value)} />
    {GROUPS.map((g) => { const ks = kindsOf(g).filter((k) => !isGear(k) && (!q || KINDS[k].label.toLowerCase().includes(q))); return ks.length ? <details key={g} open={!!q || g === "Lighting" || g === "Receptacles"}><summary style={{ cursor: "pointer" }}><b>{g}</b></summary><div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4, margin: "4px 0 8px" }}>{ks.map((k) => <button key={k} className={`btn${mode.k === "add" && mode.kind === k ? " on" : ""}`} style={{ display: "flex", alignItems: "center", gap: 4, textAlign: "left", height: "auto", minHeight: 30, whiteSpace: "normal" }} onClick={() => setMode({ k: "add", kind: k })}><Icon kind={k} /><span>{KINDS[k].label}</span></button>)}</div></details> : null; })}
  </div>; };

  const cRow = (c: CCircuit) => { const on = c.id === selC, cs = c.deviceIds.map((i) => layout!.devices.find((d) => d.id === i)!).filter(Boolean); return <div key={c.id} style={{ borderTop: "1px solid var(--line)", padding: "5px 0", background: on ? "#eff6ff" : undefined }}>
    <div style={{ display: "flex", gap: 4, cursor: "pointer" }} onClick={() => { setSelC(on ? null : c.id); setSelDev(null); setSelPanel(null); }}><b style={{ color: COLORS[(Number(c.id.slice(1)) || 0) % COLORS.length] }}>{c.id}</b><span className="grow">{c.name}</span><span style={{ whiteSpace: "nowrap" }}>{c.amps}A/{c.poles}P</span></div>
    <div className="muted">{c.volts} V · {c.loadAmps} A · {c.wire}, {c.conduit} · {c.lengthFt} ft · {c.vdPct}% drop</div>{c.warnings.map((w) => <div key={w} style={{ color: "#b45309" }}>{w}</div>)}
    {on && <div style={{ marginTop: 4 }}><div className="field"><label>Name</label><input key={c.id} defaultValue={c.name} onBlur={(e) => e.target.value !== c.name && run({ op: "updateCircuit", id: c.id, patch: { name: e.target.value } })} /></div>
      <div className="field"><label>Panel</label><select value={c.panelId} onChange={(e) => run({ op: "updateCircuit", id: c.id, patch: { panelId: e.target.value } })}>{layout!.panels.filter((p) => p.spaces > 0).map((p) => <option key={p.id} value={p.id}>{p.name} ({p.system})</option>)}</select></div>
      <div className="field"><label>Breaker</label><span style={{ display: "flex", gap: 4 }}><select value={c.amps} onChange={(e) => run({ op: "updateCircuit", id: c.id, patch: { amps: Number(e.target.value) } })}>{STD_OCP.filter((x) => x <= 400).map((x) => <option key={x} value={x}>{x} A</option>)}</select><select value={`${c.volts}/${c.poles}`} onChange={(e) => { const [v, p] = e.target.value.split("/").map(Number); run({ op: "updateCircuit", id: c.id, patch: { volts: v as CVolts, poles: p as Poles } }); }}>{["120/1", "208/2", "208/3", ...(layout!.assumptions.service === "480Y/277" ? ["277/1", "480/2", "480/3"] : [])].map((x) => <option key={x} value={x}>{x.replace("/", " V, ")}-pole</option>)}</select></span></div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", margin: "4px 0" }}><button className="btn" onClick={() => setMode({ k: "wire", circuitId: c.id })}>Add devices on plan</button><button className="btn" onClick={() => { run({ op: "deleteCircuit", id: c.id }); setSelC(null); }}>Delete circuit</button></div>
      {cs.map((d, i) => <div key={d.id} style={{ display: "flex", gap: 4, alignItems: "center" }}><span className="grow">{i + 1}. {KINDS[d.kind].label}{d.label ? ` (${d.label})` : ""}{i === 0 ? " · home run" : ""}</span><button className="tbtn" disabled={!i} title="Earlier" onClick={() => run({ op: "moveInCircuit", id: c.id, from: i, to: i - 1 })}>↑</button><button className="tbtn" disabled={i === cs.length - 1} title="Later" onClick={() => run({ op: "moveInCircuit", id: c.id, from: i, to: i + 1 })}>↓</button><button className="tbtn" title="Take off" onClick={() => run({ op: "takeOff", deviceId: d.id })}>✕</button></div>)}</div>}
  </div>; };
  const NEW: Record<string, { n: string; volts: CVolts; poles: Poles; kind: CCircuit["kind"]; amps: number }> = { receptacle120: { n: "Receptacles, 120 V", volts: 120, poles: 1, kind: "receptacle", amps: 20 }, lighting: layout?.assumptions.service === "208Y/120" ? { n: "Lighting, 120 V", volts: 120, poles: 1, kind: "lighting", amps: 20 } : { n: "Lighting, 277 V", volts: 277, poles: 1, kind: "lighting", amps: 20 }, d208: { n: "Equipment, 208 V 1-phase", volts: 208, poles: 2, kind: "equipment", amps: 30 }, t208: { n: "Equipment, 208 V 3-phase", volts: 208, poles: 3, kind: "equipment", amps: 30 }, ...(layout?.assumptions.service === "480Y/277" ? { t480: { n: "Equipment, 480 V 3-phase", volts: 480, poles: 3, kind: "equipment", amps: 30 } } : {}) } as never;
  const circuitsTab = () => !layout ? need : <div>
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}><button className="btn" onClick={() => setMode({ k: "wire" })}>Wire a circuit on the plan</button><button className="btn" onClick={() => setMode({ k: "wirearea" })}>Wire an area</button><button className="btn" disabled={!loose.length} title="Circuit only the devices that are not on a circuit yet" onClick={() => run({ op: "autoWire", only: "loose" })}>Auto-wire unwired ({loose.length})</button><button className="btn" onClick={() => { const r = run({ op: "autoWire" }); if (r) say("Circuits, panels and transformers rebuilt. The circuits you made or changed were kept."); }}>Auto circuits</button></div>
    <div style={{ border: "1px solid var(--line)", borderRadius: 4, padding: 6, margin: "8px 0" }}><b>Make your own circuit</b><div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 4 }}><input style={{ flex: 1, minWidth: 100 }} placeholder="Name" value={newC.name} onChange={(e) => setNewC({ ...newC, name: e.target.value })} /><select value={NEW[newC.type] ? newC.type : "receptacle120"} onChange={(e) => setNewC({ ...newC, type: e.target.value })}>{Object.entries(NEW).map(([k, v]) => <option key={k} value={k}>{v.n}</option>)}</select>
      <button className="btn on" onClick={() => { const n = NEW[newC.type] ?? NEW.receptacle120, r = run({ op: "addCircuit", name: newC.name, volts: n.volts, poles: n.poles, kind: n.kind, amps: n.amps }); if (r?.made) { setSelC(r.made); setMode({ k: "wire", circuitId: r.made }); setNewC({ ...newC, name: "" }); } }}>Add and wire it</button></div></div>
    {layout.panels.filter((p) => p.spaces > 0).map((p) => { const cs = layout.circuits.filter((c) => c.panelId === p.id); return <details key={p.id} open><summary style={{ cursor: "pointer", marginTop: 6 }}><b>{p.name}</b> <span className="muted">{p.system}, {cs.length} circuits</span></summary>{cs.map(cRow)}</details>; })}
  </div>;

  const pdf = async (only?: string) => { if (!layout) return; try { const lh = loadLetterhead(), b = await commPdf(layout, lh, a.projectName, only); save(`${a.projectName || "project"}-${only ? pnames.get(only) : "panel-schedules"}.pdf`, b as BlobPart, "application/pdf"); if (!lh.company) say("Your letterhead is empty. Fill it in once under Residential layout > Panel and it prints here too."); } catch { say("Could not build the PDF."); } };
  const panelsTab = () => { if (!layout) return need; const p = layout.panels.find((x) => x.id === selPanel) ?? layout.panels.find((x) => x.spaces > 0) ?? layout.panels[0], s = p && p.spaces > 0 ? schedule(p, layout.circuits, layout.circuits.filter((c) => downstream(layout, p.id).includes(c.panelId))) : null, nm = new Map(layout.circuits.map((c) => [c.id, c])), sc = serviceCalc(layout);
    const cell = (z: NonNullable<typeof s>["slots"][number]) => z.circuitId ? <button className="tbtn" style={{ width: "100%", height: "auto", textAlign: "left", padding: "1px 2px", whiteSpace: "normal" }} onClick={() => { setSelC(z.circuitId); }}>{z.cont ? "│" : `${nm.get(z.circuitId)!.name} ${nm.get(z.circuitId)!.amps}/${nm.get(z.circuitId)!.poles}`}</button> : <span className="muted">Spare</span>;
    return <div><div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginBottom: 6 }}>{layout.panels.map((x) => <button key={x.id} className={`btn${x.id === p?.id ? " on" : ""}`} onClick={() => setSelPanel(x.id)}>{x.name}</button>)}</div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 6 }}><button className="btn on" onClick={() => void pdf()}>Download all schedules (PDF)</button>{p && <button className="btn" onClick={() => void pdf(p.id)}>Only {p.name}</button>}<button className="btn" onClick={() => setMode({ k: "panel", system: "208Y/120" })}>Add 208 V panel</button>{layout.assumptions.service === "480Y/277" && <button className="btn" onClick={() => setMode({ k: "panel", system: "480Y/277" })}>Add 480 V panel</button>}</div>
      {p && <><div className="field"><label>Name</label><input key={p.id} defaultValue={p.name} onBlur={(e) => e.target.value && e.target.value !== p.name && run({ op: "updatePanel", id: p.id, patch: { name: e.target.value } })} /></div>
        <div className="field"><label>Main</label><select value={p.mainAmps} onChange={(e) => { const v = Number(e.target.value); run({ op: "updatePanel", id: p.id, patch: { mainAmps: v, busAmps: Math.max(v, 100) } }); }}>{[...new Set([p.mainAmps, ...STD_OCP.filter((x) => x >= 60)])].sort((x, y) => x - y).map((x) => <option key={x} value={x}>{x} A</option>)}</select></div>
        {p.spaces > 0 && <div className="field"><label>Spaces</label><select value={p.spaces} onChange={(e) => run({ op: "updatePanel", id: p.id, patch: { spaces: Number(e.target.value) } })}>{[18, 24, 30, 42, 54, 60, 72, 84].map((x) => <option key={x} value={x}>{x}</option>)}</select></div>}
        <p className="muted">{p.system} V, 3-phase, 4-wire. {p.mlo ? "Main lugs only" : `${p.mainAmps} A main`}, {p.busAmps} A bus, fed from {p.fedFrom === "service" ? "the service" : pnames.get(p.fedFrom)}. Demand {kva(p.demandVA)} kVA, {Math.round(p.feederAmps)} A. Feeder {p.fedFrom.startsWith("x-") ? layout.xfmrs.find((x) => x.id === p.fedFrom)?.secondaryWire : p.feeder}.</p></>}
      {s && <><table style={{ width: "100%", fontSize: 11, tableLayout: "fixed" }}><colgroup><col /><col style={{ width: 22 }} /><col style={{ width: 16 }} /><col style={{ width: 22 }} /><col /></colgroup><tbody>{Array.from({ length: s.slots.length / 2 }, (_, i) => { const L = s.slots[2 * i], Q = s.slots[2 * i + 1]; return <tr key={i} style={{ background: i % 2 ? undefined : "#f1f5f9" }}><td>{cell(L)}</td><td style={{ textAlign: "right" }}>{L.n}</td><td style={{ textAlign: "center" }}><b>{L.phase}</b></td><td>{Q.n}</td><td>{cell(Q)}</td></tr>; })}</tbody></table>
        <p>A {kva(s.phases.A)} · B {kva(s.phases.B)} · C {kva(s.phases.C)} kVA, {s.imbalancePct}% apart. {s.used} of {s.slots.length} spaces used.</p>{s.warnings.map((w) => <p key={w} style={{ color: "#b45309" }}>{w}</p>)}</>}
      {layout.xfmrs.length > 0 && <><b>Transformers</b>{layout.xfmrs.map((x) => <p key={x.id} className="muted" style={{ margin: "3px 0" }}><b>{x.name}, {x.kva} kVA</b>, 480 V to 208Y/120 V, feeds {pnames.get(x.feeds)}. Load {kva(x.loadVA)} kVA. Primary {x.primaryOcp} A: {x.primaryWire}. Secondary {x.secondaryOcp} A: {x.secondaryWire}.</p>)}</>}
      <b>Service calculation</b><table style={{ width: "100%" }}><tbody>{sc.lines.map((l) => <tr key={l.label} title={l.note}><td>{l.label}</td><td style={{ textAlign: "right" }}>{l.va.toLocaleString("en-US")} VA</td></tr>)}<tr><td><b>Total, {Math.round(sc.amps)} A</b></td><td style={{ textAlign: "right" }}><b>{sc.serviceAmps} A service</b></td></tr></tbody></table>
      <p className="muted">Planning numbers. HVAC and equipment loads are placeholders until you enter the schedule values. Have a licensed electrician or engineer verify the design.</p></div>; };
  const svgText = useMemo(() => (layout ? oneLineSvg(layout, a.projectName || "Project") : ""), [layout, a.projectName]);
  const onelineTab = () => !layout ? need : <div><button className="btn on" onClick={() => save(`${a.projectName || "project"}-one-line.svg`, svgText, "image/svg+xml")}>Download one-line (SVG)</button> <button className="btn" onClick={() => { const u = URL.createObjectURL(new Blob([svgText], { type: "image/svg+xml" })); window.open(u, "_blank"); setTimeout(() => URL.revokeObjectURL(u), 60000); }}>Open large</button><div style={{ overflow: "auto", border: "1px solid var(--line)", marginTop: 8, maxHeight: 560 }}><img alt="One-line diagram" style={{ display: "block", minWidth: 520 }} src={`data:image/svg+xml;utf8,${encodeURIComponent(svgText)}`} /></div></div>;
  const qtyTab = () => { if (!layout) return need; const q = quantities(layout), secs = [...new Set(q.map((x) => x.section))]; return <div><div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}><button className="btn on" onClick={() => { if (!fpu) return; apply((x) => commToTakeoff(x, layout, page, fpu)); say("Quantities added to the takeoff on three Commercial layers. They update with the layout and go along with Send to Preconexa."); }}>{synced ? "In the takeoff (updates by itself)" : "Add to takeoff"}</button><button className="btn" onClick={() => save(`${a.projectName || "project"}-commercial-quantities.csv`, quantitiesCsv(q), "text/csv")}>CSV</button></div>
    {secs.map((s) => <div key={s}><b style={{ display: "block", marginTop: 8 }}>{s}</b><table style={{ width: "100%" }}><tbody>{q.filter((x) => x.section === s).map((x) => <tr key={x.label}><td>{x.label}</td><td style={{ textAlign: "right", whiteSpace: "nowrap" }}>{x.qty.toLocaleString("en-US")} {x.unit}</td></tr>)}</tbody></table></div>)}<p className="muted">Panel feeders and transformer wire are included, measured along the building lines with a rise at each end. The run from the utility to the main is not, because the plan doesn't show it.</p></div>; };
  const setupTab = () => { if (!layout) return need; const s = layout.assumptions, set = (patch: Partial<typeof s>) => run({ op: "assume", patch });
    const num = (k: keyof typeof s, label: string, step = 1) => <div className="field" key={k}><label>{label}</label><input key={`${k}${s[k]}`} type="number" min={0} step={step} defaultValue={s[k] as number} onBlur={(e) => { const v = Number(e.target.value); if (e.target.value !== "" && Number.isFinite(v) && v >= 0 && v !== s[k]) set({ [k]: (["recepsPerCircuit", "receptacleGapFt", "sfPerTon", "rtuMaxTons", "lightsPerCircuitVA"].includes(k) ? Math.max(k === "lightsPerCircuitVA" ? 0.1 : 1, v) : v) as never }); }} /></div>, chk = (k: keyof typeof s, label: string) => <label key={k} style={{ display: "block" }}><input type="checkbox" checked={s[k] as boolean} onChange={(e) => set({ [k]: e.target.checked })} /> {label}</label>;
    return <div><p className="muted">A change here lays the devices out again. Anything you placed, moved or deleted stays that way.</p>
      <p className="muted">Commercial follows the 2023 NEC. The edition setting under Residential doesn't change it. Check local amendments with your inspector.</p>
      <div className="field"><label>Service</label><select value={s.service} onChange={(e) => set({ service: e.target.value as System })}><option value="480Y/277">480Y/277 V, 3-phase</option><option value="208Y/120">208Y/120 V, 3-phase</option></select></div><div className="field"><label>Branch wiring</label><select value={s.wiring} onChange={(e) => set({ wiring: e.target.value as "emt" | "mc" })}><option value="emt">EMT and THHN</option><option value="mc">MC cable to 30 A</option></select></div>
      {num("ceilingFt", "Ceiling, ft")}{num("fixtureVA", "2x4 fixture, VA")}{num("recepsPerCircuit", "Receptacles per circuit")}{num("receptacleGapFt", "Office receptacle spacing, ft")}{num("sfPerTon", "Cooling, sq ft per ton")}{num("rtuMaxTons", "Largest rooftop unit, tons")}{num("electricWaterHeaterKw", "Water heater, kW (0 = gas)", 0.5)}{num("sparePct", "Spare capacity, %")}{num("wasteFraction", "Waste (0.1 = 10%)", 0.01)}{num("occupancyVA", "Lighting for service, VA per sq ft", 0.1)}
      {chk("hvac", "Rooftop units")}{chk("fireAlarm", "Fire alarm")}{chk("dataOutlets", "Data, wireless and displays")}{chk("occupancySensors", "Occupancy sensors")}
      <button className="btn" style={{ marginTop: 10 }} onClick={() => { if (confirm("Remove the commercial layout from this page?")) apply((x) => { const c = { ...(x.comm ?? {}) }; delete c[page]; return { ...x, comm: c, measurements: x.measurements.filter((m) => !m.id.startsWith(`comm-${page}-`)) }; }); }}>Remove this layout</button></div>; };


  const things: Thing[] = (Object.keys(KINDS) as CKind[]).filter((k) => !isGear(k)).map((k) => ({ key: k, wall: !!KINDS[k].wall, names: [KINDS[k].label.replace(/[()]/g, ""), ...(SAY_C[k] ?? [])] }));
  /** Typed changes, done as one step so one Undo takes them back. */
  const tell = (text: string) => {
    if (!layout) return { ok: false, msg: "Find the rooms first." }; const r = sayText(text, things, layout.rooms, selRoom); if ("error" in r) return { ok: false, msg: r.error };
    let l = layout; const did: string[] = [], step = (op: COp) => { const x = applyC(l, op); if (!x.error) l = x.layout; return !x.error; };
    for (const s of r) {
      if (s.do === "rename") { if (step({ op: "setRooms", rooms: l.rooms.map((x) => (x.id === s.room ? { ...x, name: s.to } : x)), regen: false })) did.push(`renamed it ${s.to}`); continue; } const wall = !!KINDS[s.key as CKind].wall; let n = 0;
      for (const id of s.rooms) { const room = l.rooms.find((x) => x.id === id)!, here = l.devices.filter((d) => d.roomId === id); if (s.do === "remove") { for (const d of here.filter((x) => x.kind === s.key).slice(0, s.n ?? undefined)) if (step({ op: "deleteDevice", id: d.id })) n++; continue; } for (const g of spotsIn(R(room), s.n, wall, here.filter((d) => !!KINDS[d.kind].wall === wall).map((d) => d.at))) if (step({ op: "addDevice", kind: s.key as CKind, at: g.at, roomId: id, rot: g.rot })) n++; }
      if (n) did.push(`${s.do === "add" ? "added" : "removed"} ${n} ${KINDS[s.key as CKind].label}${n === 1 ? "" : "s"}`);
    }
    if (l === layout || !did.length) return { ok: false, msg: "There was nothing like that to change." }; setLayout(l); const m = did.join(", "); return { ok: true, msg: `${m.charAt(0).toUpperCase()}${m.slice(1)}. Drag any of them to move it. Ctrl+Z takes it back.` };
  };
  const panel = <div>
    {layout && <SayBox rows={1} label="Type a change" placeholder="Add 6 2x4 troffers in the break room" onSay={tell} button="Do it" />}
    <div style={{ display: "flex", flexWrap: "wrap", gap: 3, marginBottom: 8 }}>{([["rooms", "Rooms"], ["devices", "Devices"], ["circuits", "Circuits"], ["panels", "Panels"], ["oneline", "One-line"], ["qty", "Quantities"], ["setup", "Settings"]] as [Tab, string][]).map(([k, n]) => <button key={k} className={`tbtn${tab === k ? " on" : ""}`} style={{ height: 26, padding: "0 8px" }} onClick={() => { setTab(k); setMode({ k: "none" }); }}>{n}</button>)}</div>
    {layout && <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", fontSize: 12, margin: "0 0 8px", padding: "4px 6px", background: "#f1f5f9", borderRadius: 4 }}><b>Show</b>{([["rooms", "Rooms"], ["lighting", "Lighting"], ["power", "Power"], ["low", "Fire alarm and data"]] as const).map(([k, n]) => <label key={k}><input type="checkbox" checked={layers[k]} onChange={(e) => setLayers({ ...layers, [k]: e.target.checked })} /> {n}</label>)}<select value={layers.wires} title="Circuit runs" onChange={(e) => setLayers({ ...layers, wires: e.target.value as "all" })}><option value="selected">Selected circuit's wiring</option><option value="all">All wiring</option><option value="none">No wiring</option></select></div>}
    {modeBar}{{ rooms: roomsTab, devices: devicesTab, circuits: circuitsTab, panels: panelsTab, oneline: onelineTab, qty: qtyTab, setup: setupTab }[tab]()}
  </div>;
  const doing = mode.k === "add" ? `Adding ${KINDS[mode.kind].label}: click where each one goes.` : mode.k === "wire" ? (mode.circuitId ? `Wiring ${mode.circuitId}: click each device it feeds. Click one again to take it off.` : "Click the first device of the circuit.") : null;
  /** Right-click on a device. Null when no device is there. */
  const menuAt = (at: Pt): CtxItem[] | null => {
    if (!layout || !fpu) return null; const p = { x: at.x * fpu, y: at.y * fpu }, r = Math.max(tol(14), 0.8), d = layout.devices.filter(shown).reduce<(typeof layout.devices)[number] | null>((b, x) => (dist(x.at, p) <= r && (!b || dist(x.at, p) < dist(b.at, p)) ? x : b), null); if (!d) return null;
    const c = circuitOf(d.id), name = KINDS[d.kind].label; setSelDev(d.id); setSelC(c?.id ?? null); setSelPanel(null);
    return [{ label: `${name}${c ? `, circuit ${c.id}` : ""}`, header: true }, { label: "Add more of these", onClick: () => { setMode({ k: "add", kind: d.kind }); say(`Click where each ${name.toLowerCase()} goes.`); } },
      ...(supplyOf(d, layout.assumptions) ? [{ label: c ? `Continue circuit ${c.id} from here` : "Start a circuit here", onClick: () => { const id = c?.id ?? run({ op: "addCircuit", deviceIds: [d.id] })?.made; if (id) { setMode({ k: "wire", circuitId: id }); setSelC(id); say(`Circuit ${id}: click each device it feeds. Click one again to take it off.`); } } } as CtxItem] : []),
      ...(c ? [{ label: `Take it off circuit ${c.id}`, onClick: () => { run({ op: "takeOff", deviceId: d.id }); } } as CtxItem] : []),
      { label: "Turn it a quarter turn", onClick: () => { run({ op: "updateDevice", id: d.id, patch: { rot: normDeg((d.rot ?? 0) + 90) } }); } }, { sep: true, label: "" }, { label: "Delete", onClick: () => { run({ op: "deleteDevice", id: d.id }); setSelDev(null); say(`${name} deleted. Undo (Ctrl+Z) brings it back.`); } }];
  };
  return { panel, overlay, active, doing, menuAt, cancel: () => setMode({ k: "none" }), onPlanClick, layout, rooms: layout?.rooms ?? null };
}
