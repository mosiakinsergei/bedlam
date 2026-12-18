// Slot audit helper (read only on production). For one game it writes into
// tmp/slot-audit/games/<slug>/:
//   facts.json        game_facts body
//   setup.json        { closeness, mechanic_class, default_method, spec, hud, look }
//   videos.json       the described gameplay videos (motion_descriptions bodies)
//   ref-*.jpg         the package's gameplay/reference stills (the real game)
//   ours_9x16_<t>s.png  our built slot's default spec, rendered from production art
//
//   node --env-file=.env scripts/slot-defaults/audit-2026-11-27/audit-game.mjs <slug> [--times 1,3,5,7,9,12] [--formats 9:16]
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { getObject, s3Credentials } from "../../lib/r2-s3.mjs";

const args = process.argv.slice(2);
const opt = (name, fallback) => {
	const i = args.indexOf(name);
	return i >= 0 ? args[i + 1] : fallback;
};
const slug = args[0];
if (!slug || slug.startsWith("--")) {
	console.error("Usage: audit-game.mjs <slug> [--times 1,3,5] [--formats 9:16]");
	process.exit(1);
}
const out = resolve("tmp/slot-audit/games", slug);
mkdirSync(out, { recursive: true });
const d1 = (sql) =>
	JSON.parse(
		execFileSync("npx", ["wrangler", "d1", "execute", "bedlam", "--remote", "--json", "--command", sql], {
			encoding: "utf8",
			maxBuffer: 256 * 1024 * 1024,
			stdio: ["ignore", "pipe", "pipe"],
		}),
	)[0].results;
const q = (v) => `'${String(v).replaceAll("'", "''")}'`;
const parse = (s) => {
	try {
		return s ? JSON.parse(s) : null;
	} catch {
		return null;
	}
};

const [game] = d1(
	`SELECT g.id, g.name, s.closeness, s.mechanic_class, s.default_method, s.built_available, s.default_spec, s.hud, s.look, f.body AS facts FROM games g LEFT JOIN game_slot_setups s ON s.game_id = g.id LEFT JOIN game_facts f ON f.game_id = g.id WHERE g.slug = ${q(slug)}`,
);
if (!game) {
	console.error(`No game ${slug}.`);
	process.exit(1);
}
writeFileSync(join(out, "facts.json"), JSON.stringify(parse(game.facts), null, 1));
writeFileSync(
	join(out, "setup.json"),
	JSON.stringify(
		{
			name: game.name,
			closeness: game.closeness,
			mechanic_class: game.mechanic_class,
			default_method: game.default_method,
			built_available: game.built_available,
			spec: parse(game.default_spec),
			hud: parse(game.hud),
			look: parse(game.look),
		},
		null,
		1,
	),
);
const videos = d1(
	`SELECT m.original_filename, d.body FROM motion_descriptions d JOIN motion_files m ON m.id = d.motion_file_id WHERE d.game_id = ${q(game.id)}`,
).map((r) => ({ file: r.original_filename, ...parse(r.body) }));
writeFileSync(join(out, "videos.json"), JSON.stringify(videos, null, 1));

// The real game: the package's reference stills.
const refs = d1(
	`SELECT package_path, object_key FROM assets WHERE game_id = ${q(game.id)} AND package_path LIKE 'gameplay/reference/%' AND mime_type LIKE 'image/%' ORDER BY package_path LIMIT 8`,
);
const creds = s3Credentials();
for (const r of refs) {
	const name = `ref-${r.package_path.split("/").pop().replace(/\.[^.]+$/, "")}${extname(r.object_key) || ".jpg"}`;
	if (existsSync(join(out, name))) continue;
	try {
		writeFileSync(join(out, name), await getObject({ creds, bucket: "bedlam-media", key: r.object_key }));
	} catch (e) {
		console.error(`ref ${r.package_path}: ${e.message}`);
	}
}
console.log(`${slug}: facts ${game.facts ? "yes" : "NO"}, ${videos.length} described videos, ${refs.length} reference stills, spec ${game.default_spec ? "yes" : "NO"}`);
if (!game.default_spec) process.exit(0);

const times = opt("--times", "1,3,5,7,9,12");
const formats = opt("--formats", "9:16");
try {
	// The game's UI list (jackpot plates, meters…) lives beside the spec; production draws both.
	const hud = parse(game.hud);
	const hudArgs = [];
	if (Array.isArray(hud) && hud.length) {
		writeFileSync(join(out, "hud.json"), JSON.stringify({ hud }));
		hudArgs.push("--hud", join(out, "hud.json"));
	}
	execFileSync("node", ["scripts/render-built-slot.mjs", slug, out, "--prod", "--formats", formats, "--times", times, ...hudArgs], {
		encoding: "utf8",
		stdio: ["ignore", "pipe", "pipe"],
		maxBuffer: 64 * 1024 * 1024,
	});
} catch (e) {
	const tail = `${e.stdout ?? ""}\n${e.stderr ?? ""}`.split("\n").filter((l) => !l.includes("PixiJS Warning")).slice(-12).join("\n");
	console.error(`render failed or not deterministic:\n${tail}`);
}
let n = 0;
for (const f of readdirSync(out)) {
	if (f.endsWith("_again.png")) rmSync(join(out, f));
	else if (f.endsWith(".png")) {
		// e.g. gates-of-olympus_9x16_7s.png -> ours_9x16_7s.png
		n++;
	}
}
console.log(`${slug}: ${n} stills in ${out}`);
