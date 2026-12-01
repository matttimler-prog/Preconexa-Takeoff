// Length back-test: node --experimental-strip-types lengths.mjs AUTO.json REF.json [tolPct] [tolFt]
// Both files are [{"id":"F1220","ft":473}, ...]. REF is what a person measured by hand (e.g. the Bluebeam feeder lengths);
// AUTO is what the software measured (the "items" of a Preconexa export, or the proposed runs).
import { readFileSync } from "node:fs";
import { compareLengths, reportText } from "../../src/lib/backtest.ts";
const [a, r, tp, tf] = process.argv.slice(2);
const rep = compareLengths(JSON.parse(readFileSync(a, "utf8")), JSON.parse(readFileSync(r, "utf8")), tp ? +tp : 2, tf ? +tf : 2);
console.log(reportText(rep));
for (const x of rep.runs) console.log(`${x.pass ? "ok  " : "MISS"} ${x.id.padEnd(12)} auto ${x.autoFt ?? "-"}  hand ${x.refFt}  ${x.errPct === null ? "" : x.errPct.toFixed(1) + "%"}`);
