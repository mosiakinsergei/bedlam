// Writes each built-slot game's own UI list (game_slot_setups.hud; see
// src/render/built-slot/hud.ts): a model reads the game's facts and looks at
// its reference stills, and answers with the elements the real game shows
// around its reels. Each answer is checked with the app's own normaliser
// (retried once with the problems), saved for review under tmp/game-hud/,
// and written to D1 only with --apply.
//
//   set -a && . ./.env && set +a
//   node scripts/write-game-hud.mjs [slug…] [--model openai/gpt-6-luna] [--apply] [--force]
//
// Without slugs: every game whose built slot is available. A game already
// answered in tmp/game-hud/ is reused unless --force. --apply writes every
// answered game's list (or [] for none) in one D1 batch.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HUD_EXAMPLES } from "../src/render/built-slot/hud-examples.ts";
import { normHud } from "../src/render/built-slot/hud.ts";
import { getObject, s3Credentials } from "./lib/r2-s3.mjs";

const args = process.argv.slice(2);
const opt = (name, fallback) => {
	const i = args.indexOf(name);
	return i >= 0 ? args[i + 1] : fallback;
};
const model = opt("--model", "openai/gpt-6-luna");
const apply = args.includes("--apply");
const force = args.includes("--force");
const valued = new Set([opt("--model")].filter(Boolean));
const only = args.filter((a) => !a.startsWith("--") && !valued.has(a));
const OUT = "tmp/game-hud";
const BUCKET = "bedlam-media";
const CONCURRENCY = 4;
mkdirSync(OUT, { recursive: true });

const key = process.env.OPENROUTER_API_KEY;
const creds = s3Credentials();
if (!apply && (!key || !creds)) {
	console.error("Needs OPENROUTER_API_KEY and the R2 S3 credentials (source the repo .env).");
	process.exit(1);
}

function d1(sql) {
	const out = execFileSync("npx", ["wrangler", "d1", "execute", "bedlam", "--remote", "--json", "--command", sql], {
		encoding: "utf8",
		maxBuffer: 256 * 1024 * 1024,
		stdio: ["ignore", "pipe", "pipe"],
	});
	return JSON.parse(out)[0].results;
}
const q = (s) => `'${String(s).replaceAll("'", "''")}'`;

const games = d1(
	`SELECT g.id, g.slug, g.name, f.body AS facts FROM game_slot_setups s JOIN games g ON g.id = s.game_id
	LEFT JOIN game_facts f ON f.game_id = g.id WHERE s.built_available = 1 ORDER BY g.slug`,
).filter((g) => !only.length || only.includes(g.slug));

if (apply) {
	const lines = [];
	for (const g of games) {
		const file = join(OUT, `${g.slug}.json`);
		if (!existsSync(file)) continue;
		const { hud } = JSON.parse(readFileSync(file, "utf8"));
		lines.push(`UPDATE game_slot_setups SET hud = ${q(JSON.stringify(hud))} WHERE game_id = ${q(g.id)};`);
	}
	const sqlFile = join(tmpdir(), `game-hud-${Date.now()}.sql`);
	writeFileSync(sqlFile, lines.join("\n"));
	execFileSync("npx", ["wrangler", "d1", "execute", "bedlam", "--remote", "--file", sqlFile, "-y"], { stdio: "inherit" });
	rmSync(sqlFile);
	console.log(`Wrote ${lines.length} games' lists.`);
	process.exit(0);
}

/** The catalog's element ids the list may name as art, by kind. */
function elementsOf(gameId) {
	const [row] = d1(`SELECT catalog, default_spec FROM game_slot_setups WHERE game_id = ${q(gameId)}`);
	const cat = JSON.parse(row.catalog);
	const spec = JSON.parse(row.default_spec ?? "{}");
	const ids = (list) => (list ?? []).map((x) => (typeof x === "string" ? x : x.id));
	const used = [spec?.win?.titleArt, spec?.win?.plateArt].filter(Boolean);
	return {
		winScreens: ids(cat.winScreens).filter((id) => !used.includes(id)),
		effects: ids(cat.effects),
		symbols: ids(cat.symbols),
		characters: ids(cat.characters),
		all: [...ids(cat.symbols), ...ids(cat.characters), ...ids(cat.effects), ...ids(cat.winScreens), ...ids(cat.animated)],
	};
}

