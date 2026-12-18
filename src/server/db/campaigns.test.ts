import { beforeEach, describe, expect, it } from "vitest";
import type { CampaignScript } from "#/features/campaigns/script";
import proposal from "../../../manifests/legacy-of-dead.json";
import { createTestBucket, createTestD1 } from "../../../test/d1";
import { checkGenerations } from "../campaigns/generations.server";
import {
	addPgmVersion,
	CLIP_RULES,
	createCampaign,
	editStill,
	getCampaign,
	heroChoices,
	listCampaigns,
	makeConcepts,
	makePackshots,
	makeWideHook,
	PACKSHOT_IDENTITY,
	PACKSHOT_RULES,
	REFRAME_MODEL,
	referenceFor,
	refreshJobs,
	STILL_RULES,
	saveScript,
	selectJob,
	setCampaignChannel,
	setCampaignModels,
	setHero,
	startHookClip,
	updateCampaign,
	WIDE_REFRAME_RULES,
	WIDE_SOURCE,
	writeScript,
} from "./campaigns.server";
import { createBrand, createMarket } from "./catalog.server";
import { approveManifest, importProposal } from "./manifests.server";
import { createWithOwnArt } from "./own-art.server";
import { saveWinLimit } from "./win-limits.server";

const editor = "admin@example.com";
const now = "2026-10-04T00:00:00.000Z";
const gameId = "g-lod";
const anubis =
	proposal.assets.find((a) => a.subject === "anubis")?.assetId ?? "";
const desktop = proposal.motion[0].motionFileId;
let db: D1Database;
let bucket: ReturnType<typeof createTestBucket>;
let brandId: string;
let marketId: string;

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
	await bucket.put(`k/${anubis}`, new Uint8Array([1, 2, 3, 4]));
	const brand = await createBrand(db, { name: "Betinia" }, editor);
	const market = await createMarket(
		db,
		{ code: "dk", name: "Denmark" },
		editor,
	);
	if (!brand.ok || !market.ok) throw new Error("seed failed");
	brandId = brand.value.id;
	marketId = market.value.id;
}

async function approveLodManifest() {
	const draft = await importProposal(db, gameId, editor);
	if (!draft.ok) throw new Error(draft.message);
	const approved = await approveManifest(
		db,
		{ id: draft.value.id, revision: 1 },
		editor,
	);
	if (!approved.ok) throw new Error(approved.message);
}

const goodScript = (): CampaignScript => ({
	schema: 1,
	language: "da",
	concept: "Anubis wakes in the tomb and opens the way to the altar win.",
	hook: {
		inspiration:
			"A torch-lit Egyptian tomb; Anubis guards it; the expanding god symbol; dread then awe.",
		character: { source: "asset", assetId: anubis },
		action:
			"Anubis turns his head to camera, eyes glowing, and raises his staff.",
		videoPrompt:
			"0-1s: the jackal god grips his staff as the camera whips round. 1-3s: he slams it down, stone cracks, camera shakes. 3-5s: gold light and coins blast toward the lens.",
		seconds: 3,
		headline: ["Vågn op", "til gravens skatte"],
	},
	gameplay: {
		motionFileId: desktop,
		start: 3.9,
		end: 8.6,
		reason: "The last reels land, then the altar win.",
	},
	packshot: { headline: ["Spil", "Legacy of Dead"] },
	textTreatment: "Gold first words with a glare sweep.",
});

/** A fetch that answers OpenRouter with the given replies in turn. */
function openRouter(...replies: unknown[]) {
	const calls: unknown[] = [];
	const fetcher = (async (_url: string, init?: RequestInit) => {
		calls.push(JSON.parse(String(init?.body)));
		const reply = replies[Math.min(calls.length - 1, replies.length - 1)];
		return Response.json({
			model: "openai/test",
			choices: [{ message: { content: JSON.stringify(reply) } }],
		});
	}) as typeof fetch;
	return { fetcher, calls };
}

const deps = (fetcher: typeof fetch) => ({
	openrouterKey: "or-key",
	falKey: "fal-key",
	fetcher,
});

async function newCampaign() {
	const created = await createCampaign(
		db,
		{ gameId, brandId, marketId, channel: "osmm", winAmount: 1000, brief: "" },
		editor,
	);
	if (!created.ok) throw new Error(created.message);
	return created.value.id;
}

beforeEach(async () => {
	db = createTestD1();
	bucket = createTestBucket();
	await seed();
});

