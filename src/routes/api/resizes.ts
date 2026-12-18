import { createFileRoute } from "@tanstack/react-router";
import { idSchema } from "#/features/admin/schemas";
import { authorize } from "#/server/auth/guards.server";
import { getConfig, getDb, getMedia } from "#/server/config.server";
import { createResize } from "#/server/db/resizes.server";
import { json, readUpload } from "#/server/http/media.server";

/**
 * A new resize: the design in `file`, an optional game id in `gameId`.
 * Any member may create one.
 */
export const Route = createFileRoute("/api/resizes")({
	server: {
		handlers: {
			POST: async ({ request }) => {
				const identity = await authorize(request, "user");
				if (identity instanceof Response) return identity;
				const { maxUploadBytes } = getConfig();
				const upload = await readUpload(request, maxUploadBytes);
				if (upload instanceof Response) return upload;
				const rawGame = String(upload.fields.get("gameId") ?? "").trim();
				const game = rawGame ? idSchema.safeParse(rawGame) : null;
				if (game && !game.success)
					return json(
						{
							ok: false,
							code: "validation",
							message: "Pick a game from the list.",
						},
						400,
					);
				const result = await createResize(
					getDb(),
					getMedia(),
					{
						filename: upload.file.name,
						bytes: upload.bytes,
						gameId: game?.success ? game.data : null,
					},
					identity.email,
				);
				return json(result, result.ok ? 201 : 400);
			},
		},
	},
});
