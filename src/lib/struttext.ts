/**
 * Plain words to a strut assembly: "trapeze for four 2" EMT and two 1", 24 inch drop, every 8 ft".
 * Runs on the device with fixed rules, so it costs nothing and never guesses quietly: whatever wasn't said is listed as assumed.
 */
import { SIZES, fmtIn, layoutOf, maxSpacingFt, newAssembly, type CType, type Pipe, type Size, type StrutAssembly } from "./strut";
import { GEAR, standFor } from "./strutbuild";

export type StrutRead = { a: StrutAssembly; assumed: string[]; /** words that look like they matter but weren't used */ unused: string[] } | { error: string };
const WORDS: Record<string, number> = { a: 1, an: 1, one: 1, single: 1, two: 2, double: 2, pair: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const NUM = String.raw`(\d+(?:\.\d+)?(?:-\d+\/\d+)?|\d+\/\d+)`;
/** "1-1/2", "3/4", "2.5" as a number. */
export const numberOf = (s: string): number => { const m = /^(?:(\d+(?:\.\d+)?)-)?(\d+)\/(\d+)$/.exec(s); return m ? Number(m[1] ?? 0) + Number(m[2]) / Number(m[3]) : Number(s); };
const LEN = String.raw`(?:(\d+(?:\.\d+)?)\s*(?:'|ft|feet|foot)\s*(?:(\d+(?:\.\d+)?(?:-\d+\/\d+)?)\s*(?:"|in\b|inch(?:es)?))?|${NUM}\s*(?:"|in\b|inch(?:es)?)?)`;
const inches = (m: RegExpExecArray, i: number) => (m[i] !== undefined ? Number(m[i]) * 12 + (m[i + 1] ? numberOf(m[i + 1]!) : 0) : numberOf(m[i + 2]!));
const sizeOf = (s: string): Size | null => { const v = numberOf(s); return SIZES.find((z) => Math.abs(numberOf(z) - v) < 1e-6) ?? null; };

function tidy(s: string): string {
  return ` ${s.toLowerCase().replace(/[“”″]|''/g, '"').replace(/[‘’′]/g, "'").replace(/½/g, " 1/2").replace(/¼/g, " 1/4").replace(/¾/g, " 3/4").replace(/[–—]/g, "-")
    .replace(/\bthree[- ]quarters?(?=[- ]inch| emt| rigid| pvc)/g, "3/4").replace(/\bhalf(?=[- ]inch| emt)/g, "1/2").replace(/\b(one|two|three|four)(?=[- ]inch)/g, (w) => String(WORDS[w]))
    .replace(/(\d)\s+(\d\/\d)/g, "$1-$2").replace(/(\d)\s*[x×]\s*(?=\d)/g, "$1 x ").replace(/\((\d+)\)/g, " $1 ").replace(/(\d),(\d{3})/g, "$1$2").replace(/\s+/g, " ")} `;
}

export function strutFromText(said: string, id: string, name: string): StrutRead {
  let s = tidy(said); if (!s.trim()) return { error: "Type what you need first." };
  const assumed: string[] = [];
  /** Takes a phrase out of the text so its numbers can't be read twice. */
  const take = (re: RegExp): RegExpExecArray | null => { const m = re.exec(s); if (m) s = `${s.slice(0, m.index)} , ${s.slice(m.index + m[0].length)}`; return m; };
  const len = (before: string, after: string): number | null => { let m = after ? take(new RegExp(`${LEN}\\s*-?\\s*(?:${after})\\b`)) : null; if (!m && before) m = take(new RegExp(`\\b(?:${before})\\s*(?:of|is|at|:|=)?\\s*${LEN}`)); return m ? inches(m, 1) : null; };

  // ---- hardware and spacing first: these have numbers that look like pipe sizes ----
  const chan = take(/\b(shallow|half slot|13\/16"?)\b(?: (?:strut|channel|unistrut))?/) ? "shallow" as const : take(/\b(back to back|back-to-back|double (?:strut|channel|unistrut))\b/) ? "double" as const : "deep" as const; take(/1-5\/8"? ?(?:x 1-5\/8"?)?/);
  const rodM = take(/\b(3\/8|1\/2|5\/8)\s*(?:"|in\b|inch)?\s*(?:all[- ]?thread|threaded|rods?)(?: rods?)?/), rod = rodM ? (rodM[1] as StrutAssembly["rod"]) : "auto";
  const every = take(new RegExp(`\\b(?:every|spaced(?: at)?|spacing(?: of)?)\\s*${LEN}(?:\\s*(?:apart|on center|oc|o\\.c\\.))?`)) ?? take(new RegExp(`${LEN}\\s*(?:apart|on center|oc\\b|o\\.c\\.|spacing)`));
  const gap = take(new RegExp(`${LEN}\\s*(?:clear(?:ance)?|between (?:the )?(?:pipes?|conduits?))`)) ?? take(new RegExp(`\\b(?:gap|clearance)\\s*(?:of)?\\s*${LEN}`));
  const levelGap = take(new RegExp(`${LEN}\\s*between (?:the )?(?:levels?|tiers?)`)), levelIn = levelGap ? inches(levelGap, 1) : null;
  const drop = len("drop(?:ped)?(?: down)?|down|hung|rods?", "drops?|down|long rods?|rods?"), clear = len("floor to (?:deck|ceiling|structure)", "(?:from )?floor to (?:deck|ceiling|structure)|to (?:the )?(?:deck|ceiling)");
  const wide = len("width|wide", "wide|width|across|long|length"), mount = len("mounted at|top (?:of box(?:es)? )?at|up to", "(?:to (?:the )?top|to top of box|aff|off the floor|above the floor)"), tall = len("height|high|tall", "tall|high|height|posts?");
  const anchor = /\bbeam clamps?\b|\bsteel\b|\bbeams?\b/.test(s) ? "beam" as const : /\bconcrete\b|\bslab\b|\banchors?\b/.test(s) ? "concrete" as const : /\bwood\b|\bjoists?\b|\btruss(?:es)?\b/.test(s) ? "wood" as const : null; take(/\b(?:hung |hang |hanging |suspended )?(?:from|to|into)? ?(?:the |a )?(?:beam clamps?|steel|beams?|concrete(?: (?:deck|slab|ceiling|anchors?))?|slab|wood(?: joists?)?|joists?|truss(?:es)?)\b/);
  const caps = !take(/\b(?:no|without) (?:end )?caps\b/), braces = !!take(/\b(?:with )?(?:back )?brac(?:es?|ed|ing)\b/), single = !!take(/\b(?:one|single|1) post\b/); take(/\b(?:two|2|three|3|four|4) posts?\b/);

  // ---- boxes and gear ----
  const many = String.raw`(?:\b(\d+|${Object.keys(WORDS).join("|")})\s+(?:ea\.?\s+|each\s+)?)?`, count = (v?: string) => (v ? WORDS[v] ?? Number(v) : 1), gear: { name: string; w: number; h: number; lb: number }[] = [];
  const put = (g: { name: string; w: number; h: number; lb: number }, n: number) => { for (let i = 0; i < n && gear.length < 12; i++) gear.push({ ...g }); }, found = (q: string) => GEAR.find((g) => g.name === q)!;
  for (let m; (m = take(new RegExp(`${many}(\\d{2,3})\\s*(?:-?\\s*a|-?\\s*amps?)?\\s*(?:non[- ]?fused |fused |safety |heavy duty )*(?:disconnects?|disco|safety switch(?:es)?|switch(?:es)?)\\b`)));) { const want = Number(m[2]), g = GEAR.filter((q) => /disconnect/.test(q.name)).find((q) => parseInt(q.name) >= want); if (!g) return { error: "The biggest disconnect here is 400 amp. Add it as a box with its size, like 30 x 60 box 250 lb." }; put(g, count(m[1])); if (parseInt(g.name) !== want) assumed.push(`used the ${g.name} size for ${want} amp`); }
  for (let m; (m = take(new RegExp(`${many}(\\d+(?:\\.\\d+)?)\\s*"? x (\\d+(?:\\.\\d+)?)\\s*"?\\s*(?:x \\d+(?:\\.\\d+)?\\s*"?\\s*)?(?:nema \\d\\w? )?(?:junction |pull |j-?|control |electrical )*(box(?:es)?|cabinets?|enclosures?|can|gutter|trough|panels?|transformers?)(?:[ ,]*(?:at |weigh(?:s|ing) )?(\\d+)\\s*(?:lbs?|pounds?))?`)));) { const w = Number(m[2]), h = Number(m[3]), k = GEAR.find((g) => g.w === w && g.h === h && /box/.test(g.name)), lb = m[5] ? Number(m[5]) : k?.lb ?? Math.max(8, Math.round((w * h) / 9.6)); if (w > 240 || h > 240) return { error: "That box is bigger than 20 feet." }; put({ name: `${w} x ${h} ${/box/.test(m[4]!) ? "box" : m[4]!.replace(/s$/, "")}`, w, h, lb: Math.min(5000, lb) }, count(m[1])); if (!m[5]) assumed.push(`the ${w} x ${h} weighs about ${lb} lb`); }
  for (const [re, g] of [["(?:(\\d{2,3})\\s*(?:a|amps?)\\s*)?(?:panel ?boards?|panels?|load ?centers?|breaker panels?)", "Panelboard"], ["(?:()meter (?:sockets?|cans?|bases?)|meters?)", "Meter socket"], ["(?:()motor )?starters?", "Motor starter"], ["(?:()variable frequency drives?|vfds?|drives?)", "Drive (VFD)"], ["(?:()disconnects?|discos?|safety switch(?:es)?)", "60 A disconnect"], ["(?:()junction |pull |j-?)?box(?:es)?", "12 x 12 box"]] as const) for (let m; (m = take(new RegExp(`${many}${re}\\b`)));) { put(found(g), count(m[1])); if (/60 A|12 x 12/.test(g)) assumed.push(`the ${/60/.test(g) ? "disconnect is 60 amp" : "box is 12 x 12"}`); }

  if (/\bkva\b|\btransformers?\b/.test(s)) return { error: "Give the transformer's size and weight, like: stand for a 24 x 30 transformer 350 lb." };

  // ---- what kind of support it is ----
  const roof = /\broof\b/.test(s), wall = /\bwall\b/.test(s), deck = clear !== null || /\bfloor to (?:deck|ceiling|structure)\b|\bto (?:the )?(?:deck|ceiling)\b/.test(s), hang = /\btrapeze?s?\b|\bhang(?:er|ers|ing)?\b|\bhung\b|\bsuspended\b|\boverhead\b|\bceiling\b/.test(s), stand = /\bstands?\b|\bfloor\b|\bposts?\b|\blegs?\b|\bgoal ?posts?\b|\bh[- ]?frame\b/.test(s), rack = /\bracks?\b|\bframe\b|\bskid\b|\bshel(?:f|ves)\b|\bstrut\b|\bunistrut\b/.test(s);
  const levelsM = take(/\b(\d+|one|two|three|four|five)[- ]*(?:levels?|tiers?|tier(?:ed)?)\b/), levels = levelsM ? Math.min(5, count(levelsM[1])) : 1, railsM = take(new RegExp(String.raw`\b(\d+|${Object.keys(WORDS).join("|")})\s+(?:rails?|cross ?bars?|cross ?members?|shel(?:f|ves)|rungs?|struts?)\b`));

  // ---- conduits, a level at a time ----
  const tiers: Pipe[][] = []; let type: CType = "EMT", typed = false; const typeOf = (q: string | undefined): CType | null => (!q ? null : /emt/.test(q) ? "EMT" : /imc/.test(q) ? "IMC" : /rmc|grc|rigid|galv/.test(q) ? "RMC" : /pvc|sch/.test(q) ? "PVC" : null);
  const first = /\b(emt|imc|rmc|grc|rigid|galvanized|pvc)\b/.exec(s); if (first) { type = typeOf(first[1])!; typed = true; }
  const parts = s.split(/\b(?:over|above|on top of|with a second (?:level|tier) of|(?:second|2nd|third|3rd|next|bottom|lower|middle) (?:level|tier|row)(?: (?:of|with|has))?|below (?:that|it)|under (?:that|it)|then)\b/), pipe = new RegExp(String.raw`(?<=^|[\s,(])(?:(\d+|${Object.keys(WORDS).join("|")})\s*(?:-|x|ea\.?|each|runs? of|pcs?|sticks? of)?\s*)?(?:runs? of )?(\d-\d\/\d|\d\/\d|\d(?:\.\d+)?)(?![\d.\/])\s*(?:"|in\b|inch(?:es)?|-inch)?\s*(emt|imc|rmc|grc|rigid|galvanized|pvc|sch(?:edule)? ?[48]0)?\s*(conduits?|pipes?|runs?)?(?:\s*x\s*(\d+)(?!\s*["']|\d|\s*(?:in|ft)))?`, "g");
  for (const part of parts) {
    const tier: Pipe[] = [];
    for (const m of part.matchAll(pipe)) { const size = sizeOf(m[2]!); if (!size) continue; const marked = /"|in\b|inch/.test(m[0]) || !!m[3] || !!m[4]; if (!marked && !m[1]) continue; if (!m[1] && !m[5]) assumed.push(`one ${size}" conduit`); const t = typeOf(m[3]) ?? type; tier.push({ size, type: t, qty: Math.min(40, Math.max(1, Math.round(count(m[1] ?? m[5])))) }); }
    if (tier.length) tiers.push(tier);
  }
  while (tiers.length === 1 && tiers.length < levels) { for (let i = 1; i < levels; i++) tiers.push(tiers[0]!.map((p) => ({ ...p }))); }

  const done = (a: StrutAssembly): StrutRead => { const left = [...s.matchAll(/\d+(?:-\d+\/\d+|\/\d+)?\s*(?:"|'|ft|feet|inch(?:es)?|lbs?)/g)].map((m) => m[0].trim()); return { a, assumed: [...new Set(assumed)], unused: tiers.length ? [] : left }; };
  if (gear.length) {
    const wallRack = wall && !stand, top = mount ?? (tall ?? (roof ? 36 : 66)); if (mount === null && tall === null) assumed.push(`the tops are at ${fmtIn(top)}`);
    const b = standFor(gear, Math.min(480, Math.max(top, ...gear.map((g) => g.h + (wallRack ? 0 : 6)))), { base: deck ? "deck" : roof ? "roof" : wallRack ? "wall" : "floor", single, braces, joint: single ? "fitting" : "bolt", ...(clear ? { clearIn: Math.min(480, Math.max(24, clear)) } : {}) });
    if (deck && clear === null) assumed.push("it is 10 ft from floor to structure");
    const a: StrutAssembly = { ...newAssembly(id, name, "build"), build: b, channel: chan, endCaps: caps };
    if (tiers.length) assumed.push("the conduits aren't on this one. Make them their own support"); return { ...done(a) };
  }
  if (tiers.length) {
    const kind = hang || drop !== null || rodM ? "trapeze" as const : wall ? "wall" as const : stand || roof ? "floor" as const : "trapeze" as const; if (!hang && drop === null && !rodM && !wall && !stand && !roof) assumed.push("it hangs from above as a trapeze");
    const a: StrutAssembly = { ...newAssembly(id, name, kind), tiers: tiers.slice(0, 5), channel: chan, rod, endCaps: caps }; if (!typed) assumed.push("the conduit is EMT");
    const max = Math.min(...a.tiers.flat().map(maxSpacingFt)), said2 = every ? Math.round((inches(every, 1) / 12) * 2) / 2 : null, asFeet = every && every[1] === undefined && !/"|in/.test(every[0]) ? Number(every[3]) : said2; a.spacingFt = Math.min(20, Math.max(1, asFeet ?? Math.min(10, max))); if (!every) assumed.push(`one every ${a.spacingFt} ft`);
    const h = kind === "trapeze" ? drop ?? tall : tall ?? drop; if (kind !== "wall") { if (h !== null) a.heightIn = Math.min(480, Math.max(4, h)); else assumed.push(kind === "trapeze" ? `a ${fmtIn(a.heightIn)} drop` : `${fmtIn(a.heightIn)} posts`); }
    if (kind === "trapeze") { if (anchor) a.anchor = anchor; else assumed.push("beam clamps on top"); } if (gap) a.gapIn = Math.min(24, Math.max(0, inches(gap, 1))); if (levelIn) a.tierIn = Math.min(60, Math.max(3, levelIn)); else if (a.tiers.length > 1) assumed.push(`${a.tierIn}" between levels`);
    if (wide !== null && wide > layoutOf(a).channelIn) assumed.push(`the channel is ${fmtIn(layoutOf(a).channelIn)}, sized to the conduits instead of ${fmtIn(wide)}`);
    return done(a);
  }
  if (stand || rack || hang || wall || wide !== null || tall !== null) {
    const pair = take(new RegExp(`${LEN}\\s*(?:x|by)\\s*${LEN}`)); const w = wide ?? (pair ? inches(pair, 1) : null), h = tall ?? drop ?? (pair ? inches(pair, 4) : null);
    if (w === null && h === null) return { error: `Say what it holds or how big it is. Try "trapeze for four 2" EMT" or "rack 48 wide, 72 tall, 4 rails".` };
    const a: StrutAssembly = { ...newAssembly(id, name, "frame"), widthIn: Math.min(240, Math.max(12, w ?? 48)), heightIn: Math.min(480, Math.max(4, h ?? 72)), rails: railsM ? Math.min(12, Math.max(1, count(railsM[1]))) : 3, channel: chan, endCaps: caps };
    if (w === null) assumed.push('48" wide'); if (h === null) assumed.push('72" tall'); if (!railsM) assumed.push("3 rails"); return done(a);
  }
  return { error: `That didn't have a strut support in it. Try "trapeze for four 2" EMT, 24" drop, every 8 ft" or "stand for two 60 amp disconnects".` };
}
export const STRUT_TRY = ['Trapeze for four 2" EMT and two 1", 24" drop, every 8 ft', "Stand for two 60 amp disconnects and a panel, braced", "Rack 48 wide, 72 tall, 4 rails", 'Wall rack for six 3/4" EMT'];
