// Money Train 5 (Relax Gaming): 5x4, 40 lines, the Money Cart Bonus (sticky
// values, 3 spins that reset). Written against gameplay/reference reels (the
// bonus at station 2) and the BIG WIN still (2026-11-27). The win lettering
// (Orbitron title and amount) is the owner's match of 2026-10-26 and stays.
export const why =
	"The train car's own lettering was cut by both screen edges, the counters floated in the sky above it, values sat on the BONUS coin and on character tiles, and the round ended with spins left; now the whole car fits, SPINS LEFT and TOTAL WIN sit on the car under the window, three bonus coins start the round, values show on the game's value coin and on its SNIPER, COLLECTOR and ARMS DEALER plates, and the round runs out of spins before the total (which adds up to the BIG WIN).";

const BET = 5;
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
const COIN = "special-bonus-coin-reveal.png"; // the bonus coin once it shows its value
const lands = (list) =>
	list.map(([symbol, x, cell]) => ({
		type: "coins",
		symbols: [symbol],
		count: 1,
		values: [x * BET],
		cells: [cell],
		win: false,
	}));

export function change(spec, hud) {
	// the car's MONEY TRAIN 5 lettering is part of the frame art: the whole of it on screen
	spec.frame.scale = 0.94;

	spec.respin = {
		...spec.respin,
		counterText: "SPINS LEFT",
		board: "#14181d",
		plates: false,
		jackpots: [],
		blank: null, // the package has no steel hatch tile
	};
	// the game's cyan glass plates around its gold numbers
	spec.highlight = { ...spec.highlight, color: "#3fd9e8", color2: "#ffffff", lineColor: "#3fd9e8" };

	// bet multiples as in the reference still: x2 x1 x5 to start, then x2, SNIPER x1, COLLECTOR x13, x2, ARMS DEALER x1
	const trigger = [
		[COIN, 2, [0, 0]],
		[COIN, 1, [1, 2]],
		[COIN, 5, [2, 3]],
	];
	const round = [
		[
			[COIN, 2, [2, 1]],
			["special-sniper-closed.png", 1, [1, 0]],
		],
		[["special-collector-closed.png", 13, [2, 0]]],
		[
			[COIN, 2, [0, 2]],
			["special-arms-dealer-closed.png", 1, [3, 0]],
		],
		// three spins without a new symbol end the round
		[],
		[],
		[],
	];
	spec.spins = [
		// a line win in the base game (line 2, the second row): three diamonds
		spin({
			land: [{ type: "row", row: 1, symbol: "low-diamond.png", from: 0, count: 3, win: true }],
			win: "auto",
		}),
		spin({ land: lands(trigger), hold: 1.1 }),
		...round.map((list, i) =>
			spin({ respin: true, land: lands(list), spinTime: 0.85, hold: i === round.length - 1 ? 3.4 : 0.4 }),
		),
	];
	spec.win = {
		...spec.win,
		title: "BIG WIN",
		amount: [...trigger, ...round.flat()].reduce((n, v) => n + v[1] * BET, 0),
	};
	// the game's win screen has no character on it
	spec.characters = [];
	// SPINS LEFT and TOTAL WIN on the car, under the window
	spec.place = {
		...(spec.place ?? {}),
		// the wide format keeps the size it had (the lettering fits there)
		slot: { dx: 0, dy: 0, scale: 1, formats: { "16:9": { dx: 0, dy: 0, scale: 1.17 } } },
		counter: { dx: 0, dy: -0.137, scale: 0.8, formats: { "16:9": { dx: 0, dy: 0, scale: 1 }, "1:1": { dx: 0, dy: 0, scale: 1 } } },
	};
	// the station track under the window: the round here stays at station 0 (no ticket lands)
	return (hud ?? []).map((e) =>
		e.id === "station-track"
			? { ...e, label: "", advance: "cascade", start: 0, at: "below", dy: -0.072, formats: { "16:9": { dy: 0.08 }, "1:1": { dy: 0 } } }
			: e,
	);
}
