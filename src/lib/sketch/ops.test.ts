import { describe, expect, it } from "vitest";
import { assemble } from "./assemble";
import { addOpening, addWall, heldBy, moveLine, removeWall, setLength } from "./ops";
import { buildPlan } from "./plan";
import { solve } from "./solve";
const box = () => assemble({ w: 1000, h: 800, src: "read", sizes: [], openings: [], rooms: [], dims: [], walls: [[100, 100, 900, 100], [900, 100, 900, 600], [900, 600, 100, 600], [100, 600, 100, 100]].map(([a, b, c, d]) => ({ a: { x: a!, y: b! }, b: { x: c!, y: d! } })) });
const areas = (s: ReturnType<typeof box>) => buildPlan(s, solve(s)).rooms.map((r) => Math.round(r.sqft));
describe("editing", () => {
  it("adds a wall that snaps square and stops on the walls it meets, then takes it out again", () => {
    let s = box(); s = setLength(setLength(s, s.walls.find((w) => w.dir === "h")!.id, 240, "20'"), s.walls.find((w) => w.dir === "v")!.id, 120, "10'"); expect(areas(s)).toEqual([200]);
    s = addOpening(s, { x: 700, y: 104 }, "window"); const t = addWall(s, { x: 500, y: 108 }, { x: 510, y: 590 }); expect(t.walls).toHaveLength(7); expect(t.walls.filter((w) => w.dir === "a")).toHaveLength(0); expect(areas(t)).toHaveLength(2); expect(solve(t).issues.map((i) => i.kind)).toEqual(["assumed", "assumed"]);
    const mid = t.walls.find((w) => w.dir === "v" && t.joints.find((j) => j.id === w.a)!.x === 500)!, u = removeWall(t, mid.id); expect(u.walls).toHaveLength(4); expect(areas(u)).toEqual([200]); expect(u.openings[0]!.at * 800 + (u.joints.find((j) => j.id === u.walls.find((w) => w.id === u.openings[0]!.wall)!.a)!.x === 100 ? 100 : 0)).toBeGreaterThan(190); expect(s.walls).toHaveLength(4);
  });
  it("cuts both walls where they cross", () => { let s = addWall(box(), { x: 500, y: 100 }, { x: 500, y: 600 }); s = addWall(s, { x: 100, y: 300 }, { x: 900, y: 300 }); expect(s.walls).toHaveLength(12); expect(areas(s)).toHaveLength(4); });
  it("moves a loose wall and knows when written sizes hold it", () => { let s = addWall(box(), { x: 500, y: 100 }, { x: 500, y: 600 }); const j = s.joints.find((k) => k.x === 500)!.id; expect(heldBy(s, solve(s), j, "x")).toHaveLength(0); s = moveLine(s, j, "x", 300); expect(s.joints.filter((k) => k.x === 300)).toHaveLength(2); const top = s.walls.find((w) => w.dir === "h" && (w.a === j || w.b === j))!; s = setLength(s, top.id, 100, "100\""); expect(heldBy(s, solve(s), j, "x")).toHaveLength(1); });
  it("keeps the rooms whole when a wall slides past another corner, or on to it", () => {
    // left wall meets a stub at y 300 on its far side; slide a full-width wall from 200 to 400, past it
    let s = addWall(box(), { x: 500, y: 100 }, { x: 500, y: 600 }); s = addWall(s, { x: 500, y: 300 }, { x: 900, y: 300 }); s = addWall(s, { x: 100, y: 200 }, { x: 500, y: 200 }); s = addOpening(s, { x: 500, y: 450 }, "door"); expect(areas(s)).toHaveLength(4);
    const j = s.joints.find((k) => k.x === 100 && k.y === 200)!.id, t = moveLine(s, j, "y", 400); expect(areas(t)).toHaveLength(4); const by = new Map(t.joints.map((k) => [k.id, k])), o = t.openings[0]!, w = t.walls.find((x) => x.id === o.wall)!; expect(by.get(w.a)!.y + (by.get(w.b)!.y - by.get(w.a)!.y) * o.at).toBeCloseTo(450);
    const u = moveLine(s, j, "y", 300); expect(areas(u)).toHaveLength(4); expect(u.joints.filter((k) => k.x === 500 && k.y === 300)).toHaveLength(1);
  });
});
