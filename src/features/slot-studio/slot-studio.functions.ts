import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { idSchema } from "#/features/admin/schemas";
import { fail, type Result } from "#/lib/result";
import { BUILT_LAYERS, type BuiltLayer } from "#/render/built-slot/layers";
import {
	type PromptReply,
	promptBuiltSlot,
} from "#/server/ai/built-slot-prompt.server";
import { requireUser } from "#/server/auth/guards.server";
import {
	getAiKeys,
	getDb,
	getMedia,
	getRenderer,
} from "#/server/config.server";
import * as layers from "#/server/db/built-slot-layers.server";
import * as built from "#/server/db/campaign-built-slots.server";
import { getModels } from "#/server/db/campaigns.server";
import { slotDescriber } from "#/server/db/slot-studio.server";
import { marketWinBrief } from "./market-win";
import { SLOT_METHODS } from "./method";

const version = z.enum(["osmm", "psmm", "pgm"]);

/** The campaign's slot: the method offered and chosen, and the built slot's spec and history. */
export const getBuiltSlotFn = createServerFn()
	.validator(z.object({ campaignId: idSchema, version: version.optional() }))
	.handler(async ({ data }) => {
		await requireUser();
		return built.getBuiltSlotState(getDb(), data.campaignId, data.version);
	});

export const setSlotMethodFn = createServerFn({ method: "POST" })
	.validator(
		z.object({ campaignId: idSchema, method: z.enum(SLOT_METHODS).nullable() }),
	)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return built.setSlotMethod(getDb(), data.campaignId, data.method, email);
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

/** Saves a version's spec (checked against the game), adding a history step or moving along it. */
export const saveBuiltSlotFn = createServerFn({ method: "POST" })
	.validator(
		z.object({
			campaignId: idSchema,
			version,
			revision: z.number().int().positive().nullable(),
			spec: z.unknown(),
			entry,
			historyIndex: z.number().int().min(-1).nullable().optional(),
		}),
	)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return built.saveBuiltSlot(getDb(), data, email);
	});

const approval = z.object({
	campaignId: idSchema,
	version,
	revision: z.number().int().positive().nullable(),
});

/** Approves the builder's draft into the video (preview, renders, After Effects export). */
export const approveBuiltSlotFn = createServerFn({ method: "POST" })
	.validator(approval)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return built.approveBuiltSlot(getDb(), data, email);
	});

/** Throws the builder's draft away, back to the approved slot. */
export const discardBuiltSlotDraftFn = createServerFn({ method: "POST" })
	.validator(approval)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return built.discardBuiltSlotDraft(getDb(), data, email);
	});

/**
 * Turns a designer's prompt into a new spec (not saved: the editor shows it
 * and saves it as a history step). The person's own prompt box; no job
 * details or model prompts are shown back.
 */
export const promptBuiltSlotFn = createServerFn({ method: "POST" })
	.validator(
		z.object({
			campaignId: idSchema,
			version,
			prompt: z.string().trim().min(1).max(2000),
			spec: z.unknown(),
			view: z.unknown(),
		}),
	)
	.handler(async ({ data }): Promise<Result<PromptReply>> => {
		await requireUser();
		const db = getDb();
		const state = await built.getBuiltSlotState(
			db,
			data.campaignId,
			data.version,
		);
		if (!state?.built)
			return fail("validation", "This game has no built slot.");
		const { win } = state;
		return run(db, state.built.game.catalog, {
			...data,
			market: win
				? marketWinBrief(win.market, win.channel, win.rule, win.currency)
				: undefined,
		});
	});

async function run(
	db: D1Database,
	catalog: NonNullable<built.BuiltSlotState["built"]>["game"]["catalog"],
	data: { prompt: string; spec: unknown; view: unknown; market?: string },
) {
	const { slotModel } = await getModels(db);
	const { checkSpec } = await import("#/render/built-slot");
	const current = checkSpec(data.spec, catalog).spec;
	return promptBuiltSlot(
		{ apiKey: getAiKeys().openrouterKey, model: slotModel },
		{
			catalog,
			describe: await slotDescriber(db, catalog),
			prompt: data.prompt,
			spec: current,
			view: data.view,
			market: data.market,
		},
	);
}

/**
 * A box in canvas pixels. It may start left of or above the canvas: a slot
 * box moved partly out of the frame did, and the export was refused with
 * "Too small" (owner, 2026-10-26).
 */
const rect = z.tuple([
	z.number().int(),
	z.number().int(),
	z.number().int().positive(),
	z.number().int().positive(),
]);

/**
 * Queues the built slot's layer clips the After Effects export needs (the
 * browser measured the crops on its preview) and says where each stands.
 */
export const requestBuiltLayersFn = createServerFn({ method: "POST" })
	.validator(
		z.object({
			campaignId: idSchema,
			version,
			mode: z.enum(["campaign", "slot"]).default("campaign"),
			layers: z
				.array(
					z.object({
						formatId: z.enum([
							"stories",
							"reels",
							"portrait",
							"square",
							"youtube",
							"landscape",
						]),
						stage: rect.nullable(),
						layer: z.enum(
							BUILT_LAYERS.map((l) => l.id) as [BuiltLayer, ...BuiltLayer[]],
						),
						crop: rect,
					}),
				)
				.max(120),
		}),
	)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return layers.requestBuiltLayers(
			getDb(),
			getMedia(),
			getRenderer(),
			data,
			email,
		);
	});

export const builtLayerStatusFn = createServerFn()
	.validator(
		z.object({ campaignId: idSchema, ids: z.array(idSchema).max(120) }),
	)
	.handler(async ({ data }) => {
		await requireUser();
		return layers.builtLayerStatus(
			getDb(),
			getMedia(),
			data.campaignId,
			data.ids,
		);
	});
