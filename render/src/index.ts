import { DurableObject, WorkerEntrypoint } from "cloudflare:workers";
import { Container, getContainer } from "@cloudflare/containers";
import { mayHaveAeCopy } from "../../src/render/ae-copy";
import type { AddSoundSpec, RenderSpec } from "../../src/render/spec";
import type {
	ResizeVideoSpec,
	StaticRenderSpec,
} from "../../src/render/static";
import {
	PREVIEW_RUNNER_NAME,
	type PreviewContainer,
	type PreviewRunner,
	previewsWaiting,
} from "./previews";
import { interruptedBySignal, jobOf } from "./servers";

export { PreviewContainer, PreviewRunner } from "./previews";

/**
 * The render Worker for campaigns. The Games Library Worker queues rows in
 * `campaign_renders` (videos), `static_renders` (static ads) or
 * `resize_renders` (the Resizer's files) and calls `start(campaignId)` or
 * `startStills(campaignId)` (a resize's id for its files) through the RENDERER
 * service binding. One RenderRunner per campaign then works through the
 * queued rows on alarms, one file per alarm, static ads first because they
 * take seconds: it copies the inputs from R2 into the render container, waits
 * for the MP4, PNG or JPEG and stores it in R2. It also makes the WebM
 * previews of uploaded MOV files (`startPreviews`, see previews.ts) and the
 * After Effects copies of WebM footage (`convertForAe`) in a container of
 * their own, so a long conversion never holds up a render.
 * There is no public route: `fetch` answers 404.
 */

interface Env {
	DB: D1Database;
	MEDIA: R2Bucket;
	RENDER_CONTAINER: DurableObjectNamespace<RenderContainer>;
	RENDER_RUNNER: DurableObjectNamespace<RenderRunner>;
	PREVIEW_CONTAINER: DurableObjectNamespace<PreviewContainer>;
	PREVIEW_RUNNER: DurableObjectNamespace<PreviewRunner>;
}

export class RenderContainer extends Container<Env> {
	defaultPort = 8080;
	// Longer than one render, so the instance never sleeps mid-video.
	sleepAfter = "30m";
	enableInternet = false;
}

export class Renderer extends WorkerEntrypoint<Env> {
	async start(campaignId: string) {
		const runner = this.env.RENDER_RUNNER.getByName(campaignId);
		await runner.start(campaignId);
	}

	/** Static ads share the runner and its queue order. */
	async startStills(campaignId: string) {
		await this.start(campaignId);
	}

	/** MOV files waiting for their WebM preview (motion_files.preview_status). */
	async startPreviews() {
		await this.env.PREVIEW_RUNNER.getByName(PREVIEW_RUNNER_NAME).start();
	}

	/**
	 * After Effects copies of WebM originals (R2 keys), for the AE export:
	 * queues the missing ones and says where each stands. Finished copies
	 * are in R2 at `aeCopyKey(key)`; the app checks there first.
	 */
	async convertForAe(keys: string[]) {
		const valid = keys
			.filter(
				(key) =>
					typeof key === "string" &&
					key.length < 512 &&
					mayHaveAeCopy(key) &&
					!key.includes(".."),
			)
			.slice(0, 20);
		if (!valid.length) return {};
		return this.env.PREVIEW_RUNNER.getByName(PREVIEW_RUNNER_NAME).convertForAe(
			valid,
		);
	}

	async fetch() {
		return new Response("Not found", { status: 404 });
	}

	/**
	 * Every minute: wakes the runner of any campaign with videos still waiting
	 * or rendering, so the queue never depends on an alarm that a redeploy cut
	 * off or on someone having the campaign page open.
	 */
	async scheduled() {
		const ids = new Set<string>();
		for (const queue of QUEUES) {
			const { results } = await missingIsEmpty(
				this.env.DB.prepare(
					`SELECT DISTINCT ${OWNER[queue]} AS campaign_id FROM ${queue} WHERE status IN ('queued', 'rendering')`,
				).all<{ campaign_id: string }>(),
			);
			for (const r of results) ids.add(r.campaign_id);
		}
		for (const campaign_id of ids)
			await this.env.RENDER_RUNNER.getByName(campaign_id).wake(campaign_id);
		const previews = this.env.PREVIEW_RUNNER.getByName(PREVIEW_RUNNER_NAME);
		if (await previewsWaiting(this.env.DB)) await previews.wake();
		else await previews.wakeAe();
	}
}

