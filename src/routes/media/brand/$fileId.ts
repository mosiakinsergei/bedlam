import { createFileRoute } from "@tanstack/react-router";
import { authorize } from "#/server/auth/guards.server";
import { getDb, getMedia } from "#/server/config.server";
import { getBrandFileForMedia } from "#/server/db/brand-kits.server";
import { serveObject } from "#/server/http/media.server";

/** Shows (`?variant=inline`, safe files only) or downloads a brand kit file. */
export const Route = createFileRoute("/media/brand/$fileId")({
	server: {
		handlers: {
			GET: async ({ request, params }) => {
				const identity = await authorize(request, "user");
				if (identity instanceof Response) return identity;
				const file = await getBrandFileForMedia(getDb(), params.fileId);
				if (!file) return new Response("Not found", { status: 404 });
				const inline =
					new URL(request.url).searchParams.get("variant") === "inline";
				if (inline && !file.inline_preview)
					return new Response("No preview", { status: 404 });
				return serveObject(
					getMedia(),
					file.object_key,
					{
						contentType: file.mime_type,
						filename: file.original_filename,
						disposition: inline ? "inline" : "attachment",
					},
					request,
				);
			},
		},
	},
});
