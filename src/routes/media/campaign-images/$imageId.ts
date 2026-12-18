import { createFileRoute } from "@tanstack/react-router";
import { authorize } from "#/server/auth/guards.server";
import { getDb, getMedia } from "#/server/config.server";
import { getCampaignImageFile } from "#/server/db/static-campaigns.server";
import { serveObject } from "#/server/http/media.server";

/** A generated static campaign image, shown inline. */
export const Route = createFileRoute("/media/campaign-images/$imageId")({
	server: {
		handlers: {
			GET: async ({ request, params }) => {
				const identity = await authorize(request, "user");
				if (identity instanceof Response) return identity;
				const file = await getCampaignImageFile(getDb(), params.imageId);
				if (!file) return new Response("Not found", { status: 404 });
				return serveObject(
					getMedia(),
					file.object_key,
					{
						contentType: file.mime_type,
						filename: `art-${params.imageId}.png`,
						disposition: "inline",
					},
					request,
				);
			},
		},
	},
});