describe("campaign scripts", () => {
	it("needs an approved manifest before writing", async () => {
		const id = await newCampaign();
		const { fetcher, calls } = openRouter(goodScript());
		const result = await writeScript(
			db,
			bucket,
			{ id, revision: 1 },
			editor,
			deps(fetcher),
		);
		expect(result.ok).toBe(false);
		expect(calls).toHaveLength(0);
	});

	it("writes the hook before any gameplay video is described", async () => {
		// Owner, 2026-10-15: the script is for the hook; the gameplay moment
		// comes from the game's videos when the video is made.
		await approveLodManifest();
		await db
			.prepare(
				"UPDATE game_manifests SET body = json_set(body, '$.motion', json('[]')) WHERE status = 'approved'",
			)
			.run();
		const id = await newCampaign();
		const { fetcher } = openRouter(goodScript());
		const result = await writeScript(
			db,
			bucket,
			{ id, revision: 1 },
			editor,
			deps(fetcher),
		);
		expect(result.ok).toBe(true);
		const page = await getCampaign(db, id);
		// A moment the model adds anyway is dropped.
		expect(page?.campaign.script?.gameplay).toBeUndefined();
		expect(page?.problems).toEqual([]);
		expect(page?.gameplay).toBeNull();
	});

	it("uses the game's current manifest, not the one the script was written against", async () => {
		// Shining Crown, 2026-10-15: its video was described after the script.
		await approveLodManifest();
		const id = await newCampaign();
		const { fetcher } = openRouter(goodScript());
		await writeScript(db, bucket, { id, revision: 1 }, editor, deps(fetcher));
		await db.batch([
			db.prepare(
				`INSERT INTO game_manifests (id, game_id, version, status, source, body, revision, created_at, updated_at, updated_by)
					SELECT 'old', game_id, version + 100, 'retired', source, json_set(body, '$.motion', json('[]')), 1, created_at, updated_at, updated_by
					FROM game_manifests WHERE status = 'approved'`,
			),
			db
				.prepare("UPDATE campaigns SET manifest_id = 'old' WHERE id = ?")
				.bind(id),
		]);
		const page = await getCampaign(db, id);
		expect(page?.problems).toEqual([]);
		expect(page?.manifest?.motion.length).toBeGreaterThan(0);
	});

	it("asks again with the problems when the first script doesn't fit", async () => {
		await approveLodManifest();
		const id = await newCampaign();
		const untimed = {
			...goodScript(),
			hook: { ...goodScript().hook, videoPrompt: "He turns fast." },
		};
		const { fetcher, calls } = openRouter(untimed, goodScript());
		const result = await writeScript(
			db,
			bucket,
			{ id, revision: 1 },
			editor,
			deps(fetcher),
		);
		expect(result.ok).toBe(true);
		expect(calls).toHaveLength(2);
		const retry = JSON.stringify(calls[1]);
		expect(retry).toContain("hook.videoPrompt");
		const page = await getCampaign(db, id);
		expect(page?.campaign.script?.hook.headline).toEqual([
			"Vågn op",
			"til gravens skatte",
		]);
		expect(page?.campaign.scriptModel).toBe("openai/test");
		expect(page?.problems).toEqual([]);
	});

	it("fails clearly without an OpenRouter key", async () => {
		await approveLodManifest();
		const id = await newCampaign();
		const result = await writeScript(db, bucket, { id, revision: 1 }, editor, {
			openrouterKey: "",
			falKey: "",
		});
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.code).toBe("upstream");
	});

	it("keeps the script editable: no approval, problems are notes", async () => {
		await approveLodManifest();
		const id = await newCampaign();
		const { fetcher } = openRouter(goodScript());
		await writeScript(db, bucket, { id, revision: 1 }, editor, deps(fetcher));

		const bad = {
			...goodScript(),
			hook: {
				...goodScript().hook,
				character: { source: "asset", assetId: "nope" },
			},
		};
		const saved = await saveScript(
			db,
			{ id, revision: 2, script: bad },
			editor,
		);
		expect(saved.ok && saved.value.problems.length).toBeGreaterThan(0);
		// Saved anyway, and editable again straight after.
		expect(
			(await saveScript(db, { id, revision: 3, script: goodScript() }, editor))
				.ok,
		).toBe(true);
		expect(
			(await saveScript(db, { id, revision: 4, script: goodScript() }, editor))
				.ok,
		).toBe(true);
		// A stale revision still loses to someone else's save.
		expect(
			(await saveScript(db, { id, revision: 4, script: goodScript() }, editor))
				.ok,
		).toBe(false);
	});

	it("keeps the script when the win or the requirements change", async () => {
		await approveLodManifest();
		const id = await newCampaign();
		const { fetcher } = openRouter(goodScript());
		await writeScript(db, bucket, { id, revision: 1 }, editor, deps(fetcher));
		const before = (await getCampaign(db, id))?.campaign.script;
		const win = { id, revision: 2, winAmount: 100, brief: "" };
		expect((await updateCampaign(db, win, editor)).ok).toBe(true);
		const brief = { ...win, revision: 3, brief: "Night, not day." };
		expect((await updateCampaign(db, brief, editor)).ok).toBe(true);
		const page = await getCampaign(db, id);
		expect(page?.campaign.script).toEqual(before);
		expect(page?.campaign.brief).toBe("Night, not day.");
	});
});

/** A fetch that answers the OpenRouter images endpoint with PNG bytes. */
function imageModel(fail = 0) {
	const calls: Record<string, unknown>[] = [];
	const fetcher = (async (url: string, init?: RequestInit) => {
		if (url.endsWith("/chat/completions")) {
			const takes = ["wide tomb", "low-angle portrait", "sarcophagus"].map(
				(idea) => ({
					idea,
					prompt: `Inside a torch-lit tomb, ${idea} take: the figure waits, wings folded.`,
				}),
			);
			return Response.json({
				model: "openai/test",
				choices: [{ message: { content: JSON.stringify({ stills: takes }) } }],
			});
		}
		if (!url.endsWith("/images/generations"))
			return new Response("unexpected", { status: 500 });
		calls.push(JSON.parse(String(init?.body)));
		if (calls.length <= fail)
			return Response.json({ error: { message: "busy" } }, { status: 503 });
		return Response.json({
			data: [{ b64_json: btoa(String.fromCharCode(137, 80, 78, 71)) }],
		});
	}) as typeof fetch;
	return { fetcher, calls };
}

async function scriptedCampaign() {
	await approveLodManifest();
	const id = await newCampaign();
	const { fetcher } = openRouter(goodScript());
	await writeScript(db, bucket, { id, revision: 1 }, editor, deps(fetcher));
	return id;
}

describe("character concepts", () => {
	it("makes three stills from the game asset once a script exists", async () => {
		await approveLodManifest();
		const images = imageModel();
		const unwritten = await newCampaign();
		expect(
			(await makeConcepts(db, bucket, unwritten, editor, deps(images.fetcher)))
				.ok,
		).toBe(false);
		expect(images.calls).toHaveLength(0);

		const id = await scriptedCampaign();
		expect(
			(await makeConcepts(db, bucket, id, editor, deps(images.fetcher))).ok,
		).toBe(true);
		expect(images.calls).toHaveLength(3);
		expect(new Set(images.calls.map((c) => c.prompt)).size).toBe(3);
		expect(images.calls[0].model).toBe("openai/gpt-image-2.5-sunburst");
		// The game asset goes as input_references; OpenRouter ignores `image`.
		expect(images.calls[0].image).toBeUndefined();
		expect(
			(images.calls[0].input_references as { image_url: { url: string } }[])[0]
				.image_url.url,
		).toMatch(/^data:image\/png;base64,/);
		expect(String(images.calls[0].prompt)).toContain("torch-lit tomb");
		expect(String(images.calls[0].prompt)).toContain(STILL_RULES);

		const stills = (await getCampaign(db, id))?.jobs ?? [];
		expect(stills).toHaveLength(3);
		expect(stills.every((j) => j.status === "done" && j.mediaUrl)).toBe(true);
		expect(stills.some((j) => j.selected)).toBe(false);

		expect(
			(await selectJob(db, { campaignId: id, jobId: stills[1].id })).ok,
		).toBe(true);
		expect(
			(await selectJob(db, { campaignId: id, jobId: stills[2].id })).ok,
		).toBe(true);
		const chosen = (await getCampaign(db, id))?.jobs.filter((j) => j.selected);
		expect(chosen?.map((j) => j.id)).toEqual([stills[2].id]);
		expect(
			(await selectJob(db, { campaignId: "other", jobId: stills[0].id })).ok,
		).toBe(false);
		expect(
			await db.prepare("SELECT COUNT(*) AS n FROM storage_orphans").first("n"),
		).toBe(0);
	});

	it("keeps the stills that worked when one request fails", async () => {
		const id = await scriptedCampaign();
		const images = imageModel(1);
		expect(
			(await makeConcepts(db, bucket, id, editor, deps(images.fetcher))).ok,
		).toBe(true);
		expect((await getCampaign(db, id))?.jobs).toHaveLength(2);
	});
});

