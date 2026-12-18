import { createFileRoute } from "@tanstack/react-router";
import { authorize } from "#/server/auth/guards.server";
import { getDb, getMedia } from "#/server/config.server";
import { staticPreviewFile } from "#/server/db/static-campaigns.server";
import { serveObject } from "#/server/http/media.server";

/** A file the campaign's static ads use, read by the editor's preview. */
export const Route = createFileRoute("/media/static-preview/$campaignId/$name")(
	{
		server: {
			handlers: {
				GET: async ({ request, params }) => {
					const identity = await authorize(request, "user");
					if (identity instanceof Response) return identity;
					const file = await staticPreviewFile(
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
	},
);
