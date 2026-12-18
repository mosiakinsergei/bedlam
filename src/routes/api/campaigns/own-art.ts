import { createFileRoute } from "@tanstack/react-router";
import { campaignInput } from "#/features/campaigns/schemas";
import { authorize } from "#/server/auth/guards.server";
import { getAiKeys, getConfig, getDb, getMedia } from "#/server/config.server";
import { createWithOwnArt } from "#/server/db/own-art.server";
import { json, readUpload } from "#/server/http/media.server";

/**
 * New campaign with the person's own art: the questionnaire's answers as
 * JSON in `campaign`, the art in `file`. Any member may create one.
 */
export const Route = createFileRoute("/api/campaigns/own-art")({
	server: {
		handlers: {
			POST: async ({ request }) => {
				const identity = await authorize(request, "user");
				if (identity instanceof Response) return identity;
				const { maxUploadBytes } = getConfig();
				const upload = await readUpload(request, maxUploadBytes);
				if (upload instanceof Response) return upload;
				let raw: unknown = null;
				try {
					raw = JSON.parse(String(upload.fields.get("campaign") ?? ""));
				} catch {}
				const input = campaignInput.safeParse(raw);
				if (!input.success)
					return json(
						{
							ok: false,
							code: "validation",
							message:
								input.error.issues[0]?.message ?? "Invalid campaign answers.",
						},
						400,
					);
				const result = await createWithOwnArt(
					getDb(),
					getMedia(),
					input.data,
					{ filename: upload.file.name, bytes: upload.bytes },
					identity.email,
					getAiKeys(),
				);
				return json(result, result.ok ? 201 : 400);
			},
		},
	},
});
