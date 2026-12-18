// Imports curated game asset packages (tmp/game-assets/<provider>/<slug>/,
// see tmp/game-assets/README.md) into production, REPLACING each game's
// library files with its package. Dry run by default: it reads production D1
// (read-only) and prints, per game, what would be uploaded, written,
// replaced, kept and left out. Nothing is written without --apply.
//
//   set -a && . ./.env && set +a
//   node scripts/import-game-package.mjs <package dir | provider dir | root> [...] \
//     [--as <email>] [--descriptions <dir>] [--slot-lab <dir>] [--json <file>] [--verbose]
//     [--allow-loss] [--apply]
//
// Files over 300 MiB go up in parts through R2's S3 API: set R2_ACCESS_KEY_ID,
// R2_SECRET_ACCESS_KEY (an R2 API token) and CLOUDFLARE_ACCOUNT_ID.
//
// --as           who the files are recorded as added by (created_by); needed for --apply.
// --descriptions folder of Slot Lab descriptions (<slug>.json); by default
//                slot-studio-pixi/data/descriptions above the package.
// --slot-lab     Slot Lab's folder (roster, catalog, default specs, looks,
//                animation atlases); by default slot-studio-pixi/ above the
//                package. Each slot's built-slot setup goes up with it.
// --json         also writes every plan's summary to this file (for reports).
//
// Only curated packages (with intake.json) are imported; a market-list game's
// folder holding just the game.txt template is listed and left alone.
// --apply        writes, one game at a time, after printing a D1 Time Travel bookmark:
//   1. registers every new object key in storage_orphans (staging);
//   2. uploads each file to R2 and verifies it by reading it back (SHA-256);
//   3. in one D1 transaction: adds the rows (and descriptions, icons, profile
//      facts, game.txt facts, the built slot's setup and atlases, a corrected
//      provider), registers the old keys as orphans and deletes the old rows;
//   4. deletes the old objects and forgets them.
// A failure before step 3 leaves the old library untouched and the new
// objects as orphans for Admin → Storage cleanup; after it, any old object
// not deleted stays registered for the same cleanup. The game's manifest is
// rebuilt by the app's cron within five minutes; gameplay videos are
// described by its cron and by the game page when it is opened.
//
// Needs migrations 0047 (download_only, package_path) and 0048 (origin,
// game_facts, game_slot_setups, game_slot_files) applied first. The market
// top lists (rankings) are never touched.
import { execFile, execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative, resolve } from "node:path";
import { promisify } from "node:util";
import {
	findDescriptions,
	findSlotLab,
	isCurated,
	readSlotLab,
	MAX_PUT_BYTES,
	findPackages,
	formatBytes,
	formatPlan,
	newKeys,
	oldKeys,
	planPackage,
	planSql,
	prodQueries,
	prodState,
	scanPackage,
	sha256File,
} from "./lib/game-package.mjs";
import { multipartPut, s3Credentials, storedSha256 } from "./lib/r2-s3.mjs";

const DB = "bedlam";
/** S3 credentials for files over 300 MiB (multipart); optional otherwise. */
const s3 = s3Credentials();
const BUCKET = "bedlam-media";
const UPLOAD_CONCURRENCY = 4;

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name) => {
	const i = args.indexOf(name);
	return i >= 0 ? args[i + 1] : undefined;
};
const apply = flag("--apply");
// A replacement that would delete a kind of art the package doesn't bring back is blocked without this.
const allowLoss = flag("--allow-loss");
const verbose = flag("--verbose");
const editor = option("--as")?.trim().toLowerCase() || null;
const descriptionsDir = option("--descriptions");
const slotLabDir = option("--slot-lab");
const jsonOut = option("--json");
const valued = new Set([option("--as"), descriptionsDir, slotLabDir, jsonOut].filter(Boolean));
const paths = args.filter((a) => !a.startsWith("--") && !valued.has(a));
if (paths.length === 0) {
	console.error("Usage: node scripts/import-game-package.mjs <package dir> [...] [--as <email>] [--descriptions <dir>] [--verbose] [--apply]");
	process.exit(1);
}
if (apply && !editor) {
	console.error("--apply needs --as <email>: who the files are recorded as added by.");
	process.exit(1);
}

