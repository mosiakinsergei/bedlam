// 5 Dazzling Hot (Amusnet). Judged against the game's facts, not its reference
// stills: the stills and both recordings are of the Bell Link edition (cash
// bells, GRAND/MAJOR/MINOR/MINI bar), which the facts and the package's eight
// symbols don't describe. The facts' game is the plain one: 5x3 fruit reels,
// 5 fixed lines, a star scatter, no wild, and the four Jackpot Cards levels
// (Clubs, Diamonds, Hearts, Spades).
export const why =
	"The slot was wider than a 9:16 picture with small fruits and four blank black jackpot plates; now the five reels fit with margins, the fruits fill their cells, the 7-7-7-7-7 line is boxed in gold, and the Jackpot Cards plates carry values in their suits' colours (the plain edition of the facts, not the Bell Link one of the reference).";

export function change(s, hud) {
	// the whole five-reel window inside the picture, with margins
	s.look.layout.portrait = { ...s.look.layout.portrait, reels: 0.82 };
	// 16:9: the slot was so tall that the logo sat on the panel and the WIN amount fell off the bottom
	s.look.layout.landscape = { ...s.look.layout.landscape, reels: 0.7, x: -0.05, y: 0.005 };
	// dark maroon strips with a thin gold-and-red border
	s.frame.panel = {
		...s.frame.panel,
		style: "gold",
		fill: "#3e0705",
		fillAlpha: 1,
		edge: "#f5b630",
		edge2: "#a21008",
		radius: 0.012,
		dividers: true,
	};
	// fruits fill their cells almost edge to edge
	s.symbols.fill = 1;
	// a line win is boxed in gold
	s.highlight = { ...s.highlight, style: "frame", color: "#f5b630", color2: "#fff2c0", dimOthers: 0.3 };

	// Jackpot Cards: four levels, lowest to highest, in the suits' colours
	const jackpots = {
		kind: "jackpots",
		id: "jackpots",
		on: true,
		at: "above",
		dx: 0,
		dy: 0,
		scale: 1,
		formats: {},
		layout: "row",
		art: null,
		items: [
			{ label: "CLUBS", value: 58.4, color: "#171717" },
			{ label: "DIAMONDS", value: 236.15, color: "#b3141c" },
			{ label: "HEARTS", value: 1874.6, color: "#b3141c" },
			{ label: "SPADES", value: 25310.25, color: "#171717" },
		],
	};
	return [...(hud ?? []).filter((e) => e.kind !== "jackpots"), jackpots];
}
