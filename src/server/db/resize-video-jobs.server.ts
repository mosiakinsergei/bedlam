import {
	VIDEO_MODELS,
	type VideoFormat,
} from "#/features/resizer/video-models";
import { fail, ok, type Result } from "#/lib/result";
import * as fal from "../ai/fal.server";
import { UpstreamError } from "../ai/openrouter.server";
import { bestEffortDelete, stage, unstage } from "../storage/assets.server";
import type { AiDeps } from "./campaigns.server";
import { isMissingSchema, newId, nowIso } from "./util.server";

/**
 * Painting a Resizer video out to PSMM's 4:5 and 1:1 with AI (step 3):
 * every model the person ticks runs as a fal.ai queue request; the page and
 * the cron trigger check them and copy finished videos into R2. Nothing is
 * picked for the person. The render draws the untouched upload over the
 * picked one (see ResizeVideo).
 */

/** Long videos take a while: a request still waiting after this is cancelled. */
const LIMIT_MS = 45 * 60 * 1000;
/** Kept a resize's own: the most results per format. */
const MAX_PER_FORMAT = 12;
const RESULT_EXT: Record<string, string> = {
	"video/mp4": "mp4",
	"video/webm": "webm",
};
const MAX_RESULT_BYTES = 2 * 1024 * 1024 * 1024;

export type VideoJobStatus = "queued" | "running" | "done" | "failed";

interface JobRow {
	id: string;
	resize_id: string;
	format_id: VideoFormat;
	model: string;
	aspect: string;
	status: VideoJobStatus;
	status_url: string | null;
	response_url: string | null;
	error: string | null;
	object_key: string | null;
	mime_type: string | null;
	byte_size: number | null;
	created_at: string;
	created_by: string;
}

export interface VideoJobView {
	id: string;
	formatId: VideoFormat;
	model: string;
	aspect: string;
	status: VideoJobStatus;
	error: string | null;
	mediaUrl: string | null;
	createdAt: string;
	createdBy: string;
}

const view = (r: JobRow): VideoJobView => ({
	id: r.id,
	formatId: r.format_id,
	model: r.model,
	aspect: r.aspect,
	status: r.status,
	error: r.error,
	mediaUrl: r.object_key ? `/media/resize-video-jobs/${r.id}` : null,
	createdAt: r.created_at,
	createdBy: r.created_by,
});

const jobsOf = (db: D1Database, resizeId: string) =>
	db
		.prepare(
			"SELECT * FROM resize_video_jobs WHERE resize_id = ? ORDER BY created_at DESC",
		)
		.bind(resizeId)
		.all<JobRow>()
		.then((r) => r.results);

/** The resize's painted-out videos, newest first; none before migration 0055. */
export async function listVideoJobs(
	db: D1Database,
	resizeId: string,
): Promise<VideoJobView[]> {
	try {
		return (await jobsOf(db, resizeId)).map(view);
	} catch (error) {
		if (isMissingSchema(error)) return [];
		throw error;
	}
}

/** A finished job the resize owns, for its layout and its specs. */
export async function doneVideoJob(
	db: D1Database,
	resizeId: string,
	jobId: string,
) {
	return db
		.prepare(
			"SELECT * FROM resize_video_jobs WHERE id = ? AND resize_id = ? AND status = 'done'",
		)
		.bind(jobId, resizeId)
		.first<JobRow>();
}

export async function getVideoJobFile(db: D1Database, id: string) {
	return db
		.prepare(
			"SELECT object_key, mime_type FROM resize_video_jobs WHERE id = ? AND status = 'done'",
		)
		.bind(id)
		.first<{ object_key: string; mime_type: string }>();
}

/**
 * Sends the upload to every model asked for, for one format. A model that
 * can't take it (too long) is said so beside the ones that started.
 */
