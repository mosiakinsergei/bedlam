import { createFileRoute } from "@tanstack/react-router";
import { motionCompleteInput } from "#/features/motion/files";
import { authorizeOwner } from "#/server/auth/ownership.server";
import { getDb, getMedia } from "#/server/config.server";
import { json, readJson } from "#/server/http/media.server";
import { completeResizeUpload } from "#/server/storage/resize-uploads.server";

/** Finishes a Resizer video's upload and makes the resize. */
export const Route = createFileRoute("/api/resize-uploads/$uploadId/complete")({
	server: {
		handlers: {
			POST: async ({ request, params }) => {
				const identity = await authorizeOwner(
					request,
					"resizeUpload",
					params.uploadId,
				);
				if (identity instanceof Response) return identity;
				const body = await readJson(request, motionCompleteInput);
				if (body instanceof Response) return body;
				const result = await completeResizeUpload(
					getDb(),
					getMedia(),
					{ uploadId: params.uploadId, parts: body.parts },
					identity.email,
				);
				return json(
					result,
					result.ok ? 201 : result.code === "not_found" ? 404 : 400,
				);
			},
		},
	},
});
