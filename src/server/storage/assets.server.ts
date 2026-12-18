import {
	type AssetCategory,
	BROWSER_PREVIEW_TYPES,
	inspectUpload,
	MAX_ICON_BYTES,
	safeDownloadName,
} from "#/features/assets/files";
import { CONFLICT_MESSAGE, fail, ok, type Result } from "#/lib/result";
import type { AssetRow } from "../db/content.server";
import {
	clearGuards,
	guard,
	isForeignKeyFailure,
	isGuardFailure,
	newId,
	nowIso,
} from "../db/util.server";
import { withAeCopies } from "./ae-footage.server";
import { shrinkPng } from "./png";

/**
 * D1 and R2 writes are not one transaction. Every new object key is first
 * registered in `storage_orphans` (staging), then written to R2, then
 * committed in a D1 batch that also un-registers it. Replaced or deleted keys
 * are registered as orphans in the same commit and removed from R2 afterwards.
 * Any failure therefore leaves either the previous working state or a
 * recorded orphan that `sweepStorageOrphans` can retry — never a record
 * pointing at a missing file, and never a lost original.
 */

export interface UploadLimits {
	maxBytes: number;
}

export const stage = (db: D1Database, key: string, reason: string) =>
	db
		.prepare(
			"INSERT INTO storage_orphans (object_key, reason, created_at) VALUES (?, ?, ?)",
		)
		.bind(key, reason, nowIso());

export const unstage = (db: D1Database, key: string) =>
	db.prepare("DELETE FROM storage_orphans WHERE object_key = ?").bind(key);

export async function bestEffortDelete(
	db: D1Database,
	bucket: R2Bucket,
	keys: string[],
) {
	if (keys.length === 0) return;
	try {
		// A WebM's After Effects copy (never recorded in a table) goes with it.
		await bucket.delete(withAeCopies(keys));
		await db.batch(keys.map((key) => unstage(db, key)));
	} catch {
		// The keys stay registered in storage_orphans for a later sweep.
	}
}

function checkFile(bytes: Uint8Array, filename: string, maxBytes: number) {
	if (bytes.byteLength === 0)
		return fail("validation", `${filename} is empty.`);
	if (bytes.byteLength > maxBytes) {
		return fail(
			"validation",
			`${filename} is larger than the ${Math.round(maxBytes / 1024 / 1024)} MiB limit.`,
		);
	}
	const inspection = inspectUpload(bytes, filename);
	if (!inspection.ok)
		return fail("validation", `${filename}: ${inspection.message}`);
	return inspection;
}

async function stageAndPut(
	db: D1Database,
	bucket: R2Bucket,
	key: string,
	bytes: Uint8Array,
	contentType: string,
	reason: string,
) {
	await stage(db, key, reason).run();
	try {
		await bucket.put(key, bytes, { httpMetadata: { contentType } });
	} catch (error) {
		await bestEffortDelete(db, bucket, [key]);
		throw error;
	}
}

export function defaultLabel(filename: string) {
	return (
		safeDownloadName(filename)
			.replace(/\.[^.]+$/, "")
			.slice(0, 200) || "Untitled"
	);
}

export async function uploadAsset(
	db: D1Database,
	bucket: R2Bucket,
	input: {
		gameId: string;
		category: AssetCategory;
		filename: string;
		bytes: Uint8Array;
		label?: string;
		width?: number | null;
		height?: number | null;
	},
	editor: string,
	limits: UploadLimits,
): Promise<Result<{ id: string }>> {
	const checked = checkFile(input.bytes, input.filename, limits.maxBytes);
	if (!checked.ok) return checked;
	const id = newId();
	const key = `assets/${input.gameId}/${newId()}.${checked.extension}`;
	await stageAndPut(
		db,
		bucket,
		key,
		input.bytes,
		checked.mime,
		"upload pending",
	);
	const now = nowIso();
	try {
		await db.batch([
			db
				.prepare(
					`INSERT INTO assets (id, game_id, category, display_label, object_key, original_filename, mime_type,
						byte_size, width, height, inline_preview, display_order, created_at, updated_at, updated_by, created_by)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
						(SELECT COALESCE(MAX(display_order), 0) + 1 FROM assets WHERE game_id = ? AND category = ?),
						?, ?, ?, ?)`,
				)
				.bind(
					id,
					input.gameId,
					input.category,
					input.label?.trim() || defaultLabel(input.filename),
					key,
					safeDownloadName(input.filename),
					checked.mime,
					input.bytes.byteLength,
					input.width ?? null,
					input.height ?? null,
					checked.previewable ? 1 : 0,
					input.gameId,
					input.category,
					now,
					now,
					editor,
					editor,
				),
			unstage(db, key),
		]);
	} catch (error) {
		await bestEffortDelete(db, bucket, [key]);
		if (isForeignKeyFailure(error)) return fail("not_found", "Game not found.");
		throw error;
	}
	return ok({ id });
}

