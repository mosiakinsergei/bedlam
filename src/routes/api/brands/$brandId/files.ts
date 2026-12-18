import { createFileRoute } from "@tanstack/react-router";
import {
	BRAND_FILE_KINDS,
	type BrandFileKind,
} from "#/features/automation/brand-files";
import { authorize } from "#/server/auth/guards.server";
import { getConfig, getDb, getMedia } from "#/server/config.server";
import { intField, json, readUpload } from "#/server/http/media.server";
import { uploadBrandFile } from "#/server/storage/brand-files.server";

/** Uploads one brand kit file. Admin only. */
export const Route = createFileRoute("/api/brands/$brandId/files")({
	server: {
		handlers: {
			POST: async ({ request, params }) => {
				const identity = await authorize(request, "admin");
				if (identity instanceof Response) return identity;
				const { maxUploadBytes } = getConfig();
				const upload = await readUpload(request, maxUploadBytes);
				if (upload instanceof Response) return upload;
				const kind = upload.fields.get("kind");
				if (!BRAND_FILE_KINDS.includes(kind as BrandFileKind)) {
					return json(
						{ ok: false, code: "validation", message: "Choose a file type." },
						400,
					);
				}
				const label = upload.fields.get("label");
				const result = await uploadBrandFile(
					getDb(),
					getMedia(),
					{
						brandId: params.brandId,
						kind: kind as BrandFileKind,
						filename: upload.file.name,
						bytes: upload.bytes,
						label: typeof label === "string" ? label.slice(0, 200) : undefined,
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