describe("hook clips", () => {
	it("animates the chosen concept and copies the result into R2", async () => {
		const id = await scriptedCampaign();

		const submitted: { url: string; body: Record<string, unknown> }[] = [];
		let state = "IN_PROGRESS";
		const takes = ["as scripted", "low angle strike", "harder payoff"].map(
			(idea) => ({
				idea,
				prompt: `0-1s: Anubis grips his staff, ${idea}, camera pushes in. 1-3s: he slams it down, stone cracks, camera shakes. 3-5s: gold light bursts toward the lens.`,
			}),
		);
		const fal = (async (url: string, init?: RequestInit) => {
			if (url.endsWith("/chat/completions"))
				return Response.json({
					model: "openai/test",
					choices: [{ message: { content: JSON.stringify({ takes }) } }],
				});
			if (
				url.startsWith("https://queue.fal.run/bytedance/") &&
				init?.method === "POST"
			) {
				submitted.push({ url, body: JSON.parse(String(init.body)) });
				return Response.json({
					request_id: "r1",
					status_url: "https://queue.fal.run/fal-ai/x/requests/r1/status",
					response_url: "https://queue.fal.run/fal-ai/x/requests/r1",
				});
			}
			if (url.endsWith("/status")) return Response.json({ status: state });
			if (url.endsWith("/requests/r1"))
				return Response.json({
					video: { url: "https://v3.fal.media/files/clip.mp4" },
				});
			if (url === "https://v3.fal.media/files/clip.mp4")
				return new Response(new Uint8Array([0, 0, 0, 24]), {
					headers: { "content-type": "video/mp4" },
				});
			return new Response("unexpected", { status: 500 });
		}) as typeof fetch;

		expect((await startHookClip(db, bucket, id, editor, deps(fal))).ok).toBe(
			false,
		);
		expect(submitted).toHaveLength(0);

		// No concept picked yet.
		expect((await startHookClip(db, bucket, id, editor, deps(fal))).ok).toBe(
			false,
		);
		await makeConcepts(db, bucket, id, editor, deps(imageModel().fetcher));
		const concept = (await getCampaign(db, id))?.jobs[0];
		await selectJob(db, { campaignId: id, jobId: concept?.id ?? "" });

		expect((await startHookClip(db, bucket, id, editor, deps(fal))).ok).toBe(
			true,
		);
		expect(submitted).toHaveLength(3);
		expect(submitted[0].url).toBe(
			"https://queue.fal.run/bytedance/seedance-2.5/image-to-video",
		);
		expect(submitted.map((s) => s.body.prompt).sort()).toEqual(
			takes.map((t) => `${t.prompt} ${CLIP_RULES}`).sort(),
		);
		expect(submitted[0].body).toMatchObject({
			duration: "5",
			resolution: "1080p",
			generate_audio: false,
		});
		expect(String(submitted[0].body.image_url)).toBe(
			"data:image/png;base64,iVBORw==",
		);
		// One at a time.
		expect((await startHookClip(db, bucket, id, editor, deps(fal))).ok).toBe(
			false,
		);

		const clips = async () =>
			(await getCampaign(db, id))?.jobs.filter((j) => j.kind === "hook_clip") ??
			[];
		const clip = async () => (await clips())[0];
		await refreshJobs(db, bucket, id, editor, deps(fal));
		expect((await clip())?.status).toBe("running");

		state = "COMPLETED";
		await refreshJobs(db, bucket, id, editor, deps(fal));
		const job = await clip();
		expect(job?.status).toBe("done");
		// All three are ready; the first one finished is used until one is picked.
		expect((await clips()).map((j) => j.status)).toEqual([
			"done",
			"done",
			"done",
		]);
		expect((await clips()).filter((j) => j.selected)).toHaveLength(1);

		// The wide version: the chosen clip itself, put on fal's storage and
		// reframed to 16:9; the vertical picks stay as they are.
		const chosenClip = (await clips()).find((j) => j.selected);
		const uploads: { url: string; method?: string; body?: unknown }[] = [];
		const wideFetch = (async (url: string, init?: RequestInit) => {
			if (url.startsWith("https://rest.fal.ai/storage/upload/initiate")) {
				uploads.push({ url, body: JSON.parse(String(init?.body)) });
				return Response.json({
					upload_url: "https://upload.fal.media/put/abc",
					file_url: "https://v3.fal.media/files/source.mp4",
				});
			}
			if (url === "https://upload.fal.media/put/abc") {
				uploads.push({ url, method: init?.method });
				return new Response(null, { status: 200 });
			}
			if (url === `https://queue.fal.run/${REFRAME_MODEL}`) {
				submitted.push({ url, body: JSON.parse(String(init?.body)) });
				return Response.json({
					request_id: "r1",
					status_url: "https://queue.fal.run/fal-ai/x/requests/r1/status",
					response_url: "https://queue.fal.run/fal-ai/x/requests/r1",
				});
			}
			return fal(url, init);
		}) as typeof fetch;
		const before = submitted.length;
		// Only the YouTube (PGM) version makes a 16:9 take (owner, 2026-10-23).
		expect(
			await makeWideHook(db, bucket, id, editor, deps(wideFetch)),
		).toMatchObject({
			ok: false,
			message: "Add the YouTube (PGM) version first.",
		});
		expect(submitted).toHaveLength(before);
		expect(await addPgmVersion(db, id, editor)).toEqual({ ok: true });
		expect(
			(await makeWideHook(db, bucket, id, editor, deps(wideFetch))).ok,
		).toBe(true);
		expect(uploads.map((u) => u.method ?? "POST")).toEqual(["POST", "PUT"]);
		expect(uploads[0].body).toMatchObject({ content_type: "video/mp4" });
		expect(submitted.slice(before)).toHaveLength(1);
		expect(submitted[before].body).toMatchObject({
			video_url: "https://v3.fal.media/files/source.mp4",
			aspect_ratio: "16:9",
			source_position: WIDE_SOURCE,
		});
		expect(submitted[before].body.prompt).toBe(WIDE_REFRAME_RULES);
		expect(chosenClip?.selected).toBe(true);
		const all = (await getCampaign(db, id))?.jobs ?? [];
		expect(
			all.some((j) => j.kind === "character_image" && j.aspect === "wide"),
		).toBe(false);
		expect(
			all.find((j) => j.kind === "character_image" && j.aspect === "tall")
				?.selected,
		).toBe(true);
		// One request at a time.
		expect(
			(await makeWideHook(db, bucket, id, editor, deps(wideFetch))).ok,
		).toBe(false);
		await refreshJobs(db, bucket, id, editor, deps(fal));
		const wideClip = (await getCampaign(db, id))?.jobs.find(
			(j) => j.kind === "hook_clip" && j.aspect === "wide",
		);
		expect(wideClip?.status).toBe("done");
		expect(wideClip?.selected).toBe(true);
		expect((await clips()).filter((j) => j.selected)).toHaveLength(2);
		expect(job?.mediaUrl).toBe(`/media/campaign-jobs/${job?.id}`);
		expect(
			[...bucket.objects.keys()].some((k) => k.startsWith(`campaigns/${id}/`)),
		).toBe(true);
		expect(
			await db.prepare("SELECT COUNT(*) AS n FROM storage_orphans").first("n"),
		).toBe(0);
	});
});

