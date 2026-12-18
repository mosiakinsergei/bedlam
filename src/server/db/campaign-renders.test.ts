import { beforeEach, describe, expect, it } from "vitest";
import { formatsFor } from "#/features/automation/formats";
import {
	parseRenderSettings,
	type RenderRequest,
} from "#/features/campaigns/render-settings";
import { type CampaignScript, pickGameplay } from "#/features/campaigns/script";
import { manifestBody } from "#/features/manifest/schema";
import { SFX_ROLES } from "#/render/sound";
import { type AddSoundSpec, FILE_PREFIX, type RenderSpec } from "#/render/spec";
import proposal from "../../../manifests/legacy-of-dead.json";
import { createTestBucket, createTestD1 } from "../../../test/d1";
import {
	buildRenderSpecs,
	getRenders,
	nudgeRenders,
	previewFile,
	previewSpecs,
	type Renderer,
	type RenderView,
	startRenders,
} from "./campaign-renders.server";
import {
	addSoundToRenders,
	getSoundView,
	makeSound,
	setSoundSwitches,
} from "./campaign-sounds.server";
import {
	addPgmVersion,
	createCampaign,
	saveRenderSettings,
} from "./campaigns.server";
import { createBrand, createMarket } from "./catalog.server";
import { approveManifest, importProposal } from "./manifests.server";

const editor = "admin@example.com";
const now = "2026-10-04T00:00:00.000Z";
const gameId = "g-lod";
const horus = proposal.assets.find((a) => a.subject === "horus")?.assetId ?? "";
const portrait = proposal.motion.find((m) => m.device === "mobile_portrait");
const SIZES: Record<string, [number, number]> = {
	"legacyofdead_Logo.png": [2681, 752],
	"legacyofdead_logo_stacked.png": [2681, 2681],
	"legacyofdead_Background.png": [4000, 3800],
	"legacyofdead_Scatter_altar.png": [1582, 2051],
};
let db: D1Database;
let brandId: string;
let marketId: string;
let campaignId: string;

