// Built-slot defaults, batch 2 (owner go to prepare, 2026-11-27): the 13
// games with campaigns the audit of 2026-11-27 rated weak
// (audit-2026-11-27/REPORT.md). Each game's change is its own file in
// 2026-11-27-batch-2/changes/<slug>.mjs, written by hand against that game's
// verdict, facts and reference stills; nothing is generated from a template.
//
//   node --env-file=.env scripts/slot-defaults/2026-11-27-batch-2.mjs [slug ...]
//
// A change file exports `why` (one sentence for the SQL and the notes) and
// `change(spec, hud, { catalog, look })`, which edits the spec in place and
// returns the game UI list (or the given one). With slugs, only those games
// are written and checked (while working on one); without, every change file.
//
// Reads the current rows from production D1 (read only) and writes
// before/<slug>.json, after/<slug>.json (default_spec and hud), apply.sql and revert.sql. Every after spec goes
// through the engine's own check (checkSpec, the game's catalog) and its
// errors are printed. It never writes to production: the owner applies
// apply.sql after looking at the renders.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "2026-11-27-batch-2");
const TAG = "slot-defaults-2026-11-27";

const all = readdirSync(join(out, "changes"))
	.filter((f) => f.endsWith(".mjs"))
	.map((f) => f.slice(0, -4))
	.sort();
const only = process.argv.slice(2);
const slugs = only.length ? only : all;
for (const s of slugs)
	if (!existsSync(join(out, "changes", `${s}.mjs`))) {
		console.error(`No change file for ${s}.`);
		process.exit(1);
	}

// The engine's own normaliser and schemas, bundled for Node.
const bundle = resolve("tmp/slot-defaults-check.mjs");
mkdirSync(dirname(bundle), { recursive: true });
await build({
	stdin: {
		contents:
			'export { checkSpec, specTimeline } from "./src/render/built-slot/index";\nexport { hudList } from "./src/render/built-slot/hud";',
		resolveDir: resolve("."),
		loader: "ts",
	},
	bundle: true,
	format: "esm",
	platform: "node",
	outfile: bundle,
	logLevel: "error",
});
const { checkSpec, specTimeline, hudList } = await import(pathToFileURL(bundle).href);

const d1 = (sql) =>
	JSON.parse(
		execFileSync("npx", ["wrangler", "d1", "execute", "bedlam", "--remote", "--json", "--command", sql], {
			encoding: "utf8",
			maxBuffer: 512 * 1024 * 1024,
			stdio: ["ignore", "pipe", "pipe"],
		}),
	)[0].results;
const q = (v) => `'${String(v).replaceAll("'", "''")}'`;

const rows = d1(
	`SELECT g.slug, g.name, s.game_id, s.revision, s.default_spec, s.hud, s.catalog, s.look FROM game_slot_setups s JOIN games g ON g.id = s.game_id WHERE g.slug IN (${slugs.map(q).join(",")})`,
);
const missing = slugs.filter((s) => !rows.some((r) => r.slug === s));
if (missing.length) {
	console.error(`Not in production: ${missing.join(", ")}`);
	process.exit(1);
}
mkdirSync(join(out, "before"), { recursive: true });
mkdirSync(join(out, "after"), { recursive: true });
const apply = [
	"-- Built-slot defaults, batch 2 (2026-11-27). Note a Time Travel bookmark first.",
	"-- Each UPDATE only lands while the row is still at the revision this was written against.",
];
const revert = ["-- Puts back the defaults and game UI lists batch 2 replaced."];
const set = (spec, hud) =>
	`default_spec = ${q(JSON.stringify(spec))}, hud = ${hud == null ? "NULL" : q(JSON.stringify(hud))}`;
let bad = 0;
for (const slug of slugs) {
	const row = rows.find((r) => r.slug === slug);
	const mod = await import(pathToFileURL(join(out, "changes", `${slug}.mjs`)).href);
	const catalog = JSON.parse(row.catalog);
	const look = row.look ? JSON.parse(row.look) : null;
	if (look?.look) catalog.look = look.look;
	const before = { spec: JSON.parse(row.default_spec), hud: row.hud ? JSON.parse(row.hud) : null };
	const after = structuredClone(before);
	after.hud = mod.change(after.spec, after.hud, { catalog, look }) ?? after.hud;
	// The engine's own check; the spec is stored as written, as batch 1's was.
	const checked = checkSpec(after.spec, catalog);
	const hud = after.hud == null ? null : hudList.safeParse(after.hud);
	const problems = [
		...checked.errors,
		...(hud && !hud.success ? hud.error.issues.map((i) => `hud.${i.path.join(".")}: ${i.message}`) : []),
	];
	bad += problems.length;
	writeFileSync(join(out, "before", `${slug}.json`), `${JSON.stringify(before, null, "\t")}\n`);
	writeFileSync(join(out, "after", `${slug}.json`), `${JSON.stringify(after, null, "\t")}\n`);
	apply.push(
		"",
		`-- ${row.name}: ${mod.why}`,
		`UPDATE game_slot_setups SET ${set(after.spec, after.hud)}, revision = revision + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = ${q(TAG)} WHERE game_id = ${q(row.game_id)} AND revision = ${row.revision};`,
	);
	revert.push(
		"",
		`-- ${row.name}`,
		`UPDATE game_slot_setups SET ${set(before.spec, before.hud)}, revision = revision + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = ${q(`${TAG}-revert`)} WHERE game_id = ${q(row.game_id)};`,
	);
	const t = specTimeline(checked.spec);
	console.log(`${row.name} (${t.dur.toFixed(1)} s): ${mod.why}`);
	for (const p of problems) console.log(`   ! ${p}`);
}
// The SQL is the whole batch's: only written when every game was built.
if (!only.length) {
	writeFileSync(join(out, "apply.sql"), `${apply.join("\n")}\n`);
	writeFileSync(join(out, "revert.sql"), `${revert.join("\n")}\n`);
}
console.log(`\n${slugs.length} games written to ${out}/ (nothing applied).${bad ? ` ${bad} problems above.` : ""}`);
process.exit(bad ? 1 : 0);
