import { beforeEach, describe, expect, it } from "vitest";
import {
	STATIC_ART_RULES,
	STATIC_SLOT_ART_RULES,
} from "#/server/campaigns/static-prompt.server";
import proposal from "../../../manifests/legacy-of-dead.json";
import { createTestBucket, createTestD1 } from "../../../test/d1";
import type { Renderer } from "./campaign-renders.server";
import { addPgmVersion, createCampaign } from "./campaigns.server";
import { createBrand, createMarket } from "./catalog.server";
import {
	approveDisclaimer,
	createDisclaimer,
	setBadgeSizes,
} from "./compliance.server";
import { saveOffer as saveApprovedOffer } from "./disclaimer-library.server";
import { approveManifest, importProposal } from "./manifests.server";
import { slotImageChoices } from "./slot-images.server";
import {
	buildStaticSpecs,
	EXPAND_MODEL,
	editArt,
	expandForFormat,
	getArtOnlyFiles,
	getStaticPart,
	getStaticRenders,
	makeWide,
	pickHero,
	pngSize,
	prefillApprovedOffer,
	saveOffer,
	saveStatic,
	selectImage,
	setGameLogo,
	startStatic,
	startStaticRenders,
	storeImage,
	suggestOffer,
} from "./static-campaigns.server";

const editor = "member@example.com";
const now = "2026-10-14T00:00:00.000Z";
const gameId = "g-lod";
let db: D1Database;
let bucket: ReturnType<typeof createTestBucket>;
let brandId: string;
let marketId: string;
let campaignId: string;

/** A 1×1 PNG header with the given size, enough for pngSize. */
function png(width: number, height: number) {
	const bytes = new Uint8Array(33);
	bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
	const view = new DataView(bytes.buffer);
	view.setUint32(16, width);
	view.setUint32(20, height);
	return bytes;
}
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));

/** OpenRouter: the start reply on chat, a PNG sized by the request on images. */
function openRouter(reply: unknown = goodReply()) {
	const calls: { url: string; body: Record<string, unknown> }[] = [];
	const fetcher = (async (url: string, init?: RequestInit) => {
		const body = JSON.parse(String(init?.body));
		calls.push({ url, body });
		if (url.endsWith("/chat/completions"))
			return Response.json({
				model: "openai/test",
				choices: [{ message: { content: JSON.stringify(reply) } }],
			});
		const [w, h] = String(body.size).split("x").map(Number);
		return Response.json({ data: [{ b64_json: b64(png(w, h)) }] });
	}) as typeof fetch;
	return { fetcher, calls };
}
const deps = (fetcher: typeof fetch) => ({
	openrouterKey: "test-key",
	falKey: "fal-key",
	fetcher,
});

/** fal.ai: storage upload, Bria Expand, then the result file. */
function falExpand() {
	const calls: { url: string; body: unknown }[] = [];
	const fetcher = (async (url: string, init?: RequestInit) => {
		const body =
			typeof init?.body === "string" ? JSON.parse(init.body) : init?.body;
		calls.push({ url, body });
		if (url.startsWith("https://rest.fal.ai/storage/upload/initiate"))
			return Response.json({
				upload_url: "https://upload.fal.media/put/1",
				file_url: "https://v3.fal.media/files/source.png",
			});
		if (url === "https://upload.fal.media/put/1")
			return new Response(null, { status: 200 });
		if (url === `https://fal.run/${EXPAND_MODEL}`)
			return Response.json({
				image: { url: "https://v3.fal.media/files/wide.png" },
			});
		if (url === "https://v3.fal.media/files/wide.png")
			return new Response(png(2560, 1440), {
				headers: { "content-type": "image/png" },
			});
		return new Response("unexpected", { status: 500 });
	}) as typeof fetch;
	return { fetcher, calls };
}
function goodReply() {
	return {
		stills: ["altar", "doorway", "close-up"].map((idea) => ({
			idea,
			prompt: `Horus in the torch-lit tomb, ${idea} take, wings spread over golden treasure.`,
		})),
		copy: [
			["Find dit nye", "favorit-spin!"],
			["Gravkammeret", "venter"],
			["Vågn op med", "Horus"],
		],
	};
}

async function seed() {
	await db.batch([
		db
			.prepare(
				"INSERT INTO providers (id, slug, name, normalized_name, created_at, updated_at, updated_by) VALUES ('p', 'play-n-go', 'Play''n GO', 'play n go', ?, ?, ?)",
			)
			.bind(now, now, editor),
		db
			.prepare(
				"INSERT INTO games (id, slug, name, provider_id, created_at, updated_at, updated_by) VALUES (?, 'legacy-of-dead', 'Legacy of Dead', 'p', ?, ?, ?)",
			)
			.bind(gameId, now, now, editor),
		...proposal.assets.map((a) =>
			db
				.prepare(
					`INSERT INTO assets (id, game_id, category, display_label, object_key, original_filename,
						mime_type, byte_size, width, height, inline_preview, created_at, updated_at, updated_by)
					VALUES (?, ?, 'assets', ?, ?, ?, 'image/png', 4, 100, 100, 1, ?, ?, ?)`,
				)
				.bind(
					a.assetId,
					gameId,
					a.file,
					`games/${a.assetId}.png`,
					a.file,
					now,
					now,
					editor,
				),
		),
		...proposal.motion.map((m) =>
			db
				.prepare(
					`INSERT INTO motion_files (id, game_id, kind, display_label, object_key, original_filename,
						mime_type, byte_size, inline_playback, created_at, updated_at, updated_by)
					VALUES (?, ?, 'raw', ?, ?, ?, 'video/mp4', 1, 1, ?, ?, ?)`,
				)
				.bind(
					m.motionFileId,
					gameId,
					m.file,
					`motion/${m.motionFileId}.mp4`,
					m.file,
					now,
					now,
					editor,
				),
		),
	]);
	for (const a of proposal.assets)
		await bucket.put(`games/${a.assetId}.png`, png(100, 100));
	const brand = await createBrand(db, { name: "Betinia" }, editor);
	const market = await createMarket(
		db,
		{ code: "dk", name: "Denmark" },
		editor,
	);
	if (!brand.ok || !market.ok) throw new Error("seed failed");
	brandId = brand.value.id;
	marketId = market.value.id;
	const draft = await importProposal(db, gameId, editor);
	if (!draft.ok) throw new Error(draft.message);
	await approveManifest(db, { id: draft.value.id, revision: 1 }, editor);
	await db.batch([
		db
			.prepare(
				`INSERT INTO market_locales (market_id, language, currency, amount_pattern, thousands_separator,
					decimal_separator, updated_at, updated_by) VALUES (?, 'da', 'DKK', '{amount} kr', '.', ',', ?, ?)`,
			)
			.bind(marketId, now, editor),
		db
			.prepare(
				`INSERT INTO brand_files (id, brand_id, kind, display_label, object_key, original_filename, mime_type,
					byte_size, width, height, created_at, updated_at, updated_by)
				VALUES ('logo-l', ?, 'logo_light', 'Logo', 'brands/b/light.png', 'Light.png', 'image/png', 10, 600, 200, ?, ?, ?),
					('logo-d', ?, 'logo_dark', 'Logo', 'brands/b/dark.png', 'Dark.png', 'image/png', 10, 600, 200, ?, ?, ?)`,
			)
			.bind(brandId, now, now, editor, brandId, now, now, editor),
		db
			.prepare(
				`INSERT INTO compliance_files (id, market_id, kind, display_label, object_key, original_filename,
					mime_type, byte_size, width, height, display_order, created_at, updated_at, updated_by)
				VALUES ('b2', ?, 'badge', 'ROFUS', 'compliance/rofus.png', 'ROFUS.png', 'image/png', 10, 400, 100, 1, ?, ?, ?),
					('b1', ?, 'badge', '18+', 'compliance/18.png', '18.png', 'image/png', 10, 100, 100, 0, ?, ?, ?)`,
			)
			.bind(marketId, now, now, editor, marketId, now, now, editor),
		// The AI label is shared by every European market.
		db
			.prepare(
				`INSERT INTO shared_compliance_files (id, kind, display_label, object_key, original_filename,
					mime_type, byte_size, width, height, created_at, updated_at, updated_by)
				VALUES ('ai', 'ai_label', 'AI label', 'compliance/ai.png', 'AI.png', 'image/png', 10, 300, 100, ?, ?, ?)`,
			)
			.bind(now, now, editor),
		db.prepare("UPDATE markets SET ai_label = 1 WHERE id = ?").bind(marketId),
		db
			.prepare(
				`INSERT INTO disclaimers (id, market_id, channel, variant, body, ai_label_file_id, version, status,
					created_at, updated_at, updated_by)
				VALUES ('d1', ?, 'osmm', 'default', '18+. Spil ansvarligt.', NULL, 1, 'approved', ?, ?, ?),
					('d2', ?, 'osmm', 'short', '18+. ROFUS.', NULL, 1, 'approved', ?, ?, ?)`,
			)
			.bind(marketId, now, now, editor, marketId, now, now, editor),
	]);
	const created = await createCampaign(
		db,
		{
			gameId,
			brandId,
			marketId,
			channel: "osmm",
			brief: "",
			startsWith: "static",
			focus: "character",
		},
		editor,
	);
	if (!created.ok) throw new Error(created.message);
	campaignId = created.value.id;
}

