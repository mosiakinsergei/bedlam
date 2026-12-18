import { createFileRoute } from "@tanstack/react-router";
import { nameField } from "#/features/campaigns/ae-export/naming";
import { authorize } from "#/server/auth/guards.server";
import { getDb, getMedia } from "#/server/config.server";
import { slotBuildRenderFile } from "#/server/db/slot-builds.server";
import { serveObject } from "#/server/http/media.server";

/** Slot format names by the ad format a slot renders on. */
const SIZE: Record<string, string> = {
	reels: "9x16",
	portrait: "4x5",
	square: "1x1",
	youtube: "16x9",
};

/**
 * A file the Slot builder made: the slot's MP4, or one of its layer clips
 * (ProRes 4444) for the After Effects export.
 */
export const Route = createFileRoute("/media/slot-build-renders/$renderId")({
	server: {
		handlers: {
			GET: async ({ request, params }) => {
				const identity = await authorize(request, "user");
				if (identity instanceof Response) return identity;
				const file = await slotBuildRenderFile(getDb(), params.renderId);
				if (!file) return new Response("Not found", { status: 404 });
				const video = file.kind === "video";
				const name = [
					nameField(file.game_name),
					"Slot",
					SIZE[file.format_id] ?? file.format_id,
					video ? (file.finished_at ?? "").slice(0, 10) : file.layer,
				]
					.filter(Boolean)
					.join("_");
				return serveObject(
					getMedia(),
					file.object_key,
					{
						contentType: video ? "video/mp4" : "video/quicktime",
						filename: `${name}.${video ? "mp4" : "mov"}`,
						disposition: "attachment",
					},
					request,
				);
			},
		},
	},
});
