import type { TextStyleLike } from "../features/automation/text-style-css";
import type { StyleRole } from "./types";

/**
 * House text styles, used for every role a brand kit doesn't style yet: the
 * display font in capitals, gold on the first words and silver on the rest,
 * and small light-grey disclaimer text. Read off Betinia's bonus layout
 * (owner, 2026-10-15): gold runs from pale yellow to deep orange with a thin
 * light rim and a warm glow; silver from white to blue-grey with a light rim
 * and a soft white glow. Sizes are pixels on a 1080 px canvas. `font` is the
 * brand's uploaded display font, or null for the bundled fallback.
 */
const GOLD = ["#FFF0B0", "#FFD54F", "#FFB22B", "#FF8A00"];
const SILVER = ["#FFFFFF", "#F1F4F8", "#C6CEDB", "#8E9AAE"];
const GOLD_LOOK = {
	gradient: GOLD,
	strokeColor: "#FFF3C4",
	strokeWidth: 1.5,
	glowColor: "#FFA200CC",
	glowBlur: 22,
};
const SILVER_LOOK = {
	color: "#FFFFFF",
	gradient: SILVER,
	strokeColor: "#F4F7FC",
	strokeWidth: 1.5,
	glowColor: "#FFFFFF59",
	glowBlur: 12,
};

const display = (font: string | null) => ({
	fontFileId: font,
	fontWeight: 800,
	color: "#F7D774",
	letterCase: "upper" as const,
	letterSpacing: 0,
	lineHeight: 0.95,
	strokeColor: null,
	strokeWidth: 0,
	glowColor: "#00000099",
	glowBlur: 14,
});

export function houseStyles(
	font: string | null,
): Record<StyleRole, TextStyleLike & { name: string }> {
	return {
		headline: {
			...display(font),
			name: "Headline gold",
			fontSize: 118,
			...GOLD_LOOK,
		},
		subline: {
			...display(font),
			name: "Headline silver",
			fontSize: 118,
			...SILVER_LOOK,
		},
		offer: { ...display(font), name: "Offer", fontSize: 170, ...GOLD_LOOK },
		win_counter: {
			...display(font),
			name: "Win counter",
			fontSize: 150,
			gradient: GOLD,
			strokeColor: "#5A2E00",
			strokeWidth: 3,
			glowColor: "#000000B3",
			glowBlur: 18,
		},
		cta: {
			...display(font),
			name: "Call to action",
			fontSize: 64,
			color: "#FFFFFF",
			gradient: null,
		},
		disclaimer: {
			name: "Disclaimer",
			fontFileId: null,
			fontWeight: 400,
			fontSize: 20,
			color: "#FFFFFFB3",
			gradient: null,
			letterCase: "none",
			letterSpacing: 0,
			lineHeight: 1.3,
			strokeColor: null,
			strokeWidth: 0,
			glowColor: null,
			glowBlur: 0,
		},
	};
}
