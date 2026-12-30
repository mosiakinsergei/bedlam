import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { getDb } from "#/server/config.server";
import { json } from "#/server/http/media.server";
import { addGameAlias } from "#/server/storage/drive-import.server";
import { importEditor, notFound } from "#/server/storage/import-token.server";

const input = z.object({ slug: z.string().min(1).max(100), alias: z.string().trim().min(1).max(120) });

/** POST {slug, alias}: lets a drive folder name find an existing game. */
export const Route = createFileRoute("/api/import/alias")({
	server: {
		handlers: {
			POST: async ({ request }) => {
				const editor = importEditor(request);
				if (!editor) return notFound();
				const parsed = input.safeParse(await request.json().catch(() => null));
				if (!parsed.success) return json({ ok: false, message: parsed.error.message }, 400);
				const result = await addGameAlias(getDb(), parsed.data.slug, parsed.data.alias, editor);
				return json(result, result.ok ? 200 : 400);
			},
		},
	},
});
