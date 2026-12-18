/**
 * Previewable versus download-only game files, and the game asset package
 * layout (owner, 2026-10-24): the game page shows only what a browser can
 * preview or play (PNG, JPEG, WebP, AVIF, animated GIF; MP4, WebM, audio);
 * "Download all assets" hands over every file, sources included, in the
 * package's folders.
 *
 * A file is download-only by its type (PSD, SVG, AI/EPS, fonts, PDF, …) or
 * by the stored `download_only` flag (anything under a package's `sources/`,
 * PNG-sequence frames). Shared by the app and scripts/import-game-package.mjs,
 * so this module imports nothing.
 */

/** Image types the game page shows inline. SVG never: it stays a download. */
export const PREVIEWABLE_IMAGE_TYPES = [
	"image/png",
	"image/jpeg",
	"image/gif",
	"image/webp",
	"image/avif",
] as const;

export function isPreviewableImage(mime: string): boolean {
	return (PREVIEWABLE_IMAGE_TYPES as readonly string[]).includes(mime);
}

/** A static asset that shows only in "Download all" and in Add content. */
export function assetIsDownloadOnly(asset: {
	mimeType: string;
	downloadOnly: boolean;
}): boolean {
	return asset.downloadOnly || !isPreviewableImage(asset.mimeType);
}

/**
 * A motion file that shows only in "Download all" and in Add content: flagged
 * as a source, or something no browser plays (an After Effects project, a
 * QuickTime file whose WebM preview failed). A MOV still being converted
 * shows, since it is about to play.
 */
export function motionIsDownloadOnly(file: {
	downloadOnly: boolean;
	inlinePlayback: boolean;
	previewStatus: string | null;
}): boolean {
	if (file.downloadOnly) return true;
	if (file.inlinePlayback) return false;
	return (
		file.previewStatus !== "pending" &&
		file.previewStatus !== "processing" &&
		file.previewStatus !== "ready"
	);
}

/** SQL for "this asset row is shown on the game page" (alias `a` by default). */
export function shownAssetSql(alias = "a") {
	return `(${alias}.download_only = 0 AND ${alias}.mime_type IN (${PREVIEWABLE_IMAGE_TYPES.map((t) => `'${t}'`).join(", ")}))`;
}

/**
 * SQL for "this asset is described for the AI": shown, and not a still from a
 * gameplay recording (a reference for people and the built slot; described,
 * it would pass for clean art in campaigns). Needs migration 0048 (`origin`).
 */
export function describableAssetSql(alias = "a") {
	return `(${shownAssetSql(alias)} AND (${alias}.origin IS NULL OR ${alias}.origin <> 'reference'))`;
}

// ---------------------------------------------------------------------------
// Package layout (tmp/game-assets/README.md)

/** Folders of a package; anything else is reported and left out. */
export const PACKAGE_FOLDERS = [
	"logo",
	"key-art",
	"characters",
	"backgrounds",
	"slot",
	"table",
	"gameplay",
	"sources",
] as const;

/** Files at a package's root that are notes, not assets. */
const PACKAGE_NOTES: Record<string, string> = {
	"game.txt": "game facts (merged into the game profile)",
	"intake.json": "intake notes",
	"intake.md": "intake notes",
	"readme.md": "notes",
};

type Family =
	| "image"
	| "image-source"
	| "video"
	| "audio"
	| "project"
	| "document";

