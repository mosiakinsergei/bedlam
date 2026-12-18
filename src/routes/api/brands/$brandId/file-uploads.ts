import { createFileRoute } from "@tanstack/react-router";
import { brandVideoStartInput } from "#/features/automation/brand-files";
import { authorize } from "#/server/auth/guards.server";
import { getConfig, getDb, getMedia } from "#/server/config.server";
import { json, readJson } from "#/server/http/media.server";
import { startBrandVideoUpload } from "#/server/storage/brand-files.server";

/**
 * Starts a chunked brand kit video upload; parts follow under
 * /api/brand-file-uploads. Admin only.
 */
export const Route = createFileRoute("/api/brands/$brandId/file-uploads")({
	server: {
		handlers: {
			POST: async ({ request, params }) => {
				const identity = await authorize(request, "admin");
				if (identity instanceof Response) return identity;
				const { maxMotionBytes } = getConfig();
				const body = await readJson(request, brandVideoStartInput);
				if (body instanceof Response) return body;
				const result = await startBrandVideoUpload(
					getDb(),
					getMedia(),
					{ brandId: params.brandId, ...body },
					identity.email,
					{ maxBytes: maxMotionBytes },
				);
				return json(
					result,
					result.ok ? 201 : result.code === "not_found" ? 404 : 400,
				);
			},
		},
	},
});
