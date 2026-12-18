import { createFileRoute } from "@tanstack/react-router";
import { MOTION_PART_BYTES } from "#/features/motion/files";
import { authorize } from "#/server/auth/guards.server";
import { getDb, getMedia } from "#/server/config.server";
import { json } from "#/server/http/media.server";
import { uploadBrandVideoPart } from "#/server/storage/brand-files.server";

/** Receives one fixed-size part of a chunked brand kit video upload as a raw body. */
export const Route = createFileRoute(
	"/api/brand-file-uploads/$uploadId/parts/$partNumber",
)({
	server: {
		handlers: {
			PUT: async ({ request, params }) => {
				const identity = await authorize(request, "admin");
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
				const result = await uploadBrandVideoPart(getDb(), getMedia(), {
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
