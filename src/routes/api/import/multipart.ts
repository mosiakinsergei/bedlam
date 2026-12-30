import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { getDb, getMedia } from "#/server/config.server";
import { json } from "#/server/http/media.server";
import {
	completeMultipart,
	findGame,
	startMultipart,
	uploadMultipartPart,
} from "#/server/storage/drive-import.server";
import { cleanImportPath, decodeParam, importEditor, notFound } from "#/server/storage/import-token.server";

const complete = z.object({
	key: z.string().max(200),
	upload: z.string().min(1).max(1000),
	parts: z.array(z.object({ partNumber: z.number().int().min(1).max(10000), etag: z.string().min(1).max(200) })).min(1).max(10000),
});

/**
 * Large drive files in parts. Query: folder, path (base64url) and size.
 * POST ?step=start → {key, upload} or {skipped}; PUT ?key=&upload=&part=N with the
 * part as the body → {partNumber, etag}; POST ?step=complete with {key, upload, parts}.
 */
export const Route = createFileRoute("/api/import/multipart")({
	server: {
		handlers: {
			POST: async ({ request }) => {
				const editor = importEditor(request);
				if (!editor) return notFound();
				const url = new URL(request.url);
				const folder = decodeParam(url.searchParams.get("folder"));
				const path = cleanImportPath(decodeParam(url.searchParams.get("path")));
				const size = Number(url.searchParams.get("size"));
				if (!folder || !path || !Number.isSafeInteger(size) || size <= 0)
					return json({ ok: false, message: "folder, path and size are required" }, 400);
				const db = getDb();
				const game = await findGame(db, folder);
				if (!game) return json({ ok: false, code: "no-game", message: `No game for ${folder}` }, 404);
				if (url.searchParams.get("step") === "start") {
					const result = await startMultipart(db, getMedia(), { gameId: game.id, path, size });
					return json(result, result.ok ? 200 : 400);
				}
				const parsed = complete.safeParse(await request.json().catch(() => null));
				if (!parsed.success) return json({ ok: false, message: parsed.error.message }, 400);
				const result = await completeMultipart(db, getMedia(), { gameId: game.id, path, size, ...parsed.data }, editor);
				return json(result.ok ? { ...result, game: game.slug } : result, result.ok ? 200 : 400);
			},
			PUT: async ({ request }) => {
				if (!importEditor(request)) return notFound();
				const url = new URL(request.url);
				const folder = decodeParam(url.searchParams.get("folder"));
				const key = url.searchParams.get("key") ?? "";
				const upload = request.headers.get("X-Upload-Id") ?? url.searchParams.get("upload") ?? "";
				const part = Number(url.searchParams.get("part"));
				if (!folder || !key || !upload || !Number.isInteger(part) || part < 1 || !request.body)
					return json({ ok: false, message: "folder, key, upload, part and body are required" }, 400);
				const game = await findGame(getDb(), folder);
				if (!game) return json({ ok: false, code: "no-game" }, 404);
				const result = await uploadMultipartPart(getMedia(), { gameId: game.id, key, upload, partNumber: part, body: request.body });
				return json(result, result.ok ? 200 : 400);
			},
		},
	},
});
