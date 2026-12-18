import {
	campaignsWithActJobs,
	refreshActJobs,
} from "../db/campaign-acts.server";
import { refreshSlots } from "../db/campaign-slots.server";
import type { AiDeps } from "../db/campaigns.server";
import { refreshJobs } from "../db/campaigns.server";
import {
	refreshVideoJobs,
	resizesWithVideoJobs,
} from "../db/resize-video-jobs.server";

/** Who the records name when the cron trigger finishes or cancels work. */
export const CRON_EDITOR = "cron";
/** Campaigns checked per run, so one run stays short. */
const PER_RUN = 25;

/**
 * Checks every campaign with generation in flight (hook clips, YouTube
 * versions, slot takes and cut-outs) and every Resizer video being painted
 * out, without anyone having the page open:
 * finished files are saved and anything past the 10-minute limit is
 * cancelled and marked failed. Before, work was only checked while someone
 * watched, so takes sat "queued" for hours.
 */
export async function checkGenerations(
	db: D1Database,
	bucket: R2Bucket,
	deps: AiDeps,
) {
	const { results } = await db
		.prepare(
			`SELECT campaign_id FROM campaign_jobs WHERE status IN ('queued', 'running')
			UNION SELECT campaign_id FROM campaign_slots
				WHERE status IN ('queued', 'running') OR cutout_status IN ('queued', 'running')
			LIMIT ?`,
		)
		.bind(PER_RUN)
		.all<{ campaign_id: string }>();
	const outcomes: { id: string; ok: boolean; message?: string }[] = [];
	for (const { campaign_id: id } of results) {
		try {
			const jobs = await refreshJobs(db, bucket, id, CRON_EDITOR, deps);
			const slots = await refreshSlots(db, bucket, id, CRON_EDITOR, deps);
			const failed = [jobs, slots].find((r) => !r.ok);
			outcomes.push(
				failed && !failed.ok
					? { id, ok: false, message: failed.message }
					: { id, ok: true },
			);
		} catch (error) {
			outcomes.push({
				id,
				ok: false,
				message: error instanceof Error ? error.message : String(error),
			});
		}
	}
	// Live casino campaigns: the videos of their acts.
	for (const id of await campaignsWithActJobs(db, PER_RUN)) {
		try {
			const result = await refreshActJobs(db, bucket, id, CRON_EDITOR, deps);
			outcomes.push(
				result.ok
					? { id, ok: true }
					: { id, ok: false, message: result.message },
			);
		} catch (error) {
			outcomes.push({
				id,
				ok: false,
				message: error instanceof Error ? error.message : String(error),
			});
		}
	}
	// The Resizer's videos being painted out.
	for (const id of await resizesWithVideoJobs(db, PER_RUN)) {
		try {
			const result = await refreshVideoJobs(db, bucket, id, deps);
			outcomes.push(
				result.ok
					? { id, ok: true }
					: { id, ok: false, message: result.message },
			);
		} catch (error) {
			outcomes.push({
				id,
				ok: false,
				message: error instanceof Error ? error.message : String(error),
			});
		}
	}
	return outcomes;
}
