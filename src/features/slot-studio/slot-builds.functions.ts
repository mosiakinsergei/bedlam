import { notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { idSchema } from "#/features/admin/schemas";
import { fail, type Result } from "#/lib/result";
import { SLOT_FORMATS, type SlotFormat } from "#/render/built-slot/formats";
import { BUILT_LAYERS, type BuiltLayer } from "#/render/built-slot/layers";
import {
	type PromptReply,
	promptBuiltSlot,
} from "#/server/ai/built-slot-prompt.server";
import { AuthError, requireUser } from "#/server/auth/guards.server";
import {
	getAiKeys,
	getDb,
	getMedia,
	getRenderer,
} from "#/server/config.server";
import { getModels } from "#/server/db/campaigns.server";
import * as builds from "#/server/db/slot-builds.server";
import { slotDescriber } from "#/server/db/slot-studio.server";

/**
 * The Slot builder tool (owner, 2026-12-10): slots built for a game outside
 * any campaign. Everyone signed in makes, edits and exports them; the
 * person who started one, and admins, may delete it.
 */

const ref = z.object({ id: idSchema });
const format = z.enum(
	Object.keys(SLOT_FORMATS) as [SlotFormat, ...SlotFormat[]],
);

/** Every slot, and the games one can be built for. */
export const listSlotBuildsFn = createServerFn().handler(async () => {
	const { email, isAdmin } = await requireUser();
	const db = getDb();
	const [list, games] = await Promise.all([
		builds.listSlotBuilds(db),
		builds.slotBuildGames(db),
	]);
	return {
		builds: list.map((b) => ({
			...b,
			canDelete: isAdmin || b.createdBy === email,
		})),
		games,
	};
});

export const createSlotBuildFn = createServerFn({ method: "POST" })
	.validator(z.object({ gameId: idSchema }))
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return builds.createSlotBuild(getDb(), data.gameId, email);
	});

export const deleteSlotBuildFn = createServerFn({ method: "POST" })
	.validator(ref)
	.handler(async ({ data }) => {
		const { email, isAdmin } = await requireUser();
		const owner = await builds.slotBuildOwner(getDb(), data.id);
		if (owner !== undefined && !isAdmin && owner !== email)
			throw new AuthError(403);
		return builds.deleteSlotBuild(getDb(), getMedia(), data.id);
	});

/** The page: the slot's game and who is looking. */
export const getSlotBuildPageFn = createServerFn()
	.validator(ref)
	.handler(async ({ data }) => {
		const { isAdmin } = await requireUser();
		const state = await builds.getSlotBuildState(getDb(), data.id);
		if (!state) throw notFound();
		return { id: data.id, game: state.game, isAdmin };
	});

/** The slot as the builder reads it. */
export const getSlotBuildFn = createServerFn()
	.validator(ref)
	.handler(async ({ data }) => {
		await requireUser();
		return builds.getSlotBuildState(getDb(), data.id);
	});

const entry = z
	.object({
		kind: z.enum(["default", "prompt", "edit", "option", "place"]),
		prompt: z.string().max(2000).optional(),
		summary: z.string().max(500).optional(),
		notSupported: z.array(z.string().max(240)).max(12).optional(),
	})
	.nullable()
	.optional();

/** Saves the slot's spec (checked against the game), adding a history step or moving along it. */
export const saveSlotBuildFn = createServerFn({ method: "POST" })
	.validator(
		ref.extend({
			revision: z.number().int().positive().nullable(),
			spec: z.unknown(),
			entry,
			historyIndex: z.number().int().min(-1).nullable().optional(),
		}),
	)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return builds.saveSlotBuild(getDb(), data, email);
	});

/** Turns a designer's prompt into a new spec (not saved: the builder saves it as a history step). */
export const promptSlotBuildFn = createServerFn({ method: "POST" })
	.validator(
		ref.extend({
			prompt: z.string().trim().min(1).max(2000),
			spec: z.unknown(),
			view: z.unknown(),
		}),
	)
	.handler(async ({ data }): Promise<Result<PromptReply>> => {
		await requireUser();
		const db = getDb();
		const state = await builds.getSlotBuildState(db, data.id);
		if (!state?.built)
			return fail("validation", "This game has no built slot.");
		const { catalog } = state.built.game;
		const { slotModel } = await getModels(db);
		const { checkSpec } = await import("#/render/built-slot");
		return promptBuiltSlot(
			{ apiKey: getAiKeys().openrouterKey, model: slotModel },
			{
				catalog,
				describe: await slotDescriber(db, catalog),
				prompt: data.prompt,
				spec: checkSpec(data.spec, catalog).spec,
				view: data.view,
			},
		);
	});

/** Queues the slot's MP4 in one format and says where it stands. */
export const requestSlotBuildVideoFn = createServerFn({ method: "POST" })
	.validator(ref.extend({ format }))
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return builds.requestSlotBuildVideo(getDb(), getRenderer(), data, email);
	});

/** A crop in canvas pixels, inside the frame. */
const rect = z.tuple([
	z.number().int().min(0),
	z.number().int().min(0),
	z.number().int().positive(),
	z.number().int().positive(),
]);

/** Queues the layer clips the After Effects export needs and says where each stands. */
export const requestSlotBuildLayersFn = createServerFn({ method: "POST" })
	.validator(
		ref.extend({
			format,
			layers: z
				.array(
					z.object({
						layer: z.enum(
							BUILT_LAYERS.map((l) => l.id) as [BuiltLayer, ...BuiltLayer[]],
						),
						crop: rect,
					}),
				)
				.max(BUILT_LAYERS.length),
		}),
	)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return builds.requestSlotBuildLayers(
			getDb(),
			getMedia(),
			getRenderer(),
			data,
			email,
		);
	});

export const slotBuildRenderStatusFn = createServerFn()
	.validator(ref.extend({ ids: z.array(idSchema).max(120) }))
	.handler(async ({ data }) => {
		await requireUser();
		return builds.slotBuildRenderStatus(getDb(), getMedia(), data.id, data.ids);
	});
