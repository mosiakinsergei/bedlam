// Built-slot defaults, batch 1 (owner go, 2026-11-10): the games with
// campaigns whose default slot left out a feature the engine already plays.
// Each game gets its own change, written here by hand against its facts and
// gameplay videos; nothing is generated from a template.
//
//   node scripts/slot-defaults/2026-11-10-batch-1.mjs [out dir]
//
// Reads the current rows from production D1 (read only; source the repo .env)
// and writes, per game, before/<slug>.json and after/<slug>.json (default_spec
// and hud), plus apply.sql and revert.sql. It never writes to production: the
// owner applies apply.sql after looking at the renders.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const out = process.argv[2] ?? "scripts/slot-defaults/2026-11-10-batch-1";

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
const coins = (symbol, values, count = 1, cells = null) => ({
	type: "coins",
	symbols: [symbol],
	count,
	values,
	cells,
	win: false,
});
const respin = (land, hold = 0.45) =>
	spin({ respin: true, land, win: "none", spinTime: 0.85, hold });
const expandReel = (reel, symbol) => ({
	type: "reel",
	reel,
	symbol,
	expand: true,
	win: true,
});
const suits = (color = "#171717") => [
	{
		kind: "jackpots",
		id: "jackpots",
		on: true,
		at: "above",
		dx: 0,
		dy: 0,
		scale: 1,
		formats: {},
		items: ["CLUBS", "DIAMONDS", "HEARTS", "SPADES"].map((label) => ({
			label,
			value: null,
			color,
		})),
		layout: "row",
		art: null,
	},
];

