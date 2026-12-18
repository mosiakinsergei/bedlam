import { z } from "zod";
import {
	type ManifestMotion,
	type ManifestSegment,
	manifestSegment,
} from "#/features/manifest/schema";
import { fail, ok, type Result } from "#/lib/result";
import * as fal from "../ai/fal.server";
import { parseJsonReply, UpstreamError } from "../ai/openrouter.server";
import * as repo from "../db/asset-descriptions.server";
import { probeMp4 } from "../storage/mp4";

/**
 * Gameplay videos describe themselves after upload: a video model watches
 * the recording (through fal.ai's storage, as the wide reframe does) and
 * lists every spin with its reel stops and win. The answer becomes the
 * video's manifest entry, checked against the manifest's rules; spins that
 * don't fit them are left out.
 */

export const VIDEO_MODEL = "fal-ai/video-understanding";
/** Most bytes sent to the video model (fal's storage takes the file). */
const MAX_VIDEO_BYTES = 120 * 1024 * 1024;
const PLAYABLE = new Set(["video/mp4", "video/webm"]);

const num = z.coerce.number().finite().min(0);
const spin = z.object({
	spin_start: num,
	reel_stops: z.array(num).min(1).max(8),
	still_grid_end: num.optional(),
	quality: z.coerce.number().int().min(1).max(5).optional(),
	win: z
		.object({
			start: num,
			count_end: num,
			amount: z.coerce.number().positive(),
			bet: z.coerce.number().positive(),
			unit: z.enum(["coins", "currency"]).catch("coins"),
		})
		.nullable()
		.optional(),
	notes: z.string().max(500).optional(),
});
const reply = z.object({
	spins: z.array(spin).max(50),
	cautions: z.array(z.string().trim().min(1).max(300)).max(10).default([]),
});

export function videoPrompt(game: string, duration: number) {
	return `This is a gameplay recording of the online slot "${game}", ${duration.toFixed(1)} seconds long. Find every complete spin. Times are seconds from the start of the video, with one decimal.
For each spin:
- spin_start: the reels start moving.
- reel_stops: when each reel column settles, left to right.
- still_grid_end: until when the stopped reels stay still before the win presentation or the next spin.
- win: when the spin pays a win shown on screen: start (the win presentation starts), count_end (the win counter reaches its final amount), amount and bet as the numbers shown, unit "coins" or "currency". null when there is no win.
- quality: 1-5, how good the spin is for an ad (5 = a big, exciting win).
Also list cautions: anything an ad must crop or avoid (balance or bet bars, demo or fun-play text, watermarks, menus).
Answer with JSON only: {"spins": [{"spin_start": number, "reel_stops": [number], "still_grid_end": number, "win": {"start": number, "count_end": number, "amount": number, "bet": number, "unit": "coins"} | null, "quality": number, "notes": string}], "cautions": [string]}`;
}

/** The video model's spins as manifest segments; ones that break the rules go. */
export function toSegments(
	spins: z.infer<typeof spin>[],
	duration: number,
): ManifestSegment[] {
	const clamp = (t: number) => Math.min(duration, Math.max(0, t));
	const round = (t: number) => Math.round(t * 10) / 10;
	const out: ManifestSegment[] = [];
	for (const s of spins) {
		const reelStops = s.reel_stops.map((t) => round(clamp(t)));
		const reelsStop = Math.max(...reelStops);
		const spinStart = round(clamp(Math.min(s.spin_start, ...reelStops)));
		const stillEnd = round(
			clamp(Math.max(s.still_grid_end ?? reelsStop + 0.5, reelsStop + 0.1)),
		);
		const win =
			s.win && s.win.start >= reelsStop
				? {
						start: round(clamp(s.win.start)),
						count_end: round(clamp(Math.max(s.win.count_end, s.win.start))),
						amount: s.win.amount,
						bet: s.win.bet,
						unit: s.win.unit,
					}
				: undefined;
		const segment = {
			start: round(Math.max(0, spinStart - 0.3)),
			end: round(clamp(Math.max(stillEnd, win?.count_end ?? 0) + 0.5)),
			quality: s.quality ?? (win ? 4 : 2),
			events: {
				spin_start: spinStart,
				reel_stops: reelStops,
				reels_stop: reelsStop,
				still_grid: [reelsStop, stillEnd] as [number, number],
			},
			...(win ? { win } : {}),
			...(s.notes?.trim() ? { notes: s.notes.trim().slice(0, 500) } : {}),
		};
		const checked = manifestSegment.safeParse(segment);
		if (checked.success) out.push(checked.data);
	}
	return out.sort((a, b) => a.start - b.start);
}

