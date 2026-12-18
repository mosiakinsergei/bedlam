import { createFileRoute } from "@tanstack/react-router";
import { authorize } from "#/server/auth/guards.server";
import { getDb, getMedia } from "#/server/config.server";
import { getResizeImageFile } from "#/server/db/resizes.server";
import { serveObject } from "#/server/http/media.server";

/** A resize's design painted out for one format, shown inline. */
export const Route = createFileRoute("/media/resize-images/$imageId")({
	server: {
		handlers: {
			GET: async ({ request, params }) => {
				const identity = await authorize(request, "user");
				if (identity instanceof Response) return identity;
				const file = await getResizeImageFile(getDb(), params.imageId);
				if (!file) return new Response("Not found", { status: 404 });
				return serveObject(
					getMedia(),
					file.object_key,
					{
						contentType: file.mime_type,
						filename: `expanded-${params.imageId}.png`,
						disposition: "inline",
					},
					request,
				);
			},
		},
	},
});
