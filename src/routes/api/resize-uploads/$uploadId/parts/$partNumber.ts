import { createFileRoute } from "@tanstack/react-router";
import { MOTION_PART_BYTES } from "#/features/motion/files";
import { authorizeOwner } from "#/server/auth/ownership.server";
import { getDb, getMedia } from "#/server/config.server";
import { json } from "#/server/http/media.server";
import { uploadResizePart } from "#/server/storage/resize-uploads.server";

/** Receives one fixed-size part of a Resizer video as a raw body. */
export const Route = createFileRoute(
	"/api/resize-uploads/$uploadId/parts/$partNumber",
)({
	server: {
		handlers: {
			PUT: async ({ request, params }) => {
				const identity = await authorizeOwner(
					request,
					"resizeUpload",
					params.uploadId,
				);
				if (identity instanceof Response) return identity;
				const partNumber = /^\d{1,5}$/.test(params.partNumber)
					? Number(params.partNumber)
					: 0;
				const declared = Number(request.headers.get("Content-Length") ?? "0");
				if (declared > MOTION_PART_BYTES)
					return json(
						{ ok: false, code: "validation", message: "Part is too large." },
						413,
					);
				const bytes = new Uint8Array(await request.arrayBuffer());
				if (bytes.byteLength > MOTION_PART_BYTES)
					return json(
						{ ok: false, code: "validation", message: "Part is too large." },
						413,
					);
				const result = await uploadResizePart(getDb(), getMedia(), {
					uploadId: params.uploadId,
					partNumber,
					bytes,
				});
				return json(
					result,
					result.ok ? 200 : result.code === "not_found" ? 404 : 400,
				);
			},
		},
	},
});