export interface VideoMeta {
	width: number;
	height: number;
	duration: number;
}

/**
 * Describes one gameplay video and saves it as its manifest entry (source
 * "ai"), then rebuilds the game's manifest. `meta` comes from the uploader's
 * browser, which reads the video's size and length; without it (the
 * scheduled catch-up) they are read from the MP4 itself.
 */
export async function describeMotion(
	db: D1Database,
	bucket: R2Bucket,
	motionFileId: string,
	given: VideoMeta | null,
	editor: string,
	keys: { falKey: string; fetcher?: typeof fetch },
): Promise<Result<{ spins: number }>> {
	if (!keys.falKey)
		return fail(
			"upstream",
			"Describing videos needs the FAL_KEY secret on the Worker.",
		);
	const file = await db
		.prepare(
			`SELECT f.id, f.game_id, f.object_key, f.original_filename, f.mime_type, f.byte_size, g.name
			FROM motion_files f JOIN games g ON g.id = f.game_id WHERE f.id = ?`,
		)
		.bind(motionFileId)
		.first<{
			id: string;
			game_id: string;
			object_key: string;
			original_filename: string;
			mime_type: string;
			byte_size: number;
			name: string;
		}>();
	if (!file) return fail("not_found", "The video is gone.");
	if (!PLAYABLE.has(file.mime_type))
		return fail("validation", "Only MP4 and WebM videos are described.");
	if (file.byte_size > MAX_VIDEO_BYTES)
		return fail("validation", "The video is too large to describe.");
	const object = await bucket.get(file.object_key);
	if (!object) return fail("not_found", "The stored video is missing.");
	const bytes = await object.arrayBuffer();
	const probed = given ? null : probeMp4(new Uint8Array(bytes));
	const meta: VideoMeta | null =
		given ??
		(probed
			? { width: probed.width, height: probed.height, duration: probed.seconds }
			: null);
	if (!meta)
		return fail(
			"validation",
			"The video's size and length can't be read here; the game page reads them when it is opened.",
		);
	let parsed: z.infer<typeof reply> | null = null;
	try {
		const videoUrl = await fal.upload(
			keys.falKey,
			bytes,
			file.mime_type,
			`gameplay-${file.id}.${file.mime_type === "video/webm" ? "webm" : "mp4"}`,
			keys.fetcher,
		);
		for (let attempt = 0; attempt < 2 && !parsed; attempt++) {
			const output = await fal.runText(
				keys.falKey,
				VIDEO_MODEL,
				{
					video_url: videoUrl,
					prompt: videoPrompt(file.name, meta.duration),
					detailed_analysis: true,
				},
				keys.fetcher,
			);
			try {
				const answer = reply.safeParse(parseJsonReply(output));
				if (answer.success) parsed = answer.data;
			} catch {
				// Not JSON: ask once more.
			}
		}
	} catch (error) {
		if (error instanceof UpstreamError) return fail("upstream", error.message);
		throw error;
	}
	if (!parsed)
		return fail(
			"upstream",
			"The video model didn't answer with the spins. Try again.",
		);
	const body: ManifestMotion = {
		motionFileId: file.id,
		file: file.original_filename,
		device: meta.height > meta.width ? "mobile_portrait" : "desktop",
		width: Math.round(meta.width),
		height: Math.round(meta.height),
		fps: 30,
		duration: Math.round(meta.duration * 10) / 10,
		segments: toSegments(parsed.spins, meta.duration),
		cautions: parsed.cautions,
	};
	const saved = await repo.saveMotionDescription(
		db,
		{ motionFileId: file.id, body, source: "ai", model: VIDEO_MODEL },
		editor,
	);
	if (!saved.ok) return saved;
	const built = await repo.materializeManifest(db, file.game_id, editor);
	if (!built.ok) return built;
	return ok({ spins: body.segments.length });
}

