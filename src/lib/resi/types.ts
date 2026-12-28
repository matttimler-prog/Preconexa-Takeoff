// Residential layout: pure types. All lengths are in feet, y grows downward on the sheet.
export type Pt = { x: number; y: number };
export type RoomType =
  | "bedroom" | "living" | "family" | "dining" | "kitchen" | "bath" | "halfbath" | "laundry" | "hall" | "foyer" | "closet"
  | "garage" | "basement" | "utility" | "office" | "porch" | "stairs" | "other";

/** A door or wide opening on one wall of a room. `edge` is the index of the polygon edge it sits on. */
export type Opening = { edge: number; offset: number; width: number; kind: "door" | "opening" | "exterior" | "garage-overhead"; toCloset?: boolean; open?: boolean }; // toCloset: the door into a closet off this room, not a way in. open: no wall here, the room runs into the next (worked out when devices are laid out, never stored)
export type Counter = { edge: number; from: number; to: number };

export type Room = {
  id: string; name: string; type: RoomType;
  poly: Pt[]; // clockwise or counter-clockwise, at least 3 points
  src?: string; // the plan label this room was grown from, so corrections can be remembered against it
  openings: Opening[];
  counters?: Counter[]; // kitchen and bath counter runs, along an edge, distances from the edge start
  islandFt?: number; // kitchen island or peninsula length
  bays?: number; // garage car bays
  sleeping?: boolean;
  confirmed?: boolean; // a person checked this room's shape, name and type
  merged?: string[]; // detection found more than one room name inside one open space
  unit?: number; // dwelling unit (1, 2, ...) on a duplex or multi-unit plan; each unit has its own panel and meter
};

export type Assumptions = {
  nec?: "2017" | "2020" | "2023" | "2026"; // the job's NEC edition; see editions.ts
  /** From a menu that never did anything. Ignored; `nec` replaced it. */
  edition?: string;
  acGfci?: boolean;                // GFCI on the outdoor A/C circuit (210.8(F)); states differ, so it is a choice
  panelRoomId?: string; // where the panel goes; if missing the engine picks a utility, garage or basement room
  range: "electric" | "gas" | "none";
  dryer: "electric" | "gas" | "none";
  waterHeater: "electric" | "gas" | "heat-pump";
  hvac: { condenser: boolean; furnace: boolean; heatPumpOrElectricHeat: boolean };
  ev: boolean; dishwasher: boolean; disposal: boolean; microwave: boolean; sumpPump: boolean;
  ceilingFt: number;
  outdoorReceptacles: { front: boolean; rear: boolean };
  kitchenCountersAssumed: boolean; // true when counter runs were guessed, not drawn
  recessedKitchen: boolean;
  canLights?: boolean;              // recessed cans through the living spaces, as most new-build plans draw them
  allCans?: boolean;                // cans in every room as well: each bedroom (about 4), the office, closets and halls (an all-can spec)
  bedroomFans?: boolean;            // a ceiling fan box at the center of each bedroom (on by default; most new builds frame for one)
  ceilingFans?: boolean;            // a ceiling fan outlet, on its own switch, in bedrooms and living rooms
  lowVoltage?: boolean;            // a TV outlet in each bedroom, living room and office, and a doorbell chime at the entry
  receptacleGapFt?: number;        // most wall between receptacles in living rooms and bedrooms; 12 is the code minimum (6 ft rule), a builder spec is often 8-10
  generalAmps: 15 | 20;            // branch circuits for general receptacles
  wire: "nm" | "mc";               // cable type for costing
  wasteFraction: number;           // added to every cable length
  lightingPerCircuit?: number;     // most lights and fans on one lighting circuit; this changes from job to job (default 12)
  lightingBedroomsSeparate?: boolean; // bedroom lighting on its own circuit(s), apart from the living areas
  onlyCheckedRooms?: boolean;      // leave devices out of rooms that carry a warning flag and are not yet confirmed (default on)
  outsideAreaFactor: number;       // rooms are drawn to inside dimensions; this scales to outside area for the load calc
  dropAllowanceFt?: number;        // cable allowance per device for vertical runs; default is half the ceiling height plus 1 ft
  evAmps: number;                  // EV circuit breaker size when ev is on
  loads: Loads;                    // nameplate VA assumptions for the load calc
  /** A free note per assumption id, shown in the panel so a person can see why a rule fired. */
  notes?: Record<string, string>;
};

