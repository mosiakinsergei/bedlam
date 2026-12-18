import { createFileRoute } from "@tanstack/react-router";
import { authorize } from "#/server/auth/guards.server";
import { getDb, getMedia } from "#/server/config.server";
import { getResizeRenderFile } from "#/server/db/resizes.server";
import { serveObject } from "#/server/http/media.server";

/** A finished Resizer file (PNG, JPEG or MP4): inline, or ?download=1. */
export const Route = createFileRoute("/media/resize-renders/$renderId")({
	server: {
		handlers: {
			GET: async ({ request, params }) => {
				const identity = await authorize(request, "user");
				if (identity instanceof Response) return identity;
				const file = await getResizeRenderFile(getDb(), params.renderId);
				if (!file) return new Response("Not found", { status: 404 });
				const download = new URL(request.url).searchParams.has("download");
				return serveObject(
					getMedia(),
					file.object_key,
					{
						contentType:
							file.file_type === "mp4"
								? "video/mp4"
								: file.file_type === "jpeg"
									? "image/jpeg"
									: "image/png",
						filename: file.filename,
						disposition: download ? "attachment" : "inline",
					},
					request,
				);
			},
		},
	},
});
