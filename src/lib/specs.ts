/** Rules read out of a specification book's text. Every rule keeps the line it came from, so it can be checked before it is used. */
export type SpecRule = { kind: "minConduit" | "type" | "strap" | "minWire"; value: string; where?: string; source: string };
export type SpecRules = { rules: SpecRule[]; minConduitIn: number | null; strapFt: number | null; types: { where: string; type: string }[]; minWire: string | null };

const frac = (s: string): number => { const m = /^(?:(\d+)[- ])?(\d+)\/(\d+)$/.exec(s.trim()); return m ? Number(m[1] ?? 0) + Number(m[2]) / Number(m[3]) : Number(s); };
const TYPE_LIST = [/\bPVC\b/i, /\bEMT\b/i, /\bRMC\b/i, /\bIMC\b/i, /\bENT\b/i, /\bLFMC\b|LIQUIDTIGHT/i, /\bFMC\b|FLEXIBLE METAL/i, /RIGID METAL|RIGID STEEL|GALVANIZED RIGID|\bRIGID\b/i];
const findType = (s: string): string | null => { for (const re of TYPE_LIST) { const m = re.exec(s); if (m) return m[0]; } return null; };
const WHERE: [RegExp, string][] = [[/UNDERGROUND|BELOW GRADE|DIRECT BURIED|BURIED|SLAB|CONCRETE ENCASED/i, "underground"], [/EXPOSED|OUTDOOR|WET LOCATION|EXTERIOR/i, "exposed"], [/CONCEALED|ABOVE CEILING|IN WALLS|INTERIOR|INDOOR|DRY/i, "indoor"]];
const norm = (t: string) => { const u = t.toUpperCase(); return /RIGID/.test(u) ? "RMC" : /LIQUID/.test(u) ? "LFMC" : /FLEXIBLE METAL/.test(u) ? "FMC" : u; };

/** Reads sentences from the electrical sections of a spec: minimum conduit size, which conduit goes where, support spacing and minimum wire size. */
export function parseSpecs(text: string): SpecRules {
  const rules: SpecRule[] = [];
  const sentences = text.replace(/\r/g, "\n").split(/(?<=[.;:])\s+|\n{2,}|\n(?=[A-Z0-9][.)]\s)/).map((s) => s.replace(/\s+/g, " ").trim()).filter((s) => s.length > 12 && s.length < 400);
  for (const s of sentences) {
    const up = s.toUpperCase();
    if (/CONDUIT|RACEWAY/.test(up)) {
      const m = /MINIMUM[^.]{0,40}?(?:SIZE|TRADE SIZE)[^.]{0,25}?(\d+(?:[- ]\d+\/\d+|\/\d+)?)\s*(?:IN\b|INCH|")/i.exec(s) ?? /(\d+(?:[- ]\d+\/\d+|\/\d+)?)\s*(?:IN\b|INCH|")\s*(?:TRADE SIZE\s*)?MINIMUM/i.exec(s) ?? /NO\s+(?:CONDUIT\s+)?SMALLER\s+THAN\s+(\d+(?:[- ]\d+\/\d+|\/\d+)?)\s*(?:IN\b|INCH|")/i.exec(s);
      if (m) rules.push({ kind: "minConduit", value: String(frac(m[1]!)), source: s });
      const ty = findType(s);
      if (ty && /(USE|USED|SHALL BE|PERMITTED|INSTALL|PROVIDE|REQUIRED)/.test(up)) for (const [re, where] of WHERE) if (re.test(s)) { rules.push({ kind: "type", value: norm(ty), where, source: s }); break; }
      const st = /(?:SUPPORT|STRAP|SECURE|FASTEN)[^.]{0,80}?(?:EVERY|INTERVALS?(?: NOT EXCEEDING)?|NOT\s+(?:TO\s+)?EXCEED(?:ING)?|AT MAXIMUM|MAX(?:IMUM)?)\s*(?:OF\s*)?(\d{1,2})\s*(?:FT|FEET|')/i.exec(s);
      if (st) rules.push({ kind: "strap", value: st[1]!, source: s });
    }
    const w = /(?:MINIMUM|SMALLER THAN)[^.]{0,40}?#?\s?(14|12|10)\s*(?:AWG)?|#?\s?(14|12|10)\s*AWG\s*MINIMUM/i.exec(s);
    if (w && /CONDUCTOR|WIRE/.test(up)) rules.push({ kind: "minWire", value: `#${w[1] ?? w[2]}`, source: s });
  }
  const seen = new Set<string>(), uniq = rules.filter((r) => { const k = `${r.kind}|${r.value}|${r.where ?? ""}`; if (seen.has(k)) return false; seen.add(k); return true; });
  const mins = uniq.filter((r) => r.kind === "minConduit").map((r) => Number(r.value)).filter((n) => n > 0);
  const straps = uniq.filter((r) => r.kind === "strap").map((r) => Number(r.value)).filter((n) => n > 0);
  return {
    rules: uniq,
    minConduitIn: mins.length ? Math.max(...mins) : null,
    strapFt: straps.length ? Math.min(...straps) : null,
    types: uniq.filter((r) => r.kind === "type").map((r) => ({ where: r.where!, type: r.value })),
    minWire: uniq.find((r) => r.kind === "minWire")?.value ?? null,
  };
}

/** Raises a conduit label such as "1/2 EMT" to the spec's minimum size and fills in a missing type for the place. */
export function applySpecToLabel(label: string, rules: SpecRules, where: "indoor" | "exposed" | "underground" = "indoor"): string {
  const m = /(\d+(?:[- ]\d+\/\d+|\/\d+)?)\s*(?:IN\b|"|-?INCH)?\s*(EMT|RMC|IMC|PVC|ENT|LFMC|FMC)?/i.exec(label);
  let size = m ? frac(m[1]!) : NaN, type = m?.[2]?.toUpperCase() ?? "";
  if (!type) type = rules.types.find((t) => t.where === where)?.type ?? "";
  if (rules.minConduitIn && (!Number.isFinite(size) || size < rules.minConduitIn)) size = rules.minConduitIn;
  if (!Number.isFinite(size)) return label;
  const sz = (() => { const w = Math.floor(size), f = size - w; for (const [n, d] of [[1, 2], [3, 4], [1, 4], [1, 8], [3, 8]] as const) if (Math.abs(f - n / d) < 0.01) return `${w ? w + "-" : ""}${n}/${d}`; return String(size); })();
  return `${sz}"${type ? " " + type : ""}`;
}
