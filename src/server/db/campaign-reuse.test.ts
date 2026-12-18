import { beforeEach, describe, expect, it } from "vitest";
import {
	PLACEHOLDER_LINES,
	PLACEHOLDER_OFFER,
	placeholderProblems,
} from "#/features/campaigns/placeholder";
import type { CampaignScript } from "#/features/campaigns/script";
import { EDIT_MODELS, SLOT_MODELS } from "#/features/campaigns/slot-models";
import proposal from "../../../manifests/legacy-of-dead.json";
import { createTestBucket, createTestD1 } from "../../../test/d1";
import { tinyMp4 } from "../../../test/mp4";
import { reuseCampaign } from "./campaign-reuse.server";
import { sourceMoment } from "./campaign-slots.server";
import { createCampaign } from "./campaigns.server";
import { createBrand, createMarket } from "./catalog.server";
import { saveOffer as saveApprovedOffer } from "./disclaimer-library.server";
import { approveManifest, importProposal } from "./manifests.server";
import { EXPAND_MODEL } from "./static-campaigns.server";
import { saveWinLimit } from "./win-limits.server";

const editor = "admin@example.com";
const other = "member@example.com";
const now = "2026-10-15T00:00:00.000Z";
const gameId = "g-lod";
const desktop = proposal.motion[0].motionFileId;
const anubis =
	proposal.assets.find((a) => a.subject === "anubis")?.assetId ?? "";
let db: D1Database;
let bucket: ReturnType<typeof createTestBucket>;
let betinia: string;
let quick: string;
let dk: string;
let se: string;

async function locale(marketId: string, values: string) {
	await db
		.prepare(
			`INSERT INTO market_locales (market_id, language, currency, amount_pattern, thousands_separator,
				decimal_separator, updated_at, updated_by)
			VALUES (?, ${values}, ?, ?)`,
		)
		.bind(marketId, now, editor)
		.run();
}

async function limit(
	marketId: string,
	channel: "osmm" | "psmm",
	showsWin: boolean,
	min: number | null,
	max: number | null,
) {
	await saveWinLimit(
		db,
		{ marketId, channel, showsWin, min, max, revision: null },
		editor,
	);
}

