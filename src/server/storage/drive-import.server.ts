/**
 * Bulk import of game files from the "Slot Gameplays" shared drive (owner,
 * 2026-12-30): a script on a Mac that syncs the drive walks every game
 * folder and sends each file that Bedlam doesn't have yet. Only files are
 * added; nothing is replaced or deleted.
 *
 * - The drive folder name (CamelCase, "BigBassSplash1000") is matched to a
 *   game by its slug, name or aliases with everything but letters and digits
 *   dropped.
 * - A file counts as present when the game already has a file of the same
 *   byte size (curated packages renamed their files) or the same drive path.
 * - Games that already had a library before the import get the drive files
 *   as download-only (they show in "Download all" and Add content, not on the
 *   game page, and the AI doesn't describe them). Empty games show them.
 * - Every package path starts with "Slot Gameplays/", which marks the
 *   imported rows and becomes their folder in "Download all".
 */
import sharp from "sharp";
import { inspectUpload, safeDownloadName } from "#/features/assets/files";
import {
	isPreviewableImage,
	packageExtension,
	packageMime,
} from "#/features/assets/package-files";
import { wantsWebmPreview } from "#/features/motion/files";
import { fail, ok, type Result } from "#/lib/result";
import { newId, nowIso } from "../db/util.server";
import { bestEffortDelete, defaultLabel, stage, unstage } from "./assets.server";

export const IMPORT_PREFIX = "Slot Gameplays/";

/** Images read whole to sniff the type and measure; larger ones stream. */
const MAX_INSPECT_BYTES = 64 * 1024 * 1024;

export const folderKey = (value: string) =>
	value
		.normalize("NFKD")
		.replace(/[̀-ͯ]/g, "")
		.toLowerCase()
		.replace(/&/g, "and")
		.replace(/\(.*?\)/g, "")
		.replace(/_gameassets$/i, "")
		.replace(/[^a-z0-9]/g, "");

interface GameRow {
	id: string;
	slug: string;
	name: string;
	aliases: string;
}

export async function findGame(
	db: D1Database,
	folder: string,
): Promise<GameRow | null> {
	const wanted = folderKey(folder);
	if (!wanted) return null;
	const { results } = await db
		.prepare(
			"SELECT id, slug, name, aliases FROM games WHERE archived_at IS NULL",
		)
		.all<GameRow>();
	for (const game of results) {
		let aliases: string[] = [];
		try {
			aliases = JSON.parse(game.aliases || "[]");
		} catch {}
		if ([game.slug, game.name, ...aliases].some((k) => folderKey(k) === wanted))
			return game;
	}
	return null;
}

type Plan =
	| { table: "assets"; category: "logo" | "character" | "assets"; mime: string; downloadOnly: boolean }
	| { table: "motion"; kind: "raw" | "audio" | "project"; mime: string; downloadOnly: boolean; playable: boolean };

const VIDEO = new Set(["mp4", "m4v", "mov", "webm"]);
const AUDIO = new Set(["mp3", "wav", "m4a", "aac"]);
const PROJECT = new Set(["aep", "aepx"]);

/** Skipped outright: transfer leftovers, archives of what is already there, notes. */
export function skipReason(path: string): string | null {
	const parts = path.split("/");
	const name = parts[parts.length - 1] ?? "";
	if (parts.some((p) => p.startsWith(".") || p.startsWith("_")))
		return "hidden or work folder";
	if (/\.part\d*$|\.tar$|\.md5$|\.tmp$|\.crdownload$/i.test(name))
		return "transfer leftover";
	if (/^(thumbs\.db|desktop\.ini|icon\r?)$/i.test(name)) return "system file";
	if (packageExtension(name) === "zip") return "archive";
	return null;
}

export function planFile(path: string, curated: boolean): Plan {
	const ext = packageExtension(path);
	const mime = packageMime(path);
	const lower = path.toLowerCase();
	// The team's own recordings (Gameplay/<market takes>) always show (owner, 2026-12-30).
	const ownGameplay = /^gameplay\//i.test(path);
	if (VIDEO.has(ext))
		return { table: "motion", kind: "raw", mime, downloadOnly: curated && !ownGameplay, playable: ext !== "mov" };
	if (AUDIO.has(ext))
		return { table: "motion", kind: "audio", mime, downloadOnly: curated, playable: true };
	if (PROJECT.has(ext))
		return { table: "motion", kind: "project", mime, downloadOnly: true, playable: false };
	const name = lower.split("/").pop() ?? "";
	const dirs = lower.split("/").slice(0, -1).join("/");
	// Frames of a sequence or a sprite sheet: one animation, not dozens of pictures.
	const frames =
		/(^|[_\-\s.])\d{3,}\.(png|jpe?g|webp)$/.test(name) ||
		/(frames?|sequence|seq|spine|sprites?|atlas)(\/|$)/.test(dirs);
	const category = /logo/.test(lower)
		? "logo"
		: /charac/.test(lower)
			? "character"
			: "assets";
	return {
		table: "assets",
		category,
		mime,
		downloadOnly: curated || frames || !isPreviewableImage(mime),
	};
}

