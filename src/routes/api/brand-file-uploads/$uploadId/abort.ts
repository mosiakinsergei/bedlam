import { createFileRoute } from "@tanstack/react-router";
import { authorize } from "#/server/auth/guards.server";
import { getDb, getMedia } from "#/server/config.server";
import { json } from "#/server/http/media.server";
import { abortBrandVideoUpload } from "#/server/storage/brand-files.server";

export const Route = createFileRoute("/api/brand-file-uploads/$uploadId/abort")(
	{
		server: {
			handlers: {
				POST: async ({ request, params }) => {
					const identity = await authorize(request, "admin");
					if (identity instanceof Response) return identity;
					return json(
						await abortBrandVideoUpload(getDb(), getMedia(), params.uploadId),
					);
				},
			},
		},
	},
);
