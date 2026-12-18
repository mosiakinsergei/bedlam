import { beforeEach, describe, expect, it } from "vitest";
import type { ActsScript } from "#/features/campaigns/acts";
import { createTestBucket, createTestD1 } from "../../../test/d1";
import {
	ACT_CLIP_RULES,
	ACT_STILL_RULES,
} from "../campaigns/acts-prompt.server";
import { checkGenerations } from "../campaigns/generations.server";
import {
	ACTS_SCRIPT_MODEL,
	approveStoryboard,
	clearActClips,
	editActStill,
	getActJobFile,
	getActs,
	makeActStill,
	refreshActJobs,
	saveActs,
	selectActClip,
	selectActStill,
	startActClips,
	writeActs,
} from "./campaign-acts.server";
import {
	actsPreview,
	actsPreviewFile,
	buildActsSpecs,
	startActsRenders,
} from "./campaign-acts-render.server";
import {
	createCampaign,
	getCampaign,
	saveRenderSettings,
} from "./campaigns.server";
import { createBrand, createMarket } from "./catalog.server";

const editor = "member@example.com";
const now = "2026-11-10T00:00:00.000Z";
let db: D1Database;
let bucket: ReturnType<typeof createTestBucket>;
let brandId: string;
let marketId: string;

async function seed() {
	await db.batch([
		db
			.prepare(
				"INSERT INTO providers (id, slug, name, normalized_name, created_at, updated_at, updated_by) VALUES ('p', 'pragmatic-play', 'Pragmatic Play', 'pragmatic play', ?, ?, ?)",
			)
			.bind(now, now, editor),
		db
			.prepare(
				"INSERT INTO games (id, slug, name, provider_id, category, created_at, updated_at, updated_by) VALUES ('g-live', 'speed-roulette', 'Speed Roulette', 'p', 'live', ?, ?, ?)",
			)
			.bind(now, now, editor),
		db
			.prepare(
				"INSERT INTO games (id, slug, name, provider_id, created_at, updated_at, updated_by) VALUES ('g-slot', 'sugar-rush', 'Sugar Rush', 'p', ?, ?, ?)",
			)
			.bind(now, now, editor),
		db
			.prepare(
				`INSERT INTO motion_files (id, game_id, kind, display_label, object_key, original_filename,
					mime_type, byte_size, inline_playback, created_at, updated_at, updated_by)
				VALUES ('m1', 'g-live', 'raw', 'Table', 'm/m1', 'table.mp4', 'video/mp4', 1, 1, ?, ?, ?)`,
			)
			.bind(now, now, editor),
	]);
	const brand = await createBrand(db, { name: "Casinomoto" }, editor);
	const market = await createMarket(
		db,
		{ code: "dk", name: "Denmark" },
		editor,
	);
	if (!brand.ok || !market.ok) throw new Error("seed failed");
	brandId = brand.value.id;
	marketId = market.value.id;
}

async function newCampaign(gameId = "g-live") {
	const created = await createCampaign(
		db,
		{ gameId, brandId, marketId, brief: "" },
		editor,
	);
	if (!created.ok) throw new Error(created.message);
	return created.value.id;
}

const act = (n: number) => ({
	id: `act-${n}`,
	title: `Act ${n}`,
	kind: "generated" as const,
	what: `Shot ${n} of the round.`,
	shot: "macro",
	stillPrompt: `Still ${n}: chips on the red felt beside number 5.`,
	videoPrompt: "The chips slide in; push in.",
	seconds: 1.5,
	footage: null,
	shows: [n <= 2 ? "dealer" : "table"],
	transition: (n === 5 ? "burst" : n % 2 ? "whip" : "zoom") as
		| "burst"
		| "whip"
		| "zoom",
});

const goodActs = (): ActsScript => ({
	schema: 1,
	language: "da",
	concept: "One round of Speed Roulette, from the dealer to the ball on 5.",
	style: "Warm tungsten light, shallow depth of field, dark art-deco studio.",
	cast: [
		{
			id: "dealer",
			name: "The dealer",
			kind: "person",
			look: "Man, 30, short beard.",
		},
		{
			id: "table",
			name: "The table",
			kind: "object",
			look: "Red felt, gold numbers.",
		},
	],
	continuity: "The bet and the winning number are both red 5.",
	acts: [act(1), act(2), act(3), act(4), act(5)],
	copy: { headline: ["Spil live når du vil", "hvor du vil"], fromAct: "act-2" },
	closing: { seconds: 3 },
});

/** Answers chat requests with the replies in turn and image requests with a PNG. */
function openRouter(...replies: unknown[]) {
	const chats: { messages: { role: string; content: unknown }[] }[] = [];
	const images: Record<string, unknown>[] = [];
	const fetcher = (async (url: string, init?: RequestInit) => {
		const body = JSON.parse(String(init?.body));
		if (url.endsWith("/images/generations")) {
			images.push(body);
			return Response.json({
				data: [{ b64_json: btoa(String.fromCharCode(137, 80, 78, 71)) }],
			});
		}
		chats.push(body);
		const reply = replies[Math.min(chats.length - 1, replies.length - 1)];
		return Response.json({
			model: "openai/test",
			choices: [{ message: { content: JSON.stringify(reply) } }],
		});
	}) as typeof fetch;
	return { fetcher, chats, images };
}

const deps = (fetcher: typeof fetch) => ({
	openrouterKey: "or-key",
	falKey: "fal-key",
	fetcher,
});

async function written() {
	const id = await newCampaign();
	const ai = openRouter(goodActs());
	const result = await writeActs(
		db,
		bucket,
		{ id, revision: 1 },
		editor,
		deps(ai.fetcher),
	);
	if (!result.ok) throw new Error(result.message);
	return { id, ...ai };
}

const revisionOf = async (id: string) =>
	(await getCampaign(db, id))?.campaign.revision ?? 0;

