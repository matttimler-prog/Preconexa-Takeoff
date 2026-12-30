import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Measurement, Takeoff } from "../lib/takeoff";
import { costKey, ensureLayer, scaleFor, shapeOf } from "../lib/takeoff";
import type { Pt } from "../lib/measure";
import { newId } from "../lib/toolchest";
import { along, ANCHOR_LABEL, CHANNEL, check, costOf, CTYPES, describe, elevation, fmtIn, KIND_LABEL, layoutOf, maxSpacingFt, newAssembly, orderCsv, orderFor, partsOf, SIZES, supportsOf, type Channel, type Kind, type Pipe, type StrutAssembly } from "../lib/strut";
import { STRUT_NOTE, strutPdf } from "../lib/strutpdf";
import { loadLetterhead } from "../lib/resi/directorypdf";
import { STARTERS } from "../lib/strutbuild";
import { strutFromText, STRUT_TRY } from "../lib/struttext";
import { strutFromDrawing, type Stroke } from "../lib/strutdraw";
import SayBox from "./SayBox";

const Builder = lazy(() => import("./StrutBuilder"));

type Args = { t: Takeoff; apply: (f: (t: Takeoff) => Takeoff) => void; page: number; pageSize: { w: number; h: number }; fpu: number | undefined; zoom: number; open: boolean; say: (s: string) => void; selIds: string[]; projectName: string; /** Opens a finished sheet in its own tab. */ openSheet: (name: string, bytes: Uint8Array, fpi: number, list: StrutAssembly[]) => void; /** Opens the drafting tool with these in the drawing. */ openCad: (list: StrutAssembly[]) => void };
type Mode = { k: "none" } | { k: "route"; pts: Pt[] } | { k: "one"; deg: number } | { k: "draw"; segs: [Pt, Pt][]; from: Pt | null };
const solo = (a: StrutAssembly) => a.kind === "frame" || a.kind === "build"; // stands on its own; not spaced along a run
const COLOR = "#0f766e", RATE = 85;
const save = (name: string, data: BlobPart, type: string) => { const u = URL.createObjectURL(new Blob([data], { type })), el = document.createElement("a"); el.href = u; el.download = name; el.click(); setTimeout(() => URL.revokeObjectURL(u), 60000); };

/** The front view as SVG. `forImage` puts a white sheet behind it, for a stamp on the print. */
export function Elevation({ a, width, forImage }: { a: StrutAssembly; width?: number; forImage?: boolean }) {
  const e = elevation(a);
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox={`${e.x0} ${e.y0} ${e.w} ${e.h}`} width={width ?? "100%"} height={width ? (width * e.h) / e.w : undefined} style={{ display: "block", maxHeight: forImage ? undefined : 300, background: "#fff" }} role="img" aria-label={`Front view of ${a.name}: ${describe(a)}`}>
      {forImage && <rect x={e.x0} y={e.y0} width={e.w} height={e.h} fill="#fff" stroke="#334155" strokeWidth={0.15} />}
      {e.prims.map((p, i) => p.t === "rect" ? <rect key={i} x={p.x} y={p.y} width={p.w} height={p.h} fill={p.fill === "none" ? "none" : p.fill === "box" ? "#fff" : p.fill === "ground" ? "#b8bec7" : "#e5ebf2"} stroke="#1e293b" strokeWidth={0.12} />
        : p.t === "circle" ? <circle key={i} cx={p.x} cy={p.y} r={p.r} fill="#fff" stroke="#1e293b" strokeWidth={0.16} />
        : p.t === "line" ? <line key={i} x1={p.x1} y1={p.y1} x2={p.x2} y2={p.y2} stroke={p.thin ? "#64748b" : "#1e293b"} strokeWidth={p.thin ? 0.1 : 0.18} />
        : <text key={i} x={p.x} y={p.y} fontSize={p.size} fontFamily="Arial, sans-serif" fill="#0f172a" textAnchor="middle" dominantBaseline="central" transform={p.turn ? `rotate(-90 ${p.x} ${p.y})` : undefined}>{p.s}</text>)}
    </svg>
  );
}

function Num({ value, onChange, min, max, step = 1, label, width = 58 }: { value: number; onChange: (n: number) => void; min: number; max: number; step?: number; label: string; width?: number }) {
  const [v, setV] = useState(String(value)); useEffect(() => setV(String(value)), [value]);
  const done = () => { const n = Number(v); if (v.trim() !== "" && Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n))); else setV(String(value)); };
  return <input type="number" aria-label={label} style={{ width }} min={min} max={max} step={step} value={v} onChange={(e) => { setV(e.target.value); const n = Number(e.target.value); if (e.target.value !== "" && n >= min && n <= max) onChange(n); }} onBlur={done} />;
}

