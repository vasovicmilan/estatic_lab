// Provera tipova (TypeScript čita običan JavaScript, ništa se ne prevodi i ne pokreće).
//
//   npm run typecheck              pada samo na NOVE primedbe
//   npm run typecheck -- --all     ispisuje i zatečene
//   npm run typecheck -- --update  ponovo upisuje spisak zatečenih (types-baseline.json)
//
// Projekat je nastao bez tipova, pa su primedbe zatečene pri uvođenju u types-baseline.json.
// Taj spisak treba samo da se smanjuje.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BASELINE = path.join(ROOT, "types-baseline.json");
const flags = new Set(process.argv.slice(2));

const sources = new Map();
function sourceLine(file, line) {
  if (!sources.has(file)) sources.set(file, readFileSync(path.join(ROOT, file), "utf8").split("\n"));
  return sources.get(file)[line - 1] ?? "";
}

// Tri obrasca koje TypeScript ne ume da razume bez dodatnih opisa, a u ovom kodu su ispravni.
function isKnownPattern({ file, line, column, code, message }) {
  if (code !== "TS2339" && code !== "TS2345") return false;
  // 1) opcioni parametri: function f(id, { session } = {})
  const defaultAt = sourceLine(file, line).lastIndexOf("} = {}");
  if (code === "TS2339" && defaultAt >= 0 && column - 1 < defaultAt) return true;
  // 2) populate(): polje je u šemi ObjectId, a posle upita ceo dokument
  if (code === "TS2339" && message.endsWith("on type 'ObjectId'.")) return true;
  // 3) redosled sortiranja: { createdAt: -1 }
  return code === "TS2345" && message.includes("SortOrder");
}

// Bez broja reda i bez opisa celih objekata, da izmena drugde u fajlu ne napravi lažno novu primedbu.
const toKey = ({ file, code, message }) => `${file} | ${code} | ${message.replace(/'[^']*[{<][^']*'/g, "'…'").slice(0, 200)}`;

const tsc = path.join(ROOT, "node_modules", "typescript", "bin", "tsc");
const run = spawnSync(process.execPath, [tsc, "-p", "tsconfig.json", "--checkJs", "--pretty", "false"], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const output = `${run.stdout ?? ""}${run.stderr ?? ""}`;

const found = [];
for (const text of output.split("\n")) {
  const match = text.match(/^(.+?)\((\d+),(\d+)\): error (TS\d+): (.*)$/);
  if (match) found.push({ file: match[1].replaceAll("\\", "/"), line: Number(match[2]), column: Number(match[3]), code: match[4], message: match[5] });
}
// tsc koji nije ni stigao do provere ne sme da izgleda kao uspeh
if (run.error || run.status === null || (run.status !== 0 && found.length === 0)) {
  console.error("Provera tipova nije uspela da se pokrene:\n", run.error ?? output);
  process.exit(2);
}

const problems = found.filter((problem) => !isKnownPattern(problem));
const counts = {};
for (const problem of problems) counts[toKey(problem)] = (counts[toKey(problem)] ?? 0) + 1;

if (flags.has("--update")) {
  const sorted = Object.fromEntries(Object.entries(counts).sort(([a], [b]) => (a < b ? -1 : 1)));
  writeFileSync(BASELINE, `${JSON.stringify(sorted, null, 2)}\n`);
  console.log(`Upisano zatečenih primedbi: ${problems.length}`);
  process.exit(0);
}

const baseline = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, "utf8")) : {};
const isNew = (problem) => counts[toKey(problem)] > (baseline[toKey(problem)] ?? 0);
const print = ({ file, line, column, code, message }) => console.log(`${file}:${line}:${column}  ${code}  ${message.slice(0, 300)}`);

if (flags.has("--all")) problems.forEach(print);

const fresh = problems.filter(isNew);
const total = Object.values(baseline).reduce((sum, n) => sum + n, 0);
const resolved = Object.entries(baseline).reduce((sum, [key, n]) => sum + Math.max(0, n - (counts[key] ?? 0)), 0);

if (fresh.length) {
  console.log("Nove primedbe na tipove (kod više istih u fajlu ispisane su sve):\n");
  fresh.forEach(print);
  process.exit(1);
}
console.log(`Tipovi: nema novih primedbi (zatečenih: ${total - resolved}).`);
if (resolved) console.log(`Rešeno zatečenih: ${resolved}. Skrati spisak sa: npm run typecheck -- --update`);
