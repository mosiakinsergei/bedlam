import { createFileRoute } from "@tanstack/react-router";
import { authorize } from "#/server/auth/guards.server";
import { getDb, getMedia } from "#/server/config.server";
import { builtLayerFile } from "#/server/db/built-slot-layers.server";
import { serveObject } from "#/server/http/media.server";

/** A built slot's layer clip (ProRes 4444) for the After Effects export. */
export const Route = createFileRoute("/media/built-layers/$layerId")({
	server: {
		handlers: {
			GET: async ({ request, params }) => {
				const identity = await authorize(request, "user");
				if (identity instanceof Response) return identity;
				const file = await builtLayerFile(getDb(), params.layerId);
				if (!file) return new Response("Not found", { status: 404 });
				return serveObject(
					getMedia(),
					file.object_key,
					{
						contentType: "video/quicktime",
						filename: `${file.layer}_${file.format_id}.mov`,
						disposition: "attachment",
					},
					request,
				);
			},
		},
	},
});
