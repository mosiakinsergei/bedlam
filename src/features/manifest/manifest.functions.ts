import { notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { idSchema } from "#/features/admin/schemas";
import { requireAdmin } from "#/server/auth/guards.server";
import { getDb, getMedia } from "#/server/config.server";
import { gameRecipe } from "#/server/db/campaign-slots.server";
import * as manifests from "#/server/db/manifests.server";
import {
	clearSlotRecipe,
	saveSlotRecipe,
} from "#/server/db/slot-recipes.server";
import { manifestSlot } from "./schema";

const byId = z.object({ id: idSchema });

/**
 * What the AI knows about a game: the manifest built from its assets'
 * descriptions, kept up to date as files are added and described. Admins
 * only; nobody approves or edits it (owner, 2026-10-15).
 */
export const getManifestPageFn = createServerFn()
	.validator(byId)
	.handler(async ({ data }) => {
		await requireAdmin();
		const page = await manifests.getManifestPage(getDb(), data.id);
		if (!page) throw notFound();
		return {
			...page,
			slot: await gameRecipe(getDb(), getMedia(), data.id),
		};
	});

/** An admin's override of the slot recipe worked out from the game's assets. */
export const saveSlotRecipeFn = createServerFn({ method: "POST" })
	.validator(
		z.object({
			gameId: idSchema,
			revision: z.number().int().min(0),
			recipe: manifestSlot,
		}),
	)
	.handler(async ({ data }) => {
		const { email } = await requireAdmin();
		return saveSlotRecipe(getDb(), data, email);
	});

export const clearSlotRecipeFn = createServerFn({ method: "POST" })
	.validator(byId)
	.handler(async ({ data }) => {
		await requireAdmin();
		return clearSlotRecipe(getDb(), data.id);
	});