async function getAssetRow(db: D1Database, id: string) {
	return db
		.prepare("SELECT * FROM assets WHERE id = ?")
		.bind(id)
		.first<AssetRow>();
}

export async function replaceAssetFile(
	db: D1Database,
	bucket: R2Bucket,
	input: {
		assetId: string;
		revision: number;
		filename: string;
		bytes: Uint8Array;
		width?: number | null;
		height?: number | null;
	},
	editor: string,
	limits: UploadLimits,
): Promise<Result> {
	const row = await getAssetRow(db, input.assetId);
	if (!row) return fail("not_found", "Asset not found.");
	if (row.revision !== input.revision)
		return fail("conflict", CONFLICT_MESSAGE);
	const checked = checkFile(input.bytes, input.filename, limits.maxBytes);
	if (!checked.ok) return checked;

	const key = `assets/${row.game_id}/${newId()}.${checked.extension}`;
	await stageAndPut(
		db,
		bucket,
		key,
		input.bytes,
		checked.mime,
		"replacement pending",
	);
	// The old derivative described the old original, so it is retired too.
	const retired = [
		row.object_key,
		...(row.preview_key ? [row.preview_key] : []),
	];
	try {
		await db.batch([
			guard(
				db,
				"EXISTS (SELECT 1 FROM assets WHERE id = ? AND revision = ?)",
				row.id,
				input.revision,
			),
			...retired.map((k) => stage(db, k, "replaced")),
			db
				.prepare(
					`UPDATE assets SET object_key = ?, original_filename = ?, mime_type = ?, byte_size = ?,
						width = ?, height = ?, inline_preview = ?, preview_key = NULL, preview_mime_type = NULL,
						package_path = NULL, revision = revision + 1, updated_at = ?, updated_by = ?
					WHERE id = ?`,
				)
				.bind(
					key,
					safeDownloadName(input.filename),
					checked.mime,
					input.bytes.byteLength,
					input.width ?? null,
					input.height ?? null,
					checked.previewable ? 1 : 0,
					nowIso(),
					editor,
					row.id,
				),
			unstage(db, key),
			clearGuards(db),
		]);
	} catch (error) {
		await bestEffortDelete(db, bucket, [key]);
		if (isGuardFailure(error)) return fail("conflict", CONFLICT_MESSAGE);
		throw error;
	}
	await bestEffortDelete(db, bucket, retired);
	return ok();
}

export async function setAssetPreview(
	db: D1Database,
	bucket: R2Bucket,
	input: {
		assetId: string;
		revision: number;
		filename: string;
		bytes: Uint8Array;
	},
	editor: string,
	limits: UploadLimits,
): Promise<Result> {
	const row = await getAssetRow(db, input.assetId);
	if (!row) return fail("not_found", "Asset not found.");
	if (row.revision !== input.revision)
		return fail("conflict", CONFLICT_MESSAGE);
	const checked = checkFile(input.bytes, input.filename, limits.maxBytes);
	if (!checked.ok) return checked;
	if (
		!checked.previewable ||
		checked.mime === "image/svg+xml" ||
		!BROWSER_PREVIEW_TYPES.has(checked.mime)
	) {
		return fail(
			"validation",
			"Preview images must be PNG, JPEG, WebP, AVIF, or GIF.",
		);
	}
	const key = `previews/${row.game_id}/${newId()}.${checked.extension}`;
	await stageAndPut(
		db,
		bucket,
		key,
		input.bytes,
		checked.mime,
		"preview pending",
	);
	const retired = row.preview_key ? [row.preview_key] : [];
	try {
		await db.batch([
			guard(
				db,
				"EXISTS (SELECT 1 FROM assets WHERE id = ? AND revision = ?)",
				row.id,
				input.revision,
			),
			...retired.map((k) => stage(db, k, "preview replaced")),
			db
				.prepare(
					`UPDATE assets SET preview_key = ?, preview_mime_type = ?, revision = revision + 1,
						updated_at = ?, updated_by = ? WHERE id = ?`,
				)
				.bind(key, checked.mime, nowIso(), editor, row.id),
			unstage(db, key),
			clearGuards(db),
		]);
	} catch (error) {
		await bestEffortDelete(db, bucket, [key]);
		if (isGuardFailure(error)) return fail("conflict", CONFLICT_MESSAGE);
		throw error;
	}
	await bestEffortDelete(db, bucket, retired);
	return ok();
}

