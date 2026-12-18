/**
 * Upload inspection shared by the admin UI and the server. The server is the
 * authority: it sniffs magic bytes and ignores the browser-declared MIME.
 */
export const ASSET_CATEGORIES = ["logo", "character", "assets"] as const;
export type AssetCategory = (typeof ASSET_CATEGORIES)[number];
export const CATEGORY_LABELS: Record<AssetCategory, string> = {
	logo: "Logo",
	character: "Character",
	assets: "Assets",
};

export const DEFAULT_MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
export const MAX_ICON_BYTES = 2 * 1024 * 1024;
export const UPLOAD_CONCURRENCY = 3;

export const ACCEPTED_EXTENSIONS =
	".png,.jpg,.jpeg,.webp,.avif,.gif,.svg,.psd,.tif,.tiff";

/** MIME types browsers can render inline in <img>. */
export const BROWSER_PREVIEW_TYPES = new Set([
	"image/png",
	"image/jpeg",
	"image/gif",
	"image/webp",
	"image/avif",
	"image/svg+xml",
]);

export type Inspection =
	| { ok: true; mime: string; previewable: boolean; extension: string }
	| { ok: false; message: string };

function startsWith(
	bytes: Uint8Array,
	signature: readonly number[],
	offset = 0,
) {
	return signature.every((b, i) => bytes[offset + i] === b);
}

function ascii(bytes: Uint8Array, start: number, end: number) {
	return String.fromCharCode(...bytes.subarray(start, end));
}

export function isActiveSvg(svg: string): boolean {
	return (
		/<script[\s>/]/i.test(svg) ||
		/<foreignObject[\s>/]/i.test(svg) ||
		/<(iframe|embed|object|audio|video)[\s>/]/i.test(svg) ||
		/\son[a-z]+\s*=/i.test(svg) ||
		/javascript:/i.test(svg) ||
		/@import/i.test(svg) ||
		/<!ENTITY/i.test(svg) ||
		// Any href to something other than an internal fragment or inline image.
		/(?:xlink:)?href\s*=\s*["']\s*(?!#|data:image\/(?:png|jpeg|gif|webp);)/i.test(
			svg,
		) ||
		/url\(\s*["']?\s*(?!#)/i.test(svg)
	);
}

export function inspectUpload(head: Uint8Array, filename: string): Inspection {
	if (startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
		return { ok: true, mime: "image/png", previewable: true, extension: "png" };
	}
	if (startsWith(head, [0xff, 0xd8, 0xff])) {
		return {
			ok: true,
			mime: "image/jpeg",
			previewable: true,
			extension: "jpg",
		};
	}
	if (ascii(head, 0, 6) === "GIF87a" || ascii(head, 0, 6) === "GIF89a") {
		return { ok: true, mime: "image/gif", previewable: true, extension: "gif" };
	}
	if (ascii(head, 0, 4) === "RIFF" && ascii(head, 8, 12) === "WEBP") {
		return {
			ok: true,
			mime: "image/webp",
			previewable: true,
			extension: "webp",
		};
	}
	if (ascii(head, 4, 8) === "ftyp" && /^avi[fs]$/.test(ascii(head, 8, 12))) {
		return {
			ok: true,
			mime: "image/avif",
			previewable: true,
			extension: "avif",
		};
	}
	if (ascii(head, 0, 4) === "8BPS") {
		return {
			ok: true,
			mime: "image/vnd.adobe.photoshop",
			previewable: false,
			extension: "psd",
		};
	}
	if (
		startsWith(head, [0x49, 0x49, 0x2a, 0x00]) ||
		startsWith(head, [0x4d, 0x4d, 0x00, 0x2a])
	) {
		return {
			ok: true,
			mime: "image/tiff",
			previewable: false,
			extension: "tif",
		};
	}
	if (/\.svg$/i.test(filename)) {
		const text = new TextDecoder("utf-8", { fatal: false }).decode(head);
		const body = text.replace(/^﻿/, "").trimStart();
		if (
			/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(
				body,
			)
		) {
			return {
				ok: true,
				mime: "image/svg+xml",
				previewable: !isActiveSvg(text),
				extension: "svg",
			};
		}
	}
	return {
		ok: false,
		message:
			"Unsupported file. Use PNG, JPEG, WebP, AVIF, GIF, SVG, PSD, or TIFF.",
	};
}

export function safeDownloadName(name: string): string {
	const base = name.split(/[\\/]/).pop() ?? "";
	// biome-ignore lint/suspicious/noControlCharactersInRegex: stripping control characters is the point.
	const cleaned = base.replace(/[\u0000-\u001f\u007f"]/g, "").trim();
	return cleaned.slice(0, 200) || "download";
}

export function contentDisposition(
	kind: "inline" | "attachment",
	filename: string,
) {
	const safe = safeDownloadName(filename);
	const asciiName = safe.replace(/[^\x20-\x7e]/g, "_");
	return `${kind}; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(safe)}`;
}

export function formatBytes(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
	if (bytes < 1024 * 1024 * 1024)
		return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
	return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