export async function startVideoExpansion(
	db: D1Database,
	bucket: R2Bucket,
	input: { id: string; format: VideoFormat; models: string[] },
	editor: string,
	deps: AiDeps,
): Promise<Result<{ started: number; skipped: string[] }>> {
	if (!deps.falKey)
		return fail(
			"upstream",
			"Expanding videos isn't set up: add the FAL_KEY secret to the Worker.",
		);
	const row = await db
		.prepare(
			"SELECT id, kind, object_key, mime_type, duration_ms FROM resizes WHERE id = ?",
		)
		.bind(input.id)
		.first<{
			id: string;
			kind: string;
			object_key: string;
			mime_type: string;
			duration_ms: number | null;
		}>();
	if (!row) return fail("not_found", "Resize not found.");
	if (row.kind !== "video")
		return fail("validation", "Stills are expanded with Expand with AI.");
	const models = VIDEO_MODELS.filter((m) => input.models.includes(m.id));
	if (models.length === 0) return fail("validation", "Pick a model.");
	const jobs = await jobsOf(db, row.id);
	const ofFormat = jobs.filter((j) => j.format_id === input.format);
	if (ofFormat.some((j) => j.status === "queued" || j.status === "running"))
		return fail(
			"validation",
			"This format is being painted out already. Wait for it to finish.",
		);
	if (ofFormat.length + models.length > MAX_PER_FORMAT)
		return fail(
			"validation",
			`That's the full set: a format keeps ${MAX_PER_FORMAT} painted-out videos at most. Pick one of these.`,
		);
	const seconds = (row.duration_ms ?? 0) / 1000;
	const skipped: string[] = [];
	const usable = models.filter((m) => {
		if (seconds > m.maxSeconds) {
			skipped.push(
				`${m.name} takes videos up to ${m.maxSeconds} seconds; this one is ${Math.round(seconds)}.`,
			);
			return false;
		}
		return true;
	});
	if (usable.length === 0)
		return fail("validation", skipped.join(" "), skipped);
	const object = await bucket.get(row.object_key);
	if (!object) return fail("not_found", "The video can't be read.");
	let started = 0;
	try {
		const videoUrl = await fal.upload(
			deps.falKey,
			object,
			row.mime_type,
			`resize-${row.id}.${row.mime_type === "video/webm" ? "webm" : "mp4"}`,
			deps.fetcher,
		);
		for (const model of usable) {
			const aspect = model.aspect[input.format];
			const now = nowIso();
			try {
				const submission = await fal.submit(
					deps.falKey,
					model.id,
					{ video_url: videoUrl, ...model.input(aspect, seconds) },
					deps.fetcher,
				);
				await db
					.prepare(
						`INSERT INTO resize_video_jobs (id, resize_id, format_id, model, aspect, status,
							status_url, response_url, created_at, created_by, updated_at)
						VALUES (?, ?, ?, ?, ?, 'queued', ?, ?, ?, ?, ?)`,
					)
					.bind(
						newId(),
						row.id,
						input.format,
						model.id,
						aspect,
						submission.statusUrl,
						submission.responseUrl,
						now,
						editor,
						now,
					)
					.run();
				started++;
			} catch (error) {
				if (!(error instanceof UpstreamError)) throw error;
				skipped.push(`${model.name}: ${error.message}`);
			}
		}
	} catch (error) {
		if (error instanceof UpstreamError) return fail("upstream", error.message);
		throw error;
	}
	if (started === 0) return fail("upstream", skipped.join(" "), skipped);
	return ok({ started, skipped });
}

async function finish(
	db: D1Database,
	id: string,
	status: "failed",
	error: string,
) {
	await db
		.prepare(
			"UPDATE resize_video_jobs SET status = ?, error = ?, updated_at = ? WHERE id = ?",
		)
		.bind(status, error.slice(0, 1000), nowIso(), id)
		.run();
}

/**
 * Checks the resize's requests and copies finished videos into R2,
 * streamed (they can be large). Called by the page while anything runs,
 * and by the cron trigger.
 */
