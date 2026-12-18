import { beforeEach, describe, expect, it } from "vitest";
import proposal from "../../../manifests/legacy-of-dead.json";
import { createTestBucket, createTestD1 } from "../../../test/d1";
import { tinyMp4 } from "../../../test/mp4";
import { describeGaps } from "../db/asset-descriptions.server";
import { approvedManifest } from "../db/campaigns.server";
import { approveManifest, importProposal } from "../db/manifests.server";
import {
	accountRefused,
	CATCH_UP_TRIES,
	CLAIM_MS,
	claimVideo,
	describeClaimed,
	describeMotion,
	describeWaitingVideos,
	toSegments,
	VIDEO_MODEL,
	videoDescribeStatus,
} from "./motion-describe.server";

const editor = "member@example.com";
const now = "2026-10-14T00:00:00.000Z";
const gameId = "g-lod";
let db: D1Database;
let bucket: ReturnType<typeof createTestBucket>;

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
		// A new gameplay video the manifest doesn't know yet.
		db
			.prepare(
				`INSERT INTO motion_files (id, game_id, kind, display_label, object_key, original_filename,
					mime_type, byte_size, inline_playback, created_at, updated_at, updated_by, created_by)
				VALUES ('new', ?, 'raw', 'New', 'motion/new.mp4', 'new.mp4', 'video/mp4', 10, 1, ?, ?, ?, ?)`,
			)
			.bind(gameId, now, now, editor, editor),
	]);
	await bucket.put("motion/new.mp4", new Uint8Array(10));
	const draft = await importProposal(db, gameId, editor);
	if (!draft.ok) throw new Error(draft.message);
	await approveManifest(db, { id: draft.value.id, revision: 1 }, editor);
}

/** fal.ai: storage upload, then the video model's answer. */
function falVideo(output: string) {
	const calls: { url: string; body: unknown }[] = [];
	const fetcher = (async (url: string, init?: RequestInit) => {
		calls.push({
			url,
			body: typeof init?.body === "string" ? JSON.parse(init.body) : null,
		});
		if (url.startsWith("https://rest.fal.ai/storage/upload/initiate"))
			return Response.json({
				upload_url: "https://upload.fal.media/put/v",
				file_url: "https://v3.fal.media/files/video.mp4",
			});
		if (url === "https://upload.fal.media/put/v")
			return new Response(null, { status: 200 });
		if (url === `https://fal.run/${VIDEO_MODEL}`)
			return Response.json({ output });
		return new Response("unexpected", { status: 500 });
	}) as typeof fetch;
	return { fetcher, calls };
}

const answer = JSON.stringify({
	spins: [
		{
			spin_start: 1.2,
			reel_stops: [2.0, 2.4, 2.8, 3.2, 3.6],
			still_grid_end: 4.1,
			win: { start: 4.2, count_end: 7.0, amount: 1250, bet: 1, unit: "coins" },
			quality: 5,
		},
		// Broken: the win starts before the reels stop; the win is dropped.
		{
			spin_start: 9,
			reel_stops: [10, 10.5],
			still_grid_end: 11,
			win: { start: 9.5, count_end: 12, amount: 10, bet: 1, unit: "coins" },
		},
	],
	cautions: ["Demo text in the corner"],
});

beforeEach(async () => {
	db = createTestD1();
	bucket = createTestBucket();
	await seed();
});

