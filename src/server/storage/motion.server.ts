import { safeDownloadName } from "#/features/assets/files";
import {
	checkMotionName,
	expectedPartLength,
	inspectMotion,
	MOTION_PART_BYTES,
	type MotionKind,
	PREVIEW_SOURCE_MIME,
	partCount,
	wantsWebmPreview,
} from "#/features/motion/files";
import { CONFLICT_MESSAGE, fail, ok, type Result } from "#/lib/result";
import {
	clearGuards,
	guard,
	isGuardFailure,
	newId,
	nowIso,
} from "../db/util.server";
import {
	bestEffortDelete,
	defaultLabel,
	stage,
	unstage,
} from "./assets.server";

/**
 * Chunked uploads for large motion files. The Worker never holds a whole file:
 * the browser sends fixed-size parts that go straight into an R2 multipart
 * upload. The object key is staged in `storage_orphans` from the start, so an
 * abandoned or failed upload is cleaned up by the storage sweep, and the
 * `motion_files` row only appears once R2 holds the complete file.
 */

/** Uploads untouched for this long are aborted by the sweep. */
export const STALE_UPLOAD_MS = 24 * 60 * 60 * 1000;

interface UploadRow {
	id: string;
	r2_upload_id: string;
	object_key: string;
	game_id: string;
	kind: MotionKind;
	display_label: string;
	original_filename: string;
	byte_size: number;
	part_size: number;
	mime_type: string | null;
	inline_playback: number;
}

const getUpload = (db: D1Database, id: string) =>
	db
		.prepare("SELECT * FROM motion_uploads WHERE id = ?")
		.bind(id)
		.first<UploadRow>();

