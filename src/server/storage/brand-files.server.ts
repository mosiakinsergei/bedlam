import { formatBytes, safeDownloadName } from "#/features/assets/files";
import {
	type ArtworkKind,
	BRAND_FILE_KINDS,
	BRAND_FILE_LABELS,
	type BrandFileKind,
	inspectBrandFile,
	isChunkedBrandVideo,
	SINGLE_BRAND_FILE_KINDS,
	storedKind,
} from "#/features/automation/brand-files";
import {
	expectedPartLength,
	extensionOf,
	MOTION_PART_BYTES,
	partCount,
} from "#/features/motion/files";
import { CONFLICT_MESSAGE, fail, ok, type Result } from "#/lib/result";
import {
	clearGuards,
	guard,
	isForeignKeyFailure,
	isGuardFailure,
	newId,
	nowIso,
	unlessMissing,
} from "../db/util.server";
import {
	bestEffortDelete,
	defaultLabel,
	stage,
	unstage,
} from "./assets.server";
import { STALE_UPLOAD_MS } from "./motion.server";

/**
 * Brand kit files and market compliance badges follow the same staging
 * pattern as game assets: the key is staged before the R2 write and
 * un-staged in the D1 commit, so a failure leaves either the previous file or
 * a recorded orphan for the sweep.
 */

interface Owner {
	table: "brand_files" | "compliance_files";
	column: "brand_id" | "market_id";
	ownerTable: "brands" | "markets";
	id: string;
	keyPrefix: string;
	notFound: string;
}

const brandOwner = (brandId: string): Owner => ({
	table: "brand_files",
	column: "brand_id",
	ownerTable: "brands",
	id: brandId,
	keyPrefix: `brands/${brandId}`,
	notFound: "Brand not found.",
});

const marketOwner = (marketId: string): Owner => ({
	table: "compliance_files",
	column: "market_id",
	ownerTable: "markets",
	id: marketId,
	keyPrefix: `compliance/${marketId}`,
	notFound: "Market not found.",
});

interface FileInput {
	filename: string;
	bytes: Uint8Array;
	label?: string;
	width?: number | null;
	height?: number | null;
}

async function storeFile(
	db: D1Database,
	bucket: R2Bucket,
	owner: Owner,
	kind: ArtworkKind,
	input: FileInput,
	editor: string,
	limits: { maxBytes: number },
	replace: boolean,
): Promise<Result<{ id: string }>> {
	const { bytes, filename } = input;
	if (bytes.byteLength === 0)
		return fail("validation", `${filename} is empty.`);
	if (bytes.byteLength > limits.maxBytes)
		return fail(
			"validation",
			`${filename} is larger than the ${Math.round(limits.maxBytes / 1024 / 1024)} MiB limit.`,
		);
	const inspection = inspectBrandFile(bytes, filename, kind);
	if (!inspection.ok)
		return fail("validation", `${filename}: ${inspection.message}`);

	const exists = await db
		.prepare(`SELECT 1 AS ok FROM ${owner.ownerTable} WHERE id = ?`)
		.bind(owner.id)
		.first();
	if (!exists) return fail("not_found", owner.notFound);

	const id = newId();
	const key = `${owner.keyPrefix}/${newId()}.${inspection.extension}`;
	await stage(db, key, "file upload pending").run();
	try {
		await bucket.put(key, bytes, {
			httpMetadata: { contentType: inspection.mime },
		});
	} catch (error) {
		await bestEffortDelete(db, bucket, [key]);
		throw error;
	}
	const image = inspection.family === "image";
	await commitFile(
		db,
		bucket,
		owner,
		kind,
		{
			id,
			key,
			label: input.label?.trim() || defaultLabel(filename),
			filename: safeDownloadName(filename),
			mime: inspection.mime,
			byteSize: bytes.byteLength,
			width: image ? (input.width ?? null) : null,
			height: image ? (input.height ?? null) : null,
			inline: inspection.inline,
		},
		editor,
		replace,
	);
	return ok({ id });
}

interface StoredObject {
	id: string;
	key: string;
	label: string;
	filename: string;
	mime: string;
	byteSize: number;
	width: number | null;
	height: number | null;
	inline: boolean;
}

/**
 * Records an object that R2 already holds under a staged key, un-stages it,
 * and (for single-file kinds) stages and removes the file it replaces.
 */
