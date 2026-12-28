import { orientToWall } from "./snap";
import type { Assumptions, Device, DeviceKind, Layout, Pt, Question, Room, RoomType } from "./types";
import { isLowerLevel } from "./types";
import { area, centerOf, centroid, dist, distToRoom, edgeLen, edgePoint, inset, inwardNormal, lerp, openBoundaries, pointInPoly, wallRuns } from "./geom";
import { autoCircuits } from "./circuits";
import { islandCount, loadCite, rulesFor } from "./editions";
import { assignUnits, unitOfRoom, unitsOf } from "./units";

/**
 * Residential layout rules. Each device carries a plain-language reason and a code section so a person can check it.
 * These are paraphrased summaries, not code text. Editions differ and local amendments apply: always check the adopted code and the AHJ.
 */
const HABITABLE: RoomType[] = ["bedroom", "living", "family", "dining", "office", "other"];
const isHab = (t: RoomType) => HABITABLE.includes(t);
/** Rooms where this tool does not tag AFCI. Finished basements with habitable rooms need it; confirm for the edition. */
export const NO_AFCI: RoomType[] = ["garage", "porch", "bath", "halfbath", "utility", "basement"];
export const GFCI_ROOMS: RoomType[] = ["bath", "halfbath", "kitchen", "laundry", "garage", "basement", "utility", "porch"];

type Ctx = { a: Assumptions; devices: Device[]; questions: Question[]; notes: string[]; n: Record<string, number>; lower?: boolean };
const nid = (c: Ctx, k: string) => { c.n[k] = (c.n[k] ?? 0) + 1; return `${k}-${c.n[k]}`; };

/** `loadSide`: a plain receptacle protected by the GFCI ahead of it on the run, so it stays a plain device in a GFCI room. */
function add(c: Ctx, r: Room, kind: DeviceKind, at: Pt, reason: string, cite: string, extra: Partial<Device> = {}, loadSide = false) {
  const gf = GFCI_ROOMS.includes(r.type) && (kind === "receptacle" || kind === "receptacle-gfci");
  c.devices.push({
    id: nid(c, `${r.id}-${kind}`), kind: gf && kind === "receptacle" && !loadSide ? "receptacle-gfci" : kind, at, roomId: r.id, reason, cite,
    gfci: gf || kind === "receptacle-gfci" || kind === "receptacle-weatherproof" || undefined,
    afci: !NO_AFCI.includes(r.type) && (kind.startsWith("receptacle") || kind.startsWith("light") || kind.startsWith("switch")) && kind !== "receptacle-weatherproof" ? true : undefined,
    ...extra,
  });
}

/** Even spacing along a wall piece so no point is further than `maxGap` from a device and the ends are within half of it. */
export function spread(len: number, maxGap: number): number[] {
  if (len < 2) return [];
  const n = Math.max(1, Math.ceil(len / maxGap));
  return Array.from({ length: n }, (_, i) => ((i + 0.5) * len) / n);
}

function wallReceptacles(c: Ctx, r: Room, gap: number, reason: string, cite: string, skipEdges: Set<number> = new Set()) {
  for (let e = 0; e < r.poly.length; e++) {
    if (skipEdges.has(e)) continue;
    for (const [from, to] of wallRuns(r, e)) {
      for (const d of spread(to - from, gap)) add(c, r, "receptacle", inset(r, edgePoint(r, e, from + d), 0.5), reason, cite);
    }
  }
}

/**
 * Wall space as NEC measures it: along the floor line and around corners, broken only by doorways and openings.
 * Each run is a list of pieces [edge, from, to] in order round the room.
 */
export function perimeterRuns(r: Room): { pieces: [number, number, number][]; len: number }[] {
  const n = r.poly.length, runs: { pieces: [number, number, number][]; len: number }[] = [];
  let cur: { pieces: [number, number, number][]; len: number } | null = null;
  for (let e = 0; e < n; e++) {
    const L = edgeLen(r, e), parts = wallRuns(r, e);
    for (const [a, b] of parts) {
      if (cur && a <= 1e-6) { cur.pieces.push([e, a, b]); cur.len += b - a; }
      else { cur = { pieces: [[e, a, b]], len: b - a }; runs.push(cur); }
      if (b < L - 1e-6) cur = null;
    }
  }
  // The last run may continue into the first one round the starting corner.
  if (runs.length > 1 && cur) {
    const first = runs[0], f0 = first.pieces[0];
    if (f0[1] <= 1e-6 && cur.pieces[cur.pieces.length - 1][2] >= edgeLen(r, cur.pieces[cur.pieces.length - 1][0]) - 1e-6) {
      cur.pieces.push(...first.pieces); cur.len += first.len; runs.shift();
    }
  }
  return runs;
}

/** Wall between receptacles: the 6 ft rule (12 ft) unless the job spec is tighter. */
const gapFt = (c: Ctx) => Math.min(12, Math.max(4, c.a.receptacleGapFt ?? 12));

/** Receptacles along whole wall spaces: none more than `gap`/2 from a point on the wall, one on every space of 2 ft or more. */
function spaceReceptacles(c: Ctx, r: Room, gap: number, reason: string, cite: string) {
  if (gap < 12) reason += ` The job spec spaces them every ${+gap.toFixed(1)} ft of wall, tighter than code.`;
  for (const run of perimeterRuns(r)) {
    if (run.len < 2) continue;
    for (const d of spread(run.len, gap)) {
      let left = d;
      for (const [e, a, b] of run.pieces) {
        if (left <= b - a + 1e-9) { add(c, r, "receptacle", inset(r, edgePoint(r, e, a + left), 0.5), reason, cite); break; }
        left -= b - a;
      }
    }
  }
}