export type Loads = { range: number; dryer: number; waterHeater: number; dishwasher: number; disposal: number; microwave: number; furnaceFan: number; acVA: number; heatKw: number; sump: number };
export type DeviceKind =
  | "receptacle" | "receptacle-gfci" | "receptacle-240" | "receptacle-weatherproof" | "receptacle-dedicated"
  | "switch" | "switch-3way" | "switch-dimmer" | "light" | "light-recessed" | "light-exterior" | "fan-exhaust" | "fan-ceiling"
  | "smoke" | "smoke-co" | "co" | "panel" | "disconnect" | "junction" | "data" | "tv" | "thermostat" | "doorbell";

export type Device = {
  id: string; kind: DeviceKind; at: Pt; roomId: string; label?: string;
  /** Why this device is here, with a code section. Shown on hover and exported. */
  reason: string; cite: string;
  gfci?: boolean; afci?: boolean; circuit?: string; amps?: number; volts?: 120 | 240;
  assumed?: boolean; // true if its existence depends on an assumption a person should check
  rot?: number; // degrees clockwise (0 = as drawn, where the symbol's tail points down the sheet); wall devices point their tail at the wall
  edited?: boolean; // true after a person moved or changed it
};

export type CircuitKind = "general" | "lighting" | "sabc" | "bath" | "laundry" | "garage" | "outdoor" | "dedicated";
export type Protection = "Standard" | "AFCI" | "GFCI" | "AFCI/GFCI";
export type Circuit = {
  id: string; name: string; nameEdited?: boolean; kind: CircuitKind;
  amps: number; volts: 120 | 240; poles: 1 | 2; wire: string; protection: Protection;
  /** Devices in cable order. The first one is where the home run lands; each next device is tied in after the one before. */
  deviceIds: string[];
  homeRunDeviceId?: string; // set by a person to pick where the home run lands
  orderLocked?: boolean; // true once a person set the tie-in order; automatic ordering stops touching it
  lengthFt?: number; warnings?: string[];
  unit?: number; // dwelling unit whose panel feeds it, on a duplex or multi-unit plan
  custom?: boolean; // made by a person: kept when empty and kept by Auto circuits
};
export type Question = { id: string; text: string; assumptionKey?: string };
export type Layout = {
  rooms: Room[]; devices: Device[]; circuits: Circuit[]; assumptions: Assumptions; questions: Question[]; notes: string[];
  /** Ids of generated devices a person deleted, so regenerating does not bring them back. */
  suppressed: string[];
};

/** A floor with none of the rooms a house is entered through (kitchen, entry, garage, porch) is an upper floor or a basement: it has no outside doors to infer. */
export const isEntryLevel = (rooms: Room[]): boolean => rooms.some((r) => ["kitchen", "foyer", "garage", "porch"].includes(r.type));
/** Below grade: not the entry floor, and it holds the mechanical room or an unfinished basement. */
export const isLowerLevel = (rooms: Room[]): boolean => !isEntryLevel(rooms) && rooms.some((r) => r.type === "utility" || r.type === "basement");

export const defaultAssumptions = (): Assumptions => ({
  nec: "2023", range: "electric", dryer: "electric", waterHeater: "electric",
  hvac: { condenser: true, furnace: true, heatPumpOrElectricHeat: false },
  bedroomFans: true, ev: false, dishwasher: true, disposal: true, microwave: true, sumpPump: false, lowVoltage: true,
  ceilingFt: 8, outdoorReceptacles: { front: true, rear: true }, kitchenCountersAssumed: false, recessedKitchen: false,
  generalAmps: 15, wire: "nm", wasteFraction: 0.1, outsideAreaFactor: 1.1, evAmps: 50,
  loads: { range: 12000, dryer: 5000, waterHeater: 4500, dishwasher: 1200, disposal: 900, microwave: 1500, furnaceFan: 600, acVA: 4800, heatKw: 0, sump: 600 },
});