beforeEach(async () => {
	db = createTestD1();
	bucket = createTestBucket();
	await seed();
});

describe("which campaigns are made in acts", () => {
	it("a live casino game's campaign is, a slot's is not", async () => {
		const live = await newCampaign();
		const slot = await newCampaign("g-slot");
		expect((await getCampaign(db, live))?.campaign.videoKind).toBe("acts");
		expect((await getCampaign(db, slot))?.campaign.videoKind).toBe("slot");
		const acts = await getActs(db, live, true);
		expect(acts?.script).toBeNull();
		expect(acts?.footage).toEqual([
			{
				motionFileId: "m1",
				file: "table.mp4",
				playUrl: "/media/motion/m1?variant=play",
			},
		]);
		expect(await getActs(db, slot, true)).toBeNull();
		const refused = await writeActs(
			db,
			bucket,
			{ id: slot, revision: 1 },
			editor,
			deps(openRouter(goodActs()).fetcher),
		);
		expect(refused.ok).toBe(false);
	});
});

describe("the script in acts", () => {
	it("is written for a game without a profile and saved with its model", async () => {
		const { id, chats } = await written();
		const system = String(chats[0].messages[0].content);
		expect(system).toContain("live casino");
		const user = JSON.stringify(chats[0].messages[1].content);
		expect(user).toContain("Speed Roulette");
		expect(user).toContain("No profile is recorded");
		const admin = await getActs(db, id, true);
		expect(admin?.script?.acts).toHaveLength(5);
		expect(admin?.seconds).toBe(10.5);
		expect(admin?.model).toBe("openai/test");
		expect((await getActs(db, id, false))?.model).toBeNull();
		expect(await revisionOf(id)).toBe(2);
	});

	it("asks the stronger model first and the admins' one when it can't be reached", async () => {
		const id = await newCampaign();
		const asked: string[] = [];
		const fetcher = (async (_url: string, init?: RequestInit) => {
			const body = JSON.parse(String(init?.body));
			asked.push(body.model);
			if (body.model === ACTS_SCRIPT_MODEL)
				return Response.json({ error: { message: "down" } }, { status: 503 });
			return Response.json({
				model: body.model,
				choices: [{ message: { content: JSON.stringify(goodActs()) } }],
			});
		}) as typeof fetch;
		const result = await writeActs(
			db,
			bucket,
			{ id, revision: 1 },
			editor,
			deps(fetcher),
		);
		expect(result.ok).toBe(true);
		expect(asked[0]).toBe("openai/gpt-6.1-sol");
		expect(asked.at(-1)).not.toBe(ACTS_SCRIPT_MODEL);
		expect((await getActs(db, id, true))?.model).toBe(asked.at(-1));
	});

	it("sends back a script where a person is in most acts", async () => {
		const id = await newCampaign();
		const crowded = goodActs();
		crowded.acts = crowded.acts.map((a) => ({ ...a, shows: ["dealer"] }));
		const ai = openRouter(crowded, goodActs());
		await writeActs(db, bucket, { id, revision: 1 }, editor, deps(ai.fetcher));
		expect(String(ai.chats[1].messages.at(-1)?.content)).toContain(
			"at most half may show one",
		);
	});

	it("asks again with the problems when the reply doesn't fit", async () => {
		const id = await newCampaign();
		const short = { ...goodActs(), acts: [act(1), act(2)] };
		const ai = openRouter(short, goodActs());
		const result = await writeActs(
			db,
			bucket,
			{ id, revision: 1 },
			editor,
			deps(ai.fetcher),
		);
		expect(result.ok).toBe(true);
		expect(ai.chats).toHaveLength(2);
		expect(String(ai.chats[1].messages.at(-1)?.content)).toContain(
			"Fix these problems",
		);
		expect((await getActs(db, id, true))?.script?.acts).toHaveLength(5);
	});

	it("refuses a stale revision and an edit that doesn't parse", async () => {
		const { id } = await written();
		const stale = await saveActs(
			db,
			{ id, revision: 1, script: goodActs() },
			editor,
		);
		expect(stale.ok).toBe(false);
		if (!stale.ok) expect(stale.code).toBe("conflict");
		const broken = goodActs();
		broken.acts[0].what = "";
		const bad = await saveActs(db, { id, revision: 2, script: broken }, editor);
		expect(bad.ok).toBe(false);
		if (!bad.ok)
			expect(bad.details).toContain("Act 1: what happens can't be empty.");
	});
});