const wrangler = (argv, opts = {}) =>
	execFileSync("npx", ["wrangler", ...argv], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 256 * 1024 * 1024, ...opts });

/** Read-only statements against production D1; one result list per statement. */
function d1Read(statements) {
	const out = wrangler(["d1", "execute", DB, "--remote", "--json", "--command", statements.join(";\n")]);
	return JSON.parse(out).map((r) => r.results);
}

function d1File(statements, label) {
	const file = join(mkdtempSync(join(tmpdir(), "bedlam-package-")), `${label}.sql`);
	writeFileSync(file, `${statements.join(";\n")};\n`);
	wrangler(["d1", "execute", DB, "--remote", "--yes", "--file", file], { stdio: ["ignore", "pipe", "inherit"] });
}

const run = promisify(execFile);
const r2Put = (key, file, contentType) =>
	run("npx", ["wrangler", "r2", "object", "put", `${BUCKET}/${key}`, "--remote", "--file", file, "--content-type", contentType], { maxBuffer: 16 * 1024 * 1024 });

/** Streams the stored object back and hashes it. */
function r2Sha256(key) {
	return new Promise((resolvePromise, reject) => {
		const hash = createHash("sha256");
		const child = spawn("npx", ["wrangler", "r2", "object", "get", `${BUCKET}/${key}`, "--remote", "--pipe"], { stdio: ["ignore", "pipe", "ignore"] });
		child.stdout.on("data", (chunk) => hash.update(chunk));
		child.on("error", reject);
		child.on("close", (code) => (code === 0 ? resolvePromise(hash.digest("hex")) : reject(new Error(`r2 get ${key} exited ${code}`))));
	});
}

async function pool(items, size, work) {
	let next = 0;
	await Promise.all(
		Array.from({ length: size }, async () => {
			while (next < items.length) await work(items[next++]);
		}),
	);
}

// --- plan -------------------------------------------------------------------

const found = [...new Set(paths.flatMap((p) => findPackages(resolve(p))))];
const dirs = found.filter(isCurated);
const templates = found.filter((d) => !isCurated(d));
if (dirs.length === 0) {
	console.error(`No curated package found (a package folder has a game.txt and an intake.json)${templates.length ? `; ${templates.length} folders hold only the template` : ""}.`);
	process.exit(1);
}
console.log(`${apply ? "APPLY" : "DRY RUN"}: ${dirs.length} package${dirs.length === 1 ? "" : "s"}${templates.length ? ` (${templates.length} more folders hold only the game.txt template and are left alone)` : ""}; reading production D1 (read-only)…`);
const [tables] = d1Read(["SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('game_slot_setups', 'game_slot_files', 'game_facts')"]);
const slotTables = tables.length === 3;
if (!slotTables) console.log("Migration 0048 isn't applied yet: planning as if no game has a built slot or facts stored.");
const lab = findSlotLab(dirs[0], slotLabDir);
// Every curated package beside these (same root), for telling sibling games apart.
const packageSlugs = findPackages(resolve(dirs[0], "..", ".."))
	.filter(isCurated)
	.map((d) => basename(d));
if (!lab) console.log("No Slot Lab folder found: no built slots go up (pass --slot-lab <dir>).");
const scans = [];
for (const dir of dirs) scans.push(await scanPackage(dir));
const batchSlugs = scans.map((s) => s.slug);
const results = d1Read(prodQueries(batchSlugs, { slotTables }));

