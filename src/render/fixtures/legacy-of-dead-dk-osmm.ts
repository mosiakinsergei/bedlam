import type { FormatId, Rect, RenderFormat, RenderProps } from "../types";
import { betiniaStyles } from "./betinia-styles";

/**
 * Test pack: Legacy of Dead for Betinia, Denmark, OSMM, built from the
 * approved manifest and the production zones. File names are relative to
 * `base`, a folder served over HTTP (see scripts/render-test.mjs). OSMM
 * makes Reels and Stories only since 2026-10-23 (docs/safe-zones.md); the
 * square, 4:5 and 1200x628 entries keep the zones OSMM had before, as the
 * legacy formats old renders were made with.
 */
const ZONES: Record<FormatId, Omit<RenderFormat, "id">> = {
	square: {
		width: 1080,
		height: 1080,
		safe: [[135, 0, 810, 945]],
		disclaimer: [0, 945, 1080, 135],
		offer: null,
	},
	portrait: {
		width: 1080,
		height: 1350,
		safe: [[33, 135, 1014, 1080]],
		disclaimer: [0, 1215, 1080, 135],
		offer: null,
	},
	landscape: {
		width: 1200,
		height: 628,
		safe: [
			[24, 115, 1152, 366],
			[310, 24, 580, 91],
		],
		disclaimer: [552, 453, 590, 132],
		offer: null,
	},
	reels: {
		width: 1080,
		height: 1920,
		safe: [
			[60, 222, 960, 806],
			[170, 1028, 740, 507],
		],
		disclaimer: [170, 1535, 740, 135],
		offer: null,
		cover: [0, 285, 1080, 1350],
	},
	stories: {
		width: 1080,
		height: 1920,
		safe: [[65, 145, 950, 1725]],
		disclaimer: null,
		offer: null,
		brandLogo: false,
	},
	// PGM's YouTube zones (0045), for trying the 16:9 layout with this pack.
	youtube: {
		width: 1920,
		height: 1080,
		safe: [
			[644, 0, 1073, 133],
			[644, 133, 1276, 50],
			[0, 183, 1920, 675],
		],
		disclaimer: [705, 858, 871, 222],
		offer: null,
	},
};

/** Desktop recording: the reels and game logo, without the balance bar. */
const CROP: Rect = [300, 30, 1320, 835];

export function legacyOfDeadDkOsmm(
	base: string,
): Record<FormatId, RenderProps> {
	const url = (name: string) => `${base}/${encodeURIComponent(name)}`;
	const props = (id: FormatId): RenderProps => ({
		format: { id, ...ZONES[id] },
		channel: "osmm",
		brand: {
			name: "Betinia",
			logo: { url: url("betinia-logo.svg"), width: 424, height: 160 },
			fonts: [{ id: "bebas", url: url("bebas.ttf") }],
			styles: betiniaStyles("bebas"),
		},
		game: {
			name: "Legacy of Dead",
			logo:
				id === "landscape"
					? {
							url: url("legacyofdead_Logo.png"),
							width: 2681,
							height: 752,
							trim: [166, 109, 2372, 469],
						}
					: {
							url: url("legacyofdead_logo_stacked.png"),
							width: 2681,
							height: 2681,
							trim: [198, 961, 2335, 924],
						},
			background: {
				url: url("legacyofdead_Background.png"),
				width: 4000,
				height: 3800,
			},
			packHero: {
				url: url("legacyofdead_Scatter_altar.png"),
				width: 1582,
				height: 2051,
				trim: [90, 134, 1434, 1745],
			},
		},
		hook: {
			image: {
				url: url("legacyofdead_HP3_Anubis.png"),
				width: 1240,
				height: 1216,
			},
			clip: null,
		},
		footage: {
			url: url("LoD_US_BW_desktop.mp4"),
			width: 1920,
			height: 1080,
			crop: CROP,
			// The last three reels landing, then the win (manifest events).
			start: 3.9,
			end: 8.8,
			playbackRate: 1,
			win: { start: 6.167, amount: 1000 },
		},
		copy: {
			headline: ["Opdag", "spillet du har overset"],
			packshot: ["Spil", "Legacy of Dead"],
		},
		disclaimer: {
			text: "18+. Spil ansvarligt. Stopspillet.dk. Udeluk dig via ROFUS.",
			badge: { url: url("badge-dk.png"), width: 4096, height: 4096 },
		},
		locale: { thousandsSeparator: ".", decimalSeparator: "," },
	});
	return {
		square: props("square"),
		portrait: props("portrait"),
		landscape: props("landscape"),
		reels: props("reels"),
		stories: props("stories"),
		youtube: props("youtube"),
	};
}
