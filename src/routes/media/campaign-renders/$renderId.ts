import { createFileRoute } from "@tanstack/react-router";
import { authorize } from "#/server/auth/guards.server";
import { getDb, getMedia } from "#/server/config.server";
import { getRenderFile } from "#/server/db/campaign-renders.server";
import { serveObject } from "#/server/http/media.server";

/** A finished campaign video: inline for the preview, or ?download=1. */
export const Route = createFileRoute("/media/campaign-renders/$renderId")({
	server: {
		handlers: {
			GET: async ({ request, params }) => {
				const identity = await authorize(request, "user");
				if (identity instanceof Response) return identity;
				const file = await getRenderFile(getDb(), params.renderId);
				if (!file) return new Response("Not found", { status: 404 });
				const download = new URL(request.url).searchParams.has("download");
				return serveObject(
					getMedia(),
					file.object_key,
					{
						contentType: "video/mp4",
						filename: file.filename,
						disposition: download ? "attachment" : "inline",
					},
					request,
				);
			},
		},
	},
});
