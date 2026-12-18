import { createFileRoute } from "@tanstack/react-router";
import { PREVIEW_MIME, previewFilename } from "#/features/motion/files";
import { authorize } from "#/server/auth/guards.server";
import { getDb, getMedia } from "#/server/config.server";
import { getMotionFileForMedia } from "#/server/db/content.server";
import { serveObject } from "#/server/http/media.server";

/**
 * Plays (`?variant=play`, browser-playable files only), plays a MOV's WebM
 * preview (`?variant=preview`, once it is ready) or downloads a motion file.
 * Downloads are always the original.
 */
export const Route = createFileRoute("/media/motion/$fileId")({
	server: {
		handlers: {
			GET: async ({ request, params }) => {
				const identity = await authorize(request, "user");
				if (identity instanceof Response) return identity;
				const file = await getMotionFileForMedia(getDb(), params.fileId);
				if (!file) return new Response("Not found", { status: 404 });
				const variant = new URL(request.url).searchParams.get("variant");
				if (variant === "preview") {
					if (file.preview_status !== "ready" || !file.preview_key)
						return new Response("No preview", { status: 404 });
					return serveObject(
						getMedia(),
						file.preview_key,
						{
							contentType: PREVIEW_MIME,
							filename: previewFilename(file.original_filename),
							disposition: "inline",
						},
						request,
					);
				}
				const play = variant === "play";
				if (play && !file.inline_playback)
					return new Response("No preview", { status: 404 });
				return serveObject(
					getMedia(),
					file.object_key,
					{
						contentType: file.mime_type,
						filename: file.original_filename,
						disposition: play ? "inline" : "attachment",
					},
					request,
				);
			},
		},
	},
});
