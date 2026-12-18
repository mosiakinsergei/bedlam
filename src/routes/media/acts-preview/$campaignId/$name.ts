import { createFileRoute } from "@tanstack/react-router";
import { authorize } from "#/server/auth/guards.server";
import { getDb, getMedia } from "#/server/config.server";
import { actsPreviewFile } from "#/server/db/campaign-acts-render.server";
import { serveObject } from "#/server/http/media.server";

/** A file a campaign's video in acts uses, read by its live preview. */
export const Route = createFileRoute("/media/acts-preview/$campaignId/$name")({
	server: {
		handlers: {
			GET: async ({ request, params }) => {
				const identity = await authorize(request, "user");
				if (identity instanceof Response) return identity;
				const file = await actsPreviewFile(
					getDb(),
					params.campaignId,
					params.name,
				);
				if (!file) return new Response("Not found", { status: 404 });
				return serveObject(
					getMedia(),
					file.key,
					{
						contentType: file.mime,
						filename: params.name,
						disposition: "inline",
					},
					request,
				);
			},
		},
	},
});
