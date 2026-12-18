import { z } from "zod";
import { idSchema, revisionSchema } from "#/features/admin/schemas";
import {
	STATIC_TWEAK_KEYS,
	STATIC_TWEAKS,
	type StaticTweaks,
} from "#/render/static";
import type { FormatId } from "#/render/types";
import { IMAGE_MODELS, imageModelId } from "./ai-models";

/**
 * Static campaigns: the editor's settings, the copy and its suggestions, and
 * the inputs of the static server functions. Shared by the server and the
 * campaign page.
 */

const tweaks = z
	.strictObject({
		...(Object.fromEntries(
			STATIC_TWEAK_KEYS.map((key) => [
				key,
				z
					.number()
					.min(STATIC_TWEAKS[key].min)
					.max(STATIC_TWEAKS[key].max)
					.optional(),
			]),
		) as Record<keyof StaticTweaks, z.ZodOptional<z.ZodNumber>>),
		/** Before 2026-10-15 the logo shadow was a switch: on (1) or off (0). */
		logoShadow: z.number().min(0).max(1).optional(),
	})
	.transform(({ logoShadow, ...t }) =>
		logoShadow === 0 && t.logoShadowOpacity === undefined
			? { ...t, logoShadowOpacity: 0 }
			: t,
	);

export const LOGO_VERSIONS = ["light", "dark"] as const;
export type LogoVersion = (typeof LOGO_VERSIONS)[number];
/** The brand kit's file kind for each logo version. */
export const LOGO_KIND: Record<LogoVersion, "logo_light" | "logo_dark"> = {
	// "logo_light" is the kit's logo for dark backgrounds (light artwork).
	light: "logo_light",
	dark: "logo_dark",
};

/**
 * Adjustments for every format, then any format's own on top; which brand
 * logo version and which approved disclaimer variant the ads use.
 */
export const OFFER_LAYOUTS = [
	"stacked",
	"side",
	"rotated",
	"first",
	"inline",
	"side-left",
	"first-white",
	"plaque",
	"first-line",
	"row",
	"row-intro",
	"wide",
	"one-line",
] as const;
export type OfferLayoutId = (typeof OFFER_LAYOUTS)[number];
/** The standard arrangement: the connector stacked beside the second amount. */
export const DEFAULT_OFFER_LAYOUT: OfferLayoutId = "side";

/** What each arrangement is, for screen readers beside its picture. */
export const OFFER_LAYOUT_LABELS: Record<OfferLayoutId, string> = {
	side: "Connector stacked beside the second amount",
	"side-left":
		"Connector stacked beside the second amount, amounts aligned left",
	inline: "One row, connector stacked between the amounts",
	stacked: "Connector on its own line",
	rotated: "Upright connector between the amounts, the first on a panel",
	first: "Connector beside the first amount, the second below",
	"first-white": "Connector in white beside the first amount, the second below",
	plaque: "On the offer box, the intro on its ribbon",
	"first-line":
		"Connector on one line beside the first amount, the second below, the words in the headline colour",
	row: "One row, connector stacked before the amount, free spins number and words stacked after",
	"row-intro":
		"A large intro line above one row: a word, the connector stacked, the amount",
	wide: "Intro above one row: the amounts with the connector stacked in white between them, then the free spins in white",
	"one-line":
		"The whole offer on one line, a white intro above and the free spins line below",
};

/**
 * Offer layouts belong to brands and are never interchangeable (owner,
 * 2026-10-15): each brand has its own, built from its copy examples and
 * recorded in `brands.offer_layouts`, the first its default. A campaign
 * picks only among its brand's. A brand none were built for yet gets the
 * house layout ("side"). A saved layout the brand doesn't have falls back
 * to its default.
 */
export function brandLayouts(
	stored: readonly OfferLayoutId[] | null,
): OfferLayoutId[] {
	return stored?.length ? [...stored] : [DEFAULT_OFFER_LAYOUT];
}

export function offerLayoutFor(
	saved: OfferLayoutId | undefined,
	stored: readonly OfferLayoutId[] | null,
): OfferLayoutId {
	const own = brandLayouts(stored);
	return saved && own.includes(saved) ? saved : own[0];
}

/** The offer's optional parts that only some brands' ads carry. */
export type OfferExtra = "word" | "spins";

/**
 * The optional parts each arrangement was built with, read off its brands'
 * copy examples: the golden standard's "100% BONUS" word, the free spins
 * lines of Betinia ES, Don RO (both layouts), Swiper, TopBet and ToonieBet. A brand whose layouts
 * carry neither (CampoBet, inline) isn't offered them (owner, 2026-10-26).
 */
const LAYOUT_EXTRAS: Record<OfferLayoutId, readonly OfferExtra[]> = {
	side: ["word"],
	stacked: ["word"],
	rotated: ["spins"],
	first: ["spins"],
	"first-white": ["spins"],
	"first-line": ["word", "spins"],
	row: ["word", "spins"],
	"row-intro": ["word", "spins"],
	wide: ["spins"],
	"one-line": ["spins"],
	inline: [],
	"side-left": [],
	plaque: [],
};

/** The optional parts any of the brand's own layouts carries. */
export function offerExtrasFor(
	stored: readonly OfferLayoutId[] | null,
): Set<OfferExtra> {
	return new Set(brandLayouts(stored).flatMap((l) => LAYOUT_EXTRAS[l]));
}

/** The offer without the parts the brand's layouts don't carry. */
export function offerForBrand<T extends Partial<OfferInput>>(
	offer: T,
	stored: readonly OfferLayoutId[] | null,
): T {
	const extras = offerExtrasFor(stored);
	return {
		...offer,
		...(!extras.has("word") && offer.word !== undefined ? { word: "" } : {}),
		...(!extras.has("spins") && offer.spins !== undefined ? { spins: "" } : {}),
	};
}