export function useStrut(o: Args) {
  const { t, apply, page, fpu, zoom, say } = o, list = t.strut?.assemblies ?? [];
  const [sel, setSel] = useState<string | null>(null), [mode, setMode] = useState<Mode>({ k: "none" }), [stock, setStock] = useState(10), [busy, setBusy] = useState(false), [building, setBuilding] = useState(false);
  const a = list.find((x) => x.id === sel) ?? list[0] ?? null;
  useEffect(() => { setMode({ k: "none" }); }, [page, o.open, a?.id]);

  const setData = (f: (l: StrutAssembly[]) => StrutAssembly[]) => apply((x) => ({ ...x, strut: { ...(x.strut ?? {}), assemblies: f(x.strut?.assemblies ?? []) } }));
  const symbol = (s: StrutAssembly, ft: number) => ({ shape: "circle" as const, std: "strut", size: Math.min(90, Math.max(12, layoutOf(s).channelIn / 12 / ft / (3.8 * 0.42))) });
  /** Saves a change and carries a new name or width to the supports already on the prints. */
  const patch = (p: Partial<StrutAssembly>) => { if (!a) return; const n = { ...a, ...p }; apply((x) => {
    const costs = { ...(x.costs ?? {}) }; if (p.name !== undefined && costKey(a.name) !== costKey(n.name) && costs[costKey(a.name)] !== undefined) { costs[costKey(n.name)] = costs[costKey(a.name)]!; delete costs[costKey(a.name)]; }
    return { ...x, costs, strut: { ...x.strut, assemblies: (x.strut?.assemblies ?? []).map((q) => (q.id === a.id ? n : q)) }, measurements: x.measurements.map((m) => { if (m.strutId !== a.id) return m; const ft = scaleFor(x, m); return { ...m, label: n.name, ...(ft ? { symbol: symbol(n, ft) } : {}) }; }) }; }); };
  const add = (kind: Kind, starter?: string) => { let n = 1; while (list.some((x) => x.name.startsWith(`S${n} `) || x.name === `S${n}`)) n++; const st = STARTERS.find((q) => q.key === starter), s = { ...newAssembly(newId("strut"), `S${n} ${st ? st.label : KIND_LABEL[kind]}`, kind), ...(st ? { build: st.make() } : {}) }; setData((l) => [...l, s]); setSel(s.id); if (kind === "build") setBuilding(true); };
  const freeName = (what: string) => { let n = 1; while (list.some((x) => x.name.startsWith(`S${n} `) || x.name === `S${n}`)) n++; return `S${n} ${what}`; };
  const put = (s: StrutAssembly) => { setData((l) => [...l, s]); setSel(s.id); };
  /** Typed words to an assembly. */
  const make = (text: string) => {
    const r = strutFromText(text, newId("strut"), "S"); if ("error" in r) return { ok: false, msg: r.error }; const s = { ...r.a, name: freeName(r.a.kind === "build" ? "Stand" : KIND_LABEL[r.a.kind]) }; put(s); setMode({ k: "none" }); void show(s);
    return { ok: true, msg: `Made ${s.name}. ${describe(s)}.${r.assumed.length ? ` You didn't say, so: ${r.assumed.join(", ")}. Change any of it below.` : ""}${r.unused.length ? ` Not used: ${r.unused.join(", ")}.` : ""}` };
  };
  /** Lines on the sheet, at the sheet's scale, to a stand or rack. */
  const fromStrokes = (l: Stroke[], over?: Pt[]) => {
    const r = strutFromDrawing(l); if (!r) { say("Those lines are too small or too short to be strut at this sheet's scale. Check the scale, or draw them bigger."); return false; }
    const s: StrutAssembly = { ...newAssembly(newId("strut"), freeName(r.posts ? "Drawn stand" : "Drawn rack"), "build"), build: r.build }; put(s); void show(s, over);
    const n = (c: number, w: string) => (c ? [`${c} ${w}${c === 1 ? "" : w.endsWith("x") ? "es" : "s"}`] : []); say(`Made ${s.name}: ${[...n(r.posts, "post"), ...n(r.rails, "rail"), ...n(r.boxes, "box")].join(", ")}. Lengths are on the right, with the cut list.${r.skipped ? ` ${r.skipped} short or slanted line${r.skipped === 1 ? " was" : "s were"} left out.` : ""}`); return true;
  };
  const real = (p: Pt, ft: number): Pt => ({ x: p.x * ft * 12, y: -p.y * ft * 12 });
  const marks = t.measurements.filter((m) => o.selIds.includes(m.id) && m.page === page && !m.strutId && !m.strutPic && m.kind !== "count" && m.pts.length > 1 && ["line", "polyline", "pen", "rect", "polygon", "arrow", "dimension"].includes(shapeOf(m)));
  const useMarks = () => {
    if (!fpu) { say("Set this sheet's scale first, so the lengths are right."); return; }
    fromStrokes(marks.map((m): Stroke => { const ft = scaleFor(t, m) ?? fpu, q = m.pts.map((p) => real(p, ft)), box = shapeOf(m) === "rect"; if (box && q.length === 2) { const [c, d] = q as [Pt, Pt]; return { closed: true, name: m.text, pts: [c, { x: d.x, y: c.y }, d, { x: c.x, y: d.y }] }; } return { pts: q, closed: shapeOf(m) === "polygon", name: m.text }; }));
  };
  const finishDraw = () => { if (mode.k !== "draw" || !fpu) return; if (!mode.segs.length) { setMode({ k: "none" }); return; } const segs = mode.segs; if (fromStrokes(segs.map((q) => ({ pts: q.map((p) => real(p, fpu)) })), segs.flat())) setMode({ k: "none" }); };
  const copy = () => { if (!a) return; let n = 1; while (list.some((x) => x.name.startsWith(`S${n} `) || x.name === `S${n}`)) n++; const s = { ...a, id: newId("strut"), name: `S${n} ${KIND_LABEL[a.kind]}` }; setData((l) => [...l, s]); setSel(s.id); };
  const remove = () => { if (!a) return; const n = supportsOf(t, a.id).length; if (n && !confirm(`Delete ${a.name} and its ${n} support${n > 1 ? "s" : ""} on the prints?`)) return; apply((x) => ({ ...x, strut: { ...x.strut, assemblies: (x.strut?.assemblies ?? []).filter((q) => q.id !== a.id) }, measurements: x.measurements.filter((m) => m.strutId !== a.id) })); setSel(null); };

  const place = (spots: { at: Pt; deg: number }[]) => {
    if (!a || !fpu || !spots.length) return; const group = spots.length > 1 ? newId("g") : undefined;
    apply((x) => { const r = ensureLayer(x, "Strut supports", COLOR); return { ...r.takeoff, measurements: [...r.takeoff.measurements, ...spots.map((s): Measurement => ({ id: newId("m"), layerId: r.layerId, kind: "count", shape: "point", page, label: a.name, pts: [s.at], color: COLOR, lineWidth: 2, symbol: symbol(a, scaleFor(x, { id: "", layerId: "", kind: "count", page, label: "", pts: [s.at] }) ?? fpu), rot: Math.round((((s.deg + 90) % 180) + 180) % 180), strutId: a.id, ...(group ? { groupId: group } : {}) }))] }; });
  };
  const spots = (pts: Pt[], ft: number) => along(pts.map((p) => ({ x: p.x * ft, y: p.y * ft })), a?.spacingFt ?? 10).map((s) => ({ at: { x: s.at.x / ft, y: s.at.y / ft }, deg: s.deg }));
  const finishRoute = () => { if (mode.k !== "route" || !fpu || !a) return; if (mode.pts.length < 2) { setMode({ k: "none" }); return; } const s = spots(mode.pts, fpu); place(s); say(`Placed ${s.length} supports, no more than ${a.spacingFt} ft apart. Draw another route, or press Done.`); setMode({ k: "route", pts: [] }); };
  const runs = t.measurements.filter((m) => o.selIds.includes(m.id) && m.kind === "length" && m.page === page && m.qty == null && ["polyline", "line", undefined].includes(shapeOf(m) as "polyline"));
  const onRuns = () => { const all = runs.flatMap((m) => { const ft = scaleFor(t, m); return ft ? spots(m.pts, ft) : []; }); if (!all.length) { say("Those runs have no scale yet."); return; } place(all); say(`Placed ${all.length} supports on ${runs.length} run${runs.length > 1 ? "s" : ""}.`); };
  const onPlanClick = (p: Pt) => {
    if (mode.k === "route") { const q = mode.pts, last = q[q.length - 1]; if (last && Math.hypot(p.x - last.x, p.y - last.y) < 6 / zoom) { finishRoute(); return; } setMode({ k: "route", pts: [...q, p] }); }
    else if (mode.k === "one") place([{ at: p, deg: mode.deg }]);
    else if (mode.k === "draw") { const f = mode.from; if (!f) { setMode({ ...mode, from: p }); return; } const dx = Math.abs(p.x - f.x), dy = Math.abs(p.y - f.y); if (Math.hypot(dx, dy) < 6 / zoom) { setMode({ ...mode, from: null }); return; } const q = dy < dx * 0.27 ? { x: p.x, y: f.y } : dx < dy * 0.27 ? { x: f.x, y: p.y } : p; setMode({ k: "draw", segs: [...mode.segs, [f, q]], from: null }); }
  };
  useEffect(() => {
    if (mode.k === "none") return;
    const h = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null; if (el && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) return;
      if (e.key === "Escape") { e.stopImmediatePropagation(); setMode({ k: "none" }); } else if (e.key === "Enter" && mode.k === "route") { e.preventDefault(); e.stopImmediatePropagation(); finishRoute(); }
      else if (e.key === "Backspace" && mode.k === "route" && mode.pts.length) { e.preventDefault(); e.stopImmediatePropagation(); setMode({ k: "route", pts: mode.pts.slice(0, -1) }); }
      else if (e.key === "Enter" && mode.k === "draw") { e.preventDefault(); e.stopImmediatePropagation(); finishDraw(); }
      else if (e.key === "Backspace" && mode.k === "draw") { e.preventDefault(); e.stopImmediatePropagation(); setMode({ k: "draw", segs: mode.from ? mode.segs : mode.segs.slice(0, -1), from: null }); }
      else if ((e.key === "[" || e.key === "]") && mode.k === "one") { e.preventDefault(); e.stopImmediatePropagation(); setMode({ k: "one", deg: (mode.deg + 90) % 180 }); }
    };
    window.addEventListener("keydown", h, true); return () => window.removeEventListener("keydown", h, true);
  });
  const start = (m: Mode) => { if (!fpu) { say("Set this sheet's scale first, so the spacing is right."); return; } setMode(m); say(m.k === "draw" ? "Click each end of a strut. Draw the uprights and the crossbars. Press Finish when it looks right." : m.k === "route" ? "Click along the route the conduits take. Click the last point twice, or press Enter, to finish." : "Click each place this goes. Press [ or ] to turn it."); };

  /** The dimensioned front view as a picture. */
  const picture = async (q: StrutAssembly) => {
    const { renderToStaticMarkup } = await import("react-dom/server"), e = elevation(q), px = 1100, py = Math.round((px * e.h) / e.w), img = new Image();
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(renderToStaticMarkup(<Elevation a={q} width={px} forImage />))}`; await img.decode();
    const c = document.createElement("canvas"), bar = 70; c.width = px; c.height = py + bar; const g = c.getContext("2d")!; g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, px, py);
    g.fillStyle = "#0f172a"; g.textAlign = "center"; g.font = "bold 30px Arial"; g.fillText(q.name, px / 2, py + 28, px - 30); g.font = "22px Arial"; g.fillText(`${describe(q)}${solo(q) ? "" : `, ${q.spacingFt} ft max`}`, px / 2, py + 58, px - 30); g.strokeStyle = "#334155"; g.lineWidth = 3; g.strokeRect(1, 1, px - 2, py + bar - 2);
    return { url: c.toDataURL("image/png"), ratio: (py + bar) / px };
  };
  /** On a strut sheet, what you make shows up on the sheet at true size: over your lines, or in the next open space. */
  const own = /^Strut sheet /.test(o.projectName);
  const show = async (q: StrutAssembly, over?: Pt[]) => {
    if (!own || !fpu) return; const e = elevation(q), w = e.w / 12 / fpu; let p: { url: string; ratio: number }; try { p = await picture(q); } catch { return; }
    apply((x) => { const pics = x.measurements.filter((m) => m.page === page && m.pts.length).map((m) => { const X = m.pts.map((k) => k.x), Y = m.pts.map((k) => k.y); return { x0: Math.min(...X), y0: Math.min(...Y), x1: Math.max(...X), y1: Math.max(...Y) }; }), h = w * p.ratio, M = 48, W = o.pageSize.w - M, H = o.pageSize.h - 88, hit = (X: number, Y: number) => pics.some((m) => X < m.x1 + 10 && X + w > m.x0 - 10 && Y < m.y1 + 10 && Y + h > m.y0 - 10);
      let at: Pt | null = over?.length ? { x: Math.min(...over.map((k) => k.x)) + e.x0 / 12 / fpu, y: Math.min(...over.map((k) => k.y)) } : null; if (!at) for (let Y = M; Y + h <= H && !at; Y += 18) for (let X = M; X + w <= W; X += 18) if (!hit(X, Y)) { at = { x: X, y: Y }; break; } at ??= { x: M + 14 * pics.length, y: M + 14 * pics.length };
      const r = ensureLayer(x, "Strut details", COLOR); return { ...r.takeoff, measurements: [...r.takeoff.measurements, { id: newId("m"), layerId: r.layerId, kind: "markup", shape: "image", page, label: `${q.name} detail`, pts: [at, { x: at.x + w, y: at.y + h }], image: p.url, strutPic: q.id } as Measurement] }; });
  };
  // a sheet that arrives with strut from the handwriting pad shows it straight away
  const shown = useRef(""); useEffect(() => { if (!own || !fpu || shown.current === o.projectName || !o.pageSize.w) return; shown.current = o.projectName; if (list.length === 1 && !t.measurements.length) void show(list[0]!); }, [o.projectName, fpu, list.length, o.pageSize.w]); // eslint-disable-line react-hooks/exhaustive-deps
  const stamp = async () => {
    if (!a) return; setBusy(true);
    try {
      const p = await picture(a), w = Math.min(230, o.pageSize.w * 0.3), h = w * p.ratio, x0 = 24, y0 = Math.max(12, o.pageSize.h - h - 24);
      apply((x) => { const r = ensureLayer(x, "Strut details", COLOR); return { ...r.takeoff, measurements: [...r.takeoff.measurements, { id: newId("m"), layerId: r.layerId, kind: "markup", shape: "image", page, label: `${a.name} detail`, pts: [{ x: x0, y: y0 }, { x: x0 + w, y: y0 + h }], image: p.url, strutPic: a.id }] }; });
      say(`Detail added at the lower left of the sheet. Drag it where you want it.${a.kind === "build" ? " It redraws itself when you change the stand in the builder." : " After a change, press Redraw the details."}`);
    } catch { say("Couldn't draw the detail."); } finally { setBusy(false); }
  };
  const pics = a ? t.measurements.filter((m) => m.strutPic === a.id) : [];
  /** Redraws every picture of this assembly already on the prints, keeping its place and width. */
  const redraw = async () => {
    if (!a || !pics.length) return; const q = a;
    try { const p = await picture(q); apply((x) => ({ ...x, measurements: x.measurements.map((m) => { if (m.strutPic !== q.id || !m.pts[1]) return m; const x0 = Math.min(m.pts[0]!.x, m.pts[1].x), x1 = Math.max(m.pts[0]!.x, m.pts[1].x), y0 = Math.min(m.pts[0]!.y, m.pts[1].y); return { ...m, label: `${q.name} detail`, image: p.url, pts: [{ x: x0, y: y0 }, { x: x1, y: y0 + (x1 - x0) * p.ratio }] }; }) })); say(`Redrew the detail on the prints (${pics.length}).`); } catch { say("Couldn't redraw the detail on the prints."); }
  };
  const pdf = async () => { setBusy(true); try { save(`${o.projectName || "takeoff"} strut details.pdf`, (await strutPdf(t, { letterhead: loadLetterhead(), project: o.projectName, stockFt: stock, all: true })) as BlobPart, "application/pdf"); } catch { say("Couldn't build the PDF."); } finally { setBusy(false); } };

  const fmtD = (n: number) => fmtIn(n);
  const sheet = async (l: StrutAssembly[], how: "tab" | "pdf") => { setBusy(true); try { const { strutPlot } = await import("../lib/strutsheet"), nm = l.length === 1 ? l[0]!.name : "Strut details", r = await strutPlot(l, { title: nm, fmt: fmtD, head: loadLetterhead() }); if (how === "tab") o.openSheet(`${nm} ${new Date().toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).replace(/[^\w ]+/g, " ").replace(/ +/g, " ")}.pdf`, r.bytes, r.fpi, l); else { save(`${nm}.pdf`, r.bytes as BlobPart, "application/pdf"); say(`Saved ${nm} as a drawing sheet, ${r.sheet}, to scale.`); } } catch (e) { say(e instanceof Error && /strut|sheet/i.test(e.message) ? e.message : "Couldn't make the sheet."); } finally { setBusy(false); } };
  const cad = async (l: StrutAssembly[], how: "dwg" | "dxf") => { setBusy(true); try { const { strutDrawing } = await import("../lib/strutsheet"), d = strutDrawing(l), nm = l.length === 1 ? l[0]!.name : "Strut details"; if (how === "dxf") save(`${nm}.dxf`, (await import("../lib/cad/dxf")).writeDxf(d, fmtD), "application/dxf"); else save(`${nm}.dwg`, (await import("../lib/cad/dwg")).writeDwg(d, fmtD) as BlobPart, "image/vnd.dwg"); say(`Saved ${nm} for CAD at full size, in inches.`); } catch { say("Couldn't write the CAD file."); } finally { setBusy(false); } };

  const order = useMemo(() => (o.open ? orderFor(t, stock) : null), [o.open, t, stock]), placed = order?.rows.some((r) => r.count > 0);
  const chk = a ? check(a) : null, cost = a ? costOf(a, RATE) : null, parts = a ? partsOf(a) : null, inEstimate = a ? t.costs?.[costKey(a.name)] : undefined;
  const setTier = (i: number, f: (p: Pipe[]) => Pipe[]) => a && patch({ tiers: a.tiers.map((x, k) => (k === i ? f(x) : x)) });
  const field = (label: string, body: ReactNode) => <div className="field" style={{ gridTemplateColumns: "104px 1fr" }}><label>{label}</label><span style={{ display: "flex", gap: 4, alignItems: "center", flexWrap: "wrap" }}>{body}</span></div>;

  const drawing = mode.k === "draw", outs = (l: StrutAssembly[]) => <div style={{ display: "flex", gap: 6, flexWrap: "wrap", margin: "4px 0" }}><button className="btn on" disabled={busy} onClick={() => void sheet(l, "tab")}>Open as its own sheet</button><button className="btn" disabled={busy} onClick={() => void sheet(l, "pdf")}>Save the sheet (PDF)</button><button className="btn" disabled={busy} onClick={() => o.openCad(l)}>Open in Drafting</button><button className="btn" disabled={busy} onClick={() => void cad(l, "dwg")}>Save DWG</button><button className="btn" disabled={busy} onClick={() => void cad(l, "dxf")}>Save DXF</button></div>;
  const panel = (
    <div>
      <SayBox key={o.projectName} label="Say what you need" placeholder={STRUT_TRY[0]!} examples={list.length ? undefined : STRUT_TRY} onSay={make} button="Build it" note="Free, no AI used" />
      <div className="saybox" style={{ background: "#f0fdfa", borderColor: "#99f6e4" }}><b>Or draw it</b>
        {drawing ? <><p>{mode.k === "draw" && mode.from ? "Now click the other end." : `Click each end of a strut. ${mode.k === "draw" && mode.segs.length ? `${mode.segs.length} drawn.` : "Uprights become posts, level ones become rails."}`}</p><div className="saybox-row"><button className="btn on" disabled={mode.k !== "draw" || !mode.segs.length} onClick={finishDraw}>Finish</button><button className="btn" disabled={mode.k !== "draw" || (!mode.segs.length && !mode.from)} onClick={() => mode.k === "draw" && setMode({ k: "draw", segs: mode.from ? mode.segs : mode.segs.slice(0, -1), from: null })}>Take back one</button><button className="btn" onClick={() => setMode({ k: "none" })}>Cancel</button></div></>
          : <><div className="saybox-row"><button className="btn on" onClick={() => start({ k: "draw", segs: [], from: null })}>Draw strut here</button><button className="btn" disabled={!marks.length} onClick={useMarks}>{marks.length ? `Make ${marks.length} selected mark${marks.length === 1 ? "" : "s"} strut` : "Make selected marks strut"}</button></div><p className="muted">Or use any Mark up tool: draw lines, boxes or freehand, select them, then press Make selected marks strut. A box becomes the gear it holds.</p></>}</div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <select aria-label="Add an assembly" value="" onChange={(e) => { const v = e.target.value; if (v.startsWith("b:")) add("build", v.slice(2)); else if (v) add(v as Kind); }}><option value="">+ Add an assembly…</option><optgroup label="Conduit supports, sized for you">{(Object.keys(KIND_LABEL) as Kind[]).filter((k) => k !== "build").map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</optgroup><optgroup label="Build a stand: drag and stretch">{STARTERS.map((q) => <option key={q.key} value={`b:${q.key}`}>{q.label}</option>)}</optgroup></select>
        {list.length > 0 && <select aria-label="Assembly" value={a?.id ?? ""} onChange={(e) => setSel(e.target.value)} style={{ flex: 1, minWidth: 120 }}>{list.map((x) => <option key={x.id} value={x.id}>{x.name} ({supportsOf(t, x.id).length})</option>)}</select>}
      </div>
      {!a && <p className="muted">Or pick one from the list above. Design it once. Then draw the route and the supports are spaced, counted and turned into a cut list. For boxes and disconnects, start from a ready-made stand and stretch it to fit.</p>}
      {a && chk && cost && parts && <>
        <div style={{ border: "1px solid var(--line)", borderRadius: 4, margin: "8px 0", padding: 4 }}><Elevation a={a} /></div>
        {a.kind === "build" && <button className="btn on" style={{ marginBottom: 6 }} onClick={() => setBuilding(true)}>Open the builder</button>}
        {field("Name", <input style={{ flex: 1, minWidth: 0 }} value={a.name} maxLength={80} onChange={(e) => patch({ name: e.target.value })} />)}
        {!solo(a) && a.tiers.map((tier, i) => (
          <div key={i} style={{ border: "1px solid var(--line)", borderRadius: 4, padding: 6, margin: "6px 0" }}>
            <b>{a.tiers.length > 1 ? `Level ${i + 1}${i === 0 ? " (top)" : ""}` : "Conduits"}</b>
            {tier.map((p, k) => { const set = (q: Partial<Pipe>) => setTier(i, (x) => x.map((y, n) => (n === k ? { ...y, ...q } : y))); return (
              <div key={k} style={{ display: "flex", gap: 4, margin: "4px 0", alignItems: "center" }}>
                <Num label="How many" value={p.qty} min={0} max={40} width={48} onChange={(n) => set({ qty: Math.round(n) })} />
                <select aria-label="Size" value={p.size} onChange={(e) => set({ size: e.target.value as Pipe["size"] })}>{SIZES.map((s) => <option key={s} value={s}>{s}"</option>)}</select>
                <select aria-label="Type" value={p.type} onChange={(e) => set({ type: e.target.value as Pipe["type"] })}>{CTYPES.map((s) => <option key={s}>{s}</option>)}</select>
                {tier.length > 1 && <button className="btn" title="Remove these conduits" onClick={() => setTier(i, (x) => x.filter((_, n) => n !== k))}>✕</button>}
              </div>); })}
            <button className="btn" onClick={() => setTier(i, (x) => [...x, { ...(x[x.length - 1] ?? { type: "EMT", size: "1" }), qty: 1 }])}>+ Size</button>
            {a.tiers.length > 1 && <button className="btn" style={{ marginLeft: 4 }} onClick={() => patch({ tiers: a.tiers.filter((_, n) => n !== i) })}>Remove level</button>}
          </div>))}
        {!solo(a) && a.tiers.length < 5 && <button className="btn" onClick={() => patch({ tiers: [...a.tiers, (a.tiers[a.tiers.length - 1] ?? []).map((p) => ({ ...p }))] })}>+ Another level</button>}
        {a.kind === "build" ? null : a.kind === "frame" ? <>{field("Width", <><Num label="Width in inches" value={a.widthIn} min={12} max={240} onChange={(n) => patch({ widthIn: n })} /> in</>)}{field("Height", <><Num label="Height in inches" value={a.heightIn} min={12} max={240} onChange={(n) => patch({ heightIn: n })} /> in</>)}{field("Cross rails", <Num label="Cross rails" value={a.rails} min={1} max={12} onChange={(n) => patch({ rails: Math.round(n) })} />)}</> : <>
          {field("Support every", <><Num label="Support spacing in feet" value={a.spacingFt} min={1} max={20} step={0.5} onChange={(n) => patch({ spacingFt: n })} /> ft <span className="muted">code max {Math.min(...a.tiers.flat().filter((p) => p.qty > 0).map(maxSpacingFt), 20)} ft</span></>)}
          {field("Gap between", <><Num label="Gap between conduits in inches" value={a.gapIn} min={0} max={24} step={0.25} onChange={(n) => patch({ gapIn: n })} /> in</>)}
          {a.kind !== "wall" && field(a.kind === "trapeze" ? "Drop" : "Post height", <><Num label="Height in inches" value={a.heightIn} min={4} max={480} onChange={(n) => patch({ heightIn: n })} /> in</>)}
          {a.tiers.length > 1 && field("Level spacing", <><Num label="Level spacing in inches" value={a.tierIn} min={3} max={60} onChange={(n) => patch({ tierIn: n })} /> in</>)}</>}
        {field("Channel", <select value={a.channel} style={{ minWidth: 0, flex: 1 }} onChange={(e) => patch({ channel: e.target.value as Channel })}>{(Object.keys(CHANNEL) as Channel[]).map((c) => <option key={c} value={c}>{CHANNEL[c].label}</option>)}</select>)}
        {a.kind === "trapeze" && <>{field("Rod", <select value={a.rod} onChange={(e) => patch({ rod: e.target.value as StrutAssembly["rod"] })}><option value="auto">Pick for me ({chk.rod}")</option><option value="3/8">3/8"</option><option value="1/2">1/2"</option><option value="5/8">5/8"</option></select>)}
          {field("Hung from", <select value={a.anchor} onChange={(e) => patch({ anchor: e.target.value as StrutAssembly["anchor"] })}>{(Object.keys(ANCHOR_LABEL) as (keyof typeof ANCHOR_LABEL)[]).map((k) => <option key={k} value={k}>{ANCHOR_LABEL[k]}</option>)}</select>)}</>}
        <label style={{ display: "block", margin: "4px 0" }}><input type="checkbox" checked={a.endCaps} onChange={(e) => patch({ endCaps: e.target.checked })} /> End caps</label>

        <div style={{ border: `1px solid ${chk.warnings.length && a.kind !== "frame" ? "#f59e0b" : "var(--line)"}`, background: chk.warnings.length && a.kind !== "frame" ? "#fffbeb" : undefined, borderRadius: 4, padding: 6, margin: "8px 0" }}>
          {chk.notes ? chk.notes.map((q) => <div key={q}>{q}</div>) : a.kind !== "frame" && <div>About {Math.round(chk.totalLb)} lb on each support{a.kind === "trapeze" ? `, ${Math.round(chk.rodLb)} lb on the heavier rod` : ""}. Channel at {chk.channelPct}% of its rating.</div>}
          {chk.warnings.map((w) => <div key={w} style={{ color: "#92400e", marginTop: 4 }}>{w}</div>)}
          <div className="muted" style={{ marginTop: 4 }}>{STRUT_NOTE}</div>
        </div>

        <b>Place it</b>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", margin: "4px 0" }}>
          {!solo(a) && <button className={`btn${mode.k === "route" ? " on" : ""}`} onClick={() => start({ k: "route", pts: [] })}>Draw the route</button>}
          {!solo(a) && <button className="btn" disabled={!runs.length} title="Select measured conduit runs on the print first" onClick={onRuns}>{runs.length ? `Put on ${runs.length} selected run${runs.length > 1 ? "s" : ""}` : "Put on selected runs"}</button>}
          <button className={`btn${mode.k === "one" ? " on" : ""}`} onClick={() => start({ k: "one", deg: 0 })}>Place one at a time</button>
          {mode.k === "route" && mode.pts.length > 1 && <button className="btn on" onClick={finishRoute}>Finish this route</button>}
          {mode.k === "one" && <button className="btn" onClick={() => setMode({ k: "one", deg: (mode.deg + 90) % 180 })}>Turn</button>}
          {mode.k !== "none" && <button className="btn" onClick={() => setMode({ k: "none" })}>Done</button>}
        </div>
        <div className="muted">{supportsOf(t, a.id).length} placed on this set.{solo(a) ? "" : " Supports go within 3 ft of each end and turn. Add your own at boxes and fittings."}</div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", margin: "8px 0" }}><button className="btn" disabled={busy} onClick={() => void stamp()}>Put the detail on this sheet</button>{pics.length > 0 && <button className="btn" disabled={busy} onClick={() => void redraw()}>Redraw the details</button>}<button className="btn" onClick={copy}>Copy assembly</button><button className="btn" onClick={remove}>Delete assembly</button></div>

        <b>Make a sheet or a CAD drawing</b>{outs([a])}{list.length > 1 && <details style={{ margin: "4px 0 10px" }}><summary>All {list.length} on one sheet</summary>{outs(list)}</details>}

        <b>Price for one</b>
        {field("Material $", <Num label="Material price for one" width={80} value={cost.material} min={0} max={100000} step={0.01} onChange={(n) => { if (n !== cost.material) patch({ material: n }); }} />)}
        {field("Labor hours", <Num label="Labor hours for one" width={80} value={cost.hours} min={0} max={100} step={0.05} onChange={(n) => { if (n !== cost.hours) patch({ hours: n }); }} />)}
        <div className="muted">{a.material === null && a.hours === null ? "Starter figures, not your prices. Type your own." : <>Your figures. <button className="btn" onClick={() => patch({ material: null, hours: null })}>Back to starter figures</button></>}</div>
        <button className="btn on" style={{ margin: "6px 0" }} onClick={() => { apply((x) => ({ ...x, costs: { ...(x.costs ?? {}), [costKey(a.name)]: cost.total } })); say(`${a.name} is priced at $${cost.total.toFixed(2)} each in Measurements, and goes to Preconexa at that price.`); }}>{inEstimate === cost.total ? "In the estimate at" : "Use in the estimate at"} ${cost.total.toFixed(2)} each</button>
        <div className="muted">Material plus labor at ${RATE} an hour.{inEstimate !== undefined && inEstimate !== cost.total ? ` The estimate still has $${inEstimate.toFixed(2)}.` : ""}</div>
        <details style={{ margin: "8px 0" }}><summary>Parts for one</summary>{parts.cuts.map((c) => <div key={c.what + c.lenIn}>{c.qty} × {c.what}, {fmtIn(c.lenIn)}</div>)}{parts.parts.filter((p) => p.unit === "ea").map((p) => <div key={p.name}>{p.qty} × {p.name}</div>)}</details>
      </>}
      {placed && order && <div style={{ borderTop: "1px solid var(--line)", paddingTop: 8 }}>
        <b>What to buy</b> {field("Channel comes in", <select value={stock} onChange={(e) => setStock(Number(e.target.value))}><option value={10}>10 ft</option><option value={20}>20 ft</option></select>)}
        {order.rows.filter((r) => r.count).map((r) => <div key={r.a.id}>{r.count} × {r.a.name}</div>)}
        {order.stock.map((s) => <div key={s.what} style={{ marginTop: 4 }}><b>{s.sticks} × {s.stockFt} ft</b> {s.what}{s.tooLong.length > 0 && <div style={{ color: "#92400e" }}>{s.tooLong.length} longer than a stick. Splice them, or buy 20 ft.</div>}</div>)}
        {order.parts.map((p) => <div key={p.name}><b>{p.qty}</b> {p.name}</div>)}
        <div className="muted" style={{ margin: "4px 0" }}>About {order.hours} labor hours. Cuts are fitted to the sticks with a 1/8" saw cut.</div>
      </div>}
      {list.length > 0 && <><div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}><button className="btn" disabled={busy} onClick={() => void pdf()}>Download details and cut list (PDF)</button><button className="btn" disabled={!placed} onClick={() => save(`${o.projectName || "takeoff"} strut parts.csv`, orderCsv(t, stock), "text/csv")}>Parts list (CSV)</button></div>
        <label style={{ display: "block", margin: "6px 0" }}><input type="checkbox" checked={t.strut?.addToPdf !== false} onChange={(e) => apply((x) => ({ ...x, strut: { assemblies: x.strut?.assemblies ?? [], addToPdf: e.target.checked } }))} /> Add these pages when I export the marked-up PDF</label></>}
      {building && a?.kind === "build" && a.build && <Suspense fallback={null}><Builder key={a.id} a={a} onChange={patch} onClose={() => { setBuilding(false); void redraw(); }} /></Suspense>}
    </div>
  );

  const k = zoom, ghost = mode.k === "route" && fpu && mode.pts.length > 1 ? spots(mode.pts, fpu) : [], half = a && fpu ? layoutOf(a).channelIn / 24 / fpu : 0;
  const overlay = o.open && mode.k === "route" && mode.pts.length > 0 ? (
    <g style={{ pointerEvents: "none" }}>
      <polyline points={mode.pts.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" stroke={COLOR} strokeWidth={2} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />
      {mode.pts.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={4 / k} fill="#fff" stroke={COLOR} strokeWidth={2} vectorEffect="non-scaling-stroke" />)}
      {ghost.map((s, i) => { const r = ((s.deg + 90) * Math.PI) / 180, w = Math.max(half, 6 / k), dx = Math.cos(r) * w, dy = Math.sin(r) * w; return <line key={i} x1={s.at.x - dx} y1={s.at.y - dy} x2={s.at.x + dx} y2={s.at.y + dy} stroke={COLOR} strokeWidth={4} vectorEffect="non-scaling-stroke" />; })}
    </g>) : o.open && mode.k === "draw" ? (
    <g style={{ pointerEvents: "none" }}>
      {mode.segs.map(([p, q], i) => <line key={i} x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke={COLOR} strokeWidth={5} strokeLinecap="round" vectorEffect="non-scaling-stroke" />)}
      {fpu && mode.segs.map(([p, q], i) => <text key={`t${i}`} x={(p.x + q.x) / 2 + 6 / k} y={(p.y + q.y) / 2 - 6 / k} fontSize={13 / k} fill={COLOR} stroke="#fff" strokeWidth={3 / k} paintOrder="stroke">{fmtIn(Math.round(Math.hypot(q.x - p.x, q.y - p.y) * fpu * 12))}</text>)}
      {mode.from && <circle cx={mode.from.x} cy={mode.from.y} r={5 / k} fill="#fff" stroke={COLOR} strokeWidth={2} vectorEffect="non-scaling-stroke" />}
    </g>) : null;
  /** What the next click does, for the strip above the sheet, and how to end it. */
  const doing = !o.open || mode.k === "none" ? null : mode.k === "draw" ? (mode.from ? "Now tap the other end." : mode.segs.length ? `${mode.segs.length} drawn. Tap each end of the next one, or press Done.` : "Tap each end of a strut.") : mode.k === "route" ? "Tap along the route, then press Done." : "Tap where each one goes.";
  const done = () => { if (mode.k === "draw" && mode.segs.length) { finishDraw(); return; } if (mode.k === "route") finishRoute(); setMode({ k: "none" }); };
  return { doing, done, panel, overlay, active: o.open && mode.k !== "none", onPlanClick };
}
