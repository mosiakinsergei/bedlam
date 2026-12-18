import { createFileRoute } from "@tanstack/react-router";
import { motionCompleteInput } from "#/features/motion/files";
import { authorizeOwner } from "#/server/auth/ownership.server";
import { getDb, getMedia, getRenderer } from "#/server/config.server";
import { json, readJson } from "#/server/http/media.server";
import { completeMotionUpload } from "#/server/storage/motion.server";
import { nudgePreviews } from "#/server/storage/motion-previews.server";

export const Route = createFileRoute("/api/motion-uploads/$uploadId/complete")({
	server: {
		handlers: {
			POST: async ({ request, params }) => {
				const identity = await authorizeOwner(
					request,
					"motionUpload",
					params.uploadId,
				);
				if (identity instanceof Response) return identity;
				const body = await readJson(request, motionCompleteInput);
				if (body instanceof Response) return body;
				const result = await completeMotionUpload(
					getDb(),
					getMedia(),
					{ uploadId: params.uploadId, parts: body.parts },
					identity.email,
				);
				if (result.ok && result.value.preview)
					await nudgePreviews(getRenderer());
				return json(
					result,
					result.ok ? 201 : result.code === "not_found" ? 404 : 400,
				);
			},
		},
	},
});