/** slug → what changes, in the owner's words, and the change itself. */
const GAMES = {
	"big-bass-vegas-double-down-deluxe": {
		why: "The fisherman never collected: both fishermen now reel in money fish, the red one for the big catch.",
		spec(s) {
			s.spins = [
				s.spins[0],
				spin({
					land: [
						{
							type: "collect",
							wild: "wild.png",
							money: "special-money-fish-m.png",
							count: 4,
							values: [2, 5, 10, 15, 20, 25],
							reel: 1,
							win: true,
						},
					],
					hold: 2.2,
				}),
				spin({
					land: [
						{
							type: "collect",
							wild: "special-red-fisherman.png",
							money: "special-money-fish-xl.png",
							count: 6,
							values: [25, 50, 100, 150, 250],
							reel: 3,
							win: true,
						},
					],
					hold: 2.6,
				}),
			];
		},
	},
	"sweet-bonanza-1000": {
		why: "The 1000x bomb landed but did nothing: it now flies into the tumble win and multiplies it.",
		spec: (s) => bombMultiplies(s, "multiplier-1000x.png", 1000),
	},
	"sweet-bonanza-2500": {
		why: "The 2500x bomb landed but did nothing: it now flies into the tumble win and multiplies it.",
		spec: (s) => bombMultiplies(s, "multiplier-2500x.png", 2500),
	},
	"7s-fire-blitz-hot-stepper": {
		why: "After the cash collect, the hold-and-win round plays: cash coins lock, a Major jackpot coin lands, the total counts up.",
		spec(s) {
			s.respin = {
				lives: 3,
				counter: true,
				counterText: "SPINS",
				board: "#0a0605",
				plates: true,
				// The trailer's four jackpots.
				jackpots: [
					{ label: "MINI", value: 125, color: "#d83a86" },
					{ label: "MINOR", value: 250, color: "#347de0" },
					{ label: "MAJOR", value: 750, color: "#62a83a" },
					{ label: "GRAND", value: 5000, color: "#d9441b" },
				],
				collect: true,
				totalText: "TOTAL WIN",
				blank: null,
			};
			const cash = [5, 10, 15, 20, 25, 50];
			s.spins = [
				// The collect opens (the lemon line went, to keep the section short).
				{ ...s.spins[1], hold: 2.2 },
				spin({
					land: [coins("special-cash.png", cash, 4)],
					win: "none",
					hold: 1,
				}),
				respin([coins("special-cash.png", cash)]),
				respin([coins("special-jackpot-major.png", ["MAJOR"])]),
				respin([]),
				respin([], 3.2),
			];
			// The video's Epic Win: the Major jackpot plus the cash on the board.
			s.win.amount = 1000;
			s.win.afterSpin = -1;
			// At 1.1 the 3x3 window ran past the sides of a tall frame and left no
			// room under the reels for the round's counter and total.
			s.frame.scale = 1;
		},
		// The four plates stood in a stack over the logo: side by side above it.
		hud: (hud) => hud.map((h) => (h.kind === "jackpots" ? { ...h, layout: "row" } : h)),
	},
	"40-vampire-beast": {
		why: "The Vampire wild never appeared: it now lands on two reels and spreads over them before the lines pay.",
		spec(s) {
			s.spins[1] = {
				...s.spins[1],
				land: [
					expandReel(1, "wild.png"),
					expandReel(3, "wild.png"),
					{
						type: "cells",
						cells: [
							[0, 2],
							[2, 2],
							[4, 2],
						],
						symbol: "high-woman.png",
						win: true,
					},
				],
			};
		},
	},
	"40-super-hot-bell-link": {
		why: "It played as a pay-anywhere tumble; it is a 40-line fruit slot, so the reels now spin and sevens with fruit pay on lines.",
		spec(s) {
			s.reels = { ...s.reels, mode: "spin", spinTime: 1.2, stagger: 0.12, bounce: 0.35 };
			s.highlight.payline = true;
			s.spins = [
				spin({
					land: [{ type: "row", row: 2, symbol: "low-lemon.png", from: 0, count: 3, win: true }],
					amount: 2.4,
				}),
				spin({
					land: [
						{ type: "row", row: 1, symbol: "wild.png", from: 0, count: 5, win: true },
						{ type: "row", row: 0, symbol: "high-watermelon.png", from: 0, count: 5, win: true },
						{ type: "row", row: 3, symbol: "high-watermelon.png", from: 0, count: 5, win: true },
					],
					hold: 2.4,
				}),
			];
		},
	},
	"5-lions-megaways": {
		why: "The top reel over reels 2 to 5 was missing and wins never tumbled: both are in now, with the golden lion wild on the top reel for the big hit.",
		spec(s) {
			s.grid.topReel = { from: 1, count: 4, place: "top" };
			s.spins = [
				{ ...s.spins[0], burst: true },
				spin({
					cascade: true,
					burst: true,
					land: [{ type: "ways", symbol: "high-toad.png", reels: 3, win: true }],
					amount: 6.5,
					spinTime: 0.75,
				}),
				{ ...s.spins[1], top: [null, "wild.png", null, null] },
			];
		},
	},
	"fire-joker": {
		why: "The big moment was three BARs: now two reels of jokers land, then all nine positions fill with jokers.",
		spec(s) {
			const all = [];
			for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) all.push([c, r]);
			s.spins = [
				s.spins[0],
				spin({
					land: [
						{ type: "reel", reel: 0, symbol: "wild.png", expand: false, win: false },
						{ type: "reel", reel: 1, symbol: "wild.png", expand: false, win: false },
					],
					win: "none",
					hold: 0.9,
				}),
				spin({
					land: [{ type: "cells", cells: all, symbol: "wild.png", win: true }],
					hold: 2.2,
				}),
			];
		},
	},
	"cash-eruption": {
		why: "The Fire Goddess wild was missing: she now opens the video, expanding over two reels for a line win before the fireballs start the hold-and-win round.",
		spec(s) {
			// In place of the opening grapes line, so the section is no longer.
			s.spins = [
				spin({
					land: [
						expandReel(2, "wild.png"),
						expandReel(3, "wild.png"),
						{
							type: "cells",
							cells: [
								[0, 1],
								[1, 1],
								[4, 1],
							],
							symbol: "high-lucky-7.png",
							win: true,
						},
					],
					amount: 38,
					hold: 2.2,
				}),
				...s.spins.slice(1),
			];
		},
	},
	"big-bass-halloween-3": {
		why: "Only the blue fisherman collected: the red zombie fisherman now lands after him and takes the bigger catch.",
		spec(s) {
			s.spins = [
				s.spins[0],
				spin({
					land: [
						{
							type: "collect",
							wild: "wild-blue.png",
							money: "special-money-fish-2.png",
							count: 4,
							values: [2, 5, 10, 15, 20, 25],
							reel: 1,
							win: true,
						},
					],
					hold: 2.2,
				}),
				spin({
					land: [
						{
							type: "collect",
							wild: "wild-red.png",
							money: "special-money-fish-gold.png",
							count: 5,
							values: [25, 50, 100, 150, 250],
							reel: 3,
							win: true,
						},
					],
					hold: 2.6,
				}),
			];
		},
	},
	"eruption-blaze-cashingo": {
		why: "No jackpots and no cash symbols: the four jackpot plates sit above the reels and fiery cash symbols land with their values.",
		spec(s) {
			s.spins[1] = {
				...s.spins[1],
				land: [
					...s.spins[1].land,
					coins("special-fireball-cash.png", [2, 3, 4], 3),
				],
				hold: 2.2,
			};
		},
		hud: () => [
			{
				kind: "jackpots",
				id: "jackpots",
				on: true,
				at: "above",
				dx: 0,
				dy: 0,
				scale: 1,
				formats: {},
				items: [
					{ label: "GRAND", value: null, color: "#c81e1e" },
					{ label: "MAJOR", value: null, color: "#d9641b" },
					{ label: "MINOR", value: null, color: "#2a6ad8" },
					{ label: "MINI", value: null, color: "#2fa84a" },
				],
				layout: "row",
				art: null,
			},
		],
	},
	"5-dazzling-hot": {
		why: "Its jackpot plates read MINI to GRAND; the game's Jackpot Cards are Clubs, Diamonds, Hearts and Spades.",
		hud: () => suits(),
	},
	"100-super-hot": {
		why: "The Jackpot Cards plates (Clubs, Diamonds, Hearts, Spades) were missing above the reels.",
		hud: () => suits(),
	},
	"20-super-hot": {
		why: "The Jackpot Cards plates (Clubs, Diamonds, Hearts, Spades) were missing above the reels.",
		hud: () => suits(),
	},
};

