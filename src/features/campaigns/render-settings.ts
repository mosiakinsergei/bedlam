import { z } from "zod";
import { idSchema, revisionSchema } from "#/features/admin/schemas";
import { ZONE_CHANNELS } from "#/features/automation/formats";
import {
	CASE_CHOICES,
	COPY_ROLES,
	type FormatId,
	LOOK_LIMITS,
	type RenderTweaks,
	TEXT_ALIGNS,
	type TextLayer,
	TWEAK_KEYS,
	TWEAKS,
} from "#/render/types";
import { actsAssembly } from "./acts";
import { gameplayMoment } from "./script";
import { OFFER_LAYOUTS, offerText } from "./static";

/** Formats that can carry their own adjustments, in render order. */
export const SETTING_FORMATS: FormatId[] = [
	"square",
	"portrait",
	"landscape",
	"reels",
	"stories",
	"youtube",
];

const tweaks = z
	.strictObject({
		...(Object.fromEntries(
			TWEAK_KEYS.map((key) => [
				key,
				z.number().min(TWEAKS[key].min).max(TWEAKS[key].max).optional(),
			]),
		) as Record<keyof RenderTweaks, z.ZodOptional<z.ZodNumber>>),
		/**
		 * Before 2026-10-15 the logo shadow was a multiplier (0-2) of the
		 * default opacity; it carries over as that opacity.
		 */
		logoShadow: z.number().min(0).max(2).optional(),
	})
	.transform(({ logoShadow, ...t }) =>
		logoShadow !== undefined && t.logoShadowOpacity === undefined
			? {
					...t,
					logoShadowOpacity: Math.min(
						1,
						logoShadow * TWEAKS.logoShadowOpacity.value,
					),
				}
			: t,
	);

const line = z.string().trim().max(80);
const twoLines = z.tuple([line, line]);

const limited = (l: { min: number; max: number }) =>
	z.number().min(l.min).max(l.max);

/** One copy line's typography: any brand style, its size, tracking and case. */
const lineLook = z.strictObject({
	role: z.enum(COPY_ROLES).optional(),
	size: limited(LOOK_LIMITS.size).optional(),
	tracking: limited(LOOK_LIMITS.tracking).optional(),
	letterCase: z.enum(CASE_CHOICES).optional(),
});
const copyLook = z.strictObject({
	lines: z.tuple([lineLook, lineLook]).optional(),
	align: z.enum(TEXT_ALIGNS).optional(),
	lineGap: limited(LOOK_LIMITS.lineGap).optional(),
});

/** Where an added text sits in one format. */
const textPlace = z.strictObject({
	x: z.number().min(-0.5).max(1.5),
	y: z.number().min(-0.5).max(1.5),
	size: limited(LOOK_LIMITS.size),
	rotate: limited(LOOK_LIMITS.rotate),
});
export type TextPlace = z.infer<typeof textPlace>;

/** How many texts a person may add to a video, and how long each may be. */
export const MAX_TEXTS = 8;
export const MAX_TEXT_LENGTH = 200;
export const MAX_TEXT_LINES = 4;

/**
 * A text a person added: any of the brand's styles, shown in the sections
 * ticked, with a place per format (set on that format's preview).
 */
const addedText = z.strictObject({
	id: z.string().regex(/^[a-z0-9]{4,24}$/),
	text: z
		.string()
		.max(MAX_TEXT_LENGTH)
		.refine((t) => t.split("\n").length <= MAX_TEXT_LINES),
	role: z.enum(COPY_ROLES),
	tracking: limited(LOOK_LIMITS.tracking).optional(),
	lineGap: limited(LOOK_LIMITS.lineGap).optional(),
	align: z.enum(TEXT_ALIGNS).optional(),
	letterCase: z.enum(CASE_CHOICES).optional(),
	shade: z.number().min(0).max(1).optional(),
	show: z.strictObject({
		hook: z.boolean(),
		slot: z.boolean(),
		closing: z.boolean(),
	}),
	place: z.strictObject({
		square: textPlace.optional(),
		portrait: textPlace.optional(),
		landscape: textPlace.optional(),
		reels: textPlace.optional(),
		stories: textPlace.optional(),
		youtube: textPlace.optional(),
	}),
});
export type AddedText = z.infer<typeof addedText>;

