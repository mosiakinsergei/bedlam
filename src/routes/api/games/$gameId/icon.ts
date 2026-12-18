import { createFileRoute } from "@tanstack/react-router";
import { MAX_ICON_BYTES } from "#/features/assets/files";
import { authorize } from "#/server/auth/guards.server";
import { getDb, getMedia } from "#/server/config.server";
import { json, readUpload } from "#/server/http/media.server";
import { setGameIcon } from "#/server/storage/assets.server";

export const Route = createFileRoute("/api/games/$gameId/icon")({
	server: {
		handlers: {
			POST: async ({ request, params }) => {
				const identity = await authorize(request, "admin");
				if (identity instanceof Response) return identity;
				const upload = await readUpload(request, MAX_ICON_BYTES);
				if (upload instanceof Response) return upload;
				const result = await setGameIcon(
					getDb(),
					getMedia(),
					{
						gameId: params.gameId,
						filename: upload.file.name,
						bytes: upload.bytes,
					},
					identity.email,
				);
				return json(result, result.ok ? 200 : 400);
			},
		},
	},
});
