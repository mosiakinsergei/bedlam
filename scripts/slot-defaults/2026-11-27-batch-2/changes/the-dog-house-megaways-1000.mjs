// The Dog House Megaways 1000 (Pragmatic Play): 6 Megaways reels of 2 to 7
// rows, dog-house wilds with multipliers that add up. Written against
// gameplay/reference reels, win and the SENSATIONAL! still (2026-11-27).
export const why =
	"The big win landed on seven rows per reel, where every symbol was a speck, no dog-house wild ever took part, and the Megaways plate sat under the reels on top of the win amount; now the reels land 2 to 4 rows high with tall dog tiles as in the game, two dog-house wilds join the six-reel Rottweiler win, and the plate sits clear under the win amount.";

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
	// the reference stills: 2 to 4 rows a reel, the framed dog tiles as tall as their cell
	spec.grid.reelRows = [3, 4, 2, 3, 4, 2];
	spec.grid.align = "stretch";
	spec.symbols.stretch = true;
	spec.symbols.fill = 0.98;
	// a little of the house's posts at the sides of the window
	spec.frame.scale = 1;

	spec.spins = [
		// 3·4·2·3·4·2 = 576 ways: aces on the first four reels
		spin({
			reelRows: [3, 4, 2, 3, 4, 2],
			land: [{ type: "ways", symbol: "low-a.png", reels: 4, win: true }],
			amount: 6.4,
		}),
		// 2·3·3·2·3·2 = 216 ways: Rottweilers on all six reels with two dog-house wilds (reels 2 and 3)
		spin({
			reelRows: [2, 3, 3, 2, 3, 2],
			land: [
				{ type: "ways", symbol: "high-rottweiler.png", reels: 6, win: true },
				{
					type: "cells",
					cells: [
						[1, 0],
						[2, 1],
					],
					symbol: "wild.png",
					win: true,
				},
			],
			hold: 2.2,
		}),
	];
	// the Rottweiler stands in the yard under the house, clear of the bone plaque
	spec.characters = (spec.characters ?? []).map((c) => ({
		...c,
		x: 0.76,
		y: 1.0,
		anchor: "bottom",
		height: 0.8,
		layer: "over-reels",
		formats: { "16:9": { x: 0.9, y: 1.02, height: 0.6 } },
	}));
	// the MEGAWAYS plate: the dogs and the logo fill the top in tall formats, so it sits under the reels, below the win amount
	return (hud ?? []).map((e) =>
		e.kind === "ways"
			? { ...e, at: "top-right", dx: 0, dy: 0, scale: 1, formats: { "16:9": { dx: 0.17, dy: 0.025, scale: 0.75 }, "9:16": { dy: 0.05 }, "4:5": { dy: 0.045 }, "1:1": { dy: 0.045 } } }
			: e,
	);
}
