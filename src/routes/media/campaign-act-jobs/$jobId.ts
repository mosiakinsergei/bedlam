import { createFileRoute } from "@tanstack/react-router";
import { authorize } from "#/server/auth/guards.server";
import { getDb, getMedia } from "#/server/config.server";
import { getActJobFile } from "#/server/db/campaign-acts.server";
import { serveObject } from "#/server/http/media.server";

/** A still or clip of an act of a video in acts, for anyone signed in. */
export const Route = createFileRoute("/media/campaign-act-jobs/$jobId")({
	server: {
		handlers: {
			GET: async ({ request, params }) => {
				const identity = await authorize(request, "user");
				if (identity instanceof Response) return identity;
				const file = await getActJobFile(getDb(), params.jobId);
				if (!file) return new Response("Not found", { status: 404 });
				const ext = file.object_key.split(".").pop() ?? "bin";
				return serveObject(
					getMedia(),
					file.object_key,
					{
						contentType: file.mime_type,
						filename: `act-${params.jobId}.${ext}`,
						disposition: "inline",
					},
					request,
				);
			},
		},
	},
});
