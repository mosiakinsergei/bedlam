// Huff N Even More Puff Grand (Light & Wonder). The real game: 5x3, 243 ways,
// gold hard hats landing in stacks (6+ start the free spins), buzz saws that
// spin the wheel, a six-plate jackpot ladder ULTRA to MINI, and LEGENDARY WIN
// in deep blue over the wolf's head with blue buzz saws flying.
export const why =
	"It played as a plain 243-ways slot: no hard hats, the jackpot ladder upside down with wrong values, a small wolf tangled in the amount. Now hats land in stacks and seven of them (6+ trigger) bring the win, the ladder is ULTRA $20,000 to MINI $40, and LEGENDARY WIN sits over the wolf's head with buzz saws flying.";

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
	// the game's reels: a borderless dark-green window, square corners
	spec.frame.panel = {
		...spec.frame.panel,
		style: "glass",
		radius: 0,
		fillAlpha: 0.45,
		fill: "#0c2414",
		edge: "#0c2414",
		edge2: "#2f6b3c",
	};
	// wider reels in the tall formats; the amount sits under the title inside the window,
	// which leaves the room under the reels to the jackpots
	spec.look.layout.portrait = { ...spec.look.layout.portrait, reels: 0.94, top: 0.36, amount: 0.61 };
	// the logo to the left of the wolf, the wolf inside the frame
	spec.place = {
		...(spec.place ?? {}),
		logo: { dx: 0, dy: 0, scale: 1, formats: { "9:16": { dx: -0.2 }, "4:5": { dx: -0.2 } } },
		header: { dx: 0, dy: 0, scale: 1, formats: { "9:16": { dx: -0.1 }, "4:5": { dx: -0.1 } } },
	};

	// hard hats are on the reels all the time; the wolf (wild) only on reels 2 to 4,
	// so it is placed, never random
	const pool = spec.symbols.pool.filter((p) => p.id !== "wild.png" && p.id !== "bonus.png");
	pool.push({ id: "bonus.png", weight: 0.7 });
	spec.symbols.pool = pool;

	spec.reels.spinTime = 1.3;
	spec.spins = [
		// a ways win of queens on the first three reels, two hats already showing
		spin({
			land: [
				{ type: "ways", symbol: "low-q.png", reels: 3, win: true },
				{ type: "cells", cells: [[3, 0], [4, 1]], symbol: "bonus.png", win: false },
			],
			amount: 2.4,
		}),
		// brick pigs on all five reels with the wolf substituting on reel 3
		spin({
			grid: [
				["high-pig-brick.png", "low-k.png", "high-tape.png"],
				["low-9.png", "high-pig-brick.png", "high-pig-brick.png"],
				["wild.png", "high-toolbox.png", "low-a.png"],
				["high-pig-brick.png", "low-j.png", "scatter.png"],
				["low-10.png", "high-pig-brick.png", "bonus.png"],
			],
			win: [[0, 0], [1, 1], [1, 2], [2, 0], [3, 0], [4, 1]],
			amount: 30,
		}),
		// the trigger: hats in stacks on reels 1 and 2 and one more, seven in all (6+ needed)
		spin({
			land: [
				{
					type: "cells",
					cells: [[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [1, 2], [4, 2]],
					symbol: "bonus.png",
					win: true,
				},
			],
			hold: 1.8,
		}),
	];

	// the total of the feature the hats start; the trailer's own figure ($1,268.29 = 634x at $2)
	spec.win = { ...spec.win, title: "LEGENDARY WIN", amount: 1268.29 };
	spec.look.title.fill = ["#4f8fe0", "#1f56b8", "#0f2c78"];

	// the wolf's head fills the screen behind the title
	spec.characters = [
		{
			id: "wolf.png",
			at: "win",
			side: "center",
			x: 0.5,
			y: 0.46,
			anchor: "center",
			height: 1.5,
			layer: "over-reels",
			flip: false,
			enter: "rise",
			exit: "none",
			until: null,
			formats: { "16:9": { x: 0.5, y: 0.5, height: 1.1 } },
		},
	];

	// blue buzz saws fly at the camera instead of coins
	for (const e of spec.effects) if (e.type === "toward") e.element = "special-diamond-buzz-saw.png";

	// the six jackpots, biggest first, at the game's $2 bet: two rows of three under
	// the reels (the game's ladder at the left edge has no room in a tall format)
	const rest = (hud ?? []).filter((e) => e.kind !== "jackpots");
	const row = (id, items) => ({
		kind: "jackpots",
		id,
		on: true,
		at: "below",
		dx: 0,
		dy: 0,
		scale: 1.5,
		// clear of the spin's WIN amount, which sits right under the reels in the tall formats
		formats: { "9:16": { dy: 0.05 }, "4:5": { dy: 0.04 } },
		items,
		layout: "row",
		art: null,
	});
	return [
		...rest,
		row("jackpots", [
			{ label: "ULTRA", value: 20000, color: "#2b5fd6" },
			{ label: "SUPER", value: 15000, color: "#d6322b" },
			{ label: "GRAND", value: 10000, color: "#d6322b" },
		]),
		row("jackpots-low", [
			{ label: "MAJOR", value: 2000, color: "#2b5fd6" },
			{ label: "MINOR", value: 200, color: "#2f9f4a" },
			{ label: "MINI", value: 40, color: "#8a2bd6" },
		]),
	];
}
