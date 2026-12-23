import { area, centerOf, dist, edgeLen, inwardNormal, pointInPoly, wallRuns, edgePoint, distToRoom } from "../resi/geom";
import { normDeg, wallSnap } from "../resi/snap";
import type { Room } from "../resi/types";
import { KINDS, type CKind } from "./kinds";
import type { CAssumptions, CDevice, CRoom, Pt } from "./types";
import type { CRoomType } from "./names";

const asRoom = (r: CRoom) => r as unknown as Room;
export const bboxOf = (r: Pick<CRoom, "poly">) => { const xs = r.poly.map((p) => p.x), ys = r.poly.map((p) => p.y); return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }; };

/** Fixture and coverage by room type: roughly one fixture per this many square feet at usual LED output, a starting layout for a lighting designer to check. */
const LIGHT: Record<CRoomType, [CKind, number] | null> = {
  office: ["troffer24", 64], openoffice: ["troffer24", 80], conference: ["troffer24", 64], corridor: ["troffer22", 80], lobby: ["downlight", 40], vestibule: ["downlight", 40], restroom: ["troffer22", 64],
  breakroom: ["troffer24", 72], storage: ["strip", 80], janitor: ["strip", 80], electrical: ["strip", 80], mechanical: ["strip", 100], itroom: ["troffer24", 64], stair: ["strip", 80], elevator: null,
  retail: ["troffer24", 64], warehouse: ["highbay", 400], shop: ["highbay", 225], classroom: ["troffer24", 64], exam: ["troffer24", 50], kitchen: ["troffer24", 60], dining: ["downlight", 49], process: ["highbay", 300], exterior: null, other: ["troffer24", 80],
};
/** Rooms people walk through or gather in to leave: these get egress lighting on the emergency circuit. */
const EGRESS = new Set<CRoomType>(["corridor", "lobby", "vestibule", "stair", "openoffice", "restroom", "electrical", "warehouse", "retail", "shop", "process", "classroom", "dining", "kitchen", "conference"]);
const SENSOR = new Set<CRoomType>(["office", "conference", "restroom", "breakroom", "storage", "janitor", "classroom", "exam", "openoffice", "corridor"]);

/** An even grid of about `n` points inside the room. */
export function gridIn(r: CRoom, n: number): Pt[] {
  const b = bboxOf(r), w = b.x1 - b.x0, h = b.y1 - b.y0;
  const fillN = Math.max(1, Math.round((n * w * h) / Math.max(1, area(r.poly)))); // a room that is not a rectangle needs more cells to end up with n inside
  let nx = Math.max(1, Math.round(Math.sqrt((fillN * w) / Math.max(1, h)))); nx = Math.min(nx, fillN);
  const ny = Math.max(1, Math.round(fillN / nx));
  const out: Pt[] = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const p = { x: b.x0 + ((i + 0.5) * w) / nx, y: b.y0 + ((j + 0.5) * h) / ny };
    if (pointInPoly(p, r.poly) && distToRoom(p, asRoom(r)) > 0.8) out.push(p);
  }
  return out.length ? out : [centerOf(asRoom(r))];
}

const onWall = (r: CRoom, edge: number, off: number): { at: Pt; rot: number } => {
  const p = edgePoint(asRoom(r), edge, off), n = inwardNormal(asRoom(r), edge);
  return { at: { x: p.x + n.x * 0.35, y: p.y + n.y * 0.35 }, rot: normDeg((Math.atan2(n.x, -n.y) * 180) / Math.PI) };
};
/** Points along the walls no more than `gap` apart, clear of doors. */
function perimeter(r: CRoom, gap: number, minRun = 3): { at: Pt; rot: number }[] {
  const out: { at: Pt; rot: number }[] = [];
  for (let e = 0; e < r.poly.length; e++) for (const [a, b] of wallRuns(asRoom(r), e)) {
    const L = b - a; if (L < minRun) continue;
    const n = Math.max(1, Math.ceil(L / gap));
    for (let i = 0; i < n; i++) out.push(onWall(r, e, a + ((i + 0.5) * L) / n));
  }
  return out;
}
/** `n` wall points spread around the room, on its longest clear walls first. */
function spread(r: CRoom, n: number): { at: Pt; rot: number }[] {
  const runs = r.poly.flatMap((_, e) => wallRuns(asRoom(r), e).map(([a, b]) => ({ e, a, b }))).filter((x) => x.b - x.a >= 1.5).sort((x, y) => y.b - y.a - (x.b - x.a));
  if (!runs.length) return [];
  return Array.from({ length: n }, (_, i) => { const k = runs[i % runs.length], turn = Math.floor(i / runs.length), per = Math.ceil((n - (i % runs.length)) / runs.length); return onWall(r, k.e, k.a + ((turn + 0.5) * (k.b - k.a)) / per); });
}
/** Just inside the latch side of the first door; rooms with no door read get the start of their longest wall. */
function atDoor(r: CRoom, i = 0): { at: Pt; rot: number } {
  const d = r.openings.filter((o) => o.kind !== "garage-overhead")[0];
  if (d) { const L = edgeLen(asRoom(r), d.edge), after = d.offset + d.width + 0.7 + i * 0.8; return onWall(r, d.edge, after < L - 0.2 ? after : Math.max(0.2, d.offset - 0.7 - i * 0.8)); }
  let e = 0; r.poly.forEach((_, k) => { if (edgeLen(asRoom(r), k) > edgeLen(asRoom(r), e)) e = k; });
  return onWall(r, e, 1 + i * 0.8);
}

