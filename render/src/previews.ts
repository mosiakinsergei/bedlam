import { DurableObject } from "cloudflare:workers";
import { Container, getContainer } from "@cloudflare/containers";
import { type AeCopyState, aeCopyKey } from "../../src/render/ae-copy";

/**
 * WebM previews of uploaded MOV files (owner, 2026-10-22). The Games Library
 * Worker marks a QuickTime upload `preview_status = 'pending'` in
 * `motion_files` and calls `startPreviews()`; the cron wakes the runner too.
 * One PreviewRunner works through the queue on alarms, one file at a time:
 * it copies the original from R2 into the ffmpeg container, polls the
 * conversion, stores the WebM in R2 (staged in `storage_orphans` until the
 * row points at it) and marks the row ready, or failed after the error or
 * the third interruption. The original is never touched.
 *
 * The same runner and container make After Effects copies of WebM footage
 * (`convertForAe`, owner 2026-10-23): AE imports neither WebM nor VP9's
 * alpha. Those are queued in this object's storage, not in D1, ahead of
 * MOV previews because someone is waiting on an export; the copy goes to
 * R2 beside the original (`aeCopyKey`), staged until it is stored.
 */

export interface PreviewEnv {
	DB: D1Database;
	MEDIA: R2Bucket;
	PREVIEW_CONTAINER: DurableObjectNamespace<PreviewContainer>;
	PREVIEW_RUNNER: DurableObjectNamespace<PreviewRunner>;
}

export class PreviewContainer extends Container<PreviewEnv> {
	defaultPort = 8080;
	// The runner polls every few seconds while it works, which keeps the
	// instance awake; idle, it sleeps soon after.
	sleepAfter = "10m";
	enableInternet = false;
}

/** The one runner (a single queue for the whole library). */
export const PREVIEW_RUNNER_NAME = "mov-previews";
const CONTAINER = "ffmpeg";
const ORIGIN = "http://preview.container";
/** Must match SERVER_VERSION in ../preview/server.mjs. */
const PREVIEW_SERVER_VERSION = "2";
const POLL_MS = 10_000;
const RETRY_MS = 30_000;
/** A 5 GiB screencast converts well within this on 4 vCPUs. */
const CONVERT_TIMEOUT_MS = 4 * 60 * 60 * 1000;
/** Interrupted tries (container restarts, copy failures) before giving up. */
const MAX_ATTEMPTS = 3;
/** An After Effects copy is a short clip; a long gameplay WebM takes longer. */
const AE_TIMEOUT_MS = 60 * 60 * 1000;
/** A failed AE copy is tried again when asked after this long. */
const AE_RETRY_AFTER_MS = 60 * 60 * 1000;
const AE_QUEUE = "ae:queue";
const AE_ACTIVE = "ae:active";
const AE_FAILED = "ae:failed";

/** The AE copy being made: the original's key and its container job. */
interface AeActive {
	key: string;
	job: string | null;
	startedAt: number;
	attempts: number;
}
type AeFailures = Record<string, { at: number; error: string }>;

const now = () => new Date().toISOString();
const outdated = (response: Response) =>
	response.headers.get("x-preview-server") !== PREVIEW_SERVER_VERSION;

interface Row {
	id: string;
	game_id: string;
	object_key: string;
	preview_job: string | null;
	preview_started_at: string | null;
	preview_attempts: number;
}
const COLUMNS =
	"id, game_id, object_key, preview_job, preview_started_at, preview_attempts";

/** True when the app's migration 0044 hasn't been applied yet. */
const beforeMigration = (error: unknown) =>
	error instanceof Error && /no such column/i.test(error.message);

/** Whether any preview is waiting; false before the migration. */
export async function previewsWaiting(db: D1Database) {
	try {
		const row = await db
			.prepare(
				"SELECT 1 AS waiting FROM motion_files WHERE preview_status IN ('pending', 'processing') LIMIT 1",
			)
			.first<{ waiting: number }>();
		return row !== null;
	} catch (error) {
		if (beforeMigration(error)) return false;
		throw error;
	}
}