describe("video descriptions", () => {
	it("turn the model's spins into segments that keep the manifest's rules", () => {
		const segments = toSegments(JSON.parse(answer).spins, 20);
		expect(segments).toHaveLength(2);
		expect(segments[0]).toMatchObject({
			start: 0.9,
			events: { spin_start: 1.2, reels_stop: 3.6, still_grid: [3.6, 4.1] },
			win: { start: 4.2, count_end: 7, amount: 1250 },
			quality: 5,
		});
		expect(segments[0].end).toBe(7.5);
		expect(segments[1].win).toBeUndefined();
	});

	it("are written by the video model, saved and added to the manifest", async () => {
		const { fetcher, calls } = falVideo(`\`\`\`json\n${answer}\n\`\`\``);
		const result = await describeMotion(
			db,
			bucket,
			"new",
			{ width: 1080, height: 1920, duration: 20 },
			editor,
			{ falKey: "fal", fetcher },
		);
		expect(result).toEqual({ ok: true, value: { spins: 2 } });
		const run = calls.find((c) => c.url.endsWith(VIDEO_MODEL));
		expect(run?.body).toMatchObject({
			video_url: "https://v3.fal.media/files/video.mp4",
		});
		const manifest = (await approvedManifest(db, gameId))?.body;
		const entry = manifest?.motion.find((m) => m.motionFileId === "new");
		expect(entry).toMatchObject({
			device: "mobile_portrait",
			width: 1080,
			height: 1920,
			duration: 20,
			cautions: ["Demo text in the corner"],
		});
		// The hand-written videos keep their entries and come first.
		expect(manifest?.motion.map((m) => m.motionFileId)).toEqual([
			...proposal.motion.map((m) => m.motionFileId),
			"new",
		]);
		// Nothing left to describe for this member.
		const gaps = await describeGaps(db, gameId, (by) => by === editor);
		expect(gaps.motionFileIds).toEqual([]);
	});

	it("say why when the model doesn't answer with spins", async () => {
		const { fetcher } = falVideo("I see a slot machine.");
		const result = await describeMotion(
			db,
			bucket,
			"new",
			{ width: 1920, height: 1080, duration: 20 },
			editor,
			{ falKey: "fal", fetcher },
		);
		expect(result.ok).toBe(false);
		expect(
			(
				await describeMotion(
					db,
					bucket,
					"new",
					{ width: 1920, height: 1080, duration: 20 },
					editor,
					{ falKey: "" },
				)
			).ok,
		).toBe(false);
	});

	it("list what a member may still describe", async () => {
		const gaps = await describeGaps(db, gameId, (by) => by === editor);
		// Their new video; the hand-written ones are described already.
		expect(gaps.motionFileIds).toEqual(["new"]);
		expect(gaps.hasProfile).toBe(true);
		const other = await describeGaps(db, gameId, (by) => by === "someone@else");
		expect(other.motionFileIds).toEqual([]);
	});
});