function bombMultiplies(s, bomb, value) {
	const last = s.spins.at(-1);
	last.land = [
		...last.land.filter((r) => r.symbol !== bomb),
		{ type: "scatter", symbol: bomb, count: 1, win: false },
	];
	last.multiply = true;
	// The tumble win before the bomb, so the multiplied amount is the big win's.
	last.amount = Math.round((s.win.amount / value) * 100) / 100;
	last.hold = 2.8;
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

const slugs = Object.keys(GAMES);
const rows = d1(
	`SELECT g.slug, g.name, s.game_id, s.revision, s.default_spec, s.hud FROM game_slot_setups s JOIN games g ON g.id = s.game_id WHERE g.slug IN (${slugs.map(q).join(",")})`,
);
const missing = slugs.filter((s) => !rows.some((r) => r.slug === s));
if (missing.length) {
	console.error(`Not in production: ${missing.join(", ")}`);
	process.exit(1);
}
mkdirSync(join(out, "before"), { recursive: true });
mkdirSync(join(out, "after"), { recursive: true });
const apply = [
	"-- Built-slot defaults, batch 1 (2026-11-10). Note a Time Travel bookmark first.",
	"-- Each UPDATE only lands while the row is still at the revision this was written against.",
];
const revert = ["-- Puts back the defaults and game UI lists batch 1 replaced."];
const set = (spec, hud) =>
	`default_spec = ${q(JSON.stringify(spec))}, hud = ${hud == null ? "NULL" : q(JSON.stringify(hud))}`;
for (const slug of slugs) {
	const row = rows.find((r) => r.slug === slug);
	const before = {
		spec: JSON.parse(row.default_spec),
		hud: row.hud ? JSON.parse(row.hud) : null,
	};
	const after = structuredClone(before);
	GAMES[slug].spec?.(after.spec);
	if (GAMES[slug].hud) after.hud = GAMES[slug].hud(after.hud);
	writeFileSync(join(out, "before", `${slug}.json`), `${JSON.stringify(before, null, "\t")}\n`);
	writeFileSync(join(out, "after", `${slug}.json`), `${JSON.stringify(after, null, "\t")}\n`);
	apply.push(
		"",
		`-- ${row.name}: ${GAMES[slug].why}`,
		`UPDATE game_slot_setups SET ${set(after.spec, after.hud)}, revision = revision + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = 'slot-defaults-2026-11-10' WHERE game_id = ${q(row.game_id)} AND revision = ${row.revision};`,
	);
	revert.push(
		"",
		`-- ${row.name}`,
		`UPDATE game_slot_setups SET ${set(before.spec, before.hud)}, revision = revision + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = 'slot-defaults-2026-11-10-revert' WHERE game_id = ${q(row.game_id)};`,
	);
	console.log(`${row.name}: ${GAMES[slug].why}`);
}
writeFileSync(join(out, "apply.sql"), `${apply.join("\n")}\n`);
writeFileSync(join(out, "revert.sql"), `${revert.join("\n")}\n`);
console.log(`\n${slugs.length} games written to ${out}/ (nothing applied).`);