export default Renderer;

const now = () => new Date().toISOString();
/**
 * Render servers (owner, 2026-10-26: renders took an hour per campaign, one
 * format after another on one server). Each file claims a server of its own
 * for as long as it renders, so a campaign's formats render side by side.
 * A server is one named container instance; `container_job` reads
 * "<server>:<job id>". Keep it at most `max_instances` in wrangler.jsonc.
 */
const SERVERS = Math.max(
	1,
	Number((globalThis as { process?: { env?: Record<string, string> } }).process?.env?.RENDER_SERVERS) || 6,
);
/** The single server every file used before; rows it was rendering finish there. */
const LEGACY_CONTAINER = "renderer";
/** Longest a video may take before it is marked failed. */
const RENDER_TIMEOUT_MS = 30 * 60 * 1000;
const POLL_MS = 5000;
const RETRY_MS = 30 * 1000;
/** A video still waiting this long after it was queued is marked failed. */
const QUEUE_TIMEOUT_MS = 3 * 60 * 60 * 1000;
const ORIGIN = "http://render.container";
/** Must match SERVER_VERSION in container/server.mjs. */
const SERVER_VERSION = "24";
const outdated = (response: Response) =>
	response.headers.get("x-render-server") !== SERVER_VERSION;

/** The two queues: static ads (stills) first, then videos. */
type Queue =
	| "static_renders"
	| "resize_renders"
	| "campaign_renders"
	| "resize_video_renders"
	| "built_slot_layers"
	| "slot_build_renders";
// Built-slot layers (the After Effects export's clips) come last, so they
// never hold up an ad; then the Slot builder tool's own files (a slot's MP4
// and its layer clips), which have a runner of their own per slot.
const QUEUES: Queue[] = [
	"static_renders",
	"resize_renders",
	"campaign_renders",
	"resize_video_renders",
	"built_slot_layers",
	"slot_build_renders",
];
/**
 * The column naming whose queue a row is in, which names its runner: a
 * campaign's, a resize's for the Resizer, or a slot's for the Slot builder
 * (ids never collide).
 */
const OWNER: Record<Queue, "campaign_id" | "resize_id" | "build_id"> = {
	static_renders: "campaign_id",
	resize_renders: "resize_id",
	campaign_renders: "campaign_id",
	resize_video_renders: "resize_id",
	built_slot_layers: "campaign_id",
	slot_build_renders: "build_id",
};
const isStillQueue = (queue: Queue) =>
	queue === "static_renders" || queue === "resize_renders";
/**
 * A built slot's layer clip (the BuiltSlot composition as ProRes 4444), or
 * the whole slot as an MP4 for the Slot builder tool.
 */
interface BuiltLayerSpec {
	kind: "built-layer" | "built-video";
	formatId: string;
	props: Record<string, unknown>;
	files: RenderSpec["files"];
	trim: string[];
}
// A sound added to a finished video is a campaign render like any other:
// its MP4 replaces the silent one in the list.
type AnySpec =
	| RenderSpec
	| StaticRenderSpec
	| ResizeVideoSpec
	| BuiltLayerSpec
	| AddSoundSpec;
const isStill = (spec: AnySpec): spec is StaticRenderSpec =>
	"kind" in spec && spec.kind === "still";
const isLayer = (spec: AnySpec): spec is BuiltLayerSpec =>
	"kind" in spec && spec.kind === "built-layer";
/** Where a finished file of each owner is stored. */
const FOLDER = {
	campaign_id: "campaigns",
	resize_id: "resizes",
	build_id: "slot-builds",
} as const;

/** A render server answered 5xx: worth another try on a fresh one. */
class ServerTrouble extends Error {}
/** A failure no retry helps: an input missing from R2, a 4xx answer. */
class Permanent extends Error {}
/** Tries a file gets on servers in trouble before it fails. */
const SERVER_TRIES = 4;

