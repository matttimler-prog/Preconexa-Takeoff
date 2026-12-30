/** Reads the maker's photometric file (IES LM-63) and answers how bright a fixture is in any direction. */
export type Ies = { name: string; maker: string; catalog: string; lamp: string; test: string; watts: number; lumens: number; /** opening in feet: across, along, tall */ w: number; l: number; h: number; vert: number[]; horiz: number[]; cd: number[][]; generic?: boolean };

export function parseIes(text: string, file = "fixture.ies"): Ies {
  const lines = text.replace(/^\uFEFF/, "").split(/\r\n|\n|\r/), t = lines.findIndex((l) => /^\s*TILT\s*=/i.test(l)); if (t < 0) throw new Error("That isn't an IES photometric file.");
  const key = (k: string) => { const i = lines.findIndex((l) => new RegExp(`^\\s*\\[${k}\\]`, "i").test(l)); return i < 0 || i > t ? "" : lines[i]!.replace(/^\s*\[[^\]]*\]\s*/, "").trim().slice(0, 160); }, tilt = lines[t]!.split("=")[1]!.trim().toUpperCase();
  const n = lines.slice(t + 1).join(" ").split(/[\s,]+/).filter(Boolean).map(Number); let i = 0; const next = () => { const v = n[i++]; if (v === undefined || !Number.isFinite(v)) throw new Error("That IES file is cut short or damaged."); return v; };
  if (tilt === "INCLUDE") { next(); const k = next(); i += 2 * k; } else if (tilt !== "NONE") throw new Error("That IES file points to a separate tilt file, which isn't supported.");
  const lamps = next(), perLamp = next(), mult = next(), nv = next(), nh = next(), type = next(), unit = next(), w = next(), l = next(), h = next(), bf = next(), futr = next(), watts = next(); void lamps; void perLamp; void futr;
  if (type !== 1) throw new Error("Only Type C files work here. Floodlight files (Type A or B) aren't supported yet."); if (nv < 2 || nh < 1 || nv > 2000 || nh > 2000 || nv % 1 || nh % 1) throw new Error("That IES file is damaged.");
  const vert = Array.from({ length: nv }, next), horiz = Array.from({ length: nh }, next), cd = horiz.map(() => vert.map(() => Math.max(0, next() * mult * (bf || 1)))), k = unit === 2 ? 3.28084 : 1;
  if (vert.some((v, j) => j && v <= vert[j - 1]!) || horiz.some((v, j) => j && v <= horiz[j - 1]!)) throw new Error("The angles in that IES file are out of order."); const last = horiz[nh - 1]!; if (nh > 1 && ![90, 180, 360].some((q) => Math.abs(q - (horiz[0]! >= 90 ? last : last)) < 0.6)) throw new Error("The angles in that IES file don't cover the fixture.");
  const o: Ies = { name: key("LUMINAIRE") || key("LUMCAT") || file.replace(/\.ies$/i, ""), maker: key("MANUFAC"), catalog: key("LUMCAT"), lamp: key("LAMP") || key("LAMPCAT"), test: key("TEST"), watts, lumens: 0, w: Math.abs(w) * k, l: Math.abs(l) * k, h: Math.abs(h) * k, vert, horiz, cd }; if ((w < 0 || l < 0) && !l) o.l = o.w; o.lumens = lumensOf(o); if (!(o.lumens > 0)) throw new Error("That IES file has no light in it."); return o;
}
/** Candela at `v` degrees up from straight down and `h` degrees around, following the file's symmetry. */
export function candela(f: Ies, v: number, h: number): number {
  const V = f.vert, H = f.horiz; if (v < V[0]! - 1e-6 || v > V[V.length - 1]! + 1e-6) return 0; let a = ((h % 360) + 360) % 360; const top = H[H.length - 1]!;
  if (H.length === 1) a = H[0]!; else if (top <= 90.5) { if (a > 180) a = 360 - a; if (a > 90) a = 180 - a; } else if (top <= 180.5) { if (a > 180) a = 360 - a; } else if (H[0]! >= 89.5 && top <= 270.5 && (a < 90 || a > 270)) a = (540 - a) % 360;
  const cell = (L: number[], x: number): [number, number] => { let lo = 0, hi = L.length - 1; if (hi === 0) return [0, 0]; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (L[m]! <= x) lo = m; else hi = m; } return [lo, Math.max(0, Math.min(1, (x - L[lo]!) / (L[hi]! - L[lo]!)))]; };
  const [i, p] = cell(H, a), [j, q] = cell(V, v), at = (r: number) => { const R = f.cd[r]!; return R[j]! * (1 - q) + (R[j + 1] ?? R[j]!) * q; }; return at(i) * (1 - p) + (p ? at(i + 1) * p : 0);
}
/** Lumens between two angles from straight down. */
export function lumensOf(f: Ies, from = 0, to = 180): number { let s = 0; const dv = 1.25, dh = f.horiz.length === 1 ? 360 : 7.5; for (let v = from; v < to - 1e-9; v += dv) { const z = 2 * Math.PI * (Math.cos((v * Math.PI) / 180) - Math.cos((Math.min(to, v + dv) * Math.PI) / 180)); let c = 0, n = 0; for (let h = dh / 2; h < 360; h += dh) { c += candela(f, v + dv / 2, h); n++; } s += (c / n) * z; } return s; }

/** A stand-in for planning when the maker's file isn't in: soft even light downward. Always marked as generic. */
export function genericIes(name: string, lumens: number, watts: number, w: number, l: number, tight = 1): Ies {
  const vert = Array.from({ length: 19 }, (_, i) => i * 5), cd = [vert.map((v) => Math.cos((v * Math.PI) / 180) ** tight)], f: Ies = { name, maker: "", catalog: "", lamp: "", test: "", watts, lumens, w, l, h: 0, vert, horiz: [0], cd, generic: true }, k = lumens / lumensOf(f); f.cd = [f.cd[0]!.map((c) => (c < 1e-9 ? 0 : c * k))]; return f;
}
export const cleanIes = (v: unknown): Ies | null => { const f = v as Ies | null, ok = (a: unknown): a is number[] => Array.isArray(a) && a.length > 0 && a.length <= 2000 && a.every((x) => typeof x === "number" && Number.isFinite(x)); if (!f || typeof f !== "object" || !ok(f.vert) || f.vert.length < 2 || !ok(f.horiz) || !Array.isArray(f.cd) || f.cd.length !== f.horiz.length || !f.cd.every((r) => ok(r) && r.length === f.vert.length)) return null; const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : 0), s = (x: unknown) => (typeof x === "string" ? x.slice(0, 160) : ""); return { name: s(f.name) || "Fixture", maker: s(f.maker), catalog: s(f.catalog), lamp: s(f.lamp), test: s(f.test), watts: n(f.watts), lumens: n(f.lumens), w: n(f.w), l: n(f.l), h: n(f.h), vert: f.vert, horiz: f.horiz, cd: f.cd, ...(f.generic ? { generic: true } : {}) }; };
