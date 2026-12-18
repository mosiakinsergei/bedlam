import "../platform/install";
import handler from "@tanstack/react-start/server-entry";
import { checkGenerations } from "#/server/campaigns/generations.server";
import { getAiKeys, getDb, getImages, getMedia } from "#/server/config.server";
import { rebuildStaleManifests } from "#/server/db/asset-descriptions.server";
import { writeMissingProfiles } from "#/server/manifests/assets-manifest.server";
import { describeWaitingVideos } from "#/server/manifests/motion-describe.server";

/**
 * The Worker: TanStack Start serves every request; the cron trigger (every
 * 5 minutes, see wrangler.jsonc) checks campaign generation, so nothing runs
 * past its 10-minute limit unwatched, rebuilds manifests left stale by
 * writes from outside the app (a package import), and every 10 minutes
 * describes gameplay videos left undescribed after upload and writes the
 * profiles of imported games that have none.
 */
export default {
	fetch: handler.fetch,
	async scheduled(
		event: ScheduledController,
		_env: Env,
		ctx: ExecutionContext,
	) {
		ctx.waitUntil(
			checkGenerations(getDb(), getMedia(), getAiKeys()).then((outcomes) => {
				for (const o of outcomes)
					if (!o.ok)
						console.log(`check campaign ${o.id}: not done (${o.message})`);
			}),
		);
		ctx.waitUntil(
			rebuildStaleManifests(getDb()).then((outcomes) => {
				for (const o of outcomes)
					if (!o.ok)
						console.log(`manifest ${o.gameId}: not rebuilt (${o.message})`);
			}),
		);
		if (new Date(event.scheduledTime).getUTCMinutes() % 10 >= 5) return;
		ctx.waitUntil(
			writeMissingProfiles(getDb(), getMedia(), {
				openrouterKey: getAiKeys().openrouterKey,
				images: getImages(),
			}).then((outcomes) => {
				for (const o of outcomes)
					console.log(
						`profile ${o.gameId}: ${o.ok ? "written" : `not written (${o.message})`}`,
					);
			}),
		);
		ctx.waitUntil(
			describeWaitingVideos(getDb(), getMedia(), getAiKeys()).then(
				(outcomes) => {
					for (const o of outcomes)
						console.log(
							`describe video ${o.id}: ${o.ok ? "done" : `not done (${o.message})`}`,
						);
				},
			),
		);
	},
};
