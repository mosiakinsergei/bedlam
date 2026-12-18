import { z } from "zod";
import { idSchema, revisionSchema } from "#/features/admin/schemas";
import { BRAND_FILE_KINDS } from "./brand-files";
import { CHANNELS, ZONE_CHANNELS, zonesSchema } from "./formats";

export const TEXT_ROLES = [
	"headline",
	"subline",
	"offer",
	"win_counter",
	"cta",
	"disclaimer",
] as const;
export type TextRole = (typeof TEXT_ROLES)[number];
export const TEXT_ROLE_LABELS: Record<TextRole, string> = {
	headline: "Headline",
	subline: "Subline",
	offer: "Offer",
	win_counter: "Win counter",
	cta: "Call to action",
	disclaimer: "Disclaimer",
};

export const LETTER_CASES = ["none", "upper", "lower", "title"] as const;
export type LetterCase = (typeof LETTER_CASES)[number];

const hex = z
	.string()
	.trim()
	.regex(/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/, "Use a hex colour like #FFD400")
	.transform((v) => v.toUpperCase());
const optionalHex = z
	.union([hex, z.literal(""), z.null()])
	.transform((v) => v || null);

export const textStyleInput = z.object({
	brandId: idSchema,
	role: z.enum(TEXT_ROLES),
	name: z.string().trim().min(1, "Required").max(80),
	fontFileId: idSchema.nullable(),
	fontWeight: z.number().int().min(100).max(900),
	fontSize: z.number().int().min(8).max(400),
	color: hex,
	gradient: z.array(hex).min(2).max(4).nullable(),
	letterCase: z.enum(LETTER_CASES),
	letterSpacing: z.number().min(-0.2).max(1),
	lineHeight: z.number().min(0.6).max(3),
	strokeColor: optionalHex,
	strokeWidth: z.number().min(0).max(40),
	glowColor: optionalHex,
	glowBlur: z.number().min(0).max(200),
	shadowColor: optionalHex,
	shadowY: z.number().min(-100).max(100),
	shadowBlur: z.number().min(0).max(200),
});
export type TextStyleInput = z.infer<typeof textStyleInput>;
export const textStyleUpdate = textStyleInput.extend({
	id: idSchema,
	revision: revisionSchema,
});

export const brandFileUpdate = z.object({
	id: idSchema,
	revision: revisionSchema,
	label: z.string().trim().min(1).max(200),
});

export const brandFileKind = z.enum(BRAND_FILE_KINDS);

export const disclaimerInput = z.object({
	marketId: idSchema,
	/** PGM included: a market's YouTube texts, else it uses OSMM's. */
	channel: z.enum(ZONE_CHANNELS),
	variant: z
		.string()
		.trim()
		.toLowerCase()
		.regex(/^[a-z0-9-]{1,40}$/, "Use letters, numbers and dashes")
		.default("default"),
	body: z.string().trim().min(1, "Required").max(2000),
	badgeFileId: idSchema.nullable(),
	/** The AI label image shown when a campaign switches the label on. */
	aiLabelFileId: idSchema.nullable().default(null),
});
export const disclaimerUpdate = z.object({
	id: idSchema,
	revision: revisionSchema,
	body: z.string().trim().min(1, "Required").max(2000),
	badgeFileId: idSchema.nullable(),
	aiLabelFileId: idSchema.nullable().default(null),
});
export const disclaimerRef = z.object({
	id: idSchema,
	revision: revisionSchema,
});

export const marketLocaleInput = z.object({
	marketId: idSchema,
	language: z
		.string()
		.trim()
		.toLowerCase()
		.regex(/^[a-z]{2,3}(-[a-z0-9]{2,8})?$/, "Use a language code like da"),
	currency: z
		.string()
		.trim()
		.toUpperCase()
		.regex(/^[A-Z]{3}$/, "Use a currency code like DKK"),
	amountPattern: z
		.string()
		.trim()
		.max(40)
		.refine((v) => v.includes("{amount}"), "Include {amount}"),
	thousandsSeparator: z.string().max(2),
	decimalSeparator: z.string().min(1).max(2),
	revision: revisionSchema.nullable(),
});

export const adFormatUpdate = z.object({
	id: idSchema,
	revision: revisionSchema,
	zones: zonesSchema,
});

const winBound = z.coerce
	.number()
	.int("Use a whole number")
	.positive("Use a positive number")
	.max(1_000_000_000)
	.nullable();
/** `revision` is null when the market has no rule yet. */
export const winLimitInput = z
	.object({
		marketId: idSchema,
		channel: z.enum(CHANNELS),
		showsWin: z.boolean(),
		min: winBound,
		max: winBound,
		revision: revisionSchema.nullable(),
	})
	.refine((v) => v.min === null || v.max === null || v.min <= v.max, {
		message: "The minimum can't be above the maximum.",
		path: ["min"],
	});
export type WinLimitInput = z.infer<typeof winLimitInput>;