describe("the YouTube (PGM) version", () => {
	it("is added to a campaign, shown beside OSMM and PSMM, and switched away from", async () => {
		const id = await newCampaign();
		let page = await getCampaign(db, id);
		expect(page?.campaign).toMatchObject({
			channel: "osmm",
			version: "osmm",
			pgm: false,
		});
		// PGM can't be shown before it is added.
		expect(
			await setCampaignChannel(db, { id, channel: "pgm" }, editor),
		).toMatchObject({ ok: false });
		expect(await addPgmVersion(db, id, editor)).toEqual({ ok: true });
		page = await getCampaign(db, id);
		// The channel stays OSMM; PGM is the version shown.
		expect(page?.campaign).toMatchObject({
			channel: "osmm",
			version: "pgm",
			pgm: true,
		});
		expect(
			await setCampaignChannel(db, { id, channel: "psmm" }, editor),
		).toEqual({ ok: true });
		page = await getCampaign(db, id);
		expect(page?.campaign).toMatchObject({
			channel: "psmm",
			version: "psmm",
			pgm: true,
		});
		expect(
			await setCampaignChannel(db, { id, channel: "pgm" }, editor),
		).toEqual({ ok: true });
		expect((await getCampaign(db, id))?.campaign).toMatchObject({
			channel: "psmm",
			version: "pgm",
		});
		// Adding it again keeps when it was first added.
		const at = await db
			.prepare("SELECT pgm_at FROM campaigns WHERE id = ?")
			.bind(id)
			.first<string>("pgm_at");
		await addPgmVersion(db, id, editor);
		expect(
			await db
				.prepare("SELECT pgm_at FROM campaigns WHERE id = ?")
				.bind(id)
				.first<string>("pgm_at"),
		).toBe(at);
	});

	it("reads as absent before migration 0046, and says the update is needed", async () => {
		db = createTestD1({ before: "0046" });
		await seed();
		const id = await newCampaign();
		expect((await getCampaign(db, id))?.campaign).toMatchObject({
			version: "osmm",
			pgm: false,
		});
		expect(
			await setCampaignChannel(db, { id, channel: "psmm" }, editor),
		).toEqual({ ok: true });
		expect(await addPgmVersion(db, id, editor)).toMatchObject({
			ok: false,
			code: "upstream",
		});
		expect((await listCampaigns(db))[0]).toMatchObject({ version: "psmm" });
	});
});

describe("packshots", () => {
	it("makes only the tall packshot without the YouTube (PGM) version", async () => {
		const id = await scriptedCampaign();
		await makeConcepts(db, bucket, id, editor, deps(imageModel().fetcher));
		const concept = (await getCampaign(db, id))?.jobs[0];
		await selectJob(db, { campaignId: id, jobId: concept?.id ?? "" });
		const images = imageModel();
		expect(
			(await makePackshots(db, bucket, id, editor, deps(images.fetcher))).ok,
		).toBe(true);
		expect(images.calls.map((c) => c.size)).toEqual(["1024x1536"]);
		// The wide one alone is the PGM version's.
		expect(
			await makePackshots(db, bucket, id, editor, deps(images.fetcher), true),
		).toMatchObject({ ok: false });
		// Added later, PGM makes just the wide one beside the tall pick.
		await addPgmVersion(db, id, editor);
		const wide = imageModel();
		expect(
			(await makePackshots(db, bucket, id, editor, deps(wide.fetcher), true))
				.ok,
		).toBe(true);
		expect(wide.calls.map((c) => c.size)).toEqual(["1536x1024"]);
		const packs = ((await getCampaign(db, id))?.jobs ?? []).filter(
			(j) => j.role === "packshot",
		);
		expect(packs.map((j) => [j.aspect, j.selected]).sort()).toEqual([
			["tall", true],
			["wide", true],
		]);
	});

	it("makes a tall and a wide packshot from the chosen concept with the YouTube (PGM) version", async () => {
		const id = await scriptedCampaign();
		await addPgmVersion(db, id, editor);
		expect(
			(await makePackshots(db, bucket, id, editor, deps(imageModel().fetcher)))
				.ok,
		).toBe(false);
		await makeConcepts(db, bucket, id, editor, deps(imageModel().fetcher));
		const concept = (await getCampaign(db, id))?.jobs[0];
		await selectJob(db, { campaignId: id, jobId: concept?.id ?? "" });
		const images = imageModel();
		expect(
			(await makePackshots(db, bucket, id, editor, deps(images.fetcher))).ok,
		).toBe(true);
		expect(images.calls.map((c) => c.size).sort()).toEqual([
			"1024x1536",
			"1536x1024",
		]);
		// Each gets the opening frame and the game's own artwork of the
		// character, which decides how it looks (a still of a still drifts:
		// Big Bass Splash, 2026-10-15).
		const wide = images.calls.find((c) => c.size === "1536x1024");
		expect(String(wide?.prompt)).toContain(PACKSHOT_RULES.wide);
		expect(String(wide?.prompt)).toContain(PACKSHOT_IDENTITY);
		expect(String(wide?.prompt)).not.toContain(String(concept?.prompt));
		for (const call of images.calls)
			expect(call.input_references).toHaveLength(2);
		const jobs = (await getCampaign(db, id))?.jobs ?? [];
		const packs = jobs.filter((j) => j.role === "packshot");
		expect(packs.map((j) => [j.aspect, j.selected]).sort()).toEqual([
			["tall", true],
			["wide", true],
		]);
		// The hook pick is untouched; the packshots know what they came from.
		expect(jobs.find((j) => j.id === concept?.id)?.selected).toBe(true);
		expect(packs.every((p) => p.parentJobId === concept?.id)).toBe(true);
		// A second round becomes the pick; the first stays to go back to.
		await makePackshots(db, bucket, id, editor, deps(imageModel().fetcher));
		const again = (await getCampaign(db, id))?.jobs ?? [];
		expect(again.filter((j) => j.role === "packshot")).toHaveLength(4);
		expect(
			again.filter((j) => j.role === "packshot" && j.selected),
		).toHaveLength(2);
	});
});

