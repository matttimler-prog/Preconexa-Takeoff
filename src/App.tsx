import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { SymbolMark } from "./components/SymbolMark";
import { ToolChestPanel } from "./components/ToolChestPanel";
import { Icon } from "./components/Icons";
import type { IconName } from "./components/Icons";
import { useResi } from "./components/Resi";
import { useComm } from "./components/Comm";
import { loadLetterhead } from "./lib/resi/directorypdf";
import { cleanAssemblies, newAssembly } from "./lib/strut";
import { strutFromDrawing } from "./lib/strutdraw";
import { useStrut } from "./components/Strut";
import type { StrutAssembly } from "./lib/strut";
import { cleanPhoto } from "./lib/photo/project";
import { cleanStudy } from "./lib/arc/study";
import type { SketchSource } from "./components/Sketch";
import { newId as strutId } from "./lib/toolchest";
import { readCommRooms } from "./lib/comm/read";
import { commArea, commScale } from "./lib/comm/sheet";
import { mountsOnWall, turn, wallPlace } from "./lib/markwall";
import { classify, eraseBoxes } from "./lib/resi/detect";
import { roomSeeds, roomsFromSheet } from "./lib/resi/grow";
import { applyDoors, fillSwings, findDoors, tidyWalls, toFeet, type Door } from "./lib/resi/doors";
import { findLeaders, tipFor } from "./lib/resi/leaders";
import { nameLoneNumbers, roomLabelWords } from "./lib/resi/ocrlabels";
import { readSheet } from "./lib/resi/sheet";
import type { Room } from "./lib/resi/types";
import { classifyStamps, legendSamples, type DrawnResult, type LegendRow, type PBox } from "./lib/resi/drawn";
import { addEntries, encodeEntry, findLabels, loadLib, saveLib } from "./lib/resi/labellib";
import { loadPrefs } from "./lib/resi/labelmemory";
import { setCompany } from "./lib/vision/company";
import { visionStatus } from "./lib/vision/client";
import { pageKind } from "./lib/vision/pages";
import { readWithAi } from "./lib/vision/read";
import type { AiLabel, AiText, VisionRoom } from "./lib/vision/rooms";
import type { AiMessage } from "./lib/resi/aiops";
import StepBar, { Guide, type Step, type StepItem } from "./components/StepBar";
import { MenuBar } from "./components/MenuBar";
import type { Menu } from "./components/MenuBar";
import { Thumbs } from "./components/Thumbs";
import { SCALE_PRESETS, calibrate, dist, parseArchScale, parseDistance, presetFeetPerUnit } from "./lib/measure";
import type { Pt } from "./lib/measure";
import { Command, SHORTCUT_HELP, View, WHEEL_WORD, WheelPrefs, commandForKey, fitWidthZoom, nextWheel, resolveWheel, wheelPrefs, stepAccumulator, zoomAt } from "./lib/nav";
import { constrainAngle } from "./lib/snap";
import { ContextMenu } from "./components/ContextMenu";
import type { CtxItem } from "./components/ContextMenu";
import { DEFAULT_SNAP, SnapIndex } from "./lib/snapindex";
import type { Seg, SnapHit, SnapOpts } from "./lib/snapindex";
import { extractGeometry } from "./lib/pdfgeom";
import { findDrawings } from "./lib/resi/drawings";
import type { OpList, OpsTable } from "./lib/pdfgeom";
import { canonicalScale, detectScales, parseScaleText, planScale, sheetInfo } from "./lib/scaledetect";
import type { ScaleCandidate } from "./lib/scaledetect";
import { centroid, insertPoint, nearestOnSegment, removePoint, translate } from "./lib/geom";
import { MeasureLabel, ShapeView, textSize } from "./components/ShapeView";
import { ArrayDialog } from "./components/ArrayDialog";
import { CommandPalette } from "./components/CommandPalette";
import type { PaletteItem } from "./components/CommandPalette";
import { TOOLS, TOOL_BY_ID, keyLabel, toolForPreset } from "./lib/tools";
import type { ToolDef } from "./lib/tools";
import { RECTLIKE, TEXTLIKE, circleOf, isClosed, labelAnchor, outline, textBox, textBoxOf } from "./lib/shapes";
import { joinLetters, sideTextBoxes, tiltedTextBoxes, boxesInRect, findUrls, lineRects, parseLinkTarget, safeUrl, searchBoxes, textBoxes } from "./lib/textboxes";
import type { Rect, TBox, TextItem } from "./lib/textboxes";
import { CUSTOM_STAMP, STAMPS, stampText, stampWithDate } from "./lib/stamps";
import { regionPolygon } from "./lib/rasterfill";
import { annotationsToMarkups, importSummary } from "./lib/pdfannots";
import type { RawAnnot } from "./lib/pdfannots";
import { toPreconexaJson } from "./lib/exportjson";
import { EMBED_MESSAGE, READY_MESSAGE, acceptOpenMessage, appOrigin, parentOrigin, AI_REQUEST, acceptAiReply } from "./lib/embed";
import { exportEverything, restoreEverything } from "./lib/backup";
import { askToKeep, hasPdf, itemCount, keyFor, listSaved, loadPdf, loadTakeoff as loadSaved, removeSaved, savePdf, saveTakeoff } from "./lib/library";
import type { JobLink, SavedEntry } from "./lib/library";
import { isEmptyTitleBlock, mergeTitleBlocks, readTitleBlock } from "./lib/titleblock";
import type { TitleBlock } from "./lib/titleblock";
import { ocrCanvas, ocrLines, wordsToBoxes } from "./lib/ocr";
import { findLegendTable } from "./lib/resi/legendtable";
import { DEFAULT_PIPE, pipeCsv, projectPipe, type PipeSettings } from "./lib/pipe";
import { guessTags, looksLikeScheduleSheet } from "./lib/textauto";
import { countTags, tagFrequencies } from "./lib/tagcount";
import { groupName, roundSymbols } from "./lib/vecsyms";
import { feederText, perFoot, readOneLine } from "./lib/oneline";
import { breakerList, readPanelSchedules } from "./lib/panelsched";
import { isCountable, legendAreas, parseLegend, shortName, type LegendEntry } from "./lib/legendsyms";
import { findVecSymbol, settleOverlaps, symbolFromCell, type Geo, type VecSymbol } from "./lib/legendvec";
import { untaggedCopies } from "./lib/tagblocks";
import { isExitTag, xRings } from "./lib/exitsigns";
import { starterCost, starterPrice } from "./lib/starterprices";
import { circleKinds, legendPics, letterKinds, nameKinds, type LegendPic, type SymbolKind } from "./lib/rasterlegend";
import { attachLabels, circuitSummary, panelSpots } from "./lib/devlabels";
import { proposeRuns } from "./lib/autopipe";
import { labelText, placeLabels, splitId } from "./lib/idlabels";
import { applySpecToLabel, parseSpecs, type SpecRules } from "./lib/specs";
import type { Raster } from "./lib/rasterfill";
import { findMatchesTpl, templateFrom, trimTemplate } from "./lib/automatch";
import type { Img } from "./lib/automatch";
import { buildEntry, logCsv, summarize as summarizeAutoLog, type AutoCountEntry } from "./lib/autocountlog";
import { STATUSES, groupRows, markupRows, rowsCsv, sortRows } from "./lib/markuplist";
import type { SortKey } from "./lib/markuplist";
import { spaceReport, spacesCsv } from "./lib/spaces";
import { legendRows, legendSize } from "./lib/legend";
import { parsePages } from "./lib/pagesel";
import { tintInk, tintMatrix } from "./lib/imagepdf";
import { MAX_PIXELS } from "./lib/vision/store";
import { printedArea } from "./lib/resi/review";
import { History, newHistory, push, redo as redoH, undo as undoH, canRedo, canUndo } from "./lib/history";
import { Measurement, Takeoff, UNITS, MAX_LAYER_DEPTH, layerDepth, layerDescendants, layerItems, layerTree, layerVisible, nextSeq, deleteLayer, ensureLayer, costKey, extended, measureLabel, quantity, scaleFor, setScale, shapeOf, summarize, summaryCsv, toCsv } from "./lib/takeoff";
import { forTrade, tradeChest, tradeFrom } from "./lib/tradetools";
import { ToolChest, ToolPreset, addTool, defaultChest, newId, upgradeChest } from "./lib/toolchest";
const SketchTool = lazy(() => import("./components/Sketch"));
const Handwrite = lazy(() => import("./components/Handwrite"));
const PhotoTool = lazy(() => import("./components/Photo")), ArcFlashTool = lazy(() => import("./components/ArcFlash"));
const CadTool = lazy(() => import("./components/Cad"));

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

type Tool = string; // "select" | "pan" | "calibrate" | "capture" | a drawing tool id from lib/tools
const COLORS = ["#e11d48", "#2563eb", "#16a34a", "#d97706", "#7c3aed", "#0891b2"];
const EXIT_TAG = "EXIT (⊗)";
const TRADE = tradeFrom(location.search), inTrade = forTrade(TRADE);
// each trade keeps its own symbols, so switching companies never mixes them
const CHEST_KEY = `preconexa.chest.v1${TRADE ? `.${TRADE}` : ""}`, freshChest = () => (TRADE ? tradeChest(TRADE) : defaultChest());
const SNAP_KEY = "preconexa.snap.v1";
const CLIP_KEY = "preconexa.clip.v1";
const ASK_KEY = "preconexa.asklabel.v1";
const LABELS_KEY = "preconexa.labels.v1";
const ISLANDS_KEY = "preconexa.islands.v1";
const AUTOLOG_KEY = "preconexa.autocountlog.v1";
const empty = (): Takeoff => ({ layers: [{ id: "l1", name: "Layer 1", color: COLORS[0], visible: true }], measurements: [], feetPerUnit: {} });

const store = {
  get<T>(k: string): T | null { try { const s = localStorage.getItem(k); return s ? (JSON.parse(s) as T) : null; } catch { return null; } },
  set(k: string, v: unknown): boolean { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; /* storage full or blocked */ } },
};
const download = (name: string, text: string) => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text])); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
const downloadBlob = (name: string, b: Blob) => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(b); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
};
const MARKS = ["underline", "strike", "squiggly", "hltext"];
const bboxOfPts = (pts: Pt[]) => {
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y), x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
};
const inPoly = (p: Pt, pts: Pt[]) => {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    if ((pts[i].y > p.y) !== (pts[j].y > p.y) && p.x < ((pts[j].x - pts[i].x) * (p.y - pts[i].y)) / (pts[j].y - pts[i].y) + pts[i].x) c = !c;
  }
  return c;
};
const HINT: Record<string, string> = {
  select: "Click a markup to select it, drag to move, drag a handle to reshape. Right-click for options.", pan: "Drag to pan.",
  calibrate: "Click two ends of a known dimension.", capture: "Drag a box around a symbol on the print.",
  overlayalign: "Click a feature on the current sheet, then the same feature on the red old sheet.",
  eraser: "Drag across markups to erase them. Locked markups are skipped. Undo brings them back.",
};
const hintFor = (tool: string) => HINT[tool] ?? TOOL_BY_ID[tool]?.hint ?? "";
const presetFits = (p: ToolPreset, d: ToolDef) => p.kind === d.kind && (!p.shape || p.shape === d.shape);
const tkey = (t: ToolDef) => `${keyLabel(t.key)}${t.alias ? `${t.key ? " or " : ""}${t.alias}` : ""}`;

/** A price box that saves when you leave it (so undo isn't one step per keystroke). */
function CostInput({ value, onCommit }: { value: number | undefined; onCommit: (v: number | null) => void }) {
  const [s, setS] = useState(value == null ? "" : String(value));
  useEffect(() => setS(value == null ? "" : String(value)), [value]);
  return <input style={{ width: 62 }} inputMode="decimal" placeholder="$" value={s} onChange={(e) => setS(e.target.value)}
    onBlur={() => { const n = Number(s); onCommit(s.trim() === "" || !isFinite(n) || n < 0 ? null : n); }} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />;
}

type OverlayColor = "red" | "blue" | "green" | "orange" | "purple" | "orig";
export const OVERLAY_RGB: Record<Exclude<OverlayColor, "orig">, [number, number, number]> = { red: [225, 29, 72], blue: [37, 99, 235], green: [22, 163, 74], orange: [234, 120, 8], purple: [124, 58, 237] };
/** A second sheet drawn over the current one (Bluebeam's Overlay Pages): its color, how strong, how it blends, and where it sits. */
type Overlay = { doc: pdfjs.PDFDocumentProxy; name: string; off: number; op: number; dx: number; dy: number; sc: number; color: OverlayColor; base: OverlayColor; blend: "multiply" | "normal"; vis: boolean };
/** A print open in a tab: its document, takeoff history, and where you were on it. */
type TabSnap = { key: string; name: string; size: number; doc: pdfjs.PDFDocumentProxy; bytes: Uint8Array | null; hist: History<Takeoff>; activeLayer: string; titleBlock: TitleBlock | null; jobLink: JobLink | null; page: number; zoom: number; hideNative: boolean; annotsImported: boolean };
const isPdfFile = (f: File) => f.type === "application/pdf" || /\.pdf$/i.test(f.name);
const isImageFile = (f: File) => /^image\/(png|jpe?g|webp|gif|bmp)$/.test(f.type) || /\.(png|jpe?g|webp|gif|bmp)$/i.test(f.name);