describe("the storyboard", () => {
	it("makes every still in the script's one look, matched to the first", async () => {
		const { id, fetcher, images } = await written();
		const first = await makeActStill(
			db,
			bucket,
			{ campaignId: id, actId: "act-1" },
			editor,
			deps(fetcher),
		);
		expect(first.ok).toBe(true);
		const prompt = String(images[0].prompt);
		expect(prompt).toContain("Still 1: chips on the red felt");
		expect(prompt).toContain("Look: Warm tungsten light");
		expect(prompt).toContain("The dealer: Man, 30, short beard.");
		expect(prompt).toContain("Keep: The bet and the winning number");
		expect(prompt).toContain(ACT_STILL_RULES);
		// Nothing to match yet, and the game has no art.
		expect(images[0].input_references).toBeUndefined();

		await makeActStill(
			db,
			bucket,
			{ campaignId: id, actId: "act-2" },
			editor,
			deps(fetcher),
		);
		expect(images[1].input_references).toHaveLength(1);
		expect(String(images[1].prompt)).toContain(
			"another shot of this same film",
		);

		// An act about an object names only it, and says no person is in it.
		await makeActStill(
			db,
			bucket,
			{ campaignId: id, actId: "act-3" },
			editor,
			deps(fetcher),
		);
		const macro = String(images[2].prompt);
		expect(macro).toContain("In this shot: The table: Red felt");
		expect(macro).not.toContain("Man, 30, short beard");
		expect(macro).toContain("No person, face or body appears");

		const admin = await getActs(db, id, true);
		expect(admin?.jobs).toHaveLength(3);
		expect(admin?.jobs.every((j) => j.selected && j.mediaUrl)).toBe(true);
		expect(admin?.jobs[0].prompt).toContain("Look:");
		// Prompts and models are for admins.
		const member = await getActs(db, id, false);
		expect(member?.jobs.map((j) => [j.prompt, j.model])).toEqual([
			[null, ""],
			[null, ""],
			[null, ""],
		]);
		const job = admin?.jobs[0];
		const file = job ? await getActJobFile(db, job.id) : null;
		expect(file?.object_key).toMatch(new RegExp(`^campaigns/${id}/acts/`));
		expect(await bucket.get(file?.object_key ?? "")).not.toBeNull();
		// Stored, not left staged for the cleanup.
		const staged = await db
			.prepare("SELECT count(*) AS n FROM storage_orphans")
			.first<{ n: number }>();
		expect(staged?.n).toBe(0);
	});

	it("makes a still from a person's words when the act has no prompt", async () => {
		const { id, fetcher, images } = await written();
		const edited = goodActs();
		edited.acts[2] = {
			...edited.acts[2],
			what: "The ball drops into red 5.",
			stillPrompt: "",
			videoPrompt: "",
		};
		const saved = await saveActs(
			db,
			{ id, revision: 2, script: edited },
			editor,
		);
		expect(saved.ok).toBe(true);
		await makeActStill(
			db,
			bucket,
			{ campaignId: id, actId: "act-3" },
			editor,
			deps(fetcher),
		);
		expect(String(images[0].prompt)).toContain(
			"The first frame of this shot: The ball drops into red 5.",
		);
	});

	it("is approved only when complete, and reopens when a picture changes", async () => {
		const { id, fetcher } = await written();
		const make = (actId: string) =>
			makeActStill(
				db,
				bucket,
				{ campaignId: id, actId },
				editor,
				deps(fetcher),
			);
		await make("act-1");
		const early = await approveStoryboard(
			db,
			{ id, revision: 2, approved: true },
			editor,
		);
		expect(early.ok).toBe(false);
		if (!early.ok)
			expect(early.details).toContain("Act 2 (Act 2) has no still yet.");
		for (const a of ["act-2", "act-3", "act-4", "act-5"]) await make(a);
		const approved = await approveStoryboard(
			db,
			{ id, revision: 2, approved: true },
			editor,
		);
		expect(approved.ok).toBe(true);
		expect((await getActs(db, id, true))?.approvedBy).toBe(editor);

		// A name or a length leaves it approved.
		const renamed = goodActs();
		renamed.acts[0].title = "Bow tie";
		renamed.acts[0].seconds = 2;
		const kept = await saveActs(
			db,
			{ id, revision: 3, script: renamed },
			editor,
		);
		expect(kept.ok && kept.value.reopened).toBe(false);
		expect((await getActs(db, id, true))?.approvedAt).not.toBeNull();

		// Another take becomes the pick and reopens it.
		await make("act-1");
		const acts = await getActs(db, id, true);
		expect(acts?.approvedAt).toBeNull();
		const takes = acts?.jobs.filter((j) => j.actId === "act-1") ?? [];
		expect(takes.map((j) => j.selected)).toEqual([true, false]);

		await approveStoryboard(db, { id, revision: 4, approved: true }, editor);
		// Picking the earlier take reopens it too.
		await selectActStill(db, { campaignId: id, jobId: takes[1].id });
		const after = await getActs(db, id, true);
		expect(after?.approvedAt).toBeNull();
		expect(after?.jobs.find((j) => j.id === takes[1].id)?.selected).toBe(true);

		// So does changing what a still shows.
		await approveStoryboard(db, { id, revision: 5, approved: true }, editor);
		const restaged = { ...renamed, style: "Cold blue light, wide lens." };
		const reopened = await saveActs(
			db,
			{ id, revision: 6, script: restaged },
			editor,
		);
		expect(reopened.ok && reopened.value.reopened).toBe(true);
	});

	it("changes a still in words and keeps where it came from", async () => {
		const { id, fetcher, images } = await written();
		await makeActStill(
			db,
			bucket,
			{ campaignId: id, actId: "act-1" },
			editor,
			deps(fetcher),
		);
		const source = (await getActs(db, id, true))?.jobs[0];
		if (!source) throw new Error("no still");
		const changed = await editActStill(
			db,
			bucket,
			{ campaignId: id, jobId: source.id, request: "the dealer smiles" },
			editor,
			deps(fetcher),
		);
		expect(changed.ok).toBe(true);
		expect(String(images[1].prompt)).toContain(
			"Edit the attached image: the dealer smiles.",
		);
		expect(images[1].input_references).toHaveLength(1);
		const jobs = (await getActs(db, id, true))?.jobs ?? [];
		const edit = jobs.find((j) => j.request === "the dealer smiles");
		expect(edit?.parentJobId).toBe(source.id);
		expect(edit?.selected).toBe(true);
		expect(jobs.find((j) => j.id === source.id)?.selected).toBe(false);
	});

	it("a footage act needs its piece of the game's video, not a still", async () => {
		const { id, fetcher } = await written();
		const withFootage = goodActs();
		withFootage.acts[3] = {
			...withFootage.acts[3],
			kind: "footage",
			stillPrompt: "",
			videoPrompt: "",
			footage: { motionFileId: "m1", start: 2, end: 3.5 },
		};
		const saved = await saveActs(
			db,
			{ id, revision: 2, script: withFootage },
			editor,
		);
		expect(saved.ok && saved.value.problems).toEqual([]);
		const refused = await makeActStill(
			db,
			bucket,
			{ campaignId: id, actId: "act-4" },
			editor,
			deps(fetcher),
		);
		expect(refused.ok).toBe(false);
		for (const a of ["act-1", "act-2", "act-3", "act-5"])
			await makeActStill(
				db,
				bucket,
				{ campaignId: id, actId: a },
				editor,
				deps(fetcher),
			);
		const approved = await approveStoryboard(
			db,
			{ id, revision: 3, approved: true },
			editor,
		);
		expect(approved.ok).toBe(true);
	});
});