const revisionOf = async () =>
	(
		await db
			.prepare("SELECT revision FROM campaigns WHERE id = ?")
			.bind(campaignId)
			.first<{ revision: number }>()
	)?.revision ?? 0;

beforeEach(async () => {
	db = await createTestD1();
	bucket = createTestBucket();
	await seed();
});

describe("static campaigns", () => {
	it("are created without a win amount and open on the static tab", async () => {
		const row = await db
			.prepare(
				"SELECT starts_with, focus, win_amount FROM campaigns WHERE id = ?",
			)
			.bind(campaignId)
			.first<{ starts_with: string; focus: string; win_amount: number }>();
		expect(row).toMatchObject({ starts_with: "static", focus: "character" });
		expect(row?.win_amount).toBeGreaterThan(0);
	});

	it("make three art options and three copy options, picking the first", async () => {
		const { fetcher, calls } = openRouter();
		const result = await startStatic(
			db,
			bucket,
			campaignId,
			editor,
			deps(fetcher),
		);
		expect(result).toEqual({ ok: true, value: { images: 3 } });
		const images = calls.filter((c) => c.url.endsWith("/images/generations"));
		expect(images).toHaveLength(3);
		for (const call of images) {
			expect(call.body.size).toBe("1024x1536");
			expect(String(call.body.prompt)).toContain(STATIC_ART_RULES);
			// The hero, then the game's symbols, named for the image model.
			expect(String(call.body.prompt)).toMatch(
				/References in order: 1 the hero; 2 a game symbol; 3 a game symbol\.$/,
			);
			expect(call.body.input_references).toHaveLength(3);
		}
		const part = await getStaticPart(db, campaignId, false);
		expect(part?.images.filter((i) => i.shape === "tall")).toHaveLength(3);
		expect(part?.images.filter((i) => i.selected)).toHaveLength(1);
		expect(part?.images[0].width).toBe(1024);
		expect(part?.images[0].details).toBeNull();
		expect(part?.copy.options).toHaveLength(3);
		expect(part?.copy.lines).toEqual(["Find dit nye", "favorit-spin!"]);
		expect(part?.disclaimerVariants).toEqual(["default", "short"]);
		// Admins see the prompt behind each image.
		const admin = await getStaticPart(db, campaignId, true);
		expect(admin?.images[0].details?.prompt).toContain("Horus");
	});

	it("write only the copy for the person's own art", async () => {
		await storeImage(db, bucket, campaignId, editor, {
			shape: "tall",
			source: "concept",
			model: "upload",
			prompt: "The designer's own art.",
			bytes: new Uint8Array([1, 2, 3]),
			mime: "image/jpeg",
			width: 1024,
			height: 1536,
			select: true,
		});
		const { fetcher, calls } = openRouter();
		const result = await startStatic(
			db,
			bucket,
			campaignId,
			editor,
			deps(fetcher),
		);
		expect(result.ok).toBe(true);
		expect(calls.filter((c) => c.url.endsWith("/images/generations"))).toEqual(
			[],
		);
		const part = await getStaticPart(db, campaignId, false);
		expect(part?.images.map((i) => [i.own, i.selected])).toEqual([
			[true, true],
		]);
		expect(part?.copy.options).toHaveLength(3);
	});

	it("use the person's character instead of the AI's choice", async () => {
		const anubis =
			proposal.assets.find((a) => a.subject === "anubis")?.assetId ?? "";
		await db
			.prepare("UPDATE campaigns SET hero_asset_id = ? WHERE id = ?")
			.bind(anubis, campaignId)
			.run();
		const { fetcher, calls } = openRouter();
		await startStatic(db, bucket, campaignId, editor, deps(fetcher));
		const chat = calls.find((c) => !c.url.endsWith("/images/generations"));
		expect(JSON.stringify(chat?.body)).toContain(anubis);
		const row = await db
			.prepare(
				"SELECT asset_ids FROM campaign_images WHERE campaign_id = ? LIMIT 1",
			)
			.bind(campaignId)
			.first<{ asset_ids: string }>();
		expect(JSON.parse(row?.asset_ids ?? "[]")).toContain(anubis);
	});

	it("keep the person's copy when more options are made", async () => {
		await startStatic(
			db,
			bucket,
			campaignId,
			editor,
			deps(openRouter().fetcher),
		);
		await saveStatic(
			db,
			{
				id: campaignId,
				revision: await revisionOf(),
				settings: {},
				lines: ["Min egen", "tekst"],
				aiLabel: false,
			},
			editor,
		);
		await startStatic(
			db,
			bucket,
			campaignId,
			editor,
			deps(openRouter().fetcher),
		);
		const part = await getStaticPart(db, campaignId, false);
		expect(part?.copy.lines).toEqual(["Min egen", "tekst"]);
		expect(part?.images.filter((i) => i.shape === "tall")).toHaveLength(6);
		expect(part?.images.filter((i) => i.selected)).toHaveLength(1);
	});

	it("refuse to start without a manifest hero or an API key", async () => {
		expect(
			(
				await startStatic(db, bucket, campaignId, editor, {
					openrouterKey: "",
					falKey: "",
				})
			).ok,
		).toBe(false);
		const bad = await startStatic(
			db,
			bucket,
			campaignId,
			editor,
			deps(openRouter({ stills: [], copy: [] }).fetcher),
		);
		expect(bad.ok).toBe(false);
		expect((await getStaticPart(db, campaignId, false))?.images).toHaveLength(
			0,
		);
	});

	it("pick one art option for every format", async () => {
		await startStatic(
			db,
			bucket,
			campaignId,
			editor,
			deps(openRouter().fetcher),
		);
		let part = await getStaticPart(db, campaignId, false);
		const other = part?.images.find((i) => !i.selected);
		expect(
			(await selectImage(db, { campaignId, imageId: other?.id ?? "" })).ok,
		).toBe(true);
		part = await getStaticPart(db, campaignId, false);
		expect(part?.images.filter((i) => i.selected).map((i) => i.id)).toEqual([
			other?.id,
		]);
		expect(
			(await selectImage(db, { campaignId: "other", imageId: other?.id ?? "" }))
				.ok,
		).toBe(false);
	});

	it("change an art option with every model picked, at once", async () => {
		await startStatic(
			db,
			bucket,
			campaignId,
			editor,
			deps(openRouter().fetcher),
		);
		const before = await getStaticPart(db, campaignId, false);
		const source = before?.images.find((i) => i.selected);
		const models = [
			"openai/gpt-image-2.5-sunburst",
			"google/gemini-nano-banana-2.1",
		];
		const { fetcher, calls } = openRouter();
		const result = await editArt(
			db,
			bucket,
			{
				campaignId,
				imageId: source?.id ?? "",
				request: "night instead of day",
				models,
			},
			editor,
			deps(fetcher),
		);
		expect(result).toEqual({ ok: true, value: { images: 2, failed: 0 } });
		const images = calls.filter((c) => c.url.endsWith("/images/generations"));
		expect(images.map((c) => c.body.model).sort()).toEqual([...models].sort());
		for (const call of images) {
			expect(String(call.body.prompt)).toMatch(
				/^Edit the attached image: night instead of day\./,
			);
			// The art itself is the one image sent, as every model takes it.
			const refs = call.body.input_references as {
				image_url: { url: string };
			}[];
			expect(refs).toHaveLength(1);
			expect(refs[0].image_url.url).toMatch(/^data:image\/png;base64,/);
			expect(call.body.image).toBeUndefined();
		}
		const part = await getStaticPart(db, campaignId, false);
		const changed = part?.images.filter((i) => i.editedWith) ?? [];
		expect(changed.map((i) => i.editedWith).sort()).toEqual([...models].sort());
		for (const image of changed) {
			expect(image.parentId).toBe(source?.id);
			expect(image.request).toBe("night instead of day");
			expect(image.selected).toBe(false);
		}
		// The original stays picked.
		expect(part?.images.find((i) => i.selected)?.id).toBe(source?.id);
	});

	it("keep the changes that came back when a model fails", async () => {
		await startStatic(
			db,
			bucket,
			campaignId,
			editor,
			deps(openRouter().fetcher),
		);
		const source = (await getStaticPart(db, campaignId, false))?.images[0];
		const good = openRouter().fetcher;
		const fetcher = (async (url: string, init?: RequestInit) =>
			String(init?.body).includes("flux")
				? Response.json({ error: { message: "busy" } }, { status: 503 })
				: good(url, init)) as typeof fetch;
		const input = {
			campaignId,
			imageId: source?.id ?? "",
			request: "brighter gold",
			models: [
				"black-forest-labs/flux-3-image",
				"openai/gpt-image-2.5-sunburst",
			],
		};
		expect(await editArt(db, bucket, input, editor, deps(fetcher))).toEqual({
			ok: true,
			value: { images: 1, failed: 1 },
		});
		// Every model failing says why; nothing is stored.
		const failed = await editArt(
			db,
			bucket,
			{ ...input, models: ["black-forest-labs/flux-3-image"] },
			editor,
			deps(fetcher),
		);
		expect(failed).toMatchObject({ ok: false, code: "upstream" });
		expect(
			(
				await editArt(
					db,
					bucket,
					{ ...input, request: " " },
					editor,
					deps(good),
				)
			).ok,
		).toBe(false);
		expect(
			(
				await editArt(
					db,
					bucket,
					{ ...input, imageId: "missing" },
					editor,
					deps(good),
				)
			).ok,
		).toBe(false);
	});

	it("expand the picked art to 16:9 once per pick, only for the YouTube (PGM) version", async () => {
		await startStatic(
			db,
			bucket,
			campaignId,
			editor,
			deps(openRouter().fetcher),
		);
		const { fetcher, calls } = falExpand();
		// Landscape is no longer part of the default pack (owner, 2026-10-23).
		expect(
			await makeWide(db, bucket, campaignId, editor, deps(fetcher)),
		).toMatchObject({
			ok: false,
			message: "Add the YouTube (PGM) version first.",
		});
		expect(calls).toHaveLength(0);
		await addPgmVersion(db, campaignId, editor);
		expect(
			await makeWide(db, bucket, campaignId, editor, deps(fetcher)),
		).toEqual({
			ok: true,
			value: { made: 1 },
		});
		const run = calls.find((c) => c.url.endsWith(EXPAND_MODEL));
		expect(run?.body).toMatchObject({
			image_url: "https://v3.fal.media/files/source.png",
			canvas_size: [2560, 1440],
			original_image_size: [960, 1440],
			original_image_location: [179, 0],
		});
		expect(
			await makeWide(db, bucket, campaignId, editor, deps(fetcher)),
		).toEqual({ ok: true, value: { made: 0 } });
		const part = await getStaticPart(db, campaignId, false);
		const picked = part?.images.find((i) => i.selected);
		const wide = part?.images.find((i) => i.expanded);
		expect(wide?.parentId).toBe(picked?.id);
		expect(wide?.width).toBe(2560);
		expect(
			(
				await makeWide(db, bucket, campaignId, editor, {
					...deps(fetcher),
					falKey: "",
				})
			).ok,
		).toBe(false);
	});

	it("paint the art out where it leaves gaps in one format, and use it there only", async () => {
		await startStatic(
			db,
			bucket,
			campaignId,
			editor,
			deps(openRouter().fetcher),
		);
		const { fetcher, calls } = falExpand();
		const expand = () =>
			expandForFormat(
				db,
				bucket,
				{ id: campaignId, format: "reels" },
				editor,
				deps(fetcher),
			);
		// Covering the frame, there is nothing to fill.
		expect(await expand()).toMatchObject({
			ok: false,
			message: "The art already fills this format.",
		});
		await saveStatic(
			db,
			{
				id: campaignId,
				revision: await revisionOf(),
				settings: { reels: { artScale: 0.5 } },
				lines: ["Spil", "nu"],
			},
			editor,
		);
		const made = await expand();
		if (!made.ok) throw new Error(made.message);
		const run = calls.find((c) => c.url.endsWith(EXPAND_MODEL));
		// 1024x1536 art at half the cover size in 1080x1920, at its own resolution.
		expect(run?.body).toMatchObject({
			canvas_size: [1728, 3072],
			original_image_size: [1024, 1536],
			original_image_location: [352, 768],
		});
		const part = await getStaticPart(db, campaignId, false);
		expect(part?.settings.formatArt?.reels).toBe(made.value.imageId);
		expect(part?.settings.reels).toMatchObject({
			artScale: 1,
			artX: 0,
			artY: 0,
		});
		// Never an art option, and only Reels shows it.
		expect(part?.images.find((i) => i.id === made.value.imageId)?.shape).toBe(
			"square",
		);
		const built = await buildStaticSpecs(db, campaignId);
		if (!built.ok) throw new Error(built.message);
		const art = (id: string) => {
			const spec = built.value.find((s) => s.formatId === id);
			return spec?.files[spec.props.art.url.slice(5)]?.key;
		};
		expect(art("reels")).not.toBe(art("stories"));
		// Another pick: Reels goes back to the pick.
		const other = part?.images.find((i) => i.shape === "tall" && !i.selected);
		if (!other) throw new Error("no other option");
		await selectImage(db, { campaignId, imageId: other.id });
		const again = await buildStaticSpecs(db, campaignId);
		if (!again.ok) throw new Error(again.message);
		const keys = new Set(
			again.value.map((s) => s.files[s.props.art.url.slice(5)]?.key),
		);
		expect(keys.size).toBe(1);
	});

	it("download the picked art alone, with its YouTube size once made, and an older 1200x628 one", async () => {
		expect(await getArtOnlyFiles(db, campaignId)).toEqual([]);
		await startStatic(
			db,
			bucket,
			campaignId,
			editor,
			deps(openRouter().fetcher),
		);
		const tallOnly = await getArtOnlyFiles(db, campaignId);
		expect(tallOnly.map((f) => f.filename)).toEqual([
			expect.stringMatching(/_art\.png$/),
		]);
		await addPgmVersion(db, campaignId, editor);
		await makeWide(db, bucket, campaignId, editor, deps(falExpand().fetcher));
		const both = await getArtOnlyFiles(db, campaignId);
		expect(both.map((f) => f.filename)).toEqual([
			tallOnly[0].filename,
			tallOnly[0].filename.replace(".png", "_youtube.png"),
		]);
		expect(new Set(both.map((f) => f.object_key)).size).toBe(2);
		// A campaign's 1200x628 expansion from before still downloads.
		await db
			.prepare(
				"UPDATE campaign_images SET width = 2400, height = 1256 WHERE shape = 'wide'",
			)
			.run();
		expect((await getArtOnlyFiles(db, campaignId))[1].filename).toBe(
			tallOnly[0].filename.replace(".png", "_landscape.png"),
		);
	});

	it("save the editor with a revision check", async () => {
		const revision = await revisionOf();
		const saved = await saveStatic(
			db,
			{
				id: campaignId,
				revision,
				settings: {
					logo: "dark",
					all: { logoY: 0.1 },
					reels: { textSize: 1.2 },
				},
				lines: ["Spil", "nu"],
				aiLabel: true,
			},
			editor,
		);
		expect(saved.ok).toBe(true);
		const stale = await saveStatic(
			db,
			{ id: campaignId, revision, settings: {}, lines: null, aiLabel: false },
			editor,
		);
		expect(stale).toMatchObject({ ok: false, code: "conflict" });
		const part = await getStaticPart(db, campaignId, false);
		expect(part?.settings.logo).toBe("dark");
		expect(part?.aiLabel).toBe(true);
		expect(part?.copy.lines).toEqual(["Spil", "nu"]);
	});
});

