import { createFileRoute } from "@tanstack/react-router";
import { authorize } from "#/server/auth/guards.server";
import { getDb, getMedia } from "#/server/config.server";
import { getResizeSourceFile } from "#/server/db/resizes.server";
import { serveObject } from "#/server/http/media.server";

/** A resize's uploaded design: inline, or ?download=1. */
export const Route = createFileRoute("/media/resizes/$resizeId")({
	server: {
		handlers: {
			GET: async ({ request, params }) => {
				const identity = await authorize(request, "user");
				if (identity instanceof Response) return identity;
				const file = await getResizeSourceFile(getDb(), params.resizeId);
				if (!file) return new Response("Not found", { status: 404 });
				const download = new URL(request.url).searchParams.has("download");
				return serveObject(
					getMedia(),
					file.object_key,
					{
						contentType: file.mime_type,
						filename: file.original_filename,
						disposition: download ? "attachment" : "inline",
					},
					request,
				);
			},
		},
	},
});
