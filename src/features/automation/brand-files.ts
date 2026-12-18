/**
 * Brand kit file rules shared by the admin UI and the server. The server
 * sniffs the bytes; the browser-declared MIME is ignored.
 */

import { z } from "zod";
import { inspectUpload } from "#/features/assets/files";
import { extensionOf, inspectMotion } from "#/features/motion/files";

export const BRAND_FILE_KINDS = [
	"logo_light",
	"logo_dark",
	"app_screen",
	"font",
	"reference",
	"copy_example",
	"free_spins_icon",
	"offer_box",
	"offer_ribbon",
] as const;
export type BrandFileKind = (typeof BRAND_FILE_KINDS)[number];

/** Brand files plus market compliance badges, which share the same checks. */
export type ArtworkKind = BrandFileKind | "badge";

export const BRAND_FILE_LABELS: Record<ArtworkKind, string> = {
	logo_light: "Logo for dark backgrounds",
	logo_dark: "Logo for light backgrounds",
	app_screen: "App screen",
	badge: "Badges",
	font: "Font",
	reference: "Reference ad",
	copy_example: "Copy example",
	free_spins_icon: "Free spins icon",
	offer_box: "Offer box",
	offer_ribbon: "Offer ribbon",
};

export const BRAND_FILE_HINTS: Record<ArtworkKind, string> = {
	logo_light:
		"Light logo shown on dark footage. SVG, or PNG at least 2000 px wide with transparency.",
	logo_dark:
		"Dark logo shown on light backgrounds. SVG, or PNG at least 2000 px wide with transparency.",
	app_screen:
		"What the phone mockup shows: a screenshot (PNG/JPEG) or a short screen recording (MP4).",
	badge:
		"Every badge shows on every ad in this market, in this order, after the AI label when a campaign switches it on. SVG, or PNG with transparency.",
	font: "OTF, TTF, WOFF or WOFF2 files the text styles use.",
	reference:
		"Approved ads that show the brand's look: images, or MP4/WebM videos. Large videos upload in parts; keep the tab open until they finish.",
	copy_example:
		"Copy only, on a plain background: how headlines are laid out and which effects they use. The script writer reads these.",
	free_spins_icon:
		"Shown before the free spins line of the PSMM welcome offer. PNG or WebP with transparency.",
	offer_box:
		'The plaque the welcome offer sits on, for the "On the kit\'s offer box" layout. SVG, or PNG with transparency, in the shape the layout was made for.',
	offer_ribbon:
		"The ribbon across the offer box's top edge that carries the intro. SVG, or PNG with transparency.",
};

/** Kinds that hold one file; uploading again replaces it. */
export const SINGLE_BRAND_FILE_KINDS: ReadonlySet<BrandFileKind> = new Set([
	"logo_light",
	"logo_dark",
	"app_screen",
	"free_spins_icon",
	"offer_box",
	"offer_ribbon",
]);

type Family = "image" | "video" | "font";
const KIND_FAMILIES: Record<ArtworkKind, readonly Family[]> = {
	logo_light: ["image"],
	logo_dark: ["image"],
	app_screen: ["image", "video"],
	badge: ["image"],
	font: ["font"],
	reference: ["image", "video"],
	copy_example: ["image"],
	free_spins_icon: ["image"],
	offer_box: ["image"],
	offer_ribbon: ["image"],
};

const VIDEO_EXTENSIONS = new Set(["mp4", "webm", "m4v"]);

/**
 * Videos in kinds that accept them upload in parts, like motion files, so
 * they aren't held to the single-request image limit.
 */
export function isChunkedBrandVideo(filename: string, kind: ArtworkKind) {
	return (
		kind !== "badge" &&
		KIND_FAMILIES[kind].includes("video") &&
		VIDEO_EXTENSIONS.has(extensionOf(filename))
	);
}

export const brandVideoStartInput = z.object({
	filename: z.string().trim().min(1).max(255),
	byteSize: z.number().int().positive(),
	kind: z.enum(BRAND_FILE_KINDS),
	label: z.string().trim().max(200).optional(),
});

export const ACCEPTED_BRAND_EXTENSIONS: Record<ArtworkKind, string> = {
	logo_light: ".svg,.png,.webp",
	logo_dark: ".svg,.png,.webp",
	app_screen: ".png,.jpg,.jpeg,.webp,.mp4,.webm",
	badge: ".svg,.png,.webp",
	font: ".otf,.ttf,.woff,.woff2",
	reference: ".png,.jpg,.jpeg,.webp,.gif,.mp4,.webm",
	copy_example: ".png,.jpg,.jpeg,.webp",
	free_spins_icon: ".png,.webp",
	offer_box: ".svg,.png,.webp",
	offer_ribbon: ".svg,.png,.webp",
};

