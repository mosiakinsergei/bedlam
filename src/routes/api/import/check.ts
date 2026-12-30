import { createFileRoute } from "@tanstack/react-router";
import { getDb } from "#/server/config.server";
import { json } from "#/server/http/media.server";
import { findGame, isPresent, skipReason } from "#/server/storage/drive-import.server";
import { cleanImportPath, decodeParam, importEditor, notFound } from "#/server/storage/import-token.server";

/** GET ?folder=&path=&size= (folder and path base64url): upload, skip or no game. */
export const Route = createFileRoute("/api/import/check")({
	server: {
		handlers: {
			GET: async ({ request }) => {
				if (!importEditor(request)) return notFound();
				const url = new URL(request.url);
				const folder = decodeParam(url.searchParams.get("folder"));
				const path = cleanImportPath(decodeParam(url.searchParams.get("path")));
				const size = Number(url.searchParams.get("size"));
				if (!folder) return json({ ok: false, message: "folder?" }, 400);
				const db = getDb();
				const game = await findGame(db, folder);
				if (!game) return json({ ok: true, action: "no-game" });
				if (!path || !Number.isSafeInteger(size) || size <= 0)
					return json({ ok: true, action: "game", game: game.slug });
				const skip = skipReason(path);
				if (skip) return json({ ok: true, action: "skip", reason: skip, game: game.slug });
				const present = await isPresent(db, game.id, path, size);
				return json({ ok: true, action: present ? "skip" : "upload", reason: present ? "present" : undefined, game: game.slug });
			},
		},
	},
});
