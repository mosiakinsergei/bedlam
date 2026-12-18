import { createFileRoute } from "@tanstack/react-router";
import { authorize } from "#/server/auth/guards.server";
import { getDb, getMedia } from "#/server/config.server";
import { getAssetForMedia } from "#/server/db/content.server";
import { serveObject } from "#/server/http/media.server";

export const Route = createFileRoute("/media/$assetId")({
	server: {
		handlers: {
			GET: async ({ request, params }) => {
				const identity = await authorize(request, "user");
				if (identity instanceof Response) return identity;
				const asset = await getAssetForMedia(getDb(), params.assetId);
				if (!asset) return new Response("Not found", { status: 404 });
				const variant = new URL(request.url).searchParams.get("variant");
				if (variant === "preview") {
					if (asset.preview_key) {
						return serveObject(getMedia(), asset.preview_key, {
							contentType:
								asset.preview_mime_type ?? "application/octet-stream",
							filename: `preview-${asset.original_filename}`,
							disposition: "inline",
						});
					}
					if (!asset.inline_preview)
						return new Response("No preview", { status: 404 });
					return serveObject(getMedia(), asset.object_key, {
						contentType: asset.mime_type,
						filename: asset.original_filename,
						disposition: "inline",
					});
				}
				return serveObject(getMedia(), asset.object_key, {
					contentType: asset.mime_type,
					filename: asset.original_filename,
					disposition: "attachment",
				});
			},
		},
	},
});
