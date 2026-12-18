// Le Viking (Hacksaw Gaming): 6x5, 15,625 ways, Raid Spins (sticky coins, dead
// skulls, three lives). Written against gameplay/reference reels, win and the
// Raid Spins still (2026-11-27).
export const why =
	"Every text was dark brown on dark and unreadable, Smokey only showed on the win and Raid Spins had empty boxes and coin values outside each coin's range; now the lettering is the game's cream with a green edge, Smokey stands under the reels and goes berserk in Raid Spins, dead skulls fill the empty cells and each coin pays in its own range, adding up to the big win.";

const BET = 5; // every value below is a multiple of this stake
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
const BRONZE = "special-bronze-coin.png"; // 0.2x to 4x
const SILVER = "special-silver-coin.png"; // 5x to 20x
const GOLD = "special-gold-coin.png"; // 25x to 100x
const coin = (symbol, x, cell) => ({
	type: "coins",
	symbols: [symbol],
	count: 1,
	values: [x * BET],
	cells: [cell],
	win: false,
});

export function change(spec, hud) {
	// the game's cream lettering with its dark green edge (was #321714 on dark)
	const cream = ["#fffbe8", "#f6e7b8", "#e3cc8e"];
	Object.assign(spec.look.title, {
		fill: cream,
		outlines: [
			{ color: "#1f4a2c", width: 0.06 },
			{ color: "#10281a", width: 0.03 },
		],
		extrude: { depth: 0.12, angle: 90, color: "#16361f" },
		highlight: "#ffffff",
	});
	spec.look.plaque.amount = { fill: ["#fffbe8", "#f3e1b0"], outline: "#1f4a2c", font: "lilita" }; // the coins' bold round numbers
	spec.look.plaque.size = 0.6;

	// the plank frame's red-brown, the reel a dark brown without cell lines
	spec.frame.panel = { ...spec.frame.panel, fill: "#2b1614", edge: "#8f4a3a", edge2: "#b9694f" };
	spec.symbols.fill = 1.05;
	// the game marks a win in its mint green
	spec.highlight = { ...spec.highlight, color: "#55d8ae", color2: "#eafff6", lineColor: "#55d8ae" };

	// Raid Spins: skulls are the dead symbols, on the same brown reel
	spec.respin = { ...spec.respin, board: "#2b1614", blank: "special-dead-1.png", counterText: "LIVES" };

	const values = [
		// six coins at once start Raid Spins
		[BRONZE, 1, [0, 0]],
		[BRONZE, 2, [2, 0]],
		[BRONZE, 1, [5, 0]],
		[BRONZE, 4, [1, 2]],
		[SILVER, 5, [3, 2]],
		[BRONZE, 2, [4, 3]],
	];
	const later = [
		[
			[BRONZE, 2, [2, 3]],
			[SILVER, 10, [0, 4]],
		],
		[[GOLD, 25, [0, 3]]],
		[[BRONZE, 1, [5, 2]]],
		// three dead spins in a row take the three lives and end the raid
		[],
		[],
		[],
	];
	spec.spins = [
		// a ways win in the base game: helmets on the first four reels
		spin({
			land: [{ type: "ways", symbol: "high-helmet.png", reels: 4, win: true }],
			win: "auto",
			amount: 1.5 * BET,
		}),
		spin({ land: values.map((v) => coin(...v)), hold: 1.1 }),
		...later.map((coins, i) =>
			spin({
				respin: true,
				land: coins.map((v) => coin(...v)),
				spinTime: 0.85,
				hold: i === later.length - 1 ? 3.4 : 0.4,
			}),
		),
	];
	const total = [...values, ...later.flat()].reduce((n, v) => n + v[1] * BET, 0);
	spec.win = { ...spec.win, title: "BIG WIN", amount: total };

	// Smokey stands under the reels at the right all game, berserk in Raid Spins
	const smokey = {
		side: "right",
		x: 0.74,
		y: 1.02,
		anchor: "bottom",
		height: 0.62,
		layer: "over-reels",
		flip: false,
		formats: { "16:9": { x: 0.91, y: 1.1, height: 0.62 } },
	};
	spec.characters = [
		{ ...smokey, id: "smokey.png", at: "start", enter: "rise", exit: "fade", until: "spin:2" },
		{ ...smokey, id: "smokey-berserk.png", at: "spin:2", enter: "pop", exit: "none", until: null },
	];
	// the lives sign and the total sit at the lower left, clear of Smokey
	spec.place = {
		...(spec.place ?? {}),
		counter: { dx: -0.2, dy: 0, scale: 0.7, formats: { "16:9": { dx: 0, dy: -0.22, scale: 1 } } },
	};
	// the wooden prize board above the reels: what each coin can pay
	const board = (hud ?? []).filter((e) => e.id !== "prizes");
	board.push({
		kind: "jackpots",
		id: "prizes",
		on: true,
		at: "above",
		dx: 0,
		dy: 0,
		scale: 1,
		formats: {},
		layout: "row",
		art: null,
		items: [
			{ label: "BRONZE", value: 4 * BET, color: "#a8532c" },
			{ label: "SILVER", value: 20 * BET, color: "#6f8794" },
			{ label: "GOLD", value: 100 * BET, color: "#c98a12" },
			{ label: "DIAMOND", value: 500 * BET, color: "#1c8fc4" },
		],
	});
	return board;
}