describe("changing a still", () => {
	it("edits the still with the picked game assets and picks the result", async () => {
		const id = await scriptedCampaign();
		await makeConcepts(db, bucket, id, editor, deps(imageModel().fetcher));
		const concept = (await getCampaign(db, id))?.jobs[0];
		await selectJob(db, { campaignId: id, jobId: concept?.id ?? "" });
		const assetIds = proposal.assets
			.filter((a) => a.role === "symbol")
			.slice(0, 2)
			.map((a) => a.assetId);
		for (const assetId of assetIds)
			await bucket.put(`k/${assetId}`, new Uint8Array([1, 2, 3, 4]));
		const images = imageModel();
		const edited = await editStill(
			db,
			bucket,
			{
				campaignId: id,
				jobId: concept?.id ?? "",
				request: "night instead of day",
				assetIds,
			},
			editor,
			deps(images.fetcher),
		);
		expect(edited).toEqual({ ok: true });
		const call = images.calls[0] as {
			prompt: string;
			size: string;
			image?: string;
			input_references?: { image_url: { url: string } }[];
		};
		expect(call.prompt).toContain("night instead of day");
		expect(call.size).toBe("1024x1536");
		// The still first, then the two assets, then the character's artwork,
		// so a change keeps the character as the game draws it.
		expect(call.input_references).toHaveLength(4);
		expect(call.prompt).toContain(
			"The last attached image is the game's own artwork of the character",
		);
		expect(call.image).toBeUndefined();
		const jobs = (await getCampaign(db, id))?.jobs ?? [];
		const changed = jobs.find((j) => j.request === "night instead of day");
		expect(changed?.parentJobId).toBe(concept?.id);
		expect(changed?.selected).toBe(true);
		expect(jobs.find((j) => j.id === concept?.id)?.selected).toBe(false);
		expect(changed?.role).toBe("hook");
	});

	it("needs a request and a real still", async () => {
		const id = await scriptedCampaign();
		await makeConcepts(db, bucket, id, editor, deps(imageModel().fetcher));
		const concept = (await getCampaign(db, id))?.jobs[0];
		const input = { campaignId: id, jobId: concept?.id ?? "", assetIds: [] };
		expect(
			(
				await editStill(
					db,
					bucket,
					{ ...input, request: " " },
					editor,
					deps(imageModel().fetcher),
				)
			).ok,
		).toBe(false);
		expect(
			(
				await editStill(
					db,
					bucket,
					{ ...input, jobId: "nope", request: "brighter" },
					editor,
					deps(imageModel().fetcher),
				)
			).ok,
		).toBe(false);
	});
});

describe("hook clip takes", () => {
	it("falls back to the script's prompt when the takes can't be written", async () => {
		const id = await scriptedCampaign();
		await makeConcepts(db, bucket, id, editor, deps(imageModel().fetcher));
		const concept = (await getCampaign(db, id))?.jobs[0];
		await selectJob(db, { campaignId: id, jobId: concept?.id ?? "" });
		const prompts: unknown[] = [];
		let n = 0;
		const fetcher = (async (url: string, init?: RequestInit) => {
			if (url.endsWith("/chat/completions"))
				return new Response("down", { status: 503 });
			prompts.push(JSON.parse(String(init?.body)).prompt);
			n++;
			return Response.json({
				request_id: `r${n}`,
				status_url: `https://queue.fal.run/fal-ai/x/requests/r${n}/status`,
				response_url: `https://queue.fal.run/fal-ai/x/requests/r${n}`,
			});
		}) as typeof fetch;
		expect(
			(await startHookClip(db, bucket, id, editor, deps(fetcher))).ok,
		).toBe(true);
		expect(prompts).toEqual(
			Array(3).fill(`${goodScript().hook.videoPrompt} ${CLIP_RULES}`),
		);
	});
});

describe("market rules", () => {
	it("reach the script, the still prompts and every image prompt", async () => {
		await db
			.prepare(
				`INSERT INTO market_rules (market_id, rules, notes, created_at, updated_at, updated_by)
				VALUES (?, '["modest_clothing","no_win_promises"]', '', ?, ?, ?)`,
			)
			.bind(marketId, now, now, editor)
			.run();
		await approveLodManifest();
		const id = await newCampaign();
		const script = openRouter(goodScript());
		await writeScript(
			db,
			bucket,
			{ id, revision: 1 },
			editor,
			deps(script.fetcher),
		);
		expect(JSON.stringify(script.calls[0])).toContain(
			"Never promise or guarantee winning",
		);
		const images = imageModel();
		await makeConcepts(db, bucket, id, editor, deps(images.fetcher));
		expect(images.calls.length).toBeGreaterThan(0);
		for (const call of images.calls)
			expect(String(call.prompt)).toMatch(/fully dressed/);
	});
});

describe("campaign models", () => {
	it("generates with the campaign's own models, in each model's shape", async () => {
		const id = await scriptedCampaign();
		expect((await getCampaign(db, id))?.campaign.aiModels).toMatchObject({
			image: "openai/gpt-image-2.5-sunburst",
			own: { image: null, video: null },
		});
		expect(
			(
				await setCampaignModels(
					db,
					{
						id,
						image: "black-forest-labs/flux-3-image",
						video: "fal-ai/kling-video/v3/pro/image-to-video",
					},
					editor,
				)
			).ok,
		).toBe(true);

		const images = imageModel();
		await makeConcepts(db, bucket, id, editor, deps(images.fetcher));
		expect(images.calls[0]).toMatchObject({
			model: "black-forest-labs/flux-3-image",
			aspect_ratio: "2:3",
			resolution: "2K",
		});
		expect(images.calls[0].size).toBeUndefined();
		expect(images.calls[0].image).toBeUndefined();
		expect(images.calls[0].input_references).toHaveLength(1);
		const concept = (await getCampaign(db, id))?.jobs[0];
		expect(concept?.model).toBe("black-forest-labs/flux-3-image");
		await selectJob(db, { campaignId: id, jobId: concept?.id ?? "" });

		const submitted: { url: string; body: Record<string, unknown> }[] = [];
		const fetcher = (async (url: string, init?: RequestInit) => {
			if (url.endsWith("/chat/completions"))
				return new Response("down", { status: 503 });
			submitted.push({ url, body: JSON.parse(String(init?.body)) });
			return Response.json({
				request_id: `r${submitted.length}`,
				status_url: `https://queue.fal.run/fal-ai/x/requests/r${submitted.length}/status`,
				response_url: `https://queue.fal.run/fal-ai/x/requests/r${submitted.length}`,
			});
		}) as typeof fetch;
		expect(
			(await startHookClip(db, bucket, id, editor, deps(fetcher))).ok,
		).toBe(true);
		expect(submitted[0].url).toBe(
			"https://queue.fal.run/fal-ai/kling-video/v3/pro/image-to-video",
		);
		expect(submitted[0].body).toMatchObject({
			duration: "5",
			generate_audio: false,
		});
		expect(String(submitted[0].body.start_image_url)).toMatch(
			/^data:image\/png/,
		);
		expect(submitted[0].body.image_url).toBeUndefined();

		// Back to the defaults; an unknown campaign changes nothing.
		await setCampaignModels(db, { id, image: null, video: null }, editor);
		expect((await getCampaign(db, id))?.campaign.aiModels.own).toEqual({
			image: null,
			video: null,
		});
		expect(
			(
				await setCampaignModels(
					db,
					{ id: "nope", image: null, video: null },
					editor,
				)
			).ok,
		).toBe(false);
	});
});