/** Videos the catch-up job describes per run; each takes a minute or two. */
const CATCH_UP_PER_RUN = 4;
/** How long after upload the uploader's own tab has to describe a video. */
const CATCH_UP_AFTER_MS = 10 * 60 * 1000;
/** Tries per video on their own (the game page and the catch-up), at least this far apart. */
export const CATCH_UP_TRIES = 3;
const CATCH_UP_RETRY_MS = 30 * 60 * 1000;
/**
 * How long a claimed video is one run's to describe. A run takes a minute
 * or two; one whose tab closed or whose Worker stopped frees it after this.
 */
export const CLAIM_MS = 15 * 60 * 1000;

/**
 * fal refusing the account itself (out of balance, a bad key) rather than
 * this video: the run stops and no try is counted.
 */
export const accountRefused = (message: string) =>
	/\((401|402|403)\)|locked|balance/i.test(message);

/** SQL for a gameplay video that can be described: MP4 or WebM, within the size limit. */
const describableVideoSql = (f: string) =>
	`${f}.kind IN ('raw', 'edited') AND ${f}.download_only = 0
	AND ${f}.mime_type IN ('video/mp4', 'video/webm') AND ${f}.byte_size <= ${MAX_VIDEO_BYTES}`;

/**
 * Takes an undescribed video for one run, so the game page open in several
 * tabs, the uploader and the catch-up job never describe it twice at once
 * (owner, 2026-10-26). One conditional UPDATE: D1 runs it alone, so only
 * one caller sees the row change. It counts a try; a video tried
 * CATCH_UP_TRIES times is taken only on a person's retry (`retry`).
 */
export async function claimVideo(
	db: D1Database,
	motionFileId: string,
	now = Date.now(),
	{ retry = false } = {},
) {
	const result = await db
		.prepare(
			`UPDATE motion_files SET describe_attempts = describe_attempts + 1, describe_attempted_at = ?
			WHERE id = ? AND (describe_attempted_at IS NULL OR describe_attempted_at < ?)
				AND (? OR describe_attempts < ?)
				AND NOT EXISTS (SELECT 1 FROM motion_descriptions d WHERE d.motion_file_id = motion_files.id)`,
		)
		.bind(
			new Date(now).toISOString(),
			motionFileId,
			new Date(now - CLAIM_MS).toISOString(),
			retry ? 1 : 0,
			CATCH_UP_TRIES,
		)
		.run();
	return (result.meta.changes ?? 0) === 1;
}

/**
 * Frees a claim whose run failed, so the page shows the failure at once
 * rather than "describing" until the claim runs out: the try's time moves
 * back past CLAIM_MS. `refund` takes the try back (fal refused the account).
 */
async function releaseVideo(
	db: D1Database,
	motionFileId: string,
	now: number,
	refund: boolean,
) {
	await db
		.prepare(
			`UPDATE motion_files SET describe_attempted_at = ?,
				describe_attempts = MAX(0, describe_attempts - ?) WHERE id = ?`,
		)
		.bind(
			new Date(now - CLAIM_MS - 1000).toISOString(),
			refund ? 1 : 0,
			motionFileId,
		)
		.run();
}

/**
 * Claims a video and describes it. `claimed: false` when another run has
 * it, it is described already, or it ran out of tries (without `retry`).
 */
export async function describeClaimed(
	db: D1Database,
	bucket: R2Bucket,
	motionFileId: string,
	meta: VideoMeta | null,
	editor: string,
	keys: { falKey: string; fetcher?: typeof fetch },
	{ now = Date.now(), retry = false } = {},
): Promise<
	{ claimed: false } | { claimed: true; result: Result<{ spins: number }> }
