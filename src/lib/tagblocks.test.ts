import { describe, expect, it } from "vitest";
import { smallBlocks, untaggedCopies } from "./tagblocks";

type Seg = [number, number, number, number];
const quad = (x: number, y: number, h: number): Seg[] => [[x - h, y - h, x + h, y - h], [x + h, y - h, x + h, y + h], [x + h, y + h, x - h, y + h], [x - h, y + h, x - h, y - h]];
const fixture = (x: number, y: number): Seg[] => [...quad(x, y, 4), ...quad(x, y, 2)]; // square in a square
const other = (x: number, y: number): Seg[] => [[x - 6, y - 2, x + 6, y - 2], [x + 6, y - 2, x + 6, y + 2], [x + 6, y + 2, x - 6, y + 2], [x - 6, y + 2, x - 6, y - 2], [x, y - 2, x, y + 2], [x - 3, y - 2, x - 3, y + 2]];

describe("smallBlocks", () => {
  it("keeps nested outlines together and skips long lines", () => {
    const b = smallBlocks([...fixture(100, 100), [0, 0, 500, 0]]);
    expect(b.length).toBe(1);
    expect(b[0]!.lens.length).toBe(8);
  });
});

describe("untaggedCopies", () => {
  const segs: Seg[] = [];
  const tagged = [100, 200, 300, 400].map((x) => ({ x, y: 100 }));
  for (const p of tagged) segs.push(...fixture(p.x, p.y));
  segs.push(...fixture(500, 300), ...fixture(560, 300)); // a run with no tags
  for (const x of [100, 200, 300]) segs.push(...other(x, 400));
  const tags = [{ tag: "LF-1", pts: tagged.map((p) => ({ x: p.x, y: p.y + 12 })) }, { tag: "LF-2", pts: [100, 200, 300].map((x) => ({ x, y: 412 })) }];
  it("counts bare copies of a tagged fixture", () => {
    const r = untaggedCopies(segs, tags);
    expect(r.get("LF-1")?.map((p) => p.x).sort()).toEqual([500, 560]);
    expect(r.get("LF-2")).toBeUndefined();
  });
  it("leaves an emergency variant alone", () => {
    const r = untaggedCopies(segs, [{ tag: "L4E", pts: tags[0]!.pts }, { tag: "L4", pts: [] }]);
    expect(r.size).toBe(0);
  });
  it("lets a tag with nothing beside it claim a copy further off", () => {
    const r = untaggedCopies(segs, [{ tag: "A", pts: [...tags[0]!.pts, { x: 500, y: 360 }] }]);
    expect(r.get("A")?.map((p) => p.x)).toEqual([560]);
  });
});
