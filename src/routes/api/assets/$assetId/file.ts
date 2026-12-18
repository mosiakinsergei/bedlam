import { createFileRoute } from "@tanstack/react-router";
import { authorizeOwner } from "#/server/auth/ownership.server";
import { getConfig, getDb, getMedia } from "#/server/config.server";
import { intField, json, readUpload } from "#/server/http/media.server";
import {
	replaceAssetFile,
	setAssetPreview,
} from "#/server/storage/assets.server";

/** Replaces an asset's original (`?target=original`) or preview derivative (`?target=preview`). */
export const Route = createFileRoute("/api/assets/$assetId/file")({
	server: {
		handlers: {
			POST: async ({ request, params }) => {
				const identity = await authorizeOwner(request, "asset", params.assetId);
				if (identity instanceof Response) return identity;
				const { maxUploadBytes } = getConfig();
				const upload = await readUpload(request, maxUploadBytes);
				if (upload instanceof Response) return upload;
				const revision = intField(upload.fields, "revision");
				if (!revision)
					return json(
						{ ok: false, code: "validation", message: "Missing revision." },
						400,
					);
				const target = new URL(request.url).searchParams.get("target");
				const input = {
					assetId: params.assetId,
					revision,
					filename: upload.file.name,
					bytes: upload.bytes,
				};
				const result =
					target === "preview"
						? await setAssetPreview(
								getDb(),
								getMedia(),
								input,
								identity.email,
								{ maxBytes: maxUploadBytes },
							)
						: await replaceAssetFile(
								getDb(),
								getMedia(),
								{
									...input,
									width: intField(upload.fields, "width"),
									height: intField(upload.fields, "height"),
								},
								identity.email,
								{ maxBytes: maxUploadBytes },
							);
				return json(
					result,
					result.ok ? 200 : result.code === "conflict" ? 409 : 400,
				);
			},
		},
	},
});
