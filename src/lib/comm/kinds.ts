/** Every commercial device: its name, group, symbol (StdSymbol spec), color, whether it mounts on a wall, and its planning load. */
export type CKind =
  | "troffer24" | "troffer22" | "downlight" | "strip" | "highbay" | "pendant" | "sconce" | "wallpack" | "polelight" | "exit" | "emunit"
  | "duplex" | "gfci" | "quad" | "ig" | "wp" | "floorbox" | "twist" | "r208" | "r3ph" | "whip"
  | "sw" | "sw3" | "sw4" | "swdim" | "swlv" | "occ" | "occwall" | "photocell" | "contactor"
  | "rtu" | "ahu" | "exfan" | "unitheater" | "waterheater" | "motor" | "vfd" | "starter" | "disc" | "discf" | "jbox" | "pull"
  | "panel480" | "panel208" | "mdp" | "xfmr" | "generator" | "ats" | "meter"
  | "facp" | "smoke" | "heat" | "duct" | "pullsta" | "hornstrobe" | "strobe"
  | "data" | "voice" | "wap" | "camera" | "reader" | "speaker" | "tv" | "rack";
export type CGroup = "Lighting" | "Receptacles" | "Controls" | "Power and mechanical" | "Distribution" | "Fire alarm" | "Low voltage";
export type KindInfo = { label: string; group: CGroup; std: string; color: string; wall?: boolean; va: number; volts?: 120 | 208 | 277 | 480; poles?: 1 | 2 | 3; scale?: number };

const LT = "#d97706", RC = "#2563eb", SW = "#16a34a", PW = "#7c3aed", DS = "#0891b2", FA = "#e11d48", LV = "#475569";
const L = (label: string, std: string, va: number, more: Partial<KindInfo> = {}): KindInfo => ({ label, group: "Lighting", std, color: LT, va, ...more });
const R = (label: string, std: string, va = 180, more: Partial<KindInfo> = {}): KindInfo => ({ label, group: "Receptacles", std, color: RC, va, wall: true, volts: 120, poles: 1, ...more });
const C = (label: string, std: string, more: Partial<KindInfo> = {}): KindInfo => ({ label, group: "Controls", std, color: SW, va: 0, wall: true, ...more });
const P = (label: string, std: string, va: number, more: Partial<KindInfo> = {}): KindInfo => ({ label, group: "Power and mechanical", std, color: PW, va, ...more });
const D = (label: string, std: string, more: Partial<KindInfo> = {}): KindInfo => ({ label, group: "Distribution", std, color: DS, va: 0, wall: true, ...more });
const F = (label: string, std: string, more: Partial<KindInfo> = {}): KindInfo => ({ label, group: "Fire alarm", std, color: FA, va: 0, ...more });
const V = (label: string, std: string, more: Partial<KindInfo> = {}): KindInfo => ({ label, group: "Low voltage", std, color: LV, va: 0, ...more });