describe("on-screen win limits", () => {
	it("keeps campaign wins inside the market's rule", async () => {
		const saved = await saveWinLimit(
			db,
			{
				marketId,
				channel: "osmm",
				showsWin: true,
				min: null,
				max: 100,
				revision: null,
			},
			editor,
		);
		expect(saved.ok).toBe(true);
		const input = {
			gameId,
			brandId,
			marketId,
			channel: "osmm" as const,
			brief: "",
		};
		const tooBig = await createCampaign(
			db,
			{ ...input, winAmount: 1000 },
			editor,
		);
		expect(tooBig.ok).toBe(false);
		if (!tooBig.ok) expect(tooBig.message).toContain("at most 100");
		const fits = await createCampaign(db, { ...input, winAmount: 100 }, editor);
		expect(fits.ok).toBe(true);
		if (!fits.ok) return;
		// Changing it later is the person's call: a warning, never a refusal
		// (owner, 2026-10-28).
		expect(
			(
				await updateCampaign(
					db,
					{ id: fits.value.id, revision: 1, winAmount: 500 },
					editor,
				)
			).ok,
		).toBe(true);
		const page = await getCampaign(db, fits.value.id);
		expect(page?.campaign.winRule).toEqual({
			showsWin: true,
			min: null,
			max: 100,
		});
	});

	it("needs the current revision to change a rule", async () => {
		const rule = {
			marketId,
			channel: "psmm" as const,
			showsWin: false,
			min: null,
			max: null,
		};
		expect(
			(await saveWinLimit(db, { ...rule, revision: null }, editor)).ok,
		).toBe(true);
		expect(
			(await saveWinLimit(db, { ...rule, revision: null }, editor)).ok,
		).toBe(false);
		expect((await saveWinLimit(db, { ...rule, revision: 1 }, editor)).ok).toBe(
			true,
		);
		expect((await saveWinLimit(db, { ...rule, revision: 1 }, editor)).ok).toBe(
			false,
		);
	});

	it("accepts any amount where no win is shown", async () => {
		await saveWinLimit(
			db,
			{
				marketId,
				channel: "psmm",
				showsWin: false,
				min: null,
				max: null,
				revision: null,
			},
			editor,
		);
		const created = await createCampaign(
			db,
			{
				gameId,
				brandId,
				marketId,
				channel: "psmm",
				winAmount: 1000,
				brief: "",
			},
			editor,
		);
		expect(created.ok).toBe(true);
	});
});

describe("the person's character", () => {
	const horus =
		proposal.assets.find((a) => a.subject === "horus")?.assetId ?? "";

	it("offers the game's hook characters and stores a valid pick", async () => {
		await approveLodManifest();
		const choices = await heroChoices(db, gameId);
		expect(choices.map((c) => c.assetId)).toContain(horus);
		expect(choices.every((c) => c.previewUrl.startsWith("/media/"))).toBe(true);
		const bad = await createCampaign(
			db,
			{
				gameId,
				brandId,
				marketId,
				channel: "osmm",
				winAmount: 1000,
				brief: "",
				heroAssetId: "nope",
			},
			editor,
		);
		expect(bad.ok).toBe(false);
		const good = await createCampaign(
			db,
			{
				gameId,
				brandId,
				marketId,
				channel: "osmm",
				winAmount: 1000,
				brief: "",
				heroAssetId: horus,
			},
			editor,
		);
		if (!good.ok) throw new Error(good.message);
		expect((await getCampaign(db, good.value.id))?.campaign.heroAssetId).toBe(
			horus,
		);
	});

	it("the script is built around the pick, even if the model chose another", async () => {
		await approveLodManifest();
		const created = await createCampaign(
			db,
			{
				gameId,
				brandId,
				marketId,
				channel: "osmm",
				winAmount: 1000,
				brief: "",
				heroAssetId: horus,
			},
			editor,
		);
		if (!created.ok) throw new Error(created.message);
		// The model insists on Anubis both times.
		const { fetcher, calls } = openRouter(goodScript(), goodScript());
		const written = await writeScript(
			db,
			bucket,
			{ id: created.value.id, revision: 1 },
			editor,
			deps(fetcher),
		);
		expect(written.ok).toBe(true);
		expect(JSON.stringify(calls[0])).toContain("Picked by the person");
		// The second request carries the problem with the first.
		expect(JSON.stringify(calls[1])).toContain("the person picked the hero");
		const page = await getCampaign(db, created.value.id);
		expect(page?.campaign.script?.hook.character).toEqual({
			source: "asset",
			assetId: horus,
		});
	});

	it("changing the character rewrites the script around it", async () => {
		const id = await scriptedCampaign();
		const page = await getCampaign(db, id);
		const withHorus = {
			...goodScript(),
			hook: {
				...goodScript().hook,
				character: { source: "asset" as const, assetId: horus },
			},
		};
		const { fetcher } = openRouter(withHorus);
		const changed = await setHero(
			db,
			bucket,
			{
				id,
				revision: page?.campaign.revision ?? 0,
				heroAssetId: horus,
				rewrite: true,
			},
			editor,
			deps(fetcher),
		);
		expect(changed.ok).toBe(true);
		const after = await getCampaign(db, id);
		expect(after?.campaign.heroAssetId).toBe(horus);
		expect(after?.campaign.script?.hook.character).toEqual({
			source: "asset",
			assetId: horus,
		});
	});
});

