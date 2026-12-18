import { beforeEach, describe, expect, it } from "vitest";
import { createTestBucket, createTestD1 } from "../../../test/d1";
import { createGame, createProvider } from "../db/catalog.server";
import { getGameDetail } from "../db/content.server";
import { sweepStorageOrphans } from "./assets.server";
import {
	abortMotionUpload,
	abortStaleMotionUploads,
	completeMotionUpload,
	deleteMotionFile,
	queueMotionPreviews,
	STALE_UPLOAD_MS,
	startMotionUpload,
	updateMotionFile,
	uploadMotionPart,
} from "./motion.server";

const editor = "admin@example.com";
const PART = 16;
const limits = { maxBytes: 1024, partSize: PART };
let db: D1Database;
let bucket: ReturnType<typeof createTestBucket>;
let gameId: string;

/** An MP4 header followed by filler, `size` bytes long. */
function mp4(size: number) {
	const bytes = new Uint8Array(size).fill(7);
	bytes.set(new TextEncoder().encode("\0\0\0\x18ftypisom"), 0);
	return bytes;
}

/** A QuickTime header ("ftypqt  ") followed by filler. */
function mov(size: number) {
	const bytes = new Uint8Array(size).fill(7);
	bytes.set(new TextEncoder().encode("\0\0\0\x14ftypqt  "), 0);
	return bytes;
}

beforeEach(async () => {
	db = createTestD1();
	bucket = createTestBucket();
	const p = await createProvider(db, { name: "P", aliases: [] }, editor);
	const g = await createGame(
		db,
		{ name: "Legacy", providerId: p.ok ? p.value.id : "", aliases: [] },
		editor,
	);
	gameId = g.ok ? g.value.id : "";
});

const count = async (table: string) =>
	(await db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<number>("n")) ??
	0;

async function uploadWhole(bytes: Uint8Array, filename = "Spin 01.mp4") {
	const started = await startMotionUpload(
		db,
		bucket,
		{ gameId, filename, byteSize: bytes.byteLength, kind: "raw" },
		editor,
		limits,
	);
	if (!started.ok) throw new Error(started.message);
	const parts = [];
	for (let n = 1; n <= started.value.partCount; n++) {
		const part = await uploadMotionPart(db, bucket, {
			uploadId: started.value.uploadId,
			partNumber: n,
			bytes: bytes.slice((n - 1) * PART, n * PART),
		});
		if (!part.ok) throw new Error(part.message);
		parts.push(part.value);
	}
	return {
		uploadId: started.value.uploadId,
		parts,
		result: await completeMotionUpload(
			db,
			bucket,
			{ uploadId: started.value.uploadId, parts },
			editor,
		),
	};
}

