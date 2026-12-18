import { createFileRoute } from "@tanstack/react-router";
import { resizeUploadStart } from "#/features/resizer/schemas";
import { authorize } from "#/server/auth/guards.server";
import { getConfig, getDb, getMedia } from "#/server/config.server";
import { json, readJson } from "#/server/http/media.server";
import { startResizeUpload } from "#/server/storage/resize-uploads.server";

/** Starts a Resizer video's chunked upload. Any member may start one. */
export const Route = createFileRoute("/api/resize-uploads")({
	server: {
		handlers: {
			POST: async ({ request }) => {
				const identity = await authorize(request, "user");
				if (identity instanceof Response) return identity;
				const body = await readJson(request, resizeUploadStart);
				if (body instanceof Response) return body;
				const result = await startResizeUpload(
					getDb(),
					getMedia(),
					body,
					identity.email,
					{ maxBytes: getConfig().maxMotionBytes },
				);
				return json(result, result.ok ? 201 : 400);
			},
		},
	},
});
