import { z } from "zod";
import type { FormatId } from "#/render/types";

/**
 * How large a market's disclaimer badges (and the AI label beside them)
 * show in each ad format: a multiple of the size the template picks. Set
 * per market on the Compliance page, for static ads and videos alike. The
 * list is the owner's formats (2026-10-23); a stored 1200x628 size still
 * reads but is no longer offered.
 */
export const BADGE_FORMATS: { id: FormatId; label: string }[] = [
	{ id: "stories", label: "Stories" },
	{ id: "reels", label: "Reels" },
	{ id: "portrait", label: "4:5" },
	{ id: "square", label: "Square" },
	{ id: "youtube", label: "YouTube" },
];

export const BADGE_SIZE = { min: 0.4, max: 1.6, step: 0.05, value: 1 };

const size = z.number().min(BADGE_SIZE.min).max(BADGE_SIZE.max);
export const badgeSizes = z
	.object({
		square: size,
		portrait: size,
		landscape: size,
		reels: size,
		stories: size,
		youtube: size,
	})
	.partial();
export type BadgeSizes = z.infer<typeof badgeSizes>;

export function parseBadgeSizes(raw: string | null | undefined): BadgeSizes {
	if (!raw) return {};
	try {
		const parsed = badgeSizes.safeParse(JSON.parse(raw));
		return parsed.success ? parsed.data : {};
	} catch {
		return {};
	}
}

/** The multiple one format uses, leaving out the default so specs stay as before. */
export const badgeScaleFor = (sizes: BadgeSizes, format: FormatId) => {
	const v = sizes[format];
	return v !== undefined && v !== BADGE_SIZE.value
		? { badgeScale: v }
		: undefined;
};