> {
	if (!(await claimVideo(db, motionFileId, now, { retry })))
		return { claimed: false };
	let result: Result<{ spins: number }>;
	try {
		result = await describeMotion(db, bucket, motionFileId, meta, editor, keys);
	} catch (error) {
		await releaseVideo(db, motionFileId, now, false);
		throw error;
	}
	if (!result.ok)
		await releaseVideo(db, motionFileId, now, accountRefused(result.message));
	return { claimed: true, result };
}

export type VideoDescribeState = "waiting" | "describing" | "gave_up";

/**
 * The game's gameplay videos with no description yet, any member's, and
 * where each stands: being described now (claimed), waiting for a run, or
 * tried CATCH_UP_TRIES times without an answer.
 */
export async function videoDescribeStatus(
	db: D1Database,
	gameId: string,
	now = Date.now(),
) {
	const { results } = await db
		.prepare(
			`SELECT f.id, f.describe_attempts, f.describe_attempted_at FROM motion_files f
			LEFT JOIN motion_descriptions d ON d.motion_file_id = f.id
			WHERE f.game_id = ? AND d.motion_file_id IS NULL AND ${describableVideoSql("f")}
			ORDER BY f.created_at, f.id`,
		)
		.bind(gameId)
		.all<{
			id: string;
			describe_attempts: number;
			describe_attempted_at: string | null;
		}>();
	const since = new Date(now - CLAIM_MS).toISOString();
	return results.map((r) => ({
		id: r.id,
		state: (r.describe_attempted_at && r.describe_attempted_at >= since
			? "describing"
			: r.describe_attempts >= CATCH_UP_TRIES
				? "gave_up"
				: "waiting") as VideoDescribeState,
	}));
}

/**
 * The scheduled catch-up: every gameplay video of a slot game left without
 * a description (an import, or an upload whose tab closed) gets described,
 * so campaigns can pick its winning moments. The game page starts the same
 * work when someone opens it (owner, 2026-10-26: describing happens on its
 * own, with no button). Live casino games have no spins and are left
 * alone. MP4 within the size limit only (the server reads its size and
 * length), one video per game per run, a few per run, each video tried a
 * few times at most.
 */
export async function describeWaitingVideos(
	db: D1Database,
	bucket: R2Bucket,
	keys: { falKey: string; fetcher?: typeof fetch },
	now = Date.now(),
) {
	if (!keys.falKey) return [];
	const { results } = await db
		.prepare(
			`SELECT id FROM (
				SELECT f.id, f.created_at, ROW_NUMBER() OVER (
					PARTITION BY f.game_id ORDER BY f.describe_attempts, f.created_at
				) AS pick
				FROM motion_files f JOIN games g ON g.id = f.game_id
				WHERE g.category = 'slot' AND g.archived_at IS NULL
					AND ${describableVideoSql("f")} AND f.mime_type = 'video/mp4'
					AND f.created_at < ?
					AND f.describe_attempts < ?
					AND (f.describe_attempted_at IS NULL OR f.describe_attempted_at < ?)
					AND NOT EXISTS (SELECT 1 FROM motion_descriptions d WHERE d.motion_file_id = f.id)
			) WHERE pick = 1 ORDER BY created_at LIMIT ?`,
		)
		.bind(
			new Date(now - CATCH_UP_AFTER_MS).toISOString(),
			CATCH_UP_TRIES,
			// A failed try is stored CLAIM_MS earlier (releaseVideo).
			new Date(now - CATCH_UP_RETRY_MS - CLAIM_MS).toISOString(),
			CATCH_UP_PER_RUN,
		)
		.all<{ id: string }>();
	const outcomes: { id: string; ok: boolean; message?: string }[] = [];
	for (const { id } of results) {
		const run = await describeClaimed(db, bucket, id, null, "automatic", keys, {
			now,
		});
		// The game page took it in the meantime.
		if (!run.claimed) continue;
		const { result } = run;
		outcomes.push(
			result.ok ? { id, ok: true } : { id, ok: false, message: result.message },
		);
		if (!result.ok && accountRefused(result.message)) break;
	}
	return outcomes;
}
