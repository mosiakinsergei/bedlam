import { beforeEach, describe, expect, it } from "vitest";
import { createTestBucket, createTestD1 } from "../../../test/d1";
import { getBrandKit } from "../db/brand-kits.server";
import { createBrand } from "../db/catalog.server";
import { sweepStorageOrphans } from "./assets.server";
import {
	abortStaleBrandVideoUploads,
	completeBrandVideoUpload,
	startBrandVideoUpload,
	uploadBrandVideoPart,
} from "./brand-files.server";
import { STALE_UPLOAD_MS } from "./motion.server";

const editor = "admin@example.com";
const PART = 16;
const limits = { maxBytes: 1024, partSize: PART };
let db: D1Database;
let bucket: ReturnType<typeof createTestBucket>;
let brandId: string;

/** An MP4 header followed by filler, `size` bytes long. */
function mp4(size: number) {
	const bytes = new Uint8Array(size).fill(7);
	bytes.set(new TextEncoder().encode("\0\0\0\x18ftypisom"), 0);
	return bytes;
}

const count = async (table: string) =>
	(await db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<number>("n")) ??
	0;

beforeEach(async () => {
	db = createTestD1();
	bucket = createTestBucket();
	const b = await createBrand(db, { name: "Betinia" }, editor);
	brandId = b.ok ? b.value.id : "";
});

async function uploadWhole(
	bytes: Uint8Array,
	kind: "reference" | "app_screen" = "reference",
	filename = "Spring promo.mp4",
) {
	const started = await startBrandVideoUpload(
		db,
		bucket,
		{ brandId, filename, byteSize: bytes.byteLength, kind },
		editor,
		limits,
	);
	if (!started.ok) throw new Error(started.message);
	const parts = [];
	for (let n = 1; n <= started.value.partCount; n++) {
		const part = await uploadBrandVideoPart(db, bucket, {
			uploadId: started.value.uploadId,
			partNumber: n,
			bytes: bytes.slice((n - 1) * PART, n * PART),
		});
		if (!part.ok) throw new Error(part.message);
		parts.push(part.value);
	}
	return completeBrandVideoUpload(
		db,
		bucket,
		{ uploadId: started.value.uploadId, parts },
		editor,
	);
}

describe("chunked brand kit videos", () => {
	it("records a reference ad larger than one part", async () => {
		const bytes = mp4(40);
		expect((await uploadWhole(bytes)).ok).toBe(true);
		const [file] = (await getBrandKit(db, brandId))!.files;
		expect(file).toMatchObject({
			kind: "reference",
			label: "Spring promo",
			mimeType: "video/mp4",
			byteSize: 40,
		});
		const [key] = [...bucket.objects.keys()];
		expect(key).toMatch(new RegExp(`^brands/${brandId}/[0-9a-f-]+\\.mp4$`));
		expect(bucket.objects.get(key)?.body).toEqual(bytes);
		expect(await count("storage_orphans")).toBe(0);
		expect(await count("brand_file_uploads")).toBe(0);
	});

	it("keeps adding reference ads but replaces the app screen", async () => {
		await uploadWhole(mp4(20));
		await uploadWhole(mp4(20));
		await uploadWhole(mp4(20), "app_screen", "screen.mp4");
		await uploadWhole(mp4(20), "app_screen", "screen.mp4");
		await sweepStorageOrphans(db, bucket, { olderThanMs: 0 });
		const files = (await getBrandKit(db, brandId))!.files;
		expect(files.filter((f) => f.kind === "reference")).toHaveLength(2);
		expect(files.filter((f) => f.kind === "app_screen")).toHaveLength(1);
		expect(bucket.objects.size).toBe(3);
	});

	it("rejects images, wrong kinds, oversized files and unknown brands", async () => {
		const start = (filename: string, byteSize: number, kind = "reference") =>
			startBrandVideoUpload(
				db,
				bucket,
				{ brandId, filename, byteSize, kind: kind as "reference" },
				editor,
				limits,
			);
		expect(await start("ad.png", 10)).toMatchObject({ code: "validation" });
		expect(await start("ad.mp4", 10, "logo_light")).toMatchObject({
			code: "validation",
		});
		expect(await start("ad.mp4", 2048)).toMatchObject({ code: "validation" });
		expect(
			await startBrandVideoUpload(
				db,
				bucket,
				{
					brandId: "nope",
					filename: "ad.mp4",
					byteSize: 10,
					kind: "reference",
				},
				editor,
				limits,
			),
		).toMatchObject({ code: "not_found" });
		expect(bucket.uploads.size).toBe(0);
	});

	it("aborts a file whose first bytes aren't a video", async () => {
		const started = await startBrandVideoUpload(
			db,
			bucket,
			{ brandId, filename: "fake.mp4", byteSize: 10, kind: "reference" },
			editor,
			limits,
		);
		if (!started.ok) throw new Error(started.message);
		const part = await uploadBrandVideoPart(db, bucket, {
			uploadId: started.value.uploadId,
			partNumber: 1,
			bytes: new Uint8Array(10),
		});
		expect(part).toMatchObject({ ok: false, code: "validation" });
		expect(bucket.uploads.size).toBe(0);
		expect(await count("brand_file_uploads")).toBe(0);
		expect(await count("storage_orphans")).toBe(0);
	});

	it("keeps an unfinished upload's key from the orphan sweep until it's stale", async () => {
		await startBrandVideoUpload(
			db,
			bucket,
			{ brandId, filename: "ad.mp4", byteSize: 40, kind: "reference" },
			editor,
			limits,
		);
		expect(await sweepStorageOrphans(db, bucket, { olderThanMs: 0 })).toBe(0);
		expect(bucket.uploads.size).toBe(1);
	});

	it("aborts uploads nobody finished", async () => {
		await startBrandVideoUpload(
			db,
			bucket,
			{ brandId, filename: "ad.mp4", byteSize: 40, kind: "reference" },
			editor,
			limits,
		);
		expect(await abortStaleBrandVideoUploads(db, bucket)).toBe(0);
		expect(
			await abortStaleBrandVideoUploads(
				db,
				bucket,
				Date.now() + STALE_UPLOAD_MS,
			),
		).toBe(1);
		expect(bucket.uploads.size).toBe(0);
		expect(await count("brand_file_uploads")).toBe(0);
	});
});