async function planFor(scan, state) {
	const described = findDescriptions(scan.dir, scan.slug, descriptionsDir);
	return planPackage(scan, state, {
		editor,
		multipart: Boolean(s3),
		descriptions: described?.json ?? null,
		descriptionsFile: described ? relative(process.cwd(), described.file) : null,
		slot: await readSlotLab(lab, scan.slug),
		allowLoss,
		batchSlugs,
		packageSlugs,
	});
}
const plans = [];
for (const scan of scans) plans.push(await planFor(scan, prodState(results, scan.slug)));
for (const p of plans) console.log(`\n${formatPlan(p, { verbose })}`);
if (jsonOut) {
	const summary = plans.map((p) => ({
		provider: p.providerDir,
		slug: p.slug,
		name: p.game.name,
		create: p.game.create,
		newProvider: p.provider?.create ? p.provider.name : null,
		providerChange: p.providerChange,
		files: p.assets.length + p.motion.length,
		bytes: [...p.assets, ...p.motion].reduce((s, f) => s + f.bytes, 0),
		shownImages: p.assets.filter((a) => a.shown).length,
		shownVideos: p.motion.filter((m) => m.shown).length,
		downloadOnly: [...p.assets, ...p.motion].filter((f) => !f.shown).length,
		described: p.assets.filter((a) => a.description).length,
		origins: Object.fromEntries(["generated", "extracted", "reference"].map((o) => [o, p.assets.filter((a) => a.origin === o).length])),
		replaceAssets: p.replace.assets.length,
		replaceMotion: p.replace.motion.length,
		replaceBytes: [...p.replace.assets, ...p.replace.motion].reduce((s, f) => s + (f.byte_size ?? 0), 0),
		kept: [...p.keep.assets, ...p.keep.motion].map((k) => `${k.original_filename} (${k.reason})`),
		profile: p.profile.action,
		slot: p.slot?.setup ? { method: p.slot.setup.defaultMethod, confidence: p.slot.setup.confidence, built: p.slot.setup.builtAvailable, mechanic: p.slot.setup.mechanic, closeness: p.slot.setup.closeness, atlasFiles: p.slot.files.length, atlasBytes: p.slot.files.reduce((s, f) => s + f.bytes, 0), borrows: p.slot.borrows, reason: p.slot.setup.reason } : null,
		problems: p.problems,
		warnings: p.warnings,
		skippedWarn: p.skipped.filter((s) => s.warn).map((s) => `${s.path}: ${s.reason}`),
	}));
	writeFileSync(jsonOut, JSON.stringify({ at: new Date().toISOString(), templates: templates.map((d) => relative(process.cwd(), d)), plans: summary }, null, 1));
	console.log(`\nSummary written to ${jsonOut}.`);
}

const all = plans.flatMap((p) => [...p.assets, ...p.motion, ...(p.slot?.files ?? [])]);
console.log(`\nTotal: ${all.length} files, ${formatBytes(all.reduce((s, f) => s + f.bytes, 0))} to upload; replaces ${plans.reduce((s, p) => s + p.replace.assets.length + p.replace.motion.length, 0)} existing files.`);
const created = plans.filter((p) => p.game.create);
if (created.length) console.log(`New games the import creates: ${created.map((p) => `${p.providerDir}/${p.slug}`).join(", ")}`);
const blocked = plans.filter((p) => p.problems.length);
if (blocked.length) console.log(`Blocked (✗, fix before --apply): ${blocked.map((p) => p.slug).join(", ")}`);
if (!apply) {
	console.log("\nDry run: nothing was written. Add --apply (with --as <email>) to import.");
	process.exit(0);
}

// --- apply ------------------------------------------------------------------

if (blocked.length) {
	console.error("Refusing to apply while a package is blocked.");
	process.exit(1);
}
const columns = d1Read(["SELECT name FROM pragma_table_info('assets')", "SELECT name FROM pragma_table_info('motion_files')"]);
if (!columns.every((cols) => cols.some((c) => c.name === "download_only") && cols.some((c) => c.name === "package_path"))) {
	console.error("Apply migrations/0047_asset_packages.sql first (wrangler d1 execute bedlam --remote --file …).");
	process.exit(1);
}
if (!slotTables || !columns[0].some((c) => c.name === "origin")) {
	console.error("Apply migrations/0048_game_packages_slot_studio.sql first (wrangler d1 execute bedlam --remote --file …).");
	process.exit(1);
}
try {
	console.log(`D1 Time Travel bookmark before the import: ${wrangler(["d1", "time-travel", "info", DB, "--json"]).trim()}`);
} catch {
	console.log("Couldn't read a Time Travel bookmark; note one before continuing if you need to roll back.");
}