/** Reads a brand's stored list, dropping ids this version doesn't know. */
export function parseBrandOfferLayouts(
	value: string | null,
): OfferLayoutId[] | null {
	if (!value) return null;
	try {
		const parsed: unknown = JSON.parse(value);
		if (!Array.isArray(parsed)) return null;
		const known = parsed.filter((v): v is OfferLayoutId =>
			(OFFER_LAYOUTS as readonly string[]).includes(v),
		);
		return known.length ? known : null;
	} catch {
		return null;
	}
}

export const staticSettings = z.strictObject({
	logo: z.enum(LOGO_VERSIONS).optional(),
	/** PSMM: the connector stacked beside the amount (default) or on its own line. */
	offerLayout: z.enum(OFFER_LAYOUTS).optional(),
	disclaimer: z.string().trim().min(1).max(60).optional(),
	/** Slot-led art: the win amount over the slot (on unless set false). */
	win: z.boolean().optional(),
	/** The game logo on the ads (on unless set false): resized art often has its own. */
	showGameLogo: z.boolean().optional(),
	/** The copy or welcome offer on the ads (on unless set false). */
	showCopy: z.boolean().optional(),
	/**
	 * A format's own painted-out art (a campaign image id), made when the
	 * art left gaps there; it counts only while its parent is the pick.
	 */
	formatArt: z
		.strictObject({
			square: idSchema.optional(),
			portrait: idSchema.optional(),
			landscape: idSchema.optional(),
			reels: idSchema.optional(),
			stories: idSchema.optional(),
			youtube: idSchema.optional(),
		})
		.optional(),
	all: tweaks.optional(),
	square: tweaks.optional(),
	portrait: tweaks.optional(),
	landscape: tweaks.optional(),
	reels: tweaks.optional(),
	stories: tweaks.optional(),
	youtube: tweaks.optional(),
});
export type StaticSettings = z.infer<typeof staticSettings>;

export function parseStaticSettings(raw: string | null): StaticSettings {
	if (!raw) return {};
	try {
		const parsed = staticSettings.safeParse(JSON.parse(raw));
		return parsed.success ? parsed.data : {};
	} catch {
		return {};
	}
}

/** The tweaks one format renders with: its own over the shared ones. */
export function staticTweaksFor(
	settings: StaticSettings,
	format: FormatId,
): Partial<StaticTweaks> {
	return { ...settings.all, ...settings[format] };
}

const line = z.string().trim().max(60);
export const copyLines = z.tuple([line, line]);
export type CopyLines = z.infer<typeof copyLines>;

const offerPart = z.string().trim().max(60);
/** The PSMM welcome offer, every part the person's text. */
export const offerText = z.object({
	intro: offerPart.default(""),
	top: offerPart,
	/** Set as large as the first amount, beside it ("BONUS"). */
	word: offerPart.default(""),
	middle: offerPart.default(""),
	bottom: offerPart,
	/** Optional line below: "+ [icon] HASTA 50 TIRADAS GRATIS". */
	spins: offerPart.default(""),
});
export type OfferInput = z.infer<typeof offerText>;

/**
 * An offer with its amount written. A blank one (every part cleared) counts
 * as none, so the approved offer fills it.
 */
export const hasOffer = (offer: OfferInput | null | undefined) =>
	Boolean(offer?.top.trim());
export const disclaimerChoice = z.object({
	id: idSchema,
	variant: z.string().trim().min(1).max(60),
	aiLabel: z.boolean(),
});

export const offerSave = z.object({
	id: idSchema,
	revision: revisionSchema,
	offer: offerText,
	layout: z.enum(OFFER_LAYOUTS),
});

export const EMPTY_OFFER: OfferInput = {
	intro: "",
	top: "",
	word: "",
	middle: "",
	bottom: "",
	spins: "",
};

/**
 * The copy on the static ads and the AI's suggestions for it; for PSMM also
 * the welcome offer and intro line suggestions.
 */
export const staticCopy = z.object({
	lines: copyLines.nullable(),
	options: z.array(copyLines).max(6).default([]),
	offer: offerText.nullable().default(null),
	intros: z.array(offerPart).max(6).default([]),
});
export type StaticCopy = z.infer<typeof staticCopy>;

export function parseStaticCopy(raw: string | null): StaticCopy {
	const empty: StaticCopy = {
		lines: null,
		options: [],
		offer: null,
		intros: [],
	};
	if (!raw) return empty;
	try {
		const parsed = staticCopy.safeParse(JSON.parse(raw));
		return parsed.success ? parsed.data : empty;
	} catch {
		return empty;
	}
}

// Server function inputs -------------------------------------------------------

export const staticRef = z.object({ id: idSchema });

export const staticSave = z.object({
	id: idSchema,
	revision: revisionSchema,
	settings: staticSettings,
	lines: copyLines.nullable(),
	offer: offerText.nullable().default(null),
	/** Absent: as stored (the disclaimer picker sets it on its own). */
	aiLabel: z.boolean().optional(),
});

export const imageRef = z.object({ campaignId: idSchema, imageId: idSchema });

/** A person's change to one art option, made by every model they picked. */
export const artEdit = imageRef.extend({
	request: z.string().trim().min(1).max(500),
	models: z.array(imageModelId).min(1).max(IMAGE_MODELS.length),
});

export const gameLogoInput = z.object({
	id: idSchema,
	assetId: idSchema.nullable(),
});

export const formatArtInput = z.object({
	id: idSchema,
	format: z.enum([
		"square",
		"portrait",
		"landscape",
		"reels",
		"stories",
		"youtube",
	]),
});

export const staticRenderInput = z.object({
	id: idSchema,
	fileType: z.enum(["png", "jpeg"]),
});
