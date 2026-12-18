// 5 Lions Megaways' default built slot, matched to the real game (owner,
// 2026-11-24, with screenshots of the live game and our render side by side).
// Batch 1 (2026-11-10) gave it a top reel over reels 2 to 5 from a wrong line
// in its facts; the game has none. In the game the six reels sit in its own
// gold lattice frame (slot/frame.png) on dark purple cells, each reel shows 2
// to 7 symbols that squash to the cell's shape, and a "MEGAWAYS" plate at the
// top right counts the ways (at most 7^6 = 117,649).
//
//   node scripts/slot-defaults/2026-11-24-5-lions-megaways.mjs [out dir]
//
// Reads the current row from production D1 (read only; load the Cloudflare
// credentials from the repo .env) and writes before.json, after.json,
// apply.sql and revert.sql. It never writes to production: the owner applies
// apply.sql after looking at the render.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const out = process.argv[2] ?? "scripts/slot-defaults/2026-11-24-5-lions-megaways";
const slug = "5-lions-megaways";
const why =
	"No top reel (the game has none); its own gold frame on purple cells; 2 to 7 rows per reel with the tiles squashed to the cell; the MEGAWAYS counter at the top right, up to 117,649; no 9 symbol (not in the released game).";

const spin = (over) => ({
	grid: null,
	land: [],
	win: "auto",
	amount: null,
	hold: null,
	spinTime: null,
	burst: null,
	reelRows: null,
	activeRows: null,
	respin: false,
	cascade: false,
	multiply: false,
	top: null,
	...over,
});

function change(s, hud) {
	s.grid.topReel = null;
	s.grid.align = "stretch";
	// the live game's first screenshot: 3·4·4·4·3·3 = 1,728 ways
	s.grid.reelRows = [3, 4, 4, 4, 3, 3];
	s.frame = {
		...s.frame,
		kind: "asset",
		// the frame's scrolls stay inside a 9:16 canvas
		scale: 0.92,
		panel: {
			...s.frame.panel,
			style: "gold",
			fill: "#2b1038",
			fillAlpha: 0.96,
			dividers: true,
		},
	};
	s.symbols.stretch = true;
	s.symbols.fill = 0.98;
	// the released game pays A K Q J 10 only
	s.symbols.pool = s.symbols.pool.filter((p) => p.id !== "low-9.png");
	s.spins = [
		spin({
			reelRows: [3, 4, 4, 4, 3, 3],
			land: [{ type: "ways", symbol: "low-k.png", reels: 3, win: true }],
			amount: 2.5,
			burst: true,
		}),
		spin({
			cascade: true,
			burst: true,
			reelRows: [3, 4, 4, 4, 3, 3],
			land: [{ type: "ways", symbol: "high-toad.png", reels: 4, win: true }],
			amount: 6.5,
			spinTime: 0.75,
		}),
		spin({
			reelRows: [5, 6, 7, 7, 6, 5],
			land: [
				{ type: "ways", symbol: "high-dragon.png", reels: 6, win: true },
				// the golden lion wild lands only on reels 2 to 5
				{ type: "cells", cells: [[2, 3]], symbol: "wild.png", win: true },
			],
			hold: 1.8,
		}),
	];
	const ways = (hud ?? []).filter((e) => e.kind !== "ways");
	ways.push({
		kind: "ways",
		id: "megaways",
		on: true,
		at: "top-right",
		dx: 0,
		dy: 0,
		scale: 1,
		formats: {},
		value: 117649,
		label: "MEGAWAYS",
		grows: true,
	});
	return ways;
}

const d1 = (sql) =>
	JSON.parse(
		execFileSync(
			"npx",
			["wrangler", "d1", "execute", "bedlam", "--remote", "--json", "--command", sql],
			{ encoding: "utf8", maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] },
		),
	)[0].results;
const q = (v) => `'${String(v).replaceAll("'", "''")}'`;

const [row] = d1(
	`SELECT g.slug, g.name, s.game_id, s.revision, s.default_spec, s.hud FROM game_slot_setups s JOIN games g ON g.id = s.game_id WHERE g.slug = ${q(slug)}`,
);
if (!row) {
	console.error(`Not in production: ${slug}`);
	process.exit(1);
}
mkdirSync(out, { recursive: true });
const before = { spec: JSON.parse(row.default_spec), hud: row.hud ? JSON.parse(row.hud) : null };
const after = structuredClone(before);
after.hud = change(after.spec, after.hud);
const set = (spec, hud) =>
	`default_spec = ${q(JSON.stringify(spec))}, hud = ${hud == null ? "NULL" : q(JSON.stringify(hud))}`;
writeFileSync(join(out, "before.json"), `${JSON.stringify(before, null, "\t")}\n`);
writeFileSync(join(out, "after.json"), `${JSON.stringify(after, null, "\t")}\n`);
writeFileSync(
	join(out, "apply.sql"),
	[
		"-- 5 Lions Megaways' default built slot (2026-11-24). Note a Time Travel bookmark first.",
		"-- Lands only while the row is still at the revision this was written against.",
		`-- ${why}`,
		`UPDATE game_slot_setups SET ${set(after.spec, after.hud)}, revision = revision + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = 'slot-defaults-2026-11-24' WHERE game_id = ${q(row.game_id)} AND revision = ${row.revision};`,
		"",
	].join("\n"),
);
writeFileSync(
	join(out, "revert.sql"),
	[
		"-- Puts back 5 Lions Megaways' default and game UI list from before 2026-11-24.",
		`UPDATE game_slot_setups SET ${set(before.spec, before.hud)}, revision = revision + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = 'slot-defaults-2026-11-24-revert' WHERE game_id = ${q(row.game_id)};`,
		"",
	].join("\n"),
);
console.log(`${row.name}: ${why}\nWritten to ${out}/ (nothing applied).`);
