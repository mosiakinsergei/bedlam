import type { FormatId } from "#/render/types";

/**
 * The After Effects package's naming convention, in one place
 * (docs/after-effects-export.md describes it for designers):
 *
 * - Package (ZIP and its root folder):
 *   `Brand_MARKET_Game_CHANNEL_YYYY-MM-DD_HH-MM`, words inside a field
 *   joined with "-" so "_" only ever separates fields.
 * - Files: `Sources/Footage`, `Sources/Images`, `Sources/Shades` (gradients
 *   Bedlam draws in code, rendered to PNG), `Sources/Reference` (Bedlam's
 *   own renders), `Fonts`; each file named by its role (`Hook_Clip_Tall.mp4`,
 *   `Brand_Logo.png`, `Shade_Reels_Background.png`).
 * - Project folders: `<package>/Sources`, `Elements`, `Sections`, `Resizes`.
 * - Comps: a resize is `<Format> <W>x<H>`; its sections `<Format> - 1 Hook`,
 *   `- 2 Gameplay`, `- 3 Packshot`; its elements `<Format> - <Element>`.
 * - Layers: an upper-case group, then the part: `BG`, `HOOK`, `SLOT`, `WIN`,
 *   `PACK`, `COPY`, `OFFER`, `LOGO`, `DISCLAIMER`, `FX`, `GUIDE`, `REF`, and
 *   `CHAR` for the built slot's characters.
 */

export const FORMAT_NAMES: Record<FormatId, string> = {
	square: "Square",
	portrait: "Portrait",
	landscape: "Landscape",
	reels: "Reels",
	stories: "Stories",
	youtube: "YouTube",
};

export type LayerGroup =
	| "BG"
	| "HOOK"
	| "SLOT"
	| "WIN"
	| "PACK"
	| "COPY"
	| "TEXT"
	| "OFFER"
	| "LOGO"
	| "CHAR"
	| "DISCLAIMER"
	| "FX"
	| "GUIDE"
	| "REF"
	| "SOUND"
	| "SECTION";

/** Letters NFKD doesn't split into a base letter and a mark. */
const LETTERS: Record<string, string> = {
	Æ: "Ae",
	æ: "ae",
	Ø: "O",
	ø: "o",
	ß: "ss",
	Ł: "L",
	ł: "l",
	Đ: "D",
	đ: "d",
	Þ: "Th",
	þ: "th",
};

/** A field of a file or folder name: ASCII letters, digits and "-". */
export function nameField(value: string) {
	return (
		value
			.replace(/[ÆæØøßŁłĐđÞþ]/g, (c) => LETTERS[c] ?? c)
			.normalize("NFKD")
			.replace(/[̀-ͯ]/g, "")
			.replace(/&/g, " and ")
			.replace(/[^A-Za-z0-9]+/g, "-")
			.replace(/^-+|-+$/g, "") || "x"
	);
}

const two = (n: number) => String(n).padStart(2, "0");

/** The package's root folder and ZIP name. */
export function packageName(
	parts: { brand: string; market: string; game: string; channel: string },
	at: Date,
) {
	const date = `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
	const time = `${two(at.getHours())}-${two(at.getMinutes())}`;
	return [
		nameField(parts.brand),
		nameField(parts.market).toUpperCase(),
		nameField(parts.game),
		parts.channel.toUpperCase(),
		date,
		time,
	].join("_");
}

/** The main comp of one format: `Reels 1080x1920`. */
export function resizeName(format: FormatId, width: number, height: number) {
	return `${FORMAT_NAMES[format]} ${width}x${height}`;
}

export const SECTIONS = ["1 Hook", "2 Gameplay", "3 Packshot"] as const;
export type SectionName = (typeof SECTIONS)[number];

export function sectionName(format: FormatId, section: SectionName) {
	return `${FORMAT_NAMES[format]} - ${section}`;
}

export function elementName(format: FormatId, element: string) {
	return `${FORMAT_NAMES[format]} - ${element}`;
}

export function layerName(group: LayerGroup, part: string) {
	return `${group} ${part}`;
}

export const SOURCE_FOLDERS = {
	footage: "Sources/Footage",
	images: "Sources/Images",
	shades: "Sources/Shades",
	reference: "Sources/Reference",
	audio: "Sources/Audio",
	fonts: "Fonts",
} as const;
export type SourceFolder = keyof typeof SOURCE_FOLDERS;

export const JSX_NAME = "Import to After Effects.jsx";
export const README_NAME = "README.txt";

/** Whether a URL or name ends in a file extension. */
export function hasExtension(url: string) {
	return extensionOf(url, "") !== "";
}

/** A file's extension from its URL or name, lower case, or `fallback`. */
export function extensionOf(url: string, fallback = "bin") {
	const path = url.split(/[?#]/)[0];
	const match = /\.([a-z0-9]{1,5})$/i.exec(decodeURIComponentSafe(path));
	return match ? match[1].toLowerCase() : fallback;
}

function decodeURIComponentSafe(s: string) {
	try {
		return decodeURIComponent(s);
	} catch {
		return s;
	}
}

/**
 * Hands out one package path per source URL: the role's name the first time
 * (`Game_Logo.png`), `_2`, `_3` when another file wants the same name.
 */
export class FileNames {
	private byUrl = new Map<string, string>();
	private taken = new Set<string>();

	path(folder: SourceFolder, url: string, role: string, ext?: string) {
		const key = `${folder}|${url}`;
		const known = this.byUrl.get(key);
		if (known) return { path: known, isNew: false };
		const extension = ext ?? extensionOf(url);
		const stem = role
			.split(/[^A-Za-z0-9-]+/)
			.filter(Boolean)
			.join("_");
		let path = `${SOURCE_FOLDERS[folder]}/${stem}.${extension}`;
		for (let i = 2; this.taken.has(path.toLowerCase()); i++)
			path = `${SOURCE_FOLDERS[folder]}/${stem}_${i}.${extension}`;
		this.taken.add(path.toLowerCase());
		this.byUrl.set(key, path);
		return { path, isNew: true };
	}
}