/** True when the game had any file before the drive import. */
async function isCurated(db: D1Database, gameId: string) {
	const row = await db
		.prepare(
			`SELECT
				(SELECT COUNT(*) FROM assets WHERE game_id = ?1 AND (package_path IS NULL OR package_path NOT LIKE 'Slot Gameplays/%')) +
				(SELECT COUNT(*) FROM motion_files WHERE game_id = ?1 AND (package_path IS NULL OR package_path NOT LIKE 'Slot Gameplays/%')) AS n`,
		)
		.bind(gameId)
		.first<{ n: number }>();
	return (row?.n ?? 0) > 0;
}

export async function isPresent(
	db: D1Database,
	gameId: string,
	path: string,
	size: number,
) {
	const packagePath = IMPORT_PREFIX + path;
	const row = await db
		.prepare(
			`SELECT
				(SELECT COUNT(*) FROM assets WHERE game_id = ?1 AND (byte_size = ?2 OR package_path = ?3)) +
				(SELECT COUNT(*) FROM motion_files WHERE game_id = ?1 AND (byte_size = ?2 OR package_path = ?3)) AS n`,
		)
		.bind(gameId, size, packagePath)
		.first<{ n: number }>();
	return (row?.n ?? 0) > 0;
}

async function readAll(stream: ReadableStream<Uint8Array>) {
	const chunks: Uint8Array[] = [];
	let total = 0;
	const reader = stream.getReader();
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		chunks.push(value);
		total += value.byteLength;
	}
	const out = new Uint8Array(total);
	let offset = 0;
	for (const c of chunks) {
		out.set(c, offset);
		offset += c.byteLength;
	}
	return out;
}

export async function importFile(
	db: D1Database,
	bucket: R2Bucket,
	input: {
		gameId: string;
		path: string;
		size: number;
		body: ReadableStream<Uint8Array>;
	},
	editor: string,
): Promise<Result<{ id: string | null; skipped?: string }>> {
	const skip = skipReason(input.path);
	if (skip) return ok({ id: null, skipped: skip });
	if (await isPresent(db, input.gameId, input.path, input.size))
		return ok({ id: null, skipped: "present" });
	const curated = await isCurated(db, input.gameId);
	const plan = planFile(input.path, curated);
	const filename = safeDownloadName(input.path.split("/").pop() || "file");
	let mime = plan.mime;
	let extension = packageExtension(filename) || "bin";
	let width: number | null = null;
	let height: number | null = null;
	let inline = false;
	let body: ReadableStream<Uint8Array> | Uint8Array = input.body;

	if (plan.table === "assets" && mime.startsWith("image/") && input.size <= MAX_INSPECT_BYTES) {
		const bytes = await readAll(input.body);
		body = bytes;
		const inspection = inspectUpload(bytes.subarray(0, 64 * 1024), filename);
		if (inspection.ok) {
			mime = inspection.mime;
			extension = inspection.extension;
			inline = inspection.previewable;
		}
		if (isPreviewableImage(mime)) {
			try {
				const meta = await sharp(bytes, { animated: false, limitInputPixels: false }).metadata();
				width = meta.width ?? null;
				height = meta.height ?? null;
			} catch {}
		}
	}

	const key = objectKeyFor(input.gameId, plan, extension);
	await stage(db, key, "drive import pending").run();
	let stored = 0;
	try {
		const object = await bucket.put(key, body, { httpMetadata: { contentType: mime } });
		stored = object?.size ?? 0;
	} catch (error) {
		await bestEffortDelete(db, bucket, [key]);
		throw error;
	}
	if (stored !== input.size) {
		await bestEffortDelete(db, bucket, [key]);
		return fail("validation", `${filename}: received ${stored} of ${input.size} bytes.`);
	}
	return registerImported(db, bucket, {
		gameId: input.gameId, path: input.path, size: input.size, key, plan, mime, filename, width, height, inline,
	}, editor);
}

function objectKeyFor(gameId: string, plan: Plan, extension: string) {
	return `${plan.table === "assets" ? "assets" : "motion"}/${gameId}/${newId()}.${extension}`;
}