const TYPES: Record<string, { mime: string; family: Family }> = {
	png: { mime: "image/png", family: "image" },
	jpg: { mime: "image/jpeg", family: "image" },
	jpeg: { mime: "image/jpeg", family: "image" },
	gif: { mime: "image/gif", family: "image" },
	webp: { mime: "image/webp", family: "image" },
	avif: { mime: "image/avif", family: "image" },
	svg: { mime: "image/svg+xml", family: "image-source" },
	psd: { mime: "image/vnd.adobe.photoshop", family: "image-source" },
	psb: { mime: "image/vnd.adobe.photoshop", family: "image-source" },
	tif: { mime: "image/tiff", family: "image-source" },
	tiff: { mime: "image/tiff", family: "image-source" },
	ai: { mime: "application/postscript", family: "image-source" },
	eps: { mime: "application/postscript", family: "image-source" },
	mp4: { mime: "video/mp4", family: "video" },
	m4v: { mime: "video/mp4", family: "video" },
	mov: { mime: "video/quicktime", family: "video" },
	webm: { mime: "video/webm", family: "video" },
	wav: { mime: "audio/wav", family: "audio" },
	mp3: { mime: "audio/mpeg", family: "audio" },
	m4a: { mime: "audio/mp4", family: "audio" },
	aac: { mime: "audio/aac", family: "audio" },
	aep: {
		mime: "application/vnd.adobe.aftereffects.project",
		family: "project",
	},
	aepx: { mime: "application/octet-stream", family: "project" },
	pdf: { mime: "application/pdf", family: "document" },
	pptx: {
		mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
		family: "document",
	},
	docx: {
		mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
		family: "document",
	},
	xlsx: {
		mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
		family: "document",
	},
	ttf: { mime: "font/ttf", family: "document" },
	otf: { mime: "font/otf", family: "document" },
	woff: { mime: "font/woff", family: "document" },
	woff2: { mime: "font/woff2", family: "document" },
	zip: { mime: "application/zip", family: "document" },
	fig: { mime: "application/octet-stream", family: "document" },
};

export function packageExtension(path: string): string {
	const match = /\.([a-z0-9]+)$/i.exec(path);
	return match ? match[1].toLowerCase() : "";
}

/** The MIME type a package file is stored with, from its extension. */
export function packageMime(path: string): string {
	return TYPES[packageExtension(path)]?.mime ?? "application/octet-stream";
}

export type PackageFile =
	| { use: "skip"; reason: string; warn: boolean }
	| {
			use: "asset";
			category: "logo" | "character" | "assets";
			mime: string;
			downloadOnly: boolean;
	  }
	| {
			use: "motion";
			kind: "raw" | "audio" | "project";
			mime: string;
			downloadOnly: boolean;
	  };

/**
 * Where one package file goes: a static asset or a motion file, shown or
 * download-only, or left out (with the reason). `path` is relative to the
 * package folder, "/"-separated.
 */
export function classifyPackagePath(path: string): PackageFile {
	const parts = path.split("/").filter(Boolean);
	if (parts.length === 0) return { use: "skip", reason: "empty", warn: true };
	if (parts.some((p) => p.startsWith(".")))
		return { use: "skip", reason: "hidden file", warn: false };
	if (parts.some((p) => p === ".."))
		return { use: "skip", reason: "outside the package", warn: true };
	if (parts[0] === "media-pack-from-provider")
		return {
			use: "skip",
			reason: "the provider's pack (only the curated folders go up)",
			warn: false,
		};
	if (parts.length === 1) {
		const note = PACKAGE_NOTES[parts[0].toLowerCase()];
		return note
			? { use: "skip", reason: note, warn: false }
			: { use: "skip", reason: "not in a package folder", warn: true };
	}
	const top = parts[0];
	if (!(PACKAGE_FOLDERS as readonly string[]).includes(top))
		return {
			use: "skip",
			reason: `unknown folder ${top}/`,
			warn: true,
		};
	const type = TYPES[packageExtension(path)];
	const mime = type?.mime ?? "application/octet-stream";
	const family = type?.family ?? "document";
	if (top === "sources") {
		if (family === "video")
			return { use: "motion", kind: "raw", mime, downloadOnly: true };
		if (family === "audio")
			return { use: "motion", kind: "audio", mime, downloadOnly: true };
		if (family === "project")
			return { use: "motion", kind: "project", mime, downloadOnly: true };
		return { use: "asset", category: "assets", mime, downloadOnly: true };
	}
	if (top === "gameplay") {
		// Stills taken from the recordings (gameplay/reference/reels.jpg): the
		// built slot is checked against them, and they show as references.
		if (parts[1] === "reference" && family === "image")
			return { use: "asset", category: "assets", mime, downloadOnly: false };
		if (family === "video")
			return { use: "motion", kind: "raw", mime, downloadOnly: false };
		if (family === "audio")
			return { use: "motion", kind: "audio", mime, downloadOnly: false };
		return {
			use: "skip",
			reason: "gameplay/ holds videos only",
			warn: true,
		};
	}
	if (family === "video" || family === "audio" || family === "project")
		return {
			use: "skip",
			reason: `${top}/ holds images; animations go in as GIF, other files in sources/`,
			warn: true,
		};
	const category =
		top === "logo" ? "logo" : top === "characters" ? "character" : "assets";
	// A PNG sequence's frames (characters/wolf-tail.frames/000.png) are one
	// animation, not dozens of pictures: kept for download only.
	const frames = parts.slice(0, -1).some((p) => p.endsWith(".frames"));
	return { use: "asset", category, mime, downloadOnly: frames };
}