/**
 * brand_files' kind CHECK can't be widened additively, so newer kinds are
 * stored as older ones. Copy examples are reference rows with variant "copy"
 * (migration 0012). The free spins icon is a brand "badge", a kind allowed
 * since 0009 but no longer used (badges moved to markets). The offer box and
 * ribbon are badges too, told apart by the free-text `purpose` column
 * (migration 0041), so the next kind needs no constraint change.
 */
export type OfferArtKind = "offer_box" | "offer_ribbon";
export function storedKind(kind: ArtworkKind): {
	kind: string;
	variant: "copy" | null;
	purpose: OfferArtKind | null;
} {
	if (kind === "copy_example")
		return { kind: "reference", variant: "copy", purpose: null };
	if (kind === "free_spins_icon")
		return { kind: "badge", variant: null, purpose: null };
	if (kind === "offer_box" || kind === "offer_ribbon")
		return { kind: "badge", variant: null, purpose: kind };
	return { kind, variant: null, purpose: null };
}

/** A brand_files row's kind as the app knows it. */
export function kindFromStored(
	kind: string,
	variant: string | null,
	purpose: string | null = null,
) {
	if (variant === "copy") return "copy_example";
	if (
		kind === "badge" &&
		(purpose === "offer_box" || purpose === "offer_ribbon")
	)
		return purpose;
	if (kind === "badge") return "free_spins_icon";
	return kind as ArtworkKind;
}

export type BrandFileInspection =
	| {
			ok: true;
			mime: string;
			extension: string;
			/** Safe to show inline: raster image, inert SVG, MP4/WebM or font. */
			inline: boolean;
			family: Family;
	  }
	| { ok: false; message: string };

function ascii(bytes: Uint8Array, start: number, end: number) {
	return String.fromCharCode(...bytes.subarray(start, end));
}

function inspectFont(head: Uint8Array): BrandFileInspection | null {
	const tag = ascii(head, 0, 4);
	const font = (mime: string, extension: string) =>
		({ ok: true, mime, extension, inline: true, family: "font" }) as const;
	if (tag === "OTTO") return font("font/otf", "otf");
	if (tag === "\0\x01\0\0" || tag === "true") return font("font/ttf", "ttf");
	if (tag === "wOFF") return font("font/woff", "woff");
	if (tag === "wOF2") return font("font/woff2", "woff2");
	return null;
}

/** Identifies a brand file from its first bytes and checks it fits the kind. */
export function inspectBrandFile(
	head: Uint8Array,
	filename: string,
	kind: ArtworkKind,
): BrandFileInspection {
	const allowed = KIND_FAMILIES[kind];
	const wrongKind = {
		ok: false as const,
		message: `${BRAND_FILE_LABELS[kind]}: ${BRAND_FILE_HINTS[kind]}`,
	};
	const font = inspectFont(head);
	if (font) return allowed.includes("font") ? font : wrongKind;

	const extension = extensionOf(filename);
	if (extension === "mp4" || extension === "webm" || extension === "m4v") {
		if (!allowed.includes("video")) return wrongKind;
		const motion = inspectMotion(head, extension);
		if (!motion.ok) return motion;
		return {
			ok: true,
			mime: motion.mime,
			extension,
			inline: motion.playable,
			family: "video",
		};
	}

	const image = inspectUpload(head, filename);
	if (!image.ok) return allowed.includes("image") ? image : wrongKind;
	if (!allowed.includes("image")) return wrongKind;
	// The free spins icon is drawn as a still beside text: PNG or WebP only.
	if (
		kind === "free_spins_icon" &&
		image.mime !== "image/png" &&
		image.mime !== "image/webp"
	)
		return wrongKind;
	// Brand files are artwork the renderer composites; layered sources don't fit.
	if (!image.previewable && image.mime !== "image/svg+xml") {
		return {
			ok: false,
			message: `${filename}: export a PNG or SVG instead of ${image.extension.toUpperCase()}.`,
		};
	}
	return {
		ok: true,
		mime: image.mime,
		extension: image.extension,
		inline: image.previewable,
		family: "image",
	};
}
