import { createFileRoute } from "@tanstack/react-router";
import { authorize } from "#/server/auth/guards.server";
import { getDb, getMedia } from "#/server/config.server";
import { getComplianceFileForMedia } from "#/server/db/compliance.server";
import { serveObject } from "#/server/http/media.server";

/** Shows (`?variant=inline`, safe files only) or downloads a market compliance file. */
export const Route = createFileRoute("/media/compliance/$fileId")({
	server: {
		handlers: {
			GET: async ({ request, params }) => {
				const identity = await authorize(request, "user");
				if (identity instanceof Response) return identity;
				const file = await getComplianceFileForMedia(getDb(), params.fileId);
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