beforeEach(async () => {
	db = createTestD1();
	bucket = createTestBucket();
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
						mime_type, byte_size, inline_preview, created_at, updated_at, updated_by)
					VALUES (?, ?, 'assets', ?, ?, ?, 'image/png', 4, 1, ?, ?, ?)`,
				)
				.bind(
					a.assetId,
					gameId,
					a.file,
					`k/${a.assetId}`,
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
					`m/${m.motionFileId}`,
					m.file,
					now,
					now,
					editor,
				),
		),
	]);
	await bucket.put(`k/${anubis}`, new Uint8Array([137, 80, 78, 71]));
	await bucket.put(`m/${desktop}`, new Uint8Array([0, 0, 0, 8]));
	const brands = [
		await createBrand(db, { name: "Betinia" }, editor),
		await createBrand(db, { name: "QuickCasino" }, editor),
	];
	const markets = [
		await createMarket(db, { code: "dk", name: "Denmark" }, editor),
		await createMarket(db, { code: "se", name: "Sweden" }, editor),
	];
	if (![...brands, ...markets].every((r) => r.ok)) throw new Error("seed");
	[betinia, quick] = brands.map((b) => (b.ok ? b.value.id : ""));
	[dk, se] = markets.map((m) => (m.ok ? m.value.id : ""));
	await locale(dk, "'da', 'DKK', '{amount} kr', '.', ','");
	await locale(se, "'sv', 'SEK', '{amount} kr', ' ', ','");
	await limit(dk, "osmm", true, null, 100);
	await limit(dk, "psmm", false, null, null);
	await limit(se, "osmm", true, 900, 1000);
	const draft = await importProposal(db, gameId, editor);
	if (!draft.ok) throw new Error(draft.message);
	await approveManifest(db, { id: draft.value.id, revision: 1 }, editor);
});

const script: CampaignScript = {
	schema: 1,
	language: "da",
	concept: "Anubis wakes in the tomb and opens the way to the altar win.",
	hook: {
		character: { source: "asset", assetId: anubis },
		action: "Anubis raises his staff.",
		videoPrompt: "0-1s: he turns. 1-3s: he slams the staff. 3-5s: light.",
		seconds: 3,
		headline: ["Vågn op", "til gravens skatte hos Betinia"],
	},
	gameplay: { motionFileId: desktop, start: 3.9, end: 8.6 },
	packshot: { headline: ["Spil hos Betinia", "Legacy of Dead"] },
};

/** A finished DK OSMM Betinia campaign: picks, alternatives and a take. */
async function finished() {
	const created = await createCampaign(
		db,
		{
			gameId,
			brandId: betinia,
			marketId: dk,
			channel: "osmm",
			winAmount: 100,
			brief: "dark",
		},
		editor,
	);
	if (!created.ok) throw new Error(created.message);
	const id = created.value.id;
	await db
		.prepare(
			`UPDATE campaigns SET script = ?, manifest_id = (SELECT id FROM game_manifests
				WHERE game_id = ? AND status = 'approved'), static_copy = ?, static_settings = ?,
				render_settings = ? WHERE id = ?`,
		)
		.bind(
			JSON.stringify(script),
			gameId,
			JSON.stringify({
				lines: ["Vågn op", "Legacy of Dead"],
				options: [["Vågn op", "Legacy of Dead"]],
				offer: null,
				intros: [],
			}),
			JSON.stringify({ disclaimer: "dansk", all: { logoX: 0.1 } }),
			JSON.stringify({
				copy: { headline: ["Rettet", "af en person"] },
				all: { textX: 0.1 },
			}),
			id,
		)
		.run();

	const file = async (key: string, bytes: number[]) => {
		await bucket.put(key, new Uint8Array(bytes), {
			httpMetadata: { contentType: "image/png" },
		});
		return key;
	};
	const job = (
		jobId: string,
		kind: string,
		aspect: string,
		role: string,
		selected: number,
		parent: string | null = null,
	) =>
		db
			.prepare(
				`INSERT INTO campaign_jobs (id, campaign_id, kind, aspect, role, model, status, object_key,
					mime_type, byte_size, selected, prompt, parent_job_id, created_at, updated_at, updated_by)
				VALUES (?, ?, ?, ?, ?, 'm', 'done', ?, 'image/png', 3, ?, 'No text.', ?, ?, ?, ?)`,
			)
			.bind(
				jobId,
				id,
				kind,
				aspect,
				role,
				`campaigns/${id}/${jobId}.png`,
				selected,
				parent,
				now,
				now,
				editor,
			);
	for (const [n, j] of ["still", "still-2", "pack", "clip", "wide"].entries())
		await file(`campaigns/${id}/${j}.png`, [n, n, n]);
	await db.batch([
		job("still", "character_image", "tall", "hook", 1),
		job("still-2", "character_image", "tall", "hook", 0),
		job("pack", "character_image", "tall", "packshot", 1, "still"),
		job("clip", "hook_clip", "tall", "hook", 1),
		job("wide", "hook_clip", "wide", "hook", 1, "clip"),
	]);
	const image = (
		imageId: string,
		shape: string,
		selected: number,
		parent: string | null,
		model: string,
	) =>
		db
			.prepare(
				`INSERT INTO campaign_images (id, campaign_id, shape, source, parent_id, model, prompt, object_key,
					mime_type, byte_size, width, height, selected, created_at, updated_at, updated_by)
				VALUES (?, ?, ?, 'concept', ?, ?, 'art', ?, 'image/png', 3, 2, 3, ?, ?, ?, ?)`,
			)
			.bind(
				imageId,
				id,
				shape,
				parent,
				model,
				`campaigns/${id}/static/${imageId}.png`,
				selected,
				now,
				now,
				editor,
			);
	for (const i of ["art", "art-2", "art-wide"])
		await file(`campaigns/${id}/static/${i}.png`, [9, 9]);
	await db.batch([
		image("art", "tall", 1, null, "img"),
		image("art-2", "tall", 0, null, "img"),
		image("art-wide", "wide", 0, "art", EXPAND_MODEL),
	]);
	const moment = sourceMoment(
		{ motionFileId: desktop, start: 3.9, end: 8.6 },
		proposal.motion[0].duration,
	);
	await bucket.put(`campaigns/${id}/slots/take.mp4`, tinyMp4(1920, 1080, 4.2), {
		httpMetadata: { contentType: "video/mp4" },
	});
	await bucket.put(`campaigns/${id}/slots/take.webm`, new Uint8Array([26, 69]));
	await db
		.prepare(
			`INSERT INTO campaign_slots (id, campaign_id, model, motion_file_id, source_start, source_end, status,
				object_key, mime_type, byte_size, width, height, seconds, selected, picked_at, cutout_status,
				cutout_key, cutout_mime, cutout_bytes, created_at, updated_at, updated_by)
			VALUES ('take', ?, ?, ?, ?, ?, 'done', ?, 'video/mp4', 9, 1920, 1080, 4.2, 1, ?, 'done', ?,
				'video/webm', 2, ?, ?, ?)`,
		)
		.bind(
			id,
			SLOT_MODELS[0].id,
			moment.motionFileId,
			moment.start,
			moment.end,
			`campaigns/${id}/slots/take.mp4`,
			now,
			`campaigns/${id}/slots/take.webm`,
			now,
			now,
			editor,
		)
		.run();
	return id;
}

/** fal.ai, enough for takes and edits to be sent. */
function falFake() {
	const submits: { model: string; body: Record<string, unknown> }[] = [];
	let n = 0;
	const fetcher = (async (url: string, init?: RequestInit) => {
		if (url.includes("storage/upload/initiate")) {
			n++;
			return Response.json({
				upload_url: `https://upload.fal.media/${n}`,
				file_url: `https://v3.fal.media/files/${n}`,
			});
		}
		if (url.startsWith("https://upload.fal.media/")) return new Response(null);
		if (url === "https://fal.run/fal-ai/workflow-utilities/trim-video")
			return Response.json({
				video: { url: "https://v3.fal.media/files/trimmed.mp4" },
			});
		if (url.startsWith("https://queue.fal.run/") && init?.method === "POST") {
			const model = url.slice("https://queue.fal.run/".length);
			submits.push({ model, body: JSON.parse(String(init.body)) });
			const i = submits.length;
			return Response.json({
				request_id: `r${i}`,
				status_url: `https://queue.fal.run/x/requests/r${i}/status`,
				response_url: `https://queue.fal.run/x/requests/r${i}`,
			});
		}
		return new Response("unexpected", { status: 500 });
	}) as typeof fetch;
	return { fetcher, submits };
}
const deps = (fetcher: typeof fetch) => ({
	openrouterKey: "",
	falKey: "fal-key",
	fetcher,
});