export class PreviewRunner extends DurableObject<PreviewEnv> {
	async start() {
		const next = await this.ctx.storage.getAlarm();
		if (next !== null && next <= Date.now() + POLL_MS) return;
		await this.ctx.storage.setAlarm(Date.now());
	}

	/** Restarts the queue only when its next step is overdue. */
	async wake() {
		const next = await this.ctx.storage.getAlarm();
		if (next !== null && next > Date.now() - 60 * 1000) return;
		await this.ctx.storage.setAlarm(Date.now());
	}

	/** The cron's check for AE copies waiting (they aren't in D1). */
	async wakeAe() {
		const queue = (await this.ctx.storage.get<string[]>(AE_QUEUE)) ?? [];
		const active = await this.ctx.storage.get<AeActive>(AE_ACTIVE);
		if (queue.length || active) await this.wake();
	}

	/**
	 * Queues After Effects copies of these originals (the app checks R2 for
	 * finished ones first) and says where each stands. A recent failure is
	 * reported, not retried, so an export doesn't wait on it again.
	 */
	async convertForAe(
		keys: string[],
	): Promise<Record<string, Exclude<AeCopyState, "ready" | "unavailable">>> {
		const storage = this.ctx.storage;
		const queue = (await storage.get<string[]>(AE_QUEUE)) ?? [];
		const active = await storage.get<AeActive>(AE_ACTIVE);
		const failed = (await storage.get<AeFailures>(AE_FAILED)) ?? {};
		const states: Record<string, "queued" | "converting" | "failed"> = {};
		let changed = false;
		for (const key of keys) {
			if (active?.key === key) states[key] = "converting";
			else if (queue.includes(key)) states[key] = "queued";
			else if (failed[key] && Date.now() - failed[key].at < AE_RETRY_AFTER_MS)
				states[key] = "failed";
			else {
				queue.push(key);
				delete failed[key];
				states[key] = "queued";
				changed = true;
			}
		}
		if (changed) {
			await storage.put(AE_QUEUE, queue.slice(-50));
			await storage.put(AE_FAILED, failed);
			await this.start();
		}
		return states;
	}

	/** One short step per alarm, so a redeploy never loses a conversion. */
	async alarm() {
		// A safety net if this step is cut off; each step sets its own next alarm.
		await this.ctx.storage.setAlarm(Date.now() + 30 * 1000);
		const db = this.env.DB;
		try {
			// An AE copy in the container finishes first.
			const ae = await this.ctx.storage.get<AeActive>(AE_ACTIVE);
			if (ae) {
				await this.ctx.storage.setAlarm(Date.now() + (await this.aeStep(ae)));
				return;
			}
			const active = await db
				.prepare(
					`SELECT ${COLUMNS} FROM motion_files WHERE preview_status = 'processing'
					ORDER BY created_at LIMIT 1`,
				)
				.first<Row>();
			if (active) {
				await this.ctx.storage.setAlarm(Date.now() + (await this.poll(active)));
				return;
			}
			const queued = (await this.ctx.storage.get<string[]>(AE_QUEUE)) ?? [];
			if (queued.length) {
				const [key, ...rest] = queued;
				const fresh: AeActive = {
					key,
					job: null,
					startedAt: Date.now(),
					attempts: 0,
				};
				await this.ctx.storage.put({ [AE_QUEUE]: rest, [AE_ACTIVE]: fresh });
				await this.ctx.storage.setAlarm(Date.now() + (await this.aeStep(fresh)));
				return;
			}
			const next = await db
				.prepare(
					`SELECT ${COLUMNS} FROM motion_files WHERE preview_status = 'pending'
					ORDER BY created_at LIMIT 1`,
				)
				.first<Row>();
			if (next) {
				await this.ctx.storage.setAlarm(Date.now() + (await this.begin(next)));
				return;
			}
			await this.ctx.storage.deleteAlarm();
		} catch (error) {
			if (beforeMigration(error)) {
				const queued = (await this.ctx.storage.get<string[]>(AE_QUEUE)) ?? [];
				if (!queued.length) await this.ctx.storage.deleteAlarm();
				return;
			}
			console.error(
				"preview step failed",
				error instanceof Error ? error.message : error,
			);
			await this.ctx.storage.setAlarm(Date.now() + POLL_MS);
		}
	}

