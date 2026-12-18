import type { FormatId } from "../types";

/**
 * The built slot draws one 1920×1920 master and shows a crop of it per
 * format; the layout follows the crop, so each format is composed, not cut
 * from another (Slot Lab, 2026-10-23).
 */
export const SLOT_FORMATS = {
	"9:16": { size: [1080, 1920], crop: [420, 0, 1500, 1920] },
	"4:5": { size: [1080, 1350], crop: [420, 285, 1500, 1635] },
	"1:1": { size: [1080, 1080], crop: [420, 420, 1500, 1500] },
	"16:9": { size: [1920, 1080], crop: [0, 420, 1920, 1500] },
} as const satisfies Record<
	string,
	{
		size: readonly [number, number];
		crop: readonly [number, number, number, number];
	}
>;
export type SlotFormat = keyof typeof SLOT_FORMATS;

/** The ad format whose canvas each slot format renders on (same size). */
export const SLOT_RENDER_FORMAT: Record<SlotFormat, FormatId> = {
	"9:16": "reels",
	"4:5": "portrait",
	"1:1": "square",
	"16:9": "youtube",
};

/**
 * Whose placements a format reads (characters, the win title, the plaque,
 * counters, the game's UI): its composition's, except Stories, which keeps
 * its own on top of 9:16's (owner, 2026-11-10: the win title moved on Reels
 * must not move on Stories). A format without its own entry falls back to
 * its composition's.
 */
export type SlotPlaceFormat = SlotFormat | "stories";

export function placeFormatOf(format: FormatId): SlotPlaceFormat {
	return format === "stories" ? "stories" : slotFormatOf(format);
}

/** The slot composition an ad format uses. */
export function slotFormatOf(format: FormatId): SlotFormat {
	switch (format) {
		case "portrait":
			return "4:5";
		case "square":
			return "1:1";
		case "youtube":
		case "landscape":
			return "16:9";
		default:
			return "9:16";
	}
}
