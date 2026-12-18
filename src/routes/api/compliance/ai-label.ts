import { createFileRoute } from "@tanstack/react-router";
import { authorize } from "#/server/auth/guards.server";
import { getConfig, getDb, getMedia } from "#/server/config.server";
import { intField, json, readUpload } from "#/server/http/media.server";
import { uploadAiLabel } from "#/server/storage/shared-compliance.server";

/** Uploads (or replaces) the AI label every European market uses. Admin only. */
export const Route = createFileRoute("/api/compliance/ai-label")({
	server: {
		handlers: {
			POST: async ({ request }) => {
				const identity = await authorize(request, "admin");
				if (identity instanceof Response) return identity;
				const { maxUploadBytes } = getConfig();
				const upload = await readUpload(request, maxUploadBytes);
				if (upload instanceof Response) return upload;
				const result = await uploadAiLabel(
					getDb(),
					getMedia(),
					{
						filename: upload.file.name,
						bytes: upload.bytes,
						width: intField(upload.fields, "width"),
						height: intField(upload.fields, "height"),
					},
					identity.email,
					{ maxBytes: maxUploadBytes },
				);
				return json(result, result.ok ? 201 : 400);
			},
		},
	},
});