describe("chunked motion uploads", () => {
	it("assembles the parts into one private object and records it", async () => {
		const bytes = mp4(40);
		const { result } = await uploadWhole(bytes);
		expect(result.ok).toBe(true);
		const [file] = (await getGameDetail(db, "legacy"))!.motionFiles;
		expect(file).toMatchObject({
			kind: "raw",
			label: "Spin 01",
			filename: "Spin 01.mp4",
			mimeType: "video/mp4",
			byteSize: 40,
		});
		expect(file.playUrl).toMatch(/^\/media\/motion\/.+variant=play/);
		const [key] = [...bucket.objects.keys()];
		expect(key).toMatch(new RegExp(`^motion/${gameId}/[0-9a-f-]+\\.mp4$`));
		expect(bucket.objects.get(key)?.body).toEqual(bytes);
		expect(await count("storage_orphans")).toBe(0);
		expect(await count("motion_uploads")).toBe(0);
	});

	it("rejects names, kinds and sizes before creating anything", async () => {
		const start = (filename: string, byteSize: number, kind = "raw" as const) =>
			startMotionUpload(
				db,
				bucket,
				{ gameId, filename, byteSize, kind },
				editor,
				limits,
			);
		expect(await start("clip.exe", 10)).toMatchObject({ code: "validation" });
		expect(await start("music.wav", 10)).toMatchObject({ code: "validation" });
		expect(await start("clip.mp4", 2048)).toMatchObject({ code: "validation" });
		expect(bucket.uploads.size).toBe(0);
		expect(await count("motion_uploads")).toBe(0);
	});

	it("aborts a file whose first bytes don't match its extension", async () => {
		const started = await startMotionUpload(
			db,
			bucket,
			{ gameId, filename: "fake.mp4", byteSize: 10, kind: "raw" },
			editor,
			limits,
		);
		if (!started.ok) throw new Error();
		const part = await uploadMotionPart(db, bucket, {
			uploadId: started.value.uploadId,
			partNumber: 1,
			bytes: new TextEncoder().encode("<html>xxxx"),
		});
		expect(part).toMatchObject({ ok: false, code: "validation" });
		expect(bucket.uploads.size).toBe(0);
		expect(await count("motion_uploads")).toBe(0);
		expect(await count("storage_orphans")).toBe(0);
	});

	it("refuses parts of the wrong length or number", async () => {
		const started = await startMotionUpload(
			db,
			bucket,
			{ gameId, filename: "a.mp4", byteSize: 40, kind: "raw" },
			editor,
			limits,
		);
		if (!started.ok) throw new Error();
		const uploadId = started.value.uploadId;
		expect(
			await uploadMotionPart(db, bucket, {
				uploadId,
				partNumber: 1,
				bytes: mp4(40),
			}),
		).toMatchObject({ code: "validation" });
		expect(
			await uploadMotionPart(db, bucket, {
				uploadId,
				partNumber: 4,
				bytes: new Uint8Array(8),
			}),
		).toMatchObject({ code: "validation" });
	});

	it("won't complete with missing parts and leaves nothing half-recorded", async () => {
		const bytes = mp4(40);
		const started = await startMotionUpload(
			db,
			bucket,
			{ gameId, filename: "a.mp4", byteSize: 40, kind: "raw" },
			editor,
			limits,
		);
		if (!started.ok) throw new Error();
		const first = await uploadMotionPart(db, bucket, {
			uploadId: started.value.uploadId,
			partNumber: 1,
			bytes: bytes.slice(0, PART),
		});
		if (!first.ok) throw new Error();
		const done = await completeMotionUpload(
			db,
			bucket,
			{ uploadId: started.value.uploadId, parts: [first.value] },
			editor,
		);
		expect(done).toMatchObject({ ok: false, code: "validation" });
		expect(await count("motion_files")).toBe(0);
	});

	it("aborting removes the upload and its staged key", async () => {
		const started = await startMotionUpload(
			db,
			bucket,
			{ gameId, filename: "a.mov", byteSize: 40, kind: "edited" },
			editor,
			limits,
		);
		if (!started.ok) throw new Error();
		expect(await count("storage_orphans")).toBe(1);
		expect(
			(await abortMotionUpload(db, bucket, started.value.uploadId)).ok,
		).toBe(true);
		expect(bucket.uploads.size).toBe(0);
		expect(await count("motion_uploads")).toBe(0);
		expect(await count("storage_orphans")).toBe(0);
	});

	it("the sweep leaves in-flight uploads alone and aborts stale ones", async () => {
		const started = await startMotionUpload(
			db,
			bucket,
			{ gameId, filename: "a.mp4", byteSize: 40, kind: "raw" },
			editor,
			limits,
		);
		if (!started.ok) throw new Error();
		// Even an old staged key is kept while its upload row exists.
		expect(
			await sweepStorageOrphans(db, bucket, { olderThanMs: -60_000 }),
		).toBe(0);
		expect(await count("motion_uploads")).toBe(1);
		expect(await abortStaleMotionUploads(db, bucket)).toBe(0);
		expect(
			await abortStaleMotionUploads(db, bucket, Date.now() + STALE_UPLOAD_MS),
		).toBe(1);
		expect(await count("motion_uploads")).toBe(0);
		expect(bucket.uploads.size).toBe(0);
	});
});

describe("motion file edits", () => {
	it("renames and re-kinds within the file's family, with revision checks", async () => {
		await uploadWhole(mp4(20));
		const [file] = (await getGameDetail(db, "legacy"))!.motionFiles;
		expect(
			await updateMotionFile(
				db,
				{ id: file.id, revision: file.revision, kind: "hook", label: "Hook A" },
				editor,
			),
		).toMatchObject({ ok: true });
		expect(
			await updateMotionFile(
				db,
				{ id: file.id, revision: file.revision, kind: "edited", label: "B" },
				editor,
			),
		).toMatchObject({ code: "conflict" });
		expect(
			await updateMotionFile(
				db,
				{ id: file.id, revision: file.revision + 1, kind: "audio", label: "C" },
				editor,
			),
		).toMatchObject({ code: "validation" });
		const [after] = (await getGameDetail(db, "legacy"))!.motionFiles;
		expect(after).toMatchObject({ kind: "hook", label: "Hook A" });
	});

	it("deletes the record and the stored object", async () => {
		await uploadWhole(mp4(20));
		const [file] = (await getGameDetail(db, "legacy"))!.motionFiles;
		expect((await deleteMotionFile(db, bucket, file.id)).ok).toBe(true);
		expect(bucket.objects.size).toBe(0);
		expect(await count("motion_files")).toBe(0);
		expect(await count("storage_orphans")).toBe(0);
	});
});

