import { createFileRoute } from "@tanstack/react-router";
import { authorize } from "#/server/auth/guards.server";
import { getConfig, getDb, getMedia } from "#/server/config.server";
import { intField, json, readUpload } from "#/server/http/media.server";
import { uploadComplianceFile } from "#/server/storage/brand-files.server";

/** Uploads a market licence badge. Admin only. */
export const Route = createFileRoute("/api/markets/$marketId/compliance-files")(
	{
		server: {
			handlers: {
				POST: async ({ request, params }) => {
					const identity = await authorize(request, "admin");
					if (identity instanceof Response) return identity;
					const { maxUploadBytes } = getConfig();
					const upload = await readUpload(request, maxUploadBytes);
					if (upload instanceof Response) return upload;
					const label = upload.fields.get("label");
					const result = await uploadComplianceFile(
						getDb(),
						getMedia(),
						{
							marketId: params.marketId,
							filename: upload.file.name,
							bytes: upload.bytes,
							label:
								typeof label === "string" ? label.slice(0, 200) : undefined,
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
	},
);
