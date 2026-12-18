import sharp from "sharp";
import { beforeEach, describe, expect, it } from "vitest";
import { createTestBucket, createTestD1 } from "../../../test/d1";
import { createGame, createProvider } from "../db/catalog.server";
import { getGameDetail } from "../db/content.server";
import {
	deleteAsset,
	referenceImage,
	removeGameIcon,
	replaceAssetFile,
	setAssetPreview,
	setGameIcon,
	sweepStorageOrphans,
	uploadAsset,
} from "./assets.server";

const editor = "admin@example.com";
const PNG = new Uint8Array([
	0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4,
]);
const PSD = new TextEncoder().encode("8BPS\0\x01 layered source");
const limits = { maxBytes: 1024 };
let db: D1Database;
let bucket: ReturnType<typeof createTestBucket>;
let gameId: string;

beforeEach(async () => {
	db = createTestD1();
	bucket = createTestBucket();
	const p = await createProvider(db, { name: "P", aliases: [] }, editor);
	const g = await createGame(
		db,
		{ name: "Gates", providerId: p.ok ? p.value.id : "", aliases: [] },
		editor,
	);
	gameId = g.ok ? g.value.id : "";
});

const orphanCount = async () =>
	(await db
		.prepare("SELECT COUNT(*) AS n FROM storage_orphans")
		.first<number>("n")) ?? 0;
const assets = async () => (await getGameDetail(db, "gates"))!.assets;

