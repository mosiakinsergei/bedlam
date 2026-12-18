import { beforeEach, describe, expect, it } from "vitest";
import { canModify } from "#/features/auth/permissions";
import { VIDEO_MODELS } from "#/features/resizer/video-models";
import { createTestBucket, createTestD1 } from "../../../test/d1";
import {
	abortResizeUpload,
	completeResizeUpload,
	startResizeUpload,
	uploadResizePart,
} from "../storage/resize-uploads.server";
import { createBrand, createMarket } from "./catalog.server";
import { getContentOwner } from "./content.server";
import {
	listVideoJobs,
	refreshVideoJobs,
	startVideoExpansion,
} from "./resize-video-jobs.server";
import {
	addExports,
	buildExportSpecs,
	createResize,
	deleteResize,
	expandResizeFormat,
	getResize,
	getResizeRenders,
	getResizeZipFiles,
	nameFromFile,
	removeExport,
	saveExportCopy,
	saveResizeLayout,
	setExportDisclaimer,
	setExportFormats,
	setResizeGame,
	startResizeRenders,
} from "./resizes.server";
import { EXPAND_MODEL } from "./static-campaigns.server";

const editor = "designer@example.com";
const now = "2026-10-28T00:00:00.000Z";
let db: D1Database;
let bucket: ReturnType<typeof createTestBucket>;
let brandId: string;
let dk: string;
let on: string;

/** A PNG header with the given size, enough for imageInfo. */
function png(width: number, height: number) {
	const bytes = new Uint8Array(33);
	bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
	const view = new DataView(bytes.buffer);
	view.setUint32(16, width);
	view.setUint32(20, height);
	return bytes;
}

async function seed() {
	const brand = await createBrand(db, { name: "Betinia" }, editor);
	const denmark = await createMarket(
		db,
		{ code: "dk", name: "Denmark" },
		editor,
	);
	const ontario = await createMarket(
		db,
		{ code: "on", name: "Ontario" },
		editor,
	);
	if (!brand.ok || !denmark.ok || !ontario.ok) throw new Error("seed failed");
	brandId = brand.value.id;
	dk = denmark.value.id;
	on = ontario.value.id;
	await db.batch([
		db
			.prepare(
				`INSERT INTO brand_files (id, brand_id, kind, display_label, object_key, original_filename, mime_type,
					byte_size, width, height, created_at, updated_at, updated_by)
				VALUES ('logo-l', ?, 'logo_light', 'Logo', 'brands/b/light.png', 'Light.png', 'image/png', 10, 600, 200, ?, ?, ?)`,
			)
			.bind(brandId, now, now, editor),
		db
			.prepare(
				`INSERT INTO disclaimers (id, market_id, channel, variant, body, ai_label_file_id, version, status,
					created_at, updated_at, updated_by)
				VALUES ('d1', ?, 'osmm', 'default', '18+. Spil ansvarligt.', NULL, 1, 'approved', ?, ?, ?),
					('d2', ?, 'psmm', 'default', '18+. Velkomstbonus.', NULL, 1, 'approved', ?, ?, ?),
					('d3', ?, 'psmm', 'default', '19+. Play responsibly.', NULL, 1, 'approved', ?, ?, ?)`,
			)
			.bind(dk, now, now, editor, dk, now, now, editor, on, now, now, editor),
		// Ontario PSMM shows copy, not the welcome offer.
		db
			.prepare(
				"INSERT INTO market_rules (market_id, rules, created_at, updated_at, updated_by) VALUES (?, ?, ?, ?, ?)",
			)
			.bind(on, JSON.stringify(["no_welcome_offer"]), now, now, editor),
	]);
}

async function newResize(width = 1080, height = 1920) {
	const result = await createResize(
		db,
		bucket,
		{
			filename: "Gates_of_Olympus 9x16.png",
			bytes: png(width, height),
			gameId: null,
		},
		editor,
	);
	if (!result.ok) throw new Error(result.message);
	return result.value.id;
}

async function exportsOf(id: string) {
	const page = await getResize(db, id);
	if (!page) throw new Error("missing");
	return page.exports;
}

beforeEach(async () => {
	db = await createTestD1();
	bucket = createTestBucket();
	await seed();
});