/**
 * Adjustments for every format, then any format's own on top, and on-screen
 * copy edited on the campaign page in place of the script's.
 */
export const renderSettings = z.strictObject({
	copy: z
		.strictObject({
			headline: twoLines.optional(),
			packshot: twoLines.optional(),
		})
		.optional(),
	/** PSMM: the packshot's welcome offer, in place of the static one. */
	offer: offerText.optional(),
	offerLayout: z.enum(OFFER_LAYOUTS).optional(),
	/**
	 * The gameplay moment a person picked in the Video section; null when
	 * they set it back to automatic. Without one the video uses an older
	 * script's, else the best spin (resolveGameplay).
	 */
	gameplay: gameplayMoment.nullable().optional(),
	/** false: no game logo on the closing shot, in every format. */
	showGameLogo: z.boolean().optional(),
	/** The copy's typography as a person set it; one for every format. */
	copyLook: z
		.strictObject({
			headline: copyLook.optional(),
			packshot: copyLook.optional(),
		})
		.optional(),
	/** Texts a person added, beside the copy or the offer. */
	texts: z.array(addedText).max(MAX_TEXTS).optional(),
	/** A video in acts: how its acts are put together (live casino games). */
	acts: actsAssembly.optional(),
	all: tweaks.optional(),
	square: tweaks.optional(),
	portrait: tweaks.optional(),
	landscape: tweaks.optional(),
	reels: tweaks.optional(),
	stories: tweaks.optional(),
	youtube: tweaks.optional(),
});
export type RenderSettings = z.infer<typeof renderSettings>;

/** Stored settings, or none when missing or no longer valid. */
export function parseRenderSettings(raw: string | null): RenderSettings {
	if (!raw) return {};
	try {
		const parsed = renderSettings.safeParse(JSON.parse(raw));
		return parsed.success ? parsed.data : {};
	} catch {
		return {};
	}
}

/** The tweaks one format renders with: its own over the shared ones. */
export function tweaksFor(
	settings: RenderSettings,
	format: FormatId,
): Partial<RenderTweaks> {
	return { ...settings.all, ...settings[format] };
}

/** Where a new text starts, and where one sits in a format never placed. */
export const DEFAULT_TEXT_PLACE: TextPlace = {
	x: 0.5,
	y: 0.5,
	size: 1,
	rotate: 0,
};

/**
 * Where an added text sits in `format`: its own place there, else its place
 * in the format it was first set on (the same shares of the frame), else
 * the middle.
 */
export function textPlaceIn(text: AddedText, format: FormatId): TextPlace {
	return (
		text.place[format] ??
		SETTING_FORMATS.map((f) => text.place[f]).find(Boolean) ??
		DEFAULT_TEXT_PLACE
	);
}

/** The added texts as one format renders them. */
export function textsFor(
	settings: RenderSettings,
	format: FormatId,
): TextLayer[] {
	return (settings.texts ?? []).map(({ place: _place, ...text }) => ({
		...text,
		...textPlaceIn({ ...text, place: _place }, format),
	}));
}

/** Every word a person typed into added texts, for the copy checks. */
export function textWords(settings: RenderSettings): string[] {
	return (settings.texts ?? [])
		.flatMap((t) => t.text.split("\n"))
		.map((l) => l.trim())
		.filter(Boolean);
}

/**
 * "Render videos": exactly what the working area shows (owner, 2026-10-23).
 * The version (OSMM, PSMM or PGM), the formats ticked, the placement and copy as
 * they stand (saved or not) and, for PSMM, the welcome offer as typed. The
 * server saves them with the campaign's revision, then renders from them.
 */
export const renderRequest = z.object({
	id: idSchema,
	revision: revisionSchema,
	/** OSMM, PSMM or (for a campaign that has it) YouTube PGM. */
	channel: z.enum(ZONE_CHANNELS),
	formats: z
		.array(z.enum(SETTING_FORMATS as [FormatId, ...FormatId[]]))
		.min(1)
		.max(SETTING_FORMATS.length),
	settings: renderSettings,
	offer: z
		.object({ text: offerText, layout: z.enum(OFFER_LAYOUTS) })
		.nullable(),
});
export type RenderRequest = z.infer<typeof renderRequest>;
