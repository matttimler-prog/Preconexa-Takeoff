import { dilate } from "../rasterfill";

const erode = (m: Uint8Array, w: number, h: number, r: number): Uint8Array => {
  const inv = new Uint8Array(m.length); for (let i = 0; i < m.length; i++) inv[i] = m[i] ? 0 : 1;
  const d = dilate(inv, w, h, r); for (let i = 0; i < d.length; i++) d[i] = d[i] ? 0 : 1; return d;
};

/**
 * An open plan grows one label across everything it can reach, so a kitchen label also takes the hallway that leads off it. A hall is a
 * strip too thin to survive an opening of radius `r`. Open the room's mask; what the opening drops and that stays thin is a tail.
 * Returns the body (the room without its tails) and each tail that is big enough, at least `minPx` pixels and `minLen` long.
 */
export function splitTails(mask: Uint8Array, w: number, h: number, r: number, minPx: number, minLen: number): { body: Uint8Array; tails: Uint8Array[] } | null {
  const opened = dilate(erode(mask, w, h, r), w, h, r);
  let bodyN = 0, total = 0; for (let i = 0; i < mask.length; i++) { if (opened[i]) bodyN++; total += mask[i]; }
  if (!bodyN || bodyN < 0.5 * total) return null;
  // keep the body a little fatter than the opening so its edges are not nibbled
  const keep = dilate(opened, w, h, 2);
  const rest = new Uint8Array(mask.length); let any = 0;
  for (let i = 0; i < mask.length; i++) if (mask[i] && !keep[i]) { rest[i] = 1; any++; }
  if (any < minPx) return null;
  const seen = new Uint8Array(mask.length), tails: Uint8Array[] = [], stack: number[] = [];
  for (let s = 0; s < rest.length; s++) {
    if (!rest[s] || seen[s]) continue;
    const members: number[] = []; stack.push(s); seen[s] = 1;
    let x0 = w, y0 = h, x1 = 0, y1 = 0;
    while (stack.length) {
      const p = stack.pop()!; members.push(p); const x = p % w, y = (p / w) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const q of [p - 1, p + 1, p - w, p + w]) if (q >= 0 && q < rest.length && rest[q] && !seen[q] && Math.abs((q % w) - x) <= 1) { seen[q] = 1; stack.push(q); }
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (members.length < minPx || Math.max(bw, bh) < minLen) continue;
    // a tail is a strip: it fills most of its own box along its length and is thin across it
    if (members.length < 0.45 * bw * bh && Math.min(bw, bh) > 2 * r) continue;
    const t = new Uint8Array(mask.length); for (const p of members) t[p] = 1;
    tails.push(t);
  }
  if (!tails.length) return null;
  // the body gives back the margin it kept, so tail and body meet with no gap
  const body = mask.slice(); for (const t of tails) for (let i = 0; i < t.length; i++) if (t[i]) body[i] = 0;
  // the strip dropped between body and tail (the kept margin) goes to the tail
  for (const t of tails) { const near = dilate(t, w, h, 2); for (let i = 0; i < t.length; i++) if (body[i] && near[i] && !opened[i]) { t[i] = 1; body[i] = 0; } }
  return { body, tails };
}