describe("WebM previews of MOV files", () => {
	const detail = async () => {
		const game = await getGameDetail(db, "legacy");
		if (!game) throw new Error("no game");
		return game.motionFiles;
	};
	/** What the render Worker's PreviewRunner writes once ffmpeg is done. */
	async function finishPreview(id: string, key: string) {
		bucket.objects.set(key, {
			body: new Uint8Array(5),
			httpMetadata: { contentType: "video/webm" },
		});
		await db
			.prepare(
				`UPDATE motion_files SET preview_status = 'ready', preview_key = ?, preview_byte_size = 5
				WHERE id = ?`,
			)
			.bind(key, id)
			.run();
	}

	it("queues a preview for a MOV upload and plays it once ready", async () => {
		const { result } = await uploadWhole(mov(40), "Spin 02.mov");
		expect(result).toMatchObject({ ok: true, value: { preview: true } });
		const [file] = await detail();
		expect(file).toMatchObject({
			mimeType: "video/quicktime",
			previewStatus: "pending",
			playUrl: null,
		});
		expect(file.downloadUrl).not.toMatch(/variant/);

		await finishPreview(file.id, `motion/${gameId}/${file.id}-preview-a.webm`);
		const [ready] = await detail();
		expect(ready.previewStatus).toBe("ready");
		expect(ready.playUrl).toMatch(/variant=preview/);
	});

	it("doesn't queue previews for files browsers play as they are", async () => {
		const { result } = await uploadWhole(mp4(40));
		expect(result).toMatchObject({ ok: true, value: { preview: false } });
		const [file] = await detail();
		expect(file.previewStatus).toBeNull();
		expect(await queueMotionPreviews(db)).toBe(0);
	});

	it("backfills MOV files without a preview and retries failed ones", async () => {
		await uploadWhole(mov(40), "Old.mov");
		const [file] = await detail();
		// As if uploaded before previews existed.
		await db
			.prepare("UPDATE motion_files SET preview_status = NULL WHERE id = ?")
			.bind(file.id)
			.run();
		expect((await detail())[0].previewStatus).toBeNull();
		expect(await queueMotionPreviews(db)).toBe(1);
		expect((await detail())[0].previewStatus).toBe("pending");
		// Already in line: nothing more to queue.
		expect(await queueMotionPreviews(db, { id: file.id })).toBe(0);

		await db
			.prepare(
				"UPDATE motion_files SET preview_status = 'failed', preview_attempts = 3, preview_error = 'x' WHERE id = ?",
			)
			.bind(file.id)
			.run();
		expect(await queueMotionPreviews(db, { id: file.id })).toBe(1);
		const row = await db
			.prepare(
				"SELECT preview_status, preview_attempts, preview_error FROM motion_files WHERE id = ?",
			)
			.bind(file.id)
			.first();
		expect(row).toEqual({
			preview_status: "pending",
			preview_attempts: 0,
			preview_error: null,
		});
	});

	it("deletes the preview with the original, and the sweep keeps a live one", async () => {
		await uploadWhole(mov(40), "Spin 03.mov");
		const [file] = await detail();
		const key = `motion/${gameId}/${file.id}-preview-b.webm`;
		await finishPreview(file.id, key);
		// A stale orphan row for the live preview must not remove it.
		await db
			.prepare(
				"INSERT INTO storage_orphans (object_key, reason, created_at) VALUES (?, 'test', '2000-01-01T00:00:00.000Z')",
			)
			.bind(key)
			.run();
		expect(await sweepStorageOrphans(db, bucket)).toBe(0);
		expect(bucket.objects.has(key)).toBe(true);
		await db.prepare("DELETE FROM storage_orphans").run();

		expect((await deleteMotionFile(db, bucket, file.id)).ok).toBe(true);
		expect(bucket.objects.size).toBe(0);
		expect(await count("storage_orphans")).toBe(0);
	});
});
