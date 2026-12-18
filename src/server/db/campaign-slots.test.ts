import sharp from "sharp";
import { beforeEach, describe, expect, it } from "vitest";
import type { CampaignScript } from "#/features/campaigns/script";
import { EDIT_MODELS, SLOT_MODELS } from "#/features/campaigns/slot-models";
import proposal from "../../../manifests/legacy-of-dead.json";
import { createTestBucket, createTestD1 } from "../../../test/d1";
import { tinyMp4 } from "../../../test/mp4";
import { pngHeader } from "../storage/png";
import {
	CUTOUT_MODEL,
	CUTOUT_STUCK_MS,
	cutoutHost,
	dismissSlot,
	editSlot,
	listSlots,
	pickedSlot,
	recipeOf,
	refreshSlots,
	selectSlot,
	sourceMoment,
	startSlots,
	TAKE_STUCK_MS,
	winWordsOf,
} from "./campaign-slots.server";
import { createCampaign } from "./campaigns.server";
import { createBrand, createMarket } from "./catalog.server";
import { approveManifest, importProposal } from "./manifests.server";
import { saveSlotRecipe } from "./slot-recipes.server";
import { saveWinLimit } from "./win-limits.server";

const editor = "admin@example.com";
const now = "2026-10-15T00:00:00.000Z";
const gameId = "g-lod";
const desktop = proposal.motion[0].motionFileId;
const anubis =
	proposal.assets.find((a) => a.subject === "anubis")?.assetId ?? "";
const horus = proposal.assets.find((a) => a.subject === "horus")?.assetId ?? "";
let db: D1Database;
let bucket: ReturnType<typeof createTestBucket>;
let marketId: string;
let brandId: string;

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
	for (const id of [anubis, horus])
		await bucket.put(`k/${id}`, new Uint8Array([137, 80, 78, 71]));
	await bucket.put(`m/${desktop}`, new Uint8Array([0, 0, 0, 8]));
	const brand = await createBrand(db, { name: "Betinia" }, editor);
	const market = await createMarket(
		db,
		{ code: "dk", name: "Denmark" },
		editor,
	);
	if (!brand.ok || !market.ok) throw new Error("seed failed");
	brandId = brand.value.id;
	marketId = market.value.id;
	await db
		.prepare(
			`INSERT INTO market_locales (market_id, language, currency, amount_pattern, thousands_separator,
				decimal_separator, updated_at, updated_by)
			VALUES (?, 'da', 'DKK', '{amount}kr', '.', ',', ?, ?)`,
		)
		.bind(marketId, now, editor)
		.run();
	const draft = await importProposal(db, gameId, editor);
	if (!draft.ok) throw new Error(draft.message);
	await approveManifest(db, { id: draft.value.id, revision: 1 }, editor);
});

const script = (start = 3.9, end = 8.6): CampaignScript => ({
	schema: 1,
	language: "da",
	concept: "Anubis wakes in the tomb and opens the way to the altar win.",
	hook: {
		inspiration: "A torch-lit tomb; dread then awe.",
		character: { source: "asset", assetId: anubis },
		action: "Anubis raises his staff.",
		videoPrompt: "0-1s: he turns. 1-3s: he slams the staff. 3-5s: light.",
		seconds: 3,
		headline: ["Vågn op", "til gravens skatte"],
	},
	gameplay: { motionFileId: desktop, start, end, reason: "The win." },
	packshot: { headline: ["Spil", "Legacy of Dead"] },
});

async function approvedCampaign(
	channel: "osmm" | "psmm",
	moment: [number, number] = [3.9, 8.6],
	winAmount = 100,
) {
	const created = await createCampaign(
		db,
		{ gameId, brandId, marketId, channel, winAmount, brief: "" },
		editor,
	);
	if (!created.ok) throw new Error(created.message);
	const id = created.value.id;
	// As if the script model wrote it.
	await db
		.prepare(
			`UPDATE campaigns SET script = ?, manifest_id = (SELECT id FROM game_manifests
				WHERE game_id = ? AND status = 'approved') WHERE id = ?`,
		)
		.bind(JSON.stringify(script(...moment)), gameId, id)
		.run();
	return id;
}