describe("describing a slot game's first video on the server", () => {
	const later = (minutes: number) => Date.parse(now) + minutes * 60 * 1000;
	const attempts = async (id: string) =>
		(
			await db
				.prepare("SELECT describe_attempts AS n FROM motion_files WHERE id = ?")
				.bind(id)
				.first<{ n: number }>()
		)?.n;
	/** The game as if none of its videos were described yet. */
	const undescribed = () =>
		db
			.prepare("DELETE FROM motion_descriptions WHERE game_id = ?")
			.bind(gameId)
			.run();
	/** Only the new video, whose file is in the bucket. */
	const onlyNew = () =>
		db
			.prepare("DELETE FROM motion_files WHERE game_id = ? AND id != 'new'")
			.bind(gameId)
			.run();

	it("describes a game's other videos too, not only its first (owner, 2026-10-26)", async () => {
		await bucket.put("motion/new.mp4", tinyMp4(1920, 1080, 20));
		const { fetcher } = falVideo(answer);
		const keys = { falKey: "fal", fetcher };
		expect(await describeWaitingVideos(db, bucket, keys, later(15))).toEqual([
			{ id: "new", ok: true },
		]);
		// Described videos are never sent again.
		expect(await describeWaitingVideos(db, bucket, keys, later(90))).toEqual(
			[],
		);
	});

	it("describes one video of a game with none, reading its size and length", async () => {
		await undescribed();
		await onlyNew();
		await bucket.put("motion/new.mp4", tinyMp4(1920, 1080, 20));
		// A second video of the same game, which waits.
		await db
			.prepare(
				`INSERT INTO motion_files (id, game_id, kind, display_label, object_key, original_filename,
					mime_type, byte_size, inline_playback, created_at, updated_at, updated_by)
				VALUES ('second', ?, 'raw', 'Second', 'motion/second.mp4', 'second.mp4', 'video/mp4', 10, 1, ?, ?, ?)`,
			)
			.bind(gameId, now, now, editor)
			.run();
		await bucket.put("motion/second.mp4", tinyMp4(1920, 1080, 20));
		const { fetcher } = falVideo(answer);
		const keys = { falKey: "fal", fetcher };
		// Not yet: the uploader's tab has ten minutes for its own videos.
		await db
			.prepare("UPDATE motion_files SET created_at = ? WHERE game_id = ?")
			.bind(new Date(later(10)).toISOString(), gameId)
			.run();
		expect(await describeWaitingVideos(db, bucket, keys, later(15))).toEqual(
			[],
		);
		const outcomes = await describeWaitingVideos(db, bucket, keys, later(25));
		// One video for the game, not all of them.
		expect(outcomes).toHaveLength(1);
		expect(outcomes[0].ok).toBe(true);
		// The other follows on the next run.
		expect(
			await describeWaitingVideos(db, bucket, keys, later(35)),
		).toMatchObject([{ ok: true }]);
		const described = await db
			.prepare(
				"SELECT count(*) AS n FROM motion_descriptions WHERE game_id = ?",
			)
			.bind(gameId)
			.first<{ n: number }>();
		expect(described?.n).toBe(2);
	});

	it("leaves live casino games, and videos over the size limit", async () => {
		await undescribed();
		const { fetcher } = falVideo(answer);
		const keys = { falKey: "fal", fetcher };
		await db
			.prepare("UPDATE games SET category = 'live' WHERE id = ?")
			.bind(gameId)
			.run();
		expect(await describeWaitingVideos(db, bucket, keys, later(15))).toEqual(
			[],
		);
		await db.batch([
			db
				.prepare("UPDATE games SET category = 'slot' WHERE id = ?")
				.bind(gameId),
			db
				.prepare("UPDATE motion_files SET byte_size = ? WHERE game_id = ?")
				.bind(200 * 1024 * 1024, gameId),
		]);
		expect(await describeWaitingVideos(db, bucket, keys, later(15))).toEqual(
			[],
		);
	});

	it("tries a failing video a few times, half an hour apart", async () => {
		await undescribed();
		await db
			.prepare("DELETE FROM motion_files WHERE game_id = ? AND id != 'new'")
			.bind(gameId)
			.run();
		await bucket.put("motion/new.mp4", tinyMp4(1080, 1920, 20));
		const { fetcher } = falVideo("I see a slot machine.");
		const keys = { falKey: "fal", fetcher };
		expect(
			await describeWaitingVideos(db, bucket, keys, later(15)),
		).toMatchObject([{ id: "new", ok: false }]);
		expect(await attempts("new")).toBe(1);
		expect(await describeWaitingVideos(db, bucket, keys, later(30))).toEqual(
			[],
		);
		await describeWaitingVideos(db, bucket, keys, later(50));
		await describeWaitingVideos(db, bucket, keys, later(90));
		expect(await attempts("new")).toBe(3);
		expect(await describeWaitingVideos(db, bucket, keys, later(200))).toEqual(
			[],
		);
	});

	it("counts no try when fal refuses the account", async () => {
		await undescribed();
		await onlyNew();
		await bucket.put("motion/new.mp4", tinyMp4(1920, 1080, 20));
		const locked = (async () =>
			Response.json(
				{ detail: "User is locked. Reason: Exhausted balance." },
				{ status: 403 },
			)) as unknown as typeof fetch;
		const outcomes = await describeWaitingVideos(
			db,
			bucket,
			{ falKey: "fal", fetcher: locked },
			later(15),
		);
		// The run stops at the first refusal.
		expect(outcomes).toHaveLength(1);
		expect(accountRefused(outcomes[0].message ?? "")).toBe(true);
		const { results } = await db
			.prepare(
				"SELECT describe_attempts AS n FROM motion_files WHERE game_id = ?",
			)
			.bind(gameId)
			.all<{ n: number }>();
		expect(results.every((r) => r.n === 0)).toBe(true);
	});
});