export function generate(rooms: CRoom[], a: CAssumptions): { devices: CDevice[]; notes: string[] } {
  const out: CDevice[] = [], notes: string[] = [];
  const seq = new Map<string, number>();
  const add = (r: CRoom, kind: CKind, at: Pt, reason: string, cite: string, more: Partial<CDevice> = {}) => {
    const key = `${r.id}-${kind}`, n = (seq.get(key) ?? 0) + 1; seq.set(key, n);
    const k = KINDS[kind];
    out.push({ id: `${key}-${n}`, kind, at, roomId: r.id, va: kind === "troffer24" ? a.fixtureVA : k.va, volts: k.volts, poles: k.poles, reason, cite, ...more });
  };
  for (const r of rooms) {
    const sf = area(r.poly), b = bboxOf(r), long = Math.max(b.x1 - b.x0, b.y1 - b.y0), tall = b.y1 - b.y0 > b.x1 - b.x0;
    if (r.type === "exterior" || sf < 6) continue;

    // ---- lighting ----
    const lt = LIGHT[r.type];
    if (lt) {
      const pts = gridIn(r, Math.max(1, Math.round(sf / lt[1]))), em: Pt[] = [];
      for (const p of pts) {
        const egress = EGRESS.has(r.type) && (r.type !== "conference" || sf > 750) && !em.some((q) => dist(p, q) < 32);
        if (egress) em.push(p);
        add(r, lt[0], p, `${KINDS[lt[0]].label} at about one per ${lt[1]} sq ft${egress ? ", on the emergency circuit for the path out" : ""}.`, egress ? "IBC 1008, NFPA 101 7.9" : "", { em: egress || undefined, rot: tall && (lt[0] === "troffer24" || lt[0] === "strip") ? 90 : undefined });
      }
      // ---- controls ----
      const w = atDoor(r);
      if (a.occupancySensors && SENSOR.has(r.type)) {
        const small = sf <= 150 && !["corridor", "restroom", "openoffice"].includes(r.type);
        if (small) add(r, "occwall", w.at, "Wall occupancy sensor at the door for a small room.", "IECC C405.2.1", { rot: w.rot });
        else {
          for (const p of gridIn(r, Math.max(1, Math.round(sf / 700)))) add(r, "occ", { x: p.x + 1.6, y: p.y + 1.6 }, "Ceiling occupancy sensor, about one per 700 sq ft.", "IECC C405.2.1");
          if (r.type !== "corridor" && r.type !== "restroom") add(r, ["conference", "classroom", "exam", "openoffice"].includes(r.type) ? "swdim" : "swlv", w.at, "Manual control at the door with the sensor.", "IECC C405.2", { rot: w.rot });
        }
      } else if (!["corridor", "stair", "warehouse"].includes(r.type)) add(r, "sw", w.at, "Switch at the door. Equipment rooms stay on manual switching so the lights cannot shut off on someone working.", ["electrical", "itroom"].includes(r.type) ? "NEC 110.26(D)" : "", { rot: w.rot });
      if (EGRESS.has(r.type) && ["electrical", "warehouse", "shop", "process"].includes(r.type)) { const q = atDoor(r, 1); add(r, "emunit", q.at, "Battery unit so the way out stays lit if the circuit is lost.", "IBC 1008.3", { rot: q.rot, em: true }); }
    }
    // ---- exit signs, pull stations and exterior fixtures at the ways out ----
    const doorsOut = r.openings.filter((o) => o.kind === "exterior");
    for (const o of doorsOut.slice(0, 4)) {
      const c = onWall(r, o.edge, o.offset + o.width / 2), s = onWall(r, o.edge, Math.min(edgeLen(asRoom(r), o.edge) - 0.2, o.offset + o.width + 1.6)), n = inwardNormal(asRoom(r), o.edge), p = edgePoint(asRoom(r), o.edge, o.offset + o.width / 2);
      add(r, "exit", { x: c.at.x + n.x * 0.8, y: c.at.y + n.y * 0.8 }, "Exit sign over a door to the outside.", "IBC 1013.1", { em: true });
      if (a.fireAlarm) add(r, "pullsta", s.at, "Pull station within 5 ft of the exit door.", "NFPA 72 ch. 17", { rot: s.rot });
      add(r, "wallpack", { x: p.x - n.x * 0.9, y: p.y - n.y * 0.9 }, "Light on the outside of the exit door.", "IBC 1008.2", { em: true, rot: normDeg(c.rot + 180) });
    }
    if (r.type === "corridor" && !doorsOut.length && long > 20) for (const t of [0.03, 0.97]) { const p = tall ? { x: (b.x0 + b.x1) / 2, y: b.y0 + t * (b.y1 - b.y0) } : { x: b.x0 + t * (b.x1 - b.x0), y: (b.y0 + b.y1) / 2 }; if (pointInPoly(p, r.poly)) add(r, "exit", p, "Exit sign at the end of the corridor. Point the arrow toward the way out.", "IBC 1013.1", { em: true }); }
    if (r.type === "stair") { const q = atDoor(r, 1); add(r, "exit", q.at, "Exit sign at the stair door.", "IBC 1013.1", { em: true, rot: q.rot }); }

    // ---- receptacles ----
    const rec = (kind: CKind, pts: { at: Pt; rot: number }[], why: string, cite = "", more: Partial<CDevice> = {}) => pts.forEach((p) => add(r, kind, p.at, why, cite, { rot: p.rot, ...more }));
    const along = (every: number) => { const n = Math.max(1, Math.ceil(long / every)); return Array.from({ length: n }, (_, i) => { const t = (i + 0.5) / n, p = tall ? { x: (b.x0 + b.x1) / 2, y: b.y0 + t * (b.y1 - b.y0) } : { x: b.x0 + t * (b.x1 - b.x0), y: (b.y0 + b.y1) / 2 }; const h = wallSnap([asRoom(r)], p, 60); return h ? { at: h.at, rot: h.rot } : null; }).filter((x): x is { at: Pt; rot: number } => !!x); };
    switch (r.type) {
      case "office": rec("duplex", perimeter(r, a.receptacleGapFt, 5), `Wall receptacles about ${a.receptacleGapFt} ft apart.`); break;
      case "openoffice": rec("duplex", perimeter(r, 25, 6), "Housekeeping receptacles on the walls.");
        for (const p of gridIn(r, Math.max(1, Math.round(sf / 320)))) add(r, "whip", p, "Furniture feed for about four workstations.", "NEC 605"); break;
      case "conference": case "classroom":
        rec("duplex", perimeter(r, 12, 2), r.type === "conference" ? "Meeting room of 1,000 sq ft or less: wall receptacles spaced as in a dwelling." : "Wall receptacles.", r.type === "conference" ? "NEC 210.65" : "");
        if (r.type === "conference" && sf >= 215 && Math.min(b.x1 - b.x0, b.y1 - b.y0) >= 12) add(r, "floorbox", centerOf(asRoom(r)), "Floor outlet for a meeting room 12 ft wide and 215 sq ft or more.", "NEC 210.65(B)(2)"); break;
      case "corridor": case "lobby": case "vestibule": if (sf > 60) rec("duplex", along(50), "Housekeeping receptacle, about one per 50 ft."); break;
      case "restroom": rec("gfci", [atDoor(r, 2)], "GFCI receptacle by the lavatories.", "NEC 210.8(B)");
        add(r, "exfan", { x: centerOf(asRoom(r)).x - 1.5, y: centerOf(asRoom(r)).y - 1.5 }, "Exhaust fan.", "IMC 403"); break;
      case "breakroom": { const s = spread(r, 6);
        rec("gfci", s.slice(0, 2), "Counter receptacle.", "NEC 210.8(B)"); rec("duplex", s.slice(2, 3), "Refrigerator on its own circuit.", "", { label: "Refrigerator", va: 1000 }); rec("duplex", s.slice(3, 4), "Microwave on its own circuit.", "", { label: "Microwave", va: 1500 }); rec("duplex", s.slice(4, 5), "Coffee maker on its own circuit.", "", { label: "Coffee", va: 1500 }); rec("duplex", s.slice(5, 6), "General receptacle."); break; }
      case "itroom": { const s = spread(r, 3); rec("quad", s.slice(0, 2), "Dedicated 20 A quad at the rack.", "", { label: "Rack", va: 1200 }); rec("twist", s.slice(2, 3), "L6-30 for a UPS.", "", { label: "UPS", va: 4000 }); add(r, "rack", centerOf(asRoom(r)), "Data rack.", ""); break; }
      case "electrical": case "mechanical": rec("gfci", spread(r, 1), "Receptacle within reach of the equipment for servicing it.", "NEC 210.63, 210.8(B)"); break;
      case "exam": rec("quad", spread(r, 2), "Quad at the exam table and desk."); rec("gfci", [atDoor(r, 2)], "GFCI at the sink.", "NEC 210.8(B)"); break;
      case "kitchen": rec("gfci", perimeter(r, 10, 3), "GFCI receptacles in a commercial kitchen.", "NEC 210.8(B)"); break;
      case "warehouse": case "shop": case "process": rec(r.type === "process" ? "wp" : "gfci", perimeter(r, 40, 8), "Wall receptacles about 40 ft apart.", "NEC 210.8(B)"); break;
      case "retail": case "dining": rec("duplex", perimeter(r, 20, 5), "Wall receptacles about 20 ft apart."); break;
      case "elevator": rec("gfci", spread(r, 1), "Pit receptacle.", "NEC 620.85"); add(r, "motor", centerOf(asRoom(r)), "Elevator motor. Take the size from the elevator shop drawings.", "NEC 620", { label: "Elevator", va: 25000 }); break;
      case "stair": break;
      default: if (sf > 20) rec("duplex", spread(r, sf > 200 ? 2 : 1), "General receptacle.");
    }
    if (r.type === "janitor" && a.electricWaterHeaterKw > 0 && !out.some((d) => d.kind === "waterheater")) add(r, "waterheater", spread(r, 2)[1]?.at ?? centerOf(asRoom(r)), "Electric water heater.", "NEC 422.13", { label: "Water heater", va: a.electricWaterHeaterKw * 1000 });

    // ---- data ----
    if (a.dataOutlets) {
      const nD = r.type === "office" ? Math.max(1, Math.min(2, Math.round(sf / 90))) : ["conference", "classroom", "exam", "breakroom"].includes(r.type) ? 2 : r.type === "lobby" || r.type === "retail" ? 1 : 0;
      if (nD) out.filter((d) => d.roomId === r.id && (d.kind === "duplex" || d.kind === "quad") && !d.label).slice(0, nD).forEach((d) => { const rad = ((d.rot ?? 0) * Math.PI) / 180; add(r, "data", { x: d.at.x + Math.cos(rad) * 1.1, y: d.at.y + Math.sin(rad) * 1.1 }, "Data outlet beside a receptacle.", "", { rot: d.rot }); });
      if (r.type === "conference") { const t = spread(r, 2)[1] ?? spread(r, 1)[0]; if (t) add(r, "tv", t.at, "Display location.", "", { rot: t.rot }); }
      if (sf > 900 || (r.type === "corridor" && long > 40)) for (const p of gridIn(r, Math.max(1, Math.round(sf / 2000)))) add(r, "wap", { x: p.x - 1.6, y: p.y + 1.6 }, "Wireless access point, about one per 2,000 sq ft.", "");
    }
    // ---- fire alarm ----
    if (a.fireAlarm) {
      const c = centerOf(asRoom(r));
      if (["electrical", "itroom", "elevator", "storage"].includes(r.type) && (r.type !== "storage" || sf > 100)) add(r, r.type === "elevator" ? "heat" : "smoke", { x: c.x + 1.8, y: c.y - 1.8 }, "Detector in an equipment or storage space.", "NFPA 72 ch. 17");
      else if (r.type === "mechanical" || r.type === "kitchen") add(r, "heat", { x: c.x + 1.8, y: c.y - 1.8 }, "Heat detector where a smoke detector would false alarm.", "NFPA 72 ch. 17");
      if (["corridor", "lobby", "openoffice", "conference", "classroom", "breakroom", "retail", "warehouse", "shop", "process", "dining", "restroom"].includes(r.type)) {
        const n = r.type === "corridor" ? Math.max(1, Math.ceil(long / 100)) : Math.max(1, Math.round(sf / 2500));
        const kind: CKind = r.type === "restroom" ? "strobe" : "hornstrobe";
        for (const p of r.type === "corridor" ? along(long / n) : spread(r, n)) add(r, kind, p.at, "Notification appliance. Confirm candela and spacing.", "NFPA 72 ch. 18", { rot: p.rot });
      }
    }
  }
  // ---- rooftop units: cooling load by area, laid out over the rooms they serve ----
  const cond = rooms.filter((r) => !["warehouse", "exterior", "elevator", "electrical", "mechanical", "process", "stair"].includes(r.type)), sfC = cond.reduce((s, r) => s + area(r.poly), 0);
  if (a.hvac && sfC > 300) {
    const tons = sfC / a.sfPerTon, n = Math.max(1, Math.ceil(tons / a.rtuMaxTons)), each = [3, 4, 5, 6, 7.5, 8.5, 10, 12.5, 15, 20, 25].find((t) => t >= tons / n) ?? 25;
    const bb = bboxOf({ poly: cond.flatMap((r) => r.poly) }), wide = bb.x1 - bb.x0 >= bb.y1 - bb.y0;
    const s = cond.map((r) => ({ r, c: centerOf(asRoom(r)), ar: area(r.poly) })).sort((x, y) => (wide ? x.c.x - y.c.x : x.c.y - y.c.y));
    let k = 0, acc = 0; const bins = Array.from({ length: n }, () => ({ x: 0, y: 0, w: 0, r: s[0].r }));
    for (const it of s) { const bn = bins[Math.min(n - 1, k)]; if (!bn.w) bn.r = it.r; bn.x += it.c.x * it.ar; bn.y += it.c.y * it.ar; bn.w += it.ar; acc += it.ar; while (k < n - 1 && acc >= ((k + 1) * sfC) / n) k++; }
    bins.filter((x) => x.w).forEach((x, i) => {
      const at = { x: x.x / x.w, y: x.y / x.w };
      add(x.r, "rtu", at, `Rooftop unit ${i + 1}, ${each} tons, from ${Math.round(sfC)} sq ft at ${a.sfPerTon} sq ft per ton. Use the mechanical schedule's MCA and MOCP when you have it.`, "NEC 440", { label: `RTU-${i + 1}`, va: Math.round(each * 1250) });
      add(x.r, "wp", { x: at.x + 3.2, y: at.y }, "Roof receptacle within 25 ft of the unit.", "NEC 210.63", { label: "Roof" });
      if (a.fireAlarm && each >= 5) add(x.r, "duct", { x: at.x - 3.2, y: at.y }, "Duct smoke detector over 2,000 cfm.", "IMC 606");
    });
  }
  if (a.fireAlarm && rooms.length) { const er = rooms.find((r) => r.type === "electrical") ?? rooms.find((r) => r.type === "lobby" || r.type === "vestibule") ?? rooms[0], q = atDoor(er, 2); add(er, "facp", q.at, "Fire alarm control panel on its own locked, marked circuit.", "NEC 760, NFPA 72 ch. 10", { rot: q.rot, label: "FACP" }); }
  if (!rooms.some((r) => r.type === "electrical")) notes.push("No electrical room was found. The gear is placed in the best room for it; drag it where it belongs.");
  if (rooms.some((r) => r.type === "kitchen")) notes.push("Cooking equipment is not included. Add it from the kitchen equipment schedule.");
  if (rooms.some((r) => r.type === "process" || r.type === "shop")) notes.push("Process and production equipment is not included. Add motors from the equipment schedule.");
  return { devices: out, notes };
}