/** fal.ai: storage uploads, the trim, queue submits, status and results. */
function falFake(opts: { refuse?: string; refuseTimes?: number } = {}) {
	let refused = 0;
	const submits: { model: string; body: Record<string, unknown> }[] = [];
	const modelOf = new Map<string, string>();
	const trims: [number, number][] = [];
	const video = tinyMp4(1920, 1080, 4.2);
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
		if (url === "https://fal.run/fal-ai/workflow-utilities/trim-video") {
			const body = JSON.parse(String(init?.body));
			trims.push([body.start_time, body.end_time]);
			return Response.json({
				video: {
					url: `https://v3.fal.media/files/trimmed-${trims.length}.mp4`,
				},
			});
		}
		if (url.startsWith("https://queue.fal.run/") && init?.method === "POST") {
			const model = url.slice("https://queue.fal.run/".length);
			submits.push({ model, body: JSON.parse(String(init.body)) });
			if (
				model === opts.refuse &&
				(opts.refuseTimes === undefined || refused < opts.refuseTimes)
			) {
				refused++;
				return Response.json({ detail: "no" }, { status: 422 });
			}
			const i = submits.length;
			modelOf.set(`r${i}`, model);
			return Response.json({
				request_id: `r${i}`,
				status_url: `https://queue.fal.run/x/requests/r${i}/status`,
				response_url: `https://queue.fal.run/x/requests/r${i}`,
			});
		}
		if (url.endsWith("/status")) return Response.json({ status: "COMPLETED" });
		if (url.startsWith("https://queue.fal.run/x/requests/")) {
			const cut = modelOf.get(url.split("/").pop() ?? "") === CUTOUT_MODEL;
			return Response.json({
				video: {
					// Bria answers from its own storage, as in fal's example.
					url: cut
						? "https://bria-outputs.s3.us-east-1.amazonaws.com/cut.webm"
						: "https://v3.fal.media/files/out.mp4",
				},
			});
		}
		if (url === "https://v3.fal.media/files/out.mp4")
			return new Response(video, { headers: { "content-type": "video/mp4" } });
		if (url === "https://bria-outputs.s3.us-east-1.amazonaws.com/cut.webm")
			return new Response(new Uint8Array([26, 69, 223, 163]), {
				headers: { "content-type": "video/webm" },
			});
		return new Response("unexpected", { status: 500 });
	}) as typeof fetch;
	return { fetcher, submits, trims };
}
const deps = (fetcher: typeof fetch) => ({
	openrouterKey: "",
	falKey: "fal-key",
	fetcher,
});

