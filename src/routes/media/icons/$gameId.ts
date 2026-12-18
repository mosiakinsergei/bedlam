import { createFileRoute } from "@tanstack/react-router";
import { authorize } from "#/server/auth/guards.server";
import { getDb, getMedia } from "#/server/config.server";
import { getIconForMedia } from "#/server/db/content.server";
import { serveObject } from "#/server/http/media.server";

export const Route = createFileRoute("/media/icons/$gameId")({
	server: {
		handlers: {
			GET: async ({ request, params }) => {
				const identity = await authorize(request, "user");
				if (identity instanceof Response) return identity;
				const icon = await getIconForMedia(getDb(), params.gameId);
				// ?variant=logo serves the larger page logo, falling back to the thumbnail.
				const wantsLogo =
					new URL(request.url).searchParams.get("variant") === "logo";
				const key = (wantsLogo && icon?.logo_key) || icon?.icon_key;
				if (!icon || !key) return new Response("Not found", { status: 404 });
				const isLogo = key === icon.logo_key;
				return serveObject(getMedia(), key, {
					contentType:
						(isLogo ? icon.logo_content_type : icon.icon_content_type) ??
						"application/octet-stream",
					filename: isLogo ? "logo" : "icon",
					disposition: "inline",
				});
			},
		},
	},
});
