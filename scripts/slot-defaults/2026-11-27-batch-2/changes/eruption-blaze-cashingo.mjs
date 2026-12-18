// Eruption Blaze CASHINGO (Slingshot / Games Global). The real game (one desktop
// clip is all there is): a near-square 5x5 window of black reels in a thin gold
// edge, symbols that fill their cells, fiery cash balls with bold values, and
// four jackpots over the reels: GRAND 10,000, MAJOR 1,000, MINOR 100, MINI 30
// at the clip's 2.00 bet.
export const why =
	"The 5x5 window was squashed to half its height by the redrawn frame, so symbols were tiny and the cash values unreadable, and the jackpots had no amounts. Now the reels are a near-square gold-edged black window with symbols filling the cells, readable cash fireballs, the four jackpots with the game's amounts, and the win amount right under the title.";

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

export function change(spec, hud) {
	// frame.png is twice as wide as the game's window: a drawn panel keeps the cells square,
	// a thin glowing gold line around black reels as in the game
	spec.frame = {
		...spec.frame,
		kind: "panel",
		panel: {
			...spec.frame.panel,
			style: "neon",
			fill: "#0a0303",
			fillAlpha: 0.96,
			edge: "#ff8a14",
			edge2: "#ffe08a",
			radius: 0.008,
			dividers: true,
		},
	};
	spec.symbols.fill = 0.92;
	spec.look.layout.portrait = {
		...spec.look.layout.portrait,
		reels: 0.9,
		top: 0.3,
		title: 0.5,
		amount: 0.63,
	};
	spec.look.layout.landscape = { ...spec.look.layout.landscape, title: 0.42, amount: 0.62 };
	spec.place = {
		...spec.place,
		logo: { dx: 0, dy: 0, scale: 1.7, formats: {} },
	};

	spec.spins = [
		// three clubs from the left on the middle row, a cash fireball in view
		spin({
			land: [
				{ type: "row", row: 2, symbol: "low-club.png", from: 0, count: 3, win: true },
				{
					type: "coins",
					symbols: ["special-fireball-cash.png"],
					count: 1,
					values: [4],
					cells: [[3, 0]],
					win: false,
				},
			],
			amount: 1,
		}),
		// five BARs on the middle row, reel 4 all BARs as in the game's still, cash fireballs around
		spin({
			land: [
				{ type: "row", row: 2, symbol: "high-bar.png", from: 0, count: 5, win: true },
				{ type: "cells", cells: [[3, 0], [3, 1], [3, 3], [3, 4]], symbol: "high-bar.png", win: false },
				{
					type: "coins",
					symbols: ["special-fireball-cash.png"],
					count: 3,
					values: [2, 4, 6],
					cells: [[0, 0], [2, 4], [4, 0]],
					win: false,
				},
			],
			hold: 2.2,
		}),
	];
	spec.win = { ...spec.win, amount: 60 };

	// the jackpots as the game shows them at its 2.00 bet, in its colours
	const rest = (hud ?? []).filter((e) => e.kind !== "jackpots");
	return [
		...rest,
		{
			kind: "jackpots",
			id: "jackpots",
			on: true,
			at: "above",
			dx: 0,
			dy: 0,
			scale: 1.2,
			formats: {},
			items: [
				{ label: "GRAND", value: 10000, color: "#d81e1e" },
				{ label: "MAJOR", value: 1000, color: "#c2187a" },
				{ label: "MINOR", value: 100, color: "#5a2fc8" },
				{ label: "MINI", value: 30, color: "#1f9a55" },
			],
			layout: "row",
			art: null,
		},
	];
}