describe("slot production", () => {
	it("runs every slot model on the trimmed moment with the market's amount", async () => {
		await saveWinLimit(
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
		const id = await approvedCampaign("osmm");
		const { fetcher, submits } = falFake();
		const started = await startSlots(db, bucket, id, editor, deps(fetcher));
		// The models' takes, and the flat recording (the video has a crop).
		expect(started.ok && started.value.started).toBe(SLOT_MODELS.length + 1);
		expect(submits.map((s) => s.model)).toEqual(SLOT_MODELS.map((m) => m.id));
		for (const s of submits) {
			expect(JSON.stringify(s.body)).toContain("trimmed-");
			expect(String(s.body.prompt)).toContain('"100 KR"');
		}
		// A second call (another tab) starts nothing new.
		const again = await startSlots(db, bucket, id, editor, deps(fetcher));
		expect(again.ok && again.value.started).toBe(0);
	});

	it("two starts at once make one set of takes", async () => {
		const id = await approvedCampaign("osmm");
		const { fetcher, submits } = falFake();
		const [a, b] = await Promise.all([
			startSlots(db, bucket, id, editor, deps(fetcher)),
			startSlots(db, bucket, id, editor, deps(fetcher)),
		]);
		expect((a.ok ? a.value.started : 0) + (b.ok ? b.value.started : 0)).toBe(
			SLOT_MODELS.length + 1,
		);
		expect(submits).toHaveLength(SLOT_MODELS.length);
		expect(await listSlots(db, id)).toHaveLength(SLOT_MODELS.length + 1);
	});

	it("a take still being prepared isn't failed by a check", async () => {
		const id = await approvedCampaign("osmm");
		await db
			.prepare(
				`INSERT INTO campaign_slots (id, campaign_id, model, motion_file_id, source_start, source_end,
					status, created_at, updated_at, updated_by)
				VALUES ('s1', ?, ?, ?, 3.9, 8.6, 'queued', ?, ?, ?)`,
			)
			.bind(
				id,
				SLOT_MODELS[0].id,
				desktop,
				new Date().toISOString(),
				now,
				editor,
			)
			.run();
		await refreshSlots(db, bucket, id, editor, deps(falFake().fetcher));
		expect((await listSlots(db, id))[0].status).toBe("queued");
	});

	it("Denmark PSMM: the models remove amounts and the game's win banners", async () => {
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
		// Cut on the landed grid, before the win (5.967 s landed, 6.167 s win).
		const id = await approvedCampaign("psmm", [3, 6.17]);
		await saveSlotRecipe(
			db,
			{
				gameId,
				revision: 0,
				recipe: {
					elementAssetIds: [horus],
					look: "",
					winWords: ["BIG WIN"],
				},
			},
			editor,
		);
		const { fetcher, submits } = falFake();
		await startSlots(db, bucket, id, editor, deps(fetcher));
		expect(String(submits[0].body.prompt)).toContain(
			'no win banners or big-win titles (no "BIG WIN")',
		);
		expect(String(submits[0].body.prompt)).not.toContain("reads exactly");
	});

	it("stores finished takes with their size, picks the first, and records picks", async () => {
		const id = await approvedCampaign("osmm");
		const { fetcher } = falFake({ refuse: SLOT_MODELS[1].id });
		await startSlots(db, bucket, id, editor, deps(fetcher));
		expect((await refreshSlots(db, bucket, id, editor, deps(fetcher))).ok).toBe(
			true,
		);
		const slots = await listSlots(db, id);
		expect(slots.filter((s) => s.status === "failed")).toHaveLength(1);
		// The models' takes and the recording.
		expect(slots.filter((s) => s.status === "done")).toHaveLength(
			SLOT_MODELS.length,
		);
		expect(slots.every((s) => s.current)).toBe(true);
		// The recording is ready first, so it is the pick; it plays as the
		// cropped footage, not as a take.
		expect(slots.filter((s) => s.selected).map((s) => s.model)).toEqual([
			"recording",
		]);
		const moment = sourceMoment(
			{ motionFileId: desktop, start: 3.9, end: 8.6 },
			proposal.motion[0].duration,
		);
		expect(await pickedSlot(db, id, moment)).toBeNull();

		const other = slots.find(
			(s) => s.status === "done" && s.model !== "recording",
		);
		if (!other) throw new Error("no second take");
		expect(
			(await selectSlot(db, { campaignId: id, slotId: other.id }, editor)).ok,
		).toBe(true);
		const picked = await pickedSlot(db, id, moment);
		expect(picked?.id).toBe(other.id);
		expect(picked).toMatchObject({ width: 1920, height: 1080, seconds: 4.2 });
		expect(picked?.picked_at).toBeTruthy();
		// A different moment in the script makes the pick stale.
		expect(await pickedSlot(db, id, { ...moment, start: 1 })).toBeNull();
	});

	it("a failed model can be made again", async () => {
		const id = await approvedCampaign("osmm");
		const model = SLOT_MODELS[2].id;
		await startSlots(
			db,
			bucket,
			id,
			editor,
			deps(falFake({ refuse: model }).fetcher),
		);
		const { fetcher, submits } = falFake();
		const started = await startSlots(db, bucket, id, editor, deps(fetcher));
		expect(started.ok && started.value.started).toBe(1);
		expect(submits.map((s) => s.model)).toEqual([model]);
		// Not while it is being made; again once it is done.
		const busy = await startSlots(db, bucket, id, editor, deps(fetcher), [
			model,
		]);
		expect(busy.ok && busy.value.started).toBe(0);
		await refreshSlots(db, bucket, id, editor, deps(fetcher));
		const again = await startSlots(db, bucket, id, editor, deps(fetcher), [
			model,
		]);
		expect(again.ok && again.value.started).toBe(1);
	});

	it("a video without a crop gets the models' takes only", async () => {
		const id = await approvedCampaign("osmm");
		const draft = await db
			.prepare(
				"SELECT body FROM game_manifests WHERE game_id = ? AND status = 'approved'",
			)
			.bind(gameId)
			.first<{ body: string }>();
		const body = JSON.parse(draft?.body ?? "{}");
		for (const m of body.motion) delete m.crop;
		await db
			.prepare(
				"UPDATE game_manifests SET body = ? WHERE game_id = ? AND status = 'approved'",
			)
			.bind(JSON.stringify(body), gameId)
			.run();
		const { fetcher } = falFake();
		await startSlots(db, bucket, id, editor, deps(fetcher));
		const slots = await listSlots(db, id);
		expect(slots.some((s) => s.model === "recording")).toBe(false);
		expect(slots).toHaveLength(SLOT_MODELS.length);
	});

	it("works the recipe out from the game's assets", () => {
		const recipe = recipeOf(proposal as never, null, null, "frame-1");
		expect(recipe.frameAssetId).toBe("frame-1");
		expect(recipe.elementAssetIds[0]).toBe(horus);
		expect(recipe.elementAssetIds.length).toBeLessThanOrEqual(8);
		expect(recipe.look).toContain(proposal.game.mechanic);
		// A stored recipe overrides it.
		const own = { elementAssetIds: [anubis], look: "", winWords: [] };
		expect(recipeOf(proposal as never, own)).toBe(own);
	});

	it("finds the game's win banners in the video descriptions", () => {
		const manifest = {
			...proposal,
			motion: [
				{
					...proposal.motion[0],
					segments: [
						{
							...proposal.motion[0].segments[0],
							notes: "Large win, followed by a 'SENSATIONAL!' animation.",
						},
						{
							...proposal.motion[0].segments[0],
							win: undefined,
							notes: "A 'CONGRATULATIONS!' screen for 10 free spins.",
						},
					],
				},
			],
		};
		expect(winWordsOf(manifest as never)).toEqual(["SENSATIONAL!"]);
	});

	it("cuts every finished take out of its background, and renders the cut-out", async () => {
		const id = await approvedCampaign("osmm");
		const { fetcher, submits } = falFake();
		await startSlots(db, bucket, id, editor, deps(fetcher));
		await refreshSlots(db, bucket, id, editor, deps(fetcher));
		const cuts = submits.filter((s) => s.model === CUTOUT_MODEL);
		expect(cuts).toHaveLength(SLOT_MODELS.length);
		expect(cuts[0].body).toMatchObject({
			background_color: "Transparent",
			output_container_and_codec: "webm_vp9",
		});
		// The next check collects them.
		await refreshSlots(db, bucket, id, editor, deps(fetcher));
		const slots = await listSlots(db, id);
		const take = slots.find((s) => s.model === SLOT_MODELS[0].id);
		expect(take?.cutout).toBe("done");
		expect(take?.cutoutUrl).toContain("?cut=1");
		if (!take) throw new Error("no take");
		await selectSlot(db, { campaignId: id, slotId: take.id }, editor);
		const moment = sourceMoment(
			{ motionFileId: desktop, start: 3.9, end: 8.6 },
			proposal.motion[0].duration,
		);
		const picked = await pickedSlot(db, id, moment);
		expect(picked?.cutout_mime).toBe("video/webm");
	});

	it("gives older takes without a cut-out one from their stored file", async () => {
		const id = await approvedCampaign("osmm");
		const { fetcher } = falFake();
		await startSlots(db, bucket, id, editor, deps(fetcher));
		await refreshSlots(db, bucket, id, editor, deps(fetcher));
		await db
			.prepare(
				"UPDATE campaign_slots SET cutout_status = NULL WHERE campaign_id = ?",
			)
			.bind(id)
			.run();
		const later = falFake();
		await refreshSlots(db, bucket, id, editor, deps(later.fetcher));
		expect(later.submits.filter((s) => s.model === CUTOUT_MODEL)).toHaveLength(
			3,
		);
	});

	it("an edit runs every edit model on the take itself, and leaves a person's pick", async () => {
		const id = await approvedCampaign("osmm");
		const { fetcher, submits } = falFake();
		await startSlots(db, bucket, id, editor, deps(fetcher));
		await refreshSlots(db, bucket, id, editor, deps(fetcher));
		const take = (await listSlots(db, id)).find(
			(s) => s.model === SLOT_MODELS[1].id,
		);
		if (!take) throw new Error("no take");
		await selectSlot(db, { campaignId: id, slotId: take.id }, editor);
		const before = submits.length;
		const edited = await editSlot(
			db,
			bucket,
			{ campaignId: id, slotId: take.id, request: "Amounts in kronor." },
			editor,
			deps(fetcher),
		);
		expect(edited.ok && edited.value.started).toBe(EDIT_MODELS.length);
		const sent = submits.slice(before);
		expect(sent.map((s) => s.model)).toEqual([...EDIT_MODELS]);
		for (const s of sent) {
			expect(String(s.body.prompt)).toContain(
				"Change only this: Amounts in kronor.",
			);
			// The take itself, uploaded, not the trimmed source.
			expect(JSON.stringify(s.body)).not.toContain("trimmed-");
		}
		// The same edit again while it runs starts nothing.
		const twice = await editSlot(
			db,
			bucket,
			{ campaignId: id, slotId: take.id, request: "Amounts in kronor." },
			editor,
			deps(fetcher),
		);
		expect(twice.ok && twice.value.started).toBe(0);
		await refreshSlots(db, bucket, id, editor, deps(fetcher));
		const edits = (await listSlots(db, id)).filter(
			(s) => s.parentId === take.id,
		);
		expect(edits).toHaveLength(EDIT_MODELS.length);
		// Each names the take it edits, so it reads as an edit, not a new take.
		expect(edits.every((s) => s.parentModel === SLOT_MODELS[1].id)).toBe(true);
		expect(edits.every((s) => s.current)).toBe(true);
		// The take was picked by hand, so it stays the pick (Sugar Rush,
		// 2026-10-15: Gemini's edit replaced a deliberate pick).
		expect(edits.some((s) => s.selected)).toBe(false);
		const picked = (await listSlots(db, id)).filter((s) => s.selected);
		expect(picked.map((s) => s.id)).toEqual([take.id]);
	});

	it("an edit of a take picked automatically becomes the pick when ready", async () => {
		const id = await approvedCampaign("osmm");
		const { fetcher } = falFake();
		await startSlots(db, bucket, id, editor, deps(fetcher));
		await refreshSlots(db, bucket, id, editor, deps(fetcher));
		const take = (await listSlots(db, id)).find(
			(s) => s.model === SLOT_MODELS[1].id,
		);
		if (!take) throw new Error("no take");
		// As if it were the first ready: picked, but by nobody.
		await db
			.prepare(
				"UPDATE campaign_slots SET selected = (id = ?), picked_at = NULL WHERE campaign_id = ?",
			)
			.bind(take.id, id)
			.run();
		await editSlot(
			db,
			bucket,
			{ campaignId: id, slotId: take.id, request: "Amounts in kronor." },
			editor,
			deps(fetcher),
		);
		await refreshSlots(db, bucket, id, editor, deps(fetcher));
		const picked = (await listSlots(db, id)).filter((s) => s.selected);
		expect(picked).toHaveLength(1);
		expect(picked[0].parentId).toBe(take.id);
	});

	it("an edit doesn't take over once someone has picked since it was asked for", async () => {
		const id = await approvedCampaign("osmm");
		const { fetcher } = falFake();
		await startSlots(db, bucket, id, editor, deps(fetcher));
		await refreshSlots(db, bucket, id, editor, deps(fetcher));
		const take = (await listSlots(db, id)).find(
			(s) => s.model === SLOT_MODELS[1].id,
		);
		if (!take) throw new Error("no take");
		await db
			.prepare(
				"UPDATE campaign_slots SET selected = (id = ?), picked_at = NULL WHERE campaign_id = ?",
			)
			.bind(take.id, id)
			.run();
		await editSlot(
			db,
			bucket,
			{ campaignId: id, slotId: take.id, request: "Amounts in kronor." },
			editor,
			deps(fetcher),
		);
		// Someone picked another take, then went back to the edited one by
		// hand: either way a person chose after the edit was asked for.
		const later = new Date(Date.now() + 1000).toISOString();
		await db
			.prepare(
				"UPDATE campaign_slots SET picked_at = ? WHERE campaign_id = ? AND model = 'recording'",
			)
			.bind(later, id)
			.run();
		await refreshSlots(db, bucket, id, editor, deps(fetcher));
		const picked = (await listSlots(db, id)).filter((s) => s.selected);
		expect(picked.map((s) => s.id)).toEqual([take.id]);
	});

	it("cancels a take still unanswered after 10 minutes, with the reason", async () => {
		const id = await approvedCampaign("osmm");
		const { fetcher } = falFake();
		await startSlots(db, bucket, id, editor, deps(fetcher));
		const stillRunning = (async (url: string, init?: RequestInit) =>
			url.endsWith("/status")
				? Response.json({ status: "IN_PROGRESS" })
				: fetcher(url, init)) as typeof fetch;
		const ago = (minutes: number) =>
			new Date(Date.now() - minutes * 60_000).toISOString();
		const [stuck, slow] = (await listSlots(db, id)).filter(
			(s) => s.model !== "recording",
		);
		await db.batch([
			db
				.prepare("UPDATE campaign_slots SET created_at = ? WHERE id = ?")
				.bind(ago(TAKE_STUCK_MS / 60_000 + 1), stuck.id),
			db
				.prepare("UPDATE campaign_slots SET created_at = ? WHERE id = ?")
				.bind(ago(5), slow.id),
		]);
		await refreshSlots(db, bucket, id, editor, deps(stillRunning));
		const slots = await listSlots(db, id);
		const given = slots.find((s) => s.id === stuck.id);
		expect(given?.status).toBe("failed");
		expect(given?.error).toMatch(
			/No result after 10 minutes, so it was cancelled/,
		);
		// Five minutes is within the limit.
		expect(slots.find((s) => s.id === slow.id)?.status).toBe("running");
	});

	it("cancels a cut-out still unanswered after 10 minutes", async () => {
		const id = await approvedCampaign("osmm");
		const { fetcher } = falFake();
		await startSlots(db, bucket, id, editor, deps(fetcher));
		const cutRunning = (async (url: string, init?: RequestInit) =>
			url.endsWith("/status") && url.includes("/x/requests/r")
				? Response.json({
						status:
							Number(url.split("/r").pop()?.split("/")[0]) > SLOT_MODELS.length
								? "IN_QUEUE"
								: "COMPLETED",
					})
				: fetcher(url, init)) as typeof fetch;
		await refreshSlots(db, bucket, id, editor, deps(cutRunning));
		await db
			.prepare(
				"UPDATE campaign_slots SET cutout_started_at = ? WHERE campaign_id = ? AND cutout_status IS NOT NULL",
			)
			.bind(new Date(Date.now() - CUTOUT_STUCK_MS - 60_000).toISOString(), id)
			.run();
		await refreshSlots(db, bucket, id, editor, deps(cutRunning));
		const cuts = (await listSlots(db, id)).filter((s) => s.cutout !== null);
		expect(cuts.length).toBeGreaterThan(0);
		expect(cuts.every((s) => s.cutout === "failed")).toBe(true);
		const row = await db
			.prepare(
				"SELECT cutout_error FROM campaign_slots WHERE campaign_id = ? AND cutout_status = 'failed'",
			)
			.bind(id)
			.first<{ cutout_error: string }>();
		expect(row?.cutout_error).toMatch(
			/No cut-out after 10 minutes, so it was cancelled/,
		);
	});

	it("removes a take from the picker, but not the picked one", async () => {
		const id = await approvedCampaign("osmm");
		const { fetcher } = falFake();
		await startSlots(db, bucket, id, editor, deps(fetcher));
		await refreshSlots(db, bucket, id, editor, deps(fetcher));
		const slots = await listSlots(db, id);
		const picked = slots.find((s) => s.selected);
		const other = slots.find((s) => !s.selected && s.status === "done");
		if (!picked || !other) throw new Error("no takes");
		expect(
			(await dismissSlot(db, { campaignId: id, slotId: picked.id })).ok,
		).toBe(false);
		expect(
			(await dismissSlot(db, { campaignId: id, slotId: other.id })).ok,
		).toBe(true);
		expect(
			(await listSlots(db, id)).find((s) => s.id === other.id)?.dismissed,
		).toBe(true);
	});

	it("downloads cut-outs only from Bria's storage besides fal's", () => {
		const ok = (u: string) => cutoutHost(new URL(u));
		expect(ok("https://bria-outputs.s3.us-east-1.amazonaws.com/a.webm")).toBe(
			true,
		);
		expect(ok("https://cdn.bria.ai/a.webm")).toBe(true);
		expect(ok("https://example.com/a.webm")).toBe(false);
		expect(ok("https://amazonaws.com.evil.example/a.webm")).toBe(false);
	});

	it("Seedance gets a fragment long enough for it; the others the moment's own", async () => {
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
		// 3 s to 6.17 s: 3.17 s, lengthened to 3.2 s for all, 4.2 s for Seedance.
		const id = await approvedCampaign("psmm", [3, 6.17]);
		const { fetcher, submits, trims } = falFake();
		await startSlots(db, bucket, id, editor, deps(fetcher));
		expect(trims).toEqual([
			[3, 6.2],
			[3, 7.2],
		]);
		const seedance = submits.find((s) =>
			s.model.startsWith("bytedance/seedance"),
		);
		expect(JSON.stringify(seedance?.body)).toContain("trimmed-2.mp4");
		const wan = submits.find((s) => s.model.startsWith("alibaba/"));
		expect(JSON.stringify(wan?.body)).toContain("trimmed-1.mp4");
	});

	it("Seedance tries simpler requests when one is called invalid", async () => {
		const id = await approvedCampaign("osmm");
		const seedance = "bytedance/seedance-2.5/reference-to-video";
		const { fetcher, submits } = falFake({ refuse: seedance, refuseTimes: 2 });
		await startSlots(db, bucket, id, editor, deps(fetcher));
		const tries = submits.filter((s) => s.model === seedance);
		expect(tries).toHaveLength(3);
		expect(tries[0].body.image_urls).not.toHaveLength(0);
		expect(tries[1].body.image_urls).toEqual([]);
		expect(String(tries[1].body.prompt)).not.toContain("@Image");
		expect(tries[2].body.task).toBe("reference");
		const take = (await listSlots(db, id)).find((s) => s.model === seedance);
		expect(take?.status).toBe("queued");
	});

	it("pads a symbol too small for the models instead of failing them", async () => {
		// Big Bass Splash's fish symbol, 225 by 258 pixels: Wan and MiniMax
		// refused the whole request over it.
		const fish = new Uint8Array(
			await sharp({
				create: {
					width: 225,
					height: 258,
					channels: 4,
					background: { r: 0, g: 128, b: 255, alpha: 1 },
				},
			})
				.png()
				.toBuffer(),
		);
		for (const id of [anubis, horus]) await bucket.put(`k/${id}`, fish);
		const id = await approvedCampaign("osmm");
		const { fetcher } = falFake();
		const uploads: Uint8Array[] = [];
		const watching = (async (url: string, init?: RequestInit) => {
			if (url.startsWith("https://upload.fal.media/") && init?.body)
				uploads.push(new Uint8Array(init.body as ArrayBuffer));
			return fetcher(url, init);
		}) as typeof fetch;
		await startSlots(db, bucket, id, editor, deps(watching));
		const images = uploads.map(pngHeader).filter(Boolean);
		expect(images.length).toBeGreaterThan(0);
		for (const image of images)
			expect(image).toMatchObject({ width: 300, height: 300 });
	});

	it("lengthens a short moment to what the models accept", () => {
		expect(sourceMoment({ motionFileId: "m", start: 2, end: 4 }, 10)).toEqual({
			motionFileId: "m",
			start: 2,
			end: 5.2,
		});
		expect(sourceMoment({ motionFileId: "m", start: 8, end: 9.5 }, 10)).toEqual(
			{ motionFileId: "m", start: 6.8, end: 10 },
		);
	});
});