export async function refreshVideoJobs(
	db: D1Database,
	bucket: R2Bucket,
	resizeId: string,
	deps: AiDeps,
): Promise<Result> {
	if (!deps.falKey) return ok();
	const fetcher = deps.fetcher ?? fetch;
	let jobs: JobRow[];
	try {
		jobs = await jobsOf(db, resizeId);
	} catch (error) {
		if (isMissingSchema(error)) return ok();
		throw error;
	}
	for (const job of jobs.filter(
		(j) => j.status === "queued" || j.status === "running",
	)) {
		if (!job.status_url || !job.response_url) {
			await finish(db, job.id, "failed", "Lost track of this request.");
			continue;
		}
		try {
			const state = await fal.status(deps.falKey, job.status_url, fetcher);
			if (state === "queued" || state === "running") {
				if (Date.now() - Date.parse(job.created_at) > LIMIT_MS) {
					await fal.cancel(deps.falKey, job.status_url, fetcher);
					await finish(
						db,
						job.id,
						"failed",
						"The model took longer than 45 minutes, so it was stopped. Try again.",
					);
					continue;
				}
				if (state !== job.status)
					await db
						.prepare(
							"UPDATE resize_video_jobs SET status = ?, updated_at = ? WHERE id = ?",
						)
						.bind(state, nowIso(), job.id)
						.run();
				continue;
			}
			const outcome = await fal.result(deps.falKey, job.response_url, fetcher);
			if ("error" in outcome) {
				await finish(db, job.id, "failed", outcome.error);
				continue;
			}
			const file = await fetcher(outcome.fileUrl);
			const mime = (file.headers.get("content-type") ?? "")
				.split(";")[0]
				.trim();
			const ext = RESULT_EXT[mime];
			const length = Number(file.headers.get("content-length") ?? "0");
			if (!file.ok || !ext || !file.body) {
				await finish(
					db,
					job.id,
					"failed",
					`Unexpected result file (${mime || file.status}).`,
				);
				continue;
			}
			if (length > MAX_RESULT_BYTES) {
				await finish(db, job.id, "failed", "The result file is too large.");
				continue;
			}
			const key = `resizes/${resizeId}/expanded/${job.id}.${ext}`;
			await stage(db, key, "resize video pending").run();
			let size: number;
			try {
				if (length > 0 && typeof FixedLengthStream !== "undefined") {
					// Streamed with its length, so R2 takes it without buffering.
					const { readable, writable } = new FixedLengthStream(length);
					const [, stored] = await Promise.all([
						file.body.pipeTo(writable),
						bucket.put(key, readable, { httpMetadata: { contentType: mime } }),
					]);
					size = stored?.size ?? length;
				} else {
					const bytes = new Uint8Array(await file.arrayBuffer());
					if (bytes.byteLength === 0) throw new UpstreamError("Empty result.");
					await bucket.put(key, bytes, { httpMetadata: { contentType: mime } });
					size = bytes.byteLength;
				}
			} catch (error) {
				await bestEffortDelete(db, bucket, [key]);
				if (error instanceof UpstreamError) {
					await finish(db, job.id, "failed", error.message);
					continue;
				}
				throw error;
			}
			await db.batch([
				db
					.prepare(
						`UPDATE resize_video_jobs SET status = 'done', error = NULL, object_key = ?, mime_type = ?,
							byte_size = ?, updated_at = ? WHERE id = ?`,
					)
					.bind(key, mime, size, nowIso(), job.id),
				unstage(db, key),
			]);
		} catch (error) {
			if (error instanceof UpstreamError) {
				// A failed check is tried again next time; the limit stops it.
				console.error("resize video check failed", job.id, error.message);
				continue;
			}
			throw error;
		}
	}
	return ok();
}

/** Resizes with a request in flight, for the cron trigger. */
export async function resizesWithVideoJobs(
	db: D1Database,
	limit: number,
): Promise<string[]> {
	try {
		const { results } = await db
			.prepare(
				"SELECT DISTINCT resize_id FROM resize_video_jobs WHERE status IN ('queued', 'running') LIMIT ?",
			)
			.bind(limit)
			.all<{ resize_id: string }>();
		return results.map((r) => r.resize_id);
	} catch (error) {
		if (isMissingSchema(error)) return [];
		throw error;
	}
}

/** The R2 objects of a resize's painted-out videos, when it is deleted. */
export async function videoJobKeys(db: D1Database, resizeId: string) {
	try {
		const { results } = await db
			.prepare(
				"SELECT object_key FROM resize_video_jobs WHERE resize_id = ? AND object_key IS NOT NULL",
			)
			.bind(resizeId)
			.all<{ object_key: string }>();
		return results.map((r) => r.object_key);
	} catch (error) {
		if (isMissingSchema(error)) return [];
		throw error;
	}
}
