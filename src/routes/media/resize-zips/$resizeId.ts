import { createFileRoute } from "@tanstack/react-router";
import { Zip, ZipPassThrough } from "fflate";
import { idSchema } from "#/features/admin/schemas";
import { contentDisposition } from "#/features/assets/files";
import { authorize, SECURITY_HEADERS } from "#/server/auth/guards.server";
import { getDb, getMedia } from "#/server/config.server";
import { getResizeZipFiles } from "#/server/db/resizes.server";

/**
 * Every export's latest finished files as one ZIP, a folder per export;
 * `?export=<id>` for one export's alone. Streamed file by file, stored as
 * they are (PNG, JPEG and MP4 are compressed already), so a set of videos
 * never sits in the Worker's memory at once.
 */
export const Route = createFileRoute("/media/resize-zips/$resizeId")({
	server: {
		handlers: {
			GET: async ({ request, params }) => {
				const identity = await authorize(request, "user");
				if (identity instanceof Response) return identity;
				const raw = new URL(request.url).searchParams.get("export");
				const exportId = raw ? idSchema.safeParse(raw) : null;
				const rows =
					exportId && !exportId.success
						? []
						: await getResizeZipFiles(
								getDb(),
								params.resizeId,
								exportId?.success ? exportId.data : undefined,
							);
				if (rows.length === 0)
					return new Response("Not found", {
						status: 404,
						headers: SECURITY_HEADERS,
					});
				const bucket = getMedia();
				const { readable, writable } = new TransformStream<Uint8Array>();
				const writer = writable.getWriter();
				const zip = new Zip((error, chunk, final) => {
					if (error) {
						void writer.abort(error);
						return;
					}
					void writer.write(chunk);
					if (final) void writer.close();
				});
				const fill = async () => {
					for (const row of rows) {
						const object = await bucket.get(row.object_key);
						if (!object) continue;
						const entry = new ZipPassThrough(row.path);
						zip.add(entry);
						const reader = object.body.getReader();
						for (;;) {
							const { done, value } = await reader.read();
							if (done) break;
							entry.push(value);
							// Waits while the response is read more slowly than R2 sends.
							await writer.ready;
						}
						entry.push(new Uint8Array(0), true);
					}
					zip.end();
				};
				fill().catch((error) => void writer.abort(error));
				const headers = new Headers(SECURITY_HEADERS);
				headers.set("Content-Type", "application/zip");
				headers.set(
					"Content-Disposition",
					contentDisposition("attachment", rows[0].zipName),
				);
				headers.set("Cache-Control", "private, no-store");
				return new Response(readable, { headers });
			},
		},
	},
});
