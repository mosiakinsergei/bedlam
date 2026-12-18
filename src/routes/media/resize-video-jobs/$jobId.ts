import { createFileRoute } from "@tanstack/react-router";
import { authorize } from "#/server/auth/guards.server";
import { getDb, getMedia } from "#/server/config.server";
import { getVideoJobFile } from "#/server/db/resize-video-jobs.server";
import { serveObject } from "#/server/http/media.server";

/** A Resizer video painted out by a video model, for the editor (ranges). */
export const Route = createFileRoute("/media/resize-video-jobs/$jobId")({
	server: {
		handlers: {
			GET: async ({ request, params }) => {
				const identity = await authorize(request, "user");
				if (identity instanceof Response) return identity;
				const file = await getVideoJobFile(getDb(), params.jobId);
				if (!file) return new Response("Not found", { status: 404 });
				return serveObject(
					getMedia(),
					file.object_key,
					{
						contentType: file.mime_type,
						filename: `expanded-${params.jobId}.mp4`,
						disposition: "inline",
					},
					request,
				);
			},
		},
	},
});