describe("claiming a video so it is described once", () => {
	const at = (minutes: number) => Date.parse(now) + minutes * 60 * 1000;
	const row = () =>
		db
			.prepare(
				"SELECT describe_attempts AS n, describe_attempted_at AS at FROM motion_files WHERE id = 'new'",
			)
			.first<{ n: number; at: string | null }>();

	it("lets one of two pages opened at once take it", async () => {
		const claims = await Promise.all([
			claimVideo(db, "new", at(1)),
			claimVideo(db, "new", at(1)),
		]);
		expect(claims.filter(Boolean)).toHaveLength(1);
		expect((await videoDescribeStatus(db, gameId, at(2)))[0]).toEqual({
			id: "new",
			state: "describing",
		});
		// Free again once the claim runs out (a tab closed mid-run).
		expect(await claimVideo(db, "new", at(5))).toBe(false);
		expect(await claimVideo(db, "new", at(1 + CLAIM_MS / 60000 + 1))).toBe(
			true,
		);
	});

	it("doesn't describe a video another run is describing", async () => {
		await bucket.put("motion/new.mp4", tinyMp4(1920, 1080, 20));
		const { fetcher, calls } = falVideo(answer);
		expect(await claimVideo(db, "new", at(1))).toBe(true);
		const run = await describeClaimed(
			db,
			bucket,
			"new",
			null,
			editor,
			{ falKey: "fal", fetcher },
			{ now: at(2) },
		);
		expect(run).toEqual({ claimed: false });
		expect(calls).toHaveLength(0);
	});

	it("describes it, and leaves nothing to claim", async () => {
		await bucket.put("motion/new.mp4", tinyMp4(1920, 1080, 20));
		const { fetcher } = falVideo(answer);
		const run = await describeClaimed(
			db,
			bucket,
			"new",
			null,
			editor,
			{ falKey: "fal", fetcher },
			{ now: at(1) },
		);
		expect(run).toEqual({
			claimed: true,
			result: { ok: true, value: { spins: 2 } },
		});
		expect(await videoDescribeStatus(db, gameId, at(2))).toEqual([]);
		expect(await claimVideo(db, "new", at(60))).toBe(false);
	});

	it("frees a failed run at once, and stops after a few tries unless a person retries", async () => {
		const { fetcher } = falVideo("I see a slot machine.");
		const keys = { falKey: "fal", fetcher };
		const meta = { width: 1920, height: 1080, duration: 20 };
		for (let i = 0; i < CATCH_UP_TRIES; i++) {
			const run = await describeClaimed(db, bucket, "new", meta, editor, keys, {
				now: at(i),
			});
			expect(run.claimed && run.result.ok).toBe(false);
			// Shown as failed straight away, not as "describing".
			expect((await videoDescribeStatus(db, gameId, at(i)))[0].state).toBe(
				i + 1 < CATCH_UP_TRIES ? "waiting" : "gave_up",
			);
		}
		expect((await row())?.n).toBe(CATCH_UP_TRIES);
		expect(await claimVideo(db, "new", at(10))).toBe(false);
		expect(await claimVideo(db, "new", at(10), { retry: true })).toBe(true);
	});

	it("takes back the try when fal refuses the account", async () => {
		const locked = (async () =>
			Response.json(
				{ detail: "User is locked. Reason: Exhausted balance." },
				{ status: 403 },
			)) as unknown as typeof fetch;
		const run = await describeClaimed(
			db,
			bucket,
			"new",
			{ width: 1920, height: 1080, duration: 20 },
			editor,
			{ falKey: "fal", fetcher: locked },
			{ now: at(1) },
		);
		expect(run.claimed).toBe(true);
		expect((await row())?.n).toBe(0);
	});
});
