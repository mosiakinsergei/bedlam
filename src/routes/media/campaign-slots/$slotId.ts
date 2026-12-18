import { createFileRoute } from "@tanstack/react-router";
import { authorize } from "#/server/auth/guards.server";
import { getDb, getMedia } from "#/server/config.server";
import { getSlotFile } from "#/server/db/campaign-slots.server";
import { serveObject } from "#/server/http/media.server";

/** A slot take: the reels a video model made for a campaign, or its cut-out. */
export const Route = createFileRoute("/media/campaign-slots/$slotId")({
	server: {
		handlers: {
			GET: async ({ request, params }) => {
				const identity = await authorize(request, "user");
				if (identity instanceof Response) return identity;
				// ?cut=1: the take cut out of its background.
				const cut = new URL(request.url).searchParams.get("cut") === "1";
				const file = await getSlotFile(getDb(), params.slotId, cut);
				if (!file) return new Response("Not found", { status: 404 });
				const ext = file.object_key.split(".").pop() ?? "bin";
				return serveObject(
					getMedia(),
					file.object_key,
					{
						contentType: file.mime_type,
						filename: `slot-${params.slotId}${cut ? "-cut" : ""}.${ext}`,
						disposition: "inline",
					},
					request,
				);
			},
		},
	},
});
