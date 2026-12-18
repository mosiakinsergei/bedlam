import { createFileRoute } from "@tanstack/react-router";
import { contentDisposition } from "#/features/assets/files";
import { zipFileName } from "#/features/assets/package-files";
import { authorize, SECURITY_HEADERS } from "#/server/auth/guards.server";
import { getDb, getMedia } from "#/server/config.server";
import { getGameDownload } from "#/server/db/content.server";
import { planZip, writeZip } from "#/server/http/zip-stream";

/** R2 lookups in flight while sizing the archive. */
const HEAD_CONCURRENCY = 16;

/**
 * "Download all assets": every file of a game, previewable and download-only
 * (PSD, SVG, PDF, fonts, uncut gameplay), in the package's folders, as one
 * ZIP named `<Game>_assets_<date>.zip`. Anyone signed in.
 *
 * Streamed from private R2 through the Worker one file at a time, stored as
 * they are, with ZIP64 where needed, so neither the Worker nor the browser
 * holds more than a chunk and games over 4 GB work. Sizes come from R2 before
 * the first byte, so the response carries its exact length and the browser
 * shows real progress. Not resumable: a broken download starts again.
 */
export const Route = createFileRoute("/media/game-assets/$gameId")({
	server: {
		handlers: {
			GET: async ({ request, params }) => {
				const identity = await authorize(request, "user");
				if (identity instanceof Response) return identity;
				const notFound = () =>
					new Response("Not found", { status: 404, headers: SECURITY_HEADERS });
				const game = await getGameDownload(getDb(), params.gameId);
				if (!game) return notFound();
				const bucket = getMedia();
				// Sizes from R2 itself: a file whose object is missing is left
				// out rather than breaking the promised length halfway.
				const sizes: (number | null)[] = new Array(game.files.length);
				let next = 0;
				await Promise.all(
					Array.from({ length: HEAD_CONCURRENCY }, async () => {
						while (next < game.files.length) {
							const i = next++;
							sizes[i] =
								(await bucket.head(game.files[i].objectKey))?.size ?? null;
						}
					}),
				);
				const files = game.files.flatMap((f, i) => {
					const size = sizes[i];
					return size === null || size === undefined ? [] : [{ ...f, size }];
				});
				const links = game.driveLinks
					? new TextEncoder().encode(game.driveLinks)
					: null;
				if (files.length === 0 && !links) return notFound();
				const entries = [
					...files.map((f) => ({ path: f.path, size: f.size })),
					...(links
						? [{ path: "drive-links.txt", size: links.byteLength }]
						: []),
				];
				const plan = planZip(entries);
				const { readable, writable } = new FixedLengthStream(plan.totalBytes);
				const writer = writable.getWriter();
				const write = async (chunk: Uint8Array) => {
					// Wait while the download catches up: memory stays flat.
					await writer.ready;
					// A failed write also rejects the next `ready`, which stops the run.
					writer.write(chunk).catch(() => {});
				};
				const open = async (index: number) => {
					if (index >= files.length)
						return new Blob([links ?? new Uint8Array(0)]).stream();
					return (await bucket.get(files[index].objectKey))?.body ?? null;
				};
				const now = new Date();
				writeZip(plan, open, write, now)
					.then(() => writer.close())
					.catch((error: unknown) => {
						console.log(`download all ${game.slug}: ${String(error)}`);
						return writer.abort(error);
					});
				const headers = new Headers(SECURITY_HEADERS);
				headers.set("Content-Type", "application/zip");
				headers.set("Content-Length", String(plan.totalBytes));
				headers.set(
					"Content-Disposition",
					contentDisposition("attachment", zipFileName(game.name, now)),
				);
				headers.set("Cache-Control", "private, no-store");
				return new Response(readable, { headers });
			},
		},
	},
});