/** A file being rendered, as its queue row stands. */
interface ActiveRow {
	id: string;
	spec: string;
	container_job: string | null;
	started_at: string | null;
	error: string | null;
}

/**
 * A query against a queue table that may not exist yet (this Worker can be
 * deployed before the app's migration adds static_renders): no table reads
 * as no rows, so videos keep rendering.
 */
async function missingIsEmpty<T>(
	query: Promise<D1Result<T>>,
): Promise<{ results: T[] }> {
	try {
		return await query;
	} catch (error) {
		if (error instanceof Error && /no such table/i.test(error.message))
			return { results: [] };
		throw error;
	}
}

export class RenderRunner extends DurableObject<Env> {
	async start(campaignId: string) {
		await this.ctx.storage.put("campaignId", campaignId);
		await this.ctx.storage.setAlarm(Date.now());
	}

	/** Restarts the queue only when its next step is overdue. */
	async wake(campaignId: string) {
		const next = await this.ctx.storage.getAlarm();
		if (next !== null && next > Date.now() - 60 * 1000) return;
		console.log("waking a stalled queue", campaignId);
		await this.start(campaignId);
	}

	/**
	 * One short step per alarm, so a redeploy of this Worker never cuts off a
	 * render: the containers keep working and the next alarm picks each job
	 * up again from `container_job`. A step checks every file of the campaign
	 * that is rendering, then starts queued ones while a server is free
	 * (static ads first, then videos, then After Effects layers).
	 */
	async alarm() {
		const campaignId = await this.ctx.storage.get<string>("campaignId");
		if (!campaignId) return;
		// A safety net: if this step is cut off (a redeploy resets the Durable
		// Object mid-alarm), the queue still continues. The step below
		// replaces it with its own next alarm.
		await this.ctx.storage.setAlarm(Date.now() + 30 * 1000);
		const db = this.env.DB;
		try {
			let next = Number.POSITIVE_INFINITY;
			for (const queue of QUEUES) {
				const { results } = await missingIsEmpty(
					db
						.prepare(
							`SELECT id, spec, container_job, started_at, error FROM ${queue}
							WHERE ${OWNER[queue]} = ? AND status = 'rendering' ORDER BY created_at`,
						)
						.bind(campaignId)
						.all<ActiveRow>(),
				);
				for (const row of results) {
					try {
						next = Math.min(next, await this.poll(queue, campaignId, row));
					} catch (error) {
						console.error(
							"render check failed",
							row.id,
							error instanceof Error ? error.message : error,
						);
						next = Math.min(next, POLL_MS);
					}
				}
			}
			let waiting = false;
			for (const queue of QUEUES) {
				const { results } = await missingIsEmpty(
					db
						.prepare(
							`SELECT id, spec, created_at FROM ${queue} WHERE ${OWNER[queue]} = ? AND status = 'queued'
							ORDER BY created_at`,
						)
						.bind(campaignId)
						.all<{ id: string; spec: string; created_at: string }>(),
				);
				for (const row of results) {
					if (Date.now() - Date.parse(row.created_at) > QUEUE_TIMEOUT_MS) {
						await this.fail(
							queue,
							row.id,
							"The renderer didn't become available.",
						);
						continue;
					}
					const started = await this.begin(queue, row.id, JSON.parse(row.spec));
					if (started === null) {
						// Every server is busy: try again shortly.
						waiting = true;
						break;
					}
					next = Math.min(next, started);
				}
				if (waiting) break;
			}
			if (waiting) next = Math.min(next, POLL_MS);
			if (next === Number.POSITIVE_INFINITY) {
				await this.ctx.storage.deleteAlarm();
				return;
			}
			await this.ctx.storage.setAlarm(Date.now() + next);
		} catch (error) {
			const message =
				error instanceof Error ? error.message : "Rendering failed.";
			console.error("render step failed", campaignId, message);
			await this.ctx.storage.setAlarm(Date.now() + POLL_MS);
		}
	}