describe("static specs and renders", () => {
	beforeEach(async () => {
		await startStatic(
			db,
			bucket,
			campaignId,
			editor,
			deps(openRouter().fetcher),
		);
	});

	it("say what's missing before there is art", async () => {
		await db.prepare("UPDATE campaign_images SET selected = 0").run();
		const specs = await buildStaticSpecs(db, campaignId);
		expect(specs.ok).toBe(false);
		if (!specs.ok) expect(specs.details).toContain("Pick an art option.");
	});

	it("size the badges as the market set them, per format", async () => {
		expect(
			(
				await setBadgeSizes(db, {
					marketId,
					sizes: { reels: 0.6, landscape: 1.25 },
				})
			).ok,
		).toBe(true);
		const built = await buildStaticSpecs(db, campaignId, "png", false);
		if (!built.ok) throw new Error(built.message);
		const scale = Object.fromEntries(
			built.value.map((s) => [s.formatId, s.props.disclaimer.badgeScale]),
		);
		// A 1200x628 size saved before the format was dropped still reads.
		expect(scale).toEqual({ reels: 0.6, stories: undefined });
		// Back to the template's size everywhere.
		await setBadgeSizes(db, { marketId, sizes: {} });
		const row = await db
			.prepare("SELECT badge_sizes FROM markets WHERE id = ?")
			.bind(marketId)
			.first<{ badge_sizes: string | null }>();
		expect(row?.badge_sizes).toBeNull();
		expect((await setBadgeSizes(db, { marketId: "nope", sizes: {} })).ok).toBe(
			false,
		);
	});

	it("resolve every format from the saved state", async () => {
		await db
			.prepare(
				"UPDATE assets SET width = 2681, height = 752 WHERE original_filename = 'legacyofdead_Logo.png'",
			)
			.run();
		await saveStatic(
			db,
			{
				id: campaignId,
				revision: await revisionOf(),
				settings: {
					logo: "dark",
					disclaimer: "short",
					landscape: { artX: 0.2 },
				},
				lines: ["Spil", "nu"],
				aiLabel: true,
			},
			editor,
		);
		const built = await buildStaticSpecs(db, campaignId, "jpeg");
		expect(built.ok).toBe(true);
		if (!built.ok) return;
		const byId = Object.fromEntries(built.value.map((s) => [s.formatId, s]));
		// OSMM: Reels and Stories only (owner, 2026-10-23).
		expect(Object.keys(byId)).toEqual(["reels", "stories"]);
		// The picked art in every format.
		const arts = new Set(built.value.map((spec) => spec.props.art.url));
		expect(arts.size).toBe(1);
		// Game logos from the manifest, trimmed.
		const squareLogo = byId.reels.props.gameLogo;
		expect(squareLogo).toBeTruthy();
		expect(byId.reels.trim).toContain(squareLogo?.url.slice(5));
		const reels = byId.reels;
		expect(reels.kind).toBe("still");
		expect(reels.imageFormat).toBe("jpeg");
		expect(reels.filename).toBe("legacy-of-dead_betinia_dk_osmm_reels.jpg");
		expect(reels.props.copy).toEqual(["Spil", "nu"]);
		expect(reels.props.disclaimer.text).toBe("18+. ROFUS.");
		const label = reels.props.aiLabel?.url.slice("file:".length) ?? "";
		expect(reels.files[label].key).toBe("compliance/ai.png");
		expect(reels.props.aiLabel?.width).toBe(300);
		// Every badge of the market, in order, all shown.
		const badgeKeys = (reels.props.disclaimer.badges ?? []).map(
			(b) => reels.files[b.url.slice(5)].key,
		);
		expect(badgeKeys).toEqual(["compliance/18.png", "compliance/rofus.png"]);
		expect(reels.props.disclaimer.badge?.url).toBe(
			reels.props.disclaimer.badges?.[0].url,
		);
		// A 1200x628 setting saved earlier stays saved, but nothing renders it.
		expect(byId.landscape).toBeUndefined();
		// The dark logo, its file listed and trimmed.
		const logoName = reels.props.brand.logo.url.slice("file:".length);
		expect(reels.files[logoName].key).toBe("brands/b/dark.png");
		expect(reels.trim).toEqual([logoName, reels.props.gameLogo?.url.slice(5)]);
		// Every referenced file is in the spec.
		for (const spec of built.value)
			for (const name of JSON.stringify(spec.props).match(/file:[^"]+/g) ?? [])
				expect(spec.files[name.slice(5)]).toBeDefined();
	});

	it("leave out the game logo and the copy when switched off, in the files only", async () => {
		await saveStatic(
			db,
			{
				id: campaignId,
				revision: await revisionOf(),
				settings: { disclaimer: "short" },
				lines: ["Spil", "nu"],
				aiLabel: true,
			},
			editor,
		);
		// An autosave without the language or the AI label keeps them.
		await saveStatic(
			db,
			{
				id: campaignId,
				revision: await revisionOf(),
				settings: { showGameLogo: false, showCopy: false },
				lines: ["Spil", "nu"],
			},
			editor,
		);
		const part = await getStaticPart(db, campaignId, false);
		expect(part?.settings.disclaimer).toBe("short");
		expect(part?.aiLabel).toBe(true);
		const files = await buildStaticSpecs(db, campaignId);
		if (!files.ok) throw new Error(files.message);
		for (const spec of files.value) {
			expect(spec.props.gameLogo).toBeNull();
			expect(spec.props.copy).toEqual(["", ""]);
			expect(spec.props.offer).toBeNull();
		}
		// The preview keeps both, so the editor can switch them back on.
		const preview = await buildStaticSpecs(db, campaignId, "png", false);
		if (!preview.ok) throw new Error(preview.message);
		expect(preview.value[0].props.gameLogo).toBeTruthy();
		expect(preview.value[0].props.copy).toEqual(["Spil", "nu"]);
	});

	it("show the picked game logo in every format, or pick automatically", async () => {
		// A wide logo, so the automatic choice differs between shapes.
		await db
			.prepare(
				"UPDATE assets SET width = 2681, height = 752 WHERE original_filename = 'legacyofdead_Logo.png'",
			)
			.run();
		const part = await getStaticPart(db, campaignId, false);
		const choices = part?.gameLogos ?? [];
		expect(choices.length).toBeGreaterThan(1);
		expect(part?.gameLogoId).toBeNull();

		const logoKeys = async () => {
			const built = await buildStaticSpecs(db, campaignId);
			if (!built.ok) throw new Error(built.message);
			return new Set(
				built.value.map((spec) => {
					const name = spec.props.gameLogo?.url.slice(5) ?? "";
					return spec.files[name]?.key;
				}),
			);
		};
		expect((await logoKeys()).size).toBe(1);

		const picked = choices[1].assetId;
		expect(
			(await setGameLogo(db, { id: campaignId, assetId: picked }, editor)).ok,
		).toBe(true);
		expect((await getStaticPart(db, campaignId, false))?.gameLogoId).toBe(
			picked,
		);
		const keys = await logoKeys();
		expect(keys.size).toBe(1);
		const key = await db
			.prepare("SELECT object_key FROM assets WHERE id = ?")
			.bind(picked)
			.first<string>("object_key");
		expect([...keys][0]).toBe(key);

		// Only this game's logos; null goes back to automatic.
		expect(
			(await setGameLogo(db, { id: campaignId, assetId: "not-a-logo" }, editor))
				.ok,
		).toBe(false);
		await setGameLogo(db, { id: campaignId, assetId: null }, editor);
		expect((await logoKeys()).size).toBe(1);
	});

	it("need an AI label image for files, not for the preview", async () => {
		await saveStatic(
			db,
			{
				id: campaignId,
				revision: await revisionOf(),
				settings: {},
				lines: ["Spil", "nu"],
				aiLabel: true,
			},
			editor,
		);
		await db.prepare("DELETE FROM shared_compliance_files").run();
		const files = await buildStaticSpecs(db, campaignId);
		expect(files.ok).toBe(false);
		if (!files.ok) expect(files.message).toMatch(/No AI label image/);
		expect((await buildStaticSpecs(db, campaignId, "png", false)).ok).toBe(
			true,
		);
	});

	it("make PSMM's posts as well, and the art stays tall when expanded", async () => {
		await addPgmVersion(db, campaignId, editor);
		await makeWide(db, bucket, campaignId, editor, deps(falExpand().fetcher));
		await db
			.prepare(
				"UPDATE campaigns SET channel = 'psmm', pgm_shown = 0 WHERE id = ?",
			)
			.bind(campaignId)
			.run();
		const built = await buildStaticSpecs(db, campaignId, "png", false);
		if (!built.ok) throw new Error(built.message);
		const byId = Object.fromEntries(built.value.map((s) => [s.formatId, s]));
		expect(Object.keys(byId)).toEqual([
			"stories",
			"reels",
			"portrait",
			"square",
		]);
		expect(byId.square.props.format).toMatchObject({
			width: 1080,
			height: 1080,
			safe: [[33, 33, 1014, 1014]],
			disclaimer: null,
		});
		expect(byId.stories.props.format.disclaimer).toEqual([65, 1741, 950, 141]);
		expect(byId.stories.props.format.brandLogo).toBeUndefined();
		for (const spec of built.value) expect(spec.props.art.width).toBe(1024);
	});

	it("make the YouTube (PGM) file from the 16:9 art, with OSMM's disclaimer until PGM has its own", async () => {
		// Without the PGM version, no channel makes anything wide.
		const before = await buildStaticSpecs(db, campaignId, "png", false);
		if (!before.ok) throw new Error(before.message);
		expect(before.value.map((s) => s.formatId)).toEqual(["reels", "stories"]);
		await addPgmVersion(db, campaignId, editor);
		await makeWide(db, bucket, campaignId, editor, deps(falExpand().fetcher));
		const built = await buildStaticSpecs(db, campaignId, "png", false);
		if (!built.ok) throw new Error(built.message);
		expect(built.value.map((s) => s.formatId)).toEqual(["youtube"]);
		const [spec] = built.value;
		expect(spec.filename).toMatch(/_pgm_youtube\.png$/);
		expect(spec.props.channel).toBe("pgm");
		expect(spec.props.format).toMatchObject({
			width: 1920,
			height: 1080,
			disclaimer: [705, 858, 871, 222],
		});
		expect(spec.props.format.safe).toHaveLength(3);
		expect(spec.props.art.width).toBe(2560);
		expect(spec.props.offer).toBeNull();
		// PGM without its own disclaimer uses the OSMM one; the market's
		// badges show as in every version.
		expect(spec.props.disclaimer.text).toBe("18+. Spil ansvarligt.");
		expect(spec.props.disclaimer.badges).toHaveLength(2);
		const draft = await createDisclaimer(
			db,
			{
				marketId,
				channel: "pgm",
				variant: "default",
				body: "18+. YouTube.",
				badgeFileId: null,
			},
			editor,
		);
		if (!draft.ok) throw new Error(draft.message);
		// A draft isn't used.
		const drafted = await buildStaticSpecs(db, campaignId, "png", false);
		if (!drafted.ok) throw new Error(drafted.message);
		expect(drafted.value[0].props.disclaimer.text).toBe(
			"18+. Spil ansvarligt.",
		);
		await approveDisclaimer(db, { id: draft.value.id, revision: 1 }, editor);
		const own = await buildStaticSpecs(db, campaignId, "png", false);
		if (!own.ok) throw new Error(own.message);
		expect(own.value[0].props.disclaimer.text).toBe("18+. YouTube.");
		// PGM's files don't wait for OSMM or PSMM to be chosen.
		await db
			.prepare("UPDATE campaigns SET channel_chosen = 0 WHERE id = ?")
			.bind(campaignId)
			.run();
		const renderer = { start: async () => {}, startStills: async () => {} };
		expect(
			(await startStaticRenders(db, campaignId, "png", editor, renderer)).ok,
		).toBe(true);
		const renders = await getStaticRenders(db, campaignId);
		expect(renders.map((r) => [r.channel, r.formatId])).toEqual([
			["pgm", "youtube"],
		]);
	});

	it("queue one file per format and wake the renderer", async () => {
		const woken: string[] = [];
		const renderer: Renderer = {
			start: async () => {},
			startStills: async (id) => void woken.push(id),
		};
		const started = await startStaticRenders(
			db,
			campaignId,
			"png",
			editor,
			renderer,
		);
		expect(started.ok).toBe(true);
		expect(woken).toEqual([campaignId]);
		const rows = await getStaticRenders(db, campaignId);
		expect(rows).toHaveLength(2);
		expect(
			rows.every((r) => r.status === "queued" && r.fileType === "png"),
		).toBe(true);
		// One batch at a time.
		expect(
			(await startStaticRenders(db, campaignId, "png", editor, renderer)).ok,
		).toBe(false);
	});

	it("fail clearly on a renderer from before static ads", async () => {
		const old: Renderer = { start: async () => {} };
		const started = await startStaticRenders(
			db,
			campaignId,
			"png",
			editor,
			old,
		);
		expect(started).toMatchObject({ ok: false, code: "upstream" });
		const rows = await getStaticRenders(db, campaignId);
		expect(rows.every((r) => r.status === "failed")).toBe(true);
		expect(rows[0].error).toMatch(/hasn't been updated/);
	});
});

describe("PSMM welcome offer", () => {
	let psmmId: string;
	beforeEach(async () => {
		await db
			.prepare(
				`INSERT INTO disclaimers (id, market_id, channel, variant, body, version, status,
					created_at, updated_at, updated_by)
				VALUES ('dp', ?, 'psmm', 'default', '18+. Bonus 100% op til 1.000 kr. Kun nye kunder.', 1, 'approved', ?, ?, ?)`,
			)
			.bind(marketId, now, now, editor)
			.run();
		const created = await createCampaign(
			db,
			{
				gameId,
				brandId,
				marketId,
				channel: "psmm",
				brief: "",
				startsWith: "static",
			},
			editor,
		);
		if (!created.ok) throw new Error(created.message);
		psmmId = created.value.id;
	});

	it("is left out where the market allows no offer, and the rules reach the AI", async () => {
		await db
			.prepare(
				`INSERT INTO market_rules (market_id, rules, notes, created_at, updated_at, updated_by)
				VALUES (?, '["no_welcome_offer","no_money_imagery"]', 'Ambassadors only.', ?, ?, ?)`,
			)
			.bind(marketId, now, now, editor)
			.run();
		const { fetcher, calls } = openRouter({
			...goodReply(),
			offer: { intro: "", top: "100%", middle: "op til", bottom: "1000 kr" },
		});
		await startStatic(db, bucket, psmmId, editor, deps(fetcher));
		const chat = calls.find((c) => c.url.endsWith("/chat/completions"));
		const sent = JSON.stringify(chat?.body);
		// No offer terms asked for, and the market's rules in the system prompt.
		expect(sent).not.toContain("op til 1.000 kr");
		expect(sent).toContain("Market rules for");
		expect(sent).toContain("Ambassadors only.");
		// Every image prompt carries the visual rules.
		const images = calls.filter((c) => c.url.endsWith("/images/generations"));
		expect(images.length).toBeGreaterThan(0);
		for (const c of images)
			expect(String(c.body.prompt)).toMatch(/No gold coins/);
		const part = await getStaticPart(db, psmmId, false);
		expect(part?.offerAllowed).toBe(false);
		expect(part?.copy.offer).toBeNull();
		const built = await buildStaticSpecs(db, psmmId);
		if (!built.ok) throw new Error(built.message);
		expect(built.value[0].props.offer).toBeNull();
		// Saving an offer is refused too.
		const revision =
			(
				await db
					.prepare("SELECT revision FROM campaigns WHERE id = ?")
					.bind(psmmId)
					.first<{ revision: number }>()
			)?.revision ?? 0;
		expect(
			(
				await saveOffer(
					db,
					{
						id: psmmId,
						revision,
						offer: {
							intro: "",
							top: "100%",
							word: "",
							middle: "op til",
							bottom: "1000 kr",
							spins: "",
						},
						layout: "side",
					},
					editor,
				)
			).ok,
		).toBe(false);
	});

	it("is written from the market's offer terms and kept as the person edits it", async () => {
		const { fetcher, calls } = openRouter({
			...goodReply(),
			offer: {
				intro: "x",
				top: "100%",
				middle: "Velkomstbonus op til",
				bottom: "1000 kr",
				spins: "",
			},
			intros: ["Vågn op!", "Find Horus", "Gravens skat"],
		});
		await startStatic(db, bucket, psmmId, editor, deps(fetcher));
		const chat = calls.find((c) => c.url.endsWith("/chat/completions"));
		expect(JSON.stringify(chat?.body)).toContain("op til 1.000 kr");
		let part = await getStaticPart(db, psmmId, false);
		expect(part?.channel).toBe("psmm");
		// A reply without the word still reads, the word left empty.
		expect(part?.copy.offer).toEqual({
			intro: "",
			top: "100%",
			word: "",
			middle: "Velkomstbonus op til",
			bottom: "1000 kr",
			spins: "",
		});
		expect(part?.copy.intros).toHaveLength(3);
		const revision = (
			await db
				.prepare("SELECT revision FROM campaigns WHERE id = ?")
				.bind(psmmId)
				.first<{ revision: number }>()
		)?.revision;
		await saveStatic(
			db,
			{
				id: psmmId,
				revision: revision ?? 0,
				settings: { offerLayout: "side" },
				lines: null,
				offer: {
					intro: "Vågn op!",
					top: "100%",
					word: "bonus",
					middle: "op til",
					bottom: "1000 kr",
					spins: "",
				},
				aiLabel: false,
			},
			editor,
		);
		const built = await buildStaticSpecs(db, psmmId);
		if (!built.ok) throw new Error(built.message);
		expect(built.value[0].props.offer).toEqual({
			text: {
				intro: "Vågn op!",
				top: "100%",
				word: "bonus",
				middle: "op til",
				bottom: "1000 kr",
				spins: "",
			},
			layout: "side",
			icon: null,
		});
		// More options don't replace the person's offer.
		await startStatic(db, bucket, psmmId, editor, deps(fetcher));
		part = await getStaticPart(db, psmmId, false);
		expect(part?.copy.offer?.intro).toBe("Vågn op!");
		// The rotated arrangement, and the free spins line with the brand's
		// icon (stored as a brand badge), which the render trims.
		await db
			.prepare(
				`INSERT INTO brand_files (id, brand_id, kind, display_label, object_key, original_filename, mime_type,
					byte_size, width, height, created_at, updated_at, updated_by)
				VALUES ('spins', ?, 'badge', 'Spins', 'brands/b/spins.png', 'Spins.png', 'image/png', 10, 300, 280, ?, ?, ?)`,
			)
			.bind(brandId, now, now, editor)
			.run();
		const withSpins = {
			...(part?.copy.offer ?? {
				intro: "",
				top: "100%",
				word: "",
				middle: "op til",
				bottom: "1000 kr",
			}),
			spins: "hasta 50 tiradas gratis",
		};
		expect(
			(
				await saveOffer(
					db,
					{
						id: psmmId,
						revision:
							(
								await db
									.prepare("SELECT revision FROM campaigns WHERE id = ?")
									.bind(psmmId)
									.first<{ revision: number }>()
							)?.revision ?? 0,
						offer: withSpins,
						layout: "rotated",
					},
					editor,
				)
			).ok,
		).toBe(true);
		await db
			.prepare(
				'UPDATE brands SET offer_layouts = \'["side","rotated"]\' WHERE id = (SELECT brand_id FROM campaigns WHERE id = ?)',
			)
			.bind(psmmId)
			.run();
		const spun = await buildStaticSpecs(db, psmmId);
		if (!spun.ok) throw new Error(spun.message);
		const spec = spun.value[0];
		expect(spec.props.offer).toMatchObject({
			text: { spins: "hasta 50 tiradas gratis" },
			layout: "rotated",
			icon: { width: 300, height: 280 },
		});
		const iconFile = spec.props.offer?.icon?.url.replace("file:", "") ?? "";
		expect(spec.files[iconFile]?.key).toBe("brands/b/spins.png");
		expect(spec.trim).toContain(iconFile);
	});

	it("starts as the approved offer, exactly, without asking the AI for it", async () => {
		const approved = (offer: string, brand: string | null = null) =>
			saveApprovedOffer(
				db,
				{
					marketId,
					brandId: brand,
					product: "casino",
					offer,
					terms: null,
					note: null,
				},
				editor,
			);
		await approved("Velkomstbonus Casino 100% OP TILL 1.000 kr");
		// Switching to PSMM fills it in, with no AI key at all.
		const result = await suggestOffer(db, psmmId, editor, {
			openrouterKey: "",
			falKey: "",
			fetcher: (() => {
				throw new Error("no call expected");
			}) as unknown as typeof fetch,
		});
		expect(result).toMatchObject({
			ok: true,
			value: {
				offer: {
					intro: "Velkomstbonus Casino",
					top: "100%",
					middle: "OP TILL",
					bottom: "1.000 kr",
				},
			},
		});
		// A person's offer is never replaced.
		await db
			.prepare(
				`UPDATE campaigns SET static_copy = json_set(static_copy, '$.offer.top', '200%') WHERE id = ?`,
			)
			.bind(psmmId)
			.run();
		await prefillApprovedOffer(db, psmmId, editor);
		expect((await getStaticPart(db, psmmId, false))?.copy.offer?.top).toBe(
			"200%",
		);

		// A blank offer counts as none.
		await db
			.prepare(
				`UPDATE campaigns SET static_copy = json_set(static_copy, '$.offer.top', '', '$.offer.middle', '', '$.offer.bottom', '') WHERE id = ?`,
			)
			.bind(psmmId)
			.run();
		await prefillApprovedOffer(db, psmmId, editor);
		expect((await getStaticPart(db, psmmId, false))?.copy.offer?.bottom).toBe(
			"1.000 kr",
		);

		// The brand's own approved offer wins over every brand's, also when
		// the art starts; the AI's reading of the terms isn't used.
		await db
			.prepare("UPDATE campaigns SET static_copy = NULL WHERE id = ?")
			.bind(psmmId)
			.run();
		await approved("110% UP TO $1,100 + 500 BONUS SPINS", brandId);
		await startStatic(db, bucket, psmmId, editor, deps(openRouter().fetcher));
		expect((await getStaticPart(db, psmmId, false))?.copy.offer).toEqual({
			intro: "",
			top: "110%",
			word: "",
			middle: "UP TO",
			bottom: "$1,100",
			spins: "500 BONUS SPINS",
		});
	});

	it("gives the AI an approved offer that doesn't split on its own", async () => {
		await saveApprovedOffer(
			db,
			{
				marketId,
				brandId: null,
				product: "casino",
				offer: "Velkomstbonus: dobbelt op på første indbetaling",
				terms: null,
				note: null,
			},
			editor,
		);
		const { fetcher, calls } = openRouter({
			intro: "Velkomstbonus",
			top: "100%",
			word: "",
			middle: "op til",
			bottom: "1.000 kr",
			spins: "",
		});
		expect((await suggestOffer(db, psmmId, editor, deps(fetcher))).ok).toBe(
			true,
		);
		expect(JSON.stringify(calls[0]?.body)).toContain(
			"Approved offer: Velkomstbonus: dobbelt op",
		);
		// The approved offer's opening words are kept as the intro.
		expect((await getStaticPart(db, psmmId, false))?.copy.offer?.intro).toBe(
			"Velkomstbonus",
		);
	});

	it("is needed before the files are made", async () => {
		await startStatic(db, bucket, psmmId, editor, deps(openRouter().fetcher));
		const files = await buildStaticSpecs(db, psmmId);
		expect(files.ok).toBe(false);
		if (!files.ok) expect(files.details).toContain("Write the welcome offer.");
	});

	it("saves one offer and arrangement for the whole campaign", async () => {
		const revisionOf = async (id: string) =>
			(
				await db
					.prepare("SELECT revision FROM campaigns WHERE id = ?")
					.bind(id)
					.first<{ revision: number }>()
			)?.revision ?? 0;
		const offer = {
			intro: "",
			top: "100%",
			word: "bonus",
			middle: "op til",
			bottom: "1000 kr",
			spins: "",
		};
		const revision = await revisionOf(psmmId);
		expect(
			(
				await saveOffer(
					db,
					{ id: psmmId, revision, offer, layout: "stacked" },
					editor,
				)
			).ok,
		).toBe(true);
		const part = await getStaticPart(db, psmmId, false);
		expect(part?.copy.offer).toEqual(offer);
		expect(part?.settings.offerLayout).toBe("stacked");
		// An old revision is refused; OSMM campaigns carry no offer.
		expect(
			(
				await saveOffer(
					db,
					{ id: psmmId, revision, offer, layout: "side" },
					editor,
				)
			).ok,
		).toBe(false);
		expect(
			(
				await saveOffer(
					db,
					{
						id: campaignId,
						revision: await revisionOf(campaignId),
						offer,
						layout: "side",
					},
					editor,
				)
			).ok,
		).toBe(false);
	});
});

describe("helpers", () => {
	it("read a PNG's size", () => {
		expect(pngSize(png(1536, 1024))).toEqual({ width: 1536, height: 1024 });
		expect(pngSize(new Uint8Array([1, 2, 3]))).toEqual({
			width: null,
			height: null,
		});
	});

	it("pick a subject as the hero, never the background", async () => {
		const row = await db
			.prepare("SELECT body FROM game_manifests WHERE status = 'approved'")
			.first<{ body: string }>();
		const hero = pickHero(JSON.parse(row?.body ?? "{}"));
		expect(hero?.role).not.toBe("background");
		expect(hero?.use_in).toContain("hook");
	});
});

describe("slot-led static art", () => {
	async function withSlotImage() {
		await db
			.prepare(
				`INSERT INTO assets (id, game_id, category, display_label, object_key, original_filename,
					mime_type, byte_size, width, height, inline_preview, created_at, updated_at, updated_by)
				VALUES ('shot', ?, 'assets', 'Screenshot', 'games/shot.png', 'shot.png', 'image/png', 4, 160, 90, 1, ?, ?, ?)`,
			)
			.bind(gameId, now, now, editor)
			.run();
		await bucket.put("games/shot.png", png(160, 90));
		const row = await db
			.prepare(
				"SELECT id, body FROM game_manifests WHERE game_id = ? AND status = 'approved'",
			)
			.bind(gameId)
			.first<{ id: string; body: string }>();
		const body = JSON.parse(row?.body ?? "{}");
		const {
			tier: _t,
			pose: _p,
			framing: _f,
			value: _v,
			...base
		} = body.assets[0];
		body.assets.push({
			...base,
			assetId: "shot",
			file: "shot.png",
			role: "key_art",
			subject: "gameplay-screenshot",
			description:
				"Full base game screenshot of the reels with the bottom bars.",
			alpha: false,
			use_in: [],
		});
		await db.batch([
			db
				.prepare("UPDATE game_manifests SET body = ? WHERE id = ?")
				.bind(JSON.stringify(body), row?.id),
			db
				.prepare("UPDATE campaigns SET focus = 'slot' WHERE id = ?")
				.bind(campaignId),
		]);
	}

	it("finds the game's slot images", async () => {
		expect(await slotImageChoices(db, gameId)).toEqual([]);
		await withSlotImage();
		const choices = await slotImageChoices(db, gameId);
		expect(choices.map((c) => c.assetId)).toEqual(["shot"]);
	});

	it("says so when the game has no slot image", async () => {
		await db
			.prepare("UPDATE campaigns SET focus = 'slot' WHERE id = ?")
			.bind(campaignId)
			.run();
		const result = await startStatic(
			db,
			bucket,
			campaignId,
			editor,
			deps(openRouter().fetcher),
		);
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.message).toContain("no image of its slot");
	});

	it("edits the slot image, with the picked character beside it", async () => {
		await withSlotImage();
		const anubis =
			proposal.assets.find((a) => a.subject === "anubis")?.assetId ?? "";
		await db
			.prepare("UPDATE campaigns SET hero_asset_id = ? WHERE id = ?")
			.bind(anubis, campaignId)
			.run();
		const { fetcher, calls } = openRouter();
		const result = await startStatic(
			db,
			bucket,
			campaignId,
			editor,
			deps(fetcher),
		);
		expect(result.ok).toBe(true);
		const chat = calls.find((c) => !c.url.endsWith("/images/generations"));
		expect(JSON.stringify(chat?.body)).toContain(
			"Rebuild the game's reels as key art from its symbols",
		);
		const images = calls.filter((c) => c.url.endsWith("/images/generations"));
		for (const call of images) {
			expect(String(call.body.prompt)).toContain(STATIC_SLOT_ART_RULES);
			// The screenshot as a guide, the world, the symbols, the character.
			expect(String(call.body.prompt)).toMatch(
				/References in order: 1 the slot screenshot \(a guide only\); 2 the game's world; 3 a game symbol;.* the character\.$/,
			);
			// One reference per entry in the list (reel dividers when the
			// game's frame is described as dividers).
			const listed = String(call.body.prompt).split("References in order:")[1];
			expect(call.body.input_references).toHaveLength(listed.split(";").length);
		}
		const row = await db
			.prepare(
				"SELECT asset_ids FROM campaign_images WHERE campaign_id = ? LIMIT 1",
			)
			.bind(campaignId)
			.first<{ asset_ids: string }>();
		const used: string[] = JSON.parse(row?.asset_ids ?? "[]");
		expect(used[0]).toBe("shot");
		expect(used.at(-1)).toBe(anubis);
	});

	it("shows the win amount over the art where the market allows one", async () => {
		await withSlotImage();
		await startStatic(
			db,
			bucket,
			campaignId,
			editor,
			deps(openRouter().fetcher),
		);
		const built = await buildStaticSpecs(db, campaignId);
		if (!built.ok) throw new Error(built.message);
		const win = built.value[0].props.win;
		expect(win?.text).toMatch(/^[\d.]+ KR$/);
		// Switched off, it goes.
		await saveStatic(
			db,
			{
				id: campaignId,
				revision: await revisionOf(),
				settings: { win: false },
				lines: ["Spil", "nu"],
				aiLabel: false,
			},
			editor,
		);
		const off = await buildStaticSpecs(db, campaignId);
		expect(off.ok && off.value[0].props.win).toBeNull();
	});
});

describe("character-led static art", () => {
	it("never shows a win amount, even if switched on", async () => {
		await startStatic(
			db,
			bucket,
			campaignId,
			editor,
			deps(openRouter().fetcher),
		);
		await saveStatic(
			db,
			{
				id: campaignId,
				revision: await revisionOf(),
				settings: { win: true },
				lines: ["Spil", "nu"],
				aiLabel: false,
			},
			editor,
		);
		const built = await buildStaticSpecs(db, campaignId);
		if (!built.ok) throw new Error(built.message);
		expect(built.value[0].props.win).toBeNull();
	});
});
