/** A hand drawing being turned into a plan. Drawn positions are pixels of the straightened picture; real sizes only come from `solve`. */
export type Pt = { x: number; y: number };
export type Dir = "h" | "v" | "a";
export type Joint = Pt & { id: string };
export type Wall = { id: string; a: string; b: string; dir: Dir };
export type OpeningKind = "door" | "window" | "opening";
/** `at` is the middle of the opening as a share of the wall from `a` to `b`. `width` is inches. */
export type Opening = { id: string; wall: string; kind: OpeningKind; at: number; width: number; /** width was guessed, not written */ assumed: boolean; flip?: boolean; swing?: boolean };
export type DimSource = "read" | "ai" | "typed";
/** A written size between two corners. "x" and "y" measure across the page, "along" measures the slanted distance. */
export type Dim = { id: string; a: string; b: string; axis: "x" | "y" | "along"; inches: number; text: string; src: DimSource; /** the person chose this one over a size it disagrees with */ prefer?: boolean };
export type RoomName = Pt & { id: string; name: string };
/** What a written size measures: wall middle to wall middle, or from inside face to inside face. */
export type Measure = "inside" | "center";
export type Loose = Pt & { id: string; text: string; inches: number };
export type Sketch = {
  w: number; h: number;
  joints: Joint[]; walls: Wall[]; openings: Opening[]; dims: Dim[]; rooms: RoomName[];
  /** sizes that were read but not matched to a wall */
  loose: Loose[];
  measure: Measure; extThick: number; intThick: number;
  /** the wall thicknesses are still the starting guess */
  thickAssumed: boolean;
  /** inches of building per pixel, from a scale printed on the drawing */
  stated: { inPerPx: number; text: string } | null;
};
let n = 0;
export const uid = (p: string) => `${p}${(++n).toString(36)}${Math.random().toString(36).slice(2, 6)}`;
export const emptySketch = (w: number, h: number): Sketch => ({ w, h, joints: [], walls: [], openings: [], dims: [], rooms: [], loose: [], measure: "inside", extThick: 6.5, intThick: 4.5, thickAssumed: true, stated: null });
export const jointMap = (s: Sketch) => new Map(s.joints.map((j) => [j.id, j]));
export const dirOf = (a: Pt, b: Pt, tolDeg = 0.6): Dir => { const d = Math.abs((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI) % 180; return d < tolDeg || d > 180 - tolDeg ? "h" : Math.abs(d - 90) < tolDeg ? "v" : "a"; };

/** Closest point on a segment, as a share from a to b and a distance. */
export function onSeg(p: Pt, a: Pt, b: Pt): { t: number; d: number; p: Pt } {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0, q = { x: a.x + dx * t, y: a.y + dy * t };
  return { t, d: Math.hypot(p.x - q.x, p.y - q.y), p: q };
}
