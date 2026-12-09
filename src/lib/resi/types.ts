// Residential layout: pure types. All lengths are in feet, y grows downward on the sheet.
export type Pt = { x: number; y: number };
export type RoomType =
  | "bedroom" | "living" | "family" | "dining" | "kitchen" | "bath" | "halfbath" | "laundry" | "hall" | "foyer" | "closet"
  | "garage" | "basement" | "utility" | "office" | "porch" | "stairs" | "other";

/** A door or wide opening on one wall of a room. `edge` is the index of the polygon edge it sits on. */
export type Opening = { edge: number; offset: number; width: number; kind: "door" | "opening" | "exterior" | "garage-overhead" };
export type Counter = { edge: number; from: number; to: number };

export type Room = {
  id: string; name: string; type: RoomType;
  poly: Pt[]; // clockwise or counter-clockwise, at least 3 points
  openings: Opening[];
  counters?: Counter[]; // kitchen and bath counter runs, along an edge, distances from the edge start
  islandFt?: number; // kitchen island or peninsula length
  bays?: number; // garage car bays
  sleeping?: boolean;
};

export type Assumptions = {
  edition: "2023" | "2020" | "2017";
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
  /** A free note per assumption id, shown in the panel so a person can see why a rule fired. */
  notes?: Record<string, string>;
};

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
  edited?: boolean; // true after a person moved or changed it
};

export type Circuit = { id: string; name: string; amps: number; volts: 120 | 240; wire: string; protection: string; deviceIds: string[] };
export type Question = { id: string; text: string; assumptionKey?: string };
export type Layout = {
  rooms: Room[]; devices: Device[]; circuits: Circuit[]; assumptions: Assumptions; questions: Question[]; notes: string[];
  /** Ids of generated devices a person deleted, so regenerating does not bring them back. */
  suppressed: string[];
};

export const defaultAssumptions = (): Assumptions => ({
  edition: "2023", range: "electric", dryer: "electric", waterHeater: "electric",
  hvac: { condenser: true, furnace: true, heatPumpOrElectricHeat: false },
  ev: false, dishwasher: true, disposal: true, microwave: true, sumpPump: false,
  ceilingFt: 8, outdoorReceptacles: { front: true, rear: true }, kitchenCountersAssumed: false, recessedKitchen: false,
});