// ---------------------------------------------------------------------------
// "Download all assets"

/** Package folder for a role written by the vision model. */
const ROLE_FOLDERS: Record<string, { slot: string; live: string }> = {
	logo: { slot: "logo", live: "logo" },
	key_art: { slot: "key-art", live: "key-art" },
	character: { slot: "characters", live: "characters" },
	background: { slot: "backgrounds", live: "backgrounds" },
	symbol: { slot: "slot/symbols", live: "table" },
	multiplier: { slot: "slot/symbols", live: "table" },
	frame: { slot: "slot", live: "table" },
	win_screen: { slot: "slot/win-screens", live: "table" },
	prop: { slot: "slot/effects", live: "table" },
	panel: { slot: "slot/effects", live: "table" },
};

export interface DownloadFile {
	objectKey: string;
	bytes: number;
	filename: string;
	/** Its path in the package it came from, when imported from one. */
	packagePath: string | null;
	/** Where an uploaded file goes when it has no package path. */
	folder: string;
}

/** The package folder for a static asset uploaded in the app. */
export function assetFolder(asset: {
	role: string | null;
	category: string;
	downloadOnly: boolean;
	gameCategory: "slot" | "live";
}): string {
	if (asset.downloadOnly) return "sources";
	const byRole = asset.role ? ROLE_FOLDERS[asset.role] : undefined;
	if (byRole) return byRole[asset.gameCategory];
	if (asset.category === "logo") return "logo";
	if (asset.category === "character") return "characters";
	return "other";
}

/** The package folder for a motion file uploaded in the app. */
export function motionFolder(file: {
	kind: string;
	downloadOnly: boolean;
}): string {
	if (file.downloadOnly || file.kind === "project") return "sources";
	if (file.kind === "audio") return "audio";
	return "gameplay";
}

/** A path from a package, made safe for an archive. */
function cleanPath(path: string) {
	return path
		.split(/[\\/]+/)
		.map((p) => p.trim())
		.filter((p) => p && p !== "." && p !== "..")
		.join("/");
}

/**
 * Archive paths for every file: the package path when there is one, else the
 * folder plus the original name. Names that repeat (ignoring case) get
 * " (2)", " (3)" before the extension.
 */
export function assignZipPaths<T extends DownloadFile>(
	files: T[],
): (T & { path: string })[] {
	const used = new Set<string>();
	return files.map((file) => {
		const name =
			file.filename.replace(/[\\/]/g, "_").trim().replace(/^\.+/, "") || "file";
		const wanted =
			(file.packagePath && cleanPath(file.packagePath)) ||
			`${file.folder}/${name}`;
		const slash = wanted.lastIndexOf("/");
		const dir = slash >= 0 ? wanted.slice(0, slash + 1) : "";
		const base = wanted.slice(slash + 1);
		const dot = base.lastIndexOf(".");
		const [stem, ext] =
			dot > 0 ? [base.slice(0, dot), base.slice(dot)] : [base, ""];
		let path = wanted;
		for (let n = 2; used.has(path.toLowerCase()); n++)
			path = `${dir}${stem} (${n})${ext}`;
		used.add(path.toLowerCase());
		return { ...file, path };
	});
}

/** `<Game>_assets_<date>.zip`, safe as a file name everywhere. */
export function zipFileName(gameName: string, date: Date): string {
	const name =
		gameName
			.replace(/[\\/:*?"<>|\p{Cc}]+/gu, " ")
			.replace(/\s+/g, " ")
			.trim() || "Game";
	return `${name}_assets_${date.toISOString().slice(0, 10)}.zip`;
}
