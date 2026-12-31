import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { getDb } from "#/server/config.server";
import { createGame, createProvider } from "#/server/db/catalog.server";
import { json } from "#/server/http/media.server";
import { findGame } from "#/server/storage/drive-import.server";
import { importEditor, notFound } from "#/server/storage/import-token.server";

const input = z.object({
	name: z.string().trim().min(1).max(120),
	provider: z.string().trim().min(1).max(120),
	category: z.enum(["slot", "live"]).default("slot"),
	aliases: z.array(z.string().trim().min(1).max(120)).max(10).default([]),
	newProvider: z.boolean().default(false),
});

/** POST {name, provider, category, aliases}: adds a game the drive has and Bedlam lacks. */
export const Route = createFileRoute("/api/import/game")({
	server: {
		handlers: {
			POST: async ({ request }) => {
				const editor = importEditor(request);
				if (!editor) return notFound();
				const parsed = input.safeParse(await request.json().catch(() => null));
				if (!parsed.success) return json({ ok: false, message: parsed.error.message }, 400);
				const db = getDb();
				const existing = await findGame(db, parsed.data.aliases[0] ?? parsed.data.name);
				if (existing) return json({ ok: true, id: existing.id, slug: existing.slug, existed: true });
				let provider = await db
					.prepare("SELECT id FROM providers WHERE normalized_name = ?")
					.bind(parsed.data.provider.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase())
					.first<{ id: string }>();
				if (!provider && parsed.data.newProvider) {
					const created = await createProvider(db, { name: parsed.data.provider, aliases: [] } as Parameters<typeof createProvider>[1], editor);
					if (!created.ok) return json(created, 400);
					provider = { id: created.value.id };
				}
				if (!provider) return json({ ok: false, message: `Unknown provider ${parsed.data.provider}` }, 400);
				const result = await createGame(
					db,
					{
						name: parsed.data.name,
						providerId: provider.id,
						category: parsed.data.category,
						aliases: parsed.data.aliases,
					} as Parameters<typeof createGame>[1],
					editor,
				);
				return json(result, result.ok ? 201 : 400);
			},
		},
	},
});