	/** Copies the original into the container and starts ffmpeg there. */
	private async begin(row: Row): Promise<number> {
		const db = this.env.DB;
		const claimed = await db
			.prepare(
				`UPDATE motion_files SET preview_status = 'processing', preview_started_at = ?,
					preview_attempts = preview_attempts + 1, preview_job = NULL, preview_error = NULL
				WHERE id = ? AND preview_status = 'pending'`,
			)
			.bind(now(), row.id)
			.run();
		if (claimed.meta.changes !== 1) return 100;
		const attempts = row.preview_attempts + 1;
		console.log("preview started", row.id, `try ${attempts}`);
		try {
			const container = this.container();
			const health = await container.fetch(`${ORIGIN}/health`);
			if (outdated(health)) {
				await this.restartContainer();
				await this.unclaim(row.id);
				return RETRY_MS;
			}
			const original = await this.env.MEDIA.get(row.object_key);
			if (!original) {
				await this.fail(row.id, "The original file is missing.");
				return 100;
			}
			const put = await container.fetch(`${ORIGIN}/input`, {
				method: "PUT",
				body: original.body,
			});
			if (!put.ok)
				throw new Error(`Copying the file into ffmpeg failed (${put.status}).`);
			const started = await container.fetch(`${ORIGIN}/jobs`, {
				method: "POST",
			});
			const job = started.ok ? ((await started.json()) as { id?: string }) : {};
			if (!job.id) throw new Error(`ffmpeg didn't start (${started.status}).`);
			await db
				.prepare(
					"UPDATE motion_files SET preview_job = ? WHERE id = ? AND preview_status = 'processing'",
				)
				.bind(job.id, row.id)
				.run();
			return POLL_MS;
		} catch (error) {
			await this.interrupted(
				row.id,
				attempts,
				error instanceof Error ? error.message : "Starting ffmpeg failed.",
			);
			return 100;
		}
	}

	/** Checks a running conversion; returns the delay before the next step. */
	private async poll(row: Row): Promise<number> {
		const db = this.env.DB;
		const age = Date.now() - Date.parse(row.preview_started_at ?? now());
		if (age > CONVERT_TIMEOUT_MS) {
			await this.fail(row.id, "Making the preview took too long.");
			await this.dropJob(row.preview_job);
			return 100;
		}
		if (!row.preview_job) {
			// Claimed but never started (the step was cut off).
			await this.interrupted(row.id, row.preview_attempts, "interrupted");
			return 100;
		}
		const container = this.container();
		const response = await container.fetch(`${ORIGIN}/jobs/${row.preview_job}`);
		if (outdated(response)) {
			await this.restartContainer();
			await this.unclaim(row.id);
			return RETRY_MS;
		}
		if (response.status === 404) {
			console.log("preview lost (container restarted)", row.id);
			await this.interrupted(
				row.id,
				row.preview_attempts,
				"The converter restarted.",
			);
			return 100;
		}
		const job = (await response.json()) as {
			status: "queued" | "running" | "done" | "failed";
			progress: number;
			size: number | null;
			error: string | null;
			log: string[];
		};
		console.log(
			"preview progress",
			row.id,
			job.status,
			`${Math.round(job.progress * 100)}%`,
		);
		if (job.status === "failed") {
			// ffmpeg's verdict on the file itself: trying again won't change it.
			await this.fail(row.id, job.error ?? "ffmpeg couldn't read the file.");
			await this.dropJob(row.preview_job);
			return 100;
		}
		if (job.status !== "done" || !job.size) return POLL_MS;

		const output = await container.fetch(
			`${ORIGIN}/jobs/${row.preview_job}/output`,
		);
		if (!output.ok || !output.body)
			throw new Error(`Fetching the preview failed (${output.status}).`);
		const key = `motion/${row.game_id}/${row.id}-preview-${crypto.randomUUID()}.webm`;
		// Staged until the row points at it, so a file deleted meanwhile
		// leaves only a swept orphan.
		await db
			.prepare(
				"INSERT OR IGNORE INTO storage_orphans (object_key, reason, created_at) VALUES (?, ?, ?)",
			)
			.bind(key, "motion preview pending", now())
			.run();
		const { readable, writable } = new FixedLengthStream(job.size);
		const [, stored] = await Promise.all([
			output.body.pipeTo(writable),
			this.env.MEDIA.put(key, readable, {
				httpMetadata: { contentType: "video/webm" },
			}),
		]);
		await db.batch([
			db
				.prepare(
					`UPDATE motion_files SET preview_status = 'ready', preview_key = ?, preview_byte_size = ?,
						preview_job = NULL, preview_error = NULL
					WHERE id = ? AND preview_status = 'processing' AND preview_key IS NULL`,
				)
				.bind(key, stored?.size ?? job.size, row.id),
			db
				.prepare(
					`DELETE FROM storage_orphans WHERE object_key = ?
						AND EXISTS (SELECT 1 FROM motion_files WHERE id = ? AND preview_key = ?)`,
				)
				.bind(key, row.id, key),
		]);
		await this.dropJob(row.preview_job);
		console.log("preview done", row.id, `${job.size} bytes`, `${age} ms`);
		return 100;
	}