export function App() {
  const [doc, setDoc] = useState<pdfjs.PDFDocumentProxy | null>(null);
  const [fileKey, setFileKey] = useState("");
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [pageSize, setPageSize] = useState({ w: 612, h: 792 });
  const [wheel, setWheelRaw] = useState<WheelPrefs>(() => wheelPrefs(store.get("preconexa.wheel.v1"))), wheelMode = wheel.mode;
  const setWheel = (v: Partial<WheelPrefs>) => setWheelRaw((o) => { const n = { ...o, ...v }; store.set("preconexa.wheel.v1", n); return n; });
  const [tool, setTool] = useState<Tool>("select");
  const [preset, setPreset] = useState<ToolPreset | null>(null);
  const [draft, setDraft] = useState<Pt[]>([]);
  const [cursor, setCursor] = useState<Pt | null>(null);
  const [hist, setHist] = useState<History<Takeoff>>(() => newHistory(empty()));
  const [activeLayer, setActiveLayer] = useState("l1");
  const [selIds, setSelIds] = useState<string[]>([]);
  const [chest, setChestState] = useState<ToolChest>(() => { const saved = store.get<ToolChest>(CHEST_KEY); const c = saved ? (TRADE ? saved : upgradeChest(saved)) : freshChest(); if (saved) store.set(CHEST_KEY, c); return c; });
  // "simple" shows the steps of a job with every button named; "full" is every tool at once, Bluebeam style
  const [ui, setUiState] = useState<"simple" | "full">(() => (store.get<string>("preconexa-takeoff:ui") === "full" ? "full" : "simple")), setUi = (v: "simple" | "full") => { setUiState(v); store.set("preconexa-takeoff:ui", v); }, simple = ui === "simple", [step, setStep] = useState("sheet");
  const [leftTab, setLeftTab] = useState<"pages" | "chest" | "layers" | "search" | "bookmarks" | null>(() => (window.innerWidth < 700 || store.get<string>("preconexa-takeoff:ui") !== "full" ? null : "pages"));
  const [rightTab, setRightTab] = useState<"props" | "qty" | "markups" | "keys" | "counts" | "spaces" | "compare" | "pipe" | "autotk" | "resi" | "comm" | "strut" | null>(() => (window.innerWidth < 700 || store.get<string>("preconexa-takeoff:ui") !== "full" ? null : "props")); // on a phone the side panels would cover the start screen
  const fileIn = useRef<HTMLInputElement>(null);
  const loadIn = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("");
  const [fileSize, setFileSize] = useState(0);
  const [titleBlock, setTitleBlock] = useState<TitleBlock | null>(null);
  const [jobLink, setJobLink] = useState<JobLink | null>(null);
  const [recent, setRecent] = useState<(SavedEntry & { pdf: boolean })[]>([]);
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));
  /** A saved takeoff waiting for its print to be opened (the print wasn't saved in this browser). */
  const pending = useRef<{ key: string; name: string; takeoff: Takeoff; job: JobLink | null } | null>(null);
  const [spaceDown, setSpaceDown] = useState(false);
  const [panning, setPanning] = useState(false);
  const [capRect, setCapRect] = useState<{ a: Pt; b: Pt } | null>(null);
  const [allPages, setAllPages] = useState(true);
  const savedSnap = useMemo(() => store.get<{ on: boolean; opts: SnapOpts }>(SNAP_KEY), []);
  const [markRot, setMarkRot] = useState<number | undefined>(undefined); // turn given to the next count symbol placed
  const [snapOn, setSnapOn] = useState<boolean>(savedSnap?.on ?? true);
  const [snapOpts, setSnapOpts] = useState<SnapOpts>({ ...DEFAULT_SNAP, ...(savedSnap?.opts ?? {}) });
  const [snapHit, setSnapHit] = useState<SnapHit | null>(null);
  const [geoVer, setGeoVer] = useState(0);
  const [ctx, setCtx] = useState<{ x: number; y: number; items: CtxItem[] } | null>(null);
  const [liveMods, setLiveMods] = useState<Record<string, Pt[]> | null>(null);
  const [marq, setMarq] = useState<{ a: Pt; b: Pt } | null>(null);
  const [erased, setErased] = useState<string[]>([]);
  const [stampId, setStampId] = useState("approved");
  const [stampDated, setStampDated] = useState(false);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<{ page: number; rects: Rect[] }[]>([]);
  const [hideNative, setHideNative] = useState(false);
  const [annotsImported, setAnnotsImported] = useState(false);
  const [dynIslands, setDynIslands] = useState<boolean>(() => store.get<boolean>(ISLANDS_KEY) ?? false);
  const [searched, setSearched] = useState("");
  const [dragId, setDragId] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const [scaleText, setScaleText] = useState("");
  const [detect, setDetect] = useState<{ page: number; cands: ScaleCandidate[]; nts: boolean; noText: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [askLabel, setAskLabel] = useState<boolean>(() => store.get<boolean>(ASK_KEY) ?? true);
  const [showLabels, setShowLabels] = useState<boolean>(() => store.get<boolean>(LABELS_KEY) ?? true);
  const [arrayOpen, setArrayOpen] = useState(false);
  const [palette, setPalette] = useState(false);
  const penRef = useRef<Pt[] | null>(null);
  const tRef = useRef<Takeoff | null>(null);
  const marqRef = useRef<{ a: Pt; b: Pt; add: boolean; moved: boolean } | null>(null);
  const eraseRef = useRef<Set<string> | null>(null);
  const clip = useRef<{ ms: Measurement[]; layers: Takeoff["layers"]; n: number } | null>(null);
  const pdfBytes = useRef<Uint8Array | null>(null);
  const boxCache = useRef(new Map<number, TBox[]>());
  const sideCache = useRef(new Map<number, TBox[]>()); // sideways text: names rooms with no label, and fixture tags on turned sheets
  const tiltCache = useRef(new Map<number, TBox[]>()); // text at a slant: fixture tags in a wing drawn at an angle
  const imgIn = useRef<HTMLInputElement>(null);
  const imgAt = useRef<Pt | null>(null);
  const imgDef = useRef<ToolDef | null>(null);
  const countLabel = useRef<string | null>(null);
  const [cmp, setCmp] = useState<Overlay | null>(null);
  const [tabs, setTabs] = useState<{ key: string; name: string; size: number }[]>([]);
  /** Everything about a print that is open in another tab (the active one lives in the state above). */
  const tabStore = useRef(new Map<string, TabSnap>());
  const [dropOn, setDropOn] = useState(false);
  const cmpCanvas = useRef<HTMLCanvasElement>(null);
  const cmpIn = useRef<HTMLInputElement>(null);
  const mergeIn = useRef<HTMLInputElement>(null);
  const [sortKey, setSortKey] = useState<SortKey>("page");
  const [sortDir, setSortDir] = useState<1 | -1>(1);
  const [groupBy, setGroupBy] = useState(false);
  type AutoM = { cx: number; cy: number; w: number; h: number; score: number; off?: boolean };
  const [auto, setAuto] = useState<{ ms: AutoM[]; thr: number; sample: string; rot: boolean } | null>(null);
  const autoRef = useRef<{ tpl: Img; s: number; box: Pt[]; pw: number; ph: number } | null>(null);
  const [showNums, setShowNums] = useState(true);

  const t = hist.present;
  tRef.current = t;
  /** What's on screen right now, kept fresh each render so a tab can be put away from inside an async open. */
  const live = useRef<TabSnap | null>(null);
  live.current = doc && fileKey ? { key: fileKey, name: fileName, size: fileSize, doc, bytes: pdfBytes.current, hist, activeLayer, titleBlock, jobLink, page, zoom, hideNative, annotsImported } : null;
  const selected = selIds.length ? selIds[selIds.length - 1] : null;
  /** Select one markup (and everything grouped with it), or clear. */
  const setSelected = (id: string | null) => {
    const cur = tRef.current, g = id ? cur?.measurements.find((m) => m.id === id)?.groupId : undefined;
    setSelIds(!id ? [] : g && cur ? cur.measurements.filter((m) => m.groupId === g).map((m) => m.id) : [id]);
  };
  const scroller = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const renderTask = useRef<pdfjs.RenderTask | null>(null);
  const anchor = useRef<View | null>(null);
  const needFit = useRef(false);
  const wheelAcc = useRef(0);
  const panStart = useRef<{ x: number; y: number; sl: number; st: number; moved: boolean } | null>(null);
  const loaded = useRef(false);
  const geoCache = useRef(new Map<number, SnapIndex>());
  const geoDoc = useRef<pdfjs.PDFDocumentProxy | null>(null);
  const drag = useRef<{ ids: string[]; idx: number | null; start: Pt; orig: Record<string, Pt[]>; moved: boolean; rot?: { v: number | undefined } } | null>(null);
  const liveRef = useRef<Record<string, Pt[]> | null>(null);
  const justDragged = useRef(0);
  const autoTried = useRef(new Set<string>());
  const [study, setStudy] = useState<"photo" | "arc" | null>(null), [sketchOpen, setSketchOpen] = useState(false), [cadOpen, setCadOpen] = useState(false);

  const apply = useCallback((fn: (x: Takeoff) => Takeoff) => setHist((h) => push(h, fn(h.present))), []);
  const setChest = (c: ToolChest) => { setChestState(c); store.set(CHEST_KEY, c); };

  // ---- document loading, persistence ----
  const openDoc = async (f: File) => {
    const buf = await f.arrayBuffer();
    const key = keyFor(f.name, f.size);
    void savePdf(key, new Uint8Array(buf.slice(0))).then((ok) => { if (ok) void askToKeep(); });
    let over: { takeoff: Takeoff; job: JobLink | null } | null = null;
    const pend = pending.current;
    if (pend) {
      pending.current = null;
      if (pend.key === key || confirm(`This isn't the print the saved takeoff was made on (${pend.name}). Put the saved takeoff on this print anyway?`)) over = { takeoff: pend.takeoff, job: pend.job };
    }
    await openBytes(f.name, f.size, buf, over);
  };
  /** Put the print on screen into its tab (and save its takeoff now) so another one can take its place. */
  const stashTab = () => {
    const c = live.current; if (!c) return;
    tabStore.current.set(c.key, c);
    store.set(c.key, c.hist.present);
    void saveTakeoff({ key: c.key, name: c.name, size: c.size, savedAt: new Date().toISOString(), items: itemCount(c.hist.present), titleBlock: c.titleBlock, job: c.jobLink, takeoff: c.hist.present });
  };
  const restoreTab = (sn: TabSnap) => {
    pdfBytes.current = sn.bytes; boxCache.current.clear(); sideCache.current.clear(); tiltCache.current.clear(); geoCache.current.clear();
    loaded.current = false; // putting a tab back isn't a change; the first save waits for a real edit
    setHits([]); setSearched(""); setDetect(null); setCmp(null); setDraft([]); setSelIds([]); needFit.current = false;
    setHist(sn.hist); setActiveLayer(sn.activeLayer); setTitleBlock(sn.titleBlock); setJobLink(sn.jobLink);
    setHideNative(sn.hideNative); setAnnotsImported(sn.annotsImported); setFileName(sn.name); setFileSize(sn.size); setFileKey(sn.key);
    setDoc(sn.doc); setPage(sn.page); setZoom(sn.zoom);
  };
  const switchTab = (key: string) => {
    if (key === fileKey) return;
    const sn = tabStore.current.get(key); if (!sn) return;
    stashTab(); restoreTab(sn);
  };
  const closeTab = (key: string) => {
    const list = tabs, i = list.findIndex((x) => x.key === key), rest = list.filter((x) => x.key !== key);
    setTabs(rest);
    if (key !== fileKey) { tabStore.current.delete(key); return; }
    store.set(fileKey, t);
    void saveTakeoff({ key: fileKey, name: fileName, size: fileSize, savedAt: new Date().toISOString(), items: itemCount(t), titleBlock, job: jobLink, takeoff: t });
    tabStore.current.delete(key);
    const next = rest[Math.min(Math.max(i, 0), rest.length - 1)], sn = next ? tabStore.current.get(next.key) : null;
    if (sn) { restoreTab(sn); return; }
    setDoc(null); setFileName(""); setFileKey(""); setTitleBlock(null); setJobLink(null); setCmp(null); setDraft([]); setSelIds([]);
  };
  /** Open a print from its bytes. `over` replaces whatever takeoff was saved for it (a reopen from Preconexa). Each print gets its own tab. */
  const openBytes = async (name: string, size: number, buf: ArrayBuffer, over: { takeoff: Takeoff; job: JobLink | null } | null = null) => {
    const key = keyFor(name, size);
    if (key === live.current?.key && !over) { say(`${name} is already open.`); return; }
    const known = tabStore.current.get(key);
    if (known && !over) { stashTab(); restoreTab(known); return; }
    stashTab();
    pdfBytes.current = new Uint8Array(buf.slice(0)); boxCache.current.clear(); sideCache.current.clear(); tiltCache.current.clear(); setHits([]); setSearched(""); setCmp(null);
    const d = await pdfjs.getDocument({ data: buf }).promise;
    const rec = await loadSaved(key);
    const saved = over?.takeoff ?? rec?.takeoff ?? store.get<Takeoff>(key);
    loaded.current = !!over; // a reopened takeoff is saved straight away; a plain open waits for the first change
    setHist(newHistory(saved ?? empty())); setActiveLayer((saved ?? empty()).layers[0]?.id ?? "l1");
    setTitleBlock(rec?.titleBlock ?? null); setJobLink(over ? over.job ?? rec?.job ?? null : rec?.job ?? null);
    geoCache.current.clear(); setDetect(null);
    setHideNative(false); setAnnotsImported(false); setFileName(name); setFileSize(size); setFileKey(key); setDoc(d); setPage(1); setDraft([]); setSelected(null); needFit.current = true;
    tabStore.current.set(key, { key, name, size, doc: d, bytes: pdfBytes.current, hist: newHistory(saved ?? empty()), activeLayer: (saved ?? empty()).layers[0]?.id ?? "l1", titleBlock: rec?.titleBlock ?? null, jobLink: over ? over.job ?? rec?.job ?? null : rec?.job ?? null, page: 1, zoom: 1, hideNative: false, annotsImported: false });
    setTabs((l) => (l.some((x) => x.key === key) ? l : [...l, { key, name, size }]));
  };
  /** Open PDFs (each in its own tab), photos or screenshots of prints (made into a one-page sheet), or a saved takeoff file. */
  const openFiles = async (files: File[]) => {
    let n = 0;
    for (const f of files) {
      try {
        if (isPdfFile(f)) { await openDoc(f); n++; }
        else if (isImageFile(f)) {
          const url = URL.createObjectURL(f);
          const im = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("bad image")); i.src = url; });
          URL.revokeObjectURL(url);
          const k = Math.min(1, 6000 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement("canvas");
          c.width = Math.max(1, Math.round(im.naturalWidth * k)); c.height = Math.max(1, Math.round(im.naturalHeight * k));
          const cx = c.getContext("2d")!; cx.fillStyle = "#fff"; cx.fillRect(0, 0, c.width, c.height); cx.drawImage(im, 0, 0, c.width, c.height);
          const blob = await new Promise<Blob | null>((res) => c.toBlob(res, "image/png"));
          if (!blob) throw new Error("no image");
          const bytes = await (await import("./lib/imagepdf")).pdfFromImage(new Uint8Array(await blob.arrayBuffer()), "png");
          const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
          const name = f.name.replace(/\.[^.]+$/, "") + ".pdf";
          void savePdf(keyFor(name, bytes.length), bytes.slice()).then((ok) => { if (ok) void askToKeep(); });
          await openBytes(name, bytes.length, ab); n++;
          say("Opened the picture as a one-page sheet. Calibrate the scale before measuring on it.");
        } else if (/\.json$/i.test(f.name)) { await loadTakeoff(f); }
        else say(`${f.name}: Takeoff opens PDFs and pictures (PNG, JPG, WEBP).`);
      } catch { say(`Couldn't open ${f.name}.`); }
    }
    if (n > 1) say(`Opened ${n} files, each in its own tab.`);
  };
  /** A sheet as a picture for the hand-drawing tool, with its real size: 200 dots per inch, less on very large sheets. */
  const pageForSketch = async (d: pdfjs.PDFDocumentProxy, n: number, name: string) => {
    const p = await d.getPage(n), b = p.getViewport({ scale: 1 }), z = Math.min(200 / 72, 4400 / Math.max(b.width, b.height)), vp = p.getViewport({ scale: z }), c = document.createElement("canvas"); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
    const cx = c.getContext("2d")!; cx.fillStyle = "#fff"; cx.fillRect(0, 0, c.width, c.height); await p.render({ canvasContext: cx, viewport: vp }).promise; return { name, canvas: c, paper: z * 72 };
  };
  /** Open a plan made from a hand drawing, with its scale already set. */
  const openSketchPlan = async (name: string, bytes: Uint8Array, feetPerPaperInch: number, rooms: Takeoff["resi"]) => {
    const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer; void savePdf(keyFor(name, bytes.length), bytes.slice()).then((ok) => { if (ok) void askToKeep(); });
    await openBytes(name, bytes.length, ab, { takeoff: { ...empty(), feetPerUnit: { 1: presetFeetPerUnit(feetPerPaperInch) }, resi: rooms }, job: null }); setSketchOpen(false); setCadOpen(false); say("Opened the plan with its scale set. Rooms, devices and circuits work on it like any print.");
  };
  /** Open something from the start screen's list: from this browser if the print is saved, otherwise ask for the PDF. */
  const openSaved = async (e: SavedEntry) => {
    const bytes = await loadPdf(e.key);
    if (bytes) { await openBytes(e.name, e.size, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer); return; }
    const rec = await loadSaved(e.key);
    if (!rec) { say("That takeoff is no longer saved in this browser."); void refreshRecent(); return; }
    pending.current = { key: e.key, name: e.name, takeoff: rec.takeoff, job: rec.job };
    say(`The print isn't saved in this browser. Choose ${e.name} and your takeoff opens on it.`);
    fileIn.current?.click();
  };
  const refreshRecent = async () => {
    const l = await listSaved();
    setRecent(await Promise.all(l.slice(0, 30).map(async (x) => ({ ...x, pdf: await hasPdf(x.key) }))));
  };
  const restoreIn = useRef<HTMLInputElement>(null);
  const backupAll = async (withPrints: boolean) => {
    const { bytes, count } = await exportEverything(withPrints);
    if (!count) { say("Nothing saved on this device yet."); return; }
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/zip" }));
    const a = document.createElement("a"); a.href = url; a.download = `takeoff-device-backup-${new Date().toISOString().slice(0, 10)}${withPrints ? "-with-prints" : ""}.zip`; a.click(); URL.revokeObjectURL(url);
    say(`Backed up ${count} takeoff${count === 1 ? "" : "s"}${withPrints ? " with their prints" : ""}. Keep the file somewhere safe.`);
  };
  const restoreFrom = async (f: File | undefined) => {
    if (!f) return;
    const n = await restoreEverything(new Uint8Array(await f.arrayBuffer()));
    say(n == null ? "That file is not a takeoff backup." : `Restored ${n} takeoff${n === 1 ? "" : "s"}.`); void refreshRecent();
  };
  useEffect(() => { if (!doc) void refreshRecent(); }, [doc]);
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener("online", on); window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);
  useEffect(() => {
    if (!fileKey) return;
    if (!loaded.current) { loaded.current = true; return; }
    const id = setTimeout(() => {
      const quick = store.set(fileKey, t);
      void saveTakeoff({ key: fileKey, name: fileName, size: fileSize, savedAt: new Date().toISOString(), items: itemCount(t), titleBlock, job: jobLink, takeoff: t }).then((ok) => {
        if (!ok && !quick) setMsg("This browser won't let the takeoff be saved, so it isn't auto-saved. Use File > Save takeoff (JSON) to keep your work.");
      });
    }, 400);
    return () => clearTimeout(id);
  }, [t, fileKey, titleBlock, jobLink]);

  // ---- the print's title block (job name, number, address), read once per print from the sheet text ----
  useEffect(() => {
    if (!doc || !isEmptyTitleBlock(titleBlock)) return;
    let dead = false;
    (async () => {
      let tb: TitleBlock | null = null;
      for (let pg = 1; pg <= Math.min(2, doc.numPages); pg++) {
        try {
          const p = await doc.getPage(pg), vp = p.getViewport({ scale: 1 }), tc = await p.getTextContent();
          const items = tc.items.filter((i) => "str" in i) as unknown as TextItem[];
          const r = readTitleBlock(textBoxes(joinLetters(items), vp.transform as number[]), { w: vp.width, h: vp.height });
          tb = tb ? mergeTitleBlocks(tb, r) : r;
          if (tb.project && tb.jobNumber && tb.address) break;
        } catch { /* no text layer */ }
      }
      if (!dead && tb && !isEmptyTitleBlock(tb)) { loaded.current = true; setTitleBlock(tb); }
    })();
    return () => { dead = true; };
  }, [doc]);

  // ---- inside Preconexa: say we're ready, and reopen a saved takeoff when Preconexa asks ----
  useEffect(() => {
    const po = parentOrigin(window, window, document.referrer);
    if (!po) return;
    const onMsg = (ev: MessageEvent) => {
      const r = acceptOpenMessage(ev, window.parent, po);
      if (!r) return;
      void (async () => {
        const key = r.file ? keyFor(r.file.name, r.file.size) : null;
        const bytes = key ? await loadPdf(key) : null;
        if (bytes && r.file) { await openBytes(r.file.name, r.file.size, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, { takeoff: r.takeoff, job: r.job }); say(`Reopened the takeoff${r.job ? ` saved to ${r.job.name}` : ""}.`); return; }
        pending.current = { key: key ?? "", name: r.file?.name ?? "the original print", takeoff: r.takeoff, job: r.job };
        setDoc(null);
        say(`To reopen this takeoff, choose ${r.file?.name ?? "the print it was made on"}. The print stays on this device.`);
      })();
    };
    window.addEventListener("message", onMsg);
    window.parent.postMessage({ type: READY_MESSAGE }, po);
    return () => window.removeEventListener("message", onMsg);
  }, []);

  useEffect(() => { store.set(SNAP_KEY, { on: snapOn, opts: snapOpts }); }, [snapOn, snapOpts]);
  useEffect(() => { store.set(ASK_KEY, askLabel); store.set(LABELS_KEY, showLabels); store.set(ISLANDS_KEY, dynIslands); }, [askLabel, showLabels, dynIslands]);
  useEffect(() => { if (!msg) return; const id = setTimeout(() => setMsg(""), 7000); return () => clearTimeout(id); }, [msg]);

  // ---- vector geometry for snapping (read from the PDF drawing instructions) ----
  useEffect(() => {
    if (!doc) return;
    if (geoDoc.current !== doc) { geoDoc.current = doc; geoCache.current.clear(); }
    if (geoCache.current.has(page)) return;
    let dead = false;
    (async () => {
      let idx: SnapIndex;
      try {
        const p = await doc.getPage(page);
        const list = await p.getOperatorList();
        const g = extractGeometry(list as unknown as OpList, pdfjs.OPS as unknown as OpsTable, p.getViewport({ scale: 1 }).transform as number[]);
        idx = new SnapIndex(g.segs, g.centers);
      } catch { idx = new SnapIndex([], []); }
      if (dead || geoDoc.current !== doc) return;
      geoCache.current.set(page, idx); setGeoVer((v) => v + 1);
    })();
    return () => { dead = true; };
  }, [doc, page]);

  // ---- page render ----
  useEffect(() => {
    if (!doc) return;
    let dead = false;
    (async () => {
      const p = await doc.getPage(page);
      const base = p.getViewport({ scale: 1 });
      if (dead) return;
      setPageSize({ w: base.width, h: base.height });
      if (needFit.current && scroller.current) { needFit.current = false; setZoom(fitWidthZoom(scroller.current.clientWidth, base.width)); }
    })();
    return () => { dead = true; };
  }, [doc, page]);
  useEffect(() => {
    if (!doc) return;
    let dead = false;
    (async () => {
      const p = await doc.getPage(page);
      const px = Math.min(zoom * (window.devicePixelRatio || 1), 8192 / Math.max(pageSize.w, pageSize.h));
      const vp = p.getViewport({ scale: px });
      const c = canvas.current; if (!c || dead) return;
      renderTask.current?.cancel();
      c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
      const ctx = c.getContext("2d"); if (!ctx) return;
      const task = p.render({ canvasContext: ctx, viewport: vp, annotationMode: hideNative ? pdfjs.AnnotationMode.DISABLE : pdfjs.AnnotationMode.ENABLE });
      renderTask.current = task;
      try { await task.promise; } catch { /* cancelled by a newer render */ }
    })();
    return () => { dead = true; };
  }, [doc, page, zoom, pageSize.w, pageSize.h, hideNative]);

  // ---- second sheet overlaid on this one (colored ink, Bluebeam-style) ----
  useEffect(() => {
    if (!cmp || !doc) return;
    let dead = false;
    (async () => {
      const n = Math.min(cmp.doc.numPages, Math.max(1, page + cmp.off)), p = await cmp.doc.getPage(n), base = p.getViewport({ scale: 1 });
      const px = Math.min(zoom * (window.devicePixelRatio || 1), 8192 / Math.max(base.width, base.height)), vp = p.getViewport({ scale: px });
      const tmp = document.createElement("canvas"); tmp.width = Math.floor(vp.width); tmp.height = Math.floor(vp.height);
      const cx = tmp.getContext("2d"); if (!cx) return;
      cx.fillStyle = "#fff"; cx.fillRect(0, 0, tmp.width, tmp.height);
      await p.render({ canvasContext: cx, viewport: vp }).promise;
      const c = cmpCanvas.current; if (!c || dead) return;
      const im = cx.getImageData(0, 0, tmp.width, tmp.height);
      tintInk(im.data, cmp.color === "orig" ? null : OVERLAY_RGB[cmp.color]);
      c.width = tmp.width; c.height = tmp.height; c.style.width = `${base.width * zoom}px`; c.style.height = `${base.height * zoom}px`;
      c.getContext("2d")?.putImageData(im, 0, 0);
    })().catch(() => { /* page missing in the old file */ });
    return () => { dead = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cmp?.doc, cmp?.off, cmp?.color, page, zoom, doc]);

  // keep the point under the cursor fixed while zooming
  useLayoutEffect(() => {
    const a = anchor.current, s = scroller.current;
    if (a && s && a.zoom === zoom) { s.scrollLeft = a.scrollLeft; s.scrollTop = a.scrollTop; anchor.current = null; }
  }, [zoom]);

  const pageCount = doc?.numPages ?? 0;
  const goPage = useCallback((n: number) => {
    if (!pageCount) return;
    const p = Math.min(pageCount, Math.max(1, n));
    if (p !== page) { setPage(p); setDraft([]); setSelected(null); if (scroller.current) { scroller.current.scrollTop = 0; } }
  }, [pageCount, page]);
  const zoomBy = (factor: number, cx?: number, cy?: number) => {
    const s = scroller.current; if (!s) return;
    const v = zoomAt({ zoom, scrollLeft: s.scrollLeft, scrollTop: s.scrollTop }, cx ?? s.clientWidth / 2, cy ?? s.clientHeight / 2, factor);
    anchor.current = v; setZoom(v.zoom);
  };

  // ---- measurements ----
  const fpu = t.feetPerUnit[page];
  const mine = useMemo(() => t.measurements.filter((m) => m.page === page), [t, page]);
  const layerOf = (id: string) => t.layers.find((l) => l.id === id);
  const colorOf = (m: Measurement) => m.color ?? layerOf(m.layerId)?.color ?? "#2563eb";

  const mIdx = useMemo(() => {
    const segs: Seg[] = [], centers: Pt[] = [];
    for (const m of mine) {
      if (m.id === dragId || !layerVisible(t, m.layerId)) continue;
      const sh = shapeOf(m);
      if (m.kind === "count" || TEXTLIKE.includes(sh)) { centers.push(m.pts[0]); continue; }
      if (MARKS.includes(sh) || sh === "link" || sh === "image" || sh === "whiteout") continue;
      const o = outline(sh, m.pts), n = o.pts.length;
      for (let i = 0; i + 1 < n; i++) segs.push([o.pts[i].x, o.pts[i].y, o.pts[i + 1].x, o.pts[i + 1].y]);
      if (o.closed && n > 2) segs.push([o.pts[n - 1].x, o.pts[n - 1].y, o.pts[0].x, o.pts[0].y]);
      if ((sh === "rect" || sh === "ellipse") && m.pts.length >= 2) centers.push({ x: (m.pts[0].x + m.pts[1].x) / 2, y: (m.pts[0].y + m.pts[1].y) / 2 });
      const k = circleOf(sh, m.pts); if (k) centers.push(k.c);
    }
    return new SnapIndex(segs, centers);
  }, [mine, t.layers, dragId]);

  const say = (s: string) => setMsg(s);
  const patchM = (id: string, patch: Partial<Measurement>) => apply((x) => ({ ...x, measurements: x.measurements.map((m) => (m.id === id ? { ...m, ...patch } : m)) }));
  const patchMany = (ids: string[], patch: Partial<Measurement>) => apply((x) => ({ ...x, measurements: x.measurements.map((m) => (ids.includes(m.id) && !m.locked ? { ...m, ...patch } : m)) }));
  const idsFor = (id: string | null) => (id && !selIds.includes(id) ? [id] : selIds);
  const toggleLock = (id: string | null) => {
    const ids = idsFor(id), ms = t.measurements.filter((y) => ids.includes(y.id)); if (!ms.length) return;
    const lock = ms.some((m) => !m.locked);
    apply((x) => ({ ...x, measurements: x.measurements.map((m) => (ids.includes(m.id) ? { ...m, locked: lock } : m)) }));
    say(lock ? "Locked. Locked markups can't be moved, edited or deleted until unlocked." : "Unlocked.");
  };
  /** Copies with fresh ids; groups are copied as new groups. */
  const cloneMs = (ms: Measurement[], dx: number, dy: number, pg?: number): Measurement[] => {
    const gm = new Map<string, string>();
    return ms.map((m) => {
      let g = m.groupId; if (g) { if (!gm.has(g)) gm.set(g, newId("g")); g = gm.get(g); }
      return { ...m, id: newId("m"), page: pg ?? m.page, pts: translate(m.pts, dx, dy), locked: false, groupId: g };
    });
  };
  const duplicate = (id: string | null) => {
    const ids = idsFor(id), ms = t.measurements.filter((y) => ids.includes(y.id)); if (!ms.length) return;
    const cp = cloneMs(ms, 12, 12);
    apply((x) => ({ ...x, measurements: [...x.measurements, ...cp] }));
    setSelIds(cp.map((m) => m.id));
  };
  const reorder = (id: string, front: boolean) => apply((x) => {
    const m = x.measurements.find((y) => y.id === id); if (!m) return x;
    const rest = x.measurements.filter((y) => y.id !== id);
    return { ...x, measurements: front ? [...rest, m] : [m, ...rest] };
  });
  const removeIds = (ids: string[]) => {
    const del = t.measurements.filter((m) => ids.includes(m.id) && !m.locked), skipped = ids.length - del.length;
    if (!del.length) { say("That markup is locked. Right-click it and choose Unlock first."); return; }
    const gone = new Set(del.map((m) => m.id));
    apply((x) => ({ ...x, measurements: x.measurements.filter((y) => !gone.has(y.id)) }));
    setSelIds([]); if (skipped) say(`${skipped} locked markup(s) were left in place.`);
  };
  const removeM = (m: Measurement) => removeIds(selIds.includes(m.id) ? selIds : [m.id]);

  // ---- page text (for text markups, search, links) ----
  const pageBoxes = async (pg: number): Promise<TBox[]> => {
    const c = boxCache.current.get(pg); if (c) return c;
    const p = await doc!.getPage(pg), tc = await p.getTextContent();
    const items = tc.items.filter((i) => "str" in i) as unknown as TextItem[];
    const vt = p.getViewport({ scale: 1 }).transform as number[];
    const b = textBoxes(joinLetters(items), vt);
    sideCache.current.set(pg, sideTextBoxes(items, vt)); tiltCache.current.set(pg, tiltedTextBoxes(items, vt));
    boxCache.current.set(pg, b); return b;
  };
  const commitTextMark = async (def: ToolDef, pts: Pt[]) => {
    const usePreset = preset && presetFits(preset, def) ? preset : null;
    let rects: Rect[] = [];
    try { rects = lineRects(boxesInRect(await pageBoxes(page), pts[0], pts[1])); } catch { /* no text layer */ }
    if (!rects.length) {
      say("No text under that box (a scanned sheet has none), so the box you drew is marked instead.");
      const b = bboxOfPts(pts); if (b.w < 1 || b.h < 1) return; rects = [b];
    }
    const gid = rects.length > 1 ? newId("g") : undefined, color = usePreset?.color ?? (def.shape === "hltext" ? "#facc15" : undefined);
    const add: Measurement[] = rects.map((r) => ({ id: newId("m"), layerId: activeLayer, kind: "markup", shape: def.shape, page, label: def.label, pts: [{ x: r.x, y: r.y }, { x: r.x + r.w, y: r.y + r.h }], color, groupId: gid }));
    apply((x) => ({ ...x, measurements: [...x.measurements, ...add] }));
  };
  const commitCover = async (pts: Pt[]) => {
    let boxes: TBox[] = [];
    try { boxes = boxesInRect(await pageBoxes(page), pts[0], pts[1]); } catch { /* no text layer */ }
    let r: Rect, prefill = "";
    if (boxes.length) {
      const x0 = Math.min(...boxes.map((b) => b.x)), y0 = Math.min(...boxes.map((b) => b.y)), x1 = Math.max(...boxes.map((b) => b.x + b.w)), y1 = Math.max(...boxes.map((b) => b.y + b.h));
      r = { x: x0 - 1, y: y0 - 1, w: x1 - x0 + 2, h: y1 - y0 + 2 };
      const sorted = [...boxes].sort((a, b) => a.y - b.y || a.x - b.x); let lastY = -1e9;
      for (const b of sorted) { prefill += (prefill ? (Math.abs(b.y - lastY) > b.h * 0.5 ? " " : "") : "") + b.str; lastY = b.y; }
      prefill = prefill.replace(/\s+/g, " ").trim();
    } else { r = bboxOfPts(pts); say("No printed text in that box, so the area is covered as drawn."); }
    if (r.w < 2 || r.h < 2) return;
    const a = prompt("Type the replacement text. Clear it to just cover what's there.", prefill);
    if (a === null) return;
    const txt = a.trim(), gid = txt ? newId("g") : undefined, fs = textSize(zoom);
    const add: Measurement[] = [{ id: newId("m"), layerId: activeLayer, kind: "markup", shape: "whiteout", page, label: "Cover", pts: [{ x: r.x, y: r.y }, { x: r.x + r.w, y: r.y + r.h }], groupId: gid }];
    if (txt) add.push({ id: newId("m"), layerId: activeLayer, kind: "markup", shape: "typewriter", page, label: "Replacement text", text: txt, color: "#000000", pts: [{ x: r.x - fs * 0.4, y: r.y + r.h * 0.82 - fs * 1.15 }], groupId: gid });
    apply((x) => ({ ...x, measurements: [...x.measurements, ...add] }));
    setSelIds(add.map((m) => m.id));
  };
  const makeUrlLinks = async () => {
    if (!doc) return;
    try {
      const u = findUrls(await pageBoxes(page));
      if (!u.length) { say("No web addresses found in this page's text."); return; }
      const add: Measurement[] = u.map(({ url, rect }) => ({ id: newId("m"), layerId: activeLayer, kind: "markup", shape: "link", page, label: "Link", text: url, pts: [{ x: rect.x, y: rect.y }, { x: rect.x + rect.w, y: rect.y + rect.h }] }));
      apply((x) => ({ ...x, measurements: [...x.measurements, ...add] })); say(`Made ${add.length} link(s) from printed web addresses. Double-click one to open it.`);
    } catch { say("Couldn't read this page's text."); }
  };
  const openLink = (m: Measurement) => {
    const r = parseLinkTarget(m.text ?? "");
    if (!r) { say("This link has no valid target. Select it and edit the text in Properties."); return; }
    if ("page" in r) { if (r.page < 1 || r.page > pageCount) say(`Page ${r.page} isn't in this file.`); else goPage(r.page); return; }
    const u = safeUrl(r.url); if (u) window.open(u, "_blank", "noopener,noreferrer");
  };

  const renderRaster = async (pg: number, bare = false): Promise<{ raster: Raster; s: number; canvas: HTMLCanvasElement; pw: number; ph: number }> => {
    const p = await doc!.getPage(pg), base = p.getViewport({ scale: 1 });
    const s = Math.min(3, 3200 / Math.max(base.width, base.height)), vp = p.getViewport({ scale: s });
    const c = document.createElement("canvas"); c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
    const cx = c.getContext("2d"); if (!cx) throw new Error("no canvas");
    cx.fillStyle = "#fff"; cx.fillRect(0, 0, c.width, c.height);
    // bare: the sheet's own drawing, without markups already on the PDF
    await p.render({ canvasContext: cx, viewport: vp, ...(bare ? { annotationMode: pdfjs.AnnotationMode.DISABLE } : {}) }).promise;
    const im = cx.getImageData(0, 0, c.width, c.height);
    return { raster: { w: im.width, h: im.height, data: im.data }, s, canvas: c, pw: base.width, ph: base.height };
  };
  const runAutoCount = async (pts: Pt[], rot: boolean) => {
    if (!doc) return;
    const bb = bboxOfPts(pts);
    if (bb.w < 3 || bb.h < 3) { say("That box is too small. Drag a tight box around one symbol."); return; }
    setBusy(true); say("Looking for matching symbols…"); await new Promise((r) => setTimeout(r, 40));
    try {
      const { raster, s, canvas, pw, ph } = await renderRaster(page);
      const box = { x: bb.x * s, y: bb.y * s, w: bb.w * s, h: bb.h * s }, tpl = templateFrom(raster, box);
      if (tpl.w < 6 || tpl.h < 6) { setBusy(false); say("That symbol is too small to match. Zoom the sheet and box it again, or use a bigger symbol."); return; }
      await new Promise((r) => setTimeout(r, 20));
      const ms = findMatchesTpl(raster, tpl, { threshold: 0.5, rotations: rot, maxMatches: 3000 });
      const k = Math.min(1, 96 / Math.max(box.w, box.h)), o = document.createElement("canvas");
      o.width = Math.max(1, Math.round(box.w * k)); o.height = Math.max(1, Math.round(box.h * k));
      o.getContext("2d")?.drawImage(canvas, box.x, box.y, box.w, box.h, 0, 0, o.width, o.height);
      autoRef.current = { tpl, s, box: pts, pw, ph };
      setAuto({ ms: ms.map((m) => ({ cx: (m.x + m.w / 2) / s, cy: (m.y + m.h / 2) / s, w: m.w / s, h: m.h / s, score: m.score })), thr: 0.7, sample: o.toDataURL("image/png"), rot });
      say(ms.length ? "Review the matches below, adjust sensitivity, click a box to include or exclude it, then count." : "No other copies found. Try a tighter box around one symbol, or turn on rotated copies.");
    } catch { say("Couldn't read this page to search it."); }
    setBusy(false);
  };
  const autoLogSummary = () => {
    const log = store.get<AutoCountEntry[]>(AUTOLOG_KEY) ?? [];
    if (!log.length) { say("No auto count runs logged yet. Each time you press Count these, the run is logged on this device."); return; }
    const sm = summarizeAutoLog(log), pc = (v: number | null) => (v == null ? "n/a" : `${Math.round(v * 100)}%`);
    say(`Auto count beta: ${sm.runs} run(s), precision ${pc(sm.precision)}, recall ${pc(sm.recall)}${sm.suggestedThreshold != null ? `, best sensitivity on your log ${sm.suggestedThreshold.toFixed(2)}` : " (needs 3+ runs for a sensitivity suggestion)"}.`);
  };
  const acceptAuto = async (allPages: boolean) => {
    if (!auto || !autoRef.current) return;
    const label = prompt("What are these? (e.g. duplex receptacle, 2x4 troffer)", countLabel.current ?? "");
    if (label === null) return;
    const missedAns = prompt("Beta feedback (numbers only, nothing from the drawing is saved): how many copies did it MISS that you had to count by hand? Leave blank if unsure.", "");
    try {
      const log = store.get<AutoCountEntry[]>(AUTOLOG_KEY) ?? [];
      const entry = buildEntry({ label, scope: allPages ? "all" : "page", threshold: auto.thr, rotations: auto.rot, matches: auto.ms, missed: missedAns && missedAns.trim() !== "" ? Number(missedAns) : null });
      store.set(AUTOLOG_KEY, [...log, entry].slice(-500));
    } catch { /* logging must never block counting */ }
    const name = label.trim() || "Counted item", ref = autoRef.current, size = Math.max(8, Math.min(60, Math.max(...auto.ms.map((m) => Math.max(m.w, m.h)).concat(8)) * 1.3));
    const mk = (pg: number, centers: Pt[]): Measurement[] => centers.map((c) => ({ id: newId("m"), layerId: activeLayer, kind: "count" as const, shape: "point" as const, page: pg, label: name, pts: [c], color: "#16a34a", lineWidth: 2, symbol: { shape: "ring" as const, size } }));
    const order = (a: Pt, b: Pt) => a.y - b.y || a.x - b.x;
    const here = auto.ms.filter((m) => m.score >= auto.thr && !m.off).map((m) => ({ x: m.cx, y: m.cy })).sort(order);
    const add: Measurement[] = mk(page, here);
    let note = `Counted ${here.length} on page ${page}.`;
    if (allPages) {
      setBusy(true); let skipped = 0;
      for (let pg = 1; pg <= pageCount; pg++) {
        if (pg === page) continue;
        say(`Searching page ${pg} of ${pageCount}…`); await new Promise((r) => setTimeout(r, 20));
        try {
          const r = await renderRaster(pg);
          if (Math.abs(r.pw - ref.pw) > 2 || Math.abs(r.ph - ref.ph) > 2) { skipped++; continue; }
          const ms = findMatchesTpl(r.raster, ref.tpl, { threshold: auto.thr, rotations: auto.rot, maxMatches: 3000 });
          if (ms.length) add.push(...mk(pg, ms.map((m) => ({ x: (m.x + m.w / 2) / r.s, y: (m.y + m.h / 2) / r.s })).sort(order)));
        } catch { skipped++; }
      }
      setBusy(false);
      note = `Counted ${add.length} on ${new Set(add.map((m) => m.page)).size} page(s).` + (skipped ? ` ${skipped} page(s) skipped (different sheet size or unreadable).` : "");
    }
    if (add.length) apply((x) => ({ ...x, measurements: [...x.measurements, ...add] }));
    countLabel.current = name; setAuto(null); autoRef.current = null; setTool("select"); say(note + " Undo (Ctrl+Z) removes the count. Check the marks against the sheet.");
  };

  const commit = (def: ToolDef, pts0: Pt[], rawAt?: Pt) => {
    if (!pts0.length) return;
    let pts = pts0;
    if (def.ask === "auto") { setDraft([]); void runAutoCount(pts0, true); return; }
    if (MARKS.includes(def.shape)) { setDraft([]); void commitTextMark(def, pts0); return; }
    if (def.ask === "legend") {
      const id = newId("m"); setDraft([]);
      apply((x) => ({ ...x, measurements: [...x.measurements, { id, layerId: activeLayer, kind: "markup", shape: "legend", page, label: "Legend", pts: [pts[0]] }] }));
      setSelected(id); setTool("select"); say("Legend placed. It updates as you count."); return;
    }
    if (def.ask === "snap") {
      setDraft([]); const bb = bboxOfPts(pts), c = canvas.current;
      if (!c || bb.w < 4 || bb.h < 4) return;
      const k = c.width / pageSize.w, sc = Math.min(1, 1400 / Math.max(bb.w * k, bb.h * k)), o = document.createElement("canvas");
      o.width = Math.max(1, Math.round(bb.w * k * sc)); o.height = Math.max(1, Math.round(bb.h * k * sc));
      o.getContext("2d")?.drawImage(c, bb.x * k, bb.y * k, bb.w * k, bb.h * k, 0, 0, o.width, o.height);
      const m: Measurement = { id: newId("m"), layerId: activeLayer, kind: "markup", shape: "image", page, label: "Snapshot", pts: [{ x: bb.x, y: bb.y }, { x: bb.x + bb.w, y: bb.y + bb.h }], image: o.toDataURL("image/jpeg", 0.85) };
      clip.current = { ms: [m], layers: t.layers, n: 0 }; store.set(CLIP_KEY, clip.current);
      say("Snapshot copied. Go to any page and press Ctrl+V (or right-click > Paste here) to place it."); setTool("select"); return;
    }
    if (def.ask === "cover") { setDraft([]); void commitCover(pts0); return; }
    if (def.ask === "image") { imgAt.current = pts[0]; imgDef.current = def; setDraft([]); imgIn.current?.click(); return; }
    const usePreset = preset && presetFits(preset, def) ? preset : null;
    let label = def.label, text = usePreset?.text, depth = usePreset?.depth, parentLayer: string | undefined, color = usePreset?.color;
    const extra: Partial<Measurement> = {};
    if (usePreset) label = usePreset.label;
    else if (def.kind === "cutout") label = "Cutout";
    else if (def.kind === "count" && countLabel.current !== null) label = countLabel.current;
    else if (def.ask === "space") label = "Space";
    else if (def.kind !== "markup" && askLabel) {
      const a = prompt(def.kind === "count" ? "What are you counting? (e.g. duplex receptacle, 2x4 troffer). Every click after this counts the same thing. Esc stops." : `Label for this ${def.label.toLowerCase()} (e.g. 2x4 troffer, 3/4 EMT, Slab)`);
      if (a === null) { setDraft([]); return; }
      label = a.trim() || def.label;
    }
    if (def.kind === "count" && !usePreset) countLabel.current = label;
    if (def.ask === "text" && text === undefined) {
      const a = prompt(def.id === "note" ? "Note text" : "Text");
      if (a === null) { setDraft([]); return; }
      text = a;
    }
    if (def.ask === "depth" && depth == null) {
      const a = prompt("How deep is it? (e.g. 4 in, 6\", 0.5'. A plain number means feet.)");
      const ft = a === null ? null : parseDistance(a);
      if (ft == null || ft <= 0) { if (a !== null) alert(`Couldn't read "${a}" as a depth. Try 4 in or 0.5'.`); setDraft([]); return; }
      depth = ft;
    }
    if (def.ask === "space") {
      const a = prompt("Name this room or zone (e.g. Kitchen, Zone 2)"); if (a === null) { setDraft([]); return; }
      label = a.trim() || "Space"; extra.isSpace = true;
    }
    if (def.ask === "stamp") {
      const d = STAMPS.find((x) => x.id === stampId);
      let tx: string;
      if (stampId === CUSTOM_STAMP || !d) {
        const a = prompt("Stamp text"); if (a === null || !a.trim()) { setDraft([]); return; }
        tx = a.trim(); color = color ?? "#2563eb";
      } else { tx = stampText(d); color = color ?? d.color; }
      if (stampDated && !d?.date) tx = stampWithDate(tx);
      text = tx; label = "Stamp";
    }
    if (def.ask === "link") {
      const a = prompt("Where should this link go?\nType a page number (like 5) or a web address (like www.example.com)");
      if (a === null) { setDraft([]); return; }
      const r = parseLinkTarget(a);
      if (!r) { alert(`Couldn't read "${a}". Type a page number like 5, or an address that starts with http:// or www.`); setDraft([]); return; }
      text = "page" in r ? `page ${r.page}` : r.url; label = "Link";
    }
    if (def.ask === "dims") {
      const fp = t.feetPerUnit[page];
      if (!fp) { say("Set this page's scale first (Measurements panel), then sketch to scale."); setDraft([]); return; }
      const a = prompt("Size, width x height (e.g. 10' x 12', or 3 m x 4 m)");
      if (a === null) { setDraft([]); return; }
      const parts = a.split(/\s*(?:x|×|\*|\bby\b)\s*/i), w = parts.length === 2 ? parseDistance(parts[0]) : null, h = parts.length === 2 ? parseDistance(parts[1]) : null;
      if (w == null || h == null || w <= 0 || h <= 0) { alert(`Couldn't read "${a}". Try 10' x 12'.`); setDraft([]); return; }
      pts = [pts[0], { x: pts[0].x + w / fp, y: pts[0].y + h / fp }];
    }
    if (def.ask === "scale") {
      const a = prompt("What scale is drawn inside this box? (e.g. 1/4\" = 1'-0\", 1\" = 20', 1:48)");
      if (a === null) { setDraft([]); return; }
      const k = parseScaleText(a);
      if (k == null) { alert(`Couldn't read "${a}". Try 1/4" = 1'-0" or 1:48.`); setDraft([]); return; }
      extra.vpScale = presetFeetPerUnit(k); text = canonicalScale(k); label = "Viewport scale";
    }
    if (def.kind === "cutout") {
      const c = centroid(outline(def.shape, pts).pts);
      const par = [...mine].reverse().find((m) => (m.kind === "area" || m.kind === "volume") && layerVisible(t, m.layerId) && (() => { const o = outline(shapeOf(m), m.pts); return o.closed && inPoly(c, o.pts); })());
      if (par) { label = par.label; parentLayer = par.layerId; } else say("There's no area under that cutout, so it will subtract on its own. Draw the area first, then the cutout inside it.");
    }
    if (def.kind === "count" && usePreset?.symbol?.std) { const w = rawAt ? wallSpot(usePreset.symbol.std, usePreset.symbol.size, rawAt) : null; if (w) pts = [w.at]; const rot = w ? w.rot : markRot; if (rot) extra.rot = rot; }
    const lineWidth = usePreset?.lineWidth, symbol = usePreset?.symbol, layerName = usePreset?.layerName;
    apply((x) => {
      let tk = x, layerId = parentLayer ?? activeLayer;
      if (layerName && !parentLayer) { const r = ensureLayer(x, layerName, color ?? COLORS[x.layers.length % COLORS.length]); tk = r.takeoff; layerId = r.layerId; }
      return { ...tk, measurements: [...tk.measurements, { id: newId("m"), layerId, kind: def.kind, shape: def.shape, page, label, pts, color, lineWidth, symbol, text, depth, ...extra }] };
    });
    setDraft([]);
  };
  const placeImage = async (f: File) => {
    const at = imgAt.current; imgAt.current = null; if (!at) return;
    try {
      const url = URL.createObjectURL(f);
      const im = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("bad image")); i.src = url; });
      URL.revokeObjectURL(url);
      const k = Math.min(1, 1200 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(im.naturalWidth * k)); c.height = Math.max(1, Math.round(im.naturalHeight * k));
      c.getContext("2d")!.drawImage(im, 0, 0, c.width, c.height);
      const data = c.toDataURL(f.type === "image/png" && f.size < 600_000 ? "image/png" : "image/jpeg", 0.85);
      const w = Math.min(200, pageSize.w * 0.5), h = (w * c.height) / c.width;
      const px = Math.max(0, Math.min(at.x, pageSize.w - w)), py = Math.max(0, Math.min(at.y, pageSize.h - h)), id = newId("m");
      apply((x) => ({ ...x, measurements: [...x.measurements, { id, layerId: activeLayer, kind: "markup", shape: "image", page, label: "Image", pts: [{ x: px, y: py }, { x: px + w, y: py + h }], image: data }] }));
      setSelected(id); setTool("select");
    } catch { say("Couldn't read that image. Use a PNG or JPG."); }
  };
  const finish = () => {
    const def = TOOL_BY_ID[tool];
    if (!def || def.mode !== "poly") { if (tool === "calibrate") setDraft([]); return; }
    const pts = draft.filter((p, i) => i === 0 || dist(p, draft[i - 1]) > 0.5);
    if (pts.length >= (isClosed(def.shape) ? 3 : 2)) commit(def, pts);
  };
  /** Pointer position in page units, snapped to drawing geometry and markups unless Shift (angle lock) or snap is off. */
  const resolve = (e: { clientX: number; clientY: number; shiftKey: boolean }, noSnap = false): { p: Pt; hit: SnapHit | null } => {
    const r = svg.current!.getBoundingClientRect();
    const p = { x: (e.clientX - r.left) / zoom, y: (e.clientY - r.top) / zoom };
    if (e.shiftKey && draft.length) return { p: constrainAngle(draft[draft.length - 1], p), hit: null };
    if (!snapOn || noSnap) return { p, hit: null };
    const rad = 10 / zoom, hits: SnapHit[] = [];
    const g = geoCache.current.get(page)?.query(p, rad, snapOpts); if (g) hits.push(g);
    const m = mIdx.query(p, rad, snapOpts); if (m) hits.push(m);
    if (draft.length > 2) { const d = dist(p, draft[0]); if (d <= rad) hits.push({ pt: draft[0], kind: "end", score: d - rad }); }
    if (!hits.length) return { p, hit: null };
    const best = hits.reduce((a, b) => (b.score < a.score ? b : a));
    return { p: best.pt, hit: best };
  };

  // ---- count symbols: turn with [ and ], and land on walls when Snap is on ----
  const wallSpot = (std: string | undefined, size: number, raw: Pt) => {
    const segs = geoCache.current.get(page)?.segs; if (!snapOn || !segs?.length || !mountsOnWall(std)) return null;
    return wallPlace(raw, segs, fpu ? 3 / fpu : 40, Math.max(14 / zoom, size), size * 0.42 * 1.7);
  };
  const turnMarks = (by: number): boolean => {
    if (tool === "count" && preset?.symbol) { setMarkRot((v) => turn(v, by)); return true; }
    const ids = new Set(t.measurements.filter((m) => selIds.includes(m.id) && m.kind === "count" && m.symbol?.std && !m.locked).map((m) => m.id)); if (!ids.size) return false;
    apply((x) => ({ ...x, measurements: x.measurements.map((m) => (ids.has(m.id) ? { ...m, rot: turn(m.rot, by) } : m)) })); return true;
  };

  // ---- hit testing, dragging, right-click ----
  const bboxOf = (m: Measurement) => {
    const sh = shapeOf(m);
    if (m.kind === "count") { const r = (m.symbol?.size ?? 12) / 2; return { x: m.pts[0].x - r, y: m.pts[0].y - r, w: 2 * r, h: 2 * r }; }
    if (sh === "note") return { x: m.pts[0].x, y: m.pts[0].y, w: 16 / zoom, h: 16 / zoom };
    if (sh === "legend") { const z = legendSize(legendRows(t), 11); return { x: m.pts[0].x, y: m.pts[0].y, w: z.w, h: z.h }; }
    if (TEXTLIKE.includes(sh)) return textBoxOf(sh, m.text ?? "", m.pts[0], textSize(zoom));
    const o = outline(sh, m.pts); return bboxOfPts(o.pts.length ? o.pts : m.pts);
  };
  const hitTest = (p: Pt): { m: Measurement; vertex: number | null; onEdge: boolean } | null => {
    const tol = 8 / zoom;
    for (let i = mine.length - 1; i >= 0; i--) {
      const m = mine[i]; if (!layerVisible(t, m.layerId)) continue;
      const pts = m.pts, sh = shapeOf(m);
      if (m.kind === "count") { if (dist(p, pts[0]) <= Math.max(tol, (m.symbol?.size ?? 12) / 2)) return { m, vertex: null, onEdge: false }; continue; }
      const inBox = (b: { x: number; y: number; w: number; h: number }) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
      if (TEXTLIKE.includes(sh)) { if (inBox(bboxOf(m))) return { m, vertex: null, onEdge: false }; continue; }
      if (sh === "callout" && pts.length > 1 && inBox(textBox(m.text ?? "", pts[1], textSize(zoom)))) return { m, vertex: null, onEdge: false };
      const vi = pts.findIndex((q) => dist(p, q) <= tol); if (vi >= 0 && !MARKS.includes(sh)) return { m, vertex: vi, onEdge: false };
      const o = outline(sh, pts), n = o.pts.length; let edge = Infinity;
      for (let k = 0; k + 1 < n + (o.closed ? 1 : 0); k++) edge = Math.min(edge, nearestOnSegment(p, o.pts[k], o.pts[(k + 1) % n]).d);
      if (edge <= tol) return { m, vertex: null, onEdge: true };
      const filled = m.kind === "area" || m.kind === "volume" || m.kind === "cutout" || ["highlight", "link", "image", "hltext", "underline", "strike", "squiggly", "whiteout"].includes(sh);
      if (filled && o.closed && inPoly(p, o.pts)) return { m, vertex: null, onEdge: false };
    }
    return null;
  };
  const groupOf = (m: Measurement) => (m.groupId ? t.measurements.filter((y) => y.groupId === m.groupId).map((y) => y.id) : [m.id]);
  const startDrag = (e: React.PointerEvent, m: Measurement, idx: number | null) => {
    if (e.button !== 0 || tool !== "select" || spaceDown) return;
    e.stopPropagation();
    if (idx == null && (e.shiftKey || e.ctrlKey || e.metaKey)) {
      const g = groupOf(m);
      setSelIds(selIds.includes(m.id) ? selIds.filter((i) => !g.includes(i)) : [...selIds.filter((i) => !g.includes(i)), ...g]);
      return;
    }
    if (window.innerWidth >= 700) setRightTab((r) => r ?? "props"); // on a phone the panel would cover the sheet: Details or the menu opens it
    let ids = selIds;
    if (idx != null) { if (selIds.length !== 1 || selIds[0] !== m.id) { ids = [m.id]; setSelIds(ids); } }
    else if (!selIds.includes(m.id)) { ids = groupOf(m); setSelIds(ids); }
    const movers = idx == null ? t.measurements.filter((y) => ids.includes(y.id) && !y.locked) : m.locked ? [] : [m];
    if (!movers.length) return;
    drag.current = { ids: movers.map((y) => y.id), idx, start: resolve(e, true).p, orig: Object.fromEntries(movers.map((y) => [y.id, y.pts])), moved: false }; liveRef.current = null;
    setDragId(idx == null ? null : m.id);
  };
  const dragMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = drag.current; if (!d) return;
    const raw = resolve(e, true).p;
    if (!d.moved) { if (Math.hypot(raw.x - d.start.x, raw.y - d.start.y) * zoom < 3) return; d.moved = true; svg.current?.setPointerCapture(e.pointerId); }
    const mods: Record<string, Pt[]> = {};
    if (d.idx != null) { const r = resolve(e), id = d.ids[0]; setSnapHit(r.hit); mods[id] = d.orig[id].map((q, i) => (i === d.idx ? r.p : q)); }
    else { const one = d.ids.length === 1 ? t.measurements.find((m) => m.id === d.ids[0]) : undefined, w = one?.kind === "count" && one.symbol ? wallSpot(one.symbol.std, one.symbol.size, raw) : null; d.rot = w ? { v: w.rot } : undefined; if (w) mods[d.ids[0]] = [w.at]; else for (const id of d.ids) mods[id] = translate(d.orig[id], raw.x - d.start.x, raw.y - d.start.y); }
    liveRef.current = mods; setLiveMods(mods);
  };
  const dragEnd = () => {
    const d = drag.current, mods = liveRef.current;
    drag.current = null; liveRef.current = null; setDragId(null); setSnapHit(null);
    if (d?.moved && mods) { justDragged.current = performance.now(); apply((x) => ({ ...x, measurements: x.measurements.map((m) => (mods[m.id] ? { ...m, pts: mods[m.id], ...(d.rot ? { rot: d.rot.v } : {}) } : m)) })); }
    setLiveMods(null);
  };
  const dragCancel = () => { drag.current = null; liveRef.current = null; setDragId(null); setLiveMods(null); setSnapHit(null); };

  const endMarq = () => {
    const q = marqRef.current; marqRef.current = null; setMarq(null);
    if (!q || !q.moved) return;
    justDragged.current = performance.now();
    const x0 = Math.min(q.a.x, q.b.x), x1 = Math.max(q.a.x, q.b.x), y0 = Math.min(q.a.y, q.b.y), y1 = Math.max(q.a.y, q.b.y);
    const found = mine.filter((m) => { if (!layerVisible(t, m.layerId)) return false; const b = bboxOf(m); return b.x <= x1 && b.x + b.w >= x0 && b.y <= y1 && b.y + b.h >= y0; });
    const ids = new Set<string>(q.add ? selIds : []);
    for (const m of found) for (const g of groupOf(m)) ids.add(g);
    setSelIds([...ids]);
  };
  const eraseAt = (p: Pt) => {
    const set = eraseRef.current; if (!set) return;
    const h = hitTest(p);
    if (h && !h.m.locked && !set.has(h.m.id)) { set.add(h.m.id); setErased([...set]); }
  };
  const endErase = () => {
    const set = eraseRef.current; eraseRef.current = null; setErased([]);
    if (set && set.size) { apply((x) => ({ ...x, measurements: x.measurements.filter((m) => !set.has(m.id)) })); say(`Erased ${set.size} markup(s). Undo (Ctrl+Z) brings them back.`); }
  };

  // ---- copy, paste, group ----
  const copySel = (): boolean => {
    const ms = t.measurements.filter((m) => selIds.includes(m.id)); if (!ms.length) { say("Select something first."); return false; }
    clip.current = { ms, layers: t.layers, n: 0 }; store.set(CLIP_KEY, clip.current);
    say(`Copied ${ms.length} markup(s). Paste with Ctrl+V, on this page or another.`); return true;
  };
  const pasteAt = (at?: Pt) => {
    const c = clip.current ?? store.get<{ ms: Measurement[]; layers: Takeoff["layers"]; n: number }>(CLIP_KEY);
    if (!c || !c.ms.length) { say("Nothing to paste. Select markups and press Ctrl+C first."); return; }
    clip.current = c; c.n += 1;
    const bb = bboxOfPts(c.ms.flatMap((m) => m.pts));
    const dx = at ? at.x - bb.x : c.ms[0].page === page ? 12 * c.n : 0, dy = at ? at.y - bb.y : c.ms[0].page === page ? 12 * c.n : 0;
    const cp = cloneMs(c.ms, dx, dy, page);
    let tk = t;
    for (const m of cp) {
      if (tk.layers.some((l) => l.id === m.layerId)) continue;
      const L = c.layers.find((l) => l.id === m.layerId);
      if (L) { const r = ensureLayer(tk, L.name, L.color); tk = r.takeoff; m.layerId = r.layerId; } else m.layerId = activeLayer;
    }
    apply(() => ({ ...tk, measurements: [...tk.measurements, ...cp] }));
    setSelIds(cp.map((m) => m.id)); setTool("select");
  };
  const groupSel = () => {
    if (selIds.length < 2) { say("Select two or more markups, then group them."); return; }
    const g = newId("g"); apply((x) => ({ ...x, measurements: x.measurements.map((m) => (selIds.includes(m.id) ? { ...m, groupId: g } : m)) }));
    say("Grouped. They now select, move and copy together. Ctrl+Shift+G ungroups.");
  };
  const ungroupSel = () => { apply((x) => ({ ...x, measurements: x.measurements.map((m) => (selIds.includes(m.id) ? { ...m, groupId: undefined } : m)) })); say("Ungrouped."); };

  const openCtx = (e: React.MouseEvent<SVGSVGElement>) => {
    e.preventDefault();
    if (!doc || panStart.current?.moved) return;
    const at = { x: e.clientX, y: e.clientY };
    const p = resolve(e, true).p, dev = draft.length ? null : comm.menuAt(p) ?? resi.menuAt(p);
    // a device, in a house or commercial layout: add more, carry on its circuit, or delete it right there
    if (dev || resi.doing || comm.doing || resi.active || comm.active) { const stop = resi.doing || comm.doing || resi.active || comm.active ? [{ label: "Done", shortcut: "Esc", onClick: () => { resi.cancel(); comm.cancel(); } } as CtxItem] : []; setCtx({ ...at, items: [...(dev ?? []), ...(dev && stop.length ? [{ sep: true, label: "" } as CtxItem] : []), ...stop] }); return; }
    if (draft.length && tool !== "select") {
      setCtx({ ...at, items: [
        { label: "Finish", shortcut: "Enter", onClick: finish }, { label: "Remove last point", shortcut: "Backspace", onClick: () => run("backspace-point") },
        { sep: true, label: "" }, { label: "Cancel", shortcut: "Esc", onClick: () => run("cancel") }] });
      return;
    }
    const h = hitTest(p);
    if (!h) {
      setCtx({ ...at, items: [
        ...(tool !== "select" && tool !== "pan" ? [{ label: preset ? `Stop placing ${preset.name}` : "Done with this tool", shortcut: "Esc", onClick: () => { setPreset(null); countLabel.current = null; run("tool:select"); } } as CtxItem, { sep: true, label: "" } as CtxItem] : []),
        { label: "Select", shortcut: "V", checked: tool === "select", onClick: () => run("tool:select") }, { label: "Pan", shortcut: "Shift+V", checked: tool === "pan", onClick: () => run("tool:pan") },
        { sep: true, label: "" }, { label: "Paste here", shortcut: "Ctrl+V", onClick: () => pasteAt(p) }, { label: "Select all on this page", shortcut: "Ctrl+A", onClick: () => run("select:all") },
        { sep: true, label: "" }, { label: "Fit width", shortcut: "Ctrl+0", onClick: () => run("zoom:fit") },
        { label: "Snap to edges and centers", shortcut: "S", checked: snapOn, onClick: () => run("snap:toggle") },
        { sep: true, label: "" }, { label: "Calibrate…", shortcut: "Shift+Alt+K", onClick: () => run("tool:calibrate") }, { label: "Set page scale…", onClick: () => setRightTab("qty") }] });
      return;
    }
    const { m, vertex, onEdge } = h, lk = !!m.locked, sh = shapeOf(m), min = isClosed(sh) ? 3 : 2;
    if (!selIds.includes(m.id)) setSelected(m.id);
    if (selIds.includes(m.id) && selIds.length > 1) {
      const anyLocked = t.measurements.some((y) => selIds.includes(y.id) && y.locked);
      setCtx({ ...at, items: [
        { label: `${selIds.length} markups selected`, header: true },
        { label: "Copy", shortcut: "Ctrl+C", onClick: () => run("copy") }, { label: "Cut", shortcut: "Ctrl+X", onClick: () => run("cut") },
        { sep: true, label: "" }, { label: "Group", shortcut: "Ctrl+G", onClick: groupSel }, { label: "Ungroup", shortcut: "Ctrl+Shift+G", onClick: ungroupSel },
        { label: anyLocked ? "Lock all" : "Unlock all", shortcut: "Ctrl+L", onClick: () => toggleLock(null) },
        { label: "Duplicate", shortcut: "Ctrl+D", onClick: () => duplicate(null) }, { label: "Array…", onClick: () => setArrayOpen(true) }, { label: "Copy to other pages…", onClick: copyToPages },
        { sep: true, label: "" }, { label: "Delete", shortcut: "Del", onClick: () => removeIds(selIds) }] });
      return;
    }
    // a counted device: the three things people want first
    const same = m.kind === "count" ? t.measurements.filter((y) => y.kind === "count" && y.page === m.page && y.label === m.label && y.layerId === m.layerId && !y.locked) : [], here = same.reduce((n, y) => n + y.pts.length, 0);
    const items: CtxItem[] = [
      ...(m.kind === "count" ? [{ label: m.label || "Count", header: true }, { label: "Add more of these", onClick: () => armCount(m) }, { label: "Count something else", onClick: () => run("tool:count") },
        { label: "Delete this one", shortcut: "Del", disabled: lk, onClick: () => { const r = m.pts.length > 1 && vertex != null ? m.pts.filter((_, i) => i !== vertex) : null; if (r) patchM(m.id, { pts: r }); else { removeIds([m.id]); } } }, ...(here > 1 ? [{ label: `Delete all ${here} on this page`, onClick: () => { removeIds(same.map((y) => y.id)); say(`Deleted ${here}. Undo (Ctrl+Z) brings them back.`); } }] : []), { sep: true, label: "" }] as CtxItem[] : []),
      { label: "Properties", onClick: () => { setSelected(m.id); setRightTab("props"); } },
      ...(sh === "link" ? [{ label: "Open link", onClick: () => openLink(m) } as CtxItem] : []),
      { label: lk ? "Unlock" : "Lock", shortcut: "Ctrl+L", onClick: () => toggleLock(m.id) },
      { sep: true, label: "" },
      { label: "Move to layer", header: true },
      ...t.layers.map((l): CtxItem => ({ label: l.name, sub: true, checked: l.id === m.layerId, disabled: lk, onClick: () => patchM(m.id, { layerId: l.id }) })),
      { sep: true, label: "" },
      { label: "Copy", shortcut: "Ctrl+C", onClick: () => { setSelected(m.id); clip.current = { ms: [m], layers: t.layers, n: 0 }; store.set(CLIP_KEY, clip.current); say("Copied."); } },
      { label: "Duplicate", shortcut: "Ctrl+D", onClick: () => duplicate(m.id) }, { label: "Array…", onClick: () => { setSelected(m.id); setArrayOpen(true); } },
      ...(m.groupId ? [{ label: "Ungroup", shortcut: "Ctrl+Shift+G", onClick: ungroupSel } as CtxItem] : []),
      { label: "Bring to front", onClick: () => reorder(m.id, true) }, { label: "Send to back", onClick: () => reorder(m.id, false) },
      { sep: true, label: "" },
      { label: "Add to Tool Chest", header: true },
      ...chest.sets.map((s): CtxItem => ({ label: s.name, sub: true, onClick: () => addToChest(m, s.id) })),
    ];
    if (sh === "polyline" || sh === "polygon" || sh === "cloud") {
      items.push({ sep: true, label: "" });
      if (vertex != null) items.push({ label: "Delete point", disabled: lk || m.pts.length <= min, onClick: () => { const r = removePoint(m.pts, vertex, min); if (r) patchM(m.id, { pts: r }); } });
      else if (onEdge) items.push({ label: "Add point here", disabled: lk, onClick: () => patchM(m.id, { pts: insertPoint(m.pts, p, isClosed(sh)) }) });
    }
    if (m.kind === "area") items.push({ label: m.isSpace ? "Unmark as space" : "Make this a space (room/zone)", onClick: () => patchM(m.id, { isSpace: !m.isSpace }) });
    items.push({ label: "Copy to other pages…", onClick: () => { setSelected(m.id); setTimeout(copyToPages, 0); } });
    if (m.kind !== "count" && m.kind !== "markup") items.push({ label: m.hideLabel ? "Show measurement text" : "Hide measurement text", onClick: () => patchM(m.id, { hideLabel: !m.hideLabel }) });
    if (m.kind !== "count") items.push({ sep: true, label: "" }, { label: "Delete", shortcut: "Del", disabled: lk, onClick: () => removeM(m) });
    setCtx({ ...at, items });
  };

  // Holding a finger still opens the same menu a right-click does. iPhones send no right-click of their own.
  const hold = useRef<{ x: number; y: number; t: number; fired: boolean } | null>(null);
  const holdStart = (e: React.TouchEvent<SVGSVGElement>) => { if (hold.current) clearTimeout(hold.current.t); hold.current = null; const q = e.touches[0]; if (e.touches.length !== 1 || !q || draft.length) return; const at = { clientX: q.clientX, clientY: q.clientY, preventDefault() {}, stopPropagation() {} }; const h = { x: q.clientX, y: q.clientY, fired: false, t: 0 }; h.t = window.setTimeout(() => { h.fired = true; if (panStart.current) panStart.current.moved = false; openCtxRef.current(at as unknown as React.MouseEvent<SVGSVGElement>); }, 550); hold.current = h; };
  const holdMove = (e: React.TouchEvent) => { const h = hold.current, q = e.touches[0]; if (h && !h.fired && q && Math.hypot(q.clientX - h.x, q.clientY - h.y) > 9) { clearTimeout(h.t); hold.current = null; } };
  const holdEnd = (e: React.TouchEvent) => { const h = hold.current; if (!h) return; clearTimeout(h.t); hold.current = null; if (h.fired && e.cancelable) e.preventDefault(); };
  const openCtxRef = useRef(openCtx); openCtxRef.current = openCtx;

  // ---- Dynamic Fill: click inside a closed room and trace it from the rendered sheet ----
  const runDynFill = async (p: Pt) => {
    if (!doc) return;
    setBusy(true); say("Finding the space…");
    try {
      const pg = await doc.getPage(page);
      const s = Math.min(3, 2800 / Math.max(pageSize.w, pageSize.h)), vp = pg.getViewport({ scale: s });
      const c = document.createElement("canvas"); c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
      const cx = c.getContext("2d"); if (!cx) throw new Error("no canvas");
      cx.fillStyle = "#fff"; cx.fillRect(0, 0, c.width, c.height);
      await pg.render({ canvasContext: cx, viewport: vp }).promise;
      const im = cx.getImageData(0, 0, c.width, c.height);
      const r = regionPolygon({ w: im.width, h: im.height, data: im.data }, p.x * s, p.y * s, { gap: Math.max(2, Math.round(1.5 * s)), ...(dynIslands ? { holes: { minArea: Math.round(60 * s * s), minSide: Math.round(4 * s) } } : {}) });
      setBusy(false);
      if (!r) { say("Click inside an empty space (not on a line) to fill it."); return; }
      if (r.touchesBorder) { say("That space isn't closed: there is a gap in the walls (an open door, say) so the fill leaked out. Close the gap with a line, or click a closed room."); return; }
      const pts = r.pts.map((q) => ({ x: q.x / s, y: q.y / s }));
      if (pts.length < 3) { say("That space is too small to trace."); return; }
      say(""); commit(TOOL_BY_ID.dynfill, pts);
      const holes = dynIslands ? r.holes.map((h) => h.map((q) => ({ x: q.x / s, y: q.y / s }))).filter((h) => h.length >= 3) : [];
      if (holes.length) {
        apply((x) => ({ ...x, measurements: [...x.measurements, ...holes.map((h) => ({ id: newId("m"), layerId: activeLayer, kind: "cutout" as const, shape: "polygon" as const, page, label: "Cutout", pts: h, comment: "Island found by Dynamic Fill (a column or solid block). Delete it if it should not be subtracted." }))] }));
        say(`${holes.length} island${holes.length === 1 ? "" : "s"} inside the space (columns, solid blocks) were cut out. Delete any that shouldn't be.`);
      }
    } catch { setBusy(false); say("Couldn't read this page to fill it."); }
  };

  const onSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (panStart.current?.moved || performance.now() - justDragged.current < 300) return;
    if (auto) return;
    if (strut.active) { strut.onPlanClick(resolve(e).p); return; }
    if (comm.active) { comm.onPlanClick(resolve(e, true).p); return; }
    if (resi.active) { resi.onPlanClick(resolve(e, true).p); return; }
    if (tool === "select") { setSelIds([]); return; }
    if (tool === "pan") { const h = hitTest(resolve(e, true).p); if (h && shapeOf(h.m) === "link") openLink(h.m); return; }
    if (tool === "capture" || tool === "eraser") return;
    const p = resolve(e).p;
    if (tool === "overlayalign") {
      const q = [...draft, p];
      if (q.length < 2) { setDraft(q); return; }
      setCmp((c) => (c ? { ...c, dx: c.dx + (q[0].x - q[1].x), dy: c.dy + (q[0].y - q[1].y) } : c)); setDraft([]); setTool("select"); say("Aligned. Use the arrows in the Compare panel for fine tuning.");
      return;
    }
    const def = TOOL_BY_ID[tool];
    if (def) {
      if (def.mode === "free") return;
      if (def.id === "dynfill") { void runDynFill(resolve(e, true).p); return; }
      if (def.mode === "one") return commit(def, [p], resolve(e, true).p);
      if (draft.length && dist(p, draft[draft.length - 1]) < 1 / zoom) return;
      const pts = [...draft, p];
      if ((def.mode === "two" && pts.length === 2) || (def.mode === "three" && pts.length === 3)) return commit(def, pts);
      setDraft(pts);
      return;
    }
    if (tool === "calibrate") {
      const pts = [...draft, p];
      if (pts.length < 2) return setDraft(pts);
      const entered = prompt("How long is the distance you just clicked?\nType it any way you like: 20, 20', 20'-6\", 240 in, 5 m\n(or type the sheet's printed scale, e.g. 1/8\" = 1'-0\")");
      setDraft([]);
      if (!entered || !entered.trim()) return;
      if (dist(pts[0], pts[1]) < 1) { alert("The two points are on top of each other. Click two separate points on the dimension you want to use."); return; }
      const k = entered.includes("=") ? parseArchScale(entered) : (() => { const ft = parseDistance(entered); return ft == null ? null : calibrate(pts[0], pts[1], ft); })();
      if (k == null) { alert(`Couldn't read "${entered}". Try something like 20, 20', 20'-6", 240 in or 5 m, or a scale like 1/8" = 1'-0".`); return; }
      const prev = t.feetPerUnit[page];
      apply((x) => setScale(x, allPages ? Array.from({ length: pageCount }, (_, i) => i + 1) : [page], k, "calibrated on the sheet"));
      if (prev && Math.abs(k - prev) / prev > 0.02) say(`The new scale differs from the old one by ${((Math.abs(k - prev) / prev) * 100).toFixed(1)}%. If the sheet is one scale, check which dimension you trust.`);
      setTool("select");
    }
  };

  // ---- symbol capture ----
  const capturePointer = (e: React.PointerEvent<SVGSVGElement>, kind: "down" | "move" | "up") => {
    if (tool !== "capture") return;
    const r = svg.current!.getBoundingClientRect();
    const p = { x: (e.clientX - r.left) / zoom, y: (e.clientY - r.top) / zoom };
    if (kind === "down") { svg.current!.setPointerCapture(e.pointerId); setCapRect({ a: p, b: p }); }
    else if (kind === "move" && capRect) setCapRect({ a: capRect.a, b: p });
    else if (kind === "up" && capRect) {
      const { a } = capRect; setCapRect(null);
      const x = Math.min(a.x, p.x), y = Math.min(a.y, p.y), w = Math.abs(p.x - a.x), h = Math.abs(p.y - a.y);
      const c = canvas.current;
      if (!c || w < 4 || h < 4) return;
      const k = c.width / pageSize.w;
      const out = document.createElement("canvas"); const side = Math.min(96, Math.max(w, h) * k);
      const sc = side / Math.max(w * k, h * k);
      out.width = Math.max(1, Math.round(w * k * sc)); out.height = Math.max(1, Math.round(h * k * sc));
      out.getContext("2d")?.drawImage(c, x * k, y * k, w * k, h * k, 0, 0, out.width, out.height);
      const name = prompt("Name this symbol (e.g. Exit sign, Smoke detector)");
      if (!name) return;
      const target = chest.sets.find((s) => s.name === "My Symbols") ?? chest.sets[0];
      if (!target) return;
      const np: Omit<ToolPreset, "id"> = { name, kind: "count", color: "#2563eb", lineWidth: 2, label: name, layerName: "Symbols",
        symbol: { shape: "image", image: out.toDataURL("image/png"), size: Math.min(40, Math.max(14, Math.max(w, h))) } };
      setChest(addTool(chest, target.id, np));
      setLeftTab("chest"); setTool("select");
    }
  };

  // ---- commands ----
  const selMs = () => t.measurements.filter((m) => selIds.includes(m.id));
  const openArray = () => { if (!selIds.length) { say("Select a markup first, then choose Array."); return; } setArrayOpen(true); };
  const doArray = (rows: number, cols: number, dx: number, dy: number) => {
    const ms = selMs(); if (!ms.length) return;
    const copies: Measurement[] = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (r || c) copies.push(...cloneMs(ms, c * dx, r * dy));
    apply((x) => ({ ...x, measurements: [...x.measurements, ...copies] }));
    setArrayOpen(false); say(`Created ${copies.length} copies.`);
  };
  const copyToPages = () => {
    const ms = selMs(); if (!ms.length) { say("Select something first."); return; }
    const a = prompt(`Copy to which pages, at the same spot? (e.g. 2-5, 8, odd, all). This file has pages 1-${pageCount}.`, "all"); if (a === null) return;
    const pages = parsePages(a, pageCount); if (!pages) { alert(`Couldn't read "${a}". Try 2-5, 8 or all.`); return; }
    const targets = pages.filter((p) => p !== page); if (!targets.length) { say("That's only this page."); return; }
    const cp = targets.flatMap((pg) => cloneMs(ms, 0, 0, pg));
    apply((x) => ({ ...x, measurements: [...x.measurements, ...cp] })); say(`Copied ${ms.length} markup(s) to ${targets.length} page(s). Undo (Ctrl+Z) removes them all.`);
  };
  const askPages = (verb: string): number[] | null => {
    const a = prompt(`${verb} which pages? (e.g. 2-5, 8, odd, all). This file has pages 1-${pageCount}.`); if (a === null) return null;
    const p = parsePages(a, pageCount); if (!p) alert(`Couldn't read "${a}".`); return p;
  };
  const docOp = async (op: "extract" | "delete" | "rotate" | "stamp", extra?: Uint8Array) => {
    const bytes = pdfBytes.current; if (!bytes || !doc) { say("Open a PDF first."); return; }
    const base = fileName.replace(/\.pdf$/i, "");
    try {
      let pages: number[] | null = null, out: Uint8Array, suffix = "";
      const ops = await import("./lib/pageops");
      if (op === "extract") { pages = askPages("Extract"); if (!pages) return; setBusy(true); out = await ops.extractPages(bytes, pages); suffix = " (extract)"; }
      else if (op === "delete") { pages = askPages("Delete"); if (!pages) return; setBusy(true); out = await ops.deletePages(bytes, pages, pageCount); suffix = " (pages removed)"; }
      else if (op === "rotate") {
        pages = askPages("Rotate"); if (!pages) return;
        const d = Number(prompt("Rotate by how many degrees clockwise? (90, 180 or 270)", "90")); if (![90, 180, 270].includes(d)) { alert("Use 90, 180 or 270."); return; }
        setBusy(true); out = await ops.rotatePages(bytes, pages, d); suffix = " (rotated)";
      } else {
        pages = askPages("Add header/footer to"); if (!pages) return;
        const header = prompt("Header text (blank for none). {n} = page number, {total} = page count", "") ?? ""; const footer = prompt("Footer text (blank for none)", "Page {n} of {total}") ?? "";
        if (!header.trim() && !footer.trim()) return; setBusy(true); out = await ops.stampPages(bytes, pages, { header: header.trim() || undefined, footer: footer.trim() || undefined }); suffix = " (numbered)";
      }
      void extra; downloadBlob(base + suffix + ".pdf", new Blob([out as BlobPart], { type: "application/pdf" }));
      say("Saved a new PDF to your downloads. The open file and your markups are unchanged.");
    } catch (err) { say("Couldn't do that: " + (err instanceof Error ? err.message : "unknown error")); }
    setBusy(false);
  };
  const mergeWith = async (f: File) => {
    const bytes = pdfBytes.current; if (!bytes) return; setBusy(true);
    try { const ops = await import("./lib/pageops"); const out = await ops.mergePdfs(bytes, new Uint8Array(await f.arrayBuffer())); downloadBlob(fileName.replace(/\.pdf$/i, "") + " + " + f.name, new Blob([out as BlobPart], { type: "application/pdf" })); say("Merged PDF saved to your downloads."); }
    catch { say("Couldn't merge those files."); }
    setBusy(false);
  };
  const startOverlay = (d: pdfjs.PDFDocumentProxy, name: string) => {
    setCmp({ doc: d, name, off: 0, op: 0.75, dx: 0, dy: 0, sc: 1, color: "red", base: "blue", blend: "multiply", vis: true }); setRightTab("compare");
    say("The other sheet shows in red over the current one (blue). Where they match the ink turns dark; red or blue left alone is what changed. Use Align if they don't line up.");
  };
  /** Overlay a print that is already open in another tab. */
  const overlayTab = (key: string) => { const sn = tabStore.current.get(key); if (sn) startOverlay(sn.doc, sn.name); };
  const openCompare = async (f: File) => {
    try {
      const d = await pdfjs.getDocument({ data: await f.arrayBuffer() }).promise;
      startOverlay(d, f.name);
    } catch { say("Couldn't open that PDF."); }
  };
  const importAnnots = async () => {
    if (!doc) return;
    setBusy(true); say("Reading the markups already in this PDF…");
    try {
      const all: ReturnType<typeof annotationsToMarkups>[] = [];
      for (let pg = 1; pg <= pageCount; pg++) {
        const p = await doc.getPage(pg), vp = p.getViewport({ scale: 1 });
        const raw = (await p.getAnnotations({ intent: "display" })) as unknown as RawAnnot[];
        all.push(annotationsToMarkups(raw, { page: pg, layerId: "", newId: () => newId("m"), toPage: (x, y) => { const q = vp.convertToViewportPoint(x, y); return { x: q[0], y: q[1] }; } }));
      }
      const items = all.flatMap((r) => r.items), skipped: Record<string, number> = {};
      for (const r of all) for (const [k, v] of Object.entries(r.skipped)) skipped[k] = (skipped[k] ?? 0) + v;
      if (items.length) {
        apply((x) => { const e = ensureLayer(x, "Imported markups", "#7c3aed"); return { ...e.takeoff, measurements: [...e.takeoff.measurements, ...items.map((i) => ({ ...i, layerId: e.layerId }))] }; });
        setHideNative(true); setAnnotsImported(true);
      }
      say(importSummary({ items, skipped }) + (items.length ? " The PDF's own copies are hidden so nothing shows twice, and they're left out when you export." : ""));
    } catch { say("Couldn't read the markups in this PDF."); }
    setBusy(false);
  };
  const preconexaJson = () => toPreconexaJson(t, titleBlock?.project ?? fileName.replace(/\.pdf$/i, ""), new Date(), { titleBlock, source: { file: fileName, size: fileSize }, job: jobLink, includeTakeoff: true });
  const sendWait = useRef<((ev: MessageEvent) => void) | null>(null);
  const exportPreconexa = () => {
    if (!doc) return;
    const j = preconexaJson(), text = JSON.stringify(j);
    const po = parentOrigin(window, window, document.referrer);
    if (po) {
      window.parent.postMessage({ type: EMBED_MESSAGE, name: "preconexa-takeoff.json", text }, po);
      say(j.warnings.length ? "Sent to Preconexa. " + j.warnings.join(" ") : "Sent to Preconexa. Pick the job and review the rows there before anything is added to an estimate.");
      return;
    }
    if (!navigator.onLine) { say("You're offline. This takeoff is saved on this device. When you're back online, choose Send to Preconexa again (or save the Preconexa file now and import it later)."); return; }
    // Running on its own: open Preconexa in a new window and hand the takeoff over once it says it's ready.
    const origin = appOrigin(location.search);
    const w = window.open(`${origin}/takeoff?receive=1`, "preconexa");
    if (!w) { exportPreconexaFile(); say("Your browser blocked the Preconexa window, so the takeoff was saved as preconexa-takeoff.json. Import it in Preconexa, or allow pop-ups for this site and try again."); return; }
    if (sendWait.current) window.removeEventListener("message", sendWait.current);
    const onMsg = (ev: MessageEvent) => {
      if (ev.origin !== origin || ev.source !== w || (ev.data as { type?: string } | null)?.type !== READY_MESSAGE) return;
      w.postMessage({ type: EMBED_MESSAGE, name: "preconexa-takeoff.json", text }, origin);
      window.removeEventListener("message", onMsg); sendWait.current = null;
      say("Sent to Preconexa. Pick the job and review the rows in the Preconexa window.");
    };
    sendWait.current = onMsg; window.addEventListener("message", onMsg);
    setTimeout(() => { if (sendWait.current === onMsg) { window.removeEventListener("message", onMsg); sendWait.current = null; } }, 15 * 60 * 1000);
    say("Opening Preconexa. Sign in there if it asks, and the takeoff will come across.");
  };
  const exportPreconexaFile = () => {
    if (!doc) return;
    const j = preconexaJson();
    download("preconexa-takeoff.json", JSON.stringify(j, null, 1));
    say(j.warnings.length ? "Saved preconexa-takeoff.json. " + j.warnings.join(" ") : "Saved preconexa-takeoff.json. In Preconexa, use Import takeoff to bring it in.");
  };
  const ocrPage = async () => {
    if (!doc) return;
    setBusy(true); say("Reading this sheet's text (first use downloads the reading data, so you need to be online)…");
    try {
      const { canvas: c, s } = await renderRaster(page);
      const words = await ocrCanvas(c, (pr) => say(`Reading this sheet's text… ${Math.round(pr * 100)}%`));
      const boxes = wordsToBoxes(words, s);
      boxCache.current.set(page, boxes);
      if (isEmptyTitleBlock(titleBlock) && boxes.length) { const tb = readTitleBlock(boxes, pageSize); if (!isEmptyTitleBlock(tb)) setTitleBlock(tb); }
      say(boxes.length ? `Read ${boxes.length} words on this sheet. Search and the text markups now work here. Small drawing text may be misread.` : "No readable text was found on this sheet.");
    } catch { say("Couldn't read this sheet's text. OCR needs an internet connection the first time."); }
    setBusy(false);
  };
  const exportPdf = async (layers = false) => {
    if (!pdfBytes.current) { say("Open a PDF first."); return; }
    setBusy(true); say("Building the marked-up PDF…");
    try {
      const { exportMarkedUpPdf } = await import("./lib/exportpdf");
      const r = await exportMarkedUpPdf(pdfBytes.current, t, { labels: showLabels, dropNative: annotsImported, layers });
      let strutPages = false;
      if (t.strut && t.strut.addToPdf !== false && t.measurements.some((m) => m.strutId)) {
        const [{ strutPdf }, { appendPdf }] = await Promise.all([import("./lib/strutpdf"), import("./lib/pageops")]);
        r.bytes = await appendPdf(r.bytes, await strutPdf(t, { letterhead: loadLetterhead(), project: fileName.replace(/\.pdf$/i, "") })); strutPages = true;
      }
      downloadBlob(fileName.replace(/\.pdf$/i, "") + (layers ? " (marked up, layers).pdf" : " (marked up).pdf"), new Blob([r.bytes as BlobPart], { type: "application/pdf" }));
      say(layers ? "Exported. Each layer is a real PDF layer: open the Layers panel in Acrobat, Bluebeam or Edge to switch them on and off. Layers that were hidden here start switched off." : "Exported. The markups are now part of the PDF pages." + (strutPages ? " The strut details and cut list are at the end." : ""));
    } catch (err) { say("Couldn't build the PDF: " + (err instanceof Error ? err.message : "unknown error")); }
    setBusy(false);
  };
  /** Counts every printed tag (LF, TR, EL...) on the plan sheets from the PDF's own text. One layer per tag, so each can be shown or hidden. */
  /** Number new auto items per layer (page, then top-to-bottom, left-to-right), continuing from any existing numbers, and add a live legend if the sheet has none. */
  const finishAuto = (tk: Takeoff, add: Measurement[], legendPage: number): Takeoff => {
    const next = new Map<string, number>(); const out: Measurement[] = [];
    const sorted = [...add].sort((a, b) => a.page - b.page || (a.pts[0]?.y ?? 0) - (b.pts[0]?.y ?? 0) || (a.pts[0]?.x ?? 0) - (b.pts[0]?.x ?? 0));
    for (const m of sorted) { const n = next.get(m.layerId) ?? nextSeq(tk, m.layerId); next.set(m.layerId, n + 1); out.push({ ...m, seq: n }); }
    let res: Takeoff = { ...tk, measurements: [...tk.measurements, ...out] };
    if (out.some((m) => m.kind === "count") && !res.measurements.some((m) => m.shape === "legend")) {
      const lay = out.find((m) => m.kind === "count")!.layerId;
      res = { ...res, measurements: [...res.measurements, { id: newId("m"), layerId: lay, kind: "markup", shape: "legend", page: legendPage, label: "Legend", pts: [{ x: 24, y: 24 }] } as Measurement] };
    }
    return res;
  };
  const autoTags = async () => {
    if (!doc) return;
    setBusy(true);
    try {
      let guess: string[] = [];
      for (let pg = 1; pg <= pageCount && !guess.length; pg++) { try { guess = guessTags(await pageBoxes(pg)); } catch { /* no text */ } }
      let fromPlan = false;
      if (!guess.length) {
        // schedule drawn as linework (no text): suggest the short codes that repeat on the plan sheets
        const n = new Map<string, number>();
        for (let pg = 1; pg <= pageCount; pg++) {
          try { const b = await pageBoxes(pg); if (looksLikeScheduleSheet(b)) continue; for (const [k, c] of tagFrequencies([...b, ...(sideCache.current.get(pg) ?? []), ...(tiltCache.current.get(pg) ?? [])])) n.set(k, (n.get(k) ?? 0) + c); } catch { /* no text */ }
        }
        guess = [...n].filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1]).map(([k]) => k).slice(0, 60); fromPlan = guess.length > 0;
      }
      const a = prompt("Which tags should be counted from the sheet text? Separate with commas.\n" + (guess.length ? (fromPlan ? "The schedule has no readable text, so these were picked from codes that repeat on the plans; remove any that aren't fixture or device types." : "These were read from a fixture schedule; remove any that are also used as other marks.") : "No schedule was found; type the tags yourself (e.g. LF, TR, EL)."), guess.join(", "));
      if (a === null) { setBusy(false); return; }
      const tags = [...new Set(a.split(/[,\s]+/).map((x) => x.trim().toUpperCase()).filter(Boolean))];
      if (!tags.length) { setBusy(false); return; }
      const found = new Map<string, { page: number; pts: Pt[] }[]>(); let skippedSheets = 0, anyText = false; const leftOut = { listed: 0, bubbled: 0, bare: 0 };
      for (let pg = 1; pg <= pageCount; pg++) {
        let boxes: TBox[] = []; try { boxes = await pageBoxes(pg); } catch { continue; }
        if (boxes.length) anyText = true;
        if (looksLikeScheduleSheet(boxes)) { skippedSheets++; continue; }
        const all = [...boxes, ...(sideCache.current.get(pg) ?? []), ...(tiltCache.current.get(pg) ?? [])];
        const want = new Set(tags);
        if (!all.some((b) => want.has(b.str.trim().toUpperCase()))) continue;
        // render the sheet so tags inside keynote bubbles can be told apart from fixture tags
        let rs: { raster: Raster; s: number } | undefined; try { rs = await renderRaster(pg, true); } catch { /* count from text alone */ }
        const counted = countTags(all, tags, rs?.raster, rs?.s ?? 1);
        // fixtures drawn the same as a tagged one but left without a tag of their own (one tag for a run of fixtures)
        try { const bare = untaggedCopies((await pageVec(pg)).geo.segs, counted); for (const c of counted) { const b = bare.get(c.tag); if (b) { c.pts.push(...b); leftOut.bare += b.length; } } } catch { /* text count alone */ }
        for (const c of counted) {
          leftOut.listed += c.listed; leftOut.bubbled += c.bubbled;
          if (c.pts.length) found.set(c.tag, [...(found.get(c.tag) ?? []), { page: pg, pts: c.pts }]);
        }
        // exit signs drawn as a ringed X with no fixture tag of their own
        if (!tags.some(isExitTag)) try { const v = await pageVec(pg); const ex = xRings(v.geo, v.texts); if (ex.length) found.set(EXIT_TAG, [...(found.get(EXIT_TAG) ?? []), { page: pg, pts: ex.map((e) => ({ x: e.x, y: e.y })) }]); } catch { /* text count alone */ }
      }
      if (found.has(EXIT_TAG) && !tags.includes(EXIT_TAG)) tags.push(EXIT_TAG);
      if (!anyText) { say("These sheets have no text to read (they're scans). Use the OCR command first."); setBusy(false); return; }
      apply((x) => {
        let tk = x; const add: Measurement[] = [];
        const par = ensureLayer(tk, "Auto count", "#64748b"); tk = par.takeoff;
        for (const k of tags) {
          const hits = found.get(k); if (!hits) continue;
          const r = ensureLayer(tk, k, COLORS[(tags.indexOf(k)) % COLORS.length], par.layerId); tk = r.takeoff;
          for (const h of hits) for (const c of h.pts) add.push({ id: newId("m"), layerId: r.layerId, kind: "count", shape: "point", page: h.page, label: k, pts: [c], color: COLORS[tags.indexOf(k) % COLORS.length], lineWidth: 2, symbol: { shape: "ring", size: 10 } });
        }
        return finishAuto(tk, add, [...found.values()][0]?.[0]?.page ?? 1);
      });
      const sum = tags.map((k) => `${k} ${(found.get(k) ?? []).reduce((n, h) => n + h.pts.length, 0)}`).join(", ");
      const extra = [leftOut.bubbled ? `${leftOut.bubbled} keynote bubble${leftOut.bubbled > 1 ? "s" : ""}` : "", leftOut.listed ? `${leftOut.listed} list entr${leftOut.listed > 1 ? "ies" : "y"}` : ""].filter(Boolean).join(" and ");
      const bareNote = leftOut.bare ? ` ${leftOut.bare} fixture${leftOut.bare > 1 ? "s" : ""} drawn the same as a tagged one but with no tag of ${leftOut.bare > 1 ? "their" : "its"} own ${leftOut.bare > 1 ? "were" : "was"} counted with that tag.` : "";
      const exitNote = found.has(EXIT_TAG) ? " Exit signs are the ringed X symbols (⊗) with no tag of their own; check them against the legend." : "";
      say(`Counted from text: ${sum}.${exitNote} Legend and schedule sheets were skipped (${skippedSheets})${extra ? `, and ${extra} with the same names were left out` : ""}.${bareNote} Check the marks: a tag that is also used for something else will be counted too.`);
    } catch { say("Couldn't read the sheet text."); }
    setBusy(false);
  };

  /** Groups the small circles drawn on a CAD sheet (receptacles, J-boxes, rough-ins) by size and the letter inside, and drops a count mark on each. */
  const roundSyms = async () => {
    if (!doc) return;
    setBusy(true);
    try {
      const p = await doc.getPage(page);
      // the sheet's own drawing only: markups already on the PDF (someone's count marks, clouds) are not symbols
      const vt = p.getViewport({ scale: 1 }).transform as number[];
      const g = extractGeometry((await p.getOperatorList({ annotationMode: pdfjs.AnnotationMode.DISABLE })) as unknown as OpList, pdfjs.OPS as unknown as OpsTable, vt);
      let boxes: TBox[] = []; try { boxes = await pageBoxes(page); } catch { /* no text */ }
      // GFI, WP and the like are often written sideways or along an angled wall
      let turned: TBox[] = [];
      try { const items = (await p.getTextContent()).items.filter((i) => "str" in i) as unknown as TextItem[]; turned = [...sideTextBoxes(items, vt), ...tiltedTextBoxes(items, vt)]; } catch { /* no text */ }
      const groups = roundSymbols(g.circles, [...boxes, ...turned], { segs: g.segs, solid: g.tris });
      if (!groups.length) { say("No repeated round symbols were found on this sheet. It may be a scan; use the box auto-count instead."); setBusy(false); return; }
      apply((x) => {
        let tk = x; const add: Measurement[] = [];
        const par = ensureLayer(tk, "Round symbols", "#64748b"); tk = par.takeoff;
        groups.forEach((gr, i) => {
          const name = groupName(gr), col = COLORS[i % COLORS.length];
          const r = ensureLayer(tk, name, col, par.layerId); tk = r.takeoff;
          for (const c of gr.pts) add.push({ id: newId("m"), layerId: r.layerId, kind: "count", shape: "point", page, label: name, pts: [c], color: col, lineWidth: 2, symbol: { shape: "ring", size: 10 } });
        });
        return finishAuto(tk, add, page);
      });
      say(`Found ${groups.map((gr) => `${gr.pts.length} × ${groupName(gr).replace("Round symbol", "").replace(/^, /, "").trim()}`).join("; ")}. Receptacles are sorted into duplex, double duplex, GFI and weatherproof from their symbols, and floor boxes and data rough-ins from their triangles; rename the other layers to what they are (J-box…). A few may be drawing detail.`);
    } catch { say("Couldn't read this sheet's drawing."); }
    setBusy(false);
  };

  /** Fills a starter installed price (material plus labor at $85/hr) for each item that has no price yet; prices already typed stay. */
  const fillStarterPrices = () => {
    const rows = summarize(t), done: string[] = [], none: string[] = []; let fixtures = 0;
    const costs = { ...(t.costs ?? {}) };
    for (const r of rows) {
      const k = costKey(r.label); if (costs[k] != null || done.includes(r.label)) continue;
      const s = starterPrice(r.label, r.kind);
      if (!s) { if (!none.includes(r.label)) none.push(r.label); continue; }
      costs[k] = starterCost(s, 85); done.push(r.label); if (s.mat === 0) fixtures++;
    }
    if (!done.length) { say(none.length ? `No starter price fits ${none.slice(0, 6).join(", ")}${none.length > 6 ? "…" : ""}. Type a unit price beside each.` : "Every item already has a price."); return; }
    apply((x) => ({ ...x, costs }));
    say(`Starter prices filled for ${done.length} item${done.length > 1 ? "s" : ""} (material plus labor at $85 an hour).${fixtures ? ` ${fixtures} fixture tag${fixtures > 1 ? "s are" : " is"} install labor only; add the fixture price from your lighting quote.` : ""}${none.length ? ` No price fits ${none.slice(0, 5).join(", ")}${none.length > 5 ? "…" : ""}; type those.` : ""} Prices you typed were kept. Change any unit price in the table.`);
  };

  /** Reads a commercial one-line from its text: each breaker with its feeder and load, written as notes beside the breakers. */
  const oneLine = async () => {
    if (!doc) return;
    let boxes: TBox[] = []; try { boxes = await pageBoxes(page); } catch { /* no text */ }
    if (!boxes.length) { say("This sheet has no text to read (it's a scan). Use the OCR command first."); return; }
    const { rows, feeders } = readOneLine(boxes);
    if (!rows.length && !feeders.length) { say("No breakers (like 200A/3P) or feeder callouts (like 3#3/0 & 1#6 GND IN 2\" C.) were found on this sheet."); return; }
    const onRow = new Set(rows.map((r) => r.feeder?.text));
    const loose = feeders.filter((f, i) => !onRow.has(f.text) && feeders.findIndex((g) => g.text.replace(/\s+/g, " ") === f.text.replace(/\s+/g, " ")) === i);
    apply((x) => {
      let tk = x; const add: Measurement[] = [];
      const r = ensureLayer(tk, "One-line", "#0ea5e9"); tk = r.takeoff;
      for (const row of rows) {
        const what = row.feeder ? feederText(row.feeder) : row.factoryWired ? "factory wired" : "feeder not read";
        add.push({ id: newId("m"), layerId: r.layerId, kind: "markup", shape: "note", page, label: row.load ?? row.breaker, pts: [{ x: row.at.x - 14, y: row.at.y }], text: `${row.load ?? "Load not named"}: ${row.breaker}${row.kva !== null ? `, ${row.kva} kVA` : ""}, ${what}` } as Measurement);
      }
      for (const f of loose) add.push({ id: newId("m"), layerId: r.layerId, kind: "markup", shape: "note", page, label: "Feeder", pts: [{ x: f.x - 14, y: f.y }], text: `Feeder: ${feederText(f)}. Per foot of run: ${perFoot(f).map((m) => `${m.ft} ft ${m.item}`).join(", ")}` } as Measurement);
      return finishAuto(tk, add, page);
    });
    const named = rows.filter((r) => r.load).length;
    say(`Read ${rows.length} breaker${rows.length === 1 ? "" : "s"} (${named} with a named load) and ${feeders.length} feeder callout${feeders.length === 1 ? "" : "s"}. Each is a note on the One-line layer; measure the feeder runs on the plan for their lengths.`);
  };

  /** Reads each panel schedule on the sheet into a note: panel name, ratings, the breakers to buy and the loaded circuits. */
  const panelScheds = async () => {
    if (!doc) return;
    let boxes: TBox[] = []; try { boxes = await pageBoxes(page); } catch { /* no text */ }
    if (!boxes.length) { say("This sheet has no text to read (it's a scan). Use the OCR command first."); return; }
    const panels = readPanelSchedules(boxes);
    if (!panels.length) { say("No panel schedule tables (CKT, trip and pole columns) were found on this sheet."); return; }
    apply((x) => {
      let tk = x; const add: Measurement[] = [];
      const r = ensureLayer(tk, "Panel schedules", "#a855f7"); tk = r.takeoff;
      for (const p of panels) {
        const loaded = p.circuits.filter((c) => c.trip && !c.space && !c.spare);
        const spares = p.circuits.filter((c) => c.spare && c.trip).length, spaces = p.circuits.filter((c) => c.space).length;
        const bk = breakerList(p).map((b) => `${b.count} x ${b.size}`).join(", ");
        const head = `Panel ${p.name}${p.volts ? `, ${p.volts}` : ""}${p.mains ? `, ${p.mains}` : ""}${p.mainsType ? ` ${p.mainsType}` : ""}`;
        const text = `${head}. ${p.circuits.length} circuit spaces: ${loaded.length} loaded breakers, ${spares} spares, ${spaces} spaces. Breakers: ${bk || "none read"}. Loads: ${loaded.map((c) => `${c.ckt} ${c.desc || "unnamed"} (${c.trip}A ${c.poles || 1}P)`).join("; ")}`;
        add.push({ id: newId("m"), layerId: r.layerId, kind: "markup", shape: "note", page, label: `Panel ${p.name}`, pts: [{ x: p.at.x - 14, y: p.at.y }], text } as Measurement);
        // the panelboard itself, counted once, so it prices with the takeoff
        const pb = `Panelboard${p.mains ? ` ${p.mains}` : ""}${p.mainsType ? ` ${p.mainsType}` : ""}, ${p.circuits.length > 42 ? 84 : p.circuits.length > 30 ? 42 : p.circuits.length > 24 ? 30 : p.circuits.length} circuits`.replace(/\s+/g, " ");
        const lp = ensureLayer(tk, pb, "#7c3aed", r.layerId); tk = lp.takeoff;
        add.push({ id: newId("m"), layerId: lp.layerId, kind: "count", shape: "point", page, label: pb, pts: [{ x: p.at.x - 6, y: p.at.y - 6 }], color: "#7c3aed", lineWidth: 2, symbol: { shape: "ring", size: 10 } } as Measurement);
      }
      // every breaker a count mark on its circuit number, one layer per size, so the breakers price with the takeoff
      const sizes = new Map<string, { x: number; y: number }[]>();
      for (const p of panels) for (const c of p.circuits) if (c.trip && !c.space && c.at) { const k = `Breaker ${c.trip}A ${c.poles || 1}-pole`; sizes.set(k, [...(sizes.get(k) ?? []), c.at]); }
      [...sizes].sort((x, y) => parseInt(x[0].slice(8)) - parseInt(y[0].slice(8)) || x[0].localeCompare(y[0])).forEach(([k, pts], i) => {
        const col = COLORS[i % COLORS.length]; const lb = ensureLayer(tk, k, col, r.layerId); tk = lb.takeoff;
        for (const at of pts) add.push({ id: newId("m"), layerId: lb.layerId, kind: "count", shape: "point", page, label: k, pts: [at], color: col, lineWidth: 2, symbol: { shape: "ring", size: 8 } } as Measurement);
      });
      return finishAuto(tk, add, page);
    });
    const total = panels.reduce((n, p) => n + breakerList(p).reduce((m, b) => m + b.count, 0), 0);
    say(`Read ${panels.length} panel schedule${panels.length === 1 ? "" : "s"} (${panels.map((p) => p.name).join(", ")}) with ${total} breakers in all. Every breaker is now a count mark on its circuit number (one layer per size) and each panelboard is counted, so they price with the takeoff; each panel's loads are a note.`);
  };

  /** Adds a callout label ("F1220 - 473 ft") with a leader touching each measured length on this page, kept clear of sheet text and of each other. */
  const idLabels = async () => {
    if (!doc) return;
    const fpu = t.feetPerUnit[page];
    if (!fpu) { say("Set the scale on this sheet first so lengths can be read."); return; }
    const runs = t.measurements.filter((m) => m.page === page && m.kind === "length" && m.shape !== "callout" && m.pts.length >= 2 && m.label.trim());
    if (!runs.length) { say("There are no measured, named lengths on this sheet to label."); return; }
    let boxes: TBox[] = []; try { boxes = await pageBoxes(page); } catch { /* no text layer */ }
    const items = runs.map((m) => ({ m, ft: quantity(m, fpu) ?? 0, ...splitId(m.label) }));
    // parallel runs (same base ID, A/B suffix, same length) share one label
    const groups = new Map<string, typeof items>();
    for (const it of items) { const k = it.suffix ? `${it.base}|${Math.round(it.ft)}` : it.m.id; groups.set(k, [...(groups.get(k) ?? []), it]); }
    const list = [...groups.values()].map((g) => ({ g, text: labelText(g.map((i) => ({ id: i.m.label.trim(), ft: i.ft }))), pts: g[0]!.m.pts }));
    const obstacles = boxes.map((b) => ({ x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h }));
    const existing = t.measurements.filter((m) => m.page === page && m.shape === "callout").flatMap((m) => m.pts.slice(1).map((p) => ({ x0: p.x, y0: p.y, x1: p.x + 120, y1: p.y + 16 })));
    const placed = placeLabels(list.map((l) => ({ text: l.text, pts: l.pts })), [...obstacles, ...existing], { fontSize: 11 });
    apply((x) => {
      const r = ensureLayer(x, "Conduit ID labels", "#ef4444");
      const add: Measurement[] = [];
      placed.forEach((pl, i) => { if (pl) add.push({ id: newId("m"), layerId: r.layerId, kind: "markup", shape: "callout", page, label: list[i]!.text, text: list[i]!.text, pts: [pl.tip, { x: pl.box.x0, y: pl.box.y0 }], color: "#ef4444", lineWidth: 1 } as Measurement); });
      return { ...r.takeoff, measurements: [...r.takeoff.measurements, ...add] };
    });
    const miss = placed.filter((p) => !p).length;
    say(`Labelled ${placed.length - miss} of ${list.length} run(s) on this sheet. ${miss ? `${miss} had no free spot; zoom in and add those by hand.` : "Each leader touches its run."} Undo (Ctrl+Z) removes them.`);
  };

  type AtkEntry = LegendEntry & { page: number; sel: boolean; name: string };
  type AtkResult = { rows: { name: string; count: number; note?: string }[]; circuits: { panel: string; circuit: number; devices: number }[]; unlabeled: number; runs: number; runUnits: number; noPanel: string[]; unscaled: number[]; notes: string[] };
  const [atk, setAtk] = useState<{ entries: AtkEntry[]; pages: string; specs: SpecRules | null; specName: string; useSpec: boolean; conduit: string; result: AtkResult | null } | null>(null);
  const atkInit = { entries: [] as AtkEntry[], pages: "", specs: null as SpecRules | null, specName: "", useSpec: true, conduit: '3/4" EMT', result: null as AtkResult | null };
  const readLegend = async () => {
    if (!doc) return;
    setBusy(true); say("Reading the legend…");
    const entries: AtkEntry[] = [];
    for (let pg = 1; pg <= pageCount; pg++) {
      let b: TBox[] = []; try { b = await pageBoxes(pg); } catch { continue; }
      const es = parseLegend(b); if (es.length < 3) continue;
      for (const e of es) entries.push({ ...e, page: pg, sel: isCountable(e.desc), name: shortName(e.desc) });
    }
    setAtk((a) => ({ ...(a ?? atkInit), entries, result: null }));
    setBusy(false);
    say(entries.length ? `Found ${entries.length} legend rows on ${new Set(entries.map((e) => e.page)).size} sheet(s). Tick what to count, then press Run.` : "No symbol legend was found in the sheet text (a SYMBOL / DESCRIPTION table, or a list under a title ending in LEGEND). Scanned sheets need OCR first.");
  };
  const loadSpecBook = async (f: File) => {
    setBusy(true); say("Reading the spec book…");
    try {
      const d = await pdfjs.getDocument({ data: new Uint8Array(await f.arrayBuffer()) }).promise;
      let text = "";
      for (let i = 1; i <= Math.min(d.numPages, 600); i++) {
        const tc = await (await d.getPage(i)).getTextContent();
        for (const it of tc.items) if ("str" in it) text += it.str + ((it as { hasEOL?: boolean }).hasEOL ? "\n" : " ");
        text += "\n\n";
      }
      const specs = parseSpecs(text);
      setAtk((a) => ({ ...(a ?? atkInit), specs, specName: f.name }));
      say(specs.rules.length ? `Read ${specs.rules.length} rule(s) from ${f.name}. Check them in the Auto takeoff panel before running.` : `No conduit rules were found in ${f.name}. If it is a scan, run OCR on it first.`);
    } catch { say("Couldn't read that spec book."); }
    setBusy(false);
  };
  /** A sheet's own drawing as vectors (markups left out), with all its text, level, sideways and slanted. */
  const pageVec = async (pg: number): Promise<{ geo: Geo; texts: TBox[]; images: { x: number; y: number; w: number; h: number }[] }> => {
    const p = await doc!.getPage(pg), vt = p.getViewport({ scale: 1 }).transform as number[];
    const g = extractGeometry((await p.getOperatorList({ annotationMode: pdfjs.AnnotationMode.DISABLE })) as unknown as OpList, pdfjs.OPS as unknown as OpsTable, vt);
    let texts: TBox[] = []; try { texts = await pageBoxes(pg); } catch { /* no text */ }
    texts = [...texts, ...(sideCache.current.get(pg) ?? []), ...(tiltCache.current.get(pg) ?? [])];
    return { geo: { segs: g.segs, arcs: g.arcs, circles: g.circles, fills: g.fills }, texts, images: g.images };
  };
  /** A legend's pictures, rendered sharp (4 px a point) over the rows' symbol cells only, read into ringed symbols. */
  const legendPictures = async (pg: number, es: AtkEntry[], texts: TBox[]): Promise<LegendPic[]> => {
    if (!es.length) return [];
    const S = 4, x0 = Math.min(...es.map((e) => e.symbol.x)) - 4, y0 = Math.min(...es.map((e) => e.symbol.y)) - 4;
    const x1 = Math.max(...es.map((e) => e.symbol.x + e.symbol.w)) + 4, y1 = Math.max(...es.map((e) => e.symbol.y + e.symbol.h)) + 4;
    const W = Math.ceil((x1 - x0) * S), H = Math.ceil((y1 - y0) * S);
    if (W * H > 24e6) return [];
    const p = await doc!.getPage(pg), vp = p.getViewport({ scale: S, offsetX: -x0 * S, offsetY: -y0 * S });
    const c = document.createElement("canvas"); c.width = W; c.height = H;
    const cx = c.getContext("2d"); if (!cx) return [];
    cx.fillStyle = "#fff"; cx.fillRect(0, 0, W, H);
    await p.render({ canvasContext: cx, viewport: vp, annotationMode: pdfjs.AnnotationMode.DISABLE }).promise;
    const im = cx.getImageData(0, 0, W, H);
    return legendPics({ w: W, h: H, data: im.data, ch: 4, x0, y0, s: S }, es.map((e) => e.symbol), texts);
  };
  const runAutoTakeoff = async () => {
    if (!doc || !atk) return;
    const picked = atk.entries.filter((e) => e.sel);
    if (!picked.length) { say("Tick at least one legend row."); return; }
    setBusy(true);
    const pageSet = atk.pages.trim() ? new Set(parsePages(atk.pages, pageCount)) : null;
    const legendPages = new Set(atk.entries.map((e) => e.page));
    const notes: string[] = [];
    try {
      // Each ticked symbol: its drawing as vectors where the legend is drawn in lines (exact, any angle), otherwise a picture cut from the legend sheet.
      const tpls = new Map<AtkEntry, Img>(), vecs = new Map<AtkEntry, VecSymbol>();
      // a legend drawn as a picture: each row's ringed symbol, to name the kinds of symbol the plans repeat
      const pics: LegendPic[] = [], picOf = new Map<number, AtkEntry>();
      for (const pg of [...new Set(picked.map((e) => e.page))]) {
        let v: Awaited<ReturnType<typeof pageVec>> | null = null; try { v = await pageVec(pg); } catch { /* scan */ }
        const es = atk.entries.filter((e) => e.page === pg);
        // a picture legend: most symbol cells sit on a placed image (a scan pasted in, or a sheet saved as tiles)
        const onImage = v ? es.filter((e) => v!.images.some((im) => e.symbol.x + e.symbol.w / 2 > im.x && e.symbol.x + e.symbol.w / 2 < im.x + im.w && e.symbol.y + e.symbol.h / 2 > im.y && e.symbol.y + e.symbol.h / 2 < im.y + im.h)).length : 0;
        if (v && onImage >= es.length / 2 && picked.some((x) => x.page === pg && !symbolFromCell(x.symbol, v!.geo, v!.texts))) {
          try { for (const pc of await legendPictures(pg, es, v.texts)) { const e = es[pc.key]!; pics.push({ ...pc, key: atk.entries.indexOf(e) }); picOf.set(atk.entries.indexOf(e), e); } } catch { /* no canvas */ }
        }
        // a symbol that is only a code in letters (OC1, SW1) is found by its letters
        const raster = picked.some((x) => x.page === pg && !(v && symbolFromCell(x.symbol, v.geo, v.texts))) ? await renderRaster(pg, true) : null;
        for (const e of picked.filter((x) => x.page === pg)) {
          const vs = v ? symbolFromCell(e.symbol, v.geo, v.texts) : null;
          if (vs) { vecs.set(e, vs); continue; }
          if (pics.some((pc) => picOf.get(pc.key) === e)) continue;
          if (!raster) continue;
          const tpl = trimTemplate(templateFrom(raster.raster, { x: e.symbol.x * raster.s, y: e.symbol.y * raster.s, w: e.symbol.w * raster.s, h: e.symbol.h * raster.s }));
          if (tpl.w >= 6 && tpl.h >= 6) tpls.set(e, tpl); else notes.push(`${e.name}: symbol too small to match`);
        }
      }
      const kindsAt: { page: number; k: SymbolKind }[] = [];
      const found = new Map<AtkEntry, { page: number; pts: Pt[] }[]>();
      const devices: { page: number; at: Pt; entry: AtkEntry }[] = [];
      const put = (e: AtkEntry, pg: number, pts: Pt[]) => { if (!pts.length) return; found.set(e, [...(found.get(e) ?? []), { page: pg, pts }]); for (const at of pts) devices.push({ page: pg, at, entry: e }); };
      for (let pg = 1; pg <= pageCount; pg++) {
        if (pageSet && !pageSet.has(pg)) continue;
        let boxes: TBox[] = []; try { boxes = await pageBoxes(pg); } catch { /* scans */ }
        if (looksLikeScheduleSheet(boxes)) continue;
        // a legend on a plan sheet: count the plan, not the legend's own samples
        const own = legendPages.has(pg) ? legendAreas(atk.entries.filter((e) => e.page === pg), boxes) : [];
        say(`Counting symbols on page ${pg} of ${pageCount}…`); await new Promise((r) => setTimeout(r, 15));
        if (pics.length) {
          try { const v = await pageVec(pg); for (const k of circleKinds(v.geo, { skip: own })) kindsAt.push({ page: pg, k }); } catch { /* no vectors */ }
        }
        if (vecs.size) {
          try {
            const v = await pageVec(pg), hits = new Map<AtkEntry, ReturnType<typeof findVecSymbol>>(), sizes = new Map<AtkEntry, number>();
            for (const [e, vs] of vecs) { hits.set(e, findVecSymbol(vs, v.geo, v.texts, { skip: own })); sizes.set(e, vs.size); }
            for (const [e, hs] of settleOverlaps(hits, sizes)) put(e, pg, hs.map((h) => ({ x: h.x, y: h.y })));
          } catch { /* no vectors */ }
        }
        if (!tpls.size) continue;
        let r: Awaited<ReturnType<typeof renderRaster>>; try { r = await renderRaster(pg, true); } catch { continue; }
        const inOwn = (q: Pt) => own.some((a) => q.x >= a.x && q.x <= a.x + a.w && q.y >= a.y && q.y <= a.y + a.h);
        for (const [e, tpl] of tpls) {
          const ms = findMatchesTpl(r.raster, tpl, { threshold: 0.78, rotations: true, maxMatches: 600 });
          put(e, pg, ms.map((m) => ({ x: (m.x + m.w / 2) / r.s, y: (m.y + m.h / 2) / r.s })).filter((q) => !inOwn(q)));
        }
      }
      if (pics.length) {
        // CAD repeats each symbol exactly, so the kinds are exact counts; only their names are read from the legend's pictures
        const pageOf = new Map(kindsAt.map((x) => [x.k, x.page])), boxesAt = new Map<number, TBox[]>();
        for (const pg of new Set(kindsAt.map((x) => x.page))) boxesAt.set(pg, [...await pageBoxes(pg).catch(() => [] as TBox[]), ...(sideCache.current.get(pg) ?? []), ...(tiltCache.current.get(pg) ?? [])]);
        // a ring with a letter written in it (J, T) is named by the letter: the legend's picture of it can't be matched by look
        const lettered = letterKinds(kindsAt.map((x) => x.k), (k) => boxesAt.get(pageOf.get(k)!) ?? [], atk.entries.map((e, key) => ({ key, desc: e.desc })));
        const byLetter = new Set(lettered.map((l) => l.kind)), named = nameKinds(kindsAt.map((x) => x.k).filter((k) => !byLetter.has(k)), pics);
        const by = new Map<AtkEntry, number>(), alt = new Map<AtkEntry, Set<string>>();
        for (const e of new Set(lettered.map((l) => atk.entries[l.key]))) {
          // the letter count replaces a picture-match count of the same row, so nothing is counted twice
          if (!e || !tpls.has(e) || !found.has(e)) continue;
          found.delete(e); for (let i = devices.length - 1; i >= 0; i--) if (devices[i]!.entry === e) devices.splice(i, 1);
        }
        for (const l of lettered) {
          const e = atk.entries[l.key]; if (!e) continue;
          by.set(e, (by.get(e) ?? 0) + l.kind.at.length);
          if (e.sel && !vecs.has(e)) put(e, pageOf.get(l.kind)!, l.kind.at);
        }
        for (const n of named) {
          const e = picOf.get(n.key); if (!e) continue;
          by.set(e, (by.get(e) ?? 0) + n.kind.at.length);
          for (const a of n.alts) { const ae = picOf.get(a); if (ae) alt.set(e, (alt.get(e) ?? new Set()).add(ae.name)); }
          if (e.sel && !vecs.has(e)) put(e, pageOf.get(n.kind)!, n.kind.at);
        }
        if (by.size) notes.push(`The legend is drawn as a picture, so symbols were grouped by their exact drawing on the plans and named by look: ${[...by].map(([e, n]) => `${n} as "${e.name}"${alt.get(e)?.size ? ` (or ${[...alt.get(e)!].slice(0, 2).map((x) => `"${x}"`).join(", ")})` : ""}`).join("; ")}. Check the names on the plan before pricing.`);
        else notes.push("The legend is drawn as a picture and no plan symbols could be matched to it; use Auto count on one symbol instead.");
      }
      const rows: AtkResult["rows"] = [];
      const keep = new Set<AtkEntry>();
      for (const e of picked) {
        const n = (found.get(e) ?? []).reduce((a, h) => a + h.pts.length, 0);
        if (n > 400) rows.push({ name: e.name, count: 0, note: `${n} matches: too generic a shape to trust, left out` });
        else { rows.push({ name: e.name, count: n }); if (n) keep.add(e); }
      }
      // Circuit labels and runs, sheet by sheet.
      const groups: { page: number; panel: string; circuit: number | null; devices: Pt[] }[] = [], allLabeled: ReturnType<typeof attachLabels> = [];
      const runsAll: { page: number; run: ReturnType<typeof proposeRuns>["runs"][number] }[] = [], noPanel = new Set<string>();
      for (let pg = 1; pg <= pageCount; pg++) {
        const here = devices.filter((d) => d.page === pg && keep.has(d.entry)); if (!here.length) continue;
        const boxes = await pageBoxes(pg).catch(() => [] as TBox[]);
        const lab = attachLabels(here.map((d) => d.at), boxes); allLabeled.push(...lab);
        const m = new Map<string, Pt[]>();
        lab.forEach((l) => { if (!l.label) return; for (const c of l.label.circuits) { const k = `${l.label.panel}#${c}`; m.set(k, [...(m.get(k) ?? []), l.at]); } });
        const gs = [...m.entries()].map(([k, ds]) => { const [panel, c] = k.split("#"); return { panel: panel!, circuit: Number(c), devices: ds }; });
        for (const g of gs) groups.push({ page: pg, ...g });
        const spots = panelSpots(boxes, gs.map((g) => g.panel));
        const { runs, noPanel: np } = proposeRuns(gs, spots);
        runs.forEach((run) => runsAll.push({ page: pg, run })); np.forEach((n) => noPanel.add(`${n} (page ${pg})`));
      }
      const sum = circuitSummary(allLabeled);
      const conduit = atk.useSpec && atk.specs ? applySpecToLabel(atk.conduit, atk.specs) : atk.conduit;
      const unscaled = [...new Set(runsAll.filter((r) => !t.feetPerUnit[r.page]).map((r) => r.page))];
      apply((x) => {
        let tk = x; const add: Measurement[] = [];
        const parL = ensureLayer(tk, "Auto takeoff", "#64748b"); tk = parL.takeoff;
        picked.filter((e) => keep.has(e)).forEach((e, i) => {
          const col = COLORS[i % COLORS.length]!, r = ensureLayer(tk, e.name, col, parL.layerId); tk = r.takeoff;
          for (const h of found.get(e) ?? []) for (const c of h.pts) add.push({ id: newId("m"), layerId: r.layerId, kind: "count", shape: "point", page: h.page, label: e.name, pts: [c], color: col, lineWidth: 2, symbol: { shape: "ring", size: 10 } });
        });
        if (runsAll.length) {
          const r = ensureLayer(tk, "Proposed runs", "#d97706", parL.layerId); tk = r.takeoff;
          for (const { page, run } of runsAll) add.push({ id: newId("m"), layerId: r.layerId, kind: "length", shape: "polyline", page, label: conduit, pts: run.pts, color: "#d97706", lineWidth: 2, comment: `${run.panel} circuit ${run.circuit ?? ""}: ${run.devices} device(s), proposed route` });
        }
        return finishAuto(tk, add, add.find((m) => m.kind === "count")?.page ?? 1);
      });
      if (atk.useSpec && atk.specs?.strapFt) setPipeSet((p) => ({ ...p, strapSpacingFt: atk.specs!.strapFt! }));
      if (atk.useSpec && atk.specs && conduit !== atk.conduit) notes.push(`Spec raised the default conduit from ${atk.conduit} to ${conduit}.`);
      setAtk((a) => a && ({ ...a, result: { rows, circuits: sum.rows, unlabeled: sum.unlabeled, runs: runsAll.length, runUnits: runsAll.reduce((n, r) => n + r.run.length, 0), noPanel: [...noPanel], unscaled, notes } }));
      say(`Auto takeoff done: ${rows.reduce((n, r) => n + r.count, 0)} device(s), ${runsAll.length} proposed run(s). Everything is on layers you can switch off; Undo (Ctrl+Z) removes it all.`);
    } catch { say("Auto takeoff couldn't finish on this file."); }
    setBusy(false);
  };
  const doSearch = async () => {
    const q = query.trim(); if (!doc || !q) return;
    setBusy(true); const out: { page: number; rects: Rect[] }[] = []; let anyText = false;
    for (let pg = 1; pg <= pageCount; pg++) {
      try { const b = await pageBoxes(pg); if (b.length) anyText = true; const r = searchBoxes(b, q); if (r.length) out.push({ page: pg, rects: r }); } catch { /* skip page */ }
    }
    setHits(out); setSearched(q); setBusy(false);
    const first = out.find((h) => h.page >= page) ?? out[0];
    if (first) goPage(first.page); else say(anyText ? `"${q}" wasn't found in the sheets' text.` : "These sheets have no text to search (they're scans).");
  };
  const addBookmark = () => {
    if (!doc) return;
    const name = prompt("Bookmark name", `Page ${page}`); if (!name || !name.trim()) return;
    apply((x) => ({ ...x, bookmarks: [...(x.bookmarks ?? []), { id: newId("b"), name: name.trim(), page }] }));
    setLeftTab("bookmarks");
  };
  // the page strip opens by itself only when there is more than one sheet to pick from
  useEffect(() => { if (simple && doc && pageCount > 1 && window.innerWidth >= 1000) setLeftTab((v) => v ?? "pages"); }, [doc, pageCount]); // eslint-disable-line react-hooks/exhaustive-deps
  const run = (cmd: Command) => {
    if (cmd.startsWith("tool:")) {
      if (simple && window.innerWidth < 760) { setLeftTab(null); setRightTab(null); } // on a phone a panel would cover the sheet
      const id = cmd.slice(5), d = TOOL_BY_ID[id];
      if (id === "select" || id === "pan" || id === "calibrate" || id === "capture" || id === "eraser" || id === "overlayalign" || d) {
        setTool(id); setDraft([]); penRef.current = null; setSnapHit(null); countLabel.current = null;
        if (id !== "select" && !(d && preset && presetFits(preset, d))) setPreset(null);
      }
      return;
    }
    switch (cmd) {
      case "array": openArray(); break;
      case "palette": setPalette(true); break;
      case "page:next": goPage(page + 1); break;
      case "page:prev": goPage(page - 1); break;
      case "page:first": goPage(1); break;
      case "page:last": goPage(pageCount); break;
      case "zoom:in": zoomBy(1.25); break;
      case "zoom:out": zoomBy(0.8); break;
      case "zoom:fit": if (scroller.current) { const z = fitWidthZoom(scroller.current.clientWidth, pageSize.w); anchor.current = { zoom: z, scrollLeft: 0, scrollTop: 0 }; setZoom(z); } break;
      case "wheel:toggle": setWheel({ mode: nextWheel(wheelMode) }); break;
      case "undo": setHist(undoH); break;
      case "redo": setHist(redoH); break;
      case "delete": if (selIds.length) removeIds(selIds); break;
      case "copy": copySel(); break;
      case "cut": if (copySel()) removeIds(selIds); break;
      case "paste": pasteAt(); break;
      case "select:all": setTool("select"); setSelIds(mine.filter((m) => layerVisible(t, m.layerId)).map((m) => m.id)); break;
      case "group": groupSel(); break;
      case "ungroup": ungroupSel(); break;
      case "search": setLeftTab("search"); setTimeout(() => document.getElementById("search-q")?.focus(), 30); break;
      case "save": if (doc) { download("takeoff.json", JSON.stringify(t, null, 1)); say("Saved takeoff.json to your downloads. (It is also saved in this browser as you work.)"); } break;
      case "export:pdf": void exportPdf(); break;
      case "export:pdflayers": void exportPdf(true); break;
      case "autotags": void autoTags(); break;
      case "roundsyms": void roundSyms(); break;
      case "oneline": void oneLine(); break;
      case "panels": void panelScheds(); break;
      case "idlabels": void idLabels(); break;
      case "autotakeoff": setRightTab("autotk"); break;
      case "resi": setRightTab("resi"); break;
      case "comm": setRightTab("comm"); break;
      case "strut": if (doc) setRightTab("strut"); else void strutSheet(); break;
      case "import:annots": void importAnnots(); break;
      case "export:preconexa": exportPreconexa(); break;
      case "export:preconexa-file": exportPreconexaFile(); break;
      case "ocr:page": void ocrPage(); break;
      case "copy:pages": copyToPages(); break;
      case "doc:extract": void docOp("extract"); break;
      case "doc:delete": void docOp("delete"); break;
      case "doc:rotate": void docOp("rotate"); break;
      case "doc:stamp": void docOp("stamp"); break;
      case "doc:merge": mergeIn.current?.click(); break;
      case "compare:open": cmpIn.current?.click(); break;
      case "compare:close": setCmp(null); break;
      case "tab:next": case "tab:prev": { const i = tabs.findIndex((x) => x.key === fileKey); if (tabs.length > 1 && i >= 0) switchTab(tabs[(i + (cmd === "tab:next" ? 1 : tabs.length - 1)) % tabs.length].key); break; }
      case "snap:toggle": setSnapOn(!snapOn); say(snapOn ? "Snap off. Click exactly where you want points." : "Snap on: ends, centers, midpoints and edges."); break;
      case "duplicate": duplicate(null); break;
      case "lock:toggle": toggleLock(null); break;
      case "backspace-point": setDraft((d) => d.slice(0, -1)); break;
      case "finish": finish(); break;
      case "cancel": if (ctx) setCtx(null); else if (resi.doing || comm.doing) { resi.cancel(); comm.cancel(); } else if (drag.current) dragCancel(); else if (draft.length || capRect) { setDraft([]); setCapRect(null); } else if (auto) { setAuto(null); autoRef.current = null; } else if (selIds.length && tool === "select") setSelIds([]); else { setTool("select"); setPreset(null); countLabel.current = null; } break;
    }
  };
  const arm = (p: ToolPreset) => { setPreset(p); setTool(toolForPreset(p.kind, p.shape).id); setDraft([]); };

  // keyboard (re-bound every render so handlers see current state)
  useEffect(() => {
    const typing = (el: EventTarget | null) => el instanceof HTMLElement && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT");
    const down = (e: KeyboardEvent) => {
      if (typing(e.target)) return;
      if (e.key === " ") { e.preventDefault(); setSpaceDown(true); return; }
      if (/^[[\]{}]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey && rightTab !== "resi" && rightTab !== "comm" && turnMarks((/[\]}]/.test(e.key) ? 1 : -1) * (e.shiftKey ? 15 : 90))) { e.preventDefault(); return; }
      const cmd = commandForKey(e);
      if (cmd) { e.preventDefault(); run(cmd); }
    };
    const up = (e: KeyboardEvent) => { if (e.key === " ") setSpaceDown(false); };
    window.addEventListener("keydown", down); window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); };
  });

  // wheel (needs a non-passive listener to prevent default scrolling)
  useEffect(() => {
    const s = scroller.current; if (!s) return;
    const onWheel = (e: WheelEvent) => {
      const a = resolveWheel(wheelMode, e, wheel.zoomIn);
      e.preventDefault();
      if (a.type === "scroll") { const k = e.deltaMode === 1 ? 16 : 1; if (e.shiftKey) s.scrollLeft += (e.deltaY || e.deltaX) * k; else { s.scrollTop += e.deltaY * k; s.scrollLeft += e.deltaX * k; } return; }
      if (a.type === "zoom") { const r = s.getBoundingClientRect(); zoomBy(a.factor, e.clientX - r.left, e.clientY - r.top); return; }
      const r = stepAccumulator(wheelAcc.current, e.deltaY); wheelAcc.current = r.acc;
      if (r.step) goPage(page + r.step);
    };
    s.addEventListener("wheel", onWheel, { passive: false });
    return () => s.removeEventListener("wheel", onWheel);
  });

  // ---- panning: middle button (wheel press), Space+drag, or Pan tool ----
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const s = scroller.current; if (!s) return;
    if (e.button === 1 || (e.button === 0 && (spaceDown || tool === "pan"))) {
      e.preventDefault();
      panStart.current = { x: e.clientX, y: e.clientY, sl: s.scrollLeft, st: s.scrollTop, moved: false };
      s.setPointerCapture(e.pointerId); setPanning(true);
    }
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = panStart.current, s = scroller.current; if (!p || !s) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) p.moved = true;
    s.scrollLeft = p.sl - dx; s.scrollTop = p.st - dy;
  };
  const endPan = () => { setPanning(false); setTimeout(() => { panStart.current = null; }, 0); };

  // ---- selection helpers ----
  const sel = t.measurements.find((m) => m.id === selected) ?? null;
  const patchSel = (patch: Partial<Measurement>) => { if (selected) patchM(selected, patch); };
  const addToChest = (m: Measurement, setId: string) => {
    setChest(addTool(chest, setId, { name: m.label, kind: m.kind, shape: shapeOf(m), depth: m.depth, text: m.text, color: colorOf(m), lineWidth: m.lineWidth ?? 2, label: m.label, layerName: layerOf(m.layerId)?.name, symbol: m.symbol }));
    setLeftTab("chest");
  };

  const cursorStyle = panning ? "grabbing" : spaceDown || tool === "pan" ? "grab" : tool === "select" ? "default" : "crosshair";
  const summary = useMemo(() => summarize(t), [t]);
  const scaleLabel = fpu ? (SCALE_PRESETS.find((p) => Math.abs(presetFeetPerUnit(p.feetPerPaperInch) - fpu) < 1e-6)?.label ?? `${(fpu * 72).toFixed(2)} ft per paper inch`) : "Not calibrated";
  const geo = geoVer >= 0 ? geoCache.current.get(page) : undefined;
  const snapLabel = !snapOn ? "off" : !geo ? "reading drawing…" : geo.size === 0 ? "markups only (no vector lines on this sheet)" : `on · ${geo.size.toLocaleString()} edges`;
  const allPageList = () => Array.from({ length: pageCount }, (_, i) => i + 1);
  const loadTakeoff = async (f: File) => {
    try {
      const o = JSON.parse(await f.text()) as Partial<Takeoff>;
      if (!Array.isArray(o.layers) || !o.layers.length || !Array.isArray(o.measurements) || typeof o.feetPerUnit !== "object" || !o.feetPerUnit) throw new Error("bad");
      const next = o as Takeoff; if (next.photo) next.photo = cleanPhoto(next.photo) ?? undefined; if (next.arc) next.arc = cleanStudy(next.arc) ?? undefined; if (next.strut) next.strut = { assemblies: cleanAssemblies(next.strut.assemblies), addToPdf: next.strut.addToPdf !== false };
      apply(() => next); setActiveLayer(next.layers[0].id); setSelected(null);
    } catch { alert("That file isn't a Preconexa takeoff (.json) file."); }
  };

  // ---- scale: typed input and auto-detect from the sheet's text ----
  const runDetect = async (pg: number) => {
    const p = await doc!.getPage(pg);
    const tc = await p.getTextContent();
    const items = tc.items.map((i) => ("str" in i ? i.str : ""));
    const vp = p.getViewport({ scale: 1 });
    const r = detectScales(items);
    const pos = tc.items.flatMap((i) => ("str" in i && "transform" in i ? [{ str: i.str, x: i.transform[4] as number, y: vp.height - (i.transform[5] as number) }] : []));
    return { cands: r.candidates, nts: r.nts, noText: items.join("").trim().length === 0, info: sheetInfo(vp.width, vp.height), plan: planScale(pos) };
  };
  useEffect(() => {
    if (!doc || !fileKey || fpu != null) return;
    const key = `${fileKey}#${page}`;
    if (autoTried.current.has(key)) return;
    autoTried.current.add(key);
    let dead = false, done = false;
    (async () => {
      try {
        const r = await runDetect(page);
        done = true; if (dead) return;
        setDetect({ page, cands: r.cands, nts: r.nts, noText: r.noText });
        if (r.cands.length === 1 && r.info.trusted && !r.nts) {
          const c = r.cands[0];
          apply((x) => (x.feetPerUnit[page] != null ? x : setScale(x, [page], presetFeetPerUnit(c.feetPerPaperInch), `auto-detected "${c.text}"`)));
          setMsg(`Page ${page}: scale set to ${c.text} from the sheet's text. Check it against a known dimension.`);
        } else if (r.cands.length > 1 && r.plan && r.info.trusted && !r.nts) {
          const c = r.plan;
          apply((x) => (x.feetPerUnit[page] != null ? x : setScale(x, [page], presetFeetPerUnit(c.feetPerPaperInch), `auto-detected "${c.text}" beside the floor plan title`)));
          setMsg(`Page ${page}: this sheet prints several scales. Using ${c.text}, the one beside the floor plan's title. Check it against a known dimension.`);
        } else if (r.cands.length > 0) { setRightTab("qty"); setMsg(`Page ${page}: found ${r.cands.length > 1 ? "several scales" : "a scale on a reduced or not-to-scale sheet"}. Pick the right one in the Measurements panel.`); }
      } catch { done = true; }
    })();
    return () => { dead = true; if (!done) autoTried.current.delete(key); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, page, fileKey, fpu]);
  const detectNow = async () => {
    if (!doc) return; setBusy(true);
    try { const r = await runDetect(page); setDetect({ page, cands: r.cands, nts: r.nts, noText: r.noText }); if (!r.cands.length) setMsg(r.noText ? "This sheet has no readable text (it's probably a scan). Type the scale or calibrate instead." : "No scale found in this sheet's text. Type it or calibrate."); }
    catch { setMsg("Couldn't read this page's text."); }
    setBusy(false);
  };
  const scanAll = async () => {
    if (!doc) return; setBusy(true);
    const hits: { page: number; c: ScaleCandidate }[] = []; let multi = 0, none = 0;
    for (let pg = 1; pg <= pageCount; pg++) {
      if (t.feetPerUnit[pg] != null) continue;
      try { const r = await runDetect(pg); if (r.cands.length === 1 && r.info.trusted && !r.nts) hits.push({ page: pg, c: r.cands[0] }); else if (r.cands.length > 1) multi++; else none++; } catch { none++; }
    }
    apply((x) => hits.reduce((acc, h) => (acc.feetPerUnit[h.page] != null ? acc : setScale(acc, [h.page], presetFeetPerUnit(h.c.feetPerPaperInch), `auto-detected "${h.c.text}"`)), x));
    setBusy(false);
    setMsg(`Scan finished: scale set on ${hits.length} page(s); ${multi} had several scales (set those by hand); ${none} had none.`);
  };
  const useCandidate = (c: ScaleCandidate) => { apply((x) => setScale(x, [page], presetFeetPerUnit(c.feetPerPaperInch), `from sheet text "${c.text}"`)); setMsg(`Page ${page}: scale set to ${c.text}.`); };
  const applyTyped = () => {
    const k = parseScaleText(scaleText);
    if (k == null) { setMsg(`Couldn't read "${scaleText}". Try 1/8" = 1'-0", 1/8=1', 1" = 20' or 1:48.`); return; }
    apply((x) => setScale(x, allPages ? allPageList() : [page], presetFeetPerUnit(k), `typed "${scaleText.trim()}"`));
    setMsg(`Scale set to ${scaleText.trim()} on ${allPages ? "all pages" : `page ${page}`}.`); setScaleText("");
  };
  const info = sheetInfo(pageSize.w, pageSize.h);
  const cur = detect && detect.page === page ? detect : null;

  const tb = (icon: IconName, title: string, onClick: () => void, on = false, disabled = false, text?: string) => (
    <button className={"tbtn" + (on ? " on" : "")} title={title} aria-label={title} disabled={disabled} onClick={onClick}><Icon name={icon} />{text}</button>
  );
  const rail = (icon: IconName, title: string, on: boolean, onClick: () => void) => (
    <button className={"tbtn" + (on ? " on" : "")} title={title} aria-label={title} onClick={onClick}><Icon name={icon} /></button>
  );
  const toggle = <K,>(cur: K | null, v: K, set: (x: K | null) => void) => set(cur === v ? null : v);

  const menus: Menu[] = ([
    { label: "File", items: [
      { label: "Open PDFs or pictures…", onClick: () => fileIn.current?.click() }, { label: "Turn a hand drawing into a plan (PDF, DXF)…", onClick: () => setSketchOpen(true) }, { label: "Drafting: draw and edit CAD files (DWG, DXF)…", onClick: () => setCadOpen(true) }, { label: "Load takeoff…", onClick: () => loadIn.current?.click() }, { sep: true, label: "" },
      { label: "Save takeoff (JSON)", shortcut: "Ctrl+S", disabled: !doc, onClick: () => run("save") },
      { label: "Export PDF with markups…", disabled: !doc || busy, onClick: () => run("export:pdf") },
      { label: "Export PDF with switchable layers…", disabled: !doc || busy, onClick: () => run("export:pdflayers") },
      { label: "Auto takeoff: legend symbols, circuits, runs and specs…", disabled: !doc, onClick: () => run("autotakeoff") },
      { label: "Residential layout: rooms, devices, circuits, panel…", disabled: !doc, onClick: () => run("resi") },
      { label: "Commercial layout: rooms, devices, three-phase panels, transformers…", disabled: !doc, onClick: () => run("comm") },
      { label: "Photometrics…", onClick: () => setStudy("photo") }, { label: "Arc flash study and labels…", onClick: () => setStudy("arc") }, { label: "Strut: trapezes, racks, and stands you build…", onClick: () => run("strut") },
      { label: "Auto-count tags from the sheet text…", disabled: !doc || busy, onClick: () => run("autotags") },
      { label: "Count round symbols on this sheet", disabled: !doc || busy, onClick: () => run("roundsyms") },
      { label: "Read the one-line on this sheet (breakers, feeders, loads)", disabled: !doc || busy, onClick: () => run("oneline") },
      { label: "Read the panel schedules on this sheet (breakers and circuits)", disabled: !doc || busy, onClick: () => run("panels") },
      { label: "Label measured runs with IDs and lengths (this sheet)", disabled: !doc || busy, onClick: () => run("idlabels") },
      { label: "Project pipe footage", disabled: !doc, onClick: () => setRightTab("pipe") },
      { label: "Import markups already in this PDF", disabled: !doc || busy, onClick: () => run("import:annots") },
      { label: "Send to Preconexa", disabled: !doc, onClick: () => run("export:preconexa") },
      { label: "Save Preconexa file (JSON)", disabled: !doc, onClick: () => run("export:preconexa-file") },
      { label: "Close this tab", disabled: !doc, onClick: () => closeTab(fileKey) },
      { label: "Next tab", shortcut: "Ctrl+Alt+→", disabled: tabs.length < 2, onClick: () => run("tab:next") }, { label: "Previous tab", shortcut: "Ctrl+Alt+←", disabled: tabs.length < 2, onClick: () => run("tab:prev") },
      { label: "Read this scanned sheet (OCR)", disabled: !doc || busy, onClick: () => run("ocr:page") },
      { label: "Overlay sheets…", disabled: !doc, onClick: () => setRightTab("compare") }, { label: "Close overlay", disabled: !cmp, onClick: () => run("compare:close") },
      { label: "Export summary (CSV)", disabled: !doc, onClick: () => download("takeoff-summary.csv", summaryCsv(t)) },
      { label: "Fill starter prices", disabled: !doc, onClick: fillStarterPrices },
      { label: "Export every markup (CSV)", disabled: !doc, onClick: () => download("takeoff-detail.csv", toCsv(t)) },
      { label: "Auto count beta: summary", onClick: autoLogSummary },
      { label: "Auto count beta: export log (CSV)", onClick: () => { const l = store.get<AutoCountEntry[]>(AUTOLOG_KEY) ?? []; if (!l.length) say("No auto count runs logged yet."); else download("autocount-beta-log.csv", logCsv(l)); } } ] },
    { label: "Edit", items: [
      { label: "Undo", shortcut: "Ctrl+Z", disabled: !canUndo(hist), onClick: () => run("undo") }, { label: "Redo", shortcut: "Ctrl+Y", disabled: !canRedo(hist), onClick: () => run("redo") },
      { sep: true, label: "" }, { label: "Copy", shortcut: "Ctrl+C", disabled: !selected, onClick: () => run("copy") }, { label: "Cut", shortcut: "Ctrl+X", disabled: !selected, onClick: () => run("cut") },
      { label: "Paste", shortcut: "Ctrl+V", onClick: () => run("paste") }, { label: "Select all on this page", shortcut: "Ctrl+A", disabled: !doc, onClick: () => run("select:all") },
      { label: "Group", shortcut: "Ctrl+G", disabled: selIds.length < 2, onClick: () => run("group") }, { label: "Ungroup", shortcut: "Ctrl+Shift+G", disabled: !selected, onClick: () => run("ungroup") },
      { sep: true, label: "" }, { label: "Find text…", shortcut: "Ctrl+F", disabled: !doc, onClick: () => run("search") }, { label: "Eraser", shortcut: "Shift+E", checked: tool === "eraser", onClick: () => run("tool:eraser") },
      { sep: true, label: "" }, { label: "Copy to other pages…", disabled: !selected, onClick: () => run("copy:pages") }, { label: "Duplicate selected", shortcut: "Ctrl+D", disabled: !selected, onClick: () => run("duplicate") },
      { label: "Array selected…", disabled: !selected, onClick: () => run("array") },
      { label: "Lock / unlock selected", shortcut: "Ctrl+L", disabled: !selected, onClick: () => run("lock:toggle") }, { label: "Delete selected", shortcut: "Del", disabled: !selected, onClick: () => run("delete") } ] },
    { label: "View", items: [
      { label: "Zoom in", shortcut: "+", onClick: () => run("zoom:in") }, { label: "Zoom out", shortcut: "-", onClick: () => run("zoom:out") }, { label: "Fit width", shortcut: "Ctrl+0", onClick: () => run("zoom:fit") },
      { sep: true, label: "" }, { label: "Mouse wheel zooms", checked: wheelMode === "zoom", onClick: () => setWheel({ mode: "zoom" }) }, { label: "Mouse wheel changes pages", checked: wheelMode === "page", shortcut: "W", onClick: () => setWheel({ mode: "page" }) }, { label: "Mouse wheel scrolls the sheet", checked: wheelMode === "scroll", onClick: () => setWheel({ mode: "scroll" }) },
      { label: "Rolling down zooms in", checked: wheel.zoomIn === "down", onClick: () => setWheel({ zoomIn: "down" }) }, { label: "Rolling up zooms in (AutoCAD style)", checked: wheel.zoomIn === "up", onClick: () => setWheel({ zoomIn: "up" }) },
      { sep: true, label: "" }, { label: "Snap to edges and centers", shortcut: "S", checked: snapOn, onClick: () => run("snap:toggle") },
      { label: "Snap to endpoints", checked: snapOpts.end, onClick: () => setSnapOpts({ ...snapOpts, end: !snapOpts.end }) }, { label: "Snap to centers", checked: snapOpts.center, onClick: () => setSnapOpts({ ...snapOpts, center: !snapOpts.center }) },
      { label: "Snap to midpoints", checked: snapOpts.mid, onClick: () => setSnapOpts({ ...snapOpts, mid: !snapOpts.mid }) }, { label: "Snap to edges", checked: snapOpts.edge, onClick: () => setSnapOpts({ ...snapOpts, edge: !snapOpts.edge }) },
      { sep: true, label: "" }, { label: "Full toolbars (every tool at once)", checked: !simple, onClick: () => setUi(simple ? "full" : "simple") }, { sep: true, label: "" }, { label: "Left panel", checked: leftTab !== null, onClick: () => setLeftTab(leftTab ? null : "pages") }, { label: "Right panel", checked: rightTab !== null, onClick: () => setRightTab(rightTab ? null : "props") } ] },
    { label: "Document", items: [
      { label: "Extract pages to a new PDF…", disabled: !doc || busy, onClick: () => run("doc:extract") }, { label: "Delete pages (saves a new PDF)…", disabled: !doc || busy, onClick: () => run("doc:delete") },
      { label: "Rotate pages (saves a new PDF)…", disabled: !doc || busy, onClick: () => run("doc:rotate") }, { label: "Merge another PDF onto the end…", disabled: !doc || busy, onClick: () => run("doc:merge") },
      { label: "Add header / footer / page numbers…", disabled: !doc || busy, onClick: () => run("doc:stamp") } ] },
    { label: "Page", items: [
      { label: "Next page", shortcut: "Ctrl+→", onClick: () => run("page:next") }, { label: "Previous page", shortcut: "Ctrl+←", onClick: () => run("page:prev") },
      { label: "First page", shortcut: "Home", onClick: () => run("page:first") }, { label: "Last page", shortcut: "End", onClick: () => run("page:last") } ] },
    { label: "Markup", items: [
      { label: "Select", shortcut: "V", checked: tool === "select", onClick: () => run("tool:select") }, { label: "Pan", shortcut: "Shift+V", checked: tool === "pan", onClick: () => run("tool:pan") }, { sep: true, label: "" },
      ...TOOLS.filter((x) => x.group === "markup").map((x) => ({ label: x.label, shortcut: tkey(x), checked: tool === x.id, onClick: () => run(`tool:${x.id}`) })),
      { sep: true, label: "" }, { label: "Array selected…", disabled: !selected, onClick: () => run("array") }, { label: "Capture symbol from print", shortcut: "Shift+S", onClick: () => run("tool:capture") } ] },
    { label: "Measure", items: [
      ...TOOLS.filter((x) => x.group === "measure").map((x) => ({ label: x.label, shortcut: tkey(x), checked: tool === x.id, onClick: () => run(`tool:${x.id}`) })),
      { sep: true, label: "" }, { label: "Calibrate…", shortcut: "Shift+Alt+K", onClick: () => run("tool:calibrate") }, { label: "Scale and quantities", onClick: () => setRightTab("qty") },
      { label: "Apply scale to all pages", checked: allPages, onClick: () => setAllPages(!allPages) },
      { sep: true, label: "" }, { label: "Show measurement text on the drawing", checked: showLabels, onClick: () => setShowLabels(!showLabels) },
      { label: "Dynamic Fill cuts out columns and islands", checked: dynIslands, onClick: () => setDynIslands(!dynIslands) },
      { label: "Show the PDF's own markups", checked: !hideNative, onClick: () => setHideNative(!hideNative) },
      { label: "Ask for a label after each measurement", checked: askLabel, onClick: () => setAskLabel(!askLabel) } ] },
    { label: "Tools", items: [
      { label: "Tool Chest", onClick: () => setLeftTab("chest") }, { label: "Layers", onClick: () => setLeftTab("layers") }, { label: "Bookmarks", onClick: () => setLeftTab("bookmarks") }, { label: "Spaces (per room totals)", onClick: () => setRightTab("spaces") }, { label: "Compare revisions", onClick: () => setRightTab("compare") }, { label: "Make links from printed web addresses", disabled: !doc, onClick: () => void makeUrlLinks() }, { label: "Page thumbnails", onClick: () => setLeftTab("pages") }, { label: "All markups", onClick: () => setRightTab("markups") } ] },
    { label: "Help", items: [{ label: "Search every command", shortcut: "Ctrl+K", onClick: () => run("palette") }, { label: "Keyboard shortcuts", onClick: () => setRightTab("keys") }] },
  ] as Menu[]).map((m) => ({ ...m, items: m.items.filter((i) => i.sep || inTrade(i.label)) }));

  const paletteOwn: PaletteItem[] = [
    ...TOOLS.map((x): PaletteItem => ({ id: `t-${x.id}`, label: `${x.group === "measure" ? "Measure" : "Draw"}: ${x.label}`, hint: tkey(x), run: () => run(`tool:${x.id}`) })),
    { id: "sel", label: "Select tool", hint: "V", run: () => run("tool:select") }, { id: "pan", label: "Pan tool", hint: "Shift+V", run: () => run("tool:pan") },
    { id: "cal", label: "Calibrate the page scale", hint: "Shift+Alt+K", run: () => run("tool:calibrate") },
    { id: "scale", label: "Scale: type it or pick it", hint: "Measurements panel", run: () => setRightTab("qty") },
    { id: "det", label: "Scale: detect from page text", run: () => { setRightTab("qty"); void detectNow(); } },
    { id: "scan", label: "Scale: scan all pages", run: () => { setRightTab("qty"); void scanAll(); } },
    { id: "cap", label: "Capture a symbol from the print", hint: "Shift+S", run: () => run("tool:capture") },
    { id: "era", label: "Eraser tool", hint: "Shift+E", run: () => run("tool:eraser") }, { id: "cp", label: "Copy", hint: "Ctrl+C", run: () => run("copy") }, { id: "ct", label: "Cut", hint: "Ctrl+X", run: () => run("cut") },
    { id: "ps", label: "Paste", hint: "Ctrl+V", run: () => run("paste") }, { id: "sa", label: "Select all on this page", hint: "Ctrl+A", run: () => run("select:all") },
    { id: "gr", label: "Group selected", hint: "Ctrl+G", run: () => run("group") }, { id: "ug", label: "Ungroup selected", hint: "Ctrl+Shift+G", run: () => run("ungroup") },
    { id: "find", label: "Find text in the sheets", hint: "Ctrl+F", run: () => run("search") }, { id: "bm", label: "Bookmark this page", run: addBookmark }, { id: "ul", label: "Make links from printed web addresses", run: () => void makeUrlLinks() },
    { id: "pdf", label: "Export PDF with markups", run: () => run("export:pdf") },
    { id: "ima", label: "Import markups already in this PDF", run: () => run("import:annots") },
    { id: "xpc", label: "Send to Preconexa", run: () => run("export:preconexa") },
    { id: "xpf", label: "Save Preconexa file (JSON)", run: () => run("export:preconexa-file") },
    { id: "ocr", label: "Read this scanned sheet (OCR)", run: () => run("ocr:page") },
    { id: "autotakeoff", label: "Auto takeoff: legend symbols, circuits, runs and specs", run: () => run("autotakeoff") }, { id: "photometrics", label: "Photometrics: footcandles, IES files, lighting report", run: () => setStudy("photo") }, { id: "arcflash", label: "Arc flash: fault current, incident energy, labels", run: () => setStudy("arc") }, { id: "strut", label: "Strut: trapeze hangers, wall racks, box stands, strut builder, cut list", run: () => run("strut") }, { id: "cad", label: "Drafting: draw, open and save CAD files (DXF)", run: () => setCadOpen(true) }, { id: "sketch", label: "Turn a hand drawing into a plan (PDF, DXF for AutoCAD)", run: () => setSketchOpen(true) }, { id: "resi", label: "Residential layout: rooms, devices, circuits, panel", run: () => run("resi") }, { id: "comm", label: "Commercial layout: rooms, devices, three-phase panels, transformers, one-line", run: () => run("comm") }, { id: "autotags", label: "Auto-count tags from the sheet text", run: () => run("autotags") }, { id: "roundsyms", label: "Count round symbols on this sheet (receptacles, J-boxes, rough-ins)", run: () => run("roundsyms") }, { id: "oneline", label: "Read the one-line: breakers, feeders and loads", run: () => run("oneline") }, { id: "panels", label: "Read panel schedules: breakers and circuits", run: () => run("panels") }, { id: "idlabels", label: "Label measured runs with IDs and lengths", run: () => run("idlabels") }, { id: "pdflayers", label: "Export PDF with switchable layers", run: () => run("export:pdflayers") }, { id: "pipe", label: "Project pipe footage", run: () => setRightTab("pipe") },
    { id: "cp", label: "Copy selected markups to other pages (same spot)", run: () => run("copy:pages") }, { id: "cmp", label: "Overlay sheets (compare revisions)", run: () => setRightTab("compare") },
    { id: "ext", label: "Extract pages to a new PDF", run: () => run("doc:extract") }, { id: "dpg", label: "Delete pages (new PDF)", run: () => run("doc:delete") }, { id: "rot", label: "Rotate pages (new PDF)", run: () => run("doc:rotate") },
    { id: "mrg", label: "Merge another PDF", run: () => run("doc:merge") }, { id: "hdr", label: "Add header / footer / page numbers", run: () => run("doc:stamp") },
    { id: "spc", label: "Show Spaces totals", run: () => setRightTab("spaces") }, { id: "cost", label: "Enter unit costs (Measurements panel)", run: () => setRightTab("qty") },
    { id: "arr", label: "Array the selected markup", run: () => run("array") }, { id: "dup", label: "Duplicate selected", hint: "Ctrl+D", run: () => run("duplicate") },
    { id: "lock", label: "Lock or unlock selected", hint: "Ctrl+L", run: () => run("lock:toggle") }, { id: "del", label: "Delete selected", hint: "Del", run: () => run("delete") },
    { id: "snap", label: "Snap on / off", hint: "S", run: () => run("snap:toggle") }, { id: "wheel", label: "Mouse wheel: zoom, change pages or scroll", hint: "W", run: () => run("wheel:toggle") },
    { id: "fit", label: "Fit page width", hint: "Ctrl+0", run: () => run("zoom:fit") }, { id: "zi", label: "Zoom in", hint: "+", run: () => run("zoom:in") }, { id: "zo", label: "Zoom out", hint: "-", run: () => run("zoom:out") },
    { id: "undo", label: "Undo", hint: "Ctrl+Z", run: () => run("undo") }, { id: "redo", label: "Redo", hint: "Ctrl+Y", run: () => run("redo") },
    { id: "open", label: "Open a PDF", run: () => fileIn.current?.click() }, { id: "save", label: "Save takeoff (JSON)", hint: "Ctrl+S", run: () => run("save") },
    { id: "csv1", label: "Export summary (CSV)", run: () => download("takeoff-summary.csv", summaryCsv(t)) }, { id: "csv2", label: "Export every markup (CSV)", run: () => download("takeoff-detail.csv", toCsv(t)) }, { id: "acsum", label: "Auto count beta: summary", run: autoLogSummary },
    { id: "chest", label: "Show the Tool Chest", run: () => setLeftTab("chest") }, { id: "layers", label: "Show layers", run: () => setLeftTab("layers") }, { id: "pages", label: "Show page thumbnails", run: () => setLeftTab("pages") },
    { id: "keys", label: "Keyboard shortcuts", run: () => setRightTab("keys") },
    { id: "labels", label: "Show or hide measurement text", run: () => setShowLabels(!showLabels) },
  ];

  const field = (label: string, el: JSX.Element) => <div className="field"><span>{label}</span>{el}</div>;
  const propsPanel = sel ? (
    <>
      <label style={{ display: "block", marginBottom: 6 }}><input type="checkbox" checked={!!sel.locked} onChange={() => toggleLock(sel.id)} /> Locked (can't be moved, edited or deleted)</label>
      <fieldset disabled={!!sel.locked} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
      {field("Label", <input value={sel.label} onChange={(e) => patchSel({ label: e.target.value })} />)}
      {field("Layer", <select value={sel.layerId} onChange={(e) => patchSel({ layerId: e.target.value })}>{t.layers.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>)}
      {field("Color", <input type="color" value={colorOf(sel)} onChange={(e) => patchSel({ color: e.target.value })} />)}
      {sel.kind === "count" && sel.symbol?.std && field("Turn", <span style={{ display: "inline-flex", gap: 4 }}><button className="btn" title="[" onClick={() => turnMarks(-90)}>⟲ 90°</button><button className="btn" title="]" onClick={() => turnMarks(90)}>⟳ 90°</button></span>)}
      {field("Line", <input type="number" min={1} max={12} value={sel.lineWidth ?? 2} onChange={(e) => patchSel({ lineWidth: Number(e.target.value) })} />)}
      {["text", "callout", "note", "cloud", "typewriter", "stamp"].includes(sel.shape ?? "") && field("Text", <textarea rows={3} value={sel.text ?? ""} onChange={(e) => patchSel({ text: e.target.value })} />)}
      {sel.shape === "link" && field("Goes to", <input value={sel.text ?? ""} placeholder="page 5, or www.example.com" onChange={(e) => patchSel({ text: e.target.value })} />)}
      {sel.shape === "link" && <button className="btn" style={{ marginBottom: 6 }} onClick={() => openLink(sel)}><Icon name="link" size={16} />Open link</button>}
      {sel.shape === "viewport" && field("Scale in box", <b>{sel.text}</b>)}
      {sel.groupId && <p className="muted" style={{ margin: "4px 0" }}>Part of a group. <button className="btn" onClick={ungroupSel}>Ungroup</button></p>}
      {sel.kind === "volume" && field("Depth (ft)", <input type="number" min={0} step={0.05} value={sel.depth ?? ""} onChange={(e) => patchSel({ depth: Number(e.target.value) > 0 ? Number(e.target.value) : undefined })} />)}
      {sel.kind !== "markup" && sel.kind !== "count" && <label style={{ display: "block", margin: "4px 0" }}><input type="checkbox" checked={!sel.hideLabel} onChange={() => patchSel({ hideLabel: !sel.hideLabel })} /> Show measurement text</label>}
      {sel.kind !== "markup" && field("Status", <select value={sel.status ?? ""} onChange={(e) => patchSel({ status: e.target.value || undefined })}><option value="">(none)</option>{STATUSES.map((x) => <option key={x}>{x}</option>)}</select>)}
      {field("Comment", <input value={sel.comment ?? ""} placeholder="note for the list" onChange={(e) => patchSel({ comment: e.target.value || undefined })} />)}
      {sel.kind === "area" && <label style={{ display: "block", margin: "4px 0" }}><input type="checkbox" checked={!!sel.isSpace} onChange={() => patchSel({ isSpace: !sel.isSpace })} /> This is a room / zone (Space)</label>}
      {sel.symbol && field("Size", <input type="number" min={4} max={80} value={sel.symbol.size} onChange={(e) => patchSel({ symbol: { ...sel.symbol!, size: Number(e.target.value) } })} />)}
      {sel.kind !== "markup" && field("Quantity", <b>{(() => { const q = quantity(sel, scaleFor(t, sel)); return q == null ? (sel.kind === "volume" && sel.depth == null ? "Needs depth" : "Needs calibration") : `${q.toFixed(2)} ${UNITS[sel.kind]}`; })()}</b>)}
      {field("Page", <span>{sel.page}</span>)}
      </fieldset>
      <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>
        <select className="btn" value="" onChange={(e) => { if (e.target.value) addToChest(sel, e.target.value); }}><option value="">Add to Tool Chest…</option>{chest.sets.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        <button className="btn" disabled={!!sel.locked} onClick={() => run("delete")}><Icon name="trash" size={16} />Delete</button>
      </div>
    </>
  ) : <p className="muted">Select a markup to see and change its properties. Press <b>V</b>, then click one on the print. Drag a box around several to select them together, or hold Shift and click.</p>;
  const multiPanel = (
    <>
      <p style={{ marginTop: 0 }}><b>{selIds.length}</b> markups selected</p>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
        <button className="btn" onClick={groupSel}><Icon name="group" size={16} />Group</button>
        <button className="btn" onClick={ungroupSel}>Ungroup</button>
        <button className="btn" onClick={() => toggleLock(null)}><Icon name="lock" size={16} />Lock / unlock</button>
        <button className="btn" onClick={() => run("copy")}>Copy</button>
        <button className="btn" onClick={() => duplicate(null)}>Duplicate</button>
        <button className="btn" onClick={() => setArrayOpen(true)}><Icon name="array" size={16} />Array…</button>
        <button className="btn" onClick={() => removeIds(selIds)}><Icon name="trash" size={16} />Delete</button>
      </div>
      {field("Status", <select value="" onChange={(e) => { if (e.target.value) patchMany(selIds, { status: e.target.value === "-" ? undefined : e.target.value }); }}><option value="">Set all to…</option><option value="-">(none)</option>{STATUSES.map((x) => <option key={x}>{x}</option>)}</select>)}
      {field("Layer", <select value="" onChange={(e) => { if (e.target.value) patchMany(selIds, { layerId: e.target.value }); }}><option value="">Move all to…</option>{t.layers.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>)}
      {field("Color", <input type="color" value="#2563eb" onChange={(e) => patchMany(selIds, { color: e.target.value })} />)}
      {field("Line", <input type="number" min={1} max={12} placeholder="all" onChange={(e) => { if (Number(e.target.value) > 0) patchMany(selIds, { lineWidth: Number(e.target.value) }); }} />)}
    </>
  );

  const qtyPanel = (
    <>
      <h4 className="sec" style={{ marginTop: 0 }}>Scale · page {page}</h4>
      <div style={{ marginBottom: 6 }}><b>{scaleLabel}</b>{t.scaleNote?.[page] ? <span className="muted"> · {t.scaleNote[page]}</span> : null}</div>
      <div className="snaprow">
        <input placeholder={`Type a scale, e.g. 1/8" = 1'-0"`} value={scaleText} onChange={(e) => setScaleText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") applyTyped(); }} />
        <button className="btn" disabled={!doc || !scaleText.trim()} onClick={applyTyped}>Set</button>
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 6 }}>
        <button className="btn" disabled={!doc || busy} onClick={() => void detectNow()}>Detect from page text</button>
        <button className="btn" disabled={!doc || busy} onClick={() => void scanAll()}>{busy ? "Scanning…" : "Scan all pages"}</button>
      </div>
      {cur && cur.cands.length > 0 && <div style={{ marginBottom: 6 }}><div className="muted">Scales found on this sheet:</div>
        {cur.cands.map((c) => <div key={c.text} className="cand"><b className="grow">{c.text}</b><span className="muted">×{c.count}</span><button className="btn" onClick={() => useCandidate(c)}>Use</button></div>)}</div>}
      {cur && cur.cands.length === 0 && <p className="muted" style={{ margin: "0 0 6px" }}>{cur.noText ? "No readable text on this sheet (likely a scan). Type the scale or calibrate." : "No scale found in the sheet's text."}</p>}
      {cur?.nts && <div className="note">This sheet mentions “not to scale”. Don't trust a printed scale here; calibrate against a known dimension.</div>}
      {doc && <p className="muted" style={{ margin: "0 0 6px" }}>Sheet: {info.label}</p>}
      {doc && !info.trusted && <div className="note">This looks like a reduced print. Printed scales are only right at full size, so calibrate against a known dimension.</div>}
      {msg && <div className="note">{msg}</div>}
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <button className="btn" onClick={() => run("tool:calibrate")}><Icon name="calibrate" size={16} />Calibrate</button>
        <select className="btn" value="" onChange={(e) => { const p = SCALE_PRESETS.find((x) => x.label === e.target.value); if (p) apply((x) => setScale(x, allPages ? allPageList() : [page], presetFeetPerUnit(p.feetPerPaperInch))); }}>
          <option value="">Standard scale…</option>{SCALE_PRESETS.map((p) => <option key={p.label}>{p.label}</option>)}
        </select>
      </div>
      <label style={{ display: "block", margin: "6px 0" }}><input type="checkbox" checked={allPages} onChange={(e) => setAllPages(e.target.checked)} /> Apply scale to all pages</label>
      <p className="muted" style={{ margin: 0 }}>Standard scales assume the sheet prints full size. Calibrating against a known dimension is the safest check.</p>
      <h4 className="sec">Quantities</h4>
      {summary.length === 0 ? <p className="muted">Nothing measured yet.</p> :
        <table className="qty"><thead><tr><th>Layer</th><th>Item</th><th>#</th><th>Qty</th><th>Unit $</th><th>Total $</th></tr></thead>
          <tbody>{summary.map((r, i) => { const e = extended(t, r); return <tr key={i}><td>{r.layer}</td><td>{r.label}</td><td>{r.items}</td><td>{r.qty == null ? "uncalibrated" : `${r.qty.toFixed(1)} ${r.unit}`}</td>
            <td><CostInput value={t.costs?.[costKey(r.label)]} onCommit={(v) => apply((x) => { const c = { ...(x.costs ?? {}) }; if (v == null) delete c[costKey(r.label)]; else c[costKey(r.label)] = v; return { ...x, costs: c }; })} /></td>
            <td>{e == null ? "" : e.toFixed(2)}</td></tr>; })}
            {t.costs && Object.keys(t.costs).length > 0 && <tr><td colSpan={5}><b>Total</b></td><td><b>{summary.reduce((n, r) => n + (extended(t, r) ?? 0), 0).toFixed(2)}</b></td></tr>}</tbody></table>}
      <div style={{ marginTop: 8, display: "flex", gap: 6, flexWrap: "wrap" }}><button className="btn" disabled={!doc} onClick={() => download("takeoff-summary.csv", summaryCsv(t))}><Icon name="download" size={16} />Export CSV</button>
        {!TRADE && <button className="btn" disabled={!summary.length} onClick={fillStarterPrices}>Fill starter prices</button>}</div>
    </>
  );

  const countNo = useMemo(() => {
    const seen = new Map<string, number>(), no = new Map<string, number>();
    for (const m of t.measurements) if (m.kind === "count") { const k = `${m.layerId}|${m.label}`, n = (seen.get(k) ?? 0) + 1; seen.set(k, n); no.set(m.id, n); }
    return no;
  }, [t.measurements]);
  const countRows = useMemo(() => {
    const rows = new Map<string, { label: string; sample: Measurement; here: number; total: number }>();
    for (const m of t.measurements) if (m.kind === "count") {
      const k = `${m.layerId}|${m.label}`, r = rows.get(k) ?? { label: m.label, sample: m, here: 0, total: 0 };
      r.total += m.pts.length; if (m.page === page) r.here += m.pts.length; rows.set(k, r);
    }
    return [...rows.values()];
  }, [t.measurements, page]);
  const armCount = (m: Measurement) => { countLabel.current = m.label; arm({ id: newId("tp"), name: m.label, kind: "count", shape: shapeOf(m), color: colorOf(m), lineWidth: m.lineWidth ?? 2, label: m.label, layerName: layerOf(m.layerId)?.name, symbol: m.symbol }); say(`Counting "${m.label}". Click each one. Esc stops.`); };
  const [pipeSet, setPipeSet] = useState<PipeSettings>(DEFAULT_PIPE);
  const pipeRows = projectPipe(t, pipeSet);
  const pipeNum = (k: keyof PipeSettings, label: string) => <label className="tb-text" style={{ display: "block", marginBottom: 4 }}>{label} <input type="number" min={0} step="any" style={{ width: 64 }} value={pipeSet[k]} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v) && v >= 0) setPipeSet({ ...pipeSet, [k]: v }); }} /></label>;
  const autoTakeoffPanel = (() => {
    const a = atk ?? atkInit, set = (patch: Partial<typeof atkInit>) => setAtk({ ...a, ...patch });
    return (
      <>
        <p className="muted">Reads the symbol legend, counts each ticked symbol on the plan sheets, reads circuit labels next to devices, and proposes conduit runs from each panel. Everything lands on its own layers as a draft to check. Needs sheets with real text (scans need OCR first).</p>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
          <button className="btn" disabled={!doc || busy} onClick={() => void readLegend()}>1. Read the legend</button>
          <label className="btn">2. Add a spec book (optional)<input type="file" accept="application/pdf,.pdf" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void loadSpecBook(f); }} /></label>
          <button className="btn" disabled={!doc || busy || !a.entries.some((e) => e.sel)} onClick={() => void runAutoTakeoff()}>3. Run auto takeoff</button>
        </div>
        <label className="tb-text" style={{ display: "block", marginBottom: 4 }}>Only these pages (blank = all plan sheets) <input style={{ width: 90 }} value={a.pages} onChange={(e) => set({ pages: e.target.value })} placeholder="e.g. 5-12" /></label>
        <label className="tb-text" style={{ display: "block", marginBottom: 8 }}>Default conduit for proposed runs <input style={{ width: 90 }} value={a.conduit} onChange={(e) => set({ conduit: e.target.value })} /></label>
        {a.specs && <div style={{ marginBottom: 8 }}>
          <label className="tb-text"><input type="checkbox" checked={a.useSpec} onChange={(e) => set({ useSpec: e.target.checked })} /> Follow {a.specName}</label>
          {a.specs.rules.length ? <table className="qty"><thead><tr><th>Rule found</th><th>From the spec</th></tr></thead><tbody>{a.specs.rules.map((r, i) => <tr key={i}><td>{r.kind === "minConduit" ? `Minimum conduit ${r.value}"` : r.kind === "strap" ? `Support every ${r.value} ft` : r.kind === "minWire" ? `Minimum wire ${r.value}` : `${r.value} for ${r.where}`}</td><td style={{ fontSize: 11 }}>{r.source.slice(0, 160)}</td></tr>)}</tbody></table> : <p className="muted">No rules found.</p>}
        </div>}
        {a.entries.length > 0 && <table className="qty"><thead><tr><th /><th>Legend row</th><th>Sheet</th></tr></thead><tbody>{a.entries.map((e, i) => <tr key={i}><td><input type="checkbox" checked={e.sel} onChange={(ev) => set({ entries: a.entries.map((x, j) => j === i ? { ...x, sel: ev.target.checked } : x) })} /></td><td title={e.desc}>{e.name}</td><td>{e.page}</td></tr>)}</tbody></table>}
        {a.result && <>
          <h4 style={{ margin: "10px 0 4px" }}>Counted</h4>
          <table className="qty"><tbody>{a.result.rows.map((r, i) => <tr key={i}><td>{r.name}</td><td><b>{r.count}</b></td><td style={{ fontSize: 11 }}>{r.note ?? ""}</td></tr>)}</tbody></table>
          <h4 style={{ margin: "10px 0 4px" }}>Circuits read from the labels</h4>
          {a.result.circuits.length ? <table className="qty"><thead><tr><th>Panel</th><th>Circuit</th><th>Devices</th></tr></thead><tbody>{a.result.circuits.map((c, i) => <tr key={i}><td>{c.panel}</td><td>{c.circuit}</td><td>{c.devices}</td></tr>)}</tbody></table> : <p className="muted">No circuit labels were found beside the devices.</p>}
          <p className="muted">{a.result.unlabeled} counted device(s) had no circuit label nearby, so they are not in any run.</p>
          <p className="muted"><b>{a.result.runs}</b> proposed run(s){a.result.unscaled.length ? "" : `, about ${(a.result.runUnits).toFixed(0)} page units`}. Set each page's scale so the footage appears in Pipe footage.{a.result.unscaled.length ? ` No scale on page(s) ${a.result.unscaled.join(", ")}.` : ""}</p>
          {a.result.noPanel.length > 0 && <p className="muted">Panel not drawn on the same sheet, so no run: {a.result.noPanel.join(", ")}.</p>}
          {a.result.notes.map((n, i) => <p key={i} className="muted">{n}</p>)}
        </>}
        <p className="muted">Runs are proposed in right angles from the panel through each circuit's devices, nearest first. They are a draft estimate, not the installed route. Delete or edit any before you rely on the footage.</p>
      </>
    );
  })();
  const pipePanel = (
    <>
      <p className="muted">Projects the conduit footage you measured: add drops/risers and waste, then see sticks, couplings and straps. A length counts as pipe if its label names a conduit type or size (3/4" EMT) or it sits on a layer named Conduit, Pipe, Raceway, Feeder or Duct. Hidden layers are left out.</p>
      {pipeNum("wastePct", "Waste %")}{pipeNum("dropsPerRun", "Drops per run")}{pipeNum("dropFt", "Feet per drop")}{pipeNum("stickFt", "Stick length (ft)")}{pipeNum("strapSpacingFt", "Strap every (ft)")}{pipeNum("strapsPerEnd", "Extra straps per end")}
      {pipeRows.length === 0 ? <p className="muted">No pipe measured yet. Draw a length markup and label it like 3/4" EMT.</p> :
        <table className="qty"><thead><tr><th>Pipe</th><th>Runs</th><th>Measured</th><th>+ Drops</th><th>+ Waste</th><th>Projected</th><th>Sticks</th><th>Couplings</th><th>Straps</th></tr></thead>
          <tbody>{pipeRows.map((r) => <tr key={r.key}><td>{r.size === "size not set" ? r.type : `${r.size}" ${r.type}`}{r.unscaled ? <span title="Runs on a sheet with no scale are left out"> ⚠ {r.unscaled} no scale</span> : null}</td><td>{r.runs}</td><td>{r.measuredLf.toFixed(0)}</td><td>{r.dropLf.toFixed(0)}</td><td>{r.wasteLf.toFixed(0)}</td><td><b>{r.projectedLf.toFixed(0)} LF</b></td><td>{r.sticks}</td><td>{r.couplings}</td><td>{r.straps}</td></tr>)}</tbody></table>}
      <div style={{ marginTop: 8 }}><button className="btn" disabled={!pipeRows.length} onClick={() => download("pipe-footage.csv", pipeCsv(pipeRows, pipeSet))}><Icon name="download" size={16} />Export pipe CSV</button></div>
      <p className="muted">Drops, waste and strap spacing are estimating allowances you can change, not code rules.</p>
    </>
  );
  const countsPanel = (
    <>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
        <button className="btn" onClick={() => run("tool:count")}><Icon name="count" size={16} />Start a new count</button>
        <label className="tb-text"><input type="checkbox" checked={showNums} onChange={(e) => setShowNums(e.target.checked)} /> number each mark</label>
      </div>
      {countRows.length === 0 ? <p className="muted">Nothing counted yet. Press <b>6</b> (or Shift+Alt+C), name what you're counting, then click each one. Or arm a symbol from the Tool Chest.</p> :
        <table className="qty"><thead><tr><th>Item</th><th>Page {page}</th><th>All pages</th><th /></tr></thead>
          <tbody>{countRows.map((r) => <tr key={r.sample.layerId + r.label}><td>{r.label}</td><td>{r.here}</td><td><b>{r.total}</b></td><td><button className="btn" title="Keep counting this item" onClick={() => armCount(r.sample)}>+ Count</button></td></tr>)}</tbody></table>}
      <p className="muted">Each click adds one. Undo (Ctrl+Z) removes the last one. Select a mark and press Delete to remove it. Totals also appear in the Measurements panel and the CSV.</p>
    </>
  );
  const [filter, setFilter] = useState("");
  const rowsAll = useMemo(() => markupRows(t), [t]);
  const fl = filter.toLowerCase();
  const shownRows = sortRows(fl ? rowsAll.filter((r) => `${r.label} ${r.comment} ${r.status} ${r.layer}`.toLowerCase().includes(fl)) : rowsAll, sortKey, sortDir);
  const sortBy = (k: SortKey) => { if (k === sortKey) setSortDir(sortDir === 1 ? -1 : 1); else { setSortKey(k); setSortDir(1); } };
  const th = (k: SortKey, text: string) => <th style={{ cursor: "pointer", userSelect: "none" }} onClick={() => sortBy(k)}>{text}{sortKey === k ? (sortDir === 1 ? " ▲" : " ▼") : ""}</th>;
  const markupsPanel = (
    <>
      <input className="tb-input" style={{ width: "100%", marginBottom: 6, textAlign: "left", padding: "0 6px" }} placeholder="Filter by name, comment, status, layer…" value={filter} onChange={(e) => setFilter(e.target.value)} />
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 6 }}>
        <label><input type="checkbox" checked={groupBy} onChange={(e) => setGroupBy(e.target.checked)} /> group by item</label>
        <button className="btn" disabled={!shownRows.length} onClick={() => download("markups-list.csv", rowsCsv(shownRows))}><Icon name="download" size={16} />CSV</button>
      </div>
      {groupBy ? (
        <table className="qty"><thead><tr><th>Item</th><th>#</th><th>Qty</th><th>Pages</th></tr></thead>
          <tbody>{groupRows(shownRows.filter((r) => r.kind !== "markup")).map((g) => <tr key={g.kind + g.label}><td>{g.label}</td><td>{g.items}</td><td>{g.qty == null ? "—" : `${g.qty.toFixed(1)} ${g.unit}`}</td><td>{g.pages.slice(0, 6).join(", ")}{g.pages.length > 6 ? "…" : ""}</td></tr>)}</tbody></table>
      ) : (
        <table className="qty"><thead><tr>{th("label", "Name")}{th("page", "Pg")}{th("qty", "Qty")}{th("status", "Status")}</tr></thead>
          <tbody>{shownRows.map((r) => <tr key={r.id} style={{ cursor: "pointer", background: selIds.includes(r.id) ? "#dbeafe" : undefined }} title={r.comment || r.layer}
            onClick={() => { const pg = r.page; goPage(pg); setTimeout(() => setSelected(r.id), 0); setTool("select"); }}>
            <td>{r.locked ? "🔒 " : ""}{r.label}</td><td>{r.page}</td><td>{r.qty == null ? "—" : r.qty.toFixed(1)}</td><td>{r.status}</td></tr>)}</tbody></table>
      )}
      {t.measurements.length === 0 && <p className="muted">No markups yet.</p>}
      <p className="muted">Click a heading to sort. Set status and comments in Properties.</p>
    </>
  );
  const spaceRows = useMemo(() => spaceReport(t), [t]);
  const spacesPanel = (
    <>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
        <button className="btn" onClick={() => run("tool:space")}><Icon name="space" size={16} />Draw a space</button>
        <button className="btn" disabled={!spaceRows.length} onClick={() => download("spaces.csv", spacesCsv(t))}><Icon name="download" size={16} />CSV</button>
      </div>
      {spaceRows.length === 0 ? <p className="muted">No spaces yet. Draw a Space around a room or zone (or right-click an area and choose "Make this a space"). Counts, lengths and areas inside it are then totaled per room.</p> :
        <table className="qty"><thead><tr><th>Space</th><th>Item</th><th>Qty</th></tr></thead>
          <tbody>{spaceRows.map((r, i) => <tr key={i}><td>{r.space}{r.page !== 1 ? ` (p${r.page})` : ""}</td><td>{r.label}</td><td>{r.qty == null ? "uncal." : `${r.qty.toFixed(1)} ${r.unit}`}</td></tr>)}</tbody></table>}
      <p className="muted">An item belongs to the smallest space that contains its center. Long runs that cross rooms count in one room.</p>
    </>
  );
  const colorSel = (v: OverlayColor, on: (c: OverlayColor) => void) => (
    <select value={v} onChange={(e) => on(e.target.value as OverlayColor)}>
      <option value="red">Red</option><option value="blue">Blue</option><option value="green">Green</option><option value="orange">Orange</option><option value="purple">Purple</option><option value="orig">Original colors</option>
    </select>);
  const otherTabs = tabs.filter((x) => x.key !== fileKey);
  const comparePanel = !cmp ? (
    <>
      <p className="muted" style={{ marginTop: 0 }}>Overlay two sheets, like Bluebeam's Overlay Pages. The other sheet is drawn in a color over this one, so anything that changed stands out. Use it for old and new revisions, or architectural over electrical.</p>
      {otherTabs.length > 0 && <>
        <div className="muted" style={{ margin: "6px 0 4px" }}>Overlay a print that's open in another tab:</div>
        <div style={{ display: "flex", flexDirection: "column", gap: 4, marginBottom: 8 }}>
          {otherTabs.map((x) => <button key={x.key} className="btn" style={{ textAlign: "left", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} disabled={!doc} onClick={() => overlayTab(x.key)}><Icon name="compare" size={16} />{x.name}</button>)}
        </div></>}
      <button className="btn" disabled={!doc} onClick={() => run("compare:open")}><Icon name="compare" size={16} />Pick another PDF file…</button>
    </>
  ) : (
    <>
      <p style={{ marginTop: 0 }}>Overlaying: <b>{cmp.name}</b></p>
      {field("Overlay color", colorSel(cmp.color, (c) => setCmp({ ...cmp, color: c })))}
      {field("This sheet's color", colorSel(cmp.base, (c) => setCmp({ ...cmp, base: c })))}
      {field("Blend", <select value={cmp.blend} onChange={(e) => setCmp({ ...cmp, blend: e.target.value as "multiply" | "normal" })} title="Multiply keeps both sheets' ink visible. Normal puts the overlay on top."><option value="multiply">Both sheets show through</option><option value="normal">Overlay on top</option></select>)}
      {field("Strength", <input type="range" min={0.2} max={1} step={0.05} value={cmp.op} onChange={(e) => setCmp({ ...cmp, op: Number(e.target.value) })} />)}
      {field("Other sheet's page offset", <input type="number" value={cmp.off} onChange={(e) => setCmp({ ...cmp, off: Number(e.target.value) || 0 })} title="0 = same page number. +1 if the other file's page is one later." />)}
      {field("Size", <input type="number" step={0.01} min={0.1} max={10} value={cmp.sc} onChange={(e) => setCmp({ ...cmp, sc: Math.max(0.1, Number(e.target.value) || 1) })} title="1 = same size. Use if the other sheet was printed at a different size." />)}
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", margin: "8px 0" }}>
        <button className="btn" onClick={() => setCmp({ ...cmp, vis: !cmp.vis })}>{cmp.vis ? "Hide overlay" : "Show overlay"}</button>
        <button className="btn" onClick={() => run("tool:overlayalign")}>Align by 2 points</button>
        <button className="btn" onClick={() => setCmp({ ...cmp, dx: 0, dy: 0, sc: 1 })}>Reset alignment</button>
      </div>
      <div style={{ display: "flex", gap: 4, marginBottom: 8 }}>
        <button className="btn" onClick={() => setCmp({ ...cmp, dx: cmp.dx - 1 })}>◀</button><button className="btn" onClick={() => setCmp({ ...cmp, dx: cmp.dx + 1 })}>▶</button>
        <button className="btn" onClick={() => setCmp({ ...cmp, dy: cmp.dy - 1 })}>▲</button><button className="btn" onClick={() => setCmp({ ...cmp, dy: cmp.dy + 1 })}>▼</button>
      </div>
      <button className="btn" onClick={() => setCmp(null)}>Close overlay</button>
      <p className="muted">For Align: click a feature on this sheet, then the same feature on the overlay. Sheets must be the same scale (or set Size).</p>
    </>
  );

  const [openLayer, setOpenLayer] = useState<string | null>(null);
  /** Go to a markup: change page, centre it, select it. */
  const jumpTo = (m: Measurement) => {
    goPage(m.page); setSelected(m.id);
    const p0 = m.pts[0]; if (!p0) return;
    setTimeout(() => { const sc = scroller.current; if (sc) { sc.scrollLeft = Math.max(0, p0.x * zoom - sc.clientWidth / 2); sc.scrollTop = Math.max(0, p0.y * zoom - sc.clientHeight / 2); } }, 60);
  };
  const setLayer = (id: string, patch: Partial<Takeoff["layers"][number]>) => apply((x) => ({ ...x, layers: x.layers.map((y) => (y.id === id ? { ...y, ...patch } : y)) }));
  const addSubLayer = (parentId: string | undefined) => {
    if (parentId && layerDepth(t, parentId) + 1 >= MAX_LAYER_DEPTH) { setMsg(`Layers can go ${MAX_LAYER_DEPTH} levels deep.`); return; }
    const name = prompt(parentId ? "Sub-layer name" : "Layer name"); if (!name) return;
    const id = newId("l");
    apply((x) => ({ ...x, layers: [...x.layers.map((y) => (y.id === parentId ? { ...y, collapsed: false } : y)), { id, name, color: COLORS[x.layers.length % COLORS.length], visible: true, ...(parentId ? { parentId } : {}) }] }));
    setActiveLayer(id);
  };
  const renumber = (layerId: string, start = 1) => apply((x) => {
    const items = layerItems(x, layerId); const seqs = new Map(items.map((m, i) => [m.id, start + i]));
    return { ...x, measurements: x.measurements.map((m) => (seqs.has(m.id) ? { ...m, seq: seqs.get(m.id) } : m)) };
  });
  const layersPanel = (
    <>
      {layerTree(t).map(({ layer: l, depth, hasKids }) => {
        const n = layerItems(t, l.id).length, open = openLayer === l.id;
        return (
          <div key={l.id}>
            <div className={"row" + (activeLayer === l.id ? " on" : "")} style={{ paddingLeft: 4 + depth * 14 }}>
              <button className="tbtn" title={hasKids ? (l.collapsed ? "Expand" : "Collapse") : "No sub-layers"} disabled={!hasKids} onClick={() => setLayer(l.id, { collapsed: !l.collapsed })}>{hasKids ? (l.collapsed ? "▸" : "▾") : "·"}</button>
              <input type="checkbox" checked={l.visible} title="Show / hide (with everything inside it)" onChange={() => setLayer(l.id, { visible: !l.visible })} />
              <span style={{ color: l.color }}>■</span>
              <span className="grow" style={{ cursor: "pointer" }} title="Click to draw on this layer and list its items" onClick={() => { setActiveLayer(l.id); setOpenLayer(open ? null : l.id); }}>{l.name}{activeLayer === l.id ? " (active)" : ""}</span>
              <span className="muted">{n}</span>
              <button className="tbtn" title="Add a sub-layer inside this layer" onClick={() => addSubLayer(l.id)}><Icon name="plus" size={16} /></button>
              <button className="tbtn" title="Delete layer, its sub-layers and their markups" onClick={() => { if (t.layers.length > 1 && confirm(`Delete layer "${l.name}", its sub-layers and ${n} markup(s)?`)) { const nt = deleteLayer(t, l.id); apply(() => nt); setActiveLayer(nt.layers[0].id); if (openLayer === l.id) setOpenLayer(null); } }}><Icon name="trash" size={16} /></button>
            </div>
            {open && (
              <div style={{ margin: "2px 0 8px", paddingLeft: 10 + depth * 14, borderLeft: "2px solid " + l.color }}>
                <div className="muted" style={{ margin: "2px 0" }}>{n} item(s) in {layerItems(t, l.id).length ? "this layer and its sub-layers" : "this layer"}. Click one to jump to it.</div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 4 }}>
                  <button className="btn" onClick={() => { const v = prompt("Number the items starting at", "1"); if (v && +v > 0) renumber(l.id, Math.floor(+v)); }}>Renumber…</button>
                  <button className="btn" onClick={() => { const it = layerItems(t, l.id).filter((m) => !m.seq); if (it.length) { let k = nextSeq(t, l.id); const ids = new Map(it.map((m) => [m.id, k++])); apply((x) => ({ ...x, measurements: x.measurements.map((m) => (ids.has(m.id) ? { ...m, seq: ids.get(m.id) } : m)) })); } }}>Number the rest</button>
                </div>
                {layerItems(t, l.id).map((m) => (
                  <div key={m.id} className={"row" + (selIds.includes(m.id) ? " on" : "")} style={{ alignItems: "flex-start" }}>
                    <input style={{ width: 38 }} type="number" title="Item number (edit to renumber)" value={m.seq ?? ""} onChange={(e) => patchM(m.id, { seq: e.target.value ? Math.max(1, Math.floor(+e.target.value)) : undefined })} />
                    <span className="grow" style={{ cursor: "pointer" }} onClick={() => jumpTo(m)} title="Jump to this item on the sheet">
                      {m.label || m.kind}<span className="muted"> · p{m.page}{m.layerId !== l.id ? " · " + (layerOf(m.layerId)?.name ?? "") : ""}</span>
                      {m.comment ? <div className="muted">{m.comment}</div> : null}
                    </span>
                    <select title="Status" value={m.status ?? ""} onChange={(e) => patchM(m.id, { status: e.target.value || undefined })}><option value="">–</option>{STATUSES.map((x) => <option key={x} value={x}>{x}</option>)}</select>
                    <button className="tbtn" title="Add / edit a note" onClick={() => { const c = prompt("Note for this item", m.comment ?? ""); if (c !== null) patchM(m.id, { comment: c || undefined }); }}>✎</button>
                  </div>))}
              </div>)}
          </div>);
      })}
      <button className="btn" style={{ marginTop: 8 }} onClick={() => addSubLayer(undefined)}><Icon name="plus" size={16} />New layer</button>
    </>
  );

  const searchPanel = (
    <>
      <div className="snaprow">
        <input id="search-q" placeholder="Search the sheets' text" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void doSearch(); }} />
        <button className="btn" disabled={!doc || busy || !query.trim()} onClick={() => void doSearch()}>{busy ? "…" : "Find"}</button>
      </div>
      {searched && <p className="muted" style={{ margin: "4px 0" }}>{hits.length ? `"${searched}" on ${hits.length} page(s), ${hits.reduce((n, h) => n + h.rects.length, 0)} match(es).` : `No matches for "${searched}".`}</p>}
      {hits.map((h) => <div key={h.page} className={"row" + (h.page === page ? " on" : "")} style={{ cursor: "pointer" }} onClick={() => goPage(h.page)}><span className="grow">Page {h.page}</span><span className="muted">{h.rects.length}</span></div>)}
      <div style={{ marginTop: 8, display: "flex", gap: 6, flexWrap: "wrap" }}>
        <button className="btn" disabled={!doc} onClick={() => void makeUrlLinks()}><Icon name="link" size={16} />Make links from web addresses on this page</button>
        {searched && <button className="btn" onClick={() => { setHits([]); setSearched(""); }}>Clear highlights</button>}
      </div>
      <p className="muted">Searches the text built into the PDF. Scanned sheets have none (no OCR).</p>
    </>
  );
  const bookmarksPanel = (
    <>
      <button className="btn" disabled={!doc} onClick={addBookmark}><Icon name="plus" size={16} />Bookmark page {doc ? page : ""}</button>
      {(t.bookmarks ?? []).map((b) => (
        <div key={b.id} className={"row" + (b.page === page ? " on" : "")}>
          <span className="grow" style={{ cursor: "pointer" }} onClick={() => goPage(b.page)}>{b.name}</span><span className="muted">p{b.page}</span>
          <button className="tbtn" title="Delete bookmark" onClick={() => apply((x) => ({ ...x, bookmarks: (x.bookmarks ?? []).filter((y) => y.id !== b.id) }))}><Icon name="trash" size={16} /></button>
        </div>))}
      {!(t.bookmarks ?? []).length && <p className="muted">No bookmarks yet. Use them to jump to key sheets.</p>}
    </>
  );
  const leftTitle = leftTab === "pages" ? "Pages" : leftTab === "chest" ? "Tool Chest" : leftTab === "search" ? "Search" : leftTab === "bookmarks" ? "Bookmarks" : "Layers";
  // ---- residential layout: rooms, devices, circuits, load, panel directory, estimate quantities, chat ----
  const aiWait = useRef(new Map<string, (r: { text?: string; error?: string }) => void>());
  useEffect(() => {
    const po = parentOrigin(window, window, document.referrer);
    if (!po) return;
    const h = (ev: MessageEvent) => {
      const r = acceptAiReply(ev, window.parent, po); if (!r) return;
      const f = aiWait.current.get(r.id); if (f) { aiWait.current.delete(r.id); f(r); }
    };
    window.addEventListener("message", h);
    return () => window.removeEventListener("message", h);
  }, []);
  const askAI = (messages: AiMessage[]) => new Promise<string>((resolve, reject) => {
    const po = parentOrigin(window, window, document.referrer);
    if (!po) { reject(new Error("Open this tool from the Takeoff page inside Preconexa to use the assistant.")); return; }
    const id = newId("ai");
    const timer = setTimeout(() => { aiWait.current.delete(id); reject(new Error("The assistant took too long to answer.")); }, 90000);
    aiWait.current.set(id, (r) => { clearTimeout(timer); if (r.error) reject(new Error(r.error)); else resolve(r.text ?? ""); });
    window.parent.postMessage({ type: AI_REQUEST, id, messages }, po);
  });
  /** The scale printed beside the floor plan's title on this page, if there is one. */
  const printedScale = async (): Promise<{ text: string; feetPerPaperInch: number } | null> => {
    if (!doc) return null;
    const r = await runDetect(page);
    return r.plan ?? (r.cands.length === 1 && !r.nts ? { text: r.cands[0]!.text, feetPerPaperInch: r.cands[0]!.feetPerPaperInch } : null);
  };
  const printedAreaOnSheet = async () => { try { return printedArea((await pageBoxes(page)).map((b) => b.str)); } catch { return null; } };
  const applyPrintedScale = (c: { text: string; feetPerPaperInch: number }) => apply((x) => setScale(x, [page], presetFeetPerUnit(c.feetPerPaperInch), `set to the printed scale "${c.text}"`));
  const lastSheet = useRef<{ im: { w: number; h: number; data: Uint8ClampedArray }; texts: { str: string; x: number; y: number; w: number; h: number }[]; s: number; x0: number; y0: number; ft: number; labels?: AiLabel[]; page?: number; area?: { x0: number; y0: number; x1: number; y1: number } } | null>(null);
  /** Save a picture of each confirmed room's label into the label library, so later plans find it without reading characters or an AI. */
  const learnLabels = (rooms: Room[]): number => {
    const L = lastSheet.current; if (!L) return 0;
    const isWord = (t: string) => /^(treads?|risers?|rises|runs|stairs?|primary|master|guest|dog|great|family|dining|living|mud|pantry|powder|room|walk|in|dinette|nook|bonus|loft|den|car|cov\.?|bath)$/i.test(t) || /^#\d{1,2}$/.test(t) || !!classify(t);
    const add: ReturnType<typeof encodeEntry>[] = [];
    for (const r of rooms) {
      if (/^(new )?room( \d+)?$/i.test(r.name.trim())) continue; // no real name to teach
      const poly = r.poly.map((p) => ({ x: (p.x / L.ft - L.x0) * L.s, y: (p.y / L.ft - L.y0) * L.s }));
      const inPoly = (x: number, y: number) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i]!, b = poly[j]!; if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) c = !c; } return c; };
      const bits = L.texts.filter((t) => inPoly(t.x, t.y) && isWord(t.str.replace(/[^A-Za-z/.#0-9-]/g, "").replace(/^([A-Za-z/.-]+)\d*$/, "$1")));
      // lettering an AI look pointed out: kept as a picture under the name the person confirmed, so the next plan needs no AI for it
      const seen = bits.length ? undefined : L.labels?.find((l) => inPoly(l.at.x, l.at.y));
      if (seen) { add.push(encodeEntry(L.im, { x: seen.box.x - 3, y: seen.box.y - 3, w: seen.box.w + 6, h: seen.box.h + 6 }, L.s, r.name, r.type)); continue; }
      if (!bits.length) continue;
      const tall = Math.max(...bits.map((b) => b.h)); const use = bits.filter((b) => b.h >= tall * 0.6); // the big lettering is the label; small notes are not
      const x0 = Math.min(...use.map((b) => b.x - b.w / 2)) - 3, y0 = Math.min(...use.map((b) => b.y - b.h / 2)) - 3;
      const x1 = Math.max(...use.map((b) => b.x + b.w / 2)) + 3, y1 = Math.max(...use.map((b) => b.y + b.h / 2)) + 3;
      add.push(encodeEntry(L.im, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, L.s, r.name, r.type));
    }
    const ok = add.filter((e): e is NonNullable<typeof e> => !!e);
    if (ok.length) saveLib(addEntries(loadLib(), ok));
    return ok.length;
  };
  /** Door swings drawn on the sheet (a quarter-circle with its leaf) replace the guessed doors, so alarms and switches know where the doors really are. */
  const withDrawnDoors = async (p: { getViewport: (o: { scale: number }) => { transform: unknown }; getOperatorList: (o?: any) => Promise<unknown> }, rooms: Room[], ft: number, say?: (m: string) => void): Promise<Room[]> => {
    try {
      const vt = p.getViewport({ scale: 1 }).transform as unknown as number[];
      const g = extractGeometry((await p.getOperatorList({ annotationMode: pdfjs.AnnotationMode.DISABLE })) as unknown as OpList, pdfjs.OPS as unknown as OpsTable, vt);
      const doors = findDoors(g.arcs, g.segs, ft).map((d) => toFeet(d, ft));
      if (!doors.length) return rooms;
      const out = applyDoors(tidyWalls(fillSwings(rooms, doors)), doors);
      say?.(`Read ${doors.length} doors from the drawn door swings.`);
      return out;
    } catch { return rooms; }
  };
  // The separate drawings on this sheet, largest first, as boxes in page units: where to look when no plan area was set.
  const pageDrawings = async () => {
    const p = await doc!.getPage(page), vp = p.getViewport({ scale: 1 });
    const g = extractGeometry((await p.getOperatorList({ annotationMode: pdfjs.AnnotationMode.DISABLE })) as unknown as OpList, pdfjs.OPS as unknown as OpsTable, vp.transform as number[]);
    return findDrawings(g.segs as [number, number, number, number][], vp.width, vp.height);
  };
  // Reads the sheet's own electrical legend (a ruled table of description, count and symbol), OCRs the words and counts, then finds every copy
  // of each legend symbol on the plan. Returns one entry per legend row: the words, the count the legend states, and where the symbol was found.
  const legendCount = async (): Promise<{ rows: { desc: string; legendCount: number | null; hits: { x: number; y: number; score: number }[] }[]; table: { x: number; y: number; w: number; h: number } } | null> => {
    const p = await doc!.getPage(page), vp = p.getViewport({ scale: 1 });
    const g = extractGeometry((await p.getOperatorList({ annotationMode: pdfjs.AnnotationMode.DISABLE })) as unknown as OpList, pdfjs.OPS as unknown as OpsTable, vp.transform as number[]);
    const tab = findLegendTable(g.segs as [number, number, number, number][]);
    if (!tab) return null;
    const S = 400 / 72, c = document.createElement("canvas"), bx = tab.box;
    c.width = Math.ceil((bx.w + 6) * S); c.height = Math.ceil((bx.h + 6) * S);
    const cx = c.getContext("2d", { willReadFrequently: true })!; cx.fillStyle = "#fff"; cx.fillRect(0, 0, c.width, c.height);
    await p.render({ canvasContext: cx, viewport: p.getViewport({ scale: S }), transform: [1, 0, 0, 1, -(bx.x - 3) * S, -(bx.y - 3) * S], annotationMode: pdfjs.AnnotationMode.DISABLE }).promise;
    const cols = tab.cols, descCol = [cols[0], cols[1]], cntCol = cols.length >= 4 ? [cols[1], cols[2]] : null, symCol = [cols[cols.length - 2], cols[cols.length - 1]];
    const crop = (x0: number, x1: number, y0: number, y1: number) => {
      const w = Math.max(8, Math.round((x1 - x0 - 7.6) * S)), h = Math.max(8, Math.round((y1 - y0 - 3) * S)), o = document.createElement("canvas");
      const pad = 30; o.width = w + pad * 2; o.height = Math.min(h, Math.round(14 * S)) + pad * 2; // the first line of the cell only
      const ox = o.getContext("2d")!; ox.fillStyle = "#fff"; ox.fillRect(0, 0, o.width, o.height);
      ox.drawImage(c, Math.round((x0 + 3.8 - (bx.x - 3)) * S), Math.round((y0 + 1.5 - (bx.y - 3)) * S), w, Math.min(h, Math.round(14 * S)), pad, pad, w, Math.min(h, Math.round(14 * S)));
      return o;
    };
    const jobs: { canvas: HTMLCanvasElement; digits: boolean }[] = [];
    for (const r of tab.rows) { jobs.push({ canvas: crop(descCol[0], descCol[1], r.y0, r.y1), digits: false }); if (cntCol) jobs.push({ canvas: crop(cntCol[0], cntCol[1], r.y0, r.y1), digits: true }); }
    const read = await ocrLines(jobs, (d) => say(`Reading the legend: ${d} of ${jobs.length}…`));
    const geo: Geo = { segs: g.segs as [number, number, number, number][], arcs: g.arcs as [number, number, number, number][], circles: g.circles };
    const skip = [{ x: bx.x - 6, y: bx.y - 6, w: bx.w + 12, h: bx.h + 12 }];
    const rows: { desc: string; legendCount: number | null; hits: { x: number; y: number; score: number }[] }[] = [];
    tab.rows.forEach((r, i) => {
      const desc = read[i * (cntCol ? 2 : 1)] ?? "", n = cntCol ? parseInt(read[i * 2 + 1] ?? "", 10) : NaN;
      if (!desc) return;
      const sym = symbolFromCell({ x: symCol[0], y: r.y0, w: symCol[1] - symCol[0], h: r.y1 - r.y0 }, geo, []);
      const hits = sym ? findVecSymbol(sym, geo, [], { skip }).map((h) => ({ x: h.x, y: h.y, score: h.score })) : [];
      rows.push({ desc, legendCount: Number.isFinite(n) ? n : null, hits });
    });
    return { rows, table: bx };
  };
  const detectRooms = async (o?: { ft?: number; ocr?: boolean; area?: { x0: number; y0: number; x1: number; y1: number }; onStatus?: (m: string) => void; seen?: VisionRoom[]; onDoubts?: (d: Record<string, string[]>) => void }) => {
    // Walk the room labels first: they say where the floor plan is on a busy sheet (a detail drawing at another scale sits beside it) and
    // where each room starts. The plan area is then redrawn at a sharp scale so thin lines and heavy walls can be told apart. The same steps
    // run in the back-test (tools/backtest/rooms.ts), so what is measured there is what runs here.
    const boxes = await pageBoxes(page);
    const ft = o?.ft ?? fpu ?? 1;
    const p = await doc!.getPage(page), base = p.getViewport({ scale: 1 });
    let canvas: HTMLCanvasElement | null = null;
    const render = async (b: { x0: number; y0: number; x1: number; y1: number }, s: number) => {
      const vp = p.getViewport({ scale: s });
      const c = document.createElement("canvas"); c.width = Math.ceil((b.x1 - b.x0) * s); c.height = Math.ceil((b.y1 - b.y0) * s);
      const cx = c.getContext("2d"); if (!cx) throw new Error("no canvas");
      cx.fillStyle = "#fff"; cx.fillRect(0, 0, c.width, c.height);
      await p.render({ canvasContext: cx, viewport: vp, transform: [1, 0, 0, 1, -b.x0 * s, -b.y0 * s] }).promise;
      canvas = c;
      const im = cx.getImageData(0, 0, c.width, c.height);
      return { w: im.width, h: im.height, data: im.data };
    };
    let said = false;
    const extra = async (im: { w: number; h: number; data: Uint8ClampedArray }, texts: { str: string; x: number; y: number; w?: number; h?: number }[], px: { x: number; y: number; w: number; h: number }[], s: number) => {
      // Labels the person confirmed on earlier plans: find them by picture first, so characters and AI are rarely needed.
      const lib = loadLib();
      if (lib.length) {
        const hits = findLabels(im, lib, s);
        for (const h of hits) if (!px.some((r) => Math.abs(r.x + r.w / 2 - h.x) < r.w && Math.abs(r.y + r.h / 2 - h.y) < r.h)) { texts.push({ str: h.str, x: h.x, y: h.y, w: h.w, h: h.h }); px.push({ x: h.x - h.w / 2, y: h.y - h.h / 2, w: h.w, h: h.h }); }
        if (hits.length && !said) o?.onStatus?.(`Found ${hits.length} labels from your saved library.`);
      }
      // Some plans draw their lettering as lines, so the page has no text to read. Read the picture instead when asked, or when too few room names came from real text.
      if (!o?.seen && (o?.ocr || roomSeeds(texts).length < 3) && canvas) {
        if (!said) o?.onStatus?.("Reading the drawn labels. This can take a minute…");
        try {
          // twice: as drawn, then with the drawn lines erased (about 0.2 in and longer), which finds underlined names
          const words = roomLabelWords(await ocrCanvas(canvas, undefined, { linesErased: true, minRun: Math.max(12, Math.round(14.4 * s)) }));
          for (const w of words) {
            const cx = (w.x0 + w.x1) / 2, cy = (w.y0 + w.y1) / 2;
            if (px.some((r) => cx >= r.x && cx <= r.x + r.w && cy >= r.y && cy <= r.y + r.h)) continue; // already real text
            texts.push({ str: w.text.trim(), x: cx, y: cy, w: w.x1 - w.x0, h: w.y1 - w.y0 }); px.push({ x: w.x0, y: w.y0, w: w.x1 - w.x0, h: w.y1 - w.y0 });
          }
          nameLoneNumbers(texts);
        } catch { if (!said) o?.onStatus?.("Could not read the drawn labels; using the plan's own text only."); }
      }
      said = true;
    };
    // A sheet whose notes are real text but whose room names are drawn as lines: the text alone can't say where the floor plan is,
    // so read the whole page's picture once (about 150 dpi) for room names. Asked for by readSheet only when the text names no rooms.
    const locate = boxes.length ? async () => {
      o?.onStatus?.("This sheet's room names are drawn, not typed. Reading the whole page to find the floor plan. This can take a minute…");
      const s = Math.min(150 / 72, 6000 / Math.max(base.width, base.height)), vp = p.getViewport({ scale: s });
      const c = document.createElement("canvas"); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
      const cx = c.getContext("2d"); if (!cx) return [];
      cx.fillStyle = "#fff"; cx.fillRect(0, 0, c.width, c.height);
      await p.render({ canvasContext: cx, viewport: vp }).promise;
      try { return roomLabelWords(await ocrCanvas(c)).map((w) => ({ str: w.text.trim(), x: w.x0 / s, y: w.y0 / s, w: (w.x1 - w.x0) / s, h: (w.y1 - w.y0) / s })); }
      catch { return []; }
    } : undefined;
    // leader arrows from the sheet's drawn lines: a room name set outside its room points at it
    let anchor: ((c: { x: number; y: number }, hw: number, hh: number, push: number) => { x: number; y: number } | null) | undefined;
    let doors: Door[] = [];
    try {
      const vt = p.getViewport({ scale: 1 }).transform as unknown as number[];
      const g = extractGeometry((await p.getOperatorList({ annotationMode: pdfjs.AnnotationMode.DISABLE })) as unknown as OpList, pdfjs.OPS as unknown as OpsTable, vt);
      doors = findDoors(g.arcs, g.segs, ft);
      const leaders = findLeaders(g.segs, 10, 160, 14, g.arcs);
      if (leaders.length) anchor = (c, hw, hh, push) => tipFor(leaders, c, hw, hh, push);
    } catch { /* no vector lines to read: names stay where they are */ }
    const base2 = { boxes, hints: sideCache.current.get(page), page: { w: base.width, h: base.height }, ft, prefs: loadPrefs(), render, extra, anchor, doors };
    // names from an AI look go to the same wall reader; it still sets every room's shape
    const ai = o?.seen && o.area ? await readWithAi({ ...base2, area: o.area }, o.seen) : null;
    if (ai) o?.onDoubts?.(ai.doubts);
    const read = ai ? { ...ai.sheet, rooms: ai.rooms } : await readSheet({ boxes, hints: sideCache.current.get(page), page: { w: base.width, h: base.height }, ft, area: o?.area, prefs: loadPrefs(), render, extra, locate, anchor, doors });
    if (read) {
      if (read.tries > 1) o?.onStatus?.("A room label sat near the edge of the plan area, so I widened the area and read it again.");
      lastSheet.current = { im: { w: read.im.w, h: read.im.h, data: new Uint8ClampedArray(read.im.data) }, texts: (read.texts as AiText[]).filter((t) => !t.ai).map((t) => ({ str: t.str, x: t.x, y: t.y, w: t.w ?? 0, h: t.h ?? 0 })), s: read.s, x0: read.area.x0, y0: read.area.y0, ft, labels: ai?.labels, page, area: read.area };
      return await withDrawnDoors(p, read.rooms, ft, o?.onStatus);
    }
    o?.onStatus?.("No room labels found on this sheet, so the whole page is being used. For better results, use Set plan area around the floor plan and tick the drawn-labels box.");
    const { raster, s } = await renderRaster(page);
    const texts = boxes.map((b) => ({ str: b.str, x: (b.x + b.w / 2) * s, y: (b.y + b.h / 2) * s, w: b.w * s, h: b.h * s }));
    const clean = eraseBoxes(raster, boxes.map((b) => ({ x: b.x * s, y: b.y * s, w: b.w * s, h: b.h * s })));
    const whole = roomsFromSheet(clean, texts, ft / s, { prefs: loadPrefs() }).rooms;
    // a whole sheet with no readable labels (title block, schedules, two drawings) reads as dozens of fake rooms: no house has that many
    if (whole.length > 20 || whole.some((r) => r.poly.reduce((t, p, k) => { const q = r.poly[(k + 1) % r.poly.length]; return t + p.x * q.y - q.x * p.y; }, 0) / 2 > 1500 || r.poly.reduce((t, p, k) => { const q = r.poly[(k + 1) % r.poly.length]; return t + p.x * q.y - q.x * p.y; }, 0) / 2 < -1500)) { o?.onStatus?.(`Read ${whole.length} "rooms" from the whole sheet, which is not one house, so none were kept. Use Set plan area around the main floor plan and tick the drawn-labels box, then find rooms again.`); return []; }
    return whole;
  };
  /** Device stamps the designer drew on this page, matched to the page's own symbol legend. Null when it has no stamp legend. */
  const drawnSymbols = async (): Promise<DrawnResult | null> => {
    if (!doc) return null;
    const p = await doc.getPage(page), base = p.getViewport({ scale: 1 });
    const raw = (await p.getAnnotations({ intent: "display" })) as unknown as { subtype?: string; rect?: number[]; contentsObj?: { str?: string } }[];
    const boxOf = (r: number[]): PBox => {
      const [x0, y0] = base.convertToViewportPoint(r[0], r[1]), [x1, y1] = base.convertToViewportPoint(r[2], r[3]);
      return { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) };
    };
    const stamps = raw.filter((x) => x.subtype === "Stamp" && x.rect).map((x) => boxOf(x.rect!));
    const rows: LegendRow[] = raw.filter((x) => x.subtype === "FreeText" && x.rect && x.contentsObj?.str?.trim()).map((x) => ({ text: x.contentsObj!.str!, box: boxOf(x.rect!) }));
    if (stamps.length < 5 || legendSamples(stamps, rows).samples.length < 3) return null;
    // The stamps' own pixels: the page drawn with its markups minus the page drawn without them, at 150 dpi, a band at a time.
    const s = Math.min(150 / 72, 8000 / base.width), vp = p.getViewport({ scale: s });
    const W = Math.ceil(base.width * s), H = Math.ceil(base.height * s), bandH = Math.max(64, Math.floor(4e6 / W));
    const crops = new Map<PBox, { x0: number; y0: number; w: number; h: number; a: Float32Array }>();
    for (const b of stamps) {
      const x0 = Math.max(0, Math.round(b.x * s) - 1), y0 = Math.max(0, Math.round(b.y * s) - 1);
      const w = Math.max(0, Math.min(W, Math.round((b.x + b.w) * s) + 1) - x0), h = Math.max(0, Math.min(H, Math.round((b.y + b.h) * s) + 1) - y0);
      crops.set(b, { x0, y0, w, h, a: new Float32Array(w * h) });
    }
    const band = async (y0: number, mode: number) => {
      const c = document.createElement("canvas"); c.width = W; c.height = Math.min(bandH, H - y0);
      const cx = c.getContext("2d"); if (!cx) throw new Error("no canvas");
      cx.fillStyle = "#fff"; cx.fillRect(0, 0, c.width, c.height);
      await p.render({ canvasContext: cx, viewport: vp, transform: [1, 0, 0, 1, 0, -y0], annotationMode: mode }).promise;
      return cx.getImageData(0, 0, c.width, c.height).data;
    };
    const gray = (d: Uint8ClampedArray, i: number) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    for (let y0 = 0; y0 < H; y0 += bandH) {
      const y1 = Math.min(H, y0 + bandH), need = [...crops.values()].filter((c) => c.y0 < y1 && c.y0 + c.h > y0);
      if (!need.length) continue;
      const on = await band(y0, pdfjs.AnnotationMode.ENABLE), off = await band(y0, pdfjs.AnnotationMode.DISABLE);
      for (const c of need) for (let y = Math.max(c.y0, y0); y < Math.min(c.y0 + c.h, y1); y++) for (let x = 0; x < c.w; x++) {
        const i = ((y - y0) * W + c.x0 + x) * 4;
        c.a[(y - c.y0) * c.w + x] = Math.abs(gray(on, i) - gray(off, i)) / 255;
      }
    }
    return classifyStamps(stamps, rows, (b) => { const c = crops.get(b); return c ? { a: c.a, w: c.w, h: c.h } : { a: new Float32Array(0), w: 0, h: 0 }; });
  };
  /** A picture of part of the page (page units), longest side `side` pixels, as a JPEG small enough to send. */
  const planPicture = async (b: { x0: number; y0: number; x1: number; y1: number }, side: number) => {
    const p = await doc!.getPage(page), s = Math.min(4, side / Math.max(b.x1 - b.x0, b.y1 - b.y0), Math.sqrt(MAX_PIXELS / Math.max(1, (b.x1 - b.x0) * (b.y1 - b.y0)))), c = document.createElement("canvas");
    c.width = Math.max(1, Math.round((b.x1 - b.x0) * s)); c.height = Math.max(1, Math.round((b.y1 - b.y0) * s));
    const cx = c.getContext("2d"); if (!cx) throw new Error("no canvas"); cx.fillStyle = "#fff"; cx.fillRect(0, 0, c.width, c.height);
    await p.render({ canvasContext: cx, viewport: p.getViewport({ scale: s }), transform: [1, 0, 0, 1, -b.x0 * s, -b.y0 * s] }).promise;
    let url = ""; for (const q of [0.85, 0.7, 0.5]) { url = c.toDataURL("image/jpeg", q); if (url.length < 1_900_000) break; }
    return { url, w: c.width, h: c.height, s };
  };
  /** Pages whose titles say floor plan. Reads text only; costs nothing. */
  const planPages = async () => {
    if (!doc) return []; const out: { page: number; title: string }[] = [];
    for (let i = 1; i <= Math.min(doc.numPages, 200); i++) { try { const k = pageKind(await pageBoxes(i)); if (k.kind === "plan") out.push({ page: i, title: k.title ?? "" }); } catch { /* no text on this page */ } }
    return out;
  };
  const [learned, setLearned] = useState(0); // bumps when what was learned on this device switches to another company's
  useEffect(() => { let dead = false; void visionStatus().then((v) => { if (!dead && v.company && setCompany(v.company)) setLearned((n) => n + 1); }); return () => { dead = true; }; }, []);
  const aiPlan = { file: fileKey, project: jobLink?.id ?? fileName, learned, goPage, planPicture, planPages, titles: async () => pageKind(await pageBoxes(page)), pageSize: async () => { const v = (await doc!.getPage(page)).getViewport({ scale: 1 }); return { w: v.width, h: v.height }; }, lastArea: () => (lastSheet.current?.page === page ? lastSheet.current.area ?? null : null) };
  const resi = useResi({ aiPlan, open: rightTab === "resi", t, apply, page, fpu, zoom, svgRef: svg, tool, say, detectRooms, drawings: pageDrawings, legendCount, embedded: !!parentOrigin(window, window, document.referrer), askAI, learnLabels, printedScale, printedArea: printedAreaOnSheet, applyPrintedScale, projectName: fileName.replace(/\.pdf$/i, ""), drawnSymbols });

  /** Rooms on a commercial sheet: the plan area is drawn in color (colored equipment is not wall) and read by wall thickness. A sheet with no text is read by OCR first. */
  const readCommercial = async (o: { ft: number; area?: { x0: number; y0: number; x1: number; y1: number }; onStatus: (s: string) => void }) => {
    const boxes = await pageBoxes(page), p = await doc!.getPage(page), base = p.getViewport({ scale: 1 });
    const draw = async (b: { x0: number; y0: number; x1: number; y1: number }, s: number) => {
      const c = document.createElement("canvas"); c.width = Math.ceil((b.x1 - b.x0) * s); c.height = Math.ceil((b.y1 - b.y0) * s);
      const cx = c.getContext("2d")!; cx.fillStyle = "#fff"; cx.fillRect(0, 0, c.width, c.height);
      await p.render({ canvasContext: cx, viewport: p.getViewport({ scale: s }), transform: [1, 0, 0, 1, -b.x0 * s, -b.y0 * s] }).promise; return { c, cx };
    };
    let words = boxes.map((b) => ({ str: b.str, x: b.x, y: b.y, w: b.w, h: b.h }));
    if (words.length < 12) { o.onStatus("This sheet has no text to read, so I'm reading its picture. This can take a minute…"); const s = Math.min(150 / 72, 5000 / Math.max(base.width, base.height)), { c } = await draw({ x0: 0, y0: 0, x1: base.width, y1: base.height }, s); words = (await ocrCanvas(c)).map((w) => ({ str: w.text, x: w.x0 / s, y: w.y0 / s, w: (w.x1 - w.x0) / s, h: (w.y1 - w.y0) / s })); }
    const b = o.area ?? commArea(words, o.ft, { w: base.width, h: base.height }), s = commScale(b, o.ft), { c, cx } = await draw(b, s), im = cx.getImageData(0, 0, c.width, c.height);
    const near = words.filter((w) => w.x < b.x1 && w.x + w.w > b.x0 && w.y < b.y1 && w.y + w.h > b.y0), rects = near.map((w) => ({ x: (w.x - b.x0) * s, y: (w.y - b.y0) * s, w: w.w * s, h: w.h * s }));
    o.onStatus("Finding walls and doors…"); await new Promise((r) => setTimeout(r, 30));
    return readCommRooms(eraseBoxes({ w: im.width, h: im.height, data: im.data }, rects), near.map((w, i) => ({ str: w.str, x: rects[i].x + rects[i].w / 2, y: rects[i].y + rects[i].h / 2, w: rects[i].w, h: rects[i].h })), o.ft / s, { x: b.x0 * o.ft, y: b.y0 * o.ft });
  };
  const comm = useComm({ open: rightTab === "comm", t, apply, page, fpu, zoom, svgRef: svg, tool, say, projectName: fileName.replace(/\.pdf$/i, ""), readRooms: readCommercial, printedScale, applyPrintedScale });
  const [cadStart, setCadStart] = useState<StrutAssembly[] | null>(null), [handOpen, setHandOpen] = useState(false), [handPlan, setHandPlan] = useState<SketchSource | null>(null);
  useEffect(() => { if (!sketchOpen) setHandPlan(null); }, [sketchOpen]); useEffect(() => { if (!cadOpen) setCadStart(null); }, [cadOpen]);
  const stampNow = () => new Date().toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).replace(/[^\w ]+/g, " ").replace(/ +/g, " ");
  /** Opens a sheet this tool just made, in its own tab, with its scale set and any strut on the list. */
  const openMade = async (name: string, bytes: Uint8Array, fpi: number, list: StrutAssembly[], note: string) => {
    const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer; void savePdf(keyFor(name, bytes.length), bytes.slice()).then((ok) => { if (ok) void askToKeep(); });
    await openBytes(name, bytes.length, ab, { takeoff: { ...empty(), feetPerUnit: fpi ? { 1: presetFeetPerUnit(fpi) } : {}, ...(list.length ? { strut: { assemblies: list } } : {}) }, job: null }); setSketchOpen(false); setCadOpen(false); setHandOpen(false); say(note);
  };
  /** Strut with nothing open gets a clean sheet of its own to work on. */
  const strutSheet = async (list: StrutAssembly[] = []) => { try { const [{ blankStrutSheet }, { loadLetterhead: head }] = await Promise.all([import("./lib/strutsheet"), import("./lib/resi/directorypdf")]); await openMade(`Strut sheet ${stampNow()}.pdf`, await blankStrutSheet(head()), 1, list, list.length ? `${list[0]!.name} is ready on the right, with its cut list.` : "Here's a blank strut sheet. Type what you need on the right, or draw on the grid. Each square is 6 inches."); setRightTab("strut"); if (simple) setStep("build"); } catch { say("Couldn't start a strut sheet. Try again."); } };
  const strut = useStrut({ openSheet: (n, b, f, l) => void openMade(n, b, f, l, "This is the strut sheet, to scale. Mark it up, save it as a PDF, or send it."), openCad: (l) => { setCadStart(l); setCadOpen(true); }, t, apply, page, pageSize, fpu, zoom, open: rightTab === "strut", say, selIds, projectName: fileName.replace(/\.pdf$/i, "") });

  const tapping = !!strut.doing; useEffect(() => { if (tapping && window.innerWidth <= 760) { const h = setTimeout(() => run("zoom:fit" as Command), 60); return () => clearTimeout(h); } }, [tapping]); // eslint-disable-line react-hooks/exhaustive-deps

  const rightTitle = rightTab === "strut" ? "Strut assemblies" : rightTab === "props" ? "Properties" : rightTab === "qty" ? "Measurements" : rightTab === "markups" ? "Markups list" : rightTab === "counts" ? "Counts" : rightTab === "spaces" ? "Spaces" : rightTab === "compare" ? "Overlay sheets" : rightTab === "pipe" ? "Pipe footage" : rightTab === "autotk" ? "Auto takeoff" : rightTab === "resi" ? "Residential layout" : rightTab === "comm" ? "Commercial layout" : "Keyboard shortcuts";

  // ---- the simple layout: one row of named tools for each step of a job ----
  const T = (id: string, label?: string): StepItem => { const d = TOOL_BY_ID[id]!; return { icon: d.icon as IconName, label: label ?? d.label, tip: `${d.label}: ${d.hint}`, on: tool === id, off: !doc, go: () => run(`tool:${id}` as Command) }; };
  const R = (icon: IconName, label: string, tab: NonNullable<typeof rightTab>, tip?: string): StepItem => ({ icon, label, tip, on: rightTab === tab, off: !doc, go: () => toggle(rightTab, tab, setRightTab) }), Lf = (icon: IconName, label: string, tab: NonNullable<typeof leftTab>, tip?: string): StepItem => ({ icon, label, tip, on: leftTab === tab, off: !doc, go: () => toggle(leftTab, tab, setLeftTab) }), C = (icon: IconName, label: string, cmd: string, tip?: string): StepItem => ({ icon, label, tip, off: !doc || busy, go: () => run(cmd as Command) });
  const steps: Step[] = ([
    { id: "sheet", label: "Sheet", main: [{ icon: "open", label: "Open a print", tip: "Open PDFs or pictures. Each opens in its own tab.", go: () => fileIn.current?.click() }, Lf("pages", "Pages", "pages", "Every sheet in this set"), { icon: "calibrate", label: "Set the scale", tip: "Click two points a known distance apart", on: tool === "calibrate", off: !doc, go: () => run("tool:calibrate") }, R("calc", "Pick a scale", "qty", "Choose the scale printed on the sheet, or let Takeoff find it"), Lf("searchdoc", "Find text", "search", "Search the words on the sheets"), R("compare", "Compare", "compare", "Lay one revision over another")],
      more: [Lf("layers", "Layers", "layers"), Lf("bookmark", "Bookmarks", "bookmarks"), T("viewport", "A detail at another scale"), C("capture", "Read a scanned sheet (OCR)", "ocr:page"), C("eye", "Bring in markups already in this PDF", "import:annots"), C("wheel", "Rotate pages", "doc:rotate"), C("export", "Copy pages to a new PDF", "doc:extract"), C("trash", "Delete pages", "doc:delete"), C("plus", "Add another PDF to the end", "doc:merge"), C("text", "Add headers, footers, page numbers", "doc:stamp")] },
    { id: "count", label: "Count", main: [T("count", "Count by clicking"), T("autocount", "Find all like this"), Lf("toolchest", "Symbols", "chest", "The Tool Chest: symbols ready to place and count"), { ...R("search", "Auto takeoff", "autotk", "Reads the legend, circuits, runs and specs") }, R("list", "Count totals", "counts")],
      more: [{ icon: "capture", label: "Save a symbol from the print", on: tool === "capture", off: !doc, go: () => run("tool:capture") }, C("text", "Count tags from the sheet's text", "autotags"), C("ellipse", "Count round symbols", "roundsyms"), T("legend", "Put a live count list on the sheet")] },
    { id: "measure", label: "Measure", main: [T("length", "Straight run"), T("polylength", "Run with bends"), T("rectarea", "Box area"), T("area", "Any shape area"), T("dynfill", "Click a room"), R("calc", "Totals", "qty", "Every measurement, added up"), R("pipe", "Pipe footage", "pipe")],
      more: [T("perimeter"), T("space", "Name a room or zone"), T("ellipsearea", "Round area"), T("volume"), T("cutout", "Cut a hole in an area"), T("cutoutrect", "Cut a box out of an area"), T("cutoutellipse", "Cut a circle out of an area"), T("diameter"), T("radius"), T("radius3"), T("angle"), C("dimension", "Label runs with IDs and lengths", "idlabels")] },
    { id: "layout", label: "Layout", main: [R("house", "House", "resi", "Rooms, devices, circuits and the panel"), R("building", "Commercial", "comm", "Rooms, devices, three-phase panels, transformers, one-line"), C("list", "Read panel schedules", "panels"), C("polyline", "Read the one-line", "oneline"), R("space", "Room totals", "spaces")], more: [{ icon: "sun", label: "Photometrics", tip: "Footcandles in every room from the fixture maker's files", go: () => setStudy("photo") }, { icon: "bolt", label: "Arc flash", tip: "Fault current, energy and labels for every panel", go: () => setStudy("arc") }] },
    { id: "build", label: "Build", main: [{ ...R("strut", "Strut", "strut", "Type it, draw it or pick it: trapezes, racks and stands, with loads and a cut list"), off: false, go: () => (doc ? toggle(rightTab, "strut", setRightTab) : void strutSheet()) }, { icon: "sketchrect", label: "Drafting (CAD)", tip: "Draw, and open or save CAD files", go: () => setCadOpen(true) }, { icon: "pen", label: "Write by hand", tip: "Write or draw with your finger or a pen, then save it as a PDF", go: () => setHandOpen(true) }, { icon: "sketchellipse", label: "Sketch to plan", tip: "Turn a photo, a hand drawing or a typed list of rooms into a scaled plan", go: () => setSketchOpen(true) }] },
    { id: "markup", label: "Mark up", main: [T("text", "Text"), T("callout", "Note with arrow"), T("arrow"), T("cloud"), T("highlight"), T("rect", "Box"), T("pen", "Draw freehand"), T("stamp"), T("image", "Picture"), { icon: "eraser", label: "Eraser", on: tool === "eraser", off: !doc, go: () => run("tool:eraser") }],
      more: [...["line", "polyline", "arc", "ellipse", "polygon", "cloudplus", "dimension", "note", "typewriter", "link", "snapshot", "cover", "hltext", "underline", "strike", "squiggly", "sketchrect", "sketchellipse"].map((id) => T(id)), { icon: "array", label: "Repeat the selected markup", off: !selected, go: () => run("array") }, R("list", "List of markups", "markups")] },
    { id: "finish", label: "Finish", main: [C("upload", "Send to Preconexa", "export:preconexa", "Counts and footage go to an estimate"), C("export", "Save marked-up PDF", "export:pdf"), { icon: "download", label: "Totals (spreadsheet)", off: !doc, go: () => download("takeoff-summary.csv", summaryCsv(t)) }, R("list", "List of markups", "markups"), C("save", "Save a copy", "save", "Saves this takeoff as a file. It also saves in this browser as you work.")],
      more: [{ icon: "open", label: "Open a saved takeoff", go: () => loadIn.current?.click() }, C("layers", "Save PDF with layers you can switch", "export:pdflayers"), { icon: "download", label: "Every markup (spreadsheet)", off: !doc, go: () => download("takeoff-detail.csv", toCsv(t)) }, C("download", "Save a Preconexa file", "export:preconexa-file"), { icon: "calc", label: "Fill in starter prices", off: !doc, go: fillStarterPrices }] },
  ] as Step[]).map((x) => ({ ...x, main: x.main.filter((i) => inTrade(i.label)), more: x.more?.filter((i) => inTrade(i.label)) }));
  // search reaches everything: the steps by the names on their buttons, then every menu
  const seenLabels = new Set(paletteOwn.map((x) => x.label.toLowerCase())), paletteItems: PaletteItem[] = [...steps.flatMap((x) => [...x.main, ...(x.more ?? [])].filter((i) => !i.off).map((i): PaletteItem => ({ id: `s-${x.id}-${i.label}`, label: i.label, hint: x.label, run: () => { if (simple) setStep(x.id); i.go(); } }))), ...paletteOwn.filter((x) => inTrade(x.label)), ...menus.flatMap((m) => m.items.filter((i) => !i.sep && !i.disabled && i.onClick && !seenLabels.has(i.label.toLowerCase()) && !TOOLS.some((q) => q.label === i.label)).map((i): PaletteItem => ({ id: `m-${m.label}-${i.label}`, label: i.label.replace(/…$/, ""), hint: i.shortcut ?? m.label, run: i.onClick! })))];
  const shownMenus = simple ? menus.filter((m) => ["File", "Edit", "View", "Help"].includes(m.label)).map((m) => m.label === "File" ? { ...m, items: m.items.filter((i) => /^(Open PDFs|Turn a hand|Drafting|Load takeoff|Save takeoff|Export PDF with markups|Send to Preconexa|Close this tab|Next tab|Previous tab|Auto count beta)/.test(i.label) || i.sep) } : m) : menus;
  return (
    <div className={`app${simple ? " simple" : ""}`} onDragOver={(e) => { if (e.dataTransfer?.types?.includes("Files")) { e.preventDefault(); if (!dropOn) setDropOn(true); } }}
      onDragLeave={(e) => { if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget as Node)) setDropOn(false); }}
      onDrop={(e) => { if (!e.dataTransfer?.files?.length) return; e.preventDefault(); setDropOn(false); void openFiles(Array.from(e.dataTransfer.files)); }}>
      {dropOn && <div className="dropveil">Drop PDFs or pictures to open them in tabs</div>}
      <MenuBar menus={shownMenus} end={simple ? <button className="find-tool" onClick={() => run("palette")}><Icon name="search" size={15} />Find a tool <kbd>Ctrl+K</kbd></button> : undefined} />
      {tabs.length > 0 && <div className="ptabbar" role="tablist">
        {tabs.map((x) => <div key={x.key} role="tab" aria-selected={x.key === fileKey} className={"ptab" + (x.key === fileKey ? " on" : "")} title={x.name} onClick={() => switchTab(x.key)} onAuxClick={(e) => { if (e.button === 1) { e.preventDefault(); closeTab(x.key); } }}>
          <span className="ptab-name">{x.name.replace(/\.pdf$/i, "")}</span>
          <button className="ptab-x" title="Close this tab" aria-label={`Close ${x.name}`} onClick={(e) => { e.stopPropagation(); closeTab(x.key); }}>×</button>
        </div>)}
        <button className="ptab-add" title="Open another PDF or picture in a new tab" onClick={() => fileIn.current?.click()}>＋</button>
      </div>}
      {simple && <><StepBar steps={steps} step={step} setStep={setStep} needsPrint={!doc} />
        {doc && tool === "stamp" ? <div className="step-guide quiet"><span>Pick a stamp, then click where it goes.</span><select className="btn" value={stampId} aria-label="Which stamp" onChange={(e) => setStampId(e.target.value)}>{STAMPS.map((x) => <option key={x.id} value={x.id}>{x.text}</option>)}<option value={CUSTOM_STAMP}>Custom text…</option></select><label><input type="checkbox" checked={stampDated} onChange={(e) => setStampDated(e.target.checked)} /> add date</label><button className="btn primary" onClick={() => run("tool:select")}>Done</button></div>
          : doc && strut.doing ? <Guide quiet text={strut.doing} action={{ label: "Done", go: strut.done }} />
          : doc && (resi.doing || comm.doing) ? <Guide quiet text={(resi.doing ?? comm.doing)!} action={{ label: "Done", go: () => { resi.cancel(); comm.cancel(); } }} />
          : doc && tool !== "select" && tool !== "pan" ? <Guide quiet text={`${preset ? preset.name : TOOL_BY_ID[tool]?.label ?? "Set the scale"}: ${hintFor(tool)}`} action={{ label: "Done", go: () => { if (draft.length) finish(); run("tool:select"); } }} />
          : doc && !fpu ? <Guide text="This sheet has no scale yet. Set it before you measure." action={{ label: "Pick a scale", go: () => setRightTab("qty") }} />
          // the strip stays when nothing is going on, so the sheet doesn't jump under the pointer when a tool is put down
          : doc ? <Guide quiet text={matchMedia("(pointer: coarse)").matches ? "Press and hold a device or mark for its menu." : "Right-click any device or mark to add more, carry on, or delete it."} /> : null}</>}
      <div className="toolbar" hidden={simple}>
        <div className="tb-group">
          {tb("open", "Open PDFs or pictures (each opens in its own tab)", () => fileIn.current?.click())}
          {tb("save", "Save takeoff (JSON)", () => download("takeoff.json", JSON.stringify(t, null, 1)), false, !doc)}
          {tb("undo", "Undo (Ctrl+Z)", () => run("undo"), false, !canUndo(hist))}
          {tb("redo", "Redo (Ctrl+Y)", () => run("redo"), false, !canRedo(hist))}
        </div>
        <div className="tb-group">
          {tb("select", "Select (V)", () => run("tool:select"), tool === "select")}
          {tb("pan", "Pan (Shift+V)", () => run("tool:pan"), tool === "pan")}
          {tb("eraser", "Eraser (Shift+E)", () => run("tool:eraser"), tool === "eraser")}
        </div>
        <div className="tb-group">
          {tb("calibrate", "Calibrate the page scale (Shift+Alt+K)", () => run("tool:calibrate"), tool === "calibrate")}
          {tb("count", "Count: click each item (6 or Shift+Alt+C)", () => run("tool:count"), tool === "count", false, "Count")}
          {tb("capture", "Capture symbol (Shift+S)", () => run("tool:capture"), tool === "capture")}
          {tb("array", "Array the selected markup", () => run("array"), false, !selected)}
          {tb("search", "Search every command (Ctrl+K)", () => run("palette"))}
          {tb("searchdoc", "Find text in the sheets (Ctrl+F)", () => run("search"), leftTab === "search")}
          {tb("export", "Export PDF with the markups drawn in", () => run("export:pdf"), false, !doc || busy)}
        </div>
        <div className="tb-group">
          {tb("zoomOut", "Zoom out (-)", () => run("zoom:out"))}
          <span className="tb-text" style={{ minWidth: 44, textAlign: "center" }}>{Math.round(zoom * 100)}%</span>
          {tb("zoomIn", "Zoom in (+)", () => run("zoom:in"))}
          {tb("fit", "Fit width (Ctrl+0)", () => run("zoom:fit"))}
        </div>
        <div className="tb-group">
          {tb("prev", "Previous page (Ctrl+←)", () => run("page:prev"), false, !doc)}
          <input className="tb-input" type="number" min={1} max={Math.max(1, pageCount)} value={doc ? page : ""} disabled={!doc} onChange={(e) => goPage(Number(e.target.value))} />
          <span className="tb-text">of {pageCount || "–"}</span>
          {tb("next", "Next page (Ctrl+→)", () => run("page:next"), false, !doc)}
        </div>
        <div className="tb-group">
          {tb("snap", snapOn ? "Snap is ON: points jump to ends, centers, midpoints and edges (S to turn off)" : "Snap is OFF (S to turn on)", () => run("snap:toggle"), snapOn, false, snapOn ? "Snap" : "Snap off")}
          {tb("wheel", "Mouse wheel: " + ({ zoom: "zooms", page: "changes pages", scroll: "scrolls the sheet" }[wheelMode]) + " (W to switch)", () => run("wheel:toggle"), wheelMode !== "zoom", false, WHEEL_WORD[wheelMode])}
        </div>
        <input ref={fileIn} type="file" multiple accept="application/pdf,.pdf,image/png,image/jpeg,image/webp,image/gif,image/bmp" style={{ display: "none" }} onChange={(e) => { const fs = Array.from(e.target.files ?? []); e.target.value = ""; if (fs.length) void openFiles(fs); }} />
        <input ref={imgIn} type="file" accept="image/png,image/jpeg,image/webp,image/gif" style={{ display: "none" }} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void placeImage(f); }} />
        <input ref={cmpIn} type="file" accept="application/pdf" style={{ display: "none" }} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void openCompare(f); }} />
        <input ref={mergeIn} type="file" accept="application/pdf" style={{ display: "none" }} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void mergeWith(f); }} />
        <input ref={loadIn} type="file" accept="application/json,.json" style={{ display: "none" }} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void loadTakeoff(f); }} />
      </div>
      {!simple && <div className="toolbar two">
        <span className="tb-label">Markup</span>
        {TOOLS.filter((x) => x.group === "markup").map((x) => tb(x.icon as IconName, `${x.label} (${tkey(x)})`, () => run(`tool:${x.id}`), tool === x.id))}
        {tool === "stamp" && <>
          <select className="btn" value={stampId} title="Which stamp" onChange={(e) => setStampId(e.target.value)}>{STAMPS.map((x) => <option key={x.id} value={x.id}>{x.text}</option>)}<option value={CUSTOM_STAMP}>Custom text…</option></select>
          <label className="tb-text"><input type="checkbox" checked={stampDated} onChange={(e) => setStampDated(e.target.checked)} /> add date</label></>}
        <span className="tb-label">Measure</span>
        {TOOLS.filter((x) => x.group === "measure").map((x) => tb(x.icon as IconName, `${x.label} (${tkey(x)})`, () => run(`tool:${x.id}`), tool === x.id))}
      </div>}

      <div className="body">
        {!simple && <div className="rail">
          {rail("pages", "Pages", leftTab === "pages", () => toggle(leftTab, "pages", setLeftTab))}
          {rail("toolchest", "Tool Chest", leftTab === "chest", () => toggle(leftTab, "chest", setLeftTab))}
          {rail("layers", "Layers", leftTab === "layers", () => toggle(leftTab, "layers", setLeftTab))}
          {rail("searchdoc", "Search text (Ctrl+F)", leftTab === "search", () => toggle(leftTab, "search", setLeftTab))}
          {rail("bookmark", "Bookmarks", leftTab === "bookmarks", () => toggle(leftTab, "bookmarks", setLeftTab))}
        </div>}
        {leftTab && (
          <div className="side">
            <div className="side-head">{leftTitle}<button className="tbtn" title="Close panel" onClick={() => setLeftTab(null)}><Icon name="close" size={16} /></button></div>
            <div className="side-body">
              {leftTab === "pages" && <Thumbs doc={doc} page={page} onPick={goPage} />}
              {leftTab === "chest" && <ToolChestPanel chest={chest} setChest={setChest} activeId={preset?.id ?? null} onArm={arm} onCapture={() => run("tool:capture")} onReset={() => setChest(freshChest())} download={download} />}
              {leftTab === "layers" && layersPanel}
              {leftTab === "search" && searchPanel}
              {leftTab === "bookmarks" && bookmarksPanel}
            </div>
          </div>)}

        <div className="center" style={{ position: "relative" }}>
          {simple && doc && <div className="viewbar" role="toolbar" aria-label="View">
            {tb("undo", "Undo (Ctrl+Z)", () => run("undo"), false, !canUndo(hist))}{tb("redo", "Redo (Ctrl+Y)", () => run("redo"), false, !canRedo(hist))}<span className="vb-sep" />
            {tb("select", "Select (V)", () => run("tool:select"), tool === "select")}{tb("pan", "Move the sheet (Shift+V)", () => run("tool:pan"), tool === "pan")}<span className="vb-sep" />
            {tb("zoomOut", "Zoom out (-)", () => run("zoom:out"))}{tb("fit", "Fit width (Ctrl+0)", () => run("zoom:fit"))}{tb("zoomIn", "Zoom in (+)", () => run("zoom:in"))}
            {pageCount > 1 && <><span className="vb-sep" />{tb("prev", "Previous page", () => run("page:prev"), false, page <= 1)}<span className="tb-text">{page} / {pageCount}</span>{tb("next", "Next page", () => run("page:next"), false, page >= pageCount)}</>}
            {(selected || selIds.length > 0) && <><span className="vb-sep" />{tb("props", "Details of what is selected", () => setRightTab(rightTab === "props" ? null : "props"), rightTab === "props", false, "Details")}{tb("trash", "Delete what is selected (Del)", () => run("delete"))}</>}
          </div>}
          <div className="tabs" hidden={simple && !(online && (jobLink || titleBlock?.project)) && online}><div className="tab">{fileName || "No document open"}</div>
            {doc && (jobLink || titleBlock?.project) && <div className="tab" title={[titleBlock?.jobNumber && `Job no. ${titleBlock.jobNumber}`, titleBlock?.address].filter(Boolean).join(" · ")} style={{ opacity: 0.8 }}>{jobLink ? `Job: ${jobLink.name}` : `From the print: ${titleBlock?.project}`}</div>}
            {!online && <div className="tab" style={{ color: "#b45309" }}>Offline · saving on this device</div>}</div>
          <div className="viewer">
            {auto && (() => {
              const shown = auto.ms.filter((m) => m.score >= auto.thr), on = shown.filter((m) => !m.off).length;
              return <div style={{ position: "absolute", top: 8, left: "50%", transform: "translateX(-50%)", zIndex: 6, background: "#111827f2", color: "#fff", padding: "8px 12px", borderRadius: 8, fontSize: 13, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", maxWidth: "95%" }}>
                <img src={auto.sample} alt="sample" style={{ height: 28, background: "#fff", borderRadius: 3 }} />
                <span><b>{on}</b> found{shown.length !== on ? ` (${shown.length - on} excluded)` : ""}</span>
                <label>Sensitivity <input type="range" min={0.5} max={0.95} step={0.01} value={auto.thr} onChange={(e) => setAuto({ ...auto, thr: Number(e.target.value) })} style={{ verticalAlign: "middle" }} /> {auto.thr.toFixed(2)}</label>
                <label><input type="checkbox" checked={auto.rot} disabled={busy} onChange={(e) => { const r = autoRef.current; if (r) void runAutoCount(r.box, e.target.checked); }} /> rotated copies</label>
                <button className="btn" style={{ color: "#111827" }} disabled={busy || !on} onClick={() => void acceptAuto(false)}>Count these</button>
                <button className="btn" style={{ color: "#111827" }} disabled={busy || !on || pageCount < 2} onClick={() => void acceptAuto(true)}>Count on all pages</button>
                <button className="btn" style={{ color: "#111827" }} onClick={() => { setAuto(null); autoRef.current = null; }}>Cancel</button>
              </div>;
            })()}
            {tool === "count" && doc && (() => {
              const lab = preset?.label ?? countLabel.current, cur = lab ? countRows.find((r) => r.label === lab) : null;
              return <div style={{ position: "absolute", top: 8, left: "50%", transform: "translateX(-50%)", zIndex: 5, background: "#111827e6", color: "#fff", padding: "6px 12px", borderRadius: 6, fontSize: 13, pointerEvents: "none" }}>
                {lab ? <>Counting <b>{lab}</b>: {cur?.here ?? 0} on this page · {cur?.total ?? 0} total</> : <>Click the first item. You'll be asked what you're counting.</>} · Esc to stop</div>;
            })()}
            <div ref={scroller} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={endPan} onPointerCancel={endPan}
              onAuxClick={(e) => e.preventDefault()} onMouseDown={(e) => { if (e.button === 1) e.preventDefault(); }}
              style={{ position: "absolute", inset: 0, overflow: "auto", background: "#c9d1dc", cursor: cursorStyle, touchAction: "none" }}>
              {!doc && <div className="begin"><h3>What do you want to do?</h3>
                <div className="begin-cards">{([["open", "Take off a print", "Open PDFs or pictures. Count, measure and lay out devices.", () => fileIn.current?.click()], ["pen", "Start from a sketch or a list", "Turn a photo, a hand drawing or typed room sizes into a plan at scale.", () => setSketchOpen(true)], ["sketchellipse", "Write or draw by hand", "Use your finger or a pen. It becomes a PDF, a plan or strut.", () => setHandOpen(true)], ["strut", "Build strut", "Type it or draw it. Racks, stands and trapezes, with a cut list.", () => void strutSheet()], ["sun", "Work out the lighting", "Type a room, load the fixture file, get footcandles.", () => setStudy("photo")], ["bolt", "Arc flash study", "Fault current, energy and labels to print.", () => setStudy("arc")], ["sketchrect", "Draw it yourself", "A CAD drawing you can save for AutoCAD.", () => setCadOpen(true)]] as [IconName, string, string, () => void][]).map(([ic, h, d, go]) => <button key={h} type="button" onClick={go}><Icon name={ic} size={26} /><b>{h}</b><span>{d}</span></button>)}</div>
                <p className="muted">You can also drop files onto this window. Each one opens in its own tab.</p>
                <input ref={restoreIn} type="file" accept=".zip" style={{ display: "none" }} onChange={(e) => { void restoreFrom(e.target.files?.[0]); e.target.value = ""; }} />
                {recent.length > 0 && <div style={{ marginTop: 18 }}>
                  <h4 style={{ margin: "0 0 6px" }}>Saved on this device</h4>
                  <p className="muted" style={{ marginTop: 0 }}>Takeoffs save as you work{online ? "" : ", even offline"}. Pick one to carry on.</p>
                  <div style={{ display: "grid", gap: 6 }}>{recent.map((e) => (
                    <div key={e.key} style={{ display: "flex", alignItems: "center", gap: 8, background: "#fff", border: "1px solid #d1d5db", borderRadius: 6, padding: "6px 10px" }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{e.job?.name ?? e.titleBlock?.project ?? e.name}</div>
                        <div className="muted" style={{ fontSize: 12 }}>{e.name} · {e.items} item{e.items === 1 ? "" : "s"} · {new Date(e.savedAt).toLocaleString()}{e.job ? " · saved to a job" : ""}{e.pdf ? "" : " · print not saved here"}</div>
                      </div>
                      <button className="btn" onClick={() => void openSaved(e)}>Open</button>
                      <button className="btn" title="Remove from this device" onClick={() => { if (confirm(`Remove the saved takeoff for ${e.name} from this device? Anything already sent to Preconexa stays there.`)) void removeSaved(e.key).then(refreshRecent); }}>Remove</button>
                    </div>))}</div>
                </div>}
                <div className="begin-backup"><button className="btn" onClick={() => void backupAll(false)} title="Takeoffs only, small file">Back up takeoffs</button><button className="btn" onClick={() => void backupAll(true)} title="Takeoffs and the prints saved on this device">Back up with prints</button><button className="btn" onClick={() => restoreIn.current?.click()}>Restore a backup…</button></div></div>}
              <div style={{ position: "relative", width: pageSize.w * zoom, height: pageSize.h * zoom, margin: 14, display: doc ? "block" : "none", boxShadow: "0 2px 10px #0005", background: "#fff" }}>
                <canvas ref={canvas} style={{ width: pageSize.w * zoom, height: pageSize.h * zoom, display: "block", filter: cmp && cmp.base !== "orig" ? "url(#baseTint)" : undefined }} />
                {cmp && cmp.base !== "orig" && <svg width={0} height={0} style={{ position: "absolute" }}><filter id="baseTint" colorInterpolationFilters="sRGB"><feColorMatrix type="matrix" values={tintMatrix(OVERLAY_RGB[cmp.base])} /></filter></svg>}
                {cmp && <canvas ref={cmpCanvas} style={{ position: "absolute", left: 0, top: 0, pointerEvents: "none", display: cmp.vis ? "block" : "none", mixBlendMode: cmp.blend, opacity: cmp.op, transformOrigin: "0 0", transform: `translate(${cmp.dx * zoom}px, ${cmp.dy * zoom}px) scale(${cmp.sc})` }} />}
                <svg ref={svg} width={pageSize.w * zoom} height={pageSize.h * zoom} viewBox={`0 0 ${pageSize.w} ${pageSize.h}`}
                  style={{ position: "absolute", inset: 0 }} onClick={onSvgClick} onDoubleClick={(e) => { if (tool === "select") { const h = hitTest(resolve(e, true).p); if (h && shapeOf(h.m) === "link") openLink(h.m); return; } if (tool === "polylength" || tool === "area") finish(); }} onContextMenu={openCtx} onTouchStart={holdStart} onTouchMove={holdMove} onTouchEnd={holdEnd} onTouchCancel={holdEnd}
                  onPointerMove={(e) => {
                    if (drag.current) { dragMove(e); return; }
                    if (eraseRef.current) { eraseAt(resolve(e, true).p); return; }
                    if (marqRef.current) { const q = marqRef.current, p = resolve(e, true).p; if (!q.moved && Math.hypot(p.x - q.a.x, p.y - q.a.y) * zoom < 4) return; q.moved = true; q.b = p; setMarq({ a: q.a, b: p }); return; }
                    if (penRef.current) { const q = resolve(e, true).p, last = penRef.current[penRef.current.length - 1]; if (dist(q, last) > 2 / zoom) { penRef.current = [...penRef.current, q]; setDraft(penRef.current); } return; }
                    const r = resolve(e), wallMark = tool === "count" && mountsOnWall(preset?.symbol?.std); setCursor(wallMark ? resolve(e, true).p : r.p); setSnapHit(wallMark ? null : r.hit); capturePointer(e, "move"); }}
                  onPointerDown={(e) => {
                    if (tool === "eraser" && e.button === 0 && !spaceDown) { eraseRef.current = new Set(); svg.current?.setPointerCapture(e.pointerId); eraseAt(resolve(e, true).p); return; }
                    if (tool === "select" && e.button === 0 && !spaceDown && e.target === svg.current) { const p = resolve(e, true).p; marqRef.current = { a: p, b: p, add: e.shiftKey || e.ctrlKey || e.metaKey, moved: false }; svg.current?.setPointerCapture(e.pointerId); return; }
                    if (tool === "pen" && e.button === 0 && !spaceDown) { const q = resolve(e, true).p; penRef.current = [q]; setDraft([q]); svg.current?.setPointerCapture(e.pointerId); return; }
                    capturePointer(e, "down");
                  }}
                  onPointerUp={(e) => {
                    if (eraseRef.current) { endErase(); return; }
                    if (marqRef.current) { endMarq(); return; }
                    if (penRef.current) { const pts = penRef.current; penRef.current = null; justDragged.current = performance.now(); if (pts.length > 1) commit(TOOL_BY_ID.pen, pts); else setDraft([]); return; }
                    dragEnd(); capturePointer(e, "up");
                  }} onPointerCancel={() => { penRef.current = null; eraseRef.current = null; marqRef.current = null; setErased([]); setMarq(null); dragCancel(); }}>
                  {mine.map((m) => {
                    const l = layerOf(m.layerId); if (!l || !layerVisible(t, l.id)) return null;
                    if (erased.includes(m.id)) return null;
                    const c = colorOf(m), isSel = selIds.includes(m.id), hit = tool === "select" ? "visiblePainted" : "none";
                    const mp = liveMods?.[m.id] ?? m.pts, sh = shapeOf(m);
                    const down = (e: React.PointerEvent) => startDrag(e, m, null);
                    const stop = (e: React.MouseEvent) => { if (tool === "select") e.stopPropagation(); };
                    const gs = { pointerEvents: hit, cursor: tool === "select" && !m.locked ? "move" : undefined } as React.CSSProperties;
                    if (sh === "legend") {
                      const rows = legendRows(t), z = legendSize(rows, 11), p0 = mp[0];
                      return <g key={m.id} onPointerDown={down} onClick={stop} style={gs}>
                        <rect x={p0.x} y={p0.y} width={z.w} height={z.h} fill="#fff" stroke={isSel ? "#000" : "#111"} strokeWidth={isSel ? 2 : 1} vectorEffect="non-scaling-stroke" />
                        <text x={p0.x + 9} y={p0.y + z.rowH * 0.8} fontSize={11} fontWeight={700} fill="#111" fontFamily="Arial, sans-serif">Legend</text>
                        {rows.length === 0 && <text x={p0.x + 9} y={p0.y + z.rowH * 1.8} fontSize={9} fill="#666" fontFamily="Arial, sans-serif">count something to fill this in</text>}
                        {rows.map((r, i) => { const cy = p0.y + z.rowH * (i + 1) + z.rowH * 0.55; return <g key={i}><circle cx={p0.x + 13} cy={cy} r={4.4} fill="none" stroke={r.color} strokeWidth={1.5} vectorEffect="non-scaling-stroke" /><text x={p0.x + 24} y={cy + 4} fontSize={11} fill="#111" fontFamily="Arial, sans-serif">{r.label}</text><text x={p0.x + z.w - 26} y={cy + 4} fontSize={11} fontWeight={700} fill="#111" fontFamily="Arial, sans-serif">{r.total}</text></g>; })}
                      </g>;
                    }
                    if (m.kind === "count") {
                      const p = mp[0];
                      return <g key={m.id} onPointerDown={down} onClick={stop} style={gs}>{m.symbol ? <SymbolMark symbol={m.symbol} cx={p.x} cy={p.y} color={c} selected={isSel} rot={drag.current?.rot && drag.current.ids[0] === m.id ? drag.current.rot.v : m.rot} /> : <circle cx={p.x} cy={p.y} r={6} fill={c} stroke={isSel ? "#000" : "none"} strokeWidth={2} vectorEffect="non-scaling-stroke" />}
                        {showNums && <text x={p.x + (m.symbol?.size ?? 12) / 2 + 1} y={p.y - (m.symbol?.size ?? 12) / 2} fontSize={textSize(zoom) * 0.85} fontWeight={700} fill={c} stroke="#fff" strokeWidth={2.5} paintOrder="stroke" fontFamily="Arial, sans-serif" pointerEvents="none">{countNo.get(m.id)}</text>}</g>;
                    }
                    const live = mp === m.pts ? m : { ...m, pts: mp };
                    const lab = showLabels && !m.hideLabel ? measureLabel(live, scaleFor(t, live)) : null, an = lab ? labelAnchor(sh, mp) : null;
                    return (
                      <g key={m.id} onPointerDown={down} onClick={stop} style={gs}>
                        <ShapeView kind={m.kind} shape={sh} pts={mp} color={c} lw={m.lineWidth ?? 2} zoom={zoom} text={m.text} image={m.image} selected={isSel} />
                        {lab && an && <MeasureLabel text={lab} pt={an.pt} angle={an.angle} onLine={an.onLine} zoom={zoom} color={c} />}
                        {m.isSpace && (() => { const cc = centroid(outline(sh, mp).pts); return <text x={cc.x} y={cc.y - textSize(zoom) * 1.1} textAnchor="middle" fontSize={textSize(zoom) * 1.1} fontWeight={800} fill={c} stroke="#fff" strokeWidth={3} paintOrder="stroke" fontFamily="Arial, sans-serif" pointerEvents="none">{m.label}</text>; })()}
                        {isSel && selIds.length === 1 && !m.locked && !TEXTLIKE.includes(sh) && !MARKS.includes(sh) && sh !== "whiteout" && mp.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={5 / zoom} fill="#fff" stroke="#000" vectorEffect="non-scaling-stroke" style={{ cursor: "crosshair" }} onPointerDown={(e) => startDrag(e, m, i)} />)}
                      </g>);
                  })}
                  {tool === "calibrate" && draft.length > 0 && <polyline points={[...draft, ...(cursor ? [cursor] : [])].map((p) => `${p.x},${p.y}`).join(" ")} fill="none" stroke="#000" strokeDasharray="5 4" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />}
                  {(() => {
                    const def = TOOL_BY_ID[tool];
                    if (!def || def.mode === "one" || !draft.length) return null;
                    const pv = def.mode === "free" ? draft : [...draft, ...(cursor ? [cursor] : [])];
                    const pm: Measurement = { id: "preview", layerId: activeLayer, kind: def.kind, shape: def.shape, page, label: "", pts: pv, depth: undefined };
                    const lab = showLabels ? measureLabel(pm, fpu) : null, an = lab && pv.length > 1 ? labelAnchor(def.shape, pv) : null;
                    const col = preset && presetFits(preset, def) ? preset.color : layerOf(activeLayer)?.color ?? "#2563eb";
                    return <g pointerEvents="none"><ShapeView kind={def.kind} shape={def.shape} pts={pv} color={col} lw={2} zoom={zoom} text={def.ask === "text" ? "…" : undefined} preview />
                      {lab && an && def.kind !== "volume" && <MeasureLabel text={lab} pt={an.pt} angle={an.angle} onLine={an.onLine} zoom={zoom} color={col} />}</g>;
                  })()}
                  {tool === "count" && cursor && preset?.symbol && <g opacity={0.5}>{(() => { const w = wallSpot(preset.symbol.std, preset.symbol.size, cursor), q = w?.at ?? cursor; return <SymbolMark symbol={preset.symbol} cx={q.x} cy={q.y} color={preset.color} rot={w ? w.rot : markRot} />; })()}</g>}
                  {hits.find((h) => h.page === page)?.rects.map((r, i) => <rect key={"hl" + i} x={r.x} y={r.y} width={r.w} height={r.h} fill="#facc15" fillOpacity={0.45} stroke="#ca8a04" strokeWidth={1} vectorEffect="non-scaling-stroke" pointerEvents="none" />)}
                  {auto && auto.ms.map((m, i) => m.score >= auto.thr && <rect key={"am" + i} x={m.cx - m.w / 2} y={m.cy - m.h / 2} width={m.w} height={m.h} fill="#16a34a22" stroke={m.off ? "#dc2626" : "#16a34a"} strokeWidth={2} strokeDasharray={m.off ? "4 3" : undefined} vectorEffect="non-scaling-stroke" style={{ cursor: "pointer", pointerEvents: "all" }} onClick={(e) => { e.stopPropagation(); setAuto({ ...auto, ms: auto.ms.map((x, j) => (j === i ? { ...x, off: !x.off } : x)) }); }}><title>{`match ${Math.round(m.score * 100)}%. Click to ${m.off ? "include" : "exclude"}`}</title></rect>)}
                  {resi.overlay}
                  {comm.overlay}
                  {strut.overlay}
                  {marq && <rect x={Math.min(marq.a.x, marq.b.x)} y={Math.min(marq.a.y, marq.b.y)} width={Math.abs(marq.b.x - marq.a.x)} height={Math.abs(marq.b.y - marq.a.y)} fill="#2563eb18" stroke="#2563eb" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" pointerEvents="none" />}
                  {capRect && <rect x={Math.min(capRect.a.x, capRect.b.x)} y={Math.min(capRect.a.y, capRect.b.y)} width={Math.abs(capRect.b.x - capRect.a.x)} height={Math.abs(capRect.b.y - capRect.a.y)} fill="#2563eb22" stroke="#2563eb" strokeDasharray="4" vectorEffect="non-scaling-stroke" />}
                  {snapHit && (TOOL_BY_ID[tool] != null || tool === "calibrate" || liveMods) && (() => {
                    const q = 6 / zoom, { x, y } = snapHit.pt, col = "#f59e0b", sw = { stroke: col, strokeWidth: 2, fill: "none", vectorEffect: "non-scaling-stroke" as const };
                    return <g pointerEvents="none">{snapHit.kind === "end" ? <rect x={x - q} y={y - q} width={2 * q} height={2 * q} {...sw} />
                      : snapHit.kind === "center" ? <circle cx={x} cy={y} r={q} {...sw} />
                      : snapHit.kind === "mid" ? <polygon points={`${x},${y - q} ${x + q},${y + q} ${x - q},${y + q}`} {...sw} />
                      : <path d={`M${x - q},${y - q}L${x + q},${y + q}M${x - q},${y + q}L${x + q},${y - q}`} {...sw} />}</g>;
                  })()}
                </svg>
              </div>
            </div>
          </div>
        </div>

        {rightTab && (
          <div className={`side right${strut.doing ? " away" : ""}`}>
            <div className="side-head">{rightTitle}<button className="tbtn" title="Close panel" onClick={() => setRightTab(null)}><Icon name="close" size={16} /></button></div>
            <div className="side-body">
              {rightTab === "props" && (selIds.length > 1 ? multiPanel : propsPanel)}
              {rightTab === "qty" && qtyPanel}
              {rightTab === "markups" && markupsPanel}
              {rightTab === "counts" && countsPanel}
              {rightTab === "spaces" && spacesPanel}
              {rightTab === "compare" && comparePanel}
              {rightTab === "pipe" && pipePanel}
              {rightTab === "autotk" && autoTakeoffPanel}
              {rightTab === "resi" && resi.panel}
              {rightTab === "comm" && comm.panel}
              {rightTab === "strut" && strut.panel}
              {rightTab === "keys" && <table><tbody>{SHORTCUT_HELP.map(([k, d]) => <tr key={k}><td style={{ paddingRight: 10, whiteSpace: "nowrap", verticalAlign: "top" }}><b>{k}</b></td><td>{d}</td></tr>)}</tbody></table>}
            </div>
          </div>)}
        {!simple && <div className="rail right">
          {rail("props", "Properties", rightTab === "props", () => toggle(rightTab, "props", setRightTab))}
          {rail("calc", "Measurements and scale", rightTab === "qty", () => toggle(rightTab, "qty", setRightTab))}
          {rail("space", "Spaces (per room totals)", rightTab === "spaces", () => toggle(rightTab, "spaces", setRightTab))}
          {rail("compare", "Compare revisions", rightTab === "compare", () => toggle(rightTab, "compare", setRightTab))}
          {inTrade("Residential layout") && rail("house", "Residential layout (rooms, devices, circuits, panel)", rightTab === "resi", () => toggle(rightTab, "resi", setRightTab))}
          {inTrade("Commercial layout") && rail("building", "Commercial layout (rooms, devices, three-phase panels, transformers, one-line)", rightTab === "comm", () => toggle(rightTab, "comm", setRightTab))}
          {inTrade("Strut assemblies") && rail("strut", "Strut assemblies (trapezes, racks, stands, cut list)", rightTab === "strut", () => toggle(rightTab, "strut", setRightTab))}
          {inTrade("Pipe footage") && rail("pipe", "Pipe footage", rightTab === "pipe", () => toggle(rightTab, "pipe", setRightTab))}
          {rail("count", "Counts", rightTab === "counts", () => toggle(rightTab, "counts", setRightTab))}
          {rail("list", "Markups list", rightTab === "markups", () => toggle(rightTab, "markups", setRightTab))}
          {rail("keys", "Keyboard shortcuts", rightTab === "keys", () => toggle(rightTab, "keys", setRightTab))}
        </div>}
      </div>

      <div className="status">
        <span>{msg ? <b>{msg}</b> : <>{hintFor(tool)}{preset ? <b> · {preset.name}</b> : null}</>}</span><span className="sp" />
        <span>Scale: <b>{doc ? scaleLabel : "–"}</b></span>
        <span>Snap: <b>{snapLabel}</b></span>
        {!simple && <span>Wheel: <b>{WHEEL_WORD[wheelMode].toLowerCase()}</b></span>}
        <span>Layer: <b>{layerOf(activeLayer)?.name ?? "–"}</b></span>
        <span>Page <b>{doc ? `${page} / ${pageCount}` : "–"}</b></span><span><b>{Math.round(zoom * 100)}%</b></span>
      </div>
      {cadOpen && <Suspense fallback={null}><CadTool strut={t.strut?.assemblies ?? []} start={cadStart ?? undefined} onStrut={doc ? (s) => apply((x) => ({ ...x, strut: { ...(x.strut ?? {}), assemblies: [...(x.strut?.assemblies ?? []), s] } })) : undefined} onClose={() => { setCadOpen(false); setCadStart(null); }} underlay={doc ? async () => (fpu ? { url: (await planPicture({ x0: 0, y0: 0, x1: pageSize.w, y1: pageSize.h }, 3600)).url, w: pageSize.w * fpu * 12, h: pageSize.h * fpu * 12, page: `Page ${page} of ${fileName}` } : null) : null} onOpen={(n, b, f) => void openSketchPlan(n, b, f, undefined)} /></Suspense>}
      {sketchOpen && <Suspense fallback={null}><SketchTool key={handPlan ? "hand" : "file"} first={handPlan} onWrite={() => { setSketchOpen(false); setHandPlan(null); setHandOpen(true); }} onClose={() => { setSketchOpen(false); setHandPlan(null); }} current={doc ? () => pageForSketch(doc, page, fileName) : null} onOpen={(n, b, f, r) => void openSketchPlan(n, b, f, r)}
        renderPdf={async (f, n) => { const d = await pdfjs.getDocument({ data: await f.arrayBuffer() }).promise; return { src: await pageForSketch(d, n, f.name), pages: d.numPages }; }} /></Suspense>}
      {study && (() => { const L = doc ? t.comm?.[page] : undefined, nm = doc ? fileName.replace(/\.pdf$/i, "") : ""; return <Suspense fallback={null}>{study === "photo"
        ? <PhotoTool value={doc ? t.photo : undefined} design={L} project={nm} onSave={doc ? (v) => apply((x) => (JSON.stringify(x.photo) === JSON.stringify(v) ? x : { ...x, photo: v })) : undefined} onDesign={(l) => apply((x) => ({ ...x, comm: { ...(x.comm ?? {}), [page]: l } }))} onClose={() => setStudy(null)} />
        : <ArcFlashTool value={doc ? t.arc : undefined} design={L} project={nm} onSave={doc ? (v) => apply((x) => (JSON.stringify(x.arc) === JSON.stringify(v) ? x : { ...x, arc: v })) : undefined} onClose={() => setStudy(null)} />}</Suspense>; })()}
      {handOpen && <Suspense fallback={null}><Handwrite onClose={() => setHandOpen(false)} onOpen={(n, b, f) => void openMade(n, b, f, [], f ? "Your drawing is a sheet now, with its scale set. Mark it up or measure it like any print." : "Your drawing is a sheet now. Set a scale if you want to measure on it.")} onPlan={(s) => { setHandPlan(s); setHandOpen(false); setSketchOpen(true); }}
        onStrut={(l) => { const r = strutFromDrawing(l); if (!r) return false; const s: StrutAssembly = { ...newAssembly(strutId("strut"), r.posts ? "S1 Drawn stand" : "S1 Drawn rack", "build"), build: r.build }; void strutSheet([s]); return true; }} /></Suspense>}
      {arrayOpen && <ArrayDialog feetPerUnit={fpu} onApply={doArray} onClose={() => setArrayOpen(false)} />}
      {palette && <CommandPalette items={paletteItems} onClose={() => setPalette(false)} />}
      {ctx && <ContextMenu x={ctx.x} y={ctx.y} items={ctx.items} onClose={() => setCtx(null)} />}
    </div>
  );
}
