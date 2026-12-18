import type { Renderer } from "../db/campaign-renders.server";

/**
 * WebM previews for QuickTime (MOV) uploads. The rows are queued in
 * `motion_files` (`preview_status = 'pending'`, see motion.server.ts); the
 * render Worker's PreviewRunner copies each original into its ffmpeg
 * container, stores the WebM in R2 and marks the row ready or failed. This
 * only nudges it: its cron also checks the queue every minute, so a missed
 * nudge (or a render Worker from before previews) delays a preview by at
 * most a minute once the render Worker is current.
 */
export async function nudgePreviews(renderer: Renderer | null) {
	if (!renderer?.startPreviews) return;
	try {
		await renderer.startPreviews();
	} catch (error) {
		console.error(
			"starting MOV previews failed",
			error instanceof Error ? error.message : error,
		);
	}
}
