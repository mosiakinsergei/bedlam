import { createFileRoute } from "@tanstack/react-router";
import { aeCopyKey, needsAeCopy } from "#/render/ae-copy";
import { authorize } from "#/server/auth/guards.server";
import { getDb, getMedia } from "#/server/config.server";
import { previewFile } from "#/server/db/campaign-renders.server";
import { serveObject } from "#/server/http/media.server";

/**
 * A file the campaign's videos use, read by the live preview and the After
 * Effects export. `?ae=1` serves a WebM's After Effects copy (a MOV made by
 * the render Worker) instead; 404 until it is made.
 */
export const Route = createFileRoute("/media/render-preview/$campaignId/$name")(
	{
		server: {
			handlers: {
				GET: async ({ request, params }) => {
					const identity = await authorize(request, "user");
					if (identity instanceof Response) return identity;
					const file = await previewFile(
						getDb(),
						params.campaignId,
						params.name,
					);
					if (!file) return new Response("Not found", { status: 404 });
					if (new URL(request.url).searchParams.get("ae") === "1") {
						if (!needsAeCopy(file.mime))
							return new Response("Not found", { status: 404 });
						return serveObject(
							getMedia(),
							aeCopyKey(file.key),
							{
								contentType: "video/quicktime",
								filename: params.name.replace(/\.[a-z0-9]+$/i, ".mov"),
								disposition: "attachment",
							},
							request,
						);
					}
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
