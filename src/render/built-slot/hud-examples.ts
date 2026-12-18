/**
 * Worked examples of games' UI lists (./hud), from their facts and the real
 * games: the tests check them against the schema, and the run that writes
 * every game's list shows them to the model as the shape to follow. Each is
 * that game's own; none is a template for the others.
 */
export const HUD_EXAMPLES: Record<string, { why: string; hud: unknown[] }> = {
	"wolf-fury-fire-blitz": {
		why: "Facts: hold-and-win fruit slot; the jackpot ladder sits either side of the logo above the reels (MINI, MINOR, MAJOR, GRAND).",
		hud: [
			{
				id: "jackpots",
				kind: "jackpots",
				at: "above",
				layout: "row",
				items: [
					{ label: "MINI", value: 10, color: "#2f8f3a" },
					{ label: "MINOR", value: 25, color: "#2b5fd6" },
					{ label: "MAJOR", value: 100, color: "#8a2bd6" },
					{ label: "GRAND", value: 1000, color: "#d6322b" },
				],
			},
		],
	},
	"gonzos-quest": {
		why: "Facts: Avalanche on a 5x3, 20-line grid; the multiplier ladder x1 x2 x3 x5 top right lights up with each cascade.",
		hud: [
			{
				id: "multiplier",
				kind: "multiplier",
				at: "top-right",
				steps: [1, 2, 3, 5],
				advance: "cascade",
			},
		],
	},
	"ding-dong-death": {
		why: "Facts: 729 ways that grow with xSplit; every 3rd avalanche fills the Death Meter column of five character discs.",
		hud: [
			{
				id: "ways",
				kind: "ways",
				at: "below",
				value: 729,
				label: "WAYS",
				grows: false,
			},
			{
				id: "death-meter",
				kind: "meter",
				at: "left",
				label: "DEATH METER",
				segments: 5,
				start: 0,
				advance: "cascade",
				icons: [],
			},
		],
	},
	"wrappin-gold": {
		why: "Facts: three feature pots above the reels collect red, green and purple gems; win screens sit in a tomb gateway.",
		hud: [
			{
				id: "pots",
				kind: "pots",
				at: "above",
				advance: "spin",
				items: [
					{ label: "BONUS SPINS", color: "#d6322b" },
					{ label: "COLLECT & WIN", color: "#2f9f4a" },
					{ label: "INSTANT BONUS", color: "#8a2bd6" },
				],
			},
		],
	},
	"5-lions-megaways": {
		why: "Megaways: the ways counter changes with every spin's reel heights.",
		hud: [
			{
				id: "ways",
				kind: "ways",
				at: "above",
				value: 117649,
				label: "WAYS",
				grows: true,
			},
		],
	},
};
