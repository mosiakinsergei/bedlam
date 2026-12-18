import { createFileRoute } from "@tanstack/react-router";
import { motionStartInput } from "#/features/motion/files";
import { authorize } from "#/server/auth/guards.server";
import { getConfig, getDb, getMedia } from "#/server/config.server";
import { json, readJson } from "#/server/http/media.server";
import { startMotionUpload } from "#/server/storage/motion.server";

/** Starts a chunked motion file upload; parts follow under /api/motion-uploads. */
export const Route = createFileRoute("/api/games/$gameId/motion")({
	server: {
		handlers: {
			POST: async ({ request, params }) => {
				const identity = await authorize(request, "user");
				if (identity instanceof Response) return identity;
				const body = await readJson(request, motionStartInput);
				if (body instanceof Response) return body;
				const result = await startMotionUpload(
					getDb(),
					getMedia(),
					{ gameId: params.gameId, ...body },
					identity.email,
					{ maxBytes: getConfig().maxMotionBytes },
				);
				return json(
					result,
					result.ok ? 201 : result.code === "not_found" ? 404 : 400,
				);
			},
		},
	},
});