describe("the Resizer", () => {
	it("stores the upload as it is, named after its file, owned by its uploader", async () => {
		const id = await newResize();
		const page = await getResize(db, id);
		expect(page?.resize).toMatchObject({
			name: "Gates of Olympus 9x16",
			width: 1080,
			height: 1920,
			kind: "still",
		});
		const row = await db
			.prepare("SELECT object_key FROM resizes WHERE id = ?")
			.bind(id)
			.first<{ object_key: string }>();
		expect(bucket.objects.has(row?.object_key ?? "")).toBe(true);
		const owner = await getContentOwner(db, "resize", id);
		expect(canModify({ email: editor, isAdmin: false }, owner)).toBe(true);
		expect(
			canModify({ email: "someone@example.com", isAdmin: false }, owner),
		).toBe(false);
		expect(nameFromFile(".png")).toBe("Untitled resize");
	});

	it("refuses files that aren't images, and games that don't exist", async () => {
		const text = await createResize(
			db,
			bucket,
			{
				filename: "notes.png",
				bytes: new TextEncoder().encode("hello"),
				gameId: null,
			},
			editor,
		);
		expect(text.ok).toBe(false);
		const game = await createResize(
			db,
			bucket,
			{ filename: "a.png", bytes: png(10, 10), gameId: "nope" },
			editor,
		);
		expect(game).toMatchObject({ ok: false, code: "validation" });
		expect(bucket.objects.size).toBe(0);
	});

	it("adds brand, market and channel pairs once, in the channels picked", async () => {
		const id = await newResize();
		const first = await addExports(
			db,
			{ id, brandId, marketIds: [dk, on], channels: ["osmm", "psmm"] },
			editor,
		);
		expect(first.ok && first.value.ids.length).toBe(4);
		const again = await addExports(
			db,
			{ id, brandId, marketIds: [dk], channels: ["psmm"] },
			editor,
		);
		expect(again.ok && again.value.ids.length).toBe(0);
		const rows = await exportsOf(id);
		expect(rows.map((e) => `${e.market.code}-${e.channel}`)).toEqual([
			"dk-osmm",
			"dk-psmm",
			"on-osmm",
			"on-psmm",
		]);
		// Denmark PSMM carries the welcome offer; Ontario PSMM shows copy.
		expect(
			rows.find((e) => e.market.code === "dk" && e.channel === "psmm")
				?.offerAllowed,
		).toBe(true);
		expect(
			rows.find((e) => e.market.code === "on" && e.channel === "psmm")
				?.offerAllowed,
		).toBe(false);
	});

	it("makes each channel's valid formats only, with the export's copy and the market's disclaimer", async () => {
		const id = await newResize();
		await addExports(
			db,
			{ id, brandId, marketIds: [dk], channels: ["osmm", "psmm"] },
			editor,
		);
		const [osmm, psmm] = await exportsOf(id);
		// The files need copy; the preview doesn't.
		const empty = await buildExportSpecs(db, osmm.id);
		expect(empty.ok).toBe(false);
		expect(empty.ok ? [] : empty.details).toContain("Write the copy.");
		expect((await buildExportSpecs(db, osmm.id, "png", false)).ok).toBe(true);

		await saveExportCopy(
			db,
			{
				id: osmm.id,
				copy: { lines: ["Spil nu", "Gates of Olympus"], offer: null },
			},
			editor,
		);
		const specs = await buildExportSpecs(db, osmm.id, "jpeg");
		if (!specs.ok) throw new Error(specs.message);
		expect(specs.value.map((s) => s.formatId).sort()).toEqual([
			"reels",
			"stories",
		]);
		const reels = specs.value.find((s) => s.formatId === "reels");
		expect(reels?.props.copy).toEqual(["Spil nu", "Gates of Olympus"]);
		expect(reels?.props.disclaimer.text).toBe("18+. Spil ansvarligt.");
		expect(reels?.props.win).toBeNull();
		expect(reels?.props.gameLogo).toBeNull();
		expect(reels?.filename).toBe(
			"gates-of-olympus-9x16_betinia_dk_osmm_reels.jpg",
		);

		const offerless = await buildExportSpecs(db, psmm.id);
		expect(offerless.ok ? [] : offerless.details).toContain(
			"Write the welcome offer.",
		);
		await saveExportCopy(
			db,
			{
				id: psmm.id,
				copy: {
					lines: null,
					offer: {
						intro: "",
						top: "100%",
						word: "",
						middle: "op til",
						bottom: "1000 KR",
						spins: "",
					},
				},
			},
			editor,
		);
		const psmmSpecs = await buildExportSpecs(db, psmm.id);
		if (!psmmSpecs.ok) throw new Error(psmmSpecs.message);
		expect(psmmSpecs.value.map((s) => s.formatId).sort()).toEqual([
			"portrait",
			"reels",
			"square",
			"stories",
		]);
		expect(psmmSpecs.value[0].props.offer?.text.bottom).toBe("1000 KR");
		expect(psmmSpecs.value[0].props.disclaimer.text).toBe(
			"18+. Velkomstbonus.",
		);
	});

	it("makes YouTube (PGM) on the OSMM export, with PGM's zones and disclaimer", async () => {
		const id = await newResize();
		await db
			.prepare(
				`INSERT INTO pgm_disclaimers (id, market_id, variant, body, version, status, created_at, updated_at, updated_by)
				VALUES ('p1', ?, 'default', '18+. YouTube.', 1, 'approved', ?, ?, ?)`,
			)
			.bind(dk, now, now, editor)
			.run();
		// Denmark in OSMM and YouTube, Ontario in YouTube only.
		await addExports(
			db,
			{ id, brandId, marketIds: [dk], channels: ["osmm", "pgm"] },
			editor,
		);
		await addExports(
			db,
			{ id, brandId, marketIds: [on], channels: ["psmm", "pgm"] },
			editor,
		);
		let rows = await exportsOf(id);
		expect(
			rows.map((e) => [`${e.market.code}-${e.channel}`, e.formats]),
		).toEqual([
			["dk-osmm", ["reels", "stories", "youtube"]],
			["on-osmm", ["youtube"]],
			["on-psmm", ["stories", "reels", "portrait", "square"]],
		]);
		// OSMM ticked later joins the YouTube-only export; nothing is doubled.
		const more = await addExports(
			db,
			{ id, brandId, marketIds: [on], channels: ["osmm", "pgm"] },
			editor,
		);
		expect(more.ok && more.value.ids).toEqual([]);
		rows = await exportsOf(id);
		expect(rows[1].formats).toEqual(["reels", "stories", "youtube"]);

		const [dkOsmm] = rows;
		await saveExportCopy(
			db,
			{ id: dkOsmm.id, copy: { lines: ["Spil nu", "Gates"], offer: null } },
			editor,
		);
		const specs = await buildExportSpecs(db, dkOsmm.id);
		if (!specs.ok) throw new Error(specs.message);
		const youtube = specs.value.find((s) => s.formatId === "youtube");
		const reels = specs.value.find((s) => s.formatId === "reels");
		expect(youtube?.props.format).toMatchObject({ width: 1920, height: 1080 });
		expect(youtube?.props.channel).toBe("pgm");
		expect(youtube?.props.copy).toEqual(["Spil nu", "Gates"]);
		expect(youtube?.props.disclaimer.text).toBe("18+. YouTube.");
		// YouTube has the side panel: on the left at the usual width, in the
		// neutral near-black until the brand has a colour; no other size has one.
		expect(youtube?.props.panel).toEqual({
			side: "left",
			width: 0.4,
			color: "#0b0c10",
		});
		expect(
			specs.value.find((s) => s.formatId === "reels")?.props.panel,
		).toBeUndefined();
		// The brand's own colour and the side and width the person chose.
		await db
			.prepare("UPDATE brands SET panel_color = '#0A1F44' WHERE id = ?")
			.bind(brandId)
			.run();
		const saved = await saveResizeLayout(
			db,
			{
				id,
				revision: (await getResize(db, id))?.resize.revision ?? 0,
				channel: "osmm",
				layout: { panel: { side: "right", width: 0.5 } },
			},
			editor,
		);
		expect(saved.ok).toBe(true);
		const again = await buildExportSpecs(db, dkOsmm.id);
		expect(
			again.ok &&
				again.value.find((s) => s.formatId === "youtube")?.props.panel,
		).toEqual({ side: "right", width: 0.5, color: "#0A1F44" });
		expect(reels?.props.disclaimer.text).toBe("18+. Spil ansvarligt.");
		expect(youtube?.filename).toBe(
			"gates-of-olympus-9x16_betinia_dk_pgm_youtube.png",
		);

		// YouTube can be switched off again; an OSMM export keeps one size.
		expect(
			(
				await setExportFormats(
					db,
					{ id: dkOsmm.id, formats: ["reels"] },
					editor,
				)
			).ok,
		).toBe(true);
		expect((await exportsOf(id))[0].formats).toEqual(["reels"]);
		expect(
			(
				await setExportFormats(
					db,
					{ id: rows[2].id, formats: ["youtube"] },
					editor,
				)
			).ok,
		).toBe(false);
	});

	it("shares one layout per channel, guarded by the revision", async () => {
		const id = await newResize();
		await addExports(
			db,
			{ id, brandId, marketIds: [dk, on], channels: ["osmm"] },
			editor,
		);
		const saved = await saveResizeLayout(
			db,
			{ id, revision: 1, channel: "osmm", layout: { reels: { textY: 0.1 } } },
			editor,
		);
		expect(saved).toEqual({ ok: true, value: { revision: 2 } });
		const stale = await saveResizeLayout(
			db,
			{ id, revision: 1, channel: "osmm", layout: {} },
			editor,
		);
		expect(stale).toMatchObject({ ok: false, code: "conflict" });
		const foreign = await saveResizeLayout(
			db,
			{
				id,
				revision: 2,
				channel: "osmm",
				layout: { formatArt: { reels: "not-mine" } },
			},
			editor,
		);
		expect(foreign).toMatchObject({ ok: false, code: "validation" });
		for (const e of await exportsOf(id)) {
			const specs = await buildExportSpecs(db, e.id, "png", false);
			if (!specs.ok) throw new Error(specs.message);
			expect(
				specs.value.find((s) => s.formatId === "reels")?.props.tweaks?.textY,
			).toBe(0.1);
		}
	});

	it("keeps the AI label a person's choice", async () => {
		await db
			.prepare("UPDATE markets SET ai_label = 1 WHERE id = ?")
			.bind(dk)
			.run();
		const id = await newResize();
		await addExports(
			db,
			{ id, brandId, marketIds: [dk], channels: ["osmm"] },
			editor,
		);
		const [e] = await exportsOf(id);
		expect(e.aiLabel).toBe(false);
		expect(e.usesAiLabel).toBe(true);
		const wrong = await setExportDisclaimer(
			db,
			{ id: e.id, variant: "nope", aiLabel: true },
			editor,
		);
		expect(wrong.ok).toBe(false);
		await setExportDisclaimer(
			db,
			{ id: e.id, variant: "default", aiLabel: true },
			editor,
		);
		expect((await exportsOf(id))[0].aiLabel).toBe(true);
	});

	it("offers only the game's own logos", async () => {
		const id = await newResize();
		const missing = await setResizeGame(
			db,
			{ id, gameId: "no-game", gameLogoId: null, showGameLogo: true },
			editor,
		);
		expect(missing.ok).toBe(false);
	});

	it("paints the design out for one format and every export of the channel uses it", async () => {
		const id = await newResize();
		await addExports(
			db,
			{ id, brandId, marketIds: [dk], channels: ["psmm"] },
			editor,
		);
		// The design fills 1:1 as it is (a crop): nothing to paint out.
		const filled = await expandResizeFormat(
			db,
			bucket,
			{ id, channel: "psmm", format: "square" },
			editor,
			{
				openrouterKey: "",
				falKey: "fal",
				fetcher: (async () => new Response("no")) as unknown as typeof fetch,
			},
		);
		expect(filled).toMatchObject({ ok: false, code: "validation" });
		// Shrunk to show it whole, it leaves gaps.
		await saveResizeLayout(
			db,
			{
				id,
				revision: 1,
				channel: "psmm",
				layout: { square: { artScale: 0.5625 } },
			},
			editor,
		);
		const calls: string[] = [];
		const fetcher = (async (url: string) => {
			calls.push(url);
			if (url.startsWith("https://rest.fal.ai/storage/upload/initiate"))
				return Response.json({
					upload_url: "https://upload.fal.media/put/1",
					file_url: "https://v3.fal.media/files/source.png",
				});
			if (url === "https://upload.fal.media/put/1") return new Response(null);
			if (url === `https://fal.run/${EXPAND_MODEL}`)
				return Response.json({
					image: { url: "https://v3.fal.media/files/out.png" },
				});
			if (url === "https://v3.fal.media/files/out.png")
				return new Response(png(1920, 1920), {
					headers: { "content-type": "image/png" },
				});
			return new Response("unexpected", { status: 500 });
		}) as unknown as typeof fetch;
		const result = await expandResizeFormat(
			db,
			bucket,
			{ id, channel: "psmm", format: "square" },
			editor,
			{ openrouterKey: "", falKey: "fal", fetcher },
		);
		if (!result.ok) throw new Error(result.message);
		expect(calls).toContain(`https://fal.run/${EXPAND_MODEL}`);
		const page = await getResize(db, id);
		expect(page?.layouts.psmm?.formatArt?.square).toBe(result.value.imageId);
		expect(page?.resize.revision).toBe(3);
	});

	it("queues every export's files, says which export needs fixing, and zips them by export", async () => {
		const id = await newResize();
		await addExports(
			db,
			{ id, brandId, marketIds: [dk, on], channels: ["osmm"] },
			editor,
		);
		const [dkOsmm, onOsmm] = await exportsOf(id);
		await saveExportCopy(
			db,
			{ id: dkOsmm.id, copy: { lines: ["Spil", "nu"], offer: null } },
			editor,
		);
		const woken: string[] = [];
		const renderer = {
			startStills: async (rid: string) => void woken.push(rid),
		};

		const blocked = await startResizeRenders(
			db,
			{ id, fileType: "png" },
			editor,
			renderer,
		);
		expect(blocked.ok).toBe(false);
		// Ontario has no OSMM disclaimer and no copy yet.
		expect(blocked.ok ? [] : blocked.details).toContain(
			"Betinia ON OSMM: Write the copy.",
		);
		expect(woken).toEqual([]);

		const one = await startResizeRenders(
			db,
			{ id, exportIds: [dkOsmm.id], fileType: "png" },
			editor,
			renderer,
		);
		expect(one).toMatchObject({ ok: true, value: { files: 2 } });
		expect(woken).toEqual([id]);
		const busy = await startResizeRenders(
			db,
			{ id, exportIds: [dkOsmm.id], fileType: "png" },
			editor,
			renderer,
		);
		expect(busy.ok).toBe(false);

		// The render Worker finishes them.
		await db
			.prepare(
				"UPDATE resize_renders SET status = 'done', object_key = 'resizes/' || id || '.png' WHERE resize_id = ?",
			)
			.bind(id)
			.run();
		const renders = await getResizeRenders(db, id);
		expect(renders.map((r) => [r.exportId, r.formatId, r.status])).toEqual([
			[dkOsmm.id, "stories", "done"],
			[dkOsmm.id, "reels", "done"],
		]);
		const zip = await getResizeZipFiles(db, id);
		expect(zip.map((f) => f.path).sort()).toEqual([
			"betinia-dk-osmm/gates-of-olympus-9x16_betinia_dk_osmm_reels.png",
			"betinia-dk-osmm/gates-of-olympus-9x16_betinia_dk_osmm_stories.png",
		]);
		expect(await getResizeZipFiles(db, id, onOsmm.id)).toEqual([]);

		await removeExport(db, bucket, dkOsmm.id);
		expect(await getResizeRenders(db, id)).toEqual([]);
		expect((await exportsOf(id)).map((e) => e.id)).toEqual([onOsmm.id]);
	});

	it("deletes a resize with everything made from it", async () => {
		const id = await newResize();
		await addExports(
			db,
			{ id, brandId, marketIds: [dk], channels: ["osmm"] },
			editor,
		);
		expect((await deleteResize(db, bucket, id)).ok).toBe(true);
		expect(await getResize(db, id)).toBeNull();
		const left = await db
			.prepare("SELECT count(*) AS n FROM resize_exports")
			.first<{ n: number }>();
		expect(left?.n).toBe(0);
	});

	describe("videos", () => {
		/** The first bytes of an MP4 ("ftyp" with an ISO brand), padded. */
		const mp4 = (size: number, brand = "isom") => {
			const bytes = new Uint8Array(size);
			bytes.set(new TextEncoder().encode(`\0\0\0\x18ftyp${brand}`), 0);
			return bytes;
		};
		const start = (filename = "Sugar Rush 9x16.mp4", byteSize = 300) =>
			startResizeUpload(
				db,
				bucket,
				{
					filename,
					byteSize,
					gameId: null,
					width: 1080,
					height: 1920,
					durationMs: 12_500,
				},
				editor,
				{ maxBytes: 1000, partSize: 200 },
			);

		async function uploadVideo() {
			const started = await start();
			if (!started.ok) throw new Error(started.message);
			const { uploadId } = started.value;
			const file = mp4(300);
			const parts = [];
			for (const [n, [from, to]] of [
				[0, 200],
				[200, 300],
			].entries()) {
				const part = await uploadResizePart(db, bucket, {
					uploadId,
					partNumber: n + 1,
					bytes: file.subarray(from, to),
				});
				if (!part.ok) throw new Error(part.message);
				parts.push(part.value);
			}
			const done = await completeResizeUpload(
				db,
				bucket,
				{ uploadId, parts },
				editor,
			);
			if (!done.ok) throw new Error(done.message);
			return done.value.id;
		}

		it("take MP4 or WebM in parts, and the resize appears only once complete", async () => {
			expect((await start("cut.mov")).ok).toBe(false);
			expect((await start("big.mp4", 5000)).ok).toBe(false);
			const started = await start();
			if (!started.ok) throw new Error(started.message);
			expect(started.value).toMatchObject({ partSize: 200, partCount: 2 });
			expect(await getResize(db, started.value.uploadId)).toBeNull();
			const id = await uploadVideo();
			const page = await getResize(db, id);
			expect(page?.resize).toMatchObject({
				kind: "video",
				name: "Sugar Rush 9x16",
				seconds: 12.5,
				width: 1080,
			});
			const left = await db
				.prepare("SELECT count(*) AS n FROM resize_uploads")
				.first<{ n: number }>();
			expect(left?.n).toBe(1);
		});

		it("refuse a QuickTime file named .mp4 and clean up after it", async () => {
			const started = await start();
			if (!started.ok) throw new Error(started.message);
			const refused = await uploadResizePart(db, bucket, {
				uploadId: started.value.uploadId,
				partNumber: 1,
				bytes: mp4(200, "qt  "),
			});
			expect(refused.ok).toBe(false);
			expect(refused.ok ? "" : refused.message).toContain("Export it as MP4");
			expect(
				(await abortResizeUpload(db, bucket, started.value.uploadId)).ok,
			).toBe(true);
		});

		it("render as MP4s with the copy's timing, in their own queue", async () => {
			const id = await uploadVideo();
			await addExports(
				db,
				{ id, brandId, marketIds: [dk], channels: ["osmm"] },
				editor,
			);
			const [e] = await exportsOf(id);
			await saveExportCopy(
				db,
				{ id: e.id, copy: { lines: ["Spil", "nu"], offer: null } },
				editor,
			);
			const timing = {
				in: 1.5,
				out: 9,
				inAnim: "wipe",
				outAnim: "slide-down",
			} as const;
			await saveResizeLayout(
				db,
				{ id, revision: 1, channel: "osmm", layout: { copyTiming: timing } },
				editor,
			);
			const specs = await buildExportSpecs(db, e.id);
			if (!specs.ok) throw new Error(specs.message);
			const reels = specs.value.find((s) => s.formatId === "reels");
			expect(reels?.kind).toBe("resize-video");
			expect(reels?.filename).toBe("sugar-rush-9x16_betinia_dk_osmm_reels.mp4");
			if (reels?.kind !== "resize-video") throw new Error("not a video");
			expect(reels.props.video.seconds).toBe(12.5);
			// A layout from before text blocks reads as one block with the old words.
			expect(reels.props.texts).toEqual([
				expect.objectContaining({
					id: "main",
					copy: ["Spil", "nu"],
					offer: null,
					timing,
				}),
			]);
			expect(
				Object.values(reels.files).some((f) => f.mime === "video/mp4"),
			).toBe(true);

			const expand = await expandResizeFormat(
				db,
				bucket,
				{ id, channel: "osmm", format: "reels" },
				editor,
				{ openrouterKey: "", falKey: "fal" },
			);
			expect(expand).toMatchObject({ ok: false, code: "validation" });

			const woken: string[] = [];
			const started = await startResizeRenders(
				db,
				{ id, fileType: "png" },
				editor,
				{ startStills: async (rid: string) => void woken.push(rid) },
			);
			expect(started).toMatchObject({ ok: true, value: { files: 2 } });
			const queued = await db
				.prepare(
					"SELECT file_type, status FROM resize_video_renders WHERE resize_id = ?",
				)
				.bind(id)
				.all<{ file_type: string; status: string }>();
			expect(queued.results).toEqual([
				{ file_type: "mp4", status: "queued" },
				{ file_type: "mp4", status: "queued" },
			]);
			const stills = await db
				.prepare("SELECT count(*) AS n FROM resize_renders")
				.first<{ n: number }>();
			expect(stills?.n).toBe(0);
			expect(
				(await getResizeRenders(db, id)).every((r) => r.fileType === "mp4"),
			).toBe(true);
			expect(woken).toEqual([id]);
		});

		it("are painted out by every model ticked, and the pick is drawn under the upload", async () => {
			const id = await uploadVideo();
			await addExports(
				db,
				{ id, brandId, marketIds: [dk], channels: ["psmm"] },
				editor,
			);
			const [e] = await exportsOf(id);
			const [h3, ltx] = VIDEO_MODELS;
			const submitted: { model: string; body: Record<string, unknown> }[] = [];
			let finished = false;
			const fetcher = (async (url: string, init?: RequestInit) => {
				if (url.startsWith("https://rest.fal.ai/storage/upload/initiate"))
					return Response.json({
						upload_url: "https://upload.fal.media/put/1",
						file_url: "https://v3.fal.media/files/source.mp4",
					});
				if (url === "https://upload.fal.media/put/1") return new Response(null);
				for (const m of VIDEO_MODELS)
					if (url === `https://queue.fal.run/${m.id}`) {
						submitted.push({
							model: m.id,
							body: JSON.parse(String(init?.body)),
						});
						const base = `https://queue.fal.run/${m.id}/requests/${submitted.length}`;
						return Response.json({
							request_id: String(submitted.length),
							status_url: `${base}/status`,
							response_url: base,
						});
					}
				if (url.endsWith("/status"))
					return Response.json({
						status: finished ? "COMPLETED" : "IN_PROGRESS",
					});
				if (/\/requests\/\d$/.test(url))
					return Response.json({
						video: { url: "https://v3.fal.media/files/out.mp4" },
					});
				if (url === "https://v3.fal.media/files/out.mp4")
					return new Response(mp4(64), {
						headers: { "content-type": "video/mp4" },
					});
				return new Response("unexpected", { status: 500 });
			}) as unknown as typeof fetch;
			const deps = { openrouterKey: "", falKey: "fal", fetcher };

			const started = await startVideoExpansion(
				db,
				bucket,
				{ id, format: "portrait", models: [h3.id, ltx.id] },
				editor,
				deps,
			);
			expect(started).toEqual({ ok: true, value: { started: 2, skipped: [] } });
			expect(submitted.map((s) => [s.model, s.body.aspect_ratio])).toEqual([
				[h3.id, "1:1"],
				[ltx.id, "4:5"],
			]);
			const again = await startVideoExpansion(
				db,
				bucket,
				{ id, format: "portrait", models: [h3.id] },
				editor,
				deps,
			);
			expect(again.ok).toBe(false);

			await refreshVideoJobs(db, bucket, id, deps);
			expect((await listVideoJobs(db, id)).map((j) => j.status)).toEqual([
				"running",
				"running",
			]);
			// Not done yet: it can't be picked.
			const early = (await listVideoJobs(db, id))[0];
			const notReady = await saveResizeLayout(
				db,
				{
					id,
					revision: 1,
					channel: "psmm",
					layout: { formatVideo: { portrait: early.id } },
				},
				editor,
			);
			expect(notReady).toMatchObject({ ok: false, code: "validation" });

			finished = true;
			await refreshVideoJobs(db, bucket, id, deps);
			const jobs = await listVideoJobs(db, id);
			expect(jobs.every((j) => j.status === "done" && j.mediaUrl)).toBe(true);
			const pick = jobs.find((j) => j.model === h3.id);
			if (!pick) throw new Error("no H3 job");
			const saved = await saveResizeLayout(
				db,
				{
					id,
					revision: 1,
					channel: "psmm",
					layout: { formatVideo: { portrait: pick.id } },
				},
				editor,
			);
			expect(saved.ok).toBe(true);

			const specs = await buildExportSpecs(db, e.id, "png", false);
			if (!specs.ok) throw new Error(specs.message);
			const portrait = specs.value.find((s) => s.formatId === "portrait");
			const reels = specs.value.find((s) => s.formatId === "reels");
			if (portrait?.kind !== "resize-video" || reels?.kind !== "resize-video")
				throw new Error("not videos");
			expect(portrait.props.art).toMatchObject({ width: 1080, height: 1080 });
			// The model's video as it is, the sound the upload's own.
			expect(portrait.props.overlay).toBeUndefined();
			expect(portrait.props.sound).toBe(reels.props.art.url);
			expect(Object.keys(portrait.files)).toHaveLength(
				Object.keys(reels.files).length + 1,
			);
			// Reels still shows the upload itself.
			expect(reels.props.sound).toBeUndefined();
			// With the sharp original kept, it is drawn over the middle.
			await saveResizeLayout(
				db,
				{
					id,
					revision: 2,
					channel: "psmm",
					layout: {
						formatVideo: { portrait: pick.id },
						keepOriginal: { portrait: true },
					},
				},
				editor,
			);
			const kept = await buildExportSpecs(db, e.id, "png", false);
			if (!kept.ok) throw new Error(kept.message);
			const keptPortrait = kept.value.find((s) => s.formatId === "portrait");
			if (keptPortrait?.kind !== "resize-video") throw new Error("not a video");
			expect(keptPortrait.props.overlay?.rect[2]).toBeCloseTo(0.5625);

			// A longer video than LTX takes is said so, and H3 Max still runs.
			await db
				.prepare("UPDATE resizes SET duration_ms = 90000 WHERE id = ?")
				.bind(id)
				.run();
			const long = await startVideoExpansion(
				db,
				bucket,
				{ id, format: "square", models: [h3.id, ltx.id] },
				editor,
				deps,
			);
			expect(long.ok && long.value.started).toBe(1);
			expect(long.ok && long.value.skipped[0]).toContain("up to 60 seconds");

			const wide = await startVideoExpansion(
				db,
				bucket,
				{ id, format: "youtube", models: [h3.id] },
				editor,
				deps,
			);
			expect(wide.ok && wide.value.started).toBe(1);
			// YouTube's video covers only the side its panel leaves: 1:1, not 16:9.
			expect(submitted.at(-1)?.body.aspect_ratio).toBe("1:1");

			expect((await deleteResize(db, bucket, id)).ok).toBe(false);
		});

		it("carry several text blocks, each with its own words, place and time", async () => {
			const id = await uploadVideo();
			await addExports(
				db,
				{ id, brandId, marketIds: [dk, on], channels: ["psmm"] },
				editor,
			);
			const [dkPsmm, onPsmm] = await exportsOf(id);
			const blocks = [
				{
					id: "a",
					style: "copy",
					in: 0,
					out: 4,
					inAnim: "pop",
					outAnim: "fade",
				},
				{
					id: "b",
					style: "offer",
					in: 4,
					out: null,
					inAnim: "wipe",
					outAnim: "fade",
					place: { square: { x: 0, y: -0.1, size: 1.2 } },
				},
			] as const;
			await saveResizeLayout(
				db,
				{
					id,
					revision: 1,
					channel: "psmm",
					layout: { textBlocks: [...blocks] },
				},
				editor,
			);
			const missing = await buildExportSpecs(db, dkPsmm.id);
			expect(missing.ok ? [] : missing.details).toEqual([
				"Text 1 (0.0–4.0 s): write the copy.",
				"Text 2 (from 4.0 s): write the welcome offer.",
			]);
			const offer = {
				intro: "",
				top: "100%",
				word: "",
				middle: "op til",
				bottom: "1000 KR",
				spins: "",
			};
			for (const e of [dkPsmm, onPsmm])
				await saveExportCopy(
					db,
					{
						id: e.id,
						copy: {
							lines: null,
							offer: null,
							blocks: {
								a: { lines: ["Spil", "nu"], offer: null },
								b: { lines: null, offer },
							},
						},
					},
					editor,
				);
			const specs = await buildExportSpecs(db, dkPsmm.id);
			if (!specs.ok) throw new Error(specs.message);
			const square = specs.value.find((s) => s.formatId === "square");
			if (square?.kind !== "resize-video") throw new Error("not a video");
			expect(square.props.copy).toEqual(["", ""]);
			expect(square.props.offer).toBeNull();
			expect(
				square.props.texts?.map((t) => [
					t.id,
					t.copy,
					t.offer?.text.bottom ?? null,
					t.tweaks,
				]),
			).toEqual([
				["a", ["Spil", "nu"], null, { textX: 0, textY: 0, textSize: 1 }],
				["b", ["", ""], "1000 KR", { textX: 0, textY: -0.1, textSize: 1.2 }],
			]);
			// Ontario PSMM has no offer by its rules, but the person chose one: it shows.
			const ontario = await buildExportSpecs(db, onPsmm.id);
			if (!ontario.ok) throw new Error(ontario.message);
			const onSquare = ontario.value.find((s) => s.formatId === "square");
			if (onSquare?.kind !== "resize-video") throw new Error("not a video");
			expect(onSquare.props.texts?.[1].offer?.text.top).toBe("100%");
		});
	});
});