async function commitFile(
	db: D1Database,
	bucket: R2Bucket,
	owner: Owner,
	kind: ArtworkKind,
	file: StoredObject,
	editor: string,
	replace: boolean,
	extra: D1PreparedStatement[] = [],
) {
	const stored = storedKind(kind);
	// Only brand_files has the variant (0012) and purpose (0041) columns.
	const brandFiles = owner.table === "brand_files";
	const variantColumn = brandFiles ? ", variant, purpose" : "";
	const variantValue = brandFiles ? ", ?, ?" : "";
	// A single-file kind replaces only rows of the same kind as the app knows
	// it: the free spins icon and the offer box are both stored as badges.
	const previous = replace
		? await db
				.prepare(
					`SELECT id, object_key FROM ${owner.table} WHERE ${owner.column} = ? AND kind = ?${brandFiles ? " AND purpose IS ?" : ""}`,
				)
				.bind(owner.id, stored.kind, ...(brandFiles ? [stored.purpose] : []))
				.all<{ id: string; object_key: string }>()
		: { results: [] };

	const now = nowIso();
	await db.batch([
		db
			.prepare(
				`INSERT INTO ${owner.table} (id, ${owner.column}, kind, display_label, object_key, original_filename,
					mime_type, byte_size, width, height, inline_preview, display_order, created_at, updated_at, updated_by${variantColumn})
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
					(SELECT COALESCE(MAX(display_order), 0) + 1 FROM ${owner.table} WHERE ${owner.column} = ? AND kind = ?),
					?, ?, ?${variantValue})`,
			)
			.bind(
				file.id,
				owner.id,
				stored.kind,
				file.label,
				file.key,
				file.filename,
				file.mime,
				file.byteSize,
				file.width,
				file.height,
				file.inline ? 1 : 0,
				owner.id,
				stored.kind,
				now,
				now,
				editor,
				...(brandFiles ? [stored.variant, stored.purpose] : []),
			),
		unstage(db, file.key),
		...extra,
		...previous.results.flatMap((row) => [
			stage(db, row.object_key, "file replaced"),
			db.prepare(`DELETE FROM ${owner.table} WHERE id = ?`).bind(row.id),
		]),
	]);
	await bestEffortDelete(
		db,
		bucket,
		previous.results.map((r) => r.object_key),
	);
}

async function renameFile(
	db: D1Database,
	table: Owner["table"],
	input: { id: string; revision: number; label: string },
	editor: string,
): Promise<Result> {
	try {
		await db.batch([
			guard(
				db,
				`EXISTS (SELECT 1 FROM ${table} WHERE id = ? AND revision = ?)`,
				input.id,
				input.revision,
			),
			db
				.prepare(
					`UPDATE ${table} SET display_label = ?, revision = revision + 1,
						updated_at = ?, updated_by = ? WHERE id = ?`,
				)
				.bind(input.label.trim(), nowIso(), editor, input.id),
			clearGuards(db),
		]);
	} catch (error) {
		if (isGuardFailure(error)) return fail("conflict", CONFLICT_MESSAGE);
		throw error;
	}
	return ok();
}

async function removeFile(
	db: D1Database,
	bucket: R2Bucket,
	table: Owner["table"],
	id: string,
	usedBy: string[],
): Promise<Result> {
	const row = await db
		.prepare(`SELECT object_key FROM ${table} WHERE id = ?`)
		.bind(id)
		.first<{ object_key: string }>();
	if (!row) return ok();
	if (usedBy.length > 0)
		return fail(
			"in_use",
			"This file is still used. Change those first.",
			usedBy,
		);
	try {
		await db.batch([
			stage(db, row.object_key, "file deleted"),
			db.prepare(`DELETE FROM ${table} WHERE id = ?`).bind(id),
		]);
	} catch (error) {
		if (isForeignKeyFailure(error))
			return fail("in_use", "This file is still used.");
		throw error;
	}
	await bestEffortDelete(db, bucket, [row.object_key]);
	return ok();
}

// Brand kit files ------------------------------------------------------------

export function uploadBrandFile(
	db: D1Database,
	bucket: R2Bucket,
	input: FileInput & { brandId: string; kind: BrandFileKind },
	editor: string,
	limits: { maxBytes: number },
) {
	if (!BRAND_FILE_KINDS.includes(input.kind))
		return Promise.resolve(fail("validation", "Choose a file type."));
	// Logos and the app screen hold one file; a new upload replaces it.
	return storeFile(
		db,
		bucket,
		brandOwner(input.brandId),
		input.kind,
		input,
		editor,
		limits,
		SINGLE_BRAND_FILE_KINDS.has(input.kind),
	);
}