describe("the videos of the acts", () => {
	/** OpenRouter for stills, and fal's queue answering with `state`. */
	function models(ai: ReturnType<typeof openRouter>) {
		const submitted: { url: string; body: Record<string, unknown> }[] = [];
		const box = { state: "IN_PROGRESS" };
		const fetcher = (async (url: string, init?: RequestInit) => {
			if (url.startsWith("https://queue.fal.run/bytedance/")) {
				const n = submitted.length + 1;
				submitted.push({ url, body: JSON.parse(String(init?.body)) });
				return Response.json({
					request_id: `r${n}`,
					status_url: `https://queue.fal.run/fal-ai/x/requests/r${n}/status`,
					response_url: `https://queue.fal.run/fal-ai/x/requests/r${n}`,
				});
			}
			if (url.endsWith("/status")) return Response.json({ status: box.state });
			if (url.startsWith("https://queue.fal.run/fal-ai/x/requests/"))
				return Response.json({
					video: { url: "https://v3.fal.media/files/clip.mp4" },
				});
			if (url === "https://v3.fal.media/files/clip.mp4")
				return new Response(new Uint8Array([1, 2, 3]), {
					headers: { "content-type": "video/mp4" },
				});
			return ai.fetcher(url, init);
		}) as typeof fetch;
		return { fetcher, submitted, box };
	}

	async function approvedBoard() {
		const base = await written();
		const fal = models(base);
		for (const a of ["act-1", "act-2", "act-3", "act-4", "act-5"])
			await makeActStill(
				db,
				bucket,
				{ campaignId: base.id, actId: a },
				editor,
				deps(fal.fetcher),
			);
		return { id: base.id, ...fal };
	}

	const clipsOf = async (id: string) =>
		(await getActs(db, id, true))?.jobs.filter((j) => j.kind === "clip") ?? [];

	it("waits for the approved storyboard, then makes one per act from its still", async () => {
		const { id, fetcher, submitted, box } = await approvedBoard();
		const early = await startActClips(
			db,
			bucket,
			{ campaignId: id },
			editor,
			deps(fetcher),
		);
		expect(early.ok).toBe(false);
		expect(submitted).toHaveLength(0);
		await approveStoryboard(db, { id, revision: 2, approved: true }, editor);

		const started = await startActClips(
			db,
			bucket,
			{ campaignId: id },
			editor,
			deps(fetcher),
		);
		expect(started.ok && started.value.started).toBe(5);
		expect(submitted[0].url).toBe(
			"https://queue.fal.run/bytedance/seedance-2.5/image-to-video",
		);
		const body = submitted[0].body;
		expect(body).toMatchObject({ duration: "5", generate_audio: false });
		expect(String(body.image_url)).toBe("data:image/png;base64,iVBORw==");
		expect(String(body.prompt)).toContain("The chips slide in; push in.");
		expect(String(body.prompt)).toContain(ACT_CLIP_RULES);
		// Acts already being made are left alone.
		const again = await startActClips(
			db,
			bucket,
			{ campaignId: id },
			editor,
			deps(fetcher),
		);
		expect(again.ok && again.value.started).toBe(0);

		await refreshActJobs(db, bucket, id, editor, deps(fetcher));
		expect((await clipsOf(id)).every((c) => c.status === "running")).toBe(true);
		// The cron finishes them without anyone on the page.
		box.state = "COMPLETED";
		await checkGenerations(db, bucket, deps(fetcher));
		const clips = await clipsOf(id);
		expect(clips.map((c) => [c.status, c.selected])).toEqual(
			Array(5).fill(["done", true]),
		);
		// Each video knows the still it was made from.
		const stills = (await getActs(db, id, true))?.jobs.filter(
			(j) => j.kind === "still",
		);
		expect(
			clips.every((c) => stills?.some((s) => s.id === c.parentJobId)),
		).toBe(true);
		// The storyboard stays approved.
		expect((await getActs(db, id, true))?.approvedAt).not.toBeNull();
	});

	it("makes one act again and lets a person pick the take", async () => {
		const { id, fetcher, submitted, box } = await approvedBoard();
		await approveStoryboard(db, { id, revision: 2, approved: true }, editor);
		const one = { campaignId: id, actIds: ["act-2"] };
		await startActClips(db, bucket, one, editor, deps(fetcher));
		box.state = "COMPLETED";
		await refreshActJobs(db, bucket, id, editor, deps(fetcher));
		box.state = "IN_PROGRESS";
		await startActClips(
			db,
			bucket,
			{ ...one, direction: "She throws the wheel hard" },
			editor,
			deps(fetcher),
		);
		expect(submitted).toHaveLength(2);
		box.state = "COMPLETED";
		await refreshActJobs(db, bucket, id, editor, deps(fetcher));
		// The second take follows the person's own direction.
		expect(String(submitted[1].body.prompt)).toContain(
			"She throws the wheel hard",
		);
		expect(String(submitted[1].body.prompt)).not.toContain(
			"The chips slide in",
		);
		const takes = await clipsOf(id);
		expect(takes.some((c) => c.request === "She throws the wheel hard")).toBe(
			true,
		);
		expect(takes.map((c) => c.actId)).toEqual(["act-2", "act-2"]);
		// The first finished stays the pick until a person picks the other.
		const first = takes.find((c) => c.selected);
		const second = takes.find((c) => !c.selected);
		if (!first || !second) throw new Error("one pick, one other take");
		await selectActClip(db, { campaignId: id, jobId: second.id });
		const after = await clipsOf(id);
		expect(after.find((c) => c.id === second.id)?.selected).toBe(true);
		expect(after.find((c) => c.id === first.id)?.selected).toBe(false);
	});

	it("cancels a video still unanswered after ten minutes", async () => {
		const { id, fetcher, box } = await approvedBoard();
		await approveStoryboard(db, { id, revision: 2, approved: true }, editor);
		await startActClips(
			db,
			bucket,
			{ campaignId: id, actIds: ["act-1"] },
			editor,
			deps(fetcher),
		);
		await db
			.prepare(
				"UPDATE campaign_act_jobs SET created_at = '2026-01-01T00:00:00.000Z' WHERE kind = 'clip'",
			)
			.run();
		box.state = "IN_QUEUE";
		await refreshActJobs(db, bucket, id, editor, deps(fetcher));
		const [clip] = await clipsOf(id);
		expect(clip.status).toBe("failed");
		expect(clip.error).toContain("10 minutes");
	});
});

