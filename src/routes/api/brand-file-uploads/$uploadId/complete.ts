import { createFileRoute } from "@tanstack/react-router";
import { motionCompleteInput } from "#/features/motion/files";
import { authorize } from "#/server/auth/guards.server";
import { getDb, getMedia } from "#/server/config.server";
import { json, readJson } from "#/server/http/media.server";
import { completeBrandVideoUpload } from "#/server/storage/brand-files.server";

export const Route = createFileRoute(
	"/api/brand-file-uploads/$uploadId/complete",
)({
	server: {
		handlers: {
			POST: async ({ request, params }) => {
				const identity = await authorize(request, "admin");
				if (identity instanceof Response) return identity;
				const body = await readJson(request, motionCompleteInput);
				if (body instanceof Response) return body;
				const result = await completeBrandVideoUpload(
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
