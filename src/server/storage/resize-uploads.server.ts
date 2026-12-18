import { safeDownloadName } from "#/features/assets/files";
import {
	expectedPartLength,
	extensionOf,
	inspectMotion,
	MOTION_PART_BYTES,
	partCount,
} from "#/features/motion/files";
import { nameFromFile } from "#/features/resizer/schemas";
import { fail, ok, type Result } from "#/lib/result";
import { newId, nowIso } from "../db/util.server";
import { bestEffortDelete, stage, unstage } from "./assets.server";

/**
 * A Resizer video, uploaded in parts like the library's motion files: the
 * browser sends fixed-size parts straight into an R2 multipart upload, the
 * key is staged in `storage_orphans` from the start, and the `resizes` row
 * appears only once R2 holds the whole file. MP4 and WebM only: the editor
 * plays the upload in the browser (MOV comes with its WebM preview later).
 */

const VIDEO_EXTENSIONS = new Set(["mp4", "m4v", "webm"]);
/** Browser-playable types the first part's bytes must show. */
const PLAYABLE = new Set(["video/mp4", "video/webm"]);

interface UploadRow {
	id: string;
	r2_upload_id: string;
	object_key: string;
	game_id: string | null;
	original_filename: string;
	byte_size: number;
	part_size: number;
	mime_type: string | null;
	width: number;
	height: number;
	duration_ms: number;
}

const getUpload = (db: D1Database, id: string) =>
	db
		.prepare("SELECT * FROM resize_uploads WHERE id = ?")
		.bind(id)
		.first<UploadRow>();

export async function startResizeUpload(
	db: D1Database,
	bucket: R2Bucket,
	input: {
		filename: string;
		byteSize: number;
		gameId: string | null;
		width: number;
		height: number;
		durationMs: number;
	},
	editor: string,
	limits: { maxBytes: number; partSize?: number },
): Promise<Result<{ uploadId: string; partSize: number; partCount: number }>> {
	const partSize = limits.partSize ?? MOTION_PART_BYTES;
	const extension = extensionOf(input.filename);
	if (!VIDEO_EXTENSIONS.has(extension))
		return fail(
			"validation",
			`${input.filename}: upload an MP4 or WebM video. Export a MOV as MP4 (H.264) first.`,
		);
	if (input.byteSize > limits.maxBytes)
		return fail(
			"validation",
			`${input.filename} is larger than the ${Math.round(limits.maxBytes / 1024 / 1024 / 1024)} GiB limit.`,
		);
	if (input.gameId) {
		const game = await db
			.prepare("SELECT 1 AS ok FROM games WHERE id = ?")
			.bind(input.gameId)
			.first();
		if (!game) return fail("validation", "That game isn't in the library.");
	}
	const id = newId();
	const key = `resizes/uploads/${id}/source.${extension === "webm" ? "webm" : "mp4"}`;
	await stage(db, key, "resize upload pending").run();
	let multipart: R2MultipartUpload;
	try {
		multipart = await bucket.createMultipartUpload(key);
	} catch (error) {
		await db.batch([unstage(db, key)]);
		throw error;
	}
	await db
		.prepare(
			`INSERT INTO resize_uploads (id, r2_upload_id, object_key, game_id, original_filename, byte_size,
				part_size, width, height, duration_ms, created_at, created_by)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		)
		.bind(
			id,
			multipart.uploadId,
			key,
			input.gameId,
			safeDownloadName(input.filename),
			input.byteSize,
			partSize,
			input.width,
			input.height,
			input.durationMs,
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

export async function uploadResizePart(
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
		if (!inspection.ok || !PLAYABLE.has(inspection.mime)) {
			await abortResizeUpload(db, bucket, row.id);
			return fail(
				"validation",
				`${row.original_filename}: ${inspection.ok ? "this is a QuickTime file. Export it as MP4 (H.264) or WebM." : inspection.message}`,
			);
		}
		await db
			.prepare("UPDATE resize_uploads SET mime_type = ? WHERE id = ?")
			.bind(inspection.mime, row.id)
			.run();
	}
	const part = await bucket
		.resumeMultipartUpload(row.object_key, row.r2_upload_id)
		.uploadPart(input.partNumber, input.bytes);
	return ok({ partNumber: part.partNumber, etag: part.etag });
}

/** Finishes the upload and makes the resize. */
export async function completeResizeUpload(
	db: D1Database,
	bucket: R2Bucket,
	input: {
		uploadId: string;
		parts: { partNumber: number; etag: string }[];
	},
	editor: string,
): Promise<Result<{ id: string }>> {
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
		await abortResizeUpload(db, bucket, row.id);
		return fail("validation", "The uploaded file is incomplete. Try again.");
	}
	// A game deleted meanwhile leaves the resize without one.
	const game = row.game_id
		? await db
				.prepare("SELECT id FROM games WHERE id = ?")
				.bind(row.game_id)
				.first<{ id: string }>()
		: null;
	const id = newId();
	const now = nowIso();
	await db.batch([
		db
			.prepare(
				`INSERT INTO resizes (id, kind, name, game_id, object_key, original_filename, mime_type,
					byte_size, width, height, duration_ms, created_at, created_by, updated_at, updated_by)
				VALUES (?, 'video', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			)
			.bind(
				id,
				nameFromFile(row.original_filename),
				game?.id ?? null,
				row.object_key,
				row.original_filename,
				row.mime_type,
				row.byte_size,
				row.width,
				row.height,
				row.duration_ms,
				now,
				editor,
				now,
				editor,
			),
		db.prepare("DELETE FROM resize_uploads WHERE id = ?").bind(row.id),
		unstage(db, row.object_key),
	]);
	return ok({ id });
}

/** Cancels an upload. Safe to call twice. */
export async function abortResizeUpload(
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
	await db
		.prepare("DELETE FROM resize_uploads WHERE id = ?")
		.bind(row.id)
		.run();
	await bestEffortDelete(db, bucket, [row.object_key]);
	return ok();
}