/** Adds the row for an object already stored under `key` (staged), or removes the object on failure. */
async function registerImported(
	db: D1Database,
	bucket: R2Bucket,
	f: {
		gameId: string; path: string; size: number; key: string; plan: Plan; mime: string;
		filename: string; width: number | null; height: number | null; inline: boolean;
	},
	editor: string,
): Promise<Result<{ id: string | null; skipped?: string }>> {
	const { plan, key, mime, filename, width, height, inline } = f;
	const input = { gameId: f.gameId, path: f.path, size: f.size };
	const id = newId();
	const now = nowIso();
	const label = defaultLabel(filename);
	const packagePath = IMPORT_PREFIX + input.path;
	try {
		if (plan.table === "assets") {
			await db.batch([
				db
					.prepare(
						`INSERT INTO assets (id, game_id, category, display_label, object_key, original_filename, mime_type,
							byte_size, width, height, inline_preview, download_only, package_path, display_order,
							created_at, updated_at, updated_by, created_by)
						VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
							(SELECT COALESCE(MAX(display_order), 0) + 1 FROM assets WHERE game_id = ? AND category = ?),
							?, ?, ?, ?)`,
					)
					.bind(
						id, input.gameId, plan.category, label, key, filename, mime,
						input.size, width, height, inline ? 1 : 0, plan.downloadOnly ? 1 : 0, packagePath,
						input.gameId, plan.category, now, now, editor, editor,
					),
				unstage(db, key),
			]);
		} else {
			const preview = wantsWebmPreview(mime);
			await db.batch([
				db
					.prepare(
						`INSERT INTO motion_files (id, game_id, kind, display_label, object_key, original_filename,
							mime_type, byte_size, inline_playback, download_only, package_path, display_order,
							created_at, updated_at, updated_by, created_by, preview_status)
						VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
							(SELECT COALESCE(MAX(display_order), 0) + 1 FROM motion_files WHERE game_id = ? AND kind = ?),
							?, ?, ?, ?, ?)`,
					)
					.bind(
						id, input.gameId, plan.kind, label, key, filename, mime,
						input.size, plan.playable ? 1 : 0, plan.downloadOnly ? 1 : 0, packagePath,
						input.gameId, plan.kind, now, now, editor, editor,
						preview && !plan.downloadOnly ? "pending" : null,
					),
				unstage(db, key),
			]);
		}
	} catch (error) {
		await bestEffortDelete(db, bucket, [key]);
		throw error;
	}
	return ok({ id });
}

// ---------------------------------------------------------------------------
// Large files in parts: one request per part stays under the proxy's time
// limit. The client sends start, every part, then complete.

const KEY_PATTERN = /^(assets|motion)\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.[a-z0-9]+$/;

export async function startMultipart(
	db: D1Database,
	bucket: R2Bucket,
	input: { gameId: string; path: string; size: number },
): Promise<Result<{ key: string | null; upload: string | null; skipped?: string }>> {
	const skip = skipReason(input.path);
	if (skip) return ok({ key: null, upload: null, skipped: skip });
	if (await isPresent(db, input.gameId, input.path, input.size))
		return ok({ key: null, upload: null, skipped: "present" });
	const plan = planFile(input.path, await isCurated(db, input.gameId));
	const key = objectKeyFor(input.gameId, plan, packageExtension(input.path) || "bin");
	await stage(db, key, "drive import pending").run();
	const upload = await bucket.createMultipartUpload(key, { httpMetadata: { contentType: plan.mime } });
	return ok({ key, upload: upload.uploadId });
}

export async function uploadMultipartPart(
	bucket: R2Bucket,
	input: { gameId: string; key: string; upload: string; partNumber: number; body: ReadableStream<Uint8Array> },
) {
	if (!KEY_PATTERN.test(input.key) || input.key.split("/")[1] !== input.gameId)
		return fail("validation", "bad key");
	const bytes = await readAll(input.body);
	const part = await bucket.resumeMultipartUpload(input.key, input.upload).uploadPart(input.partNumber, bytes);
	return ok({ partNumber: part.partNumber, etag: part.etag });
}

export async function completeMultipart(
	db: D1Database,
	bucket: R2Bucket,
	input: {
		gameId: string; path: string; size: number; key: string; upload: string;
		parts: { partNumber: number; etag: string }[];
	},
	editor: string,
): Promise<Result<{ id: string | null; skipped?: string }>> {
	if (!KEY_PATTERN.test(input.key) || input.key.split("/")[1] !== input.gameId)
		return fail("validation", "bad key");
	const parts = [...input.parts].sort((a, b) => a.partNumber - b.partNumber);
	const object = await bucket.resumeMultipartUpload(input.key, input.upload).complete(parts);
	if (object.size !== input.size) {
		await bestEffortDelete(db, bucket, [input.key]);
		return fail("validation", `received ${object.size} of ${input.size} bytes`);
	}
	const plan = planFile(input.path, await isCurated(db, input.gameId));
	const filename = safeDownloadName(input.path.split("/").pop() || "file");
	return registerImported(db, bucket, {
		gameId: input.gameId, path: input.path, size: input.size, key: input.key, plan, mime: plan.mime,
		filename, width: null, height: null, inline: false,
	}, editor);
}

/** Adds an alias to an existing game so a drive folder name finds it. */
export async function addGameAlias(db: D1Database, slug: string, alias: string, editor: string) {
	const game = await db.prepare("SELECT id, aliases FROM games WHERE slug = ?").bind(slug).first<{ id: string; aliases: string }>();
	if (!game) return fail("not_found", "Game not found.");
	let aliases: string[] = [];
	try { aliases = JSON.parse(game.aliases || "[]"); } catch {}
	if (!aliases.includes(alias)) aliases.push(alias);
	await db.prepare("UPDATE games SET aliases = ?, revision = revision + 1, updated_at = ?, updated_by = ? WHERE id = ?")
		.bind(JSON.stringify(aliases), nowIso(), editor, game.id).run();
	return ok({ aliases });
}