for (const scan of scans) {
	// Plan again against the state right now, so nothing added meanwhile is lost.
	const fresh = d1Read(prodQueries([scan.slug], { slotTables }));
	const plan = await planFor(scan, prodState(fresh, scan.slug));
	if (plan.problems.length) {
		console.error(`${scan.slug}: ${plan.problems.join("; ")}; skipped.`);
		continue;
	}
	const now = new Date().toISOString();
	const sql = planSql(plan, now);
	console.log(`\n${scan.slug}: staging ${newKeys(plan).length} keys…`);
	d1File(sql.stage, `${scan.slug}-stage`);

	const uploads = [
		...plan.assets.map((a) => ({ key: a.key, file: a.abs, mime: a.mime, bytes: a.bytes })),
		...plan.motion.map((m) => ({ key: m.key, file: m.abs, mime: m.mime, bytes: m.bytes })),
		...(plan.slot?.files ?? []).map((f) => ({ key: f.key, file: f.abs, mime: f.mime, bytes: f.bytes })),
	];
	if (plan.iconChange) {
		const dir = mkdtempSync(join(tmpdir(), "bedlam-icons-"));
		for (const [kind, icon] of Object.entries(plan.icons)) {
			const file = join(dir, `${kind}.webp`);
			writeFileSync(file, icon.bytes);
			uploads.push({ key: icon.key, file, mime: "image/webp", bytes: icon.bytes.byteLength });
		}
	}
	let done = 0;
	try {
		await pool(uploads, UPLOAD_CONCURRENCY, async (u) => {
			const expected = await sha256File(u.file);
			if (u.bytes > MAX_PUT_BYTES) await multipartPut({ creds: s3, bucket: BUCKET, key: u.key, file: u.file, contentType: u.mime });
			else await r2Put(u.key, u.file, u.mime);
			const stored = s3 ? await storedSha256({ creds: s3, bucket: BUCKET, key: u.key }) : await r2Sha256(u.key);
			if (stored !== expected) throw new Error(`${u.key} doesn't match ${u.file} after upload`);
			if (++done % 10 === 0 || done === uploads.length) console.log(`  uploaded and verified ${done}/${uploads.length}`);
		});
	} catch (error) {
		console.error(`${scan.slug}: upload failed (${error.message}). The library is unchanged; the uploaded objects stay registered for Admin → Storage cleanup.`);
		process.exit(1);
	}

	console.log(`${scan.slug}: committing ${sql.commit.length} statements in one transaction…`);
	d1File(sql.commit, `${scan.slug}-commit`);
	const [assetsNow, motionNow] = d1Read([
		`SELECT COUNT(*) AS n FROM assets WHERE id IN (${plan.assets.map((a) => `'${a.id}'`).join(", ") || "''"})`,
		`SELECT COUNT(*) AS n FROM motion_files WHERE id IN (${plan.motion.map((m) => `'${m.id}'`).join(", ") || "''"})`,
	]);
	if (assetsNow[0].n !== plan.assets.length || motionNow[0].n !== plan.motion.length) {
		console.error(`${scan.slug}: the commit didn't land as planned; old objects are kept. Check D1 before going on.`);
		process.exit(1);
	}

	const retired = oldKeys(plan);
	const deleted = [];
	for (const key of retired) {
		try {
			wrangler(["r2", "object", "delete", `${BUCKET}/${key}`, "--remote"]);
			deleted.push(key);
		} catch {
			// Stays registered in storage_orphans for Admin → Storage cleanup.
		}
	}
	if (deleted.length) d1File(sql.unstage(deleted), `${scan.slug}-unstage`);
	console.log(`${scan.slug}: done. ${plan.assets.length} assets, ${plan.motion.length} motion files${plan.slot?.setup ? `, built-slot setup and ${plan.slot.files.length} atlas files` : ""} in; ${deleted.length}/${retired.length} old objects deleted${deleted.length < retired.length ? " (the rest wait for Admin → Storage cleanup)" : ""}.`);
}
