import { describe, expect, it } from "vitest";
import { packBackup, unpackBackup } from "./backup";
const rec = (key: string, name: string) => ({ key, name, size: 10, savedAt: "2026-12-03T00:00:00Z", items: 2, titleBlock: null, job: null, takeoff: { measurements: [] } }) as any;
describe("backup zip", () => {
  it("round-trips takeoffs and prints", () => {
    const zip = packBackup([rec("k1", "Plan A.pdf"), rec("k2", "Plan B.pdf")], { k1: new Uint8Array([1, 2, 3]), k2: null });
    const out = unpackBackup(zip)!;
    expect(out.records.map((r) => r.key).sort()).toEqual(["k1", "k2"]);
    expect(Array.from(out.pdfs["k1"]!)).toEqual([1, 2, 3]); expect(out.pdfs["k2"]).toBeUndefined();
  });
  it("rejects files that are not our backup", () => { expect(unpackBackup(new Uint8Array([1, 2, 3]))).toBeNull(); });
});