export async function deleteAsset(
	db: D1Database,
	bucket: R2Bucket,
	assetId: string,
): Promise<Result> {
	const row = await getAssetRow(db, assetId);
	if (!row) return ok();
	const keys = [row.object_key, ...(row.preview_key ? [row.preview_key] : [])];
	await db.batch([
		...keys.map((k) => stage(db, k, "asset deleted")),
		db.prepare("DELETE FROM assets WHERE id = ?").bind(assetId),
	]);
	await bestEffortDelete(db, bucket, keys);
	return ok();
}

export async function setGameIcon(
	db: D1Database,
	bucket: R2Bucket,
	input: { gameId: string; filename: string; bytes: Uint8Array },
	editor: string,
): Promise<Result> {
	const checked = checkFile(input.bytes, input.filename, MAX_ICON_BYTES);
	if (!checked.ok) return checked;
	if (!checked.previewable) {
		return fail(
			"validation",
			"Icons must be a PNG, JPEG, WebP, AVIF, GIF, or simple SVG image.",
		);
	}
	const game = await db
		.prepare("SELECT icon_key, logo_key FROM games WHERE id = ?")
		.bind(input.gameId)
		.first<{ icon_key: string | null; logo_key: string | null }>();
	if (!game) return fail("not_found", "Game not found.");
	const key = `icons/${input.gameId}/${newId()}.${checked.extension}`;
	await stageAndPut(db, bucket, key, input.bytes, checked.mime, "icon pending");
	// A separately rendered page logo would no longer match the new
	// thumbnail, so it is retired; the page then falls back to the thumbnail.
	const retired = [game.icon_key, game.logo_key].filter(
		(k): k is string => k !== null,
	);
	try {
		await db.batch([
			guard(
				db,
				"EXISTS (SELECT 1 FROM games WHERE id = ? AND icon_key IS ? AND logo_key IS ?)",
				input.gameId,
				game.icon_key,
				game.logo_key,
			),
			...retired.map((k) => stage(db, k, "icon replaced")),
			db
				.prepare(
					`UPDATE games SET icon_key = ?, icon_content_type = ?, logo_key = NULL, logo_content_type = NULL,
						revision = revision + 1, updated_at = ?, updated_by = ?
					WHERE id = ?`,
				)
				.bind(key, checked.mime, nowIso(), editor, input.gameId),
			unstage(db, key),
			clearGuards(db),
		]);
	} catch (error) {
		await bestEffortDelete(db, bucket, [key]);
		if (isGuardFailure(error)) return fail("conflict", CONFLICT_MESSAGE);
		throw error;
	}
	await bestEffortDelete(db, bucket, retired);
	return ok();
}

export async function removeGameIcon(
	db: D1Database,
	bucket: R2Bucket,
	gameId: string,
	editor: string,
): Promise<Result> {
	const game = await db
		.prepare("SELECT icon_key, logo_key FROM games WHERE id = ?")
		.bind(gameId)
		.first<{ icon_key: string | null; logo_key: string | null }>();
	const keys = [game?.icon_key, game?.logo_key].filter((k): k is string =>
		Boolean(k),
	);
	if (keys.length === 0) return ok();
	await db.batch([
		...keys.map((k) => stage(db, k, "icon removed")),
		db
			.prepare(
				`UPDATE games SET icon_key = NULL, icon_content_type = NULL, logo_key = NULL, logo_content_type = NULL,
					revision = revision + 1, updated_at = ?, updated_by = ?
				WHERE id = ?`,
			)
			.bind(nowIso(), editor, gameId),
	]);
	await bestEffortDelete(db, bucket, keys);
	return ok();
}

