import { createFileRoute } from "@tanstack/react-router";
import { authorizeOwner } from "#/server/auth/ownership.server";
import { getDb, getMedia } from "#/server/config.server";
import { json } from "#/server/http/media.server";
import { abortMotionUpload } from "#/server/storage/motion.server";

export const Route = createFileRoute("/api/motion-uploads/$uploadId/abort")({
	server: {
		handlers: {
			POST: async ({ request, params }) => {
				const identity = await authorizeOwner(
					request,
					"motionUpload",
					params.uploadId,
				);
				if (identity instanceof Response) return identity;
				return json(
					await abortMotionUpload(getDb(), getMedia(), params.uploadId),
				);
			},
		},
	},
});
