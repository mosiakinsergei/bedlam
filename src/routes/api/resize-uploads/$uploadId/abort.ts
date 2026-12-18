import { createFileRoute } from "@tanstack/react-router";
import { authorizeOwner } from "#/server/auth/ownership.server";
import { getDb, getMedia } from "#/server/config.server";
import { json } from "#/server/http/media.server";
import { abortResizeUpload } from "#/server/storage/resize-uploads.server";

export const Route = createFileRoute("/api/resize-uploads/$uploadId/abort")({
	server: {
		handlers: {
			POST: async ({ request, params }) => {
				const identity = await authorizeOwner(
					request,
					"resizeUpload",
					params.uploadId,
				);
				if (identity instanceof Response) return identity;
				return json(
					await abortResizeUpload(getDb(), getMedia(), params.uploadId),
				);
			},
		},
	},
});