export async function startMotionUpload(
	db: D1Database,
	bucket: R2Bucket,
	input: {
		gameId: string;
		filename: string;
		byteSize: number;
		kind: MotionKind;
		label?: string;
	},
	editor: string,
	limits: { maxBytes: number; partSize?: number },
): Promise<Result<{ uploadId: string; partSize: number; partCount: number }>> {
	const partSize = limits.partSize ?? MOTION_PART_BYTES;
	const name = checkMotionName(input.filename, input.kind);
	if (!name.ok) return fail("validation", name.message);
	if (input.byteSize > limits.maxBytes) {
		return fail(
			"validation",
			`${input.filename} is larger than the ${Math.round(limits.maxBytes / 1024 / 1024 / 1024)} GiB limit.`,
		);
	}
	const game = await db
		.prepare("SELECT id FROM games WHERE id = ?")
		.bind(input.gameId)
		.first<{ id: string }>();
	if (!game) return fail("not_found", "Game not found.");

	const id = newId();
	const key = `motion/${input.gameId}/${newId()}.${name.extension}`;
	await stage(db, key, "motion upload pending").run();
	let multipart: R2MultipartUpload;
	try {
		multipart = await bucket.createMultipartUpload(key);
	} catch (error) {
		await db.batch([unstage(db, key)]);
		throw error;
	}
	await db
		.prepare(
			`INSERT INTO motion_uploads (id, r2_upload_id, object_key, game_id, kind, display_label,
				original_filename, byte_size, part_size, created_at, created_by)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		)
		.bind(
			id,
			multipart.uploadId,
			key,
			input.gameId,
			input.kind,
			input.label?.trim() || defaultLabel(input.filename),
			safeDownloadName(input.filename),
			input.byteSize,
			partSize,
			nowIso(),
			editor,
		)
		.run();
	return ok({
		uploadId: id,
		partSize,
		partCount: partCount(input.byteSize, partSize),
	});
}

export async function uploadMotionPart(
	db: D1Database,
	bucket: R2Bucket,
	input: { uploadId: string; partNumber: number; bytes: Uint8Array },
): Promise<Result<{ partNumber: number; etag: string }>> {
	const row = await getUpload(db, input.uploadId);
	if (!row) return fail("not_found", "Upload not found or already finished.");
	const expected = expectedPartLength(
		row.byte_size,
		row.part_size,
		input.partNumber,
	);
	if (expected === null) return fail("validation", "Invalid part number.");
	if (input.bytes.byteLength !== expected)
		return fail(
			"validation",
			"Part size doesn't match the declared file size.",
		);

	if (input.partNumber === 1) {
		const extension = row.object_key.split(".").pop() ?? "";
		const inspection = inspectMotion(input.bytes.subarray(0, 64), extension);
		if (!inspection.ok) {
			await abortMotionUpload(db, bucket, row.id);
			return fail(
				"validation",
				`${row.original_filename}: ${inspection.message}`,
			);
		}
		await db
			.prepare(
				"UPDATE motion_uploads SET mime_type = ?, inline_playback = ? WHERE id = ?",
			)
			.bind(inspection.mime, inspection.playable ? 1 : 0, row.id)
			.run();
	}
	const part = await bucket
		.resumeMultipartUpload(row.object_key, row.r2_upload_id)
		.uploadPart(input.partNumber, input.bytes);
	return ok({ partNumber: part.partNumber, etag: part.etag });
}

export async function completeMotionUpload(
	db: D1Database,
	bucket: R2Bucket,
	input: {
		uploadId: string;
		parts: { partNumber: number; etag: string }[];
	},
	editor: string,
): Promise<Result<{ id: string; preview: boolean }>> {
	const row = await getUpload(db, input.uploadId);
	if (!row) return fail("not_found", "Upload not found or already finished.");
	if (!row.mime_type)
		return fail("validation", "The first part hasn't been uploaded.");
	const count = partCount(row.byte_size, row.part_size);
	const numbers = new Set(input.parts.map((p) => p.partNumber));
	if (input.parts.length !== count || numbers.size !== count)
		return fail("validation", "Some parts are missing.");

	const parts = [...input.parts].sort((a, b) => a.partNumber - b.partNumber);
	const object = await bucket
		.resumeMultipartUpload(row.object_key, row.r2_upload_id)
		.complete(parts);
	if (object.size !== row.byte_size) {
		await abortMotionUpload(db, bucket, row.id);
		return fail("validation", "The uploaded file is incomplete. Try again.");
	}

	const id = newId();
	const now = nowIso();
	// A QuickTime file waits for its WebM preview (see motion-previews.server.ts).
	const preview = wantsWebmPreview(row.mime_type);
	await db.batch([
		db
			.prepare(
				`INSERT INTO motion_files (id, game_id, kind, display_label, object_key, original_filename,
					mime_type, byte_size, inline_playback, display_order, created_at, updated_at, updated_by, created_by,
					preview_status)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?,
					(SELECT COALESCE(MAX(display_order), 0) + 1 FROM motion_files WHERE game_id = ? AND kind = ?),
					?, ?, ?, ?, ?)`,
			)
			.bind(
				id,
				row.game_id,
				row.kind,
				row.display_label,
				row.object_key,
				row.original_filename,
				row.mime_type,
				row.byte_size,
				row.inline_playback,
				row.game_id,
				row.kind,
				now,
				now,
				editor,
				editor,
				preview ? "pending" : null,
			),
		db.prepare("DELETE FROM motion_uploads WHERE id = ?").bind(row.id),
		unstage(db, row.object_key),
	]);
	return ok({ id, preview });
}

/** Cancels an upload. Safe to call twice; the object key stays staged until removed. */
export async function abortMotionUpload(
	db: D1Database,
	bucket: R2Bucket,
	uploadId: string,
): Promise<Result> {
	const row = await getUpload(db, uploadId);
	if (!row) return ok();
	try {
		await bucket
			.resumeMultipartUpload(row.object_key, row.r2_upload_id)
			.abort();
	} catch {
		// Already completed or aborted in R2; the staged key is swept later.
	}
	await db.batch([
		db.prepare("DELETE FROM motion_uploads WHERE id = ?").bind(row.id),
	]);
	await bestEffortDelete(db, bucket, [row.object_key]);
	return ok();
}

export async function updateMotionFile(
	db: D1Database,
	input: { id: string; revision: number; kind: MotionKind; label: string },
	editor: string,
): Promise<Result> {
	const row = await db
		.prepare(
			"SELECT original_filename, revision FROM motion_files WHERE id = ?",
		)
		.bind(input.id)
		.first<{ original_filename: string; revision: number }>();
	if (!row) return fail("not_found", "File not found.");
	const name = checkMotionName(row.original_filename, input.kind);
	if (!name.ok) return fail("validation", name.message);
	try {
		await db.batch([
			guard(
				db,
				"EXISTS (SELECT 1 FROM motion_files WHERE id = ? AND revision = ?)",
				input.id,
				input.revision,
			),
			db
				.prepare(
					`UPDATE motion_files SET kind = ?, display_label = ?, revision = revision + 1,
						updated_at = ?, updated_by = ? WHERE id = ?`,
				)
				.bind(input.kind, input.label.trim(), nowIso(), editor, input.id),
			clearGuards(db),
		]);
	} catch (error) {
		if (isGuardFailure(error)) return fail("conflict", CONFLICT_MESSAGE);
		throw error;
	}
	return ok();
}

export async function deleteMotionFile(
	db: D1Database,
	bucket: R2Bucket,
	id: string,
): Promise<Result> {
	const row = await db
		.prepare("SELECT object_key, preview_key FROM motion_files WHERE id = ?")
		.bind(id)
		.first<{ object_key: string; preview_key: string | null }>();
	if (!row) return ok();
	// The WebM preview goes with the original. A preview still being made
	// is staged by the render Worker until its row points at it, so it is
	// swept once the row is gone.
	const keys = [row.object_key, ...(row.preview_key ? [row.preview_key] : [])];
	await db.batch([
		...keys.map((key) => stage(db, key, "motion file deleted")),
		db.prepare("DELETE FROM motion_files WHERE id = ?").bind(id),
	]);
	await bestEffortDelete(db, bucket, keys);
	return ok();
}

/**
 * Queues WebM previews for QuickTime files that have none or whose last try
 * failed: one file (`id`, a retry) or every such file (the admin backfill).
 * Returns how many were queued; the render Worker picks them up.
 */
export async function queueMotionPreviews(
	db: D1Database,
	opts: { id?: string } = {},
): Promise<number> {
	const result = await db
		.prepare(
			`UPDATE motion_files SET preview_status = 'pending', preview_error = NULL,
				preview_attempts = 0, preview_job = NULL, preview_started_at = NULL
			WHERE mime_type = ? AND preview_key IS NULL
				AND (preview_status IS NULL OR preview_status = 'failed')
				${opts.id ? "AND id = ?" : ""}`,
		)
		.bind(PREVIEW_SOURCE_MIME, ...(opts.id ? [opts.id] : []))
		.run();
	return result.meta.changes ?? 0;
}

/** Aborts uploads nobody finished within `STALE_UPLOAD_MS`; their keys are then swept. */
export async function abortStaleMotionUploads(
	db: D1Database,
	bucket: R2Bucket,
	now = Date.now(),
): Promise<number> {
	const cutoff = new Date(now - STALE_UPLOAD_MS).toISOString();
	const { results } = await db
		.prepare("SELECT id FROM motion_uploads WHERE created_at <= ? LIMIT 50")
		.bind(cutoff)
		.all<{ id: string }>();
	for (const { id } of results) await abortMotionUpload(db, bucket, id);
	return results.length;
}
