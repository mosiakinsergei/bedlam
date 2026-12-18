// Backfills games, providers, markets and per-market rankings from the master CSV.
//
//   node scripts/import-games.mjs [csv] [--dry-run] [--remote]
//
// Local D1 by default. --remote writes to the production database and should
// only be used deliberately, after `wrangler d1 time-travel info bedlam`.
// Re-running is safe: existing providers/markets/games are kept as edited and
// each imported market's top list is replaced as a whole.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildImport, importSql, MARKETS, OVERRIDES } from "./lib/games-csv.mjs";

const args = process.argv.slice(2);
const csvPath = args.find((a) => !a.startsWith("--")) ?? "games-lists/master-games-by-market.csv";
const dryRun = args.includes("--dry-run");
const remote = args.includes("--remote");

const plan = buildImport(readFileSync(csvPath, "utf8"));
console.log(`${plan.games.length} games · ${plan.providers.length} providers · ${MARKETS.length} markets`);
const live = plan.games.filter((g) => g.category === "live").length;
console.log(`  ${plan.games.length - live} slots · ${live} live casino`);
for (const m of MARKETS) console.log(`  ${m.name.padEnd(11)} ${String(plan.rankings[m.code].length).padStart(3)} ranked`);
const applied = Object.entries(OVERRIDES).map(([k, v]) => `  ${k}${v.name ? ` → “${v.name}”` : ""} → ${v.provider}`);
console.log(`Provider overrides:\n${applied.join("\n")}`);

const file = join(mkdtempSync(join(tmpdir(), "bedlam-import-")), "import.sql");
writeFileSync(file, `${importSql(plan).join(";\n")};\n`);
console.log(`SQL written to ${file}`);
if (dryRun) process.exit(0);

execFileSync("npx", ["wrangler", "d1", "execute", "bedlam", remote ? "--remote" : "--local", "--file", file], {
	stdio: "inherit",
});
console.log(`Imported into ${remote ? "REMOTE" : "local"} D1.`);