export const KINDS: Record<CKind, KindInfo> = {
  troffer24: L("2x4 LED troffer", "troffer24", 40), troffer22: L("2x2 LED troffer", "troffer22", 30), downlight: L("Recessed downlight", "circle/dot", 15), strip: L("Strip / industrial fixture", "strip", 45),
  highbay: L("High bay fixture", "highbay", 150), pendant: L("Pendant fixture", "circle/x", 30), sconce: L("Wall sconce", "wall", 15, { wall: true }), wallpack: L("Exterior wall pack", "wallpack", 40, { wall: true }),
  polelight: L("Pole / site light", "polelight", 150), exit: L("Exit sign", "exit", 5, { wall: true }), emunit: L("Emergency battery unit", "emunit", 5, { wall: true }),
  duplex: R("Duplex receptacle", "circle/2"), gfci: R("GFCI receptacle", "circle/2/GFCI"), quad: R("Quad (double duplex) receptacle", "circle/4", 360), ig: R("Isolated ground receptacle", "circle/2/IG"), wp: R("Weatherproof GFCI receptacle", "circle/2/WP"),
  floorbox: R("Floor box", "floor", 180, { wall: false }), twist: R("Twist-lock receptacle", "circle/t:TL", 2400, { volts: 208, poles: 2 }), r208: R("208 V receptacle", "circle/tri/208", 3000, { volts: 208, poles: 2 }), r3ph: R("Three-phase receptacle", "circle/tri/3Ø", 9000, { volts: 208, poles: 3 }),
  whip: R("Furniture feed / whip", "circle/t:F", 720, { wall: false }),
  sw: C("Single-pole switch", "none/dollar"), sw3: C("3-way switch", "none/dollar/3"), sw4: C("4-way switch", "none/dollar/4"), swdim: C("Dimmer (0-10 V)", "none/dollar/D"), swlv: C("Low-voltage switch", "none/dollar/LV"),
  occ: C("Ceiling occupancy sensor", "circle/t:OS", { wall: false }), occwall: C("Wall occupancy sensor", "none/dollar/OS"), photocell: C("Photocell", "circle/t:PC"), contactor: C("Lighting contactor", "square/t:LC"),
  rtu: P("Rooftop unit", "rect/t:RTU", 12000, { volts: 480, poles: 3, scale: 1.5 }), ahu: P("Air handler", "rect/t:AHU", 7500, { volts: 480, poles: 3, scale: 1.5 }), exfan: P("Exhaust fan", "square/t:EF", 200, { volts: 120, poles: 1 }), unitheater: P("Unit heater", "square/t:UH", 5000, { volts: 480, poles: 3 }),
  waterheater: P("Water heater", "circle/t:WH", 4500, { volts: 208, poles: 2 }), motor: P("Motor", "circle/t:M", 5000, { volts: 480, poles: 3 }), vfd: P("Variable frequency drive", "square/t:VFD", 0, { wall: true }), starter: P("Motor starter", "square/t:MS", 0, { wall: true }),
  disc: P("Disconnect, non-fused", "square/diag", 0, { wall: true }), discf: P("Disconnect, fused", "square/diag/F", 0, { wall: true }), jbox: P("Junction box", "circle/t:J", 0), pull: P("Pull box", "square/t:PB", 0),
  panel480: D("Panelboard 480Y/277", "panelh", { scale: 1.2 }), panel208: D("Panelboard 208Y/120", "panel", { scale: 1.2 }), mdp: D("Main switchboard", "swbd", { scale: 1.4 }), xfmr: D("Transformer", "xfbox", { wall: false, scale: 1.3 }),
  generator: D("Generator", "circle/t:G", { wall: false, scale: 1.4 }), ats: D("Transfer switch", "rect/t:ATS"), meter: D("Utility meter", "circle/t:M"),
  facp: F("Fire alarm control panel", "rect/t:FACP", { wall: true, va: 600, volts: 120, poles: 1, scale: 1.2 }), smoke: F("Smoke detector", "hex/t:S"), heat: F("Heat detector", "hex/t:H"), duct: F("Duct detector", "hex/t:DD"),
  pullsta: F("Manual pull station", "square/t:F", { wall: true }), hornstrobe: F("Horn/strobe", "hornstrobe", { wall: true }), strobe: F("Strobe", "square/t:V", { wall: true }),
  data: V("Data outlet", "trif", { wall: true }), voice: V("Voice/data outlet", "tri", { wall: true }), wap: V("Wireless access point", "circle/t:WAP"), camera: V("Security camera", "camera"), reader: V("Card reader", "square/t:CR", { wall: true }),
  speaker: V("Speaker", "circle/spk"), tv: V("TV outlet", "rect/t:TV", { wall: true }), rack: V("Data rack", "rect/t:RACK", { scale: 1.3 }),
};
export const GROUPS: CGroup[] = ["Lighting", "Receptacles", "Controls", "Power and mechanical", "Distribution", "Fire alarm", "Low voltage"];
export const kindsOf = (g: CGroup) => (Object.keys(KINDS) as CKind[]).filter((k) => KINDS[k].group === g);
export const isLight = (k: CKind) => KINDS[k].group === "Lighting";
export const isRecep = (k: CKind) => KINDS[k].group === "Receptacles";
export const isGear = (k: CKind) => ["panel480", "panel208", "mdp", "xfmr"].includes(k);
