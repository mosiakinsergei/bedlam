import { createFileRoute } from "@tanstack/react-router";
import { zipSync } from "fflate";
import { contentDisposition } from "#/features/assets/files";
import { authorize, SECURITY_HEADERS } from "#/server/auth/guards.server";
import { getDb, getMedia } from "#/server/config.server";
import { getStaticBatchFiles } from "#/server/db/static-campaigns.server";

/** Every finished format of one static download, as one ZIP. */
export const Route = createFileRoute("/media/static-batches/$batchId")({
	server: {
		handlers: {
			GET: async ({ request, params }) => {
				const identity = await authorize(request, "user");
				if (identity instanceof Response) return identity;
				const rows = await getStaticBatchFiles(getDb(), params.batchId);
				if (rows.length === 0)
					return new Response("Not found", {
						status: 404,
						headers: SECURITY_HEADERS,
					});
				const bucket = getMedia();
				const entries: Record<string, Uint8Array> = {};
				for (const row of rows) {
					const object = await bucket.get(row.object_key);
					if (object)
						entries[row.filename] = new Uint8Array(await object.arrayBuffer());
				}
				// PNG and JPEG are compressed already: store them as they are.
				const zip = zipSync(entries, { level: 0 });
				const name = rows[0].filename.replace(/_[a-z]+\.(png|jpg)$/, ".zip");
				const headers = new Headers(SECURITY_HEADERS);
				headers.set("Content-Type", "application/zip");
				headers.set(
					"Content-Disposition",
					contentDisposition("attachment", name),
				);
				headers.set("Cache-Control", "private, no-store");
				headers.set("Content-Length", String(zip.byteLength));
				return new Response(zip, { headers });
			},
		},
	},
});