describe("a take made a person's way", () => {
	it("has the script model write the direction out, on the model picked for it", async () => {
		const base = await written();
		const chats: { messages: { content: unknown }[] }[] = [];
		const submitted: { url: string; body: Record<string, unknown> }[] = [];
		const fetcher = (async (url: string, init?: RequestInit) => {
			if (url.endsWith("/chat/completions")) {
				chats.push(JSON.parse(String(init?.body)));
				return Response.json({
					model: "openai/test",
					choices: [
						{
							message: {
								content: JSON.stringify({
									prompt:
										"0-1s: the wheel creeps its last few centimetres; 1-2s: the pointer settles on 10; then: it rests. Locked-off camera.",
								}),
							},
						},
					],
				});
			}
			if (/^https:\/\/queue\.fal\.run\/.+image-to-video$/.test(url)) {
				submitted.push({ url, body: JSON.parse(String(init?.body)) });
				return Response.json({
					request_id: "r",
					status_url: "https://queue.fal.run/fal-ai/x/requests/r/status",
					response_url: "https://queue.fal.run/fal-ai/x/requests/r",
				});
			}
			return base.fetcher(url, init);
		}) as typeof fetch;
		for (const a of ["act-1", "act-2", "act-3", "act-4", "act-5"])
			await makeActStill(
				db,
				bucket,
				{ campaignId: base.id, actId: a },
				editor,
				deps(fetcher),
			);
		await approveStoryboard(
			db,
			{ id: base.id, revision: 2, approved: true },
			editor,
		);
		const started = await startActClips(
			db,
			bucket,
			{
				campaignId: base.id,
				actIds: ["act-4"],
				direction: "no spinning at the start, only the landing on 10",
				model: "fal-ai/kling-video/v3/pro/image-to-video",
			},
			editor,
			deps(fetcher),
		);
		expect(started.ok).toBe(true);
		// The script model saw the person's words and the still.
		const asked = JSON.stringify(chats.at(-1)?.messages);
		expect(asked).toContain("no spinning at the start");
		expect(asked).toContain("data:image/png;base64");
		// The video model gets the written-out motion, not the act's own
		// prompt or the script's continuity, which would argue with it.
		expect(submitted[0].url).toBe(
			"https://queue.fal.run/fal-ai/kling-video/v3/pro/image-to-video",
		);
		const prompt = String(submitted[0].body.prompt);
		expect(prompt).toContain("the wheel creeps its last few centimetres");
		expect(prompt).not.toContain("The chips slide in");
		expect(prompt).not.toContain("Keep:");
		const take = (await getActs(db, base.id, true))?.jobs.find(
			(j) => j.kind === "clip",
		);
		expect(take?.request).toBe(
			"no spinning at the start, only the landing on 10",
		);
		expect(take?.modelName).toBe("Kling 3.0 Pro");

		// A still's take can have its own model too.
		const images: Record<string, unknown>[] = [];
		const watching = (async (url: string, init?: RequestInit) => {
			if (url.endsWith("/images/generations"))
				images.push(JSON.parse(String(init?.body)));
			return fetcher(url, init);
		}) as typeof fetch;
		await makeActStill(
			db,
			bucket,
			{
				campaignId: base.id,
				actId: "act-1",
				model: "google/gemini-nano-banana-2.1",
			},
			editor,
			deps(watching),
		);
		expect(images[0].model).toBe("google/gemini-nano-banana-2.1");
	});
});

