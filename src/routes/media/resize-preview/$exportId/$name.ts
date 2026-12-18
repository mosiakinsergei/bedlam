import { createFileRoute } from "@tanstack/react-router";
import { authorize } from "#/server/auth/guards.server";
import { getDb, getMedia } from "#/server/config.server";
import { exportPreviewFile } from "#/server/db/resizes.server";
import { serveObject } from "#/server/http/media.server";

/** A file an export's ads use, read by the Resizer's preview. */
export const Route = createFileRoute("/media/resize-preview/$exportId/$name")({
	server: {
		handlers: {
			GET: async ({ request, params }) => {
				const identity = await authorize(request, "user");
				if (identity instanceof Response) return identity;
				const file = await exportPreviewFile(
					getDb(),
					params.exportId,
					params.name,
				);
				if (!file) return new Response("Not found", { status: 404 });
				return serveObject(
					getMedia(),
					file.key,
					{
						contentType: file.mime,
						filename: params.name,
						disposition: "inline",
					},
					request,
				);
			},
		},
	},
});