describe("still versions of a character", () => {
	const anubisAsset = proposal.assets.find((a) => a.subject === "anubis");

	async function anubisAsGifWithPng() {
		await approveLodManifest();
		// Anubis is only a GIF; a second version of him is a PNG.
		await db.batch([
			db
				.prepare("UPDATE assets SET mime_type = 'image/gif' WHERE id = ?")
				.bind(anubis),
			db
				.prepare(
					`INSERT INTO assets (id, game_id, category, display_label, object_key, original_filename,
						mime_type, byte_size, inline_preview, created_at, updated_at, updated_by)
					VALUES ('anubis-png', ?, 'assets', 'Anubis', 'k/anubis-png', 'anubis.png', 'image/png', 4, 1, ?, ?, ?)`,
				)
				.bind(gameId, now, now, editor),
		]);
		await bucket.put("k/anubis-png", new Uint8Array([137, 80, 78, 71]));
		const manifest = (await import("./campaigns.server")).approvedManifest;
		const body = (await manifest(db, gameId))?.body;
		if (!body || !anubisAsset) throw new Error("no manifest");
		return {
			...body,
			assets: [
				...body.assets,
				{
					...body.assets.find((a) => a.assetId === anubis),
					assetId: "anubis-png",
				},
			],
		} as typeof body;
	}

	it("uses another still version of the same subject when one is a GIF", async () => {
		const manifest = await anubisAsGifWithPng();
		const ref = await referenceFor(db, bucket, manifest, anubis, gameId);
		expect(ref?.assetId).toBe("anubis-png");
		expect(ref?.url).toMatch(/^data:image\/png;base64,/);
	});

	it("offers still images only, one per character", async () => {
		await anubisAsGifWithPng();
		const choices = await heroChoices(db, gameId);
		expect(choices.map((c) => c.assetId)).not.toContain(anubis);
		const subjects = choices.map((c) => c.subject);
		expect(new Set(subjects).size).toBe(subjects.length);
	});
});

/** A PNG header of the given size: enough for the size checks. */
function pngOf(width: number, height: number) {
	const bytes = new Uint8Array(33);
	bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
	bytes.set([0x49, 0x48, 0x44, 0x52], 12);
	const view = new DataView(bytes.buffer);
	view.setUint32(16, width);
	view.setUint32(20, height);
	bytes.set([8, 6, 0, 0, 0], 24);
	return bytes;
}

describe("the person's own art (owner, 2026-10-15)", () => {
	const input = () => ({
		gameId,
		brandId,
		marketId,
		channel: "osmm" as const,
		winAmount: 1000,
		brief: "",
		startsWith: "video" as const,
	});
	const art = (bytes: Uint8Array) => ({ filename: "art.png", bytes });
	const rows = async () => ({
		campaigns: (
			await db.prepare("SELECT id FROM campaigns").all<{ id: string }>()
		).results,
		stills: (
			await db
				.prepare(
					"SELECT campaign_id, model, selected, kind, role, aspect FROM campaign_jobs",
				)
				.all()
		).results,
		images: (
			await db
				.prepare(
					"SELECT campaign_id, model, selected, shape, width, height FROM campaign_images",
				)
				.all()
		).results,
	});

	it("is the picked opening still and the picked static art, used as it is when 2:3", async () => {
		const noFetch = (async () => {
			throw new Error("no network expected");
		}) as typeof fetch;
		const result = await createWithOwnArt(
			db,
			bucket,
			input(),
			art(pngOf(1024, 1536)),
			editor,
			deps(noFetch),
		);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		const { stills, images } = await rows();
		expect(stills).toEqual([
			{
				campaign_id: result.value.id,
				model: "upload",
				selected: 1,
				kind: "character_image",
				role: "hook",
				aspect: "tall",
			},
		]);
		expect(images).toEqual([
			{
				campaign_id: result.value.id,
				model: "upload",
				selected: 1,
				shape: "tall",
				width: 1024,
				height: 1536,
			},
		]);
	});

	it("refuses a file that isn't an image, before any campaign is made", async () => {
		const result = await createWithOwnArt(
			db,
			bucket,
			input(),
			{ filename: "banner.psd", bytes: new Uint8Array([56, 66, 80, 83]) },
			editor,
			deps(fetch),
		);
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.message).toContain("PNG, JPEG or WebP");
		expect((await rows()).campaigns).toEqual([]);
	});

	it("extends art that isn't 2:3 with Bria Expand, keeping it centred", async () => {
		const calls: { url: string; body?: unknown }[] = [];
		const fetcher = (async (url: string, init?: RequestInit) => {
			calls.push({
				url,
				body:
					typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
			});
			if (url.startsWith("https://rest.fal.ai/storage/upload/initiate"))
				return Response.json({
					upload_url: "https://upload.fal.media/put",
					file_url: "https://v3.fal.media/files/art.png",
				});
			if (url === "https://upload.fal.media/put") return new Response("");
			if (url.endsWith("/fal-ai/bria/expand"))
				return Response.json({
					image: { url: "https://v3.fal.media/files/out.png" },
				});
			if (url === "https://v3.fal.media/files/out.png")
				return new Response(pngOf(1024, 1536), {
					headers: { "content-type": "image/png" },
				});
			throw new Error(`unexpected ${url}`);
		}) as typeof fetch;
		const result = await createWithOwnArt(
			db,
			bucket,
			input(),
			art(pngOf(2000, 2000)),
			editor,
			deps(fetcher),
		);
		expect(result.ok).toBe(true);
		const expand = calls.find((c) => c.url.endsWith("/fal-ai/bria/expand"));
		expect(expand?.body).toMatchObject({
			image_url: "https://v3.fal.media/files/art.png",
			canvas_size: [1024, 1536],
			original_image_size: [1024, 1024],
			original_image_location: [0, 256],
		});
		expect((await rows()).images).toHaveLength(1);
	});

	it("is shown to the script model, which writes the hook from it", async () => {
		await approveLodManifest();
		const created = await createWithOwnArt(
			db,
			bucket,
			input(),
			art(pngOf(1024, 1536)),
			editor,
			deps(fetch),
		);
		if (!created.ok) throw new Error(created.message);
		const { fetcher, calls } = openRouter(goodScript());
		const result = await writeScript(
			db,
			bucket,
			{ id: created.value.id, revision: 1 },
			editor,
			deps(fetcher),
		);
		expect(result.ok).toBe(true);
		const sent = JSON.stringify(calls[0]);
		expect(sent).toContain("The designer's own art, the opening still");
		expect(sent).toContain("openingStill");
		expect(sent).toContain("data:image/png;base64,");
	});
});

