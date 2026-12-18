import { z } from "zod";
import { idSchema, revisionSchema } from "#/features/admin/schemas";
import {
	CHANNELS,
	type Channel,
	formatsFor,
	type ZoneChannel,
} from "#/features/automation/formats";
import {
	copyLines,
	OFFER_LAYOUTS,
	offerText,
	staticSettings,
} from "#/features/campaigns/static";
import { COPY_INS, COPY_OUTS } from "#/render/copy-timing";
import { PANEL } from "#/render/static";
import type { FormatId } from "#/render/types";

/**
 * The Resizer (DEVELOPMENT_PLAN.md phase 8): a finished design made into
 * every valid size for every brand, market and channel a person adds.
 * Shared by the server and the pages.
 */

/** When the copy comes in and goes out of a video (seconds), and how. */
export const copyTiming = z.strictObject({
	in: z.number().min(0).max(36_000),
	out: z.number().min(0).max(36_000).nullable(),
	inAnim: z.enum(COPY_INS),
	outAnim: z.enum(COPY_OUTS),
});

const place = z.strictObject({
	x: z.number().min(-0.9).max(0.9),
	y: z.number().min(-0.9).max(0.9),
	size: z.number().min(0.3).max(2.5),
});

/**
 * One piece of text in a video (owner, 2026-10-28: "scene 1 has one copy,
 * scene 2 another, the final scene the PSMM offer"): its look, when it is
 * on screen and how it comes and goes, and its place in each format. Shared
 * by the channel's exports; each export types its own words into it.
 */
export const textBlock = z.strictObject({
	id: z.string().min(1).max(40),
	/** Two lines in the copy styles, or the PSMM welcome offer. */
	style: z.enum(["copy", "offer"]),
	in: z.number().min(0).max(36_000),
	out: z.number().min(0).max(36_000).nullable(),
	inAnim: z.enum(COPY_INS),
	outAnim: z.enum(COPY_OUTS),
	/** Moves and sizes from the template's copy box, per format. */
	place: z
		.strictObject({
			reels: place.optional(),
			stories: place.optional(),
			portrait: place.optional(),
			square: place.optional(),
			youtube: place.optional(),
		})
		.optional(),
});
export type TextBlock = z.infer<typeof textBlock>;

/**
 * One channel's layout, shared by its exports: the static editor's places
 * and sizes, and for a video its text blocks.
 */
export const resizeLayout = staticSettings.extend({
	/** Before text blocks: the one copy's timing (read as one block). */
	copyTiming: copyTiming.optional(),
	textBlocks: z.array(textBlock).max(20).optional(),
	/**
	 * YouTube's branded side panel (owner, 2026-11-10): which side it is on
	 * and its share of the width. Its colour is the brand's. Absent: on the
	 * left at the usual width.
	 */
	panel: z
		.strictObject({
			side: z.enum(["left", "right"]).optional(),
			width: z.number().min(PANEL.min).max(PANEL.max).optional(),
		})
		.optional(),
	/**
	 * Formats whose painted-out video carries the sharp upload over its
	 * middle, blended at the edges. Off: the model's video as it is.
	 */
	keepOriginal: z
		.strictObject({
			portrait: z.boolean().optional(),
			square: z.boolean().optional(),
			youtube: z.boolean().optional(),
		})
		.optional(),
	/**
	 * A video's format painted out by a video model (a resize_video_jobs id),
	 * drawn under the untouched upload. Absent: the upload, cropped.
	 */
	formatVideo: z
		.strictObject({
			portrait: idSchema.optional(),
			square: idSchema.optional(),
			youtube: idSchema.optional(),
		})
		.optional(),
});
export type ResizeLayout = z.infer<typeof resizeLayout>;

/** One layout per channel. */
export const resizeLayouts = z.strictObject({
	osmm: resizeLayout.optional(),
	psmm: resizeLayout.optional(),
});
export type ResizeLayouts = z.infer<typeof resizeLayouts>;

export function parseResizeLayouts(raw: string | null): ResizeLayouts {
	if (!raw) return {};
	try {
		const parsed = resizeLayouts.safeParse(JSON.parse(raw));
		return parsed.success ? parsed.data : {};
	} catch {
		return {};
	}
}

export const layoutOf = (
	layouts: ResizeLayouts,
	channel: Channel,
): ResizeLayout => layouts[channel] ?? {};

/**
 * What one export says on its ads, typed by the person: two lines, or the
 * PSMM welcome offer (where the market allows one) in one of the brand's
 * offer layouts.
 */
const blockWords = z.object({
	lines: copyLines.nullable().default(null),
	offer: offerText.nullable().default(null),
	offerLayout: z.enum(OFFER_LAYOUTS).optional(),
});
export type BlockWords = z.infer<typeof blockWords>;

export const exportCopy = z.object({
	lines: copyLines.nullable().default(null),
	offer: offerText.nullable().default(null),
	offerLayout: z.enum(OFFER_LAYOUTS).optional(),
	/**
	 * A PSMM still's look: two lines or the welcome offer. Absent: the offer
	 * where the market's rules allow it. The person may pick the offer where
	 * they don't; the editor warns (owner, 2026-10-28).
	 */
	style: z.enum(["copy", "offer"]).optional(),
	/** A video's words per text block (by block id). */
	blocks: z.record(z.string().min(1).max(40), blockWords).optional(),
});
export type ExportCopy = z.infer<typeof exportCopy>;