/** Places for gear along the walls of the electrical room (or the best stand-in), about 3 ft apart. */
export function gearSpots(rooms: CRoom[], n: number): { at: Pt; roomId?: string }[] {
  const rank: CRoomType[] = ["electrical", "mechanical", "janitor", "storage", "shop", "warehouse", "process", "itroom"];
  const r = rooms.slice().sort((x, y) => { const f = (q: CRoom) => (rank.indexOf(q.type) < 0 ? 99 : rank.indexOf(q.type)); return f(x) - f(y) || area(y.poly) - area(x.poly); })[0];
  if (!r) return Array.from({ length: n }, (_, i) => ({ at: { x: i * 3, y: 0 } }));
  const pts: Pt[] = [];
  for (const gap of [4, 3, 2, 1.2]) { pts.length = 0;
    for (const e of r.poly.map((_, i) => i).sort((a, b) => edgeLen(asRoom(r), b) - edgeLen(asRoom(r), a))) for (const [a, b] of wallRuns(asRoom(r), e)) for (let d = a + 1.5; d <= b - 1; d += gap) { const q = onWall(r, e, d).at; if (!pts.some((p) => dist(p, q) < gap * 0.8)) pts.push(q); }
    if (pts.length >= n) break; }
  const c = centerOf(asRoom(r));
  return Array.from({ length: n }, (_, i) => ({ at: pts[i] ?? { x: c.x + (i % 5) * 1.5, y: c.y + Math.floor(i / 5) * 1.5 }, roomId: r.id }));
}