/** Up to three reference stills, shrunk to 1280 px JPEGs (sips, macOS), as data URLs. */
async function stillsOf(gameId) {
	const rows = d1(
		`SELECT object_key, original_filename FROM assets WHERE game_id = ${q(gameId)} AND origin = 'reference' ORDER BY display_order, id LIMIT 3`,
	);
	const out = [];
	for (const r of rows) {
		const dir = join(tmpdir(), `hud-${process.pid}-${Math.random().toString(36).slice(2)}`);
		mkdirSync(dir);
		try {
			const src = join(dir, "in");
			writeFileSync(src, await getObject({ creds, bucket: BUCKET, key: r.object_key }));
			const dst = join(dir, "out.jpg");
			execFileSync("sips", ["-Z", "1280", "-s", "format", "jpeg", src, "--out", dst], { stdio: "ignore" });
			out.push(`data:image/jpeg;base64,${readFileSync(dst).toString("base64")}`);
		} catch (error) {
			console.warn(`  still ${r.original_filename}: ${error.message}`);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	}
	return out;
}

const KINDS = `Each element is a JSON object with "id" (short, unique, kebab-case), "kind" and "at" (where the real game shows it relative to the reels: "above", "below", "left", "right", "top-left", "top-right"). Kinds:
- "jackpots": jackpot plates or meters. "items": [{ "label" (as the game writes it, max 14 chars, e.g. "MINI", "GRAND"), "value" (a number, the amount the plate shows for a 1.00 bet when the facts say so, e.g. MINI 10x bet -> 10; else null), "color" ("#rrggbb", the plate's colour in the game) }] (1-6, lowest first), "layout": "row" (side by side) or "stack" (one above the other), "art": null or an id from EFFECTS that is the plate art.
- "multiplier": a multiplier ladder or trail. "steps": the game's base-game multipliers in order (e.g. [1, 2, 3, 5]), "advance": "cascade" (moves up with each tumble/avalanche in a chain), "spin" or "win".
- "ways": the ways counter the game shows. "value": the ways number, "label": the game's word (e.g. "WAYS"), "grows": true when the count changes each spin (Megaways, splits).
- "meter": a progress meter, collection bar or trail (e.g. a Death Meter). "label" (max 20 chars), "segments" (2-12), "start" (0), "advance": "cascade", "spin" or "win", "icons": [] or ids from SYMBOLS/CHARACTERS/EFFECTS shown on the segments.
- "pots": feature pots or collectors that fill (e.g. three gem pots). "items": [{ "label" (max 16 chars), "color" }] (1-5), "advance": "spin", "cascade" or "win".
- "winFrame": win-screen art beyond the title and plate that frames the big-win title (e.g. a tomb gateway). "art": an id from WINSCREENS. Only when such art exists in WINSCREENS.`;

const RULES = `Rules:
- List only UI the real game shows in its base game or around its signature feature, as the facts and the stills show it. Leave out the balance, bet, spin button, menus, paytable and anything only in a bonus round screen the ad never shows.
- Never invent: if the facts and the stills don't show a kind, leave it out. Many classic games have none: answer an empty list.
- At most 4 elements. Use the game's own labels, multipliers and colours.
- "art", "icons" and winFrame "art" must be ids from the lists given, or null / [].
- The examples show the shape only; each game's list is its own.
Answer with JSON only: { "hud": [ … ], "notes": "one line on what you saw" }.`;

async function ask(g, elements, stills, problems) {
	const facts = g.facts ? JSON.parse(g.facts) : {};
	const keep = ["name", "provider", "grid", "pays", "features", "mechanic_class", "mechanic_detail", "win_screens", "pixi_notes", "notes"];
	const brief = Object.fromEntries(keep.filter((k) => facts[k]).map((k) => [k, facts[k]]));
	const text = [
		`GAME: ${g.name} (${g.slug})`,
		`FACTS: ${JSON.stringify(brief)}`,
		`WINSCREENS: ${JSON.stringify(elements.winScreens)}`,
		`EFFECTS: ${JSON.stringify(elements.effects.slice(0, 60))}`,
		`SYMBOLS: ${JSON.stringify(elements.symbols.slice(0, 40))}`,
		`CHARACTERS: ${JSON.stringify(elements.characters.slice(0, 20))}`,
		stills.length ? `The images are the real game's reference stills.` : "There are no reference stills; use the facts.",
		problems ? `Your last answer had problems, fix them: ${problems.join("; ")}` : "",
	]
		.filter(Boolean)
		.join("\n\n");
	const examples = Object.entries(HUD_EXAMPLES)
		.map(([slug, e]) => `${slug}: ${e.why}\n${JSON.stringify({ hud: e.hud })}`)
		.join("\n\n");
	const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
		method: "POST",
		headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
		body: JSON.stringify({
			model,
			response_format: { type: "json_object" },
			messages: [
				{
					role: "system",
					content: `You list a slot game's own on-screen UI around its reels, for a renderer that redraws the game in ads.\n\n${KINDS}\n\n${RULES}\n\nEXAMPLES\n${examples}`,
				},
				{
					role: "user",
					content: [{ type: "text", text }, ...stills.map((url) => ({ type: "image_url", image_url: { url } }))],
				},
			],
		}),
	});
	if (!response.ok) throw new Error(`OpenRouter ${response.status}: ${(await response.text()).slice(0, 300)}`);
	const body = await response.json();
	const content = body.choices?.[0]?.message?.content ?? "";
	const json = JSON.parse(content.slice(content.indexOf("{"), content.lastIndexOf("}") + 1));
	return json;
}

async function run(g) {
	const file = join(OUT, `${g.slug}.json`);
	if (existsSync(file) && !force) return JSON.parse(readFileSync(file, "utf8"));
	const elements = elementsOf(g.id);
	const stills = await stillsOf(g.id);
	let problems = null;
	for (let attempt = 0; attempt < 2; attempt++) {
		const answer = await ask(g, elements, stills, problems);
		const errors = [];
		const hud = normHud(answer.hud ?? [], { elements: elements.all }, errors);
		if (!errors.length || attempt === 1) {
			const result = { slug: g.slug, model, stills: stills.length, notes: answer.notes ?? "", errors, hud };
			writeFileSync(file, JSON.stringify(result, null, 2));
			return result;
		}
		problems = errors;
	}
}

const queue = [...games];
const results = [];
await Promise.all(
	Array.from({ length: CONCURRENCY }, async () => {
		while (queue.length) {
			const g = queue.shift();
			try {
				const r = await run(g);
				results.push(r);
				console.log(`${g.slug}: ${r.hud.map((h) => h.kind).join(", ") || "none"}${r.errors.length ? ` (${r.errors.length} dropped)` : ""}`);
			} catch (error) {
				console.error(`${g.slug}: FAILED ${error.message}`);
			}
		}
	}),
);
const kinds = {};
for (const r of results) for (const h of r.hud) kinds[h.kind] = (kinds[h.kind] ?? 0) + 1;
console.log(`\n${results.length}/${games.length} games answered; ${results.filter((r) => r.hud.length).length} with UI.`, kinds);
