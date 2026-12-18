import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { ASSET_CATEGORIES } from "#/features/assets/files";
import { motionFileUpdate } from "#/features/motion/files";
import { projectInput, projectUpdate } from "#/features/projects/schemas";
import {
	SCREENCAST_KINDS,
	screencastInput,
	screencastUpdate,
} from "#/features/screencasts/schemas";
import { fail, ok } from "#/lib/result";
import { requireAdmin, requireUser } from "#/server/auth/guards.server";
import { requireOwnerOrAdmin } from "#/server/auth/ownership.server";
import { getDb, getMedia, getRenderer } from "#/server/config.server";
import { materializeManifest } from "#/server/db/asset-descriptions.server";
import * as content from "#/server/db/content.server";
import { deleteAsset, removeGameIcon } from "#/server/storage/assets.server";
import {
	deleteMotionFile,
	queueMotionPreviews,
	updateMotionFile,
} from "#/server/storage/motion.server";
import { nudgePreviews } from "#/server/storage/motion-previews.server";
import { idSchema } from "./schemas";

const byId = z.object({ id: idSchema });

// Screencasts --------------------------------------------------------------

export const createScreencastFn = createServerFn({ method: "POST" })
	.validator(screencastInput)
	.handler(async ({ data }) =>
		content.createScreencast(getDb(), data, (await requireUser()).email),
	);

export const updateScreencastFn = createServerFn({ method: "POST" })
	.validator(screencastUpdate)
	.handler(async ({ data }) =>
		content.updateScreencast(
			getDb(),
			data,
			(await requireOwnerOrAdmin("screencast", data.id)).email,
		),
	);

export const deleteScreencastFn = createServerFn({ method: "POST" })
	.validator(byId)
	.handler(async ({ data }) => {
		await requireOwnerOrAdmin("screencast", data.id);
		return content.deleteScreencast(getDb(), data.id);
	});

export const reorderScreencastsFn = createServerFn({ method: "POST" })
	.validator(
		z.object({
			gameId: idSchema,
			kind: z.enum(SCREENCAST_KINDS),
			ids: z.array(idSchema).max(200),
		}),
	)
	.handler(async ({ data }) => {
		// Order is shared display state, not anyone's content.
		await requireUser();
		return content.reorderScreencasts(getDb(), data);
	});

// Motion files -------------------------------------------------------------

export const updateMotionFileFn = createServerFn({ method: "POST" })
	.validator(motionFileUpdate)
	.handler(async ({ data }) =>
		updateMotionFile(
			getDb(),
			data,
			(await requireOwnerOrAdmin("motion", data.id)).email,
		),
	);

export const deleteMotionFileFn = createServerFn({ method: "POST" })
	.validator(byId)
	.handler(async ({ data }) => {
		await requireOwnerOrAdmin("motion", data.id);
		return deleteMotionFile(getDb(), getMedia(), data.id);
	});

/** Tries a MOV file's WebM preview again after it failed. */
export const retryMotionPreviewFn = createServerFn({ method: "POST" })
	.validator(byId)
	.handler(async ({ data }) => {
		await requireOwnerOrAdmin("motion", data.id);
		const queued = await queueMotionPreviews(getDb(), { id: data.id });
		if (queued === 0)
			return fail("conflict", "This file's preview is already on its way.");
		await nudgePreviews(getRenderer());
		return ok();
	});

// Projects -----------------------------------------------------------------

export const createProjectFn = createServerFn({ method: "POST" })
	.validator(projectInput)
	.handler(async ({ data }) =>
		content.createProject(getDb(), data, (await requireUser()).email),
	);

export const updateProjectFn = createServerFn({ method: "POST" })
	.validator(projectUpdate)
	.handler(async ({ data }) =>
		content.updateProject(
			getDb(),
			data,
			(await requireOwnerOrAdmin("project", data.id)).email,
		),
	);

export const deleteProjectFn = createServerFn({ method: "POST" })
	.validator(byId)
	.handler(async ({ data }) => {
		await requireOwnerOrAdmin("project", data.id);
		return content.deleteProject(getDb(), data.id);
	});

// Asset metadata and deletion (uploads use /api routes) ---------------------
// Anyone signed in adds content; changing or deleting it is for whoever added
// it and for admins.

export const updateAssetFn = createServerFn({ method: "POST" })
	.validator(
		z.object({
			id: idSchema,
			revision: z.number().int().positive(),
			label: z.string().trim().min(1, "Required").max(200),
			category: z.enum(ASSET_CATEGORIES),
		}),
	)
	.handler(async ({ data }) =>
		content.updateAssetMeta(
			getDb(),
			data,
			(await requireOwnerOrAdmin("asset", data.id)).email,
		),
	);

export const deleteAssetFn = createServerFn({ method: "POST" })
	.validator(byId)
	.handler(async ({ data }) => {
		const { email } = await requireOwnerOrAdmin("asset", data.id);
		const db = getDb();
		const gameId = await db
			.prepare("SELECT game_id FROM assets WHERE id = ?")
			.bind(data.id)
			.first<string>("game_id");
		const result = await deleteAsset(db, getMedia(), data.id);
		// The game's manifest drops the deleted file's entry.
		if (result.ok && gameId) await materializeManifest(db, gameId, email);
		return result;
	});

export const removeGameIconFn = createServerFn({ method: "POST" })
	.validator(byId)
	.handler(async ({ data }) =>
		removeGameIcon(getDb(), getMedia(), data.id, (await requireAdmin()).email),
	);