// Chunked brand kit videos ------------------------------------------------------

/**
 * Reference ads and app screen recordings can be larger than one request can
 * carry, so they upload in parts like motion files: the browser sends
 * fixed-size parts straight into an R2 multipart upload, the key stays staged
 * until the brand_files row exists, and stale uploads are aborted by the sweep.
 */

interface BrandUploadRow {
	id: string;
	r2_upload_id: string;
	object_key: string;
	brand_id: string;
	kind: BrandFileKind;
	display_label: string;
	original_filename: string;
	byte_size: number;
	part_size: number;
	mime_type: string | null;
	inline_playback: number;
}

const getBrandUpload = (db: D1Database, id: string) =>
	db
		.prepare("SELECT * FROM brand_file_uploads WHERE id = ?")
		.bind(id)
		.first<BrandUploadRow>();

export async function startBrandVideoUpload(
	db: D1Database,
	bucket: R2Bucket,
	input: {
		brandId: string;
		filename: string;
		byteSize: number;
		kind: BrandFileKind;
		label?: string;
	},
	editor: string,
	limits: { maxBytes: number; partSize?: number },
): Promise<Result<{ uploadId: string; partSize: number; partCount: number }>> {
	const partSize = limits.partSize ?? MOTION_PART_BYTES;
	if (!BRAND_FILE_KINDS.includes(input.kind))
		return fail("validation", "Choose a file type.");
	if (!isChunkedBrandVideo(input.filename, input.kind))
		return fail(
			"validation",
			`${input.filename}: ${BRAND_FILE_LABELS[input.kind]} videos must be MP4 or WebM.`,
		);
	if (input.byteSize > limits.maxBytes)
		return fail(
			"validation",
			`${input.filename} is larger than the ${formatBytes(limits.maxBytes)} limit.`,
		);
	const brand = await db
		.prepare("SELECT id FROM brands WHERE id = ?")
		.bind(input.brandId)
		.first<{ id: string }>();
	if (!brand) return fail("not_found", "Brand not found.");

	const id = newId();
	const key = `brands/${input.brandId}/${newId()}.${extensionOf(input.filename)}`;
	await stage(db, key, "brand video upload pending").run();
	let multipart: R2MultipartUpload;
	try {
		multipart = await bucket.createMultipartUpload(key);
	} catch (error) {
		await db.batch([unstage(db, key)]);
		throw error;
	}
	await db
		.prepare(
			`INSERT INTO brand_file_uploads (id, r2_upload_id, object_key, brand_id, kind, display_label,
				original_filename, byte_size, part_size, created_at, created_by)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		)
		.bind(
			id,
			multipart.uploadId,
			key,
			input.brandId,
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

export async function uploadBrandVideoPart(
	db: D1Database,
	bucket: R2Bucket,
	input: { uploadId: string; partNumber: number; bytes: Uint8Array },
): Promise<Result<{ partNumber: number; etag: string }>> {
	const row = await getBrandUpload(db, input.uploadId);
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
		const inspection = inspectBrandFile(
			input.bytes.subarray(0, 64),
			row.original_filename,
			row.kind,
		);
		if (!inspection.ok || inspection.family !== "video") {
			await abortBrandVideoUpload(db, bucket, row.id);
			return fail(
				"validation",
				`${row.original_filename}: ${inspection.ok ? "not a video." : inspection.message}`,
			);
		}
		await db
			.prepare(
				"UPDATE brand_file_uploads SET mime_type = ?, inline_playback = ? WHERE id = ?",
			)
			.bind(inspection.mime, inspection.inline ? 1 : 0, row.id)
			.run();
	}
	const part = await bucket
		.resumeMultipartUpload(row.object_key, row.r2_upload_id)
		.uploadPart(input.partNumber, input.bytes);
	return ok({ partNumber: part.partNumber, etag: part.etag });
}

export async function completeBrandVideoUpload(
	db: D1Database,
	bucket: R2Bucket,
	input: {
		uploadId: string;
		parts: { partNumber: number; etag: string }[];
	},
	editor: string,
): Promise<Result<{ id: string }>> {
	const row = await getBrandUpload(db, input.uploadId);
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
		await abortBrandVideoUpload(db, bucket, row.id);
		return fail("validation", "The uploaded file is incomplete. Try again.");
	}

	const id = newId();
	await commitFile(
		db,
		bucket,
		brandOwner(row.brand_id),
		row.kind,
		{
			id,
			key: row.object_key,
			label: row.display_label,
			filename: row.original_filename,
			mime: row.mime_type,
			byteSize: row.byte_size,
			width: null,
			height: null,
			inline: row.inline_playback === 1,
		},
		editor,
		SINGLE_BRAND_FILE_KINDS.has(row.kind),
		[db.prepare("DELETE FROM brand_file_uploads WHERE id = ?").bind(row.id)],
	);
	return ok({ id });
}

/** Cancels an upload. Safe to call twice; the object key stays staged until removed. */
export async function abortBrandVideoUpload(
	db: D1Database,
	bucket: R2Bucket,
	uploadId: string,
): Promise<Result> {
	const row = await getBrandUpload(db, uploadId);
	if (!row) return ok();
	try {
		await bucket
			.resumeMultipartUpload(row.object_key, row.r2_upload_id)
			.abort();
	} catch {
		// Already completed or aborted in R2; the staged key is swept later.
	}
	await db.batch([
		db.prepare("DELETE FROM brand_file_uploads WHERE id = ?").bind(row.id),
	]);
	await bestEffortDelete(db, bucket, [row.object_key]);
	return ok();
}

/** Aborts brand video uploads nobody finished within `STALE_UPLOAD_MS`. */
export async function abortStaleBrandVideoUploads(
	db: D1Database,
	bucket: R2Bucket,
	now = Date.now(),
): Promise<number> {
	const cutoff = new Date(now - STALE_UPLOAD_MS).toISOString();
	const { results } = await db
		.prepare("SELECT id FROM brand_file_uploads WHERE created_at <= ? LIMIT 50")
		.bind(cutoff)
		.all<{ id: string }>();
	for (const { id } of results) await abortBrandVideoUpload(db, bucket, id);
	return results.length;
}

export const updateBrandFile = (
	db: D1Database,
	input: { id: string; revision: number; label: string },
	editor: string,
) => renameFile(db, "brand_files", input, editor);

export async function deleteBrandFile(
	db: D1Database,
	bucket: R2Bucket,
	id: string,
): Promise<Result> {
	const { results } = await db
		.prepare("SELECT name FROM text_styles WHERE font_file_id = ?")
		.bind(id)
		.all<{ name: string }>();
	return removeFile(
		db,
		bucket,
		"brand_files",
		id,
		results.map((r) => `Text style: ${r.name}`),
	);
}

// Market compliance files ---------------------------------------------------------

export function uploadComplianceFile(
	db: D1Database,
	bucket: R2Bucket,
	input: FileInput & { marketId: string },
	editor: string,
	limits: { maxBytes: number },
) {
	return storeFile(
		db,
		bucket,
		marketOwner(input.marketId),
		"badge",
		input,
		editor,
		limits,
		false,
	);
}

export const updateComplianceFile = (
	db: D1Database,
	input: { id: string; revision: number; label: string },
	editor: string,
) => renameFile(db, "compliance_files", input, editor);

export async function deleteComplianceFile(
	db: D1Database,
	bucket: R2Bucket,
	id: string,
): Promise<Result> {
	const { results } = await db
		.prepare(
			"SELECT channel, variant, version FROM disclaimers WHERE badge_file_id = ? OR ai_label_file_id = ? ORDER BY version",
		)
		.bind(id, id)
		.all<{ channel: string; variant: string; version: number }>();
	const pgm = await unlessMissing(
		async () =>
			(
				await db
					.prepare(
						"SELECT 'pgm' AS channel, variant, version FROM pgm_disclaimers WHERE badge_file_id = ? OR ai_label_file_id = ? ORDER BY version",
					)
					.bind(id, id)
					.all<{ channel: string; variant: string; version: number }>()
			).results,
	);
	return removeFile(
		db,
		bucket,
		"compliance_files",
		id,
		[...results, ...pgm].map(
			(r) =>
				`Disclaimer: ${r.channel.toUpperCase()}${r.variant === "default" ? "" : ` ${r.variant}`} v${r.version}`,
		),
	);
}