describe("clearing videos to make them again", () => {
	/** fal answering `state` for every request, noting cancels. */
	function queue(ai: ReturnType<typeof openRouter>) {
		const box = { state: "COMPLETED", cancelled: 0, n: 0 };
		const fetcher = (async (url: string, init?: RequestInit) => {
			if (/^https:\/\/queue\.fal\.run\/.+image-to-video$/.test(url)) {
				box.n++;
				return Response.json({
					request_id: `r${box.n}`,
					status_url: `https://queue.fal.run/fal-ai/x/requests/r${box.n}/status`,
					response_url: `https://queue.fal.run/fal-ai/x/requests/r${box.n}`,
				});
			}
			if (url.endsWith("/cancel")) {
				box.cancelled++;
				return Response.json({});
			}
			if (url.endsWith("/status")) return Response.json({ status: box.state });
			if (url.startsWith("https://queue.fal.run/fal-ai/x/requests/"))
				return box.state === "FAIL"
					? Response.json({ detail: "boom" }, { status: 500 })
					: Response.json({
							video: { url: "https://v3.fal.media/files/clip.mp4" },
						});
			if (url === "https://v3.fal.media/files/clip.mp4")
				return new Response(new Uint8Array([1, 2, 3]), {
					headers: { "content-type": "video/mp4" },
				});
			return ai.fetcher(url, init);
		}) as typeof fetch;
		return { fetcher, box };
	}

	it("clears one take, an act or everything, and failed takes never fill the set", async () => {
		const base = await written();
		const { fetcher, box } = queue(base);
		const id = base.id;
		for (const a of ["act-1", "act-2", "act-3", "act-4", "act-5"])
			await makeActStill(
				db,
				bucket,
				{ campaignId: id, actId: a },
				editor,
				deps(fetcher),
			);
		await approveStoryboard(db, { id, revision: 2, approved: true }, editor);
		const one = { campaignId: id, actIds: ["act-1"] };
		const clips = async () =>
			(await getActs(db, id, true))?.jobs.filter((j) => j.kind === "clip") ??
			[];
		// Eight failures in a row: the ninth attempt is still allowed.
		box.state = "COMPLETED";
		for (let i = 0; i < 8; i++) {
			await startActClips(db, bucket, one, editor, deps(fetcher));
			await db
				.prepare(
					"UPDATE campaign_act_jobs SET status = 'failed', error = 'x' WHERE kind = 'clip'",
				)
				.run();
		}
		const ninth = await startActClips(db, bucket, one, editor, deps(fetcher));
		expect(ninth.ok && ninth.value.started).toBe(1);
		await refreshActJobs(db, bucket, id, editor, deps(fetcher));
		await startActClips(db, bucket, one, editor, deps(fetcher));
		await refreshActJobs(db, bucket, id, editor, deps(fetcher));
		const done = (await clips()).filter((c) => c.status === "done");
		expect(done).toHaveLength(2);
		expect(done[0].modelName).toBe("Seedance 2.5");
		const picked = done.find((c) => c.selected);
		const other = done.find((c) => !c.selected);
		if (!picked || !other) throw new Error("two takes");
		const file = await getActJobFile(db, picked.id);

		// One take: its file goes, and the other becomes the act's pick.
		await clearActClips(
			db,
			bucket,
			{ campaignId: id, jobId: picked.id },
			deps(fetcher),
		);
		expect(await bucket.get(file?.object_key ?? "")).toBeNull();
		expect((await clips()).find((c) => c.id === other.id)?.selected).toBe(true);

		// A video being made is cancelled when its act is cleared.
		box.state = "IN_PROGRESS";
		await startActClips(
			db,
			bucket,
			{ campaignId: id, actIds: ["act-2"] },
			editor,
			deps(fetcher),
		);
		await clearActClips(
			db,
			bucket,
			{ campaignId: id, actIds: ["act-2"] },
			deps(fetcher),
		);
		expect(box.cancelled).toBe(1);
		expect((await clips()).some((c) => c.actId === "act-2")).toBe(false);
		expect((await clips()).some((c) => c.actId === "act-1")).toBe(true);

		// Everything: no videos left, the stills and the approval stay.
		const all = await clearActClips(
			db,
			bucket,
			{ campaignId: id },
			deps(fetcher),
		);
		expect(all.ok && all.value.cleared).toBeGreaterThan(0);
		expect(await clips()).toEqual([]);
		const acts = await getActs(db, id, true);
		expect(acts?.jobs.filter((j) => j.kind === "still")).toHaveLength(5);
		expect(acts?.approvedAt).not.toBeNull();
		const orphans = await db
			.prepare("SELECT count(*) AS n FROM storage_orphans")
			.first<{ n: number }>();
		expect(orphans?.n).toBe(0);
	});
});

