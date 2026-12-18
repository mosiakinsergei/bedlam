import { createFileRoute } from "@tanstack/react-router";
import { authorize } from "#/server/auth/guards.server";
import { getDb, getMedia } from "#/server/config.server";
import { getSlotFile } from "#/server/db/slot-studio.server";
import { serveObject } from "#/server/http/media.server";

/** A prepared file of a game's built slot (an animation atlas), ?path=<name>. */
export const Route = createFileRoute("/media/slot-files/$gameId")({
	server: {
		handlers: {
			GET: async ({ request, params }) => {
				const identity = await authorize(request, "user");
				if (identity instanceof Response) return identity;
				const path = new URL(request.url).searchParams.get("path") ?? "";
				const file = path
					? await getSlotFile(getDb(), params.gameId, path)
					: null;
				if (!file) return new Response("Not found", { status: 404 });
				return serveObject(
					getMedia(),
					file.object_key,
					{
						contentType: file.mime_type,
						filename: path,
						disposition: "inline",
					},
					request,
				);
			},
		},
	},
});
