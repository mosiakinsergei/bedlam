import { createFileRoute } from "@tanstack/react-router";
import { getDb, getMedia } from "#/server/config.server";
import { json } from "#/server/http/media.server";
import { findGame, importFile } from "#/server/storage/drive-import.server";
import { cleanImportPath, decodeParam, importEditor, notFound } from "#/server/storage/import-token.server";

const MAX_BYTES = 8 * 1024 * 1024 * 1024;

/** PUT ?folder=&path= (base64url), the file as the raw body with Content-Length. */
export const Route = createFileRoute("/api/import/file")({
	server: {
		handlers: {
			PUT: async ({ request }) => {
				const editor = importEditor(request);
				if (!editor) return notFound();
				const url = new URL(request.url);
				const folder = decodeParam(url.searchParams.get("folder"));
				const path = cleanImportPath(decodeParam(url.searchParams.get("path")));
				const size = Number(request.headers.get("Content-Length"));
				if (!folder || !path || !request.body)
					return json({ ok: false, message: "folder, path and body are required" }, 400);
				if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_BYTES)
					return json({ ok: false, message: "bad Content-Length" }, 400);
				const db = getDb();
				const game = await findGame(db, folder);
				if (!game) return json({ ok: false, code: "no-game", message: `No game for ${folder}` }, 404);
				const result = await importFile(
					db,
					getMedia(),
					{ gameId: game.id, path, size, body: request.body },
					editor,
				);
				return json(result.ok ? { ...result, game: game.slug } : result, result.ok ? 200 : 400);
			},
		},
	},
});
