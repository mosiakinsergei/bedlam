import { createFileRoute } from "@tanstack/react-router";
import { ASSET_CATEGORIES, type AssetCategory } from "#/features/assets/files";
import { authorize } from "#/server/auth/guards.server";
import { getConfig, getDb, getMedia } from "#/server/config.server";
import { intField, json, readUpload } from "#/server/http/media.server";
import { uploadAsset } from "#/server/storage/assets.server";

export const Route = createFileRoute("/api/games/$gameId/assets")({
	server: {
		handlers: {
			POST: async ({ request, params }) => {
				const identity = await authorize(request, "user");
				if (identity instanceof Response) return identity;
				const { maxUploadBytes } = getConfig();
				const upload = await readUpload(request, maxUploadBytes);
				if (upload instanceof Response) return upload;
				const category = upload.fields.get("category");
				if (!ASSET_CATEGORIES.includes(category as AssetCategory)) {
					return json(
						{
							ok: false,
							code: "validation",
							message: "Choose Logo, Character, or Assets.",
						},
						400,
					);
				}
				const label = upload.fields.get("label");
				const result = await uploadAsset(
					getDb(),
					getMedia(),
					{
						gameId: params.gameId,
						category: category as AssetCategory,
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
