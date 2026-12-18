// Uploads rendered thumbnails/logos (from `npm run icons:build`) to the private
// R2 bucket and links them to games in D1.
//
//   node scripts/import-game-icons.mjs [--dry-run] [--remote]
//
// Local by default; --remote targets production R2/D1 deliberately. Safe to
// re-run: object keys are content-addressed and unchanged games are skipped.
// Thumbnails uploaded by admins in the app are never replaced. Superseded
// imported objects are registered for Manage → Storage cleanup.
import { execFile, execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { planIconImport } from "./lib/game-icons.mjs";

const ICONS = "games-lists/images/icons";
const BUCKET = "bedlam-media";
const args = process.argv.slice(2);
const target = args.includes("--remote") ? "--remote" : "--local";
const dryRun = args.includes("--dry-run");
const run = promisify(execFile);

const items = JSON.parse(readFileSync(join(ICONS, "manifest.json"), "utf8"));
const out = execFileSync("npx", ["wrangler", "d1", "execute", "bedlam", target, "--json", "--command", "SELECT id, slug, icon_key, logo_key FROM games"], {
	encoding: "utf8",
	stdio: ["ignore", "pipe", "inherit"],
});
const games = JSON.parse(out)[0].results;
const plan = planIconImport(items, games);

console.log(
	`${plan.linked.length} to link · ${plan.unchanged.length} unchanged · ${plan.keptAdmin.length} kept admin thumbnail · ${plan.missingGames.length} without a game`,
);
if (plan.keptAdmin.length) console.log(`  kept: ${plan.keptAdmin.join(", ")}`);
if (plan.missingGames.length) console.log(`  no game: ${plan.missingGames.join(", ")}`);
if (dryRun || plan.uploads.length === 0) process.exit(0);

// Upload first; D1 only references objects that already exist.
// Local R2 state is a single-writer SQLite store, so local uploads run serially.
const concurrency = target === "--remote" ? 6 : 1;
const put = (upload) =>
	run("npx", ["wrangler", "r2", "object", "put", `${BUCKET}/${upload.key}`, target, "--file", join(ICONS, upload.file), "--content-type", "image/webp"]);
let next = 0;
let done = 0;
await Promise.all(
	Array.from({ length: concurrency }, async () => {
		while (next < plan.uploads.length) {
			const upload = plan.uploads[next++];
			await put(upload).catch(() => put(upload)); // one retry for transient failures
			done++;
			if (done % 20 === 0 || done === plan.uploads.length) console.log(`  uploaded ${done}/${plan.uploads.length}`);
		}
	}),
);

const file = join(mkdtempSync(join(tmpdir(), "bedlam-icons-")), "icons.sql");
writeFileSync(file, `${plan.sql.join(";\n")};\n`);
execFileSync("npx", ["wrangler", "d1", "execute", "bedlam", target, "--file", file], { stdio: "inherit" });
console.log(`Linked ${plan.linked.length} game(s) in ${target === "--remote" ? "REMOTE" : "local"} D1/R2.`);
