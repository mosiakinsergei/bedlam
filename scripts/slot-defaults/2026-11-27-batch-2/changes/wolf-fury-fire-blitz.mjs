// Wolf Fury Fire Blitz (Blueprint Gaming): 5x3, 5 lines, fire cash coins, the
// collecting Wolf on reel 3 and Fire Spins (6+ cash, sticky coins, 3 spins
// that reset). Written against gameplay/reference reels, win, free-spins and
// the BIG WIN still, all at a 5.00 stake (2026-11-27).
export const why =
	"The jackpots were drawn twice with different amounts, the values on the fire coins were dark and unreadable, the Wolf never appeared and the round ended with spins left under a small NICE WIN; now one jackpot row shows the game's 25x, 50x, 150x and 1000x of the stake, coin values are white-gold on larger coins, the Wolf on reel 3 collects cash before Fire Spins start on a red board, and the round runs out to a BIG WIN that the coins and the MINOR add up to.";

const STAKE = 5;
const spin = (over) => ({
	grid: null,
	land: [],
	win: "none",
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
const CASH = "special-cash-coin.png";
const coins = (list) =>
	list.map(([value, cell, symbol = CASH]) => ({
		type: "coins",
		symbols: [symbol],
		count: 1,
		values: [value],
		cells: [cell],
		win: false,
	}));
// the game's ladder, in its order and colours: 25x, 50x, 150x and 1000x of the stake
const JACKPOTS = [
	{ label: "MINI", value: 25 * STAKE, color: "#d632a8" },
	{ label: "MINOR", value: 50 * STAKE, color: "#2870d4" },
	{ label: "MAJOR", value: 150 * STAKE, color: "#389c30" },
	{ label: "GRAND", value: 1000 * STAKE, color: "#d6322b" },
];

export function change(spec, hud) {
	// one set of jackpots (the game UI row), the same amounts wherever a coin names one
	spec.respin = {
		...spec.respin,
		plates: false,
		jackpots: JACKPOTS,
		board: "#6e0a12", // Fire Spins turn the board red
		counterText: "FIRE SPINS",
	};
	// fire coins overlap their cells; their values are white-gold, not dark red
	spec.symbols.fill = 1.05;
	// the gold frame's side bars on screen in the tall formats
	spec.look.layout.portrait.reels = 0.93;
	spec.look.plaque.amount = { ...spec.look.plaque.amount, fill: ["#ffffff", "#fff4b8", "#ffd23e"], outline: "#5a1206" };

	// cash values as on the reference stills (5.00 to 60.00 at a 5.00 stake)
	const trigger = [
		[5, [0, 0]],
		[30, [1, 0]],
		[10, [3, 1]],
		[5, [4, 0]],
		[25, [0, 2]],
		[10, [4, 2]],
	];
	const round = [
		[
			[60, [0, 1]],
			[5, [2, 0]],
		],
		[["MINOR", [2, 2], "special-jackpot-minor.png"]],
		[[10, [3, 2]]],
		// three spins without a coin end Fire Spins
		[],
		[],
		[],
	];
	spec.spins = [
		// the Wolf lands on reel 3 and pulls in the cash in view
		spin({
			land: [
				{
					type: "collect",
					wild: "special-wolf-collect.png",
					money: CASH,
					count: 4,
					values: [5, 10, 25],
					reel: 2,
					win: true,
				},
			],
			win: "auto",
			hold: 2.2,
		}),
		// six cash coins start Fire Spins
		spin({ land: coins(trigger), hold: 1.1 }),
		...round.map((list, i) =>
			spin({ respin: true, land: coins(list), spinTime: 0.85, hold: i === round.length - 1 ? 3.4 : 0.4 }),
		),
	];
	const value = (v) => (typeof v === "string" ? JACKPOTS.find((j) => j.label === v).value : v);
	spec.win = {
		...spec.win,
		// the game's NICE WIN grows into BIG WIN; one title per video, so the one it ends on
		title: "BIG WIN",
		amount: [...trigger, ...round.flat()].reduce((n, c) => n + value(c[0]), 0),
	};
	spec.look.title.size = 1.3;
	// wide format: the counter and the total sit above the jackpot ladder at the right, not on it
	spec.place = {
		...(spec.place ?? {}),
		counter: { dx: 0, dy: 0, scale: 1, formats: { "16:9": { dx: 0, dy: -0.27, scale: 0.85 } } },
	};

	return (hud ?? []).map((e) => (e.kind === "jackpots" ? { ...e, items: JACKPOTS, layout: "row" } : e));
}