	/**
	 * Claims a free server for a queued file: one statement, so two
	 * campaigns can't take the same server. Null when all are busy.
	 */
	private async claim(queue: Queue, renderId: string): Promise<number | null> {
		const db = this.env.DB;
		const progress = queue === "campaign_renders" ? "progress = 0," : "";
		const busy = await this.busyServers();
		// Only queues whose table exists: one added by a migration that hasn't
		// run yet must not stop the others.
		const live = await this.liveQueues();
		for (let server = 0; server < SERVERS; server++) {
			if (busy.has(server)) continue;
			const free = live
				.map(
					(q) =>
						`NOT EXISTS (SELECT 1 FROM ${q} WHERE status = 'rendering' AND container_job LIKE ?)`,
				)
				.join(" AND ");
			const claimed = await db
				.prepare(
					`UPDATE ${queue} SET status = 'rendering', started_at = ?, ${progress}
						container_job = ?, updated_at = ? WHERE id = ? AND status = 'queued' AND ${free}`,
				)
				.bind(
					now(),
					`${server}:`,
					now(),
					renderId,
					...live.map(() => `${server}:%`),
				)
				.run();
			if (claimed.meta.changes === 1) return server;
			// Taken meanwhile (another campaign, or this file by another step).
			const still = await db
				.prepare(`SELECT status FROM ${queue} WHERE id = ?`)
				.bind(renderId)
				.first<{ status: string }>();
			if (still?.status !== "queued") return -1;
		}
		return null;
	}

	/** The queues whose table exists. */
	private async liveQueues(): Promise<Queue[]> {
		const live: Queue[] = [];
		for (const queue of QUEUES) {
			try {
				await this.env.DB.prepare(`SELECT 1 FROM ${queue} LIMIT 0`).all();
				live.push(queue);
			} catch (error) {
				if (!(error instanceof Error && /no such table/i.test(error.message)))
					throw error;
			}
		}
		return live;
	}

	/** The servers some file is rendering on now. */
	private async busyServers() {
		const busy = new Set<number>();
		for (const queue of QUEUES) {
			const { results } = await missingIsEmpty(
				this.env.DB.prepare(
					`SELECT container_job FROM ${queue} WHERE status = 'rendering' AND container_job IS NOT NULL`,
				).all<{ container_job: string }>(),
			);
			for (const r of results) {
				const server = jobOf(r.container_job).server;
				if (server !== null) busy.add(server);
			}
		}
		return busy;
	}

	/** Copies the inputs into the container and starts the render there. */
	private async begin(
		queue: Queue,
		renderId: string,
		spec: AnySpec,
	): Promise<number | null> {
		const db = this.env.DB;
		const server = await this.claim(queue, renderId);
		if (server === null) return null;
		if (server < 0) return POLL_MS;
		console.log("render started", renderId, spec.formatId, `server ${server}`);
		try {
			const container = this.container(server);
			const listing = await container.fetch(`${ORIGIN}/files`);
			if (outdated(listing)) {
				// A redeploy doesn't replace a running container: restart it on
				// the current image and try again shortly.
				await this.restartContainer(server);
				await this.unclaim(queue, renderId);
				return RETRY_MS;
			}
			const onDisk = (await listing.json()) as Record<string, number>;
			for (const [name, file] of Object.entries(spec.files)) {
				const head = await this.env.MEDIA.head(file.key);
				if (head && onDisk[name] === head.size) continue;
				const object = await this.env.MEDIA.get(file.key);
				if (!object) throw new Permanent(`An input file is missing (${name}).`);
				const put = await container.fetch(`${ORIGIN}/files/${name}`, {
					method: "PUT",
					body: object.body,
				});
				if (!put.ok)
					throw new (put.status >= 500 ? ServerTrouble : Permanent)(
						`Copying ${name} into the renderer failed (${put.status}).`,
					);
			}
			const started = await container.fetch(`${ORIGIN}/jobs`, {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify(spec),
			});
			if (started.status === 404) {
				// An instance still on the previous image (a rollout runs in
				// steps): put the video back in the queue and try again shortly.
				console.log("renderer not updated yet, retrying", renderId);
				await this.unclaim(queue, renderId);
				return RETRY_MS;
			}
			const text = await started.text();
			const job = started.ok ? (JSON.parse(text) as { id?: string }) : {};
			if (!job.id)
				throw new (started.status >= 500 ? ServerTrouble : Permanent)(
					`The renderer didn't start (${started.status} ${text.slice(0, 200)}).`,
				);
			await db
				.prepare(
					`UPDATE ${queue} SET container_job = ?, updated_at = ? WHERE id = ?`,
				)
				.bind(`${server}:${job.id}`, now(), renderId)
				.run();
		} catch (error) {
			const message =
				error instanceof Error ? error.message : "Rendering failed.";
			// A server starting, being replaced in a rollout or out of sorts
			// answers 5xx or not at all (owner, 2026-10-26: a Stories render
			// failed at once with "Copying … failed (500)" mid-rollout). Start
			// it afresh and try the file again shortly, a few times.
			if (!(error instanceof Permanent)) {
				const tries = await this.busyTries(queue, renderId);
				if (tries < SERVER_TRIES) {
					console.log(
						"render server trouble, retrying",
						renderId,
						server,
						message,
					);
					await this.restartContainer(server);
					await this.unclaim(queue, renderId, `busy:${tries + 1}`);
					return RETRY_MS;
				}
			}
			await this.fail(queue, renderId, message);
		}
		return POLL_MS;
	}

