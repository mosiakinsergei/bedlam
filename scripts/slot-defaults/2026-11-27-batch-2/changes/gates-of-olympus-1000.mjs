// Gates of Olympus 1000 (Pragmatic Play). The real game: a 6x5 pay-anywhere
// tumble board whose gems fill their cells, Zeus standing beside the reels,
// multiplier orbs whose values are added and multiply the tumble win, and a
// win screen with an icy rounded title on a pink-red slab.
export const why =
	"The symbols were drawn at about half their real size on an empty-looking board, Zeus was a small figure over the logo, and coins and a second Zeus covered the win title and amount; now the gems fill their cells, Zeus stands by the reels, the tumble adds up (18 + 100 + 30 at a 20 bet, times the 112x of the three orbs = 16,576) and the win screen is clear.";

const BET = 20;

export function change(s, hud, { catalog }) {
	s.symbols.fill = 0.86;
	// the orbs land only where the sequence puts them, so their sum is the one shown
	s.symbols.pool = s.symbols.pool.filter((p) => !p.id.startsWith("multiplier-"));
	s.timing.intro = 0.2;
	s.reels.spinTime = 0.85;

	// a bigger board in the tall formats
	s.look.layout.portrait = { ...s.look.layout.portrait, reels: 0.9, top: 0.25 };

	// one tumble sequence at a 20 bet; each amount is the running tumble win.
	// Each win pops 11 cells, so the last tumble has room for the three orbs:
	// the orb rules come first, a tumble's rules only fill the refilled cells.
	const [a, b, c] = s.spins;
	a.land = [{ type: "scatter", symbol: "low-green-gem.png", count: 11, win: true }];
	a.amount = 0.9 * BET; // 11 green gems
	b.land = [{ type: "scatter", symbol: "high-ring.png", count: 11, win: true }];
	b.amount = a.amount + 5 * BET; // + 11 rings
	c.land = [
		{ type: "scatter", symbol: "multiplier-100x.png", count: 1, win: false },
		{ type: "scatter", symbol: "multiplier-10x.png", count: 1, win: false },
		{ type: "scatter", symbol: "multiplier-2x.png", count: 1, win: false },
		{ type: "scatter", symbol: "high-chalice.png", count: 9, win: true },
	];
	c.amount = b.amount + 1.5 * BET; // + 8 or 9 chalices = 148
	c.multiply = true; // x (100 + 10 + 2)
	s.win = { ...s.win, title: "SENSATIONAL!", amount: c.amount * 112 };

	// Zeus stands by the reels for the whole video; nobody covers the win plate
	s.look.layout.headerCharacters = [];
	const zeus = catalog.animated?.some((x) => x.id === "characters/zeus-idle.gif")
		? "characters/zeus-idle.gif"
		: "zeus-idle.png";
	s.characters = [
		{
			id: zeus,
			at: "start",
			side: "right",
			x: 0.86,
			y: 0.27,
			anchor: "bottom",
			height: 0.62,
			layer: "over-reels",
			flip: false,
			enter: "rise",
			exit: "none",
			until: null,
			formats: {
				"4:5": { x: 0.88, y: 0.27, height: 0.5 },
				"1:1": { x: 0.9, y: 0.27, height: 0.45 },
				"16:9": { x: 0.91, y: 0.97, height: 0.66 },
			},
		},
	];
	// the logo makes room for him in the tall formats
	s.place = {
		...(s.place ?? {}),
		logo: {
			dx: 0,
			dy: 0,
			scale: 1,
			formats: { "9:16": { dx: -0.12, dy: 0, scale: 0.9 }, "4:5": { dx: -0.12, dy: 0, scale: 0.9 }, "1:1": { dx: -0.12, dy: 0, scale: 0.9 }, "16:9": { dx: -0.012, dy: -0.15, scale: 0.9 } },
		},
	};

	// the win title: rounded, icy blue, white edge, pink-to-red slab
	s.look.title = {
		...s.look.title,
		font: "lilita",
		outlines: [
			{ color: "#ffffff", width: 0.04 },
			{ color: "#ff5fa8", width: 0.08 },
		],
		extrude: { ...s.look.title.extrude, color: "#c2183c" },
		arc: 0.2,
	};
	// coins fly at the edges, under the title and the amount
	s.effects = s.effects.map((e) =>
		e.type === "toward" ? { ...e, layer: "over", origin: "screen", count: 90 } : e,
	);
	return hud;
}
