import { safeDownloadName } from "#/features/assets/files";
import { inspectBrandFile } from "#/features/automation/brand-files";
import { fail, ok, type Result } from "#/lib/result";
import { newId, nowIso } from "../db/util.server";
import { bestEffortDelete, stage, unstage } from "./assets.server";

/**
 * The AI label: one image for every European market (owner, 2026-10-14).
 * Uploading replaces the current one. Staged like the market badges: the key
 * is staged before the R2 write and un-staged in the D1 commit, and the
 * replaced object is staged before it is removed.
 */
export async function uploadAiLabel(
	db: D1Database,
	bucket: R2Bucket,
	input: {
		filename: string;
		bytes: Uint8Array;
		width?: number | null;
		height?: number | null;
	},
	editor: string,
	limits: { maxBytes: number },
): Promise<Result<{ id: string }>> {
	const { bytes, filename } = input;
	if (bytes.byteLength === 0)
		return fail("validation", `${filename} is empty.`);
	if (bytes.byteLength > limits.maxBytes)
		return fail(
			"validation",
			`${filename} is larger than the ${Math.round(limits.maxBytes / 1024 / 1024)} MiB limit.`,
		);
	const inspection = inspectBrandFile(bytes, filename, "badge");
	if (!inspection.ok)
		return fail("validation", `${filename}: ${inspection.message}`);

	const previous = await db
		.prepare(
			"SELECT id, object_key FROM shared_compliance_files WHERE kind = 'ai_label'",
		)
		.first<{ id: string; object_key: string }>();
	const id = newId();
	const key = `compliance/shared/${newId()}.${inspection.extension}`;
	await stage(db, key, "file upload pending").run();
	try {
		await bucket.put(key, bytes, {
			httpMetadata: { contentType: inspection.mime },
		});
	} catch (error) {
		await bestEffortDelete(db, bucket, [key]);
		throw error;
	}
	const now = nowIso();
	await db.batch([
		...(previous
			? [
					stage(db, previous.object_key, "replaced AI label"),
					db
						.prepare("DELETE FROM shared_compliance_files WHERE id = ?")
						.bind(previous.id),
				]
			: []),
		db
			.prepare(
				`INSERT INTO shared_compliance_files (id, kind, display_label, object_key, original_filename,
					mime_type, byte_size, width, height, inline_preview, created_at, updated_at, updated_by)
				VALUES (?, 'ai_label', 'AI label', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			)
			.bind(
				id,
				key,
				safeDownloadName(filename),
				inspection.mime,
				bytes.byteLength,
				input.width ?? null,
				input.height ?? null,
				inspection.inline ? 1 : 0,
				now,
				now,
				editor,
			),
		unstage(db, key),
	]);
	if (previous) await bestEffortDelete(db, bucket, [previous.object_key]);
	return ok({ id });
}

export async function getAiLabel(db: D1Database) {
	return db
		.prepare(
			"SELECT id, object_key, original_filename, mime_type, byte_size, width, height, inline_preview, revision FROM shared_compliance_files WHERE kind = 'ai_label'",
		)
		.first<{
			id: string;
			object_key: string;
			original_filename: string;
			mime_type: string;
			byte_size: number;
			width: number | null;
			height: number | null;
			inline_preview: number;
			revision: number;
		}>();
}