	/** How often this file met a server in trouble before it started. */
	private async busyTries(queue: Queue, renderId: string) {
		const row = await this.env.DB.prepare(
			`SELECT error FROM ${queue} WHERE id = ?`,
		)
			.bind(renderId)
			.first<{ error: string | null }>();
		const match = /^busy:(\d+)$/.exec(row?.error ?? "");
		return match ? Number(match[1]) : 0;
	}

	/** Checks a running render; returns the delay before the next step. */
	private async poll(queue: Queue, campaignId: string, row: ActiveRow) {
		const age = Date.now() - Date.parse(row.started_at ?? now());
		if (age > RENDER_TIMEOUT_MS) {
			await this.fail(queue, row.id, "The renderer took too long.");
			return 100;
		}
		const { server, job: jobId } = jobOf(row.container_job);
		if (!jobId) {
			// Started but never handed to the container (interrupted): retry once.
			await this.requeue(queue, row);
			return 100;
		}
		const container = this.container(server);
		const response = await container.fetch(`${ORIGIN}/jobs/${jobId}`);
		// A server from before a redeploy finishes the file it is rendering
		// (owner, 2026-10-26: every merge restarted renders from zero); it is
		// replaced before its next file (`begin`). Only one that can't say
		// where the file stands starts it again on the current image.
		if (outdated(response) && !response.ok && response.status !== 404) {
			await this.restartContainer(server);
			await this.unclaim(queue, row.id);
			return RETRY_MS;
		}
		if (response.status === 404) {
			console.log("render lost (container restarted)", row.id);
			await this.requeue(queue, row);
			return 100;
		}
		const job = (await response.json()) as {
			status: "queued" | "rendering" | "done" | "failed";
			progress: number;
			stage: string | null;
			error: string | null;
			size: number | null;
			/** Stopped by the server being replaced, not by the file. */
			interrupted?: boolean;
			log: string[];
		};
		console.log(
			"render progress",
			row.id,
			job.status,
			`${Math.round(job.progress * 100)}%`,
			job.stage ?? "",
			job.log.slice(-3).join(" | "),
		);
		const db = this.env.DB;
		if (job.status === "failed") {
			// A server being replaced (a deploy's SIGTERM reached the compositor,
			// 2026-10-29): like a lost render, the file goes again, once. A
			// server from before this field says so only in the error.
			if (job.interrupted || interruptedBySignal(job.error)) {
				console.log("render interrupted, retrying", row.id, job.error);
				await this.requeue(queue, row);
				return RETRY_MS;
			}
			await this.fail(queue, row.id, job.error ?? "Rendering failed.");
			return 100;
		}
		if (job.status !== "done" || !job.size) {
			if (queue === "campaign_renders")
				await db
					.prepare(
						"UPDATE campaign_renders SET progress = ?, updated_at = ? WHERE id = ?",
					)
					.bind(job.progress, now(), row.id)
					.run();
			// A still takes seconds: look again sooner.
			return isStillQueue(queue) ? 1500 : POLL_MS;
		}

		const output = await container.fetch(`${ORIGIN}/jobs/${jobId}/output`);
		if (!output.ok || !output.body)
			throw new Error(`Fetching the file failed (${output.status}).`);
		const spec = JSON.parse(row.spec) as AnySpec;
		const still = isStill(spec);
		const layer = isLayer(spec);
		const ext = still ? (spec.imageFormat === "jpeg" ? "jpg" : "png") : "mp4";
		const contentType = still
			? spec.imageFormat === "jpeg"
				? "image/jpeg"
				: "image/png"
			: layer
				? "video/quicktime"
				: "video/mp4";
		const key =
			OWNER[queue] !== "campaign_id"
				? `${FOLDER[OWNER[queue]]}/${campaignId}/renders/${row.id}.${layer ? "mov" : ext}`
				: still
					? `campaigns/${campaignId}/static/renders/${row.id}.${ext}`
					: layer
						? `campaigns/${campaignId}/built-layers/${row.id}.mov`
						: `campaigns/${campaignId}/renders/${row.id}.mp4`;
		// Registered as an orphan until the row points at it (see
		// src/server/storage/assets.server.ts).
		await db
			.prepare(
				"INSERT OR IGNORE INTO storage_orphans (object_key, reason, created_at) VALUES (?, ?, ?)",
			)
			.bind(key, "campaign render pending", now())
			.run();
		const { readable, writable } = new FixedLengthStream(job.size);
		const [, stored] = await Promise.all([
			output.body.pipeTo(writable),
			this.env.MEDIA.put(key, readable, {
				httpMetadata: { contentType },
			}),
		]);
		const progress = queue === "campaign_renders" ? "progress = 1," : "";
		await db.batch([
			db
				.prepare(
					`UPDATE ${queue} SET status = 'done', error = NULL, ${progress} object_key = ?,
						byte_size = ?, finished_at = ?, updated_at = ? WHERE id = ?`,
				)
				.bind(key, stored?.size ?? job.size, now(), now(), row.id),
			db.prepare("DELETE FROM storage_orphans WHERE object_key = ?").bind(key),
		]);
		await container.fetch(`${ORIGIN}/jobs/${jobId}`, {
			method: "DELETE",
		});
		console.log("render done", row.id, spec.formatId, `${age} ms`);
		return 100;
	}