describe("campaign progress on the list", () => {
	it("is worked out from picks, takes and render batches", async () => {
		const id = await newCampaign();
		const step = async () =>
			(await listCampaigns(db)).find((c) => c.id === id)?.progress;
		expect((await step())?.label).toBe("Write the script");

		const job = (jobId: string, kind: string, status = "done", selected = 1) =>
			db
				.prepare(
					`INSERT INTO campaign_jobs (id, campaign_id, kind, model, status, object_key, selected,
						created_at, updated_at, updated_by) VALUES (?, ?, ?, 'm', ?, ?, ?, ?, ?, ?)`,
				)
				.bind(
					jobId,
					id,
					kind,
					status,
					`k/${jobId}`,
					selected,
					now,
					now,
					editor,
				);
		const slot = (slotId: string, pickedAt: string | null) =>
			db
				.prepare(
					`INSERT INTO campaign_slots (id, campaign_id, model, motion_file_id, source_start, source_end,
						status, object_key, selected, picked_at, created_at, updated_at, updated_by)
					VALUES (?, ?, 'm', ?, 0, 4, 'done', ?, 1, ?, ?, ?, ?)`,
				)
				.bind(slotId, id, desktop, `k/${slotId}`, pickedAt, now, now, editor);
		const render = (
			renderId: string,
			batch: string,
			status: string,
			at: string,
		) =>
			db
				.prepare(
					`INSERT INTO campaign_renders (id, campaign_id, batch_id, format_id, status, spec, object_key,
						created_at, updated_at, updated_by) VALUES (?, ?, ?, 'square', ?, '{}', ?, ?, ?, ?)`,
				)
				.bind(
					renderId,
					id,
					batch,
					status,
					status === "done" ? `k/${renderId}` : null,
					at,
					at,
					editor,
				);
		await db.batch([
			db.prepare("UPDATE campaigns SET script = '{}' WHERE id = ?").bind(id),
			job("still", "character_image"),
			job("clip", "hook_clip"),
			// Picked automatically: doesn't count.
			slot("auto", null),
			render("r1", "b1", "done", "2026-10-15T10:00:00.000Z"),
			render("r2", "b2", "failed", "2026-10-15T11:00:00.000Z"),
		]);
		let p = await step();
		expect(p?.label).toBe("Pick a slot take");
		expect(p?.flags).toEqual([{ kind: "failed", label: "1 video failed" }]);

		await db
			.prepare("UPDATE campaign_slots SET picked_at = ? WHERE id = 'auto'")
			.bind(now)
			.run();
		p = await step();
		expect(p?.label).toBe("Videos ready");
		expect(p?.next).toBeNull();
	});
});

describe("the 10-minute limit (owner, 2026-10-15)", () => {
	it("cancels clips unanswered after 10 minutes, checked by the cron trigger", async () => {
		const id = await newCampaign();
		const ago = (minutes: number) =>
			new Date(Date.now() - minutes * 60_000).toISOString();
		const job = (jobId: string, createdAt: string) =>
			db
				.prepare(
					`INSERT INTO campaign_jobs (id, campaign_id, kind, model, status, status_url, response_url,
						created_at, updated_at, updated_by) VALUES (?, ?, 'hook_clip', 'm', 'running', ?, ?, ?, ?, ?)`,
				)
				.bind(
					jobId,
					id,
					`https://queue.fal.run/m/requests/${jobId}/status`,
					`https://queue.fal.run/m/requests/${jobId}`,
					createdAt,
					createdAt,
					editor,
				);
		await db.batch([job("late", ago(11)), job("fresh", ago(2))]);
		const cancelled: string[] = [];
		const fetcher = (async (url: string, init?: RequestInit) => {
			if (init?.method === "PUT") {
				cancelled.push(url);
				return Response.json({ status: "CANCELLATION_REQUESTED" });
			}
			return Response.json({ status: "IN_PROGRESS" });
		}) as typeof fetch;

		const outcomes = await checkGenerations(db, bucket, deps(fetcher));
		expect(outcomes).toEqual([{ id, ok: true }]);
		expect(cancelled).toEqual(["https://queue.fal.run/m/requests/late/cancel"]);
		const rows = await db
			.prepare("SELECT id, status, error FROM campaign_jobs ORDER BY id")
			.all<{ id: string; status: string; error: string | null }>();
		expect(rows.results.map((r) => [r.id, r.status])).toEqual([
			["fresh", "running"],
			["late", "failed"],
		]);
		expect(rows.results[1].error).toContain("10 minutes");
	});
});

describe("OSMM or PSMM later (owner, 2026-10-22)", () => {
	it("creates a campaign without a channel and lets anyone choose it later", async () => {
		const created = await createCampaign(
			db,
			{ gameId, brandId, marketId, brief: "", startsWith: "static" },
			editor,
		);
		if (!created.ok) throw new Error(created.message);
		const id = created.value.id;
		const listed = async () =>
			(await listCampaigns(db)).find((c) => c.id === id);
		expect(await listed()).toMatchObject({
			channel: "osmm",
			channelChosen: false,
			kind: "static",
		});
		expect(
			(await setCampaignChannel(db, { id, channel: "psmm" }, editor)).ok,
		).toBe(true);
		expect(await listed()).toMatchObject({
			channel: "psmm",
			channelChosen: true,
		});
		expect((await getCampaign(db, id))?.campaign).toMatchObject({
			channelChosen: true,
			kind: "static",
		});
		expect(
			(await setCampaignChannel(db, { id: "nope", channel: "osmm" }, editor))
				.ok,
		).toBe(false);
	});

	it("keeps existing campaigns' channel as chosen", async () => {
		const id = await newCampaign();
		expect((await listCampaigns(db)).find((c) => c.id === id)).toMatchObject({
			channel: "osmm",
			channelChosen: true,
			kind: "motion",
		});
	});
});

describe("brand logos on the Campaigns list (owner, 2026-10-23)", () => {
	it("gives each campaign its brand's inline logos, or none", async () => {
		const id = await newCampaign();
		const listed = async () =>
			(await listCampaigns(db)).find((c) => c.id === id)?.brand.logo;
		expect(await listed()).toEqual({ light: null, dark: null });
		const at = new Date().toISOString();
		await db
			.prepare(
				`INSERT INTO brand_files (id, brand_id, kind, display_label, object_key, original_filename, mime_type,
					byte_size, inline_preview, created_at, updated_at, updated_by)
				VALUES ('logo-dark', ?1, 'logo_dark', 'Logo', 'brands/b/logo-dark.svg', 'Logo.svg', 'image/svg+xml', 10, 1, ?2, ?2, ?3),
					('logo-psd', ?1, 'logo_light', 'Logo', 'brands/b/logo.psd', 'Logo.psd', 'image/vnd.adobe.photoshop', 10, 0, ?2, ?2, ?3)`,
			)
			.bind(brandId, at, editor)
			.run();
		// Files the browser can't show inline are left out.
		expect(await listed()).toEqual({
			light: null,
			dark: "/media/brand/logo-dark?variant=inline&v=1",
		});
	});
});