describe("a model that takes the still for a real person", () => {
	const REFUSAL = {
		detail: [
			{
				loc: ["body", "image_url"],
				msg: "The images or videos provided may contain likenesses of real people or other private information that cannot be processed.",
				type: "content_policy_violation",
			},
		],
	};

	/** fal where `refuses(endpoint, nth request)` says which requests fail. */
	function fickle(
		ai: ReturnType<typeof openRouter>,
		refuses: (endpoint: string, n: number) => boolean,
	) {
		const submitted: string[] = [];
		const fetcher = (async (url: string, init?: RequestInit) => {
			const model = /^https:\/\/queue\.fal\.run\/(.+image-to-video)$/.exec(url);
			if (model) {
				const n = submitted.push(model[1]);
				const tag = refuses(model[1], n) ? "no" : "ok";
				return Response.json({
					request_id: `r${n}`,
					status_url: `https://queue.fal.run/fal-ai/x/requests/${tag}-${n}/status`,
					response_url: `https://queue.fal.run/fal-ai/x/requests/${tag}-${n}`,
				});
			}
			if (url.endsWith("/status"))
				return Response.json({ status: "COMPLETED" });
			if (url.includes("/requests/no-"))
				return Response.json(REFUSAL, { status: 422 });
			if (url.includes("/requests/ok-"))
				return Response.json({
					video: { url: "https://v3.fal.media/files/clip.mp4" },
				});
			if (url === "https://v3.fal.media/files/clip.mp4")
				return new Response(new Uint8Array([1, 2, 3]), {
					headers: { "content-type": "video/mp4" },
				});
			return ai.fetcher(url, init);
		}) as typeof fetch;
		return { fetcher, submitted };
	}

	async function approved(refuses: (endpoint: string, n: number) => boolean) {
		const base = await written();
		const fal = fickle(base, refuses);
		for (const a of ["act-1", "act-2", "act-3", "act-4", "act-5"])
			await makeActStill(
				db,
				bucket,
				{ campaignId: base.id, actId: a },
				editor,
				deps(fal.fetcher),
			);
		await approveStoryboard(
			db,
			{ id: base.id, revision: 2, approved: true },
			editor,
		);
		return { id: base.id, ...fal };
	}

	const clips = async (id: string) =>
		(await getActs(db, id, true))?.jobs.filter((j) => j.kind === "clip") ?? [];
	const one = (id: string) => ({ campaignId: id, actIds: ["act-1"] });

	it("asks the same model again, since its check is hit and miss", async () => {
		// Seedance refuses the first request only.
		const { id, fetcher, submitted } = await approved((_, n) => n === 1);
		await startActClips(db, bucket, one(id), editor, deps(fetcher));
		// Two checks at once start one replacement, not two.
		await Promise.all([
			refreshActJobs(db, bucket, id, editor, deps(fetcher)),
			refreshActJobs(db, bucket, id, editor, deps(fetcher)),
		]);
		expect(submitted).toEqual([
			"bytedance/seedance-2.5/image-to-video",
			"bytedance/seedance-2.5/us/image-to-video",
		]);
		await refreshActJobs(db, bucket, id, editor, deps(fetcher));
		const takes = await clips(id);
		expect(takes.find((c) => c.status === "failed")?.error).toBe(
			"Seedance 2.5 took this still for a real person. Its check is hit and miss, so it is trying again.",
		);
		// The take is still Seedance 2.5's, wherever it was made.
		const done = takes.find((c) => c.status === "done");
		expect(done?.modelName).toBe("Seedance 2.5");
		expect(done?.selected).toBe(true);
	});

	it("moves to the next first choice after three refusals, never to the others", async () => {
		const { id, fetcher, submitted } = await approved((endpoint) =>
			endpoint.startsWith("bytedance/"),
		);
		await startActClips(db, bucket, one(id), editor, deps(fetcher));
		for (let i = 0; i < 5; i++)
			await refreshActJobs(db, bucket, id, editor, deps(fetcher));
		expect(submitted).toEqual([
			"bytedance/seedance-2.5/image-to-video",
			"bytedance/seedance-2.5/us/image-to-video",
			"bytedance/seedance-2.5/us/image-to-video",
			"blackforestlabs/flux-3-max/image-to-video",
		]);
		const takes = await clips(id);
		expect(takes.find((c) => c.status === "done")?.modelName).toBe(
			"FLUX 3 Max",
		);
		expect(
			takes.some((c) => c.error?.endsWith("FLUX 3 Max is making it instead.")),
		).toBe(true);
	});

	it("says what to change when every first choice refuses", async () => {
		const { id, fetcher, submitted } = await approved(() => true);
		await startActClips(db, bucket, one(id), editor, deps(fetcher));
		for (let i = 0; i < 12; i++)
			await refreshActJobs(db, bucket, id, editor, deps(fetcher));
		// Three tries each of Seedance, FLUX 3 Max and Kling; Veo and MiniMax
		// are a person's choice, never switched to.
		expect(submitted).toHaveLength(9);
		expect(submitted.some((m) => /veo|minimax/.test(m))).toBe(false);
		const takes = await clips(id);
		expect(takes.every((c) => c.status === "failed")).toBe(true);
		expect(
			takes.filter((c) =>
				c.error?.includes("None of the video models would animate"),
			),
		).toHaveLength(1);
	});
});

