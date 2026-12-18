/**
 * Motion file rules shared by the admin uploader and the server. The server
 * is the authority: it checks the first part's bytes against the extension
 * and ignores the browser-declared MIME.
 */
import { z } from "zod";

export const MOTION_KINDS = [
	"raw",
	"edited",
	"hook",
	"transition",
	"audio",
	"project",
] as const;
export type MotionKind = (typeof MOTION_KINDS)[number];
export const MOTION_KIND_LABELS: Record<MotionKind, string> = {
	raw: "Raw screencast",
	edited: "Edited video",
	hook: "Hook clip",
	transition: "Transition",
	audio: "Audio",
	project: "After Effects project",
};

export const DEFAULT_MAX_MOTION_BYTES = 5 * 1024 * 1024 * 1024;
/** Fixed part size; Workers request bodies are capped at 100 MB on most plans. */
export const MOTION_PART_BYTES = 32 * 1024 * 1024;
export const MOTION_UPLOAD_CONCURRENCY = 3;
export const MOTION_PART_RETRIES = 3;

type Family = "video" | "audio" | "project";

const EXTENSIONS: Record<string, Family> = {
	mp4: "video",
	m4v: "video",
	mov: "video",
	webm: "video",
	wav: "audio",
	mp3: "audio",
	m4a: "audio",
	aac: "audio",
	aep: "project",
	aepx: "project",
};
export const ACCEPTED_MOTION_EXTENSIONS = Object.keys(EXTENSIONS)
	.map((e) => `.${e}`)
	.join(",");

const KIND_FAMILY: Record<MotionKind, Family> = {
	raw: "video",
	edited: "video",
	hook: "video",
	transition: "video",
	audio: "audio",
	project: "project",
};

export function extensionOf(filename: string): string {
	const match = /\.([a-z0-9]+)$/i.exec(filename.trim());
	return match ? match[1].toLowerCase() : "";
}

/** Checks the name and kind before any bytes are sent. */
export function checkMotionName(
	filename: string,
	kind: MotionKind,
): { ok: true; extension: string } | { ok: false; message: string } {
	const extension = extensionOf(filename);
	const family = EXTENSIONS[extension];
	if (!family)
		return {
			ok: false,
			message:
				"Unsupported file. Use MP4, MOV, WebM, WAV, MP3, M4A, AAC, AEP or AEPX.",
		};
	if (family !== KIND_FAMILY[kind])
		return {
			ok: false,
			message: `A ${MOTION_KIND_LABELS[kind].toLowerCase()} must be ${
				KIND_FAMILY[kind] === "video"
					? "a video (MP4, MOV, WebM)"
					: KIND_FAMILY[kind] === "audio"
						? "audio (WAV, MP3, M4A, AAC)"
						: "an After Effects project (AEP, AEPX)"
			}.`,
		};
	return { ok: true, extension };
}

export type MotionInspection =
	| { ok: true; mime: string; playable: boolean }
	| { ok: false; message: string };

function ascii(bytes: Uint8Array, start: number, end: number) {
	return String.fromCharCode(...bytes.subarray(start, end));
}

/** QuickTime/ISO-BMFF files may open with these top-level atoms instead of ftyp. */
const QT_ATOMS = new Set(["moov", "mdat", "wide", "free", "skip", "pnot"]);