describe("uploadAsset", () => {
	it("stores the original privately with generated key and metadata", async () => {
		const r = await uploadAsset(
			db,
			bucket,
			{ gameId, category: "logo", filename: "Logo Final.png", bytes: PNG },
			editor,
			limits,
		);
		expect(r.ok).toBe(true);
		const [a] = await assets();
		expect(a).toMatchObject({
			label: "Logo Final",
			filename: "Logo Final.png",
			mimeType: "image/png",
			category: "logo",
			createdBy: editor,
		});
		expect(a.previewUrl).toMatch(/^\/media\//);
		expect([...bucket.objects.keys()][0]).toMatch(
			new RegExp(`^assets/${gameId}/[0-9a-f-]+\\.png$`),
		);
		expect(await orphanCount()).toBe(0);
	});

	it("rejects spoofed and oversized files before writing", async () => {
		const html = new TextEncoder().encode("<html><script>x</script>");
		expect(
			await uploadAsset(
				db,
				bucket,
				{ gameId, category: "logo", filename: "x.png", bytes: html },
				editor,
				limits,
			),
		).toMatchObject({ ok: false, code: "validation" });
		expect(
			await uploadAsset(
				db,
				bucket,
				{
					gameId,
					category: "logo",
					filename: "x.png",
					bytes: new Uint8Array(2048).fill(0x89),
				},
				editor,
				limits,
			),
		).toMatchObject({ ok: false, code: "validation" });
		expect(bucket.objects.size).toBe(0);
	});

	it("PSD is downloadable but has no inline preview", async () => {
		await uploadAsset(
			db,
			bucket,
			{ gameId, category: "assets", filename: "src.psd", bytes: PSD },
			editor,
			limits,
		);
		expect((await assets())[0]).toMatchObject({
			previewUrl: null,
			mimeType: "image/vnd.adobe.photoshop",
		});
	});

	it("removes the staged object when the D1 insert fails", async () => {
		const r = await uploadAsset(
			db,
			bucket,
			{
				gameId: "missing-game",
				category: "logo",
				filename: "a.png",
				bytes: PNG,
			},
			editor,
			limits,
		);
		expect(r.ok).toBe(false);
		expect(bucket.objects.size).toBe(0);
		expect(await orphanCount()).toBe(0);
	});

	it("leaves no D1 row when the R2 write fails", async () => {
		bucket.failures.put = true;
		await expect(
			uploadAsset(
				db,
				bucket,
				{ gameId, category: "logo", filename: "a.png", bytes: PNG },
				editor,
				limits,
			),
		).rejects.toThrow();
		expect(await assets()).toEqual([]);
	});
});

describe("replace, preview derivative, delete", () => {
	async function seed() {
		await uploadAsset(
			db,
			bucket,
			{ gameId, category: "logo", filename: "a.png", bytes: PNG },
			editor,
			limits,
		);
		return (await assets())[0];
	}

	it("replaces the original and removes the old object after commit", async () => {
		const a = await seed();
		const oldKey = [...bucket.objects.keys()][0];
		const r = await replaceAssetFile(
			db,
			bucket,
			{ assetId: a.id, revision: a.revision, filename: "b.psd", bytes: PSD },
			editor,
			limits,
		);
		expect(r.ok).toBe(true);
		expect(bucket.objects.has(oldKey)).toBe(false);
		expect(bucket.objects.size).toBe(1);
		expect((await assets())[0]).toMatchObject({
			filename: "b.psd",
			label: "a",
			previewUrl: null,
		});
		expect(await orphanCount()).toBe(0);
	});

	it("keeps the last valid original when the replacement fails", async () => {
		const a = await seed();
		const oldKey = [...bucket.objects.keys()][0];
		bucket.failures.put = true;
		await expect(
			replaceAssetFile(
				db,
				bucket,
				{ assetId: a.id, revision: a.revision, filename: "b.png", bytes: PNG },
				editor,
				limits,
			),
		).rejects.toThrow();
		bucket.failures.put = false;
		const stale = await replaceAssetFile(
			db,
			bucket,
			{
				assetId: a.id,
				revision: a.revision + 5,
				filename: "b.png",
				bytes: PNG,
			},
			editor,
			limits,
		);
		expect(stale).toMatchObject({ ok: false, code: "conflict" });
		expect([...bucket.objects.keys()]).toEqual([oldKey]);
		expect((await assets())[0].filename).toBe("a.png");
	});

	it("adds a browser-safe preview derivative for source files", async () => {
		await uploadAsset(
			db,
			bucket,
			{ gameId, category: "assets", filename: "src.psd", bytes: PSD },
			editor,
			limits,
		);
		const a = (await assets())[0];
		expect(
			(
				await setAssetPreview(
					db,
					bucket,
					{
						assetId: a.id,
						revision: a.revision,
						filename: "p.psd",
						bytes: PSD,
					},
					editor,
					limits,
				)
			).ok,
		).toBe(false);
		expect(
			(
				await setAssetPreview(
					db,
					bucket,
					{
						assetId: a.id,
						revision: a.revision,
						filename: "p.png",
						bytes: PNG,
					},
					editor,
					limits,
				)
			).ok,
		).toBe(true);
		expect((await assets())[0]).toMatchObject({
			hasPreviewDerivative: true,
			previewUrl: expect.stringContaining("variant=preview"),
		});
	});

	it("delete removes the record and object; a failed R2 delete is recorded for retry", async () => {
		const a = await seed();
		bucket.failures.delete = true;
		expect((await deleteAsset(db, bucket, a.id)).ok).toBe(true);
		expect(await assets()).toEqual([]);
		expect(await orphanCount()).toBe(1);
		bucket.failures.delete = false;
		expect(await sweepStorageOrphans(db, bucket, { olderThanMs: 0 })).toBe(1);
		expect(bucket.objects.size).toBe(0);
		expect(await orphanCount()).toBe(0);
	});
});

describe("game icons", () => {
	it("sets, replaces and removes an icon without leaking objects", async () => {
		expect(
			(
				await setGameIcon(
					db,
					bucket,
					{ gameId, filename: "i.png", bytes: PNG },
					editor,
				)
			).ok,
		).toBe(true);
		expect(
			(
				await setGameIcon(
					db,
					bucket,
					{ gameId, filename: "i2.png", bytes: PNG },
					editor,
				)
			).ok,
		).toBe(true);
		expect(bucket.objects.size).toBe(1);
		expect((await getGameDetail(db, "gates"))!.iconUrl).toMatch(
			/^\/media\/icons\//,
		);
		expect(
			(
				await setGameIcon(
					db,
					bucket,
					{ gameId, filename: "i.psd", bytes: PSD },
					editor,
				)
			).ok,
		).toBe(false);
		expect((await removeGameIcon(db, bucket, gameId, editor)).ok).toBe(true);
		expect(bucket.objects.size).toBe(0);
		expect((await getGameDetail(db, "gates"))!.iconUrl).toBeNull();
	});
});

describe("game page logo", () => {
	const setLogo = async (key: string) => {
		bucket.objects.set(key, { body: PNG });
		await db
			.prepare(
				"UPDATE games SET logo_key = ?, logo_content_type = 'image/webp' WHERE id = ?",
			)
			.bind(key, gameId)
			.run();
	};

	it("falls back to the thumbnail when no separate logo exists", async () => {
		await setGameIcon(
			db,
			bucket,
			{ gameId, filename: "i.png", bytes: PNG },
			editor,
		);
		const detail = await getGameDetail(db, "gates");
		expect(detail?.logoUrl).toBe(detail?.iconUrl);
	});

	it("serves a separate logo URL when one is stored", async () => {
		await setLogo(`icons/${gameId}/import-abc-logo.webp`);
		const detail = await getGameDetail(db, "gates");
		expect(detail?.logoUrl).toMatch(/^\/media\/icons\/.+variant=logo/);
	});

	it("a new admin thumbnail retires the imported logo so they never disagree", async () => {
		await setLogo(`icons/${gameId}/import-abc-logo.webp`);
		await setGameIcon(
			db,
			bucket,
			{ gameId, filename: "i.png", bytes: PNG },
			editor,
		);
		expect(bucket.objects.has(`icons/${gameId}/import-abc-logo.webp`)).toBe(
			false,
		);
		const detail = await getGameDetail(db, "gates");
		expect(detail?.logoUrl).toBe(detail?.iconUrl);
	});

	it("removing the icon removes the logo too", async () => {
		await setGameIcon(
			db,
			bucket,
			{ gameId, filename: "i.png", bytes: PNG },
			editor,
		);
		await setLogo(`icons/${gameId}/import-abc-logo.webp`);
		await removeGameIcon(db, bucket, gameId, editor);
		expect(bucket.objects.size).toBe(0);
		expect((await getGameDetail(db, "gates"))?.logoUrl).toBeNull();
	});

	it("cleanup never deletes a referenced logo", async () => {
		await setLogo(`icons/${gameId}/import-abc-logo.webp`);
		await db
			.prepare(
				"INSERT INTO storage_orphans (object_key, reason, created_at) VALUES (?, 'test', '2000-01-01T00:00:00Z')",
			)
			.bind(`icons/${gameId}/import-abc-logo.webp`)
			.run();
		expect(await sweepStorageOrphans(db, bucket, { olderThanMs: 0 })).toBe(0);
		expect(bucket.objects.size).toBe(1);
	});
});

describe("referenceImage", () => {
	async function stored(
		id: string,
		mime: string,
		bytes: Uint8Array,
		width: number,
		height: number,
	) {
		await bucket.put(`assets/${id}`, bytes);
		await db
			.prepare(
				`INSERT INTO assets (id, game_id, category, display_label, object_key, original_filename,
					mime_type, byte_size, width, height, inline_preview, created_at, updated_at, updated_by)
				VALUES (?, ?, 'assets', ?, ?, ?, ?, ?, ?, ?, 1, '2026-10-15', '2026-10-15', ?)`,
			)
			.bind(
				id,
				gameId,
				id,
				`assets/${id}`,
				`${id}.png`,
				mime,
				bytes.byteLength,
				width,
				height,
				editor,
			)
			.run();
	}

	it("sends a fitting image as it is", async () => {
		const small = new Uint8Array(
			await sharp({
				create: { width: 40, height: 30, channels: 4, background: "#f00" },
			})
				.png()
				.toBuffer(),
		);
		await stored("a1", "image/png", small, 40, 30);
		const image = await referenceImage(db, bucket, "a1", gameId, 1024 * 1024);
		expect(image?.bytes).toEqual(small);
	});

	it("shrinks an oversized PNG once and keeps the copy as its preview", async () => {
		const tall = new Uint8Array(
			await sharp({
				create: { width: 60, height: 6000, channels: 4, background: "#0f0" },
			})
				.png()
				.toBuffer(),
		);
		await stored("a2", "image/png", tall, 60, 6000);
		const image = await referenceImage(
			db,
			bucket,
			"a2",
			gameId,
			8 * 1024 * 1024,
		);
		expect(image?.mime).toBe("image/png");
		const meta = await sharp(Buffer.from(image?.bytes ?? [])).metadata();
		expect(meta.height).toBeLessThanOrEqual(2048);
		const row = await db
			.prepare(
				"SELECT preview_key, preview_mime_type FROM assets WHERE id = 'a2'",
			)
			.first<{ preview_key: string; preview_mime_type: string }>();
		expect(row?.preview_mime_type).toBe("image/png");
		expect(bucket.objects.has(row?.preview_key ?? "")).toBe(true);
		expect(await orphanCount()).toBe(0);
		// The next time it reads the kept copy.
		const again = await referenceImage(
			db,
			bucket,
			"a2",
			gameId,
			8 * 1024 * 1024,
		);
		expect(again?.bytes).toEqual(image?.bytes);
	});

	it("gives nothing for an oversized image it can't shrink", async () => {
		await stored("a3", "image/jpeg", new Uint8Array(2048), 9000, 9000);
		expect(
			await referenceImage(db, bucket, "a3", gameId, 1024 * 1024),
		).toBeNull();
	});
});