const script: CampaignScript = {
	schema: 1,
	language: "da",
	concept: "Horus awakens in the torch-lit tomb and spreads his wings.",
	hook: {
		character: { source: "asset", assetId: horus },
		action: "Horus spreads his wings.",
		stillPrompt: "Horus in a torch-lit tomb, wings folded.",
		videoPrompt: "Horus spreads his wings as dust swirls.",
		seconds: 5,
		headline: ["Find dit", "nye favorit-spin!"],
	},
	gameplay: {
		motionFileId: portrait?.motionFileId ?? "",
		start: 4.8,
		end: 8.5,
		reason: "The last reels land, then the win.",
	},
	packshot: { headline: ["Spil", "Legacy of Dead"] },
	textTreatment: "Gold first words.",
};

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
					VALUES (?, ?, 'assets', ?, ?, ?, 'image/png', 4, ?, ?, 1, ?, ?, ?)`,
				)
				.bind(
					a.assetId,
					gameId,
					a.file,
					`games/${a.assetId}.png`,
					a.file,
					SIZES[a.file]?.[0] ?? 100,
					SIZES[a.file]?.[1] ?? 100,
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
	const created = await createCampaign(
		db,
		{ gameId, brandId, marketId, channel: "osmm", winAmount: 1000, brief: "" },
		editor,
	);
	if (!created.ok) throw new Error(created.message);
	campaignId = created.value.id;
	await db
		.prepare("UPDATE campaigns SET script = ? WHERE id = ?")
		.bind(JSON.stringify(script), campaignId)
		.run();
}

/** "Render videos" with the campaign as saved, unless told otherwise. */
async function request(
	over: Partial<RenderRequest> = {},
): Promise<RenderRequest> {
	const row = await db
		.prepare(
			"SELECT revision, channel, render_settings FROM campaigns WHERE id = ?",
		)
		.bind(campaignId)
		.first<{
			revision: number;
			channel: "osmm" | "psmm";
			render_settings: string | null;
		}>();
	return {
		id: campaignId,
		revision: row?.revision ?? 1,
		channel: row?.channel ?? "osmm",
		formats: formatsFor(over.channel ?? row?.channel ?? "osmm"),
		settings: parseRenderSettings(row?.render_settings ?? null),
		offer: null,
		...over,
	};
}

const kit = () =>
	db.batch([
		db
			.prepare(
				`INSERT INTO brand_files (id, brand_id, kind, display_label, object_key, original_filename, mime_type,
					byte_size, created_at, updated_at, updated_by)
				VALUES ('logo', ?, 'logo_dark', 'Logo', 'brands/b/logo.svg', 'Logo.svg', 'image/svg+xml', 10, ?, ?, ?),
					('font', ?, 'font', 'Bebas', 'brands/b/font.otf', 'Bebas.ttf', 'font/otf', 10, ?, ?, ?)`,
			)
			.bind(brandId, now, now, editor, brandId, now, now, editor),
		db
			.prepare(
				`INSERT INTO compliance_files (id, market_id, kind, display_label, object_key, original_filename,
					mime_type, byte_size, width, height, created_at, updated_at, updated_by)
				VALUES ('badge', ?, 'badge', 'DK', 'compliance/dk.png', 'DK.png', 'image/png', 10, 4096, 4096, ?, ?, ?)`,
			)
			.bind(marketId, now, now, editor),
		db
			.prepare(
				`INSERT INTO disclaimers (id, market_id, channel, body, badge_file_id, version, status,
					created_at, updated_at, updated_by)
				VALUES ('d', ?, 'osmm', '18+. Spil ansvarligt.', 'badge', 1, 'approved', ?, ?, ?)`,
			)
			.bind(marketId, now, now, editor),
	]);

/** A picked wide job: the PGM version's 16:9 take or 3:2 closing shot. */
const wideJob = (id: string, kind: string, role: string, key: string) =>
	db
		.prepare(
			`INSERT INTO campaign_jobs (id, campaign_id, kind, aspect, role, model, status, object_key, mime_type,
				byte_size, selected, created_at, updated_at, updated_by)
			VALUES (?, ?, ?, 'wide', ?, 'm', 'done', ?, ?, 100, 1, ?, ?, ?)`,
		)
		.bind(
			id,
			campaignId,
			kind,
			role,
			key,
			kind === "hook_clip" ? "video/mp4" : "image/png",
			now,
			now,
			editor,
		);

const job = (id: string, kind: string, key: string, mime: string) =>
	db
		.prepare(
			`INSERT INTO campaign_jobs (id, campaign_id, kind, model, status, object_key, mime_type, byte_size,
				selected, created_at, updated_at, updated_by)
			VALUES (?, ?, ?, 'm', 'done', ?, ?, 100, 1, ?, ?, ?)`,
		)
		.bind(id, campaignId, kind, key, mime, now, now, editor);

beforeEach(async () => {
	db = createTestD1();
	await seed();
});

describe("render specs", () => {
	it("lists everything missing before the videos can be made", async () => {
		const result = await buildRenderSpecs(db, campaignId);
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.message).toContain("Pick a character concept.");
		expect(result.message).toContain("Pick a hook clip.");
		expect(result.message).toContain("no logo");
		expect(result.message).toContain("no approved disclaimer");
	});

	it("previews placeholder copy, and refuses only the files", async () => {
		await kit();
		await db.batch([
			job("still", "character_image", "campaigns/c/still.png", "image/png"),
			job("clip", "hook_clip", "campaigns/c/clip.mp4", "video/mp4"),
			db.prepare("UPDATE campaigns SET render_settings = ? WHERE id = ?").bind(
				JSON.stringify({
					copy: { headline: ["Lorem ipsum", "Dolor sit amet"] },
				}),
				campaignId,
			),
		]);
		const strict = await buildRenderSpecs(db, campaignId);
		expect(strict.ok).toBe(false);
		const preview = await previewSpecs(db, campaignId);
		if (!preview.ok) throw new Error(preview.message);
		expect(preview.value.specs.length).toBeGreaterThan(0);
		expect(preview.value.checks.join(" ")).toMatch(/placeholder/i);
	});

	it("resolves the channel's formats from the kit, manifest and compliance", async () => {
		await kit();
		await db.batch([
			job("still", "character_image", "campaigns/c/still.png", "image/png"),
			job("clip", "hook_clip", "campaigns/c/clip.mp4", "video/mp4"),
		]);
		const result = await buildRenderSpecs(db, campaignId);
		if (!result.ok) throw new Error(result.message);
		const specs = result.value;
		// OSMM: Reels and Stories only (owner, 2026-10-23).
		expect(specs.map((s) => s.formatId)).toEqual(["reels", "stories"]);
		const byId = Object.fromEntries(specs.map((s) => [s.formatId, s]));
		const stories = byId.stories as RenderSpec;
		const file = (url: string) =>
			stories.files[url.slice(FILE_PREFIX.length)]?.key;

		expect(stories.filename).toBe("legacy-of-dead_betinia_dk_osmm_stories.mp4");
		expect(stories.props.format).toMatchObject({ width: 1080, height: 1920 });
		expect(file(stories.props.hook.clip?.url ?? "")).toBe(
			"campaigns/c/clip.mp4",
		);
		expect(file(stories.props.footage.url)).toBe(
			`motion/${portrait?.motionFileId}.mp4`,
		);
		expect(stories.props.footage).toMatchObject({
			crop: [0, 260, 1080, 860],
			start: 4.8,
			end: 8.5,
			win: { start: 6.267, amount: 1000 },
		});
		expect(stories.props.copy.headline).toEqual([
			"Find dit",
			"nye favorit-spin!",
		]);
		expect(stories.props.disclaimer.text).toBe("18+. Spil ansvarligt.");
		// Every format gets the stacked logo, trimmed.
		expect(file(stories.props.game.logo?.url ?? "")).toContain("games/");
		expect(stories.props.game.logo?.width).toBe(2681);
		expect(byId.reels?.props.game.logo?.width).toBe(2681);
		// The owner's zones: OSMM Stories carry no brand logo.
		expect(stories.props.format).toMatchObject({
			safe: [[65, 145, 950, 1725]],
			disclaimer: null,
			brandLogo: false,
		});
		expect(byId.reels?.props.format.disclaimer).toEqual([170, 1535, 740, 135]);
		expect(stories.trim).toContain(
			stories.props.game.logo?.url.slice(FILE_PREFIX.length),
		);
		// The win throws the high symbols, then the special one, out of the reels.
		const subjectOf = new Map(
			proposal.assets.map((a) => [`games/${a.assetId}.png`, a.subject]),
		);
		expect(
			(stories.props.game.symbols ?? []).map((s) =>
				subjectOf.get(file(s.url) ?? ""),
			),
		).toEqual([
			"horus",
			"tutankhamun",
			"anubis",
			"mummy-pharaoh",
			"altar-scatter",
		]);
		// Unstyled roles fall back to house styles in the brand's font.
		expect(stories.props.brand.styles.headline?.fontFileId).toBe("font");
		expect(stories.props.brand.fonts).toHaveLength(1);
		// Only the files a format uses travel with it.
		for (const spec of specs) {
			const used = JSON.stringify(spec.props);
			for (const name of Object.keys(spec.files))
				expect(used).toContain(FILE_PREFIX + name);
		}
	});

	it("shows the campaign's picked game logo in every format", async () => {
		await kit();
		await db.batch([
			job("still", "character_image", "campaigns/c/still.png", "image/png"),
			job("clip", "hook_clip", "campaigns/c/clip.mp4", "video/mp4"),
		]);
		const logos = proposal.assets.filter((a) => a.role === "logo");
		expect(logos.length).toBeGreaterThan(1);
		const logoFiles = async () => {
			const result = await buildRenderSpecs(db, campaignId);
			if (!result.ok) throw new Error(result.message);
			return new Set(
				result.value.map(
					(s) =>
						s.files[(s.props.game.logo?.url ?? "").slice(FILE_PREFIX.length)]
							?.key,
				),
			);
		};
		expect((await logoFiles()).size).toBe(1);
		for (const logo of logos) {
			await db
				.prepare("UPDATE campaigns SET game_logo_id = ? WHERE id = ?")
				.bind(logo.assetId, campaignId)
				.run();
			expect([...(await logoFiles())]).toEqual([`games/${logo.assetId}.png`]);
		}
	});

	it("leaves the game logo out when it is switched off", async () => {
		await kit();
		await db.batch([
			job("still", "character_image", "campaigns/c/still.png", "image/png"),
			job("clip", "hook_clip", "campaigns/c/clip.mp4", "video/mp4"),
			db
				.prepare("UPDATE campaigns SET render_settings = ? WHERE id = ?")
				.bind(JSON.stringify({ showGameLogo: false }), campaignId),
		]);
		const logoIds = proposal.assets
			.filter((a) => a.role === "logo")
			.map((a) => a.assetId);
		const result = await buildRenderSpecs(db, campaignId);
		if (!result.ok) throw new Error(result.message);
		expect(result.value.length).toBeGreaterThan(0);
		for (const spec of result.value) {
			expect(spec.props.game.logo).toBeNull();
			const keys = Object.values(spec.files).map((f) => f.key);
			for (const id of logoIds) expect(keys).not.toContain(`games/${id}.png`);
		}
	});

	it("shows the campaign's disclaimer language, every badge and the AI label", async () => {
		await kit();
		await db.batch([
			job("still", "character_image", "campaigns/c/still.png", "image/png"),
			job("clip", "hook_clip", "campaigns/c/clip.mp4", "video/mp4"),
			db
				.prepare(
					`INSERT INTO compliance_files (id, market_id, kind, display_label, object_key, original_filename,
						mime_type, byte_size, width, height, display_order, created_at, updated_at, updated_by)
					VALUES ('badge2', ?, 'badge', 'Help', 'compliance/help.png', 'Help.png', 'image/png', 10, 300, 100, 1, ?, ?, ?)`,
				)
				.bind(marketId, now, now, editor),
			db
				.prepare(
					`INSERT INTO disclaimers (id, market_id, channel, variant, body, version, status, created_at, updated_at, updated_by)
					VALUES ('d-en', ?, 'osmm', 'english', '18+. Play responsibly.', 1, 'approved', ?, ?, ?)`,
				)
				.bind(marketId, now, now, editor),
			db
				.prepare(
					`INSERT INTO shared_compliance_files (id, kind, display_label, object_key, original_filename,
						mime_type, byte_size, width, height, created_at, updated_at, updated_by)
					VALUES ('ai', 'ai_label', 'AI label', 'compliance/shared/ai.png', 'AI.png', 'image/png', 10, 177, 177, ?, ?, ?)`,
				)
				.bind(now, now, editor),
			db
				.prepare(
					"UPDATE campaigns SET static_settings = ?, ai_label = 1 WHERE id = ?",
				)
				.bind(JSON.stringify({ disclaimer: "english" }), campaignId),
		]);
		const keyOf = (spec: RenderSpec, url: string) =>
			spec.files[url.slice(FILE_PREFIX.length)]?.key;
		let built = await buildRenderSpecs(db, campaignId);
		if (!built.ok) throw new Error(built.message);
		let spec = built.value[0];
		expect(spec.props.disclaimer.text).toBe("18+. Play responsibly.");
		expect(
			spec.props.disclaimer.badges?.map((b) => keyOf(spec, b.url)),
		).toEqual(["compliance/dk.png", "compliance/help.png"]);
		// Not a European market yet: no AI label even when switched on.
		expect(spec.props.aiLabel).toBeNull();
		await db
			.prepare("UPDATE markets SET ai_label = 1 WHERE id = ?")
			.bind(marketId)
			.run();
		built = await buildRenderSpecs(db, campaignId);
		if (!built.ok) throw new Error(built.message);
		spec = built.value[0];
		expect(keyOf(spec, spec.props.aiLabel?.url ?? "")).toBe(
			"compliance/shared/ai.png",
		);
		// Without the image the videos can't be made with the label on.
		await db.prepare("DELETE FROM shared_compliance_files").run();
		built = await buildRenderSpecs(db, campaignId);
		expect(built.ok).toBe(false);
	});

	it("keeps the win within the offer and swaps coins for gems where the market says so", async () => {
		await kit();
		await db.batch([
			job("still", "character_image", "campaigns/c/still.png", "image/png"),
			job("clip", "hook_clip", "campaigns/c/clip.mp4", "video/mp4"),
			db
				.prepare(
					`INSERT INTO disclaimers (id, market_id, channel, body, version, status, created_at, updated_at, updated_by)
					VALUES ('dp', ?, 'psmm', '18+. Bonus.', 1, 'approved', ?, ?, ?)`,
				)
				.bind(marketId, now, now, editor),
			db
				.prepare(
					`INSERT INTO market_rules (market_id, rules, notes, created_at, updated_at, updated_by)
					VALUES (?, '["win_within_offer","no_money_imagery"]', '', ?, ?, ?)`,
				)
				.bind(marketId, now, now, editor),
			db
				.prepare(
					"UPDATE campaigns SET channel = 'psmm', win_amount = 1000, static_copy = ? WHERE id = ?",
				)
				.bind(
					JSON.stringify({
						lines: null,
						options: [],
						offer: {
							intro: "",
							top: "100%",
							middle: "op til",
							bottom: "500 kr",
						},
						intros: [],
					}),
					campaignId,
				),
		]);
		let built = await buildRenderSpecs(db, campaignId);
		expect(built.ok).toBe(false);
		if (!built.ok)
			expect(built.message).toMatch(/bigger than the welcome offer \(500\)/);
		await db
			.prepare("UPDATE campaigns SET win_amount = 500 WHERE id = ?")
			.bind(campaignId)
			.run();
		built = await buildRenderSpecs(db, campaignId);
		if (!built.ok) throw new Error(built.message);
		const props = built.value[0].props;
		expect(props.noMoney).toBe(true);
		// No symbol that reads as money bursts out of the reels.
		const subjects = new Map(
			proposal.assets.map((a) => [a.assetId, `${a.subject} ${a.description}`]),
		);
		for (const symbol of props.game.symbols ?? []) {
			const id = /games\/([^.]+)\./.exec(
				built.value[0].files[symbol.url.slice(FILE_PREFIX.length)]?.key ?? "",
			)?.[1];
			expect(subjects.get(id ?? "") ?? "").not.toMatch(/\bcoins?\b|money/i);
		}
	});

	it("draws source images through their preview, or leaves them out", async () => {
		await kit();
		await db.batch([
			job("still", "character_image", "campaigns/c/still.png", "image/png"),
			job("clip", "hook_clip", "campaigns/c/clip.mp4", "video/mp4"),
		]);
		const logoKey = async () => {
			const result = await buildRenderSpecs(db, campaignId);
			if (!result.ok) throw new Error(result.message);
			const reels = result.value.find((s) => s.formatId === "reels");
			const url = reels?.props.game.logo?.url ?? "";
			return reels?.files[url.slice(FILE_PREFIX.length)]?.key;
		};
		const original = await logoKey();
		await db
			.prepare(
				"UPDATE assets SET mime_type = 'image/vnd.adobe.photoshop', preview_key = 'previews/logo.webp', preview_mime_type = 'image/webp' WHERE object_key = ?",
			)
			.bind(original)
			.run();
		expect(await logoKey()).toBe("previews/logo.webp");
		await db
			.prepare(
				"UPDATE assets SET preview_key = NULL, preview_mime_type = NULL WHERE object_key = ?",
			)
			.bind(original)
			.run();
		const fallback = await logoKey();
		expect(fallback).toMatch(/^games\//);
		expect(fallback).not.toBe(original);
	});

	it("renders with saved settings, a format's own over the shared ones", async () => {
		await kit();
		await db.batch([
			job("still", "character_image", "campaigns/c/still.png", "image/png"),
			job("clip", "hook_clip", "campaigns/c/clip.mp4", "video/mp4"),
		]);
		const revision = async () =>
			(
				await db
					.prepare("SELECT revision FROM campaigns WHERE id = ?")
					.bind(campaignId)
					.first<{ revision: number }>()
			)?.revision ?? 0;
		const settings = {
			all: { textSize: 0.9, effects: 1.2 },
			stories: { textSize: 1.1, textX: 0.05 },
			// Saved before 1200x628 was dropped: still reads, never rendered.
			landscape: { textSize: 1.2 },
			copy: { packshot: ["Spil nu", "Legacy of Dead"] as [string, string] },
		};
		const stale = await revision();
		expect(
			await saveRenderSettings(
				db,
				{ id: campaignId, revision: stale, settings },
				editor,
			),
		).toMatchObject({ ok: true });
		// Another admin's older page can't overwrite them.
		expect(
			await saveRenderSettings(
				db,
				{ id: campaignId, revision: stale, settings: {} },
				editor,
			),
		).toMatchObject({ ok: false, code: "conflict" });
		const result = await buildRenderSpecs(db, campaignId);
		if (!result.ok) throw new Error(result.message);
		const byId = Object.fromEntries(result.value.map((s) => [s.formatId, s]));
		expect(byId.stories?.props.tweaks).toEqual({
			textSize: 1.1,
			textX: 0.05,
			effects: 1.2,
		});
		expect(byId.landscape).toBeUndefined();
		// Edited copy replaces the script's in every format; unedited copy stays.
		expect(byId.reels?.props.copy).toEqual({
			headline: ["Find dit", "nye favorit-spin!"],
			packshot: ["Spil nu", "Legacy of Dead"],
		});
		expect(byId.reels?.props.tweaks).toEqual({ textSize: 0.9, effects: 1.2 });
	});

	it("plays the best spin for a hook-only script, or the moment picked for the video", async () => {
		await kit();
		await db.batch([
			job("still", "character_image", "campaigns/c/still.png", "image/png"),
			job("clip", "hook_clip", "campaigns/c/clip.mp4", "video/mp4"),
		]);
		// Owner, 2026-10-15: the script is for the hook; it has no gameplay.
		const { gameplay: picked, ...hookOnly } = script;
		await db
			.prepare("UPDATE campaigns SET script = ? WHERE id = ?")
			.bind(JSON.stringify(hookOnly), campaignId)
			.run();
		const auto = pickGameplay(manifestBody.parse(proposal));
		if (!auto || !picked) throw new Error("no spin");
		let built = await buildRenderSpecs(db, campaignId);
		if (!built.ok) throw new Error(built.message);
		expect(built.value[0].props.footage).toMatchObject({
			start: auto.start,
			end: auto.end,
		});
		// A moment picked in the Video section wins.
		const revision =
			(
				await db
					.prepare("SELECT revision FROM campaigns WHERE id = ?")
					.bind(campaignId)
					.first<{ revision: number }>()
			)?.revision ?? 0;
		const { reason: _r, ...moment } = picked;
		expect(
			(
				await saveRenderSettings(
					db,
					{ id: campaignId, revision, settings: { gameplay: moment } },
					editor,
				)
			).ok,
		).toBe(true);
		built = await buildRenderSpecs(db, campaignId);
		if (!built.ok) throw new Error(built.message);
		expect(built.value[0].props.footage).toMatchObject({
			start: moment.start,
			end: moment.end,
		});
	});

	it("renders a moment without a win, without the count-up (owner, 2026-10-23)", async () => {
		await kit();
		await db.batch([
			job("still", "character_image", "campaigns/c/still.png", "image/png"),
			job("clip", "hook_clip", "campaigns/c/clip.mp4", "video/mp4"),
		]);
		const settings = {
			gameplay: {
				motionFileId: script.gameplay?.motionFileId ?? "",
				start: 0.5,
				end: 4,
			},
		};
		await db
			.prepare("UPDATE campaigns SET render_settings = ? WHERE id = ?")
			.bind(JSON.stringify(settings), campaignId)
			.run();
		const built = await buildRenderSpecs(db, campaignId);
		if (!built.ok) throw new Error(built.message);
		expect(built.value[0].props.footage).toMatchObject({
			start: 0.5,
			end: 4,
			win: null,
		});
	});

	it("shows PSMM videos the campaign's offer and uses the logo for dark art", async () => {
		await kit();
		await db.batch([
			job("still", "character_image", "campaigns/c/still.png", "image/png"),
			job("clip", "hook_clip", "campaigns/c/clip.mp4", "video/mp4"),
			db
				.prepare(
					`INSERT INTO brand_files (id, brand_id, kind, display_label, object_key, original_filename, mime_type,
						byte_size, created_at, updated_at, updated_by)
					VALUES ('light', ?, 'logo_light', 'Logo', 'brands/b/light.png', 'Light.png', 'image/png', 10, ?, ?, ?)`,
				)
				.bind(brandId, now, now, editor),
		]);
		let built = await buildRenderSpecs(db, campaignId);
		if (!built.ok) throw new Error(built.message);
		const logo = built.value[0].props.brand.logo.url.slice(FILE_PREFIX.length);
		expect(built.value[0].files[logo].key).toBe("brands/b/light.png");
		// OSMM: no offer even when the campaign has one.
		const offer = {
			intro: "",
			top: "100%",
			word: "bonus",
			middle: "op til",
			bottom: "1000 kr",
		};
		await db
			.prepare("UPDATE campaigns SET static_copy = ? WHERE id = ?")
			.bind(
				JSON.stringify({ lines: null, options: [], offer, intros: [] }),
				campaignId,
			)
			.run();
		built = await buildRenderSpecs(db, campaignId);
		if (!built.ok) throw new Error(built.message);
		expect(built.value[0].props.offer).toBeNull();
		await db.batch([
			db
				.prepare("UPDATE campaigns SET channel = 'psmm' WHERE id = ?")
				.bind(campaignId),
			db
				.prepare(
					`INSERT INTO disclaimers (id, market_id, channel, body, version, status, created_at, updated_at, updated_by)
					VALUES ('dp', ?, 'psmm', '18+. Bonus 100% op til 1.000 kr.', 1, 'approved', ?, ?, ?)`,
				)
				.bind(marketId, now, now, editor),
		]);
		built = await buildRenderSpecs(db, campaignId);
		if (!built.ok) throw new Error(built.message);
		// The standard arrangement unless the campaign picked another.
		expect(built.value[0].props.offer).toEqual({
			text: { ...offer, spins: "" },
			layout: "side",
			icon: null,
		});
		// The campaign's one offer wins over a video's own from before. Its
		// layout is one of the brand's own.
		const own = { ...offer, intro: "Vågn op!" };
		await db
			.prepare(
				'UPDATE brands SET offer_layouts = \'["side","stacked"]\' WHERE id = (SELECT brand_id FROM campaigns WHERE id = ?)',
			)
			.bind(campaignId)
			.run();
		await db
			.prepare(
				"UPDATE campaigns SET render_settings = ?, static_settings = ? WHERE id = ?",
			)
			.bind(
				JSON.stringify({ offer: own, offerLayout: "side" }),
				JSON.stringify({ offerLayout: "stacked" }),
				campaignId,
			)
			.run();
		built = await buildRenderSpecs(db, campaignId);
		if (!built.ok) throw new Error(built.message);
		expect(built.value[0].props.offer).toEqual({
			text: { ...offer, spins: "" },
			layout: "stacked",
			icon: null,
		});
		// A layout the brand doesn't have is never borrowed: its default.
		await db
			.prepare("UPDATE campaigns SET static_settings = ? WHERE id = ?")
			.bind(JSON.stringify({ offerLayout: "plaque" }), campaignId)
			.run();
		built = await buildRenderSpecs(db, campaignId);
		if (!built.ok) throw new Error(built.message);
		expect(built.value[0].props.offer?.layout).toBe("side");
		// Without a campaign offer, the video's own still shows.
		await db
			.prepare("UPDATE campaigns SET static_copy = NULL WHERE id = ?")
			.bind(campaignId)
			.run();
		built = await buildRenderSpecs(db, campaignId);
		if (!built.ok) throw new Error(built.message);
		expect(built.value[0].props.offer?.text).toEqual({ ...own, spins: "" });
	});

	it("previews from authenticated URLs that serve only the campaign's files", async () => {
		await kit();
		await db.batch([
			job("still", "character_image", "campaigns/c/still.png", "image/png"),
			job("clip", "hook_clip", "campaigns/c/clip.mp4", "video/mp4"),
		]);
		const result = await previewSpecs(db, campaignId);
		if (!result.ok) throw new Error(result.message);
		const json = JSON.stringify(result.value);
		expect(json).not.toContain(FILE_PREFIX);
		expect(json).not.toContain("campaigns/c/");
		const clipUrl = result.value.specs[0]?.props.hook.clip?.url ?? "";
		const prefix = `/media/render-preview/${campaignId}/`;
		expect(clipUrl.startsWith(prefix)).toBe(true);
		const name = decodeURIComponent(clipUrl.slice(prefix.length));
		expect((await previewFile(db, campaignId, name))?.key).toBe(
			"campaigns/c/clip.mp4",
		);
		expect(await previewFile(db, campaignId, "anything-else.png")).toBeNull();
		expect(await previewFile(db, "other-campaign", name)).toBeNull();
	});

	it("closes each format on the packshot still of its shape", async () => {
		await kit();
		const pack = (id: string, aspect: string, key: string) =>
			db
				.prepare(
					`INSERT INTO campaign_jobs (id, campaign_id, kind, aspect, role, model, status, object_key, mime_type,
						byte_size, selected, created_at, updated_at, updated_by)
					VALUES (?, ?, 'character_image', ?, 'packshot', 'm', 'done', ?, 'image/png', 100, 1, ?, ?, ?)`,
				)
				.bind(id, campaignId, aspect, key, now, now, editor);
		await db.batch([
			job("still", "character_image", "campaigns/c/still.png", "image/png"),
			job("clip", "hook_clip", "campaigns/c/clip.mp4", "video/mp4"),
		]);
		const packOf = async (formatId: string) => {
			const result = await buildRenderSpecs(db, campaignId);
			if (!result.ok) throw new Error(result.message);
			const spec = result.value.find((s) => s.formatId === formatId);
			const url = spec?.props.packshot?.url;
			return url ? spec?.files[url.slice(FILE_PREFIX.length)]?.key : null;
		};
		expect(await packOf("reels")).toBeNull();
		await pack("ptall", "tall", "campaigns/c/pack-tall.png").run();
		await pack("pwide", "wide", "campaigns/c/pack-wide.png").run();
		// Every format the owner's list keeps is tall.
		expect(await packOf("reels")).toBe("campaigns/c/pack-tall.png");
		expect(await packOf("stories")).toBe("campaigns/c/pack-tall.png");
		// The hook still is still the hook's.
		const result = await buildRenderSpecs(db, campaignId);
		if (!result.ok) throw new Error(result.message);
		const reels = result.value.find((s) => s.formatId === "reels");
		expect(
			reels?.files[reels.props.hook.image.url.slice(FILE_PREFIX.length)]?.key,
		).toBe("campaigns/c/still.png");
	});
});

describe("the YouTube (PGM) version", () => {
	const keyOf = (spec: RenderSpec | undefined, url: string | undefined) =>
		url ? spec?.files[url.slice(FILE_PREFIX.length)]?.key : undefined;

	it("renders 1920x1080 with PGM's zones, the 16:9 take and the wide closing shot", async () => {
		await kit();
		await db.batch([
			job("still", "character_image", "campaigns/c/still.png", "image/png"),
			job("clip", "hook_clip", "campaigns/c/clip.mp4", "video/mp4"),
			db
				.prepare(
					`INSERT INTO campaign_jobs (id, campaign_id, kind, aspect, role, model, status, object_key, mime_type,
						byte_size, selected, created_at, updated_at, updated_by)
					VALUES ('ptall', ?, 'character_image', 'tall', 'packshot', 'm', 'done', 'campaigns/c/pack-tall.png',
						'image/png', 100, 1, ?, ?, ?)`,
				)
				.bind(campaignId, now, now, editor),
		]);
		await addPgmVersion(db, campaignId, editor);
		// Before its 16:9 take is made, YouTube plays the vertical one.
		let result = await buildRenderSpecs(db, campaignId);
		if (!result.ok) throw new Error(result.message);
		expect(result.value.map((s) => s.formatId)).toEqual(["youtube"]);
		let [spec] = result.value;
		expect(keyOf(spec, spec.props.hook.clip?.url)).toBe("campaigns/c/clip.mp4");
		expect(keyOf(spec, spec.props.packshot?.url)).toBe(
			"campaigns/c/pack-tall.png",
		);
		await db.batch([
			wideJob("wclip", "hook_clip", "hook", "campaigns/c/clip-wide.mp4"),
			wideJob(
				"pwide",
				"character_image",
				"packshot",
				"campaigns/c/pack-wide.png",
			),
		]);
		result = await buildRenderSpecs(db, campaignId);
		if (!result.ok) throw new Error(result.message);
		[spec] = result.value;
		expect(spec.filename).toBe("legacy-of-dead_betinia_dk_pgm_youtube.mp4");
		expect(spec.props.channel).toBe("pgm");
		expect(spec.props.format).toEqual({
			id: "youtube",
			width: 1920,
			height: 1080,
			safe: [
				[644, 0, 1073, 133],
				[644, 133, 1276, 50],
				[0, 183, 1920, 675],
			],
			offer: null,
			disclaimer: [705, 858, 871, 222],
		});
		expect(keyOf(spec, spec.props.hook.clip?.url)).toBe(
			"campaigns/c/clip-wide.mp4",
		);
		expect(keyOf(spec, spec.props.packshot?.url)).toBe(
			"campaigns/c/pack-wide.png",
		);
		// The wide game logo, copy rather than an offer, and the OSMM
		// disclaimer, as PGM has none of its own here.
		expect(spec.props.game.logo?.width).toBe(2681);
		expect(spec.props.game.logo?.height).toBe(752);
		expect(spec.props.offer).toBeNull();
		expect(spec.props.disclaimer.text).toBe("18+. Spil ansvarligt.");

		// Back on OSMM nothing wide is used.
		await db
			.prepare("UPDATE campaigns SET pgm_shown = 0 WHERE id = ?")
			.bind(campaignId)
			.run();
		result = await buildRenderSpecs(db, campaignId);
		if (!result.ok) throw new Error(result.message);
		expect(result.value.map((s) => s.formatId)).toEqual(["reels", "stories"]);
		for (const s of result.value) {
			expect(keyOf(s, s.props.hook.clip?.url)).toBe("campaigns/c/clip.mp4");
			expect(keyOf(s, s.props.packshot?.url)).toBe("campaigns/c/pack-tall.png");
		}
	});

	it("renders and lists PGM beside OSMM, only once the version is added", async () => {
		await kit();
		await db.batch([
			job("still", "character_image", "campaigns/c/still.png", "image/png"),
			job("clip", "hook_clip", "campaigns/c/clip.mp4", "video/mp4"),
		]);
		const renderer: Renderer = { start: async () => {} };
		const pgm = { channel: "pgm" as const, formats: ["youtube" as const] };
		expect(
			await startRenders(db, await request(pgm), editor, renderer),
		).toMatchObject({ ok: false });
		expect((await startRenders(db, await request(), editor, renderer)).ok).toBe(
			true,
		);
		await db
			.prepare(
				"UPDATE campaign_renders SET status = 'done', object_key = 'r/' || id WHERE campaign_id = ?",
			)
			.bind(campaignId)
			.run();
		await addPgmVersion(db, campaignId, editor);
		// Only YouTube for PGM.
		expect(
			(
				await startRenders(
					db,
					await request({ channel: "pgm", formats: ["reels"] }),
					editor,
					renderer,
				)
			).ok,
		).toBe(false);
		expect(
			(await startRenders(db, await request(pgm), editor, renderer)).ok,
		).toBe(true);
		const rows = await getRenders(db, campaignId);
		expect(rows.map((r) => [r.channel, r.formatId, r.status])).toEqual([
			["osmm", "stories", "done"],
			["osmm", "reels", "done"],
			["pgm", "youtube", "queued"],
		]);
		// The channel stays OSMM; PGM is shown.
		const row = await db
			.prepare("SELECT channel, pgm_shown FROM campaigns WHERE id = ?")
			.bind(campaignId)
			.first<{ channel: string; pgm_shown: number }>();
		expect(row).toEqual({ channel: "osmm", pgm_shown: 1 });
	});
});

describe("starting renders", () => {
	it("queues one row per format, wakes the renderer and refuses a second batch", async () => {
		await kit();
		await db.batch([
			job("still", "character_image", "campaigns/c/still.png", "image/png"),
			job("clip", "hook_clip", "campaigns/c/clip.mp4", "video/mp4"),
		]);
		const started: string[] = [];
		const renderer: Renderer = {
			start: async (id) => {
				started.push(id);
			},
		};
		expect((await startRenders(db, await request(), editor, null)).ok).toBe(
			false,
		);
		const first = await startRenders(db, await request(), editor, renderer);
		expect(first.ok).toBe(true);
		expect(started).toEqual([campaignId]);
		const rows = await getRenders(db, campaignId);
		expect(rows.map((r) => [r.formatId, r.status])).toEqual([
			["stories", "queued"],
			["reels", "queued"],
		]);
		expect(rows[0].mediaUrl).toBeNull();
		expect((await startRenders(db, await request(), editor, renderer)).ok).toBe(
			false,
		);
	});

	it("renders exactly the working area: its version, formats and placement", async () => {
		await kit();
		await db.batch([
			job("still", "character_image", "campaigns/c/still.png", "image/png"),
			job("clip", "hook_clip", "campaigns/c/clip.mp4", "video/mp4"),
			// Nobody chose OSMM or PSMM: the working area's version decides.
			db
				.prepare("UPDATE campaigns SET channel_chosen = 0 WHERE id = ?")
				.bind(campaignId),
		]);
		const renderer: Renderer = { start: async () => {} };
		const settings = {
			all: { logoX: 0.1 },
			copy: { headline: ["Unsaved", "copy"] as [string, string] },
		};
		const stale = await request({ revision: 99 });
		expect((await startRenders(db, stale, editor, renderer)).ok).toBe(false);
		// Only the version's own formats: OSMM has no 4:5; 1200x628 is legacy.
		for (const formats of [["portrait"], ["landscape"]] as const)
			expect(
				(
					await startRenders(
						db,
						await request({ formats: [...formats] }),
						editor,
						renderer,
					)
				).ok,
			).toBe(false);
		expect(
			(
				await startRenders(
					db,
					await request({ formats: ["reels"], settings }),
					editor,
					renderer,
				)
			).ok,
		).toBe(true);
		const { results } = await db
			.prepare(
				"SELECT format_id, spec FROM campaign_renders WHERE campaign_id = ? ORDER BY created_at",
			)
			.bind(campaignId)
			.all<{ format_id: string; spec: string }>();
		expect(results.map((r) => r.format_id)).toEqual(["reels"]);
		const props = JSON.parse(results[0].spec).props;
		expect(props.channel).toBe("osmm");
		expect(props.tweaks.logoX).toBe(0.1);
		expect(props.copy.headline).toEqual(["Unsaved", "copy"]);
		const saved = await db
			.prepare(
				"SELECT channel_chosen, render_settings FROM campaigns WHERE id = ?",
			)
			.bind(campaignId)
			.first<{ channel_chosen: number; render_settings: string }>();
		expect(saved?.channel_chosen).toBe(1);
		expect(JSON.parse(saved?.render_settings ?? "{}").all).toEqual({
			logoX: 0.1,
		});
	});

	it("keeps both versions' videos from the same visuals", async () => {
		await kit();
		await db.batch([
			job("still", "character_image", "campaigns/c/still.png", "image/png"),
			job("clip", "hook_clip", "campaigns/c/clip.mp4", "video/mp4"),
		]);
		const renderer: Renderer = { start: async () => {} };
		expect((await startRenders(db, await request(), editor, renderer)).ok).toBe(
			true,
		);
		await db
			.prepare(
				"UPDATE campaign_renders SET status = 'done', object_key = 'r/' || id WHERE campaign_id = ?",
			)
			.bind(campaignId)
			.run();
		// PSMM borrows the market's OSMM disclaimer here.
		expect(
			(
				await startRenders(
					db,
					await request({ channel: "psmm" }),
					editor,
					renderer,
				)
			).ok,
		).toBe(true);
		const rows = await getRenders(db, campaignId);
		expect(rows.map((r) => [r.channel, r.status])).toEqual([
			...Array(2).fill(["osmm", "done"]),
			...Array(4).fill(["psmm", "queued"]),
		]);
		// PSMM adds the 4:5 and 1:1 posts.
		expect(rows.map((r) => r.formatId)).toEqual([
			"stories",
			"reels",
			"stories",
			"reels",
			"portrait",
			"square",
		]);
	});

	it("keeps listing a 1200x628 video made before the format was dropped", async () => {
		await kit();
		await db
			.prepare(
				`INSERT INTO campaign_renders (id, campaign_id, batch_id, format_id, status, spec, object_key,
					created_at, updated_at, updated_by)
				VALUES ('old', ?, 'b0', 'landscape', 'done', '{"filename":"old_landscape.mp4"}', 'r/old', ?, ?, ?)`,
			)
			.bind(campaignId, now, now, editor)
			.run();
		const rows = await getRenders(db, campaignId);
		expect(rows.map((r) => [r.formatId, r.status])).toEqual([
			["landscape", "done"],
		]);
	});

	it("keeps each format's video when another format renders again", async () => {
		await kit();
		const row = (
			id: string,
			batch: string,
			format: string,
			status: string,
			at: string,
		) =>
			db
				.prepare(
					`INSERT INTO campaign_renders (id, campaign_id, batch_id, format_id, status, spec, object_key,
						created_at, updated_at, updated_by)
					VALUES (?, ?, ?, ?, ?, '{"props":{"channel":"psmm"}}', ?, ?, ?, ?)`,
				)
				.bind(
					id,
					campaignId,
					batch,
					format,
					status,
					status === "done" ? `r/${id}` : null,
					at,
					at,
					editor,
				);
		await db.batch([
			row("reels1", "b1", "reels", "done", "2026-10-26T17:00:00.000Z"),
			row("portrait1", "b1", "portrait", "failed", "2026-10-26T17:00:00.001Z"),
			row("portrait2", "b2", "portrait", "done", "2026-10-26T18:00:00.000Z"),
			row("reels3", "b3", "reels", "failed", "2026-10-26T19:00:00.000Z"),
			row("square3", "b3", "square", "rendering", "2026-10-26T19:00:00.001Z"),
		]);
		const rows = await getRenders(db, campaignId);
		// The older Reels video stays over the newer failure; 4:5 shows its
		// rerender; Square shows the render in progress.
		expect(rows.map((r) => r.id).sort()).toEqual(
			["portrait2", "reels1", "square3"].sort(),
		);
	});

	it("marks the batch failed when the renderer can't be reached", async () => {
		await kit();
		await db.batch([
			job("still", "character_image", "campaigns/c/still.png", "image/png"),
			job("clip", "hook_clip", "campaigns/c/clip.mp4", "video/mp4"),
		]);
		const result = await startRenders(db, await request(), editor, {
			start: async () => {
				throw new Error("no service");
			},
		});
		expect(result.ok).toBe(false);
		const rows = await getRenders(db, campaignId);
		expect(rows.every((r) => r.status === "failed")).toBe(true);
	});
});

describe("stuck renders", () => {
	const view = (
		status: RenderView["status"],
		startedAt: string | null,
		createdAt = "2026-10-05T10:00:00.000Z",
	): RenderView => ({
		id: status,
		formatId: "square",
		channel: "osmm",
		status,
		progress: null,
		error: null,
		byteSize: null,
		mediaUrl: null,
		downloadUrl: null,
		startedAt,
		finishedAt: null,
		createdAt,
		sound: false,
	});
	const at = Date.parse("2026-10-05T10:20:00.000Z");

	it("wakes the renderer only when its queue looks stuck", async () => {
		const woken: string[] = [];
		const renderer: Renderer = { start: async (id) => void woken.push(id) };
		// Rendering for a minute: fine.
		expect(
			await nudgeRenders(
				"c",
				[view("rendering", "2026-10-05T10:19:00.000Z"), view("queued", null)],
				renderer,
				at,
			),
		).toBe(false);
		// Rendering for 15 minutes: stuck.
		expect(
			await nudgeRenders(
				"c",
				[view("rendering", "2026-10-05T10:05:00.000Z")],
				renderer,
				at,
			),
		).toBe(true);
		// Waiting with nothing rendering: stuck.
		expect(await nudgeRenders("c", [view("queued", null)], renderer, at)).toBe(
			true,
		);
		expect(await nudgeRenders("c", [view("done", null)], renderer, at)).toBe(
			false,
		);
		expect(woken).toEqual(["c", "c"]);
	});
});

describe("sound", () => {
	const timeline = { cut1: 2.5, cut2: 7.4, total: 11.4, win: 4.8 };
	const brief = {
		music: {
			summary: "Adventurous Egyptian orchestral with ouds and hand drums",
			styles: ["cinematic", "egyptian", "orchestral", "adventurous"],
			avoid: ["electronic"],
			sections: {
				intro: "mysterious tomb ambience",
				build: "drums build tension",
				win: "full orchestra triumph",
				outro: "confident resolve",
			},
		},
		fx: Object.fromEntries(SFX_ROLES.map((r) => [r, `sound of ${r}`])),
		voice: { voiceId: "JBFqnCBsd6RMkjVDRZzb", delivery: "triumphant" },
	};
	/** OpenRouter, fal's storage and ElevenLabs on fal, answering as asked; `fail` refuses by URL. */
	const services = (
		fail: (url: string, body: string) => number | null = () => null,
	) => {
		const calls: { url: string; body: string }[] = [];
		let running = 0;
		const peak = { calls: 0 };
		const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
			const url = String(input);
			const body = typeof init?.body === "string" ? init.body : "";
			calls.push({ url, body });
			running++;
			peak.calls = Math.max(peak.calls, running);
			await new Promise((r) => setTimeout(r, 1));
			running--;
			const status = fail(url, body);
			if (status)
				return Response.json({ detail: { message: "refused" } }, { status });
			if (url.includes("openrouter.ai"))
				return Response.json({
					choices: [{ message: { content: JSON.stringify(brief) } }],
				});
			if (url.startsWith("https://rest.fal.ai/storage/upload"))
				return Response.json({
					upload_url: "https://upload.fal.media/ref",
					file_url: "https://v3.fal.media/files/reference.mp4",
				});
			if (url === "https://upload.fal.media/ref") return new Response(null);
			if (url.startsWith("https://fal.run/"))
				return Response.json({
					audio: { url: "https://v3.fal.media/files/sound.pcm" },
				});
			return new Response(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]), {
				headers: { "content-type": "audio/pcm" },
			});
		}) as typeof fetch;
		return {
			calls,
			peak,
			deps: {
				falKey: "fal",
				openrouterKey: "or",
				fetcher,
				sleep: async () => {},
			},
		};
	};
	const ready = async () => {
		await kit();
		await db.batch([
			job("still", "character_image", "campaigns/c/still.png", "image/png"),
			job("clip", "hook_clip", "campaigns/c/clip.mp4", "video/mp4"),
		]);
	};

	it("needs the fal key", async () => {
		const result = await makeSound(
			db,
			createTestBucket() as unknown as R2Bucket,
			{ id: campaignId, part: "all", timeline },
			editor,
			{ falKey: "", openrouterKey: "or" },
		);
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.message).toContain("FAL_KEY");
	});

	it("makes the music and every effect from the brief, and the videos play them", async () => {
		await ready();
		const bucket = createTestBucket();
		const { calls, deps } = services();
		const made = await makeSound(
			db,
			bucket as unknown as R2Bucket,
			{ id: campaignId, part: "all", timeline },
			editor,
			deps,
		);
		if (!made.ok) throw new Error(made.message);
		expect(made.value.music.ready).toBe(true);
		expect(made.value.fx).toEqual([...SFX_ROLES]);
		// The voice is opt-in.
		expect(made.value.voiceReady).toBe(false);
		expect(
			calls.filter((c) => c.url.includes("/elevenlabs/sound-effects/")),
		).toHaveLength(SFX_ROLES.length);
		// The music's sections add up to the video's length.
		const music = calls.find((c) => /\/elevenlabs\/music\/v2\.5$/.test(c.url));
		const plan = JSON.parse(music?.body ?? "{}") as {
			output_format: string;
			composition_plan: {
				chunks: { duration_ms: number; negative_styles: string[] }[];
			};
		};
		expect(plan.output_format).toBe("pcm_44100");
		expect(
			plan.composition_plan.chunks.reduce((sum, c) => sum + c.duration_ms, 0),
		).toBe(11400);
		expect(plan.composition_plan.chunks[0].negative_styles).toContain("vocals");
		expect(
			[...bucket.objects.keys()].every((k) =>
				k.startsWith(`campaigns/${campaignId}/sound/`),
			),
		).toBe(true);

		const specs = await buildRenderSpecs(db, campaignId);
		if (!specs.ok) throw new Error(specs.message);
		const stories = specs.value.find(
			(s) => s.formatId === "stories",
		) as RenderSpec;
		const sound = stories.props.sound;
		expect(sound?.music?.url.startsWith(FILE_PREFIX)).toBe(true);
		expect(Object.keys(sound?.fx ?? {})).toEqual([...SFX_ROLES]);
		expect(sound?.voice).toBeNull();
		const musicFile =
			stories.files[sound?.music?.url.slice(FILE_PREFIX.length) ?? ""];
		// Loudness-matched WAV (src/server/ai/loudness.ts).
		expect(musicFile?.mime).toBe("audio/wav");
		expect(sound?.fx.reel_spin?.seconds).toBe(2);
		// The preview serves the sound files too.
		expect(
			await previewFile(
				db,
				campaignId,
				sound?.music?.url.slice(FILE_PREFIX.length) ?? "",
			),
		).toMatchObject({ mime: "audio/wav" });
	});

	it("stays under fal's concurrency limit and retries when it is busy", async () => {
		await ready();
		let busy = 3;
		const { calls, peak, deps } = services((url) =>
			url.includes("/elevenlabs/sound-effects/") && busy-- > 0 ? 429 : null,
		);
		const made = await makeSound(
			db,
			createTestBucket() as unknown as R2Bucket,
			{ id: campaignId, part: "all", timeline },
			editor,
			deps,
		);
		if (!made.ok) throw new Error(made.message);
		expect(made.value.fx).toEqual([...SFX_ROLES]);
		expect(made.value.errors).toEqual([]);
		expect(peak.calls).toBeLessThanOrEqual(4);
		expect(
			calls.filter((c) => c.url.includes("/elevenlabs/sound-effects/")),
		).toHaveLength(SFX_ROLES.length + 3);
	});

	it("makes only what is missing, writing prompts for effects added since", async () => {
		await ready();
		const bucket = createTestBucket() as unknown as R2Bucket;
		const { deps } = services((url, body) =>
			url.includes("/elevenlabs/sound-effects/") &&
			body.includes("sound of tumble")
				? 422
				: null,
		);
		await makeSound(
			db,
			bucket,
			{ id: campaignId, part: "all", timeline },
			editor,
			deps,
		);
		// A brief from before "burst" was an effect.
		const row = await db
			.prepare("SELECT sound_settings FROM campaigns WHERE id = ?")
			.bind(campaignId)
			.first<{ sound_settings: string }>();
		const stored = JSON.parse(row?.sound_settings ?? "{}");
		delete stored.brief.fx.burst;
		stored.brief.fx.reel_stop = "kept as the designer had it";
		await db
			.prepare("UPDATE campaigns SET sound_settings = ? WHERE id = ?")
			.bind(JSON.stringify(stored), campaignId)
			.run();
		await db
			.prepare(
				"DELETE FROM campaign_sounds WHERE campaign_id = ? AND role = 'burst'",
			)
			.bind(campaignId)
			.run();
		const again = services();
		const made = await makeSound(
			db,
			bucket,
			{ id: campaignId, part: "missing", timeline },
			editor,
			again.deps,
		);
		if (!made.ok) throw new Error(made.message);
		const effects = again.calls.filter((c) =>
			c.url.includes("/elevenlabs/sound-effects/"),
		);
		expect(effects.map((c) => JSON.parse(c.body).text).sort()).toEqual([
			"sound of burst",
			"sound of tumble",
		]);
		expect(
			again.calls.some((c) => /\/elevenlabs\/music\/v2\.5$/.test(c.url)),
		).toBe(false);
		expect(made.value.fx).toEqual([...SFX_ROLES]);
		const after = JSON.parse(
			(
				await db
					.prepare("SELECT sound_settings FROM campaigns WHERE id = ?")
					.bind(campaignId)
					.first<{ sound_settings: string }>()
			)?.sound_settings ?? "{}",
		);
		expect(after.brief.fx.reel_stop).toBe("kept as the designer had it");
		expect(after.brief.fx.burst).toBe("sound of burst");
	});

	it("makes again the files made before loudness matching", async () => {
		await ready();
		const bucket = createTestBucket() as unknown as R2Bucket;
		const { deps } = services();
		await makeSound(
			db,
			bucket,
			{ id: campaignId, part: "all", timeline },
			editor,
			deps,
		);
		expect((await getSoundView(db, campaignId, false)).stale).toBe(false);
		await db
			.prepare(
				"UPDATE campaign_sounds SET mime_type = 'audio/mpeg' WHERE campaign_id = ? AND role IN ('music', 'whoosh')",
			)
			.bind(campaignId)
			.run();
		expect((await getSoundView(db, campaignId, false)).stale).toBe(true);
		const again = services();
		const made = await makeSound(
			db,
			bucket,
			{ id: campaignId, part: "missing", timeline },
			editor,
			again.deps,
		);
		if (!made.ok) throw new Error(made.message);
		expect(made.value.stale).toBe(false);
		expect(
			again.calls.filter((c) => /\/elevenlabs\/music\/v2\.5$/.test(c.url)),
		).toHaveLength(1);
		expect(
			again.calls.filter((c) => c.url.includes("/elevenlabs/sound-effects/")),
		).toHaveLength(1);
	});

	it("renders silent videos when the sound is switched off", async () => {
		await ready();
		const { deps } = services();
		await makeSound(
			db,
			createTestBucket() as unknown as R2Bucket,
			{ id: campaignId, part: "all", timeline },
			editor,
			deps,
		);
		await setSoundSwitches(db, { id: campaignId, off: true });
		const specs = await buildRenderSpecs(db, campaignId);
		if (!specs.ok) throw new Error(specs.message);
		expect(specs.value.every((s) => s.props.sound === null)).toBe(true);
	});

	it("keeps the effects that were made when one fails, and says which", async () => {
		await ready();
		const { deps } = services((url, body) =>
			url.includes("/elevenlabs/sound-effects/") &&
			body.includes("sound of coins")
				? 500
				: null,
		);
		const made = await makeSound(
			db,
			createTestBucket() as unknown as R2Bucket,
			{ id: campaignId, part: "all", timeline },
			editor,
			deps,
		);
		if (!made.ok) throw new Error(made.message);
		expect(made.value.fx).not.toContain("coins");
		expect(made.value.fx).toHaveLength(SFX_ROLES.length - 1);
		expect(made.value.errors.join(" ")).toMatch(
			/Coin shower: ElevenLabs on fal.ai answered 500/,
		);
	});

	it("takes the music's style from the game's recording, or the written style when it is refused", async () => {
		await ready();
		const bucket = createTestBucket();
		const recording = await db
			.prepare(
				"SELECT object_key FROM motion_files WHERE game_id = ? ORDER BY byte_size LIMIT 1",
			)
			.bind(gameId)
			.first<{ object_key: string }>();
		await bucket.put(recording?.object_key ?? "", new Uint8Array([9]));
		const { calls, deps } = services((url, body) =>
			/\/elevenlabs\/music\/v2\.5$/.test(url) &&
			body.includes("audio_reference")
				? 422
				: null,
		);
		const made = await makeSound(
			db,
			bucket as unknown as R2Bucket,
			{ id: campaignId, part: "music", timeline },
			editor,
			deps,
		);
		if (!made.ok) throw new Error(made.message);
		expect(calls.some((c) => c.url.includes("rest.fal.ai/storage"))).toBe(true);
		const tries = calls.filter((c) =>
			/\/elevenlabs\/music\/v2\.5$/.test(c.url),
		);
		expect(tries).toHaveLength(2);
		expect(JSON.parse(tries[0].body).composition_plan.chunks[0]).toMatchObject({
			audio_reference: {
				audio_url: "https://v3.fal.media/files/reference.mp4",
				start_ms: 0,
				end_ms: 25000,
			},
		});
		expect(tries[1].body).not.toContain("audio_reference");
		expect(made.value.music.ready).toBe(true);
		expect(made.value.reference?.used).toBe(false);
		expect(made.value.reference?.note).toMatch(/written style/);
	});

	it("rewrites only the part the person asks to change", async () => {
		await ready();
		const { calls, deps } = services();
		const bucket = createTestBucket() as unknown as R2Bucket;
		await makeSound(
			db,
			bucket,
			{ id: campaignId, part: "all", timeline },
			editor,
			deps,
		);
		calls.length = 0;
		const again = await makeSound(
			db,
			bucket,
			{ id: campaignId, part: "music", note: "more tense", timeline },
			editor,
			deps,
		);
		expect(again.ok).toBe(true);
		const brief = calls.find((c) => c.url.includes("openrouter.ai"));
		expect(brief?.body).toContain("more tense");
		expect(
			calls.filter((c) => c.url.includes("/elevenlabs/sound-effects/")),
		).toHaveLength(0);
		expect(
			calls.filter((c) => /\/elevenlabs\/music\/v2\.5$/.test(c.url)),
		).toHaveLength(1);
	});

	it("says the win title only for a slot that shows one", async () => {
		await ready();
		const { deps } = services();
		const result = await makeSound(
			db,
			createTestBucket() as unknown as R2Bucket,
			{ id: campaignId, part: "voice", timeline },
			editor,
			deps,
		);
		expect(result.ok).toBe(false);
	});

	it("lays the sound on finished silent videos without rendering their picture again", async () => {
		await ready();
		const renderer: Renderer = { start: async () => {} };
		const started = await startRenders(db, await request(), editor, renderer);
		if (!started.ok) throw new Error(started.message);
		await db
			.prepare(
				"UPDATE campaign_renders SET status = 'done', object_key = 'campaigns/c/renders/' || id || '.mp4', byte_size = 1000",
			)
			.run();
		const silent = await getRenders(db, campaignId);
		expect(silent.every((r) => !r.sound)).toBe(true);
		const ids = silent.map((r) => r.id);

		// No sound yet: nothing to lay on.
		expect(
			(await addSoundToRenders(db, campaignId, ids, editor, renderer)).ok,
		).toBe(false);
		const { deps } = services();
		await makeSound(
			db,
			createTestBucket() as unknown as R2Bucket,
			{ id: campaignId, part: "all", timeline },
			editor,
			deps,
		);
		const added = await addSoundToRenders(
			db,
			campaignId,
			ids,
			editor,
			renderer,
		);
		if (!added.ok) throw new Error(added.message);
		expect(added.value.queued).toBe(2);
		const queued = await db
			.prepare(
				"SELECT format_id, spec FROM campaign_renders WHERE campaign_id = ? AND status = 'queued'",
			)
			.bind(campaignId)
			.all<{ format_id: string; spec: string }>();
		for (const row of queued.results) {
			const spec = JSON.parse(row.spec) as AddSoundSpec;
			expect(spec.kind).toBe("add-sound");
			expect(spec.files[spec.video]).toMatchObject({
				mime: "video/mp4",
				bytes: 1000,
			});
			expect(spec.files[spec.video].key).toMatch(/^campaigns\/c\/renders\//);
			// The hook clip goes along: it sets where the slot starts.
			expect(
				spec.files[spec.props.hook.clip?.url.slice(FILE_PREFIX.length) ?? ""],
			).toBeTruthy();
			expect(spec.props.sound?.music).toBeTruthy();
			expect(spec.filename).toMatch(/_osmm_(reels|stories)\.mp4$/);
		}
		// The list shows the videos being given their sound.
		const listed = await getRenders(db, campaignId);
		expect(listed.map((r) => r.status)).toEqual(["queued", "queued"]);
		expect(listed.every((r) => r.sound)).toBe(true);
		expect((await getSoundView(db, campaignId, false)).brief).toBeNull();
	});
});