const row = (id: string) =>
	db
		.prepare("SELECT * FROM campaigns WHERE id = ?")
		.bind(id)
		.first<Record<string, string | number | null>>();
const rows = (table: string, id: string) =>
	db
		.prepare(
			`SELECT * FROM ${table} WHERE campaign_id = ? ORDER BY created_at, id`,
		)
		.bind(id)
		.all<Record<string, string | number | null>>()
		.then((r) => r.results);

describe("reusing a campaign", () => {
	it("copies the picks for another brand, with placeholder copy and the take kept", async () => {
		const source = await finished();
		const before = await row(source);
		const { fetcher, submits } = falFake();
		const result = await reuseCampaign(
			db,
			bucket,
			{ id: source, brandId: quick, marketId: dk, channel: "osmm" },
			other,
			deps(fetcher),
		);
		if (!result.ok) throw new Error(result.message);
		expect(result.value.slots).toBe("kept");
		expect(submits).toEqual([]);
		const id = result.value.id;
		const copy = await row(id);
		expect(copy).toMatchObject({
			brand_id: quick,
			market_id: dk,
			parent_id: source,
			win_amount: 100,
			brief: "dark",
		});
		const newScript = JSON.parse(String(copy?.script));
		expect(newScript.hook.headline).toEqual(PLACEHOLDER_LINES);
		expect(newScript.packshot.headline).toEqual(PLACEHOLDER_LINES);
		expect(newScript.hook.videoPrompt).toBe(script.hook.videoPrompt);
		expect(newScript.gameplay).toBeUndefined();
		const settings = JSON.parse(String(copy?.render_settings));
		expect(settings.copy).toBeUndefined();
		expect(settings.all).toEqual({ textX: 0.1 });
		// The older script's moment, carried in the settings.
		expect(settings.gameplay).toMatchObject({
			motionFileId: desktop,
			start: 3.9,
			end: 8.6,
		});
		expect(JSON.parse(String(copy?.static_copy))).toEqual({
			lines: PLACEHOLDER_LINES,
			options: [],
			offer: null,
			intros: [],
		});
		// Same market: its disclaimer variant stays.
		expect(JSON.parse(String(copy?.static_settings)).disclaimer).toBe("dansk");

		// Only the picks, in the new campaign's folder, same bytes.
		const jobs = await rows("campaign_jobs", id);
		expect(jobs.map((j) => `${j.kind}/${j.aspect}/${j.role}`).sort()).toEqual([
			"character_image/tall/hook",
			"character_image/tall/packshot",
			"hook_clip/tall/hook",
			"hook_clip/wide/hook",
		]);
		const byRole = (kind: string, aspect: string, role: string) =>
			jobs.find(
				(j) => j.kind === kind && j.aspect === aspect && j.role === role,
			);
		expect(byRole("character_image", "tall", "packshot")?.parent_job_id).toBe(
			byRole("character_image", "tall", "hook")?.id,
		);
		expect(byRole("hook_clip", "wide", "hook")?.parent_job_id).toBe(
			byRole("hook_clip", "tall", "hook")?.id,
		);
		for (const j of jobs) {
			expect(String(j.object_key).startsWith(`campaigns/${id}/`)).toBe(true);
			expect(j.selected).toBe(1);
		}
		expect(
			bucket.objects.get(
				String(byRole("character_image", "tall", "packshot")?.object_key),
			)?.body,
		).toEqual(bucket.objects.get(`campaigns/${source}/pack.png`)?.body);
		// Made in the same instant: in shape order, not by their random ids.
		const images = (await rows("campaign_images", id)).sort((a, b) =>
			String(a.shape).localeCompare(String(b.shape)),
		);
		expect(images.map((i) => [i.shape, i.source, i.selected])).toEqual([
			["tall", "reuse", 1],
			["wide", "reuse", 0],
		]);
		expect(images[1].parent_id).toBe(images[0].id);
		const slots = await rows("campaign_slots", id);
		expect(slots).toHaveLength(1);
		expect(slots[0]).toMatchObject({ selected: 1, cutout_status: "done" });
		expect(bucket.objects.has(String(slots[0].cutout_key))).toBe(true);

		// Nothing staged is left behind, and the original is untouched.
		const staged = await db
			.prepare("SELECT count(*) AS n FROM storage_orphans")
			.first<{ n: number }>();
		expect(staged?.n).toBe(0);
		expect(await row(source)).toEqual(before);
		expect(await rows("campaign_jobs", source)).toHaveLength(5);
	});

	it("carries the sound along, and the win title's voice only where the rule stays", async () => {
		const source = await finished();
		const sound = (id: string, role: string, at: string) =>
			db
				.prepare(
					`INSERT INTO campaign_sounds (id, campaign_id, role, status, object_key, mime_type, byte_size,
						seconds, created_at, created_by, updated_at)
					VALUES (?, ?, ?, 'done', ?, 'audio/mpeg', 3, 2, ?, ?, ?)`,
				)
				.bind(
					id,
					source,
					role,
					`campaigns/${source}/sound/${id}.mp3`,
					at,
					editor,
					at,
				);
		await db.batch([
			sound("old-music", "music", "2026-10-01T00:00:00.000Z"),
			sound("music", "music", "2026-10-02T00:00:00.000Z"),
			sound("hit", "win_hit", "2026-10-02T00:00:00.000Z"),
			sound("voice", "voice", "2026-10-02T00:00:00.000Z"),
			db
				.prepare("UPDATE campaigns SET sound_settings = ? WHERE id = ?")
				.bind(JSON.stringify({ voice: true, musicSeconds: 11 }), source),
		]);
		for (const id of ["old-music", "music", "hit", "voice"])
			await bucket.put(
				`campaigns/${source}/sound/${id}.mp3`,
				new Uint8Array([1, 2, 3]),
			);
		const sameRule = await reuseCampaign(
			db,
			bucket,
			{ id: source, brandId: quick, marketId: dk, channel: "osmm" },
			editor,
			deps(falFake().fetcher),
		);
		if (!sameRule.ok) throw new Error(sameRule.message);
		const copied = await rows("campaign_sounds", sameRule.value.id);
		// The newest of each role, copied into the new campaign's folder.
		expect(copied.map((r) => r.role).sort()).toEqual([
			"music",
			"voice",
			"win_hit",
		]);
		for (const r of copied) {
			expect(String(r.object_key)).toMatch(
				new RegExp(`^campaigns/${sameRule.value.id}/sound/`),
			);
			expect(bucket.objects.has(String(r.object_key))).toBe(true);
		}
		expect(
			JSON.parse(String((await row(sameRule.value.id))?.sound_settings)),
		).toEqual({ voice: true, musicSeconds: 11 });

		await limit(dk, "psmm", true, null, 100);
		const otherRule = await reuseCampaign(
			db,
			bucket,
			{ id: source, brandId: betinia, marketId: dk, channel: "psmm" },
			editor,
			deps(falFake().fetcher),
		);
		if (!otherRule.ok) throw new Error(otherRule.message);
		const roles = (await rows("campaign_sounds", otherRule.value.id)).map(
			(r) => r.role,
		);
		expect(roles.sort()).toEqual(["music", "win_hit"]);
		expect(
			JSON.parse(String((await row(otherRule.value.id))?.sound_settings)).voice,
		).toBe(false);
	});

	it("starts another brand's offer as its approved one, else the placeholder", async () => {
		const source = await finished();
		const offer = {
			intro: "",
			top: "100%",
			word: "",
			middle: "op til",
			bottom: "1.000 kr",
			spins: "",
		};
		await db
			.prepare("UPDATE campaigns SET static_copy = ? WHERE id = ?")
			.bind(
				JSON.stringify({ lines: null, options: [], offer, intros: [] }),
				source,
			)
			.run();
		const reuse = async () => {
			const result = await reuseCampaign(
				db,
				bucket,
				{ id: source, brandId: quick, marketId: dk, channel: "psmm" },
				other,
				deps(falFake().fetcher),
			);
			if (!result.ok) throw new Error(result.message);
			return JSON.parse(String((await row(result.value.id))?.static_copy))
				.offer;
		};
		expect(await reuse()).toEqual(PLACEHOLDER_OFFER);
		await saveApprovedOffer(
			db,
			{
				marketId: dk,
				brandId: quick,
				product: "casino",
				offer: "Velkomstbonus Casino 100% OP TILL 2.000 kr",
				terms: null,
				note: null,
			},
			editor,
		);
		expect(await reuse()).toEqual({
			intro: "Velkomstbonus Casino",
			top: "100%",
			word: "",
			middle: "OP TILL",
			bottom: "2.000 kr",
			spins: "",
		});
	});

	it("keeps the copy when only the channel changes", async () => {
		const source = await finished();
		await limit(dk, "psmm", true, null, 100);
		const result = await reuseCampaign(
			db,
			bucket,
			{ id: source, brandId: betinia, marketId: dk, channel: "psmm" },
			editor,
			deps(falFake().fetcher),
		);
		if (!result.ok) throw new Error(result.message);
		const copy = await row(result.value.id);
		expect(JSON.parse(String(copy?.script)).hook.headline).toEqual(
			script.hook.headline,
		);
		expect(JSON.parse(String(copy?.render_settings)).copy).toEqual({
			headline: ["Rettet", "af en person"],
		});
	});

	it("remakes the reels where the win reads differently", async () => {
		const source = await finished();
		const { fetcher, submits } = falFake();
		const result = await reuseCampaign(
			db,
			bucket,
			{ id: source, brandId: betinia, marketId: se, channel: "osmm" },
			editor,
			deps(fetcher),
		);
		if (!result.ok) throw new Error(result.message);
		expect(result.value.slots).toBe("remade");
		const copy = await row(result.value.id);
		const win = Number(copy?.win_amount);
		// DKK 100 means nothing in Sweden: the market's suggestion instead.
		expect(win).toBeGreaterThanOrEqual(900);
		expect(win).toBeLessThanOrEqual(1000);
		expect(JSON.parse(String(copy?.script)).language).toBe("sv");
		expect(
			JSON.parse(String(copy?.static_settings)).disclaimer,
		).toBeUndefined();
		const models = submits.map((s) => s.model);
		for (const m of SLOT_MODELS) expect(models).toContain(m.id);
		const edits = submits.slice(SLOT_MODELS.length);
		expect(edits.map((s) => s.model).sort()).toEqual(
			EDIT_MODELS.filter((m) => models.includes(m)).sort(),
		);
		expect(String(edits[0]?.body.prompt)).toContain(`"100 KR"`);
		expect(String(edits[0]?.body.prompt)).toContain(`"${win} KR"`);
		// The copied take, with the old amount, isn't picked.
		const slots = await rows("campaign_slots", result.value.id);
		const copied = slots.find(
			(s) =>
				s.object_key &&
				s.parent_id === null &&
				s.model === SLOT_MODELS[0].id &&
				s.status === "done",
		);
		expect(copied?.selected).toBe(0);
	});

	it("leaves the reels to slot production when the moment changes", async () => {
		const source = await finished();
		const { fetcher, submits } = falFake();
		// Denmark PSMM shows no win: the ad cuts before it.
		const result = await reuseCampaign(
			db,
			bucket,
			{ id: source, brandId: betinia, marketId: dk, channel: "psmm" },
			editor,
			deps(fetcher),
		);
		if (!result.ok) throw new Error(result.message);
		expect(result.value.slots).toBe("new");
		expect(submits).toEqual([]);
		expect(await rows("campaign_slots", result.value.id)).toEqual([]);
		expect(
			JSON.parse(String((await row(result.value.id))?.render_settings))
				.gameplay,
		).toBeUndefined();
	});

	/** A built slot's spec, as far as the win goes. */
	const slotSpec = (x: number, amount: number | null) => ({
		reels: { x },
		money: { text: "kr", position: "after", space: true, thousands: "." },
		win: { show: true, title: "MEGA WIN", amount },
		spins: [{ amount: 20 }, { amount: null }],
	});

	async function builtSource(
		spec: ReturnType<typeof slotSpec>,
		approved: ReturnType<typeof slotSpec>,
	) {
		const source = await finished();
		await db.batch([
			db
				.prepare("UPDATE campaigns SET slot_method = 'built' WHERE id = ?")
				.bind(source),
			db
				.prepare(
					`INSERT INTO campaign_built_slots (campaign_id, version, spec, history, history_index,
						revision, approved_spec, approved_at, approved_by, created_at, updated_at, updated_by)
					VALUES (?, 'osmm', ?, '[]', 0, 4, ?, ?, ?, ?, ?, ?)`,
				)
				.bind(
					source,
					JSON.stringify(spec),
					JSON.stringify(approved),
					now,
					other,
					now,
					now,
					other,
				),
		]);
		return source;
	}

	const builtOf = (campaignId: string) =>
		db
			.prepare("SELECT * FROM campaign_built_slots WHERE campaign_id = ?")
			.bind(campaignId)
			.first<Record<string, string | number | null>>();

	it("keeps the slot builder's slot, its approval and the method", async () => {
		const spec = slotSpec(0.2, 90);
		const approved = slotSpec(0.3, 95);
		const source = await builtSource(spec, approved);
		// Same market and channel: the same rule, so the slot stays as it is.
		const result = await reuseCampaign(
			db,
			bucket,
			{ id: source, brandId: quick, marketId: dk, channel: "osmm" },
			editor,
			deps(falFake().fetcher),
		);
		if (!result.ok) throw new Error(result.message);
		expect((await row(result.value.id))?.slot_method).toBe("built");
		expect(await builtOf(result.value.id)).toMatchObject({
			version: "osmm",
			spec: JSON.stringify(spec),
			approved_spec: JSON.stringify(approved),
			approved_by: other,
			history_index: 0,
			revision: 1,
		});
	});

	it("takes no win into a market that shows none", async () => {
		const source = await builtSource(slotSpec(0.2, 90), slotSpec(0.3, 95));
		const result = await reuseCampaign(
			db,
			bucket,
			{ id: source, brandId: quick, marketId: dk, channel: "psmm" },
			editor,
			deps(falFake().fetcher),
		);
		if (!result.ok) throw new Error(result.message);
		const built = await builtOf(result.value.id);
		for (const column of ["spec", "approved_spec"] as const) {
			const fitted = JSON.parse(String(built?.[column]));
			expect(fitted.win).toMatchObject({ amount: null, title: null });
			expect(
				fitted.spins.map((s: { amount: number | null }) => s.amount),
			).toEqual([null, null]);
		}
		expect(JSON.parse(String(built?.spec)).reels.x).toBe(0.2);
		expect(JSON.parse(String(built?.approved_spec)).reels.x).toBe(0.3);
	});

	it("never carries one market's win to another", async () => {
		// Sweden's 900-1000 reused for Denmark (up to 100), as the owner hit it.
		const source = await builtSource(slotSpec(0.2, 950), slotSpec(0.3, 950));
		await db
			.prepare(
				"UPDATE campaigns SET market_id = ?, win_amount = 950 WHERE id = ?",
			)
			.bind(se, source)
			.run();
		const result = await reuseCampaign(
			db,
			bucket,
			{ id: source, brandId: quick, marketId: dk, channel: "osmm" },
			editor,
			deps(falFake().fetcher),
		);
		if (!result.ok) throw new Error(result.message);
		const win = Number((await row(result.value.id))?.win_amount);
		expect(win).toBeLessThanOrEqual(100);
		const built = await builtOf(result.value.id);
		for (const column of ["spec", "approved_spec"] as const) {
			const fitted = JSON.parse(String(built?.[column]));
			expect(fitted.win).toMatchObject({ amount: win, title: "MEGA WIN" });
			expect(fitted.money).toMatchObject({ text: "kr", thousands: "." });
		}
	});

	it("refuses the same brand, market and channel", async () => {
		const source = await finished();
		const result = await reuseCampaign(
			db,
			bucket,
			{ id: source, brandId: betinia, marketId: dk, channel: "osmm" },
			editor,
			deps(falFake().fetcher),
		);
		expect(result.ok).toBe(false);
	});

	it("copies nothing when a file can't be copied", async () => {
		const source = await finished();
		bucket.failures.put = true;
		await expect(
			reuseCampaign(
				db,
				bucket,
				{ id: source, brandId: quick, marketId: dk, channel: "osmm" },
				editor,
				deps(falFake().fetcher),
			),
		).rejects.toThrow();
		const count = await db
			.prepare("SELECT count(*) AS n FROM campaigns")
			.first<{ n: number }>();
		expect(count?.n).toBe(1);
	});
});

describe("placeholder copy", () => {
	it("is found in any line or offer part", () => {
		expect(placeholderProblems(PLACEHOLDER_LINES)).toHaveLength(1);
		expect(placeholderProblems(Object.values(PLACEHOLDER_OFFER))).toHaveLength(
			1,
		);
		expect(placeholderProblems(["Spil nu", "Legacy of Dead", null])).toEqual(
			[],
		);
	});
});