/** Identifies a motion file from its first bytes and extension. */
export function inspectMotion(
	head: Uint8Array,
	extension: string,
): MotionInspection {
	const bad = {
		ok: false as const,
		message: `The file's contents don't match its .${extension} extension.`,
	};
	const atom = ascii(head, 4, 8);
	const brand = ascii(head, 8, 12);
	switch (extension) {
		case "mp4":
		case "m4v":
			if (atom !== "ftyp") return bad;
			return brand === "qt  "
				? { ok: true, mime: "video/quicktime", playable: false }
				: { ok: true, mime: "video/mp4", playable: true };
		case "mov":
			if (atom === "ftyp" && brand === "qt  ")
				return { ok: true, mime: "video/quicktime", playable: false };
			if (atom === "ftyp")
				return { ok: true, mime: "video/mp4", playable: true };
			return QT_ATOMS.has(atom)
				? { ok: true, mime: "video/quicktime", playable: false }
				: bad;
		case "webm":
			return head[0] === 0x1a &&
				head[1] === 0x45 &&
				head[2] === 0xdf &&
				head[3] === 0xa3
				? { ok: true, mime: "video/webm", playable: true }
				: bad;
		case "wav":
			return ascii(head, 0, 4) === "RIFF" && ascii(head, 8, 12) === "WAVE"
				? { ok: true, mime: "audio/wav", playable: true }
				: bad;
		case "mp3":
			return ascii(head, 0, 3) === "ID3" ||
				(head[0] === 0xff && (head[1] & 0xe0) === 0xe0)
				? { ok: true, mime: "audio/mpeg", playable: true }
				: bad;
		case "m4a":
			return atom === "ftyp"
				? { ok: true, mime: "audio/mp4", playable: true }
				: bad;
		case "aac":
			return head[0] === 0xff && (head[1] & 0xf6) === 0xf0
				? { ok: true, mime: "audio/aac", playable: true }
				: bad;
		case "aep":
			return ascii(head, 0, 4) === "RIFX" && ascii(head, 8, 12) === "Egg!"
				? {
						ok: true,
						mime: "application/vnd.adobe.aftereffects.project",
						playable: false,
					}
				: bad;
		case "aepx": {
			const text = new TextDecoder("utf-8", { fatal: false })
				.decode(head.subarray(0, 64))
				.replace(/^﻿/, "")
				.trimStart();
			return text.startsWith("<?xml")
				? { ok: true, mime: "application/octet-stream", playable: false }
				: bad;
		}
		default:
			return bad;
	}
}

/**
 * QuickTime files browsers can't play get a WebM preview made by ffmpeg in
 * the render Worker's preview container (owner, 2026-10-22). The original
 * stays the download. Other formats either play as they are or have no
 * video to show (audio, After Effects projects).
 */
export const PREVIEW_SOURCE_MIME = "video/quicktime";
export const PREVIEW_MIME = "video/webm";
export const PREVIEW_STATUSES = [
	"pending",
	"processing",
	"ready",
	"failed",
] as const;
export type PreviewStatus = (typeof PREVIEW_STATUSES)[number];

export function wantsWebmPreview(mime: string | null | undefined): boolean {
	return mime === PREVIEW_SOURCE_MIME;
}

/** The preview's download name: the original's name with .webm. */
export function previewFilename(original: string): string {
	return `${original.replace(/\.[a-z0-9]+$/i, "")}.webm`;
}

export function partCount(byteSize: number, partSize: number) {
	return Math.ceil(byteSize / partSize);
}

/** Exact byte length expected for a part, or null when the number is out of range. */
export function expectedPartLength(
	byteSize: number,
	partSize: number,
	partNumber: number,
): number | null {
	const count = partCount(byteSize, partSize);
	if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > count)
		return null;
	return partNumber < count ? partSize : byteSize - partSize * (count - 1);
}

const label = z.string().trim().max(200);

export const motionStartInput = z.object({
	filename: z.string().trim().min(1).max(255),
	byteSize: z.number().int().positive(),
	kind: z.enum(MOTION_KINDS),
	label: label.optional(),
});

export const motionCompleteInput = z.object({
	parts: z
		.array(
			z.object({
				partNumber: z.number().int().min(1).max(10000),
				etag: z.string().min(1).max(200),
			}),
		)
		.min(1)
		.max(10000),
});

export const motionFileUpdate = z.object({
	id: z.string().min(1).max(64),
	revision: z.number().int().positive(),
	kind: z.enum(MOTION_KINDS),
	label: label.min(1),
});