	/** One step of the AE copy in hand: start it, or check on it. */
	private async aeStep(ae: AeActive): Promise<number> {
		return ae.job ? this.aePoll(ae) : this.aeBegin(ae);
	}

	private async aeBegin(ae: AeActive): Promise<number> {
		const media = this.env.MEDIA;
		const attempt: AeActive = {
			...ae,
			attempts: ae.attempts + 1,
			startedAt: Date.now(),
		};
		await this.ctx.storage.put(AE_ACTIVE, attempt);
		console.log("ae copy started", attempt.key, `try ${attempt.attempts}`);
		try {
			const container = this.container();
			const health = await container.fetch(`${ORIGIN}/health`);
			if (outdated(health)) {
				await this.restartContainer();
				await this.ctx.storage.put(AE_ACTIVE, { ...attempt, attempts: ae.attempts });
				return RETRY_MS;
			}
			if (await media.head(aeCopyKey(attempt.key))) {
				await this.ctx.storage.delete(AE_ACTIVE);
				return 100;
			}
			const original = await media.get(attempt.key);
			if (!original) {
				await this.aeFail(attempt.key, "The original file is missing.");
				return 100;
			}
			const put = await container.fetch(`${ORIGIN}/input`, {
				method: "PUT",
				body: original.body,
			});
			if (!put.ok)
				throw new Error(`Copying the file into ffmpeg failed (${put.status}).`);
			const started = await container.fetch(`${ORIGIN}/jobs?profile=ae`, {
				method: "POST",
			});
			const job = started.ok ? ((await started.json()) as { id?: string }) : {};
			if (!job.id) throw new Error(`ffmpeg didn't start (${started.status}).`);
			await this.ctx.storage.put(AE_ACTIVE, { ...attempt, job: job.id });
			return POLL_MS;
		} catch (error) {
			const message =
				error instanceof Error ? error.message : "Starting ffmpeg failed.";
			if (attempt.attempts >= MAX_ATTEMPTS)
				await this.aeFail(attempt.key, `Gave up after ${attempt.attempts} tries: ${message}`);
			return RETRY_MS;
		}
	}

