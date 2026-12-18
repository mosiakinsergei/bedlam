import { createFileRoute } from "@tanstack/react-router";
import { authorize } from "#/server/auth/guards.server";
import { getDb, getMedia } from "#/server/config.server";
import { getJobFile } from "#/server/db/campaigns.server";
import { serveObject } from "#/server/http/media.server";

/** A generated character still or hook clip, shown inline to admins. */
export const Route = createFileRoute("/media/campaign-jobs/$jobId")({
	server: {
		handlers: {
			GET: async ({ request, params }) => {
				const identity = await authorize(request, "user");
				if (identity instanceof Response) return identity;
				const file = await getJobFile(getDb(), params.jobId);
				if (!file) return new Response("Not found", { status: 404 });
				const ext = file.object_key.split(".").pop() ?? "bin";
				return serveObject(
					getMedia(),
					file.object_key,
					{
						contentType: file.mime_type,
						filename: `generated-${params.jobId}.${ext}`,
						disposition: "inline",
					},
					request,
				);
			},
		},
	},
});