describe("the assembled video", () => {
	/** What every ad needs: the brand's logo, a badge and a disclaimer. */
	async function compliance() {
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
					`INSERT INTO compliance_files (id, market_id, kind, display_label, object_key, original_filename,
						mime_type, byte_size, width, height, display_order, created_at, updated_at, updated_by)
					VALUES ('b1', ?, 'badge', '18+', 'compliance/18.png', '18.png', 'image/png', 10, 100, 100, 0, ?, ?, ?)`,
				)
				.bind(marketId, now, now, editor),
			db
				.prepare(
					`INSERT INTO disclaimers (id, market_id, channel, variant, body, ai_label_file_id, version, status,
						created_at, updated_at, updated_by)
					VALUES ('d1', ?, 'osmm', 'default', '18+. Spil ansvarligt.', NULL, 1, 'approved', ?, ?, ?)`,
				)
				.bind(marketId, now, now, editor),
		]);
	}

	/** fal answering every request as finished with an MP4. */
	function falDone(ai: ReturnType<typeof openRouter>) {
		let n = 0;
		return (async (url: string, init?: RequestInit) => {
			if (url.startsWith("https://queue.fal.run/bytedance/")) {
				n++;
				return Response.json({
					request_id: `r${n}`,
					status_url: `https://queue.fal.run/fal-ai/x/requests/r${n}/status`,
					response_url: `https://queue.fal.run/fal-ai/x/requests/r${n}`,
				});
			}
			if (url.endsWith("/status"))
				return Response.json({ status: "COMPLETED" });
			if (url.startsWith("https://queue.fal.run/fal-ai/x/requests/"))
				return Response.json({
					video: { url: "https://v3.fal.media/files/clip.mp4" },
				});
			if (url === "https://v3.fal.media/files/clip.mp4")
				return new Response(new Uint8Array([1, 2, 3]), {
					headers: { "content-type": "video/mp4" },
				});
			return ai.fetcher(url, init);
		}) as typeof fetch;
	}

	async function board() {
		await compliance();
		const base = await written();
		const fetcher = falDone(base);
		for (const a of ["act-1", "act-2", "act-3", "act-4", "act-5"])
			await makeActStill(
				db,
				bucket,
				{ campaignId: base.id, actId: a },
				editor,
				deps(fetcher),
			);
		return { id: base.id, fetcher };
	}

	it("previews from the stills, in the version's formats, with the ad's frame", async () => {
		const { id } = await board();
		const preview = await actsPreview(db, id);
		if (!preview.ok) throw new Error(preview.message);
		const { specs, checks } = preview.value;
		// Nobody chose a channel: OSMM, in its two formats.
		expect(specs.map((s) => s.formatId)).toEqual(["reels", "stories"]);
		const reels = specs[0].props;
		expect(reels.acts.map((a) => a.media.kind)).toEqual(Array(5).fill("image"));
		// The script's transitions, ending in a burst into the closing.
		expect(reels.acts.map((a) => a.transition)).toEqual([
			"whip",
			"zoom",
			"whip",
			"zoom",
			"burst",
		]);
		// No described background: the first still, out of focus, closes the ad.
		expect(reels.closing.blur).toBe(0.3);
		expect(reels.closing.background?.url).toBe(reels.acts[0].media.url);
		// The script's copy comes in at its act (the second, 1.5 s in) and stays.
		expect(reels.texts).toHaveLength(1);
		expect(reels.texts[0].copy).toEqual([
			"Spil live når du vil",
			"hvor du vil",
		]);
		expect(reels.texts[0].timing).toMatchObject({ in: 1.5, out: null });
		// The ad's own frame: the market's disclaimer and badge, no static art.
		expect(reels.disclaimer.text).toBe("18+. Spil ansvarligt.");
		expect(reels.disclaimer.badges).toHaveLength(1);
		expect(reels.gameLogo).toBeNull();
		expect(reels.closing.seconds).toBe(3);
		// OSMM Stories carry no brand logo.
		expect(specs[1].props.format.brandLogo).toBe(false);
		// Files are read through the campaign's own preview route.
		const url = reels.acts[0].media.url;
		expect(url).toMatch(new RegExp(`^/media/acts-preview/${id}/`));
		const name = decodeURIComponent(url.split("/").pop() ?? "");
		expect((await actsPreviewFile(db, id, name))?.key).toMatch(
			new RegExp(`^campaigns/${id}/acts/`),
		);
		expect(await actsPreviewFile(db, id, "nope.png")).toBeNull();
		expect(checks).toContain("Act 1 (Act 1) has no video yet.");
		expect(checks).toContain("Approve the storyboard.");
	});

	it("renders the saved cuts, trims and copy once every act has its video", async () => {
		const { id, fetcher } = await board();
		const started: string[] = [];
		const renderer = {
			start: async (campaignId: string) => {
				started.push(campaignId);
			},
		};
		const early = await startActsRenders(
			db,
			{ id, formats: ["reels"] },
			editor,
			renderer,
		);
		expect(early.ok).toBe(false);
		if (!early.ok)
			expect(early.details).toContain("Act 1 (Act 1) has no video yet.");

		await approveStoryboard(db, { id, revision: 2, approved: true }, editor);
		await startActClips(db, bucket, { campaignId: id }, editor, deps(fetcher));
		await refreshActJobs(db, bucket, id, editor, deps(fetcher));
		const saved = await saveRenderSettings(
			db,
			{
				id,
				revision: 3,
				settings: {
					acts: {
						transitions: { "act-2": "whip" },
						trims: { "act-3": 1.2 },
						texts: [
							{
								id: "a",
								lines: ["Spil live", "nu"],
								in: 0.5,
								out: 4,
								inAnim: "fade-up",
								outAnim: "fade",
							},
						],
						place: { reels: { textY: -0.1 } },
						closing: { background: "act-3", blur: 0.1, logoSize: 0.8 },
					},
				},
			},
			editor,
		);
		expect(saved.ok).toBe(true);

		const built = await buildActsSpecs(db, id, { forFiles: true });
		if (!built.ok) throw new Error(built.message);
		const reels = built.value[0];
		expect(reels.kind).toBe("acts");
		expect(reels.filename).toBe("speed-roulette_casinomoto_dk_osmm_reels.mp4");
		expect(reels.props.acts.map((a) => a.media.kind)).toEqual(
			Array(5).fill("video"),
		);
		expect(reels.props.acts[1].transition).toBe("whip");
		const third = reels.props.acts[2].media;
		expect(third.kind === "video" && third.start).toBe(1.2);
		// The closing as the person set it: act 3's still, nearly sharp.
		expect(reels.props.closing).toMatchObject({
			blur: 0.1,
			dim: 0.35,
			logoSize: 0.8,
		});
		expect(reels.props.closing.background?.url).not.toBe(
			reels.props.acts[0].media.url,
		);
		expect(reels.props.texts[0]).toMatchObject({
			copy: ["Spil live", "nu"],
			timing: { in: 0.5, out: 4, inAnim: "fade-up" },
			tweaks: { textY: -0.1 },
		});
		// Every file the props name is listed for the container.
		const named =
			JSON.stringify(reels.props)
				.match(/file:[^"]+/g)
				?.map((u) => u.slice(5)) ?? [];
		expect(named.length).toBeGreaterThan(5);
		expect(named.every((n) => reels.files[n])).toBe(true);

		// Without naming formats: every format of the version.
		const queued = await startActsRenders(db, { id }, editor, renderer);
		expect(queued.ok).toBe(true);
		expect(started).toEqual([id]);
		const rows = await db
			.prepare(
				"SELECT format_id, status, json_extract(spec, '$.kind') AS kind FROM campaign_renders WHERE campaign_id = ? ORDER BY created_at",
			)
			.bind(id)
			.all<{ format_id: string; status: string; kind: string }>();
		expect(rows.results).toEqual([
			{ format_id: "reels", status: "queued", kind: "acts" },
			{ format_id: "stories", status: "queued", kind: "acts" },
		]);
		expect((await getCampaign(db, id))?.campaign.channelChosen).toBe(true);
		// A format on its way isn't queued twice; one the version lacks is refused.
		const again = await startActsRenders(
			db,
			{ id, formats: ["reels"] },
			editor,
			renderer,
		);
		expect(again.ok).toBe(false);
		const square = await startActsRenders(
			db,
			{ id, formats: ["square"] },
			editor,
			renderer,
		);
		expect(square.ok).toBe(false);
	});
});