	private async aePoll(ae: AeActive): Promise<number> {
		const media = this.env.MEDIA;
		if (Date.now() - ae.startedAt > AE_TIMEOUT_MS) {
			await this.aeFail(ae.key, "Making the After Effects copy took too long.");
			await this.dropJob(ae.job);
			return 100;
		}
		const container = this.container();
		const response = await container.fetch(`${ORIGIN}/jobs/${ae.job}`);
		if (outdated(response)) {
			await this.restartContainer();
			await this.ctx.storage.put(AE_ACTIVE, {
				...ae,
				job: null,
				attempts: Math.max(ae.attempts - 1, 0),
			});
			return RETRY_MS;
		}
		if (response.status === 404) {
			// The container restarted: start again, up to MAX_ATTEMPTS tries.
			if (ae.attempts >= MAX_ATTEMPTS)
				await this.aeFail(ae.key, `Gave up after ${ae.attempts} tries.`);
			else await this.ctx.storage.put(AE_ACTIVE, { ...ae, job: null });
			return 100;
		}
		const job = (await response.json()) as {
			status: "queued" | "running" | "done" | "failed";
			progress: number;
			size: number | null;
			error: string | null;
		};
		if (job.status === "failed") {
			await this.aeFail(ae.key, job.error ?? "ffmpeg couldn't read the file.");
			await this.dropJob(ae.job);
			return 100;
		}
		if (job.status !== "done" || !job.size) return POLL_MS;
		const output = await container.fetch(`${ORIGIN}/jobs/${ae.job}/output`);
		if (!output.ok || !output.body)
			throw new Error(`Fetching the AE copy failed (${output.status}).`);
		const key = aeCopyKey(ae.key);
		const db = this.env.DB;
		// Staged while it is written, so a cut-off write is swept.
		await db
			.prepare(
				"INSERT OR IGNORE INTO storage_orphans (object_key, reason, created_at) VALUES (?, ?, ?)",
			)
			.bind(key, "after effects copy pending", now())
			.run();
		const { readable, writable } = new FixedLengthStream(job.size);
		await Promise.all([
			output.body.pipeTo(writable),
			media.put(key, readable, {
				httpMetadata: { contentType: "video/quicktime" },
			}),
		]);
		// The original was deleted meanwhile: the copy stays staged and is swept.
		if (await media.head(ae.key))
			await db
				.prepare("DELETE FROM storage_orphans WHERE object_key = ?")
				.bind(key)
				.run();
		await this.dropJob(ae.job);
		await this.ctx.storage.delete(AE_ACTIVE);
		console.log("ae copy done", ae.key, `${job.size} bytes`);
		return 100;
	}

	private async aeFail(key: string, message: string) {
		console.error("ae copy failed", key, message);
		const failed = (await this.ctx.storage.get<AeFailures>(AE_FAILED)) ?? {};
		failed[key] = { at: Date.now(), error: message.slice(0, 500) };
		// Only recent failures matter.
		for (const [k, f] of Object.entries(failed))
			if (Date.now() - f.at > AE_RETRY_AFTER_MS) delete failed[k];
		await this.ctx.storage.put(AE_FAILED, failed);
		await this.ctx.storage.delete(AE_ACTIVE);
	}

	private container() {
		return getContainer(this.env.PREVIEW_CONTAINER, CONTAINER);
	}

	private async dropJob(job: string | null) {
		if (!job) return;
		await this.container()
			.fetch(`${ORIGIN}/jobs/${job}`, { method: "DELETE" })
			.catch(() => {});
	}

	private async restartContainer() {
		console.log("restarting a preview container left on an older image");
		await this.container()
			.destroy()
			.catch((error) => console.error("container restart failed", error));
	}

	/** Puts a claimed file back in the queue without counting a try. */
	private async unclaim(id: string) {
		await this.env.DB.prepare(
			`UPDATE motion_files SET preview_status = 'pending', preview_started_at = NULL,
				preview_job = NULL, preview_attempts = MAX(preview_attempts - 1, 0)
			WHERE id = ? AND preview_status = 'processing'`,
		)
			.bind(id)
			.run();
	}

	/** Retries an interrupted conversion, up to MAX_ATTEMPTS tries. */
	private async interrupted(id: string, attempts: number, message: string) {
		if (attempts >= MAX_ATTEMPTS) {
			await this.fail(id, `Gave up after ${attempts} tries: ${message}`);
			return;
		}
		console.log("preview interrupted, retrying", id, message);
		await this.env.DB.prepare(
			`UPDATE motion_files SET preview_status = 'pending', preview_job = NULL, preview_error = ?
			WHERE id = ? AND preview_status = 'processing'`,
		)
			.bind(message.slice(0, 500), id)
			.run();
	}

	private async fail(id: string, message: string) {
		console.error("preview failed", id, message);
		await this.env.DB.prepare(
			`UPDATE motion_files SET preview_status = 'failed', preview_job = NULL, preview_error = ?
			WHERE id = ? AND preview_status = 'processing'`,
		)
			.bind(message.slice(0, 500), id)
			.run();
	}
}
