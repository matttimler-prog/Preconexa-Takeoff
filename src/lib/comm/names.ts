/** Commercial room types and the words that name them on a plan. No imports from the room reader, which reads this file. */
export type CRoomType =
  | "office" | "openoffice" | "conference" | "corridor" | "lobby" | "vestibule" | "restroom" | "breakroom" | "storage" | "janitor"
  | "electrical" | "mechanical" | "itroom" | "stair" | "elevator" | "retail" | "warehouse" | "shop" | "classroom" | "exam" | "kitchen" | "dining" | "process" | "exterior" | "other";

export const ROOM_LABEL: Record<CRoomType, string> = {
  office: "Office", openoffice: "Open office", conference: "Conference", corridor: "Corridor", lobby: "Lobby / reception", vestibule: "Vestibule", restroom: "Restroom",
  breakroom: "Break room", storage: "Storage", janitor: "Janitor", electrical: "Electrical room", mechanical: "Mechanical", itroom: "IT / data room", stair: "Stair", elevator: "Elevator",
  retail: "Retail / sales", warehouse: "Warehouse", shop: "Shop / production", classroom: "Classroom", exam: "Exam / treatment", kitchen: "Commercial kitchen", dining: "Dining / assembly",
  process: "Process / plant", exterior: "Exterior", other: "Other",
};

// first match wins, so the narrower names come first
const NAMES: [RegExp, CRoomType][] = [
  [/\belev(ator)?\b(?!.*\b(lobby|machine|mach|equip)\b)|\bhoistway\b/, "elevator"],
  [/\belev(ator)?\s*(machine|mach|equip)/, "mechanical"],
  [/\b(stair(s|way|well)?|egress stair)\b/, "stair"],
  [/\b(elec(trical)?|switch\s*gear|switchgear|mcc|generator|gen(?=\s+r(oo)?m)|ups)\b/, "electrical"],
  [/\b(server|data|idf|mdf|telecom(m)?|tele\/?data|tel(?=\s+r(oo)?m)|it(?=\s+(r(oo)?m|closet))|network|comm(unications?)?(?=\s+r(oo)?m)|control\s+r(oo)?m)\b/, "itroom"],
  [/\b(boiler|refrigeration|compressor|chiller|pump(\s+r(oo)?m)?|water\s+treatment|chemical|process|filter|filler|tank|packaging|evaporator|clean\s*room|cip)\b/, "process"],
  [/\b(mech(anical)?|hvac|ahu|fan\s+r(oo)?m|fire\s+(pump|riser)|sprinkler|riser|utility|util|water\s+(heater|service|entry)|meter\s+r(oo)?m|penthouse)\b/, "mechanical"],
  [/\b(jan(itor)?(itor'?s)?|custodia[ln]|housekeeping|mop|soiled)\b/, "janitor"],
  [/\b(men'?s?|women'?s?|toilets?|rest\s*r(oo)?ms?|restrooms?|lavator(y|ies)|unisex|family\s+rr|locker(s)?|shower(s)?|w\.?c\.?|bath(room)?|rr)\b/, "restroom"],
  [/\b(vest(ibule)?|airlock|entry|entrance)\b/, "vestibule"],
  [/\b(lobby|reception|waiting|foyer|atrium|gallery|concourse)\b/, "lobby"],
  [/\b(corr(idor)?|hall(way)?|passage|circulation)\b/, "corridor"],
  [/\b(conf(erence)?|meeting|board\s*r(oo)?m|huddle|training|war\s+r(oo)?m)\b/, "conference"],
  [/\b(break\s*r?(oo)?m?|lunch(\s*r(oo)?m)?|kitchenette|coffee|pantry|staff\s+lounge|lounge)\b/, "breakroom"],
  [/\b(open\s+(office|plan|work)|workstations?|work\s*stations?|cubicles?|bullpen|call\s+center)\b/, "openoffice"],
  [/\b(class\s*r(oo)?m|classroom|lecture|lab(oratory)?|library|media\s+center|gym(nasium)?)\b/, "classroom"],
  [/\b(exam|treatment|patient|procedure|operatory|nurse|triage|x-?ray|imaging|consult)\b/, "exam"],
  [/\b(kitchen|prep(\s+area)?|dish(washing)?|cook(ing)?|cooler|freezer|walk[\s-]*in)\b/, "kitchen"],
  [/\b(dining|cafeteria|restaurant|bar|seating|assembly|sanctuary|auditorium|multi-?purpose|banquet)\b/, "dining"],
  [/\b(warehouse|distribution|whse|high\s*bay|dock|receiving|shipping|loading)\b/, "warehouse"],
  [/\b(retail|sales\s+(floor|area)|showroom|show\s+r(oo)?m|store(\s*front)?|tenant(\s+space)?|merch(andise)?|check\s*out|cashier)\b/, "retail"],
  [/\b(shop|production|manufacturing|mfg|assembly\s+line|fabrication|machine\s+r(oo)?m|garage|service\s+bay|maintenance|weld(ing)?)\b/, "shop"],
  [/\b(stor(age)?|supply|supplies|files?|records|closet|clos|coats?|equip(ment)?(\s+r(oo)?m)?|copy|mail|print)\b/, "storage"],
  [/\b(office|off|manager|mgr|director|president|ceo|cfo|admin(istration)?|human\s+resources|accounting|payroll|private|supervisor|security|sales|estimating|engineering|work\s*r(oo)?m)\b/, "office"],
  [/\b(r(oo)?m|suite|area|space|bay)\s*#?\s*[a-z]?-?\d{1,4}[a-z]?\b/, "other"],
];
/** Words on a commercial sheet that contain a room word but are notes, equipment, titles or schedules. */
const NOTE = /\b(see|refer|provide|install|coordinate|contractor|shall|note|typ(ical)?|scale|sheet|plan|elev\.|detail|section|schedule|legend|by\s+others|existing\s+to|remove|demo|above|below|panel|circuit|conduit|mounted|aff|office\s+of|this\s+office|drawing|project|street|road|suite\s+\d+,|storage\s+tank|day\s+tank|batch\s+tank|heat\s+trac\w*|controller|weld\.|receptacle|disconnect|outlet|aim|aff|day\s+tank|feed\s+pump|sump|protection|non-?utility)\b/i;

const title = (s: string) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\b(It|Mdf|Idf|Hvac|Mcc|Ups|Ahu|Rr|Cip|Hr)\b/g, (w) => w.toUpperCase()).replace(/\b[a-z]{1,2}\d{2,4}[a-z]?\b/gi, (w) => w.toUpperCase());

/** The commercial room a label names, or null when it is not a room label. */
export function commClassify(text: string): { type: CRoomType; name: string } | null {
  // equipment and panel tags (LP-UPS-2, MCC-1, P-17-4) riding beside a name are not part of it
  const t = text.replace(/\s+/g, " ").trim().split(" ").filter((w) => !/^[A-Za-z]{1,4}-[A-Za-z0-9-]*\d[A-Za-z0-9-]*$/.test(w) || /^[A-Za-z]-?\d{3}/.test(w)).join(" ").replace(/\.$/, "");
  if (!t || t.length > 46 || NOTE.test(t)) return null;
  if (t.split(" ").length > 7) return null;
  const low = t.toLowerCase().replace(/[^a-z0-9/'.&\s-]/g, " ");
  for (const [re, type] of NAMES) if (re.test(low)) return { type, name: title(t) };
  return null;
}