	/** A render server (null: the single one used before there were several). */
	private container(server: number | null) {
		return getContainer(
			this.env.RENDER_CONTAINER,
			server === null ? LEGACY_CONTAINER : `renderer-${server}`,
		);
	}

	private async restartContainer(server: number | null) {
		console.log("restarting a container left on an older image", server);
		await this.container(server)
			.destroy()
			.catch((error) => console.error("container restart failed", error));
	}

	/** Puts a claimed file back in the queue (`note`: why, kept in `error`). */
	private async unclaim(queue: Queue, renderId: string, note?: string) {
		const progress = queue === "campaign_renders" ? "progress = NULL," : "";
		await this.env.DB.prepare(
			`UPDATE ${queue} SET status = 'queued', started_at = NULL, ${progress}
				container_job = NULL, ${note ? "error = ?," : ""} updated_at = ? WHERE id = ?`,
		)
			.bind(...(note ? [note] : []), now(), renderId)
			.run();
	}

	/** Retries an interrupted file once, then gives up on it. */
	private async requeue(
		queue: Queue,
		row: { id: string; error: string | null },
	) {
		if (row.error === "interrupted") {
			await this.fail(queue, row.id, "Rendering was interrupted twice.");
			return;
		}
		const progress = queue === "campaign_renders" ? "progress = NULL," : "";
		await this.env.DB.prepare(
			`UPDATE ${queue} SET status = 'queued', error = 'interrupted', container_job = NULL,
				${progress} updated_at = ? WHERE id = ?`,
		)
			.bind(now(), row.id)
			.run();
	}

	private async fail(queue: Queue, renderId: string, message: string) {
		console.error("render failed", renderId, message);
		await this.env.DB.prepare(
			`UPDATE ${queue} SET status = 'failed', error = ?, finished_at = ?, updated_at = ?
			WHERE id = ?`,
		)
			.bind(message.slice(0, 500), now(), now(), renderId)
			.run();
	}
}