/** Retries cleanup of orphaned objects. Recent rows may be in-flight uploads. */
export async function sweepStorageOrphans(
	db: D1Database,
	bucket: R2Bucket,
	opts: { olderThanMs?: number } = {},
): Promise<number> {
	const cutoff = new Date(
		Date.now() - (opts.olderThanMs ?? 60 * 60 * 1000),
	).toISOString();
	const { results } = await db
		.prepare(
			`SELECT o.object_key FROM storage_orphans o
			WHERE o.created_at <= ?
				AND NOT EXISTS (SELECT 1 FROM assets a WHERE a.object_key = o.object_key OR a.preview_key = o.object_key)
				AND NOT EXISTS (SELECT 1 FROM games g WHERE g.icon_key = o.object_key OR g.logo_key = o.object_key)
				AND NOT EXISTS (SELECT 1 FROM motion_files m WHERE m.object_key = o.object_key OR m.preview_key = o.object_key)
				AND NOT EXISTS (SELECT 1 FROM motion_uploads u WHERE u.object_key = o.object_key)
				AND NOT EXISTS (SELECT 1 FROM brand_file_uploads bu WHERE bu.object_key = o.object_key)
				AND NOT EXISTS (SELECT 1 FROM brand_files b WHERE b.object_key = o.object_key)
				AND NOT EXISTS (SELECT 1 FROM compliance_files c WHERE c.object_key = o.object_key)
				AND NOT EXISTS (SELECT 1 FROM campaign_jobs j WHERE j.object_key = o.object_key)
				AND NOT EXISTS (SELECT 1 FROM campaign_slots s WHERE s.object_key = o.object_key OR s.cutout_key = o.object_key)
				AND NOT EXISTS (SELECT 1 FROM campaign_renders r WHERE r.object_key = o.object_key)
			LIMIT 100`,
		)
		.bind(cutoff)
		.all<{ object_key: string }>();
	const keys = results.map((r) => r.object_key);
	if (keys.length === 0) return 0;
	await bucket.delete(withAeCopies(keys));
	await db.batch(keys.map((key) => unstage(db, key)));
	return keys.length;
}

/** Image types the image and video models take as references. */
const REFERENCE_IMAGE_TYPES = new Set([
	"image/png",
	"image/jpeg",
	"image/webp",
]);
/** The long side of the copy made for an oversized image. */
const SMALL_SIDE = 2048;
/** Larger than this on either side, an original goes as its smaller copy. */
const MAX_REFERENCE_SIDE = 4096;

/**
 * A game image small enough to send to a model: the original when it fits,
 * else its preview, else a preview made now by shrinking the PNG (a
 * 3951x11864 character of 21 MB, 2026-10-15) and kept, so the Library shows
 * it too. Null when there is nothing small enough (a large JPEG or PSD
 * without a preview).
 */
export async function referenceImage(
	db: D1Database,
	bucket: R2Bucket,
	assetId: string,
	gameId: string,
	maxBytes: number,
): Promise<{ bytes: Uint8Array; mime: string } | null> {
	const asset = await db
		.prepare(
			`SELECT game_id, object_key, mime_type, byte_size, width, height, preview_key,
				preview_mime_type FROM assets WHERE id = ? AND game_id = ?`,
		)
		.bind(assetId, gameId)
		.first<{
			game_id: string;
			object_key: string;
			mime_type: string;
			byte_size: number;
			width: number | null;
			height: number | null;
			preview_key: string | null;
			preview_mime_type: string | null;
		}>();
	if (!asset) return null;
	const read = async (key: string) => {
		const object = await bucket.get(key);
		return object ? new Uint8Array(await object.arrayBuffer()) : null;
	};
	const fits =
		REFERENCE_IMAGE_TYPES.has(asset.mime_type) &&
		asset.byte_size <= maxBytes &&
		Math.max(asset.width ?? 0, asset.height ?? 0) <= MAX_REFERENCE_SIDE;
	if (fits) {
		const bytes = await read(asset.object_key);
		return bytes ? { bytes, mime: asset.mime_type } : null;
	}
	if (
		asset.preview_key &&
		asset.preview_mime_type &&
		REFERENCE_IMAGE_TYPES.has(asset.preview_mime_type)
	) {
		const bytes = await read(asset.preview_key);
		if (bytes && bytes.byteLength <= maxBytes)
			return { bytes, mime: asset.preview_mime_type };
	}
	if (asset.mime_type !== "image/png") return null;
	const original = await read(asset.object_key);
	const small = original && (await shrinkPng(original, SMALL_SIDE));
	if (!small || small.bytes.byteLength > maxBytes) return null;
	// Kept as the asset's preview unless someone set one meanwhile.
	const key = `previews/${asset.game_id}/${newId()}.png`;
	await stageAndPut(
		db,
		bucket,
		key,
		small.bytes,
		"image/png",
		"preview pending",
	);
	const saved = await db
		.prepare(
			"UPDATE assets SET preview_key = ?, preview_mime_type = 'image/png' WHERE id = ? AND preview_key IS NULL",
		)
		.bind(key, assetId)
		.run();
	if (saved.meta.changes === 1) await unstage(db, key).run();
	else await bestEffortDelete(db, bucket, [key]);
	return { bytes: small.bytes, mime: "image/png" };
}