/** A primary bath: 70 sq ft or more and a door into its own closet, or named primary, master or owner's. */
export const doubleVanity = (r: Room): boolean =>
  r.type === "bath" && area(r.poly) >= 70 && (r.openings.some((o) => o.toCloset) || /\b(primary|master|owner'?s?|main)\b/i.test(r.name));

function longestEdge(r: Room): number {
  let best = 0, bl = -1;
  for (let e = 0; e < r.poly.length; e++) { const l = edgeLen(r, e); if (l > bl) { bl = l; best = e; } }
  return best;
}

const FAN_ROOMS: Room["type"][] = ["bedroom", "living", "family"];
// Cans go in the main living spaces and the bigger bedrooms. A dining room gets a pendant over the table, an entry and a small office a
// ceiling fixture, and a secondary bedroom the fan's light kit (as the Plug Light Bulb takeoffs draw them).
const CAN_ROOMS: Room["type"][] = ["living", "family", "kitchen", "office", "bedroom"];
const OPEN_ROOMS: Room["type"][] = ["kitchen", "living", "family"];
const CAN_SF: Partial<Record<Room["type"], number>> = { living: 65, family: 65, kitchen: 55, office: 65, bedroom: 65 };

/** A second ceiling fan for a big open room, about a third of the way along its long side from the middle. */
function secondFan(c: Ctx, r: Room) {
  const cc = centroid(r.poly), xs = r.poly.map((p) => p.x), ys = r.poly.map((p) => p.y);
  const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys), span = Math.max(w, h);
  const at = [0.3, -0.3].map((f) => (w >= h ? { x: cc.x + f * span, y: cc.y } : { x: cc.x, y: cc.y + f * span })).find((p) => pointInPoly(p, r.poly));
  if (at) add(c, r, "fan-ceiling", at, "Second ceiling fan for a large open great room, on its own switch (assumed).", "314.27(C)", { assumed: true });
}

function lightsFor(c: Ctx, r: Room) {
  const sf = area(r.poly);
  if (r.type === "stairs") return;
  // a bath under 100 sq ft is lit by its vanity light (and the shower can when it has one), as the takeoffs draw it; a toilet room has its own light
  if ((r.type === "bath" || r.type === "halfbath") && sf < 100) return;
  if (r.type === "hall") {
    const xs = r.poly.map((p) => p.x), ys = r.poly.map((p) => p.y);
    const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys), len = Math.max(w, h);
    const k = Math.max(1, Math.round(len / 8));
    for (let i = 0; i < k; i++) {
      const t = (i + 0.5) / k, cc = centroid(r.poly);
      const at = w >= h ? { x: Math.min(...xs) + w * t, y: cc.y } : { x: cc.x, y: Math.min(...ys) + h * t };
      add(c, r, c.a.allCans ? "light-recessed" : "light", at, "Hallway lighting outlet, switched.", "210.70(A)(2)");
    }
    return;
  }
  const cc = centroid(r.poly);
  const bedFan = r.type === "bedroom" && c.a.bedroomFans !== false && sf >= 70;
  const fan = bedFan || (!!c.a.ceilingFans && FAN_ROOMS.includes(r.type) && sf >= 90 && !(c.lower && r.type !== "bedroom")); // basement ceilings are low: no fan in a rec room
  if (fan) add(c, r, "fan-ceiling", r.type === "bedroom" ? centerOf(r) : cc, r.type === "bedroom" ? "Fan-rated box at the center of the bedroom, on its own switch (assumed; most new builds frame every bedroom for a fan)." : "Ceiling fan outlet on a fan-rated box, on its own switch (assumed, as most new-build plans draw them).", "314.27(C)", { assumed: true });
  if (fan && sf >= 800 && r.type !== "bedroom") secondFan(c, r);
  const cans = !!c.a.canLights && CAN_ROOMS.includes(r.type) && (!!c.a.allCans || !(r.type === "bedroom" && sf < 250) && !(r.type === "office" && sf < 200));
  if (fan && !cans) return; // the fan's light kit is the room light
  if (r.type === "dining") { add(c, r, "light", cc, "Pendant or chandelier over the table, switched (assumed).", "210.70(A)(1)", { assumed: true }); return; }
  const pantry = r.type === "closet" && /pantry/i.test(r.name);
  const k = pantry ? Math.max(1, Math.round(sf / 30)) : r.type === "closet" ? 1 : r.type === "basement" || r.type === "garage" ? Math.max(1, Math.round(sf / 200)) : cans ? Math.max(c.a.allCans && r.type === "bedroom" ? (sf < 100 ? 2 : 4) : 2, Math.round(sf / (c.lower && r.type !== "bedroom" ? 140 : CAN_SF[r.type] ?? 55))) : Math.max(1, Math.round(sf / (r.type === "foyer" ? 120 : 130)));
  // with cans through the house, the pantry, laundry and a covered entry get them too (as the contractor takeoffs draw them)
  const smallCan = !!c.a.canLights && (pantry || r.type === "laundry" || (r.type === "porch" && /cover/i.test(r.name)) || (!!c.a.allCans && (r.type === "closet" || r.type === "foyer")));
  const kind = cans || smallCan || (r.type === "kitchen" && c.a.recessedKitchen) ? "light-recessed" : "light";
  if (k === 1) { add(c, r, kind, cc, "One switched lighting outlet in the room.", "210.70(A)(1)"); return; }
  const xs = r.poly.map((p) => p.x), ys = r.poly.map((p) => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  // an L-shaped room leaves some of its bounding box empty: lay the grid over the box's share that is room, and skip cells outside it
  const fill = Math.min(1, sf / Math.max(1, (x1 - x0) * (y1 - y0))), kk = Math.ceil(k / Math.max(0.4, fill));
  const cols = Math.ceil(Math.sqrt(kk * ((x1 - x0) / Math.max(1, y1 - y0)))), rows = Math.ceil(kk / cols);
  let placed = 0;
  for (let i = 0; i < cols && placed < k; i++) for (let j = 0; j < rows && placed < k; j++) {
    const at = { x: x0 + ((i + 0.5) * (x1 - x0)) / cols, y: y0 + ((j + 0.5) * (y1 - y0)) / rows };
    if (fill < 0.95 && !pointInPoly(at, r.poly)) continue;
    if (fan && Math.hypot(at.x - (r.type === "bedroom" ? centerOf(r).x : cc.x), at.y - (r.type === "bedroom" ? centerOf(r).y : cc.y)) < 2) continue; // leave the middle to the fan
    add(c, r, kind, at, cans ? "Recessed can, laid out about one per 45 to 60 sq ft. Change the count to suit the lighting plan." : "Room lighting, switched. Count is a starting guess from floor area; change it to suit the fixture schedule.", "210.70(A)(1)", { assumed: true });
    placed++;
  }
}

function switches(c: Ctx, r: Room) {
  // a door into a closet off the room is no way in: the switches go at the doors people come through (the closet door alone if that is all there is)
  const all = r.openings.filter((o) => o.kind !== "garage-overhead" && !o.open), ways = all.filter((o) => !o.toCloset), doors = ways.length ? ways : all.slice(0, 1);
  if (!doors.length || r.type === "closet" && r.openings.length === 0) return;
  const pos = (o: (typeof doors)[number]) => {
    const L = edgeLen(r, o.edge), d = o.offset + o.width + 0.5 <= L ? o.offset + o.width + 0.5 : Math.max(0, o.offset - 0.5);
    return inset(r, edgePoint(r, o.edge, d), 0.4);
  };
  // a basement's lights are on a 3-way pair at the top and bottom of the stairs (a door it has is one end; the rest are added with the basement). A closet with two doors still has one switch
  const threeWay = (doors.length >= 2 && r.type !== "closet") || r.type === "hall" || r.type === "stairs" || r.type === "basement";
  // Big open rooms with many doors get a third control point (a 4-way between two 3-ways).
  const big = area(r.poly) >= 400 && doors.length >= 3 && r.type !== "garage";
  const entries = threeWay ? doors.slice(0, big ? 3 : 2) : doors.slice(0, 1);
  // A garage's lights switch at the door into the house and again at the overhead door, so they can be turned off from either end.
  const overhead = r.type === "garage" && entries.length === 1 && !entries[0].toCloset ? r.openings.find((o) => o.kind === "garage-overhead") : undefined;
  // A hall's lights switch at both ends. The bedrooms and baths off it carry the doors, so a long hall can read as having one way in.
  const ends = (() => {
    if (r.type !== "hall" || entries.length !== 1) return null;
    const xs = r.poly.map((p) => p.x), ys = r.poly.map((p) => p.y), w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
    if (Math.max(w, h) < 10) return null;
    const m = centroid(r.poly), k = w >= h ? { x: w / 2 - 1.5, y: 0 } : { x: 0, y: h / 2 - 1.5 };
    return [{ x: m.x - k.x, y: m.y - k.y }, { x: m.x + k.x, y: m.y + k.y }].filter((p) => pointInPoly(p, r.poly));
  })();
  if (overhead) {
    add(c, r, "switch-3way", pos(entries[0]), "3-way switch for the garage lights at the door into the house.", "210.70(A)(2)(b)");
    add(c, r, "switch-3way", pos(overhead), "3-way switch for the garage lights by the overhead door (assumed).", "Common practice", { assumed: true });
  } else if (ends && ends.length === 2) {
    for (const p of ends) add(c, r, "switch-3way", p, "3-way switch at each end of the hall (assumed; the rooms off it hold the doors).", "210.70(A)(2)(b)", { assumed: true });
  } else entries.forEach((o, i) => add(c, r, threeWay && (entries.length > 1 || r.type === "basement") ? "switch-3way" : "switch", pos(o),
    i === 2 ? "Third control point for the room lighting; this one is a 4-way between the two 3-ways (assumed)." : threeWay && entries.length > 1 ? "Switch at each entry so lights can be controlled from either door." : "Switch for the room lighting at the entry.", threeWay ? "210.70(A)(2)(b)" : "210.70(A)(1)", i === 2 ? { assumed: true } : undefined));
  // Recessed cans are switched in zones: one more switch leg, on a dimmer, for about every 8 cans.
  const cans = c.devices.filter((d) => d.roomId === r.id && d.kind === "light-recessed").length;
  for (let z = 1; z < Math.ceil(cans / 8); z++) add(c, r, "switch-dimmer", pos(entries[0]), "Dimmer for another zone of recessed lights (assumed, about one per 8 cans).", "Common practice", { assumed: true });
  if (r.type === "kitchen" && c.devices.some((d) => d.roomId === r.id && d.kind === "light" && d.label === "Pendant"))
    add(c, r, "switch", pos(entries[0]), "Switch for the island pendants (assumed).", "Common practice", { assumed: true });
  for (let f = c.devices.filter((d) => d.roomId === r.id && d.kind === "fan-ceiling").length; f > 0; f--)
    add(c, r, "switch", pos(entries[0]), "Separate switch for the ceiling fan, beside the light switch (assumed).", "Common practice", { assumed: true });
  // a big open space on the main floor is lit in zones (kitchen, eating, living), each on its own switch leg
  const sf = area(r.poly);
  if (!c.lower && OPEN_ROOMS.includes(r.type) && sf >= 600) for (let z = 1; z < Math.round(sf / 325); z++)
    add(c, r, "switch", pos(entries[0]), "Switch for another lighting zone of the open space (assumed; kitchen, eating and living areas each on their own leg).", "Common practice", { assumed: true });
}

/** Rooms that run into each other with no wall between (kitchen into great room, great room into the stair): no receptacles on the line between them. */
const OPEN_PLAN: RoomType[] = ["kitchen", "living", "family", "dining", "foyer", "hall", "stairs"];

export function generate(rooms: Room[], a: Assumptions): { devices: Device[]; questions: Question[]; notes: string[]; assumptions: Assumptions } {
  const openEdges = openBoundaries(rooms, OPEN_PLAN);
  rooms = rooms.map((r) => (openEdges.has(r.id) ? { ...r, openings: [...r.openings, ...openEdges.get(r.id)!] } : r));
  const c: Ctx = { a: { ...a }, devices: [], questions: [], notes: [], n: {}, lower: isLowerLevel(rooms) };
  const asm = c.a;
  const ext: { room: Room; edge: number; at: Pt }[] = [];

  for (const r of rooms) {
    for (const o of r.openings) if (o.kind === "exterior") ext.push({ room: r, edge: o.edge, at: edgePoint(r, o.edge, o.offset + o.width / 2) });
  }

  // A kitchen the reader split into pieces (a kitchen and its pantry or bar, both named Kitchen) is one kitchen: its appliances go in the largest piece.
  const kitchens = rooms.filter((r) => r.type === "kitchen").sort((x, y) => area(y.poly) - area(x.poly)), mainKitchens = new Set<string>();
  for (const k of kitchens) if (![...mainKitchens].some((id) => dist(centroid(rooms.find((x) => x.id === id)!.poly), centroid(k.poly)) <= 22)) mainKitchens.add(k.id);

  for (const r of rooms) {
    const sf = area(r.poly);
    switch (r.type) {
      case "bedroom": case "living": case "family": case "dining": case "office": case "other":
        spaceReceptacles(c, r, gapFt(c), "Wall space: no point along the wall more than 6 ft from a receptacle, measured round corners, and every wall space of 2 ft or more gets one.", "210.52(A)");
        break;
      case "foyer":
        if (sf >= 60) {
          // one on each of the longest wall spaces, about one per 150 sq ft: a traced entry or entry hall has many short wall spaces, and
          // a takeoff counts the ones a person would use, not every stretch between two doors
          const runs = perimeterRuns(r).filter((x) => x.len >= 3).sort((a, b) => b.len - a.len).slice(0, Math.max(1, Math.ceil(sf / 150)));
          for (const run of runs) {
            let left = run.len / 2;
            for (const [e, a, b] of run.pieces) { if (left <= b - a + 1e-9) { add(c, r, "receptacle", inset(r, edgePoint(r, e, a + left), 0.5), "Foyer over 60 sq ft needs a receptacle on a wall space of 3 ft or more; one on each long wall space here. Add more if every wall space 3 ft or wider must have one.", "210.52(I)", { assumed: true }); break; } left -= b - a; }
          }
        }
        break;
      case "hall": {
        const xs = r.poly.map((p) => p.x), ys = r.poly.map((p) => p.y);
        if (Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) >= 10) {
          const e = longestEdge(r); add(c, r, "receptacle", inset(r, edgePoint(r, e, edgeLen(r, e) / 2), 0.5), "Hallway of 10 ft or more needs at least one receptacle.", "210.52(H)");
        }
        break;
      }
      case "kitchen": {
        let counters = r.counters;
        if (!counters?.length) {
          // the wall with the most unbroken run: cabinets do not stand in a wide opening to the next room
          const clear = (q: number) => Math.max(0, ...wallRuns(r, q).map(([x, y]) => y - x)), e = r.poly.reduce((b, _, q) => (clear(q) > clear(b) + 0.3 ? q : b), 0); counters = [{ edge: e, from: 0, to: edgeLen(r, e) }]; asm.kitchenCountersAssumed = true;
          c.questions.push({ id: `${r.id}-counters`, text: `Where are the countertops in ${r.name}? I assumed the longest wall. Mark counter runs to replace this guess.`, assumptionKey: "counters" });
        }
        for (const k of counters) {
          for (const [from, to] of wallRuns(r, k.edge)) {
            const a0 = Math.max(from, k.from), b0 = Math.min(to, k.to);
            for (const d of spread(b0 - a0, 4)) add(c, r, "receptacle-gfci", inset(r, edgePoint(r, k.edge, a0 + d), 0.5), "Counter wall: no point along the counter more than 24 in from a receptacle. GFCI at counters.", "210.52(C), 210.8(A)", { assumed: asm.kitchenCountersAssumed });
          }
        }
        // Open kitchens of 300 sq ft or more nearly always have an island; assume one when none is marked.
        const island = (r.islandFt ?? 0) >= 2 || (r.islandFt === undefined && sf >= 300);
        if (island) {
          // the island sits about 5.5 ft off the longest counter run, in the middle of it (not at the middle of a room that may include the great room)
          const run = [...counters].sort((x, y) => (y.to - y.from) - (x.to - x.from))[0], mid = edgePoint(r, run.edge, (run.from + run.to) / 2), nn = inwardNormal(r, run.edge);
          const spot = [5.5, 4.5, 3.5].map((d) => ({ x: mid.x + nn.x * d, y: mid.y + nn.y * d })).find((q) => pointInPoly(q, r.poly));
          const cc = spot ?? centroid(r.poly);
          // The plan gives the island's length at most, so its top is taken as 3 ft deep, and 6 ft long when the island itself is a guess.
          const ed = rulesFor(asm), len = r.islandFt ?? 6, top = Math.round(len * 3), n = islandCount(top, ed), guess = r.islandFt ? "" : " An island is assumed in a kitchen this size; delete this if there is none.";
          const why = ed.island === "provisions" ? "Island: a receptacle is not required, but provisions to add one are. One is drawn because most are still installed." : ed.island === "by-area" ? `Island: one receptacle for the first 9 sq ft of top and one per 18 sq ft after that (${top} sq ft assumed at 3 ft deep).` : "Island or peninsula of 12 in by 24 in or more needs at least one receptacle.";
          for (let k = 0; k < n; k++) add(c, r, "receptacle-gfci", { x: cc.x + (k - (n - 1) / 2) * Math.min(3, (len - 1) / Math.max(1, n - 1)), y: cc.y }, why + guess, "210.52(C)(2)", { assumed: true });
          if (sf >= 300) for (const dx of [-3, 0, 3]) add(c, r, "light", { x: cc.x + dx, y: cc.y + 1.5 }, "Pendant over the island (assumed).", "210.70(A)(1)", { assumed: true, label: "Pendant" });
        }
        // An open kitchen and great room: the walls away from the counters are living space and follow the general wall-space rule.
        if (sf >= 400) {
          const cuts = counters.map((k) => ({ edge: k.edge, offset: k.from, width: k.to - k.from, kind: "opening" as const }));
          spaceReceptacles(c, { ...r, type: "living", openings: [...r.openings, ...cuts] }, gapFt(c), "Living part of the open great room: no point along the wall more than 6 ft from a receptacle.", "210.52(A)");
        }
        // A kitchen that opens into the living area gets the living room's ceiling fan.
        if (c.a.ceilingFans && sf >= 600) { const cc = centroid(r.poly); add(c, r, "fan-ceiling", { x: cc.x, y: cc.y - 6 }, "Ceiling fan in the living part of the open great room (assumed).", "314.27(C)", { assumed: true }); }
        // one of 750 sq ft and up (kitchen, eating and living in one space, the living part alone the size of a big family room) gets a second, over the far end of its long side
        if (c.a.ceilingFans && sf >= 750) secondFan(c, r);
        if (mainKitchens.has(r.id)) {
        if (asm.range === "electric") add(c, r, "receptacle-240", inset(r, edgePoint(r, longestEdge(r), edgeLen(r, longestEdge(r)) * 0.5), 0.8), "Electric range, 240 V, 40 or 50 A. Location is a guess; move it to the range.", "210.19(A)(3), 422.10", { amps: 50, volts: 240, assumed: true, label: "Range" });
        if (asm.dishwasher) add(c, r, "receptacle-dedicated", inset(r, edgePoint(r, longestEdge(r), edgeLen(r, longestEdge(r)) * 0.3), 0.8), "Dishwasher on its own circuit (assumed). Move it to the sink cabinet.", `422.10, ${rulesFor(asm).dishwasherCite}`, { amps: 20, volts: 120, assumed: true, label: "Dishwasher" });
        if (asm.disposal) add(c, r, "switch", inset(r, edgePoint(r, longestEdge(r), edgeLen(r, longestEdge(r)) * 0.38), 0.5), "Disposal switch at the counter beside the sink (assumed).", "422.31(B)", { assumed: true, label: "Disposal" });
        if (asm.disposal) add(c, r, "receptacle-dedicated", inset(r, edgePoint(r, longestEdge(r), edgeLen(r, longestEdge(r)) * 0.35), 0.8), "Disposal (assumed), under the sink.", "422.10", { amps: 20, volts: 120, assumed: true, label: "Disposal" });
        if (asm.microwave) add(c, r, "receptacle-dedicated", inset(r, edgePoint(r, longestEdge(r), edgeLen(r, longestEdge(r)) * 0.6), 0.8), "Microwave or hood (assumed) on its own circuit.", "422.10", { amps: 20, volts: 120, assumed: true, label: "Microwave" });
        add(c, r, "receptacle-dedicated", inset(r, edgePoint(r, longestEdge(r), edgeLen(r, longestEdge(r)) * 0.9), 0.8), "Refrigerator receptacle (assumed), common practice on its own circuit.", "210.52(B)(1) ex. 2", { amps: 20, volts: 120, assumed: true, label: "Fridge" });
        }
        break;
      }
      case "bath": case "halfbath": {
        const e = longestEdge(r), at = inset(r, edgePoint(r, e, edgeLen(r, e) / 2), 0.5);
        // a toilet room off a bath has no basin: a light and a fan, no receptacle
        const wc = /\b(toilet|w\.?\/?c\.?)(\s|$)/i.test(r.name) && area(r.poly) < 35;
        if (wc) add(c, r, "light", centroid(r.poly), "Toilet room light, switched.", "210.70(A)(1)");
        else if (doubleVanity(r)) {
          // A primary bath (70 sq ft or more, opening to its own closet or named primary): a double vanity with a light over
          // each basin (as the Kinas scope and the Richland plan both have it) and a receptacle beside each basin, the first
          // one a GFCI feeding the second. Richland draws four along its vanity and Kinas one, so two is the code reading.
          const L = edgeLen(r, e), V = Math.min(7, L * 0.75), mid = L / 2;
          [-0.4, 0.4].forEach((f, i) => add(c, r, i ? "receptacle" : "receptacle-gfci", inset(r, edgePoint(r, e, mid + f * V), 0.5),
            i ? "Receptacle by the second basin of the double vanity, protected by the GFCI by the first (assumed)." : "Bath: a receptacle within 3 ft of each basin; this GFCI also protects the one by the second basin. Double vanity assumed in a primary bath; move to the vanity.", "210.52(D), 210.8(A)", { assumed: true }, i > 0));
          [-0.25, 0.25].forEach((f) => add(c, r, "light", inset(r, edgePoint(r, e, mid + f * V), 0.5), "Vanity light over each basin of the double vanity (assumed).", "210.70(A)(1)", { assumed: true }));
        } else {
          add(c, r, "receptacle-gfci", at, "Bath: at least one GFCI receptacle within 3 ft of the basin edge. Basin location is assumed; move it to the vanity.", "210.52(D), 210.8(A)", { assumed: true });
          add(c, r, "light", { x: at.x, y: at.y }, "Vanity light, switched (assumed over the basin).", "210.70(A)(1)", { assumed: true });
        }
        add(c, r, "fan-exhaust", centroid(r.poly), "Exhaust fan or window for ventilation.", "IRC R303.3", { assumed: true });
        if (r.openings.some((o) => o.kind !== "garage-overhead")) { const o = r.openings.find((x) => x.kind !== "garage-overhead")!, L = edgeLen(r, o.edge);
          add(c, r, "switch", inset(r, edgePoint(r, o.edge, Math.min(L, o.offset + o.width + 0.9)), 0.4), "Separate switch for the exhaust fan (assumed).", "IRC R303.3", { assumed: true });
          // A full bath of 40 sq ft or more has a tub or shower: a wet-location can over it on its own switch, as plans usually draw it.
          if (r.type === "bath" && area(r.poly) >= 40) {
            const far = r.poly.reduce((b, p) => (Math.hypot(p.x - at.x, p.y - at.y) > Math.hypot(b.x - at.x, b.y - at.y) ? p : b), r.poly[0]);
            add(c, r, "light-recessed", lerp(far, centroid(r.poly), 0.35), "Wet-location recessed light over the tub or shower (assumed). Move it over the shower.", "410.10(A)", { assumed: true, label: "Shower" });
            add(c, r, "switch", inset(r, edgePoint(r, o.edge, Math.min(L, o.offset + o.width + 1.3)), 0.4), "Separate switch for the shower light (assumed).", "Common practice", { assumed: true });
          } }
        break;
      }
      case "laundry": {
        const e = longestEdge(r);
        add(c, r, "receptacle-gfci", inset(r, edgePoint(r, e, edgeLen(r, e) * 0.25), 0.5), "Laundry receptacle on a dedicated 20 A circuit.", "210.52(F), 210.11(C)(2)", { amps: 20, volts: 120 });
        if (asm.dryer === "electric") add(c, r, "receptacle-240", inset(r, edgePoint(r, e, edgeLen(r, e) * 0.75), 0.6), "Electric dryer, 240 V, 30 A.", loadCite("210.11, 220.54", asm), { amps: 30, volts: 240, label: "Dryer", assumed: true });
        else if (asm.dryer === "gas") add(c, r, "receptacle", inset(r, edgePoint(r, e, edgeLen(r, e) * 0.75), 0.6), "Gas dryer needs a 120 V receptacle.", "210.52(F)", { assumed: true });
        break;
      }
      case "garage": {
        const bays = r.bays ?? Math.max(1, Math.round(sf / 200));
        let n = 0;
        for (let e = 0; e < r.poly.length && n < Math.max(bays, 1); e++) for (const [from, to] of wallRuns(r, e)) for (const d of spread(to - from, 20)) { if (n < Math.max(bays, 1)) { add(c, r, "receptacle-gfci", inset(r, edgePoint(r, e, from + d), 0.5), "Attached garage: at least one GFCI receptacle per vehicle bay.", "210.52(G), 210.8(A)"); n++; } }
        if (asm.ev) add(c, r, "receptacle-240", centroid(r.poly), "EV charger, 240 V, 50 A (assumed). Move it to the charging spot.", "625.40, 210.8", { amps: 50, volts: 240, assumed: true, label: "EV" });
        add(c, r, "receptacle-dedicated", centroid(r.poly), "Overhead door opener receptacle in the ceiling (assumed).", "210.52(G)", { amps: 20, volts: 120, assumed: true, label: "Opener" });
        break;
      }
      case "basement": case "utility": {
        if (r.type === "utility" || sf <= 400) {
          // one or two on the longest wall spaces (measured round corners), not one on every jog of a traced outline
          const runs = perimeterRuns(r).filter((x) => x.len >= 3).sort((a, b) => b.len - a.len);
          const wall = runs.reduce((t, x) => t + x.len, 0), n = Math.min(runs.length, Math.max(1, Math.ceil(wall / 80)));
          for (const run of runs.slice(0, n)) {
            let left = run.len / 2;
            for (const [e, a, b] of run.pieces) { if (left <= b - a + 1e-9) { add(c, r, "receptacle", inset(r, edgePoint(r, e, a + left), 0.5), "Unfinished basement or utility space: at least one GFCI receptacle; about one per 80 ft of wall here.", "210.52(G)"); break; } left -= b - a; }
          }
          break;
        }
        // a big unfinished basement: about one receptacle per 50 ft of wall, on the longest runs, rather than one on every jog of the outline
        const runs: { e: number; from: number; to: number }[] = [];
        for (let e = 0; e < r.poly.length; e++) for (const [from, to] of wallRuns(r, e)) if (to - from >= 6) runs.push({ e, from, to });
        runs.sort((a, b) => b.to - b.from - (a.to - a.from));
        const wall = runs.reduce((s, x) => s + x.to - x.from, 0), n = Math.max(2, Math.ceil(wall / 50));
        for (let i = 0; i < Math.min(n, runs.length * 3); i++) {
          const x = runs[i % runs.length], on = Math.ceil((n - (i % runs.length)) / runs.length), k = Math.floor(i / runs.length);
          add(c, r, "receptacle", inset(r, edgePoint(r, x.e, x.from + ((k + 0.5) * (x.to - x.from)) / on), 0.5), "Unfinished basement: receptacles spaced along the long walls, all GFCI. Count is a starting guess, about one per 50 ft of wall.", "210.52(G)(3), 210.8(A)(5)", { assumed: true });
        }
        // the stairs come down from the floor above, so the lights are switched at the top and the bottom
        const doors = r.openings.filter((o) => o.kind !== "garage-overhead").length;
        for (let i = doors; i < 2; i++) add(c, r, "switch-3way", inset(r, edgePoint(r, runs[0]?.e ?? 0, 1 + i * 1.5), 0.4), `3-way switch for the basement lights at the ${i ? "top" : "bottom"} of the stairs (assumed; the stairs and their door are on the floor above).`, "210.70(A)(2)(c)", { assumed: true });
        break;
      }
      default: break;
    }
    lightsFor(c, r); switches(c, r);
  }

  // Exterior: receptacles at the first two exterior doors, lights at every exterior door.
  ext.forEach((x, i) => {
    const at = lerp(x.at, centroid(x.room.poly), -0.06);
    add(c, x.room, "light-exterior", at, "Outdoor lighting outlet at an exterior entrance, switched inside.", "210.70(A)(2)(a)");
    add(c, x.room, "switch", lerp(x.at, centroid(x.room.poly), 0.08), "Switch inside the door for the outdoor light.", "210.70(A)(2)(a)");
  });
  // Coach lights at each overhead garage door, one on each side, switched from inside the garage.
  for (const r of rooms) for (const [k, o] of r.openings.filter((x) => x.kind === "garage-overhead").entries()) {
    for (const d of [o.offset - 1, o.offset + o.width + 1]) add(c, r, "light-exterior", lerp(edgePoint(r, o.edge, Math.max(0, Math.min(edgeLen(r, o.edge), d))), centroid(r.poly), -0.04), "Coach light beside the overhead garage door (assumed; common practice, not required).", "210.70(A)(2)", { assumed: true });
    if (k === 0) add(c, r, "switch", inset(r, edgePoint(r, o.edge, Math.max(0, o.offset - 2)), 0.4), "Switch for the garage door lights, one for all the doors (assumed).", "210.70(A)(2)", { assumed: true });
  }
  // Two outdoor GFCI receptacles are always wanted, one front and one rear (210.52(E)). When no exterior door was marked, find the outside walls
  // from the plan: the front is the entry, foyer or porch side, the rear the outside wall farthest from it.
  const outer: { room: Room; edge: number; at: Pt; out: Pt }[] = [];
  for (const r of rooms) for (let e = 0; e < r.poly.length; e++) {
    const L = edgeLen(r, e); if (L < 3 || /garage|basement|closet|bath|laundry/.test(r.type)) continue;
    const mid = edgePoint(r, e, L / 2), n = inwardNormal(r, e), out = { x: mid.x - n.x * 1.2, y: mid.y - n.y * 1.2 };
    if (rooms.some((o) => pointInPoly(out, o.poly))) continue; // another room is there: not an outside wall
    outer.push({ room: r, edge: e, at: mid, out });
  }
  const frontOf = () => ext[0] ?? outer.filter((x) => /foyer|entry|porch/.test(x.room.type)).sort((a, b) => edgeLen(b.room, b.edge) - edgeLen(a.room, a.edge))[0] ?? outer.filter((x) => x.room.type !== "garage")[0];
  const rearOf = (front: { at: Pt } | undefined) => ext[1] ?? (front ? outer.filter((x) => /living|great|family|dining|kitchen|bedroom|porch|patio/.test(x.room.type) && dist(x.at, front.at) > 12).sort((a, b) => dist(b.at, front.at) - dist(a.at, front.at))[0] : undefined);
  const frontX = frontOf(), rearX = rearOf(frontX);
  const outdoorAt = (x: { room: Room; at: Pt }) => lerp(x.at, centroid(x.room.poly), -0.15);
  if (!ext.length && asm.outdoorReceptacles.front && frontX) add(c, frontX.room, "receptacle-weatherproof", outdoorAt(frontX), "Front outdoor receptacle, GFCI and weatherproof, readily accessible at grade. No exterior door was marked, so the front wall is assumed from the entry or porch.", "210.52(E)(1), 210.8(A)(3)", { assumed: true, label: "Front" });
  if (!ext.length && asm.outdoorReceptacles.rear && rearX && rearX !== frontX) add(c, rearX.room, "receptacle-weatherproof", outdoorAt(rearX), "Rear outdoor receptacle, GFCI and weatherproof, on the outside wall opposite the front. Assumed from the plan; move it to the patio or rear door.", "210.52(E)(1), 210.8(A)(3)", { assumed: true, label: "Rear" });
  if (asm.outdoorReceptacles.front) { const x = ext[0]; if (x) add(c, x.room, "receptacle-weatherproof", lerp(x.at, centroid(x.room.poly), -0.15), "Front outdoor receptacle, GFCI and weatherproof, readily accessible at grade. Which door is the front is assumed.", "210.52(E)(1), 210.8(A)(3)", { assumed: true, label: "Front" }); else c.questions.push({ id: "ext-front", text: "No exterior doors are marked, so no outdoor receptacles were placed. Mark the exterior doors." }); }
  if (asm.outdoorReceptacles.rear) { const x = ext[1] ?? ext[0]; if (x) add(c, x.room, "receptacle-weatherproof", lerp(x.at, centroid(x.room.poly), -0.15), "Rear outdoor receptacle, GFCI and weatherproof.", "210.52(E)(1), 210.8(A)(3)", { assumed: true, label: "Rear" }); }

  if (asm.ev && !rooms.some((r) => r.type === "garage")) c.questions.push({ id: "ev-place", text: "The EV charger is on but no garage is drawn, so no outlet or circuit was placed for it. The service load still includes it. Add the outlet where it goes.", assumptionKey: "ev" });

  // Low voltage: a TV outlet on the longest wall of each bedroom, living room and office, and a doorbell chime by the entry (assumed).
  if (asm.lowVoltage) {
    for (const r of rooms.filter((x) => ["bedroom", "living", "family"].includes(x.type) || (x.type === "office" && area(x.poly) >= 120))) {
      const run = perimeterRuns(r).sort((a, b) => b.len - a.len)[0]; if (!run) continue;
      let left = run.len / 2;
      for (const [e, a0, b0] of run.pieces) { if (left <= b0 - a0 + 1e-9) { add(c, r, "tv", inset(r, edgePoint(r, e, a0 + left), 0.5), "TV outlet on the longest wall (assumed; low voltage, no circuit).", "800 / 820", { assumed: true }); break; } left -= b0 - a0; }
    }
    const entry = rooms.find((r) => r.type === "foyer") ?? ext[0]?.room;
    if (entry) add(c, entry, "doorbell", centroid(entry.poly), "Doorbell chime by the front entry, with its transformer at the panel (assumed).", "725", { assumed: true });
  }

  // Alarms: inside each sleeping room within 5 ft of its door, outside the sleeping rooms within 10 ft of their doors (one in the hall can
  // cover two doors), one on each story, and CO. Never in a kitchen.
  const bedrooms = rooms.filter((r) => r.type === "bedroom" || r.sleeping);
  const hx = rooms.filter((x) => !["porch", "garage"].includes(x.type)).flatMap((x) => x.poly), fx0 = Math.min(...hx.map((p) => p.x)), fx1 = Math.max(...hx.map((p) => p.x)), fy0 = Math.min(...hx.map((p) => p.y)), fy1 = Math.max(...hx.map((p) => p.y));
  const inHouse = (p: Pt) => hx.length > 0 && p.x > fx0 + 0.5 && p.x < fx1 - 0.5 && p.y > fy0 + 0.5 && p.y < fy1 - 0.5; // not outside the house's walls
  const doorways = (r: Room) => r.openings.filter((o) => (o.kind === "door" || o.kind === "opening") && !o.toCloset && !o.open);
  /** The door a person walks through to reach the rest of the house: its center, and the unit vector pointing into the room. A door guess on an outside wall is passed over. */
  const doorAt = (r: Room) => {
    for (const o of doorways(r)) {
      const D = edgePoint(r, o.edge, o.offset + o.width / 2), n = inwardNormal(r, o.edge), O = { x: D.x - n.x * 3, y: D.y - n.y * 3 };
      if (inHouse(O) && !rooms.some((x) => x.id !== r.id && ["garage", "porch"].includes(x.type) && pointInPoly(O, x.poly))) return { D, n };
    }
    return null;
  };
  /** A point inside the room a few feet in from its door (within 5 ft), else the middle of the room. */
  const nearDoor = (r: Room): Pt => {
    const d = doorAt(r); if (!d) return inset(r, centroid(r.poly), 0);
    for (const k of [3.5, 3, 2.5, 2, 1.5]) { const q = { x: d.D.x + d.n.x * k, y: d.D.y + d.n.y * k }; if (pointInPoly(q, r.poly)) return q; }
    return inset(r, centroid(r.poly), 0);
  };
  for (const r of bedrooms) add(c, r, "smoke", nearDoor(r), "Smoke alarm in each sleeping room, within 5 ft of the door, interconnected with the rest.", "IRC R314.3 / NFPA 72");
  // an office, den or sewing room with a door can be slept in, and designers and inspectors treat it as one: it gets its alarm too
  for (const r of rooms) if (r.type === "office" && !r.sleeping) add(c, r, "smoke", nearDoor(r), "Smoke alarm in the office or den, which can serve as a bedroom (assumed).", "IRC R314.3 / NFPA 72", { assumed: true });
  // and one on each story, basements included
  // An open basement can be read as several pieces split by its furnace or closet notes, with no wall between them: one alarm covers
  // the pieces that touch, on the biggest. Two units' basements meet only across a foundation wall, which keeps them apart.
  const segD = (p: Pt, a: Pt, b: Pt) => { const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L)) : 0; return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy); };
  const near = (u: Room, v: Room) => u.poly.some((p) => v.poly.some((_, i) => segD(p, v.poly[i], v.poly[(i + 1) % v.poly.length]) < 0.4)) || v.poly.some((p) => u.poly.some((_, i) => segD(p, u.poly[i], u.poly[(i + 1) % u.poly.length]) < 0.4));
  const bases = rooms.filter((x) => x.type === "basement"), bGroup = bases.map((_, i) => i), bFind = (i: number): number => (bGroup[i] === i ? i : (bGroup[i] = bFind(bGroup[i])));
  for (let i = 0; i < bases.length; i++) for (let j = i + 1; j < bases.length; j++) if (near(bases[i], bases[j])) bGroup[bFind(i)] = bFind(j);
  const bBiggest = new Map<number, Room>(); bases.forEach((r, i) => { const g = bFind(i), cur = bBiggest.get(g); if (!cur || area(r.poly) > area(cur.poly)) bBiggest.set(g, r); });
  for (const r of bBiggest.values()) add(c, r, "smoke-co", centroid(r.poly), "Smoke and CO alarm in the basement: one on each story, near the stairs, interconnected.", "IRC R314.3(3), R315.2", { assumed: true });
  const alarmAt = new Set<string>();
  const alarm = (r: Room, why: string) => { if (alarmAt.has(r.id) || r.type === "kitchen") return; alarmAt.add(r.id); add(c, r, "smoke-co", centroid(r.poly), why, "IRC R314.3, R315.2", { assumed: true }); };
  // Outside the sleeping rooms: a spot 3 ft out from each bedroom door. Doors within reach of one spot (10 ft) share an alarm.
  const NO_ALARM: RoomType[] = ["kitchen", "bedroom", "bath", "halfbath", "closet", "garage", "porch"];
  const homeFor = (p: Pt): Room | undefined => {
    const ok = rooms.filter((x) => !NO_ALARM.includes(x.type) && !x.sleeping);
    return ok.find((x) => pointInPoly(p, x.poly)) ?? ok.sort((x, y) => distToRoom(p, x) - distToRoom(p, y))[0];
  };
  const doorBeds = bedrooms.filter((r) => doorAt(r));
  const outs = doorBeds.map((r) => { const d = doorAt(r)!; return { r, D: d.D, O: { x: d.D.x - d.n.x * 3, y: d.D.y - d.n.y * 3 } }; });
  const covered = new Set<Room>();
  for (const first of outs) {
    if (covered.has(first.r)) continue;
    const mates = outs.filter((q) => !covered.has(q.r) && dist(q.O, first.O) <= 12);
    let spot = { x: mates.reduce((t, q) => t + q.O.x, 0) / mates.length, y: mates.reduce((t, q) => t + q.O.y, 0) / mates.length }, group = mates;
    if (!group.every((q) => dist(q.D, spot) <= 10)) { group = [first]; spot = first.O; }
    // never in a kitchen: step back toward the door
    const home = homeFor(spot), inKitchen = rooms.some((x) => x.type === "kitchen" && pointInPoly(spot, x.poly));
    if (inKitchen) spot = { x: first.D.x * 0.5 + spot.x * 0.5, y: first.D.y * 0.5 + spot.y * 0.5 };
    if (!home) { group.forEach((q) => covered.add(q.r)); continue; }
    group.forEach((q) => covered.add(q.r)); alarmAt.add(home.id);
    add(c, home, "smoke-co", spot, group.length > 1 ? "Smoke and CO alarm outside the bedrooms, within 10 ft of both their doors, so it covers both (assumed placement)." : "Smoke and CO alarm outside this bedroom, within 10 ft of its door (CO needed with fuel-burning appliances or an attached garage).", "IRC R314.3, R315.2", { assumed: true });
  }
  const halls = rooms.filter((r) => r.type === "hall");
  const loose = bedrooms.filter((r) => !doorAt(r)); // no door read on these: fall back to the room next to them
  if (halls.length && !doorBeds.length) halls.forEach((r) => alarm(r, "Smoke and CO alarm outside the sleeping areas (CO needed with fuel-burning appliances or an attached garage)."));
  // Each separate sleeping area (bedrooms far apart, like a split plan or an in-law suite) gets its own alarm in the nearest hall or entry.
  const outside = rooms.filter((r) => r.type === "hall" || r.type === "foyer" || r.type === "laundry");
  const groups: Room[][] = [];
  for (const b of loose) {
    const near = groups.filter((g) => g.some((x) => dist(centroid(x.poly), centroid(b.poly)) <= 30));
    const merged = [b, ...near.flat()];
    near.forEach((g) => groups.splice(groups.indexOf(g), 1));
    groups.push(merged);
  }
  if (groups.length > 1 || (!halls.length && !doorBeds.length)) for (const g of groups) {
    const best = outside.map((o) => ({ o, d: Math.min(...g.map((b) => dist(centroid(o.poly), centroid(b.poly)))) })).sort((a, b) => a.d - b.d)[0];
    if (best && best.d <= 30) alarm(best.o, "Smoke and CO alarm outside this sleeping area; each separate sleeping area needs its own (assumed placement).");
  }
  if (!alarmAt.size && bedrooms.length) alarm(bedrooms[0], "Smoke and CO alarm outside the sleeping areas (CO needed with fuel-burning appliances or an attached garage).");
  // A story with no bedroom, hall or basement room read on it (a basement whose rooms are named for their use) still needs its alarm.
  if (!bedrooms.length && !bBiggest.size && !alarmAt.size) {
    const inside = rooms.filter((r) => !["garage", "porch", "closet", "bath", "kitchen"].includes(r.type)).sort((a, b) => area(b.poly) - area(a.poly));
    const pick = inside.find((r) => r.type === "living") ?? inside[0];
    if (pick) alarm(pick, "Smoke and CO alarm: one on each story, interconnected; no bedroom or hall was read on this level (assumed placement).");
  }
  // Attached garage: a combination alarm in the room you enter from it (assumed; CO rules key on the attached garage).
  const gar = rooms.find((r) => r.type === "garage");
  if (gar) {
    const edgeGap = (r: Room) => Math.min(...r.poly.map((p) => Math.min(...gar.poly.map((q, i) => { const e = gar.poly[(i + 1) % gar.poly.length]; const dx = e.x - q.x, dy = e.y - q.y, L = dx * dx + dy * dy || 1; const t = Math.max(0, Math.min(1, ((p.x - q.x) * dx + (p.y - q.y) * dy) / L)); return Math.hypot(p.x - q.x - t * dx, p.y - q.y - t * dy); }))));
    const entry = rooms.filter((r) => r.id !== gar.id && ["foyer", "hall", "laundry"].includes(r.type)).map((r) => ({ r, d: edgeGap(r) })).filter((x) => x.d <= 2).sort((a, b) => a.d - b.d)[0];
    if (entry) alarm(entry.r, "Smoke and CO alarm by the door from the attached garage (assumed; CO is required with an attached garage, this placement is common practice).");
  }
  for (const r of rooms) if (r.merged?.length) c.questions.push({ id: `${r.id}-merged`, text: `${r.merged.join(" and ")} are drawn as one open space with no wall between. I treated it as one ${r.type} room, so all of it gets kitchen-style or room-style rules together. To split them, use Trace a room for each and delete this one.`, assumptionKey: "rooms" });
  if (rooms.length) c.questions.push({ id: "levels", text: "How many floors does the house have? Alarms, panels and 3-way stair switches were placed for the floors drawn only.", assumptionKey: "levels" });

  // Panel
  const panelRoom = rooms.find((r) => r.id === asm.panelRoomId) ?? rooms.find((r) => r.type === "utility") ?? rooms.find((r) => r.type === "garage") ?? rooms.find((r) => r.type === "basement");
  if (panelRoom) {
    // on the longest wall that has room for it: the 30 in working space clear of every door and opening
    const half = 1.75, byLen = panelRoom.poly.map((_, q) => q).sort((x, y) => edgeLen(panelRoom, y) - edgeLen(panelRoom, x));
    let e = longestEdge(panelRoom), at = edgeLen(panelRoom, e) * 0.2;
    for (const q of byLen) {
      const want = edgeLen(panelRoom, q) * 0.2, fits = wallRuns(panelRoom, q).filter(([x, y]) => y - x >= 2 * half).map(([x, y]) => Math.max(x + half, Math.min(y - half, want))).sort((x, y) => Math.abs(x - want) - Math.abs(y - want));
      if (fits.length) { e = q; at = fits[0]; break; }
    }
    add(c, panelRoom, "panel", inset(panelRoom, edgePoint(panelRoom, e, at), 0.3), "Main panel: 30 in wide by 36 in deep clear, 6.5 ft high, not in a bathroom or clothes closet.", "110.26, 240.24(D)(E)", { assumed: !asm.panelRoomId, label: "Panel" });
  } else c.questions.push({ id: "panel", text: "Where should the panel go? No utility room, garage or basement was found.", assumptionKey: "panelRoomId" });

  if (asm.hvac.condenser && (ext[1] ?? ext[0])) { const x = ext[1] ?? ext[0]; add(c, x.room, "disconnect", lerp(x.at, centroid(x.room.poly), -0.25), "A/C condenser disconnect within sight of the unit (assumed outdoor at the rear).", "440.14, 210.63", { assumed: true, label: "A/C disc." }); }
  if (asm.hvac.furnace && panelRoom) add(c, panelRoom, "receptacle-dedicated", centroid(panelRoom.poly), "Furnace circuit with a service receptacle (assumed in the same space).", "422.10, 210.63", { amps: 15, volts: 120, assumed: true, label: "Furnace" });
  if (asm.hvac.furnace) { const lr = rooms.find((r) => r.type === "living" || r.type === "family" || r.type === "hall"); if (lr) add(c, lr, "thermostat", inset(lr, edgePoint(lr, 0, edgeLen(lr, 0) / 2), 0.3), "Thermostat location (assumed).", "Manufacturer", { assumed: true }); }
  if (panelRoom && asm.waterHeater !== "gas") add(c, panelRoom, "receptacle-dedicated", lerp(centroid(panelRoom.poly), panelRoom.poly[0], 0.4), "Electric or heat-pump water heater, 240 V (assumed).", "422.13", { amps: 30, volts: 240, assumed: true, label: "Water htr" });
  if (asm.sumpPump && panelRoom) add(c, panelRoom, "receptacle-gfci", lerp(centroid(panelRoom.poly), panelRoom.poly[0], 0.6), "Sump pump receptacle (assumed).", "210.8", { amps: 20, volts: 120, assumed: true, label: "Sump" });

  return { devices: c.devices, questions: c.questions, notes: c.notes, assumptions: asm };
}