export function parseExportCopy(raw: string | null): ExportCopy {
	const empty: ExportCopy = { lines: null, offer: null };
	if (!raw) return empty;
	try {
		const parsed = exportCopy.safeParse(JSON.parse(raw));
		return parsed.success ? parsed.data : empty;
	} catch {
		return empty;
	}
}

// Server function inputs -------------------------------------------------------

export const resizeRef = z.object({ id: idSchema });

export const resizeGameInput = z.object({
	id: idSchema,
	gameId: idSchema.nullable(),
	gameLogoId: idSchema.nullable(),
	showGameLogo: z.boolean(),
});

export const resizeLayoutSave = z.object({
	id: idSchema,
	revision: revisionSchema,
	channel: z.enum(CHANNELS),
	layout: resizeLayout,
});

export const resizeRename = z.object({
	id: idSchema,
	name: z.string().trim().min(1).max(120),
});

/**
 * YouTube (PGM) in the Resizer (owner, 2026-11-03): the 1920x1080 in-stream
 * size rides on an OSMM export, whose rules it follows (copy, no offer); its
 * disclaimer is PGM's own, else OSMM's. An export makes these formats.
 */
export const RESIZE_FORMATS = {
	osmm: [...formatsFor("osmm"), "youtube"],
	psmm: formatsFor("psmm"),
} as const satisfies Record<Channel, readonly FormatId[]>;

/**
 * The side panel a format of the Resizer is laid out with: YouTube always
 * has one (the 9:16 upload can't fill 16:9, and painting it out that far
 * failed), nothing else does.
 */
export function panelFor(
	layout: Pick<ResizeLayout, "panel">,
	format: FormatId,
): { side: "left" | "right"; width: number } | null {
	return format === "youtube"
		? {
				side: layout.panel?.side ?? "left",
				width: layout.panel?.width ?? PANEL.value,
			}
		: null;
}

/** The channel whose zones, disclaimer and label a format of an export takes. */
export const zoneChannelOf = (
	channel: Channel,
	format: FormatId,
): ZoneChannel => (format === "youtube" ? "pgm" : channel);

/**
 * The formats an export makes: the ones it names, in the channel's order,
 * else the channel's usual set (YouTube only when asked for).
 */
export function exportFormats(
	channel: Channel,
	raw: string | null,
): FormatId[] {
	const usual = formatsFor(channel);
	if (!raw) return usual;
	try {
		const named: unknown = JSON.parse(raw);
		if (!Array.isArray(named)) return usual;
		const picked = (RESIZE_FORMATS[channel] as readonly FormatId[]).filter(
			(f) => named.includes(f),
		);
		return picked.length ? picked : usual;
	} catch {
		return usual;
	}
}

/** "OSMM", "PSMM", "OSMM + YouTube" or "YouTube": what an export makes. */
export function exportChannelLabel(channel: Channel, formats: FormatId[]) {
	if (!formats.includes("youtube")) return channel.toUpperCase();
	return formats.length === 1
		? "YouTube"
		: `${channel.toUpperCase()} + YouTube`;
}

/** The ticks in Add brand and markets: OSMM, PSMM and YouTube (PGM). */
export const ADD_CHANNELS = [...CHANNELS, "pgm"] as const;
export type AddChannel = (typeof ADD_CHANNELS)[number];

/** Adds brand + market pairs, each in the channels picked. */
export const exportsAdd = z.object({
	id: idSchema,
	brandId: idSchema,
	marketIds: z.array(idSchema).min(1).max(40),
	channels: z.array(z.enum(ADD_CHANNELS)).min(1).max(3),
});

/** The formats an export makes (at least one of its channel's). */
export const exportFormatsSave = z.object({
	id: idSchema,
	formats: z
		.array(z.enum(["reels", "stories", "portrait", "square", "youtube"]))
		.min(1)
		.max(5),
});
export type ExportFormatId = z.infer<
	typeof exportFormatsSave
>["formats"][number];

export const exportRef = z.object({ id: idSchema });

export const exportCopySave = z.object({
	id: idSchema,
	copy: exportCopy,
});

/** Same shape as a campaign's, so the disclaimer picker serves both. */
export const exportDisclaimer = z.object({
	id: idSchema,
	variant: z.string().trim().min(1).max(60),
	aiLabel: z.boolean(),
});

/** Paints a video out for one format with the models picked. */
export const resizeVideoExpand = z.object({
	id: idSchema,
	format: z.enum(["portrait", "square", "youtube"]),
	models: z.array(z.string().min(1).max(100)).min(1).max(4),
});

export const resizeExpand = z.object({
	id: idSchema,
	channel: z.enum(CHANNELS),
	format: z.enum(["square", "portrait", "reels", "stories", "youtube"]),
});

export const resizeRenderInput = z.object({
	id: idSchema,
	/** The exports to make files for; every export when absent. */
	exportIds: z.array(idSchema).min(1).max(200).optional(),
	fileType: z.enum(["png", "jpeg"]),
});

/** The name a resize starts with: its file's, without the extension. */
export function nameFromFile(filename: string) {
	const base = filename
		.replace(/\.[a-z0-9]{2,5}$/i, "")
		.replace(/[_]+/g, " ")
		.trim();
	return (base || "Untitled resize").slice(0, 120);
}

/** Starting a video upload: the browser reads its size and length first. */
export const resizeUploadStart = z.object({
	filename: z.string().trim().min(1).max(255),
	byteSize: z.number().int().positive(),
	gameId: idSchema.nullable().default(null),
	width: z.number().int().min(16).max(8192),
	height: z.number().int().min(16).max(8192),
	durationMs: z
		.number()
		.int()
		.min(100)
		.max(10 * 60 * 1000),
});
