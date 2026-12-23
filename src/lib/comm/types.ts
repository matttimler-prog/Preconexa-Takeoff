import type { Opening, Pt, Room } from "../resi/types";
import type { CRoomType } from "./names";
import type { CKind } from "./kinds";
export type { Pt };

/** Commercial layout: lengths in feet, y down the sheet. */
export type CRoom = Omit<Room, "type"> & { type: CRoomType; openings: Opening[] };
export type CVolts = 120 | 208 | 240 | 277 | 480;
export type Poles = 1 | 2 | 3;
export type System = "480Y/277" | "208Y/120";

export type CDevice = {
  id: string; kind: CKind; at: Pt; roomId: string; label?: string;
  va: number; volts?: CVolts; poles?: Poles; // va 0 = no branch circuit (low voltage, switching)
  em?: boolean; // on the emergency / life-safety side
  rot?: number; edited?: boolean; reason: string; cite: string;
};
export type CCircuitKind = "lighting" | "emergency" | "receptacle" | "dedicated" | "hvac" | "equipment";
export type CCircuit = {
  id: string; panelId: string; name: string; nameEdited?: boolean; kind: CCircuitKind;
  amps: number; volts: CVolts; poles: Poles; deviceIds: string[]; custom?: boolean; orderLocked?: boolean;
  slot?: number; // first breaker space, given out by the panel schedule
  va: number; loadAmps: number; wire: string; conduit: string; lengthFt: number; vdPct: number; warnings: string[];
};
export type CPanel = {
  id: string; name: string; system: System; at: Pt; roomId?: string; spaces: number; busAmps: number; mainAmps: number; mlo: boolean;
  fedFrom: string; // another panel id, a transformer id, or "service"
  role: "main" | "lighting" | "receptacle" | "mixed"; feeder: string; feederAmps: number; demandVA: number; edited?: boolean;
};
export type CXfmr = { id: string; name: string; kva: number; at: Pt; fedFrom: string; feeds: string; primaryOcp: number; secondaryOcp: number; primaryWire: string; secondaryWire: string; loadVA: number };
export type CAssumptions = {
  service: System; ceilingFt: number;
  lightsPerCircuitVA: number; // most connected lighting load on one 20 A circuit, as a share of its rating
  recepsPerCircuit: number; receptacleGapFt: number;
  fixtureVA: number; // one 2x4 LED troffer
  sfPerTon: number; rtuMaxTons: number; hvac: boolean;
  fireAlarm: boolean; dataOutlets: boolean; occupancySensors: boolean;
  electricWaterHeaterKw: number; // 0 = gas
  sparePct: number; wasteFraction: number; wiring: "emt" | "mc"; occupancyVA: number; // lighting VA per sq ft for the service calculation
};
export type CLayout = { rooms: CRoom[]; devices: CDevice[]; circuits: CCircuit[]; panels: CPanel[]; xfmrs: CXfmr[]; assumptions: CAssumptions; suppressed: string[]; notes: string[] };

export const defaultCAssumptions = (): CAssumptions => ({
  service: "480Y/277", ceilingFt: 10, lightsPerCircuitVA: 0.8, recepsPerCircuit: 6, receptacleGapFt: 12, fixtureVA: 40,
  sfPerTon: 400, rtuMaxTons: 10, hvac: true, fireAlarm: true, dataOutlets: true, occupancySensors: true,
  electricWaterHeaterKw: 4.5, sparePct: 20, wasteFraction: 0.1, wiring: "emt", occupancyVA: 1.3,
});