/** Devices for a whole plan. A duplex or multi-unit plan: each dwelling gets its own devices, alarms, panel and appliances, laid out as if it stood alone. */
export function generateAll(rooms: Room[], a: Assumptions): ReturnType<typeof generate> {
  const us = unitsOf(rooms);
  const g = us.length ? (() => {
    const parts = us.map((u) => generate(rooms.filter((r) => unitOfRoom(r, rooms) === u), a));
    const seenQ = new Set<string>();
    return { devices: parts.flatMap((p) => p.devices), questions: parts.flatMap((p) => p.questions).filter((q) => !seenQ.has(q.id) && !!seenQ.add(q.id)),
      notes: [...new Set(parts.flatMap((p) => p.notes)), `${us.length} dwelling units found (one kitchen each). Each has its own panel and meter position. Change a room's unit if it landed in the wrong one.`], assumptions: parts[0].assumptions };
  })() : generate(rooms, a);
  return g;
}

export function newLayout(rooms0: Room[], a: Assumptions): Layout {
  const rooms = assignUnits(rooms0);
  const g = generateAll(rooms, a);
  const devices = g.devices.map((d) => { const rot = orientToWall(rooms, d); return rot ? { ...d, rot } : d; }); // wall devices face their walls
  return { rooms, devices, circuits: autoCircuits({ devices, rooms, assumptions: g.assumptions }), assumptions: g.assumptions, questions: g.questions, notes: g.notes, suppressed: [] };
}
export { dist };
