import { notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { idSchema } from "#/features/admin/schemas";
import { requireAdmin, requireUser } from "#/server/auth/guards.server";
import {
	getAiKeys,
	getDb,
	getMedia,
	getRenderer,
} from "#/server/config.server";
import * as acts from "#/server/db/campaign-acts.server";
import * as aeExport from "#/server/db/campaign-export.server";
import * as renders from "#/server/db/campaign-renders.server";
import * as reuse from "#/server/db/campaign-reuse.server";
import * as slots from "#/server/db/campaign-slots.server";
import * as sounds from "#/server/db/campaign-sounds.server";
import * as campaigns from "#/server/db/campaigns.server";
import * as statics from "#/server/db/static-campaigns.server";
import { renderRequest, renderSettings } from "./render-settings";
import {
	campaignInput,
	campaignModelsInput,
	campaignUpdate,
	channelInput,
	modelsInput,
	reuseInput,
} from "./schemas";
import { scriptRef, scriptSave } from "./script";
import { SLOT_MODELS, type SlotModelId } from "./slot-models";
import { makeSoundInput, soundSwitchInput } from "./sound";

const byId = z.object({ id: idSchema });

export const getCampaignsFn = createServerFn().handler(async () => {
	await requireUser();
	return campaigns.listCampaigns(getDb());
});

export const getCampaignFn = createServerFn()
	.validator(byId)
	.handler(async ({ data }) => {
		const { isAdmin } = await requireUser();
		const page = await campaigns.getCampaign(getDb(), data.id);
		if (!page) throw notFound();
		const keys = getAiKeys();
		return {
			...page,
			isAdmin,
			// Models and prompts are for admins; everyone else sees results.
			jobs: isAdmin
				? page.jobs
				: page.jobs.map((j) => ({ ...j, model: "", prompt: null })),
			models: isAdmin ? page.models : null,
			campaign: isAdmin
				? page.campaign
				: { ...page.campaign, scriptModel: null },
			renders: await currentRenders(data.id),
			// Prompts are for admins; model names show so people can compare.
			slots: (await slots.listSlots(getDb(), data.id)).map((s) =>
				isAdmin ? s : { ...s, prompt: null },
			),
			setup: {
				script: Boolean(keys.openrouterKey),
				clips: Boolean(keys.falKey),
				render: getRenderer() !== null,
				sound: Boolean(keys.falKey),
			},
			// A live casino game's video in acts; null for the slot kind.
			acts: await acts.getActs(getDb(), data.id, isAdmin),
			// The brief (prompts) is for admins.
			sound: await sounds.getSoundView(getDb(), data.id, isAdmin),
		};
	});

export const createCampaignFn = createServerFn({ method: "POST" })
	.validator(campaignInput)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return campaigns.createCampaign(getDb(), data, email);
	});

/** A copy of the campaign for another brand, market or channel. */
export const reuseCampaignFn = createServerFn({ method: "POST" })
	.validator(reuseInput)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return reuse.reuseCampaign(getDb(), getMedia(), data, email, getAiKeys());
	});

/**
 * "Create YouTube (PGM) version": PGM joins OSMM and PSMM as a version of
 * the campaign and is shown; its 1920x1080 pieces follow from the picks.
 */
export const addPgmVersionFn = createServerFn({ method: "POST" })
	.validator(byId)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return campaigns.addPgmVersion(getDb(), data.id, email);
	});

/**
 * The version shown: OSMM or PSMM, chosen whenever the person is ready, or
 * PGM once added. The visuals stay.
 */
export const setChannelFn = createServerFn({ method: "POST" })
	.validator(channelInput)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		const result = await campaigns.setCampaignChannel(getDb(), data, email);
		// PSMM starts with the approved welcome offer (Disclaimers page).
		if (result.ok && data.channel === "psmm")
			await statics.prefillApprovedOffer(getDb(), data.id, email);
		return result;
	});

export const updateCampaignFn = createServerFn({ method: "POST" })
	.validator(campaignUpdate)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return campaigns.updateCampaign(getDb(), data, email);
	});

export const writeScriptFn = createServerFn({ method: "POST" })
	.validator(scriptRef)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return campaigns.writeScript(getDb(), getMedia(), data, email, getAiKeys());
	});

export const saveScriptFn = createServerFn({ method: "POST" })
	.validator(scriptSave)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return campaigns.saveScript(getDb(), data, email);
	});

export const makeConceptsFn = createServerFn({ method: "POST" })
	.validator(byId)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return campaigns.makeConcepts(
			getDb(),
			getMedia(),
			data.id,
			email,
			getAiKeys(),
		);
	});

export const selectJobFn = createServerFn({ method: "POST" })
	.validator(z.object({ campaignId: idSchema, jobId: idSchema }))
	.handler(async ({ data }) => {
		await requireUser();
		return campaigns.selectJob(getDb(), data);
	});

export const startHookClipFn = createServerFn({ method: "POST" })
	.validator(byId)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return campaigns.startHookClip(
			getDb(),
			getMedia(),
			data.id,
			email,
			getAiKeys(),
		);
	});

export const makeWideHookFn = createServerFn({ method: "POST" })
	.validator(byId)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return campaigns.makeWideHook(
			getDb(),
			getMedia(),
			data.id,
			email,
			getAiKeys(),
		);
	});

export const makePackshotsFn = createServerFn({ method: "POST" })
	.validator(byId.extend({ wideOnly: z.boolean().optional() }))
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return campaigns.makePackshots(
			getDb(),
			getMedia(),
			data.id,
			email,
			getAiKeys(),
			data.wideOnly ?? false,
		);
	});

export const refreshJobsFn = createServerFn({ method: "POST" })
	.validator(byId)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return campaigns.refreshJobs(
			getDb(),
			getMedia(),
			data.id,
			email,
			getAiKeys(),
		);
	});

/** Changes a concept or packshot as the person asks. */
export const editStillFn = createServerFn({ method: "POST" })
	.validator(
		z.object({
			campaignId: idSchema,
			jobId: idSchema,
			request: z.string().trim().min(1).max(500),
			assetIds: z.array(idSchema).max(4).default([]),
		}),
	)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return campaigns.editStill(getDb(), getMedia(), data, email, getAiKeys());
	});

export const getModelsFn = createServerFn().handler(async () => {
	await requireAdmin();
	return campaigns.getModels(getDb());
});

/** Anyone signed in picks the image and video model their campaign uses. */
export const setCampaignModelsFn = createServerFn({ method: "POST" })
	.validator(campaignModelsInput)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return campaigns.setCampaignModels(getDb(), data, email);
	});

export const updateModelsFn = createServerFn({ method: "POST" })
	.validator(modelsInput)
	.handler(async ({ data }) => {
		const { email } = await requireAdmin();
		return campaigns.updateModels(getDb(), data, email);
	});

async function currentRenders(campaignId: string) {
	const rows = await renders.getRenders(getDb(), campaignId);
	await renders.nudgeRenders(campaignId, rows, getRenderer());
	return rows;
}

/** "Render videos": the working area as it stands, saved and rendered. */
export const startRendersFn = createServerFn({ method: "POST" })
	.validator(renderRequest)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return renders.startRenders(getDb(), data, email, getRenderer());
	});

/**
 * Makes the campaign's sound, or one part of it again with the person's
 * words. ElevenLabs on fal answers with the files, so this waits for them (about a
 * minute for the music).
 */
export const makeSoundFn = createServerFn({ method: "POST" })
	.validator(makeSoundInput)
	.handler(async ({ data }) => {
		const { email, isAdmin } = await requireUser();
		const keys = getAiKeys();
		const result = await sounds.makeSound(getDb(), getMedia(), data, email, {
			falKey: keys.falKey,
			openrouterKey: keys.openrouterKey,
		});
		if (!result.ok) return result;
		return {
			...result,
			value: await sounds.getSoundView(getDb(), data.id, isAdmin),
		};
	});

/** The campaign's sound switched off or on, and the win title's voice. */
export const setSoundFn = createServerFn({ method: "POST" })
	.validator(soundSwitchInput)
	.handler(async ({ data }) => {
		await requireUser();
		return sounds.setSoundSwitches(getDb(), data);
	});

/** The campaign's sound laid on finished videos that have none. */
export const addSoundFn = createServerFn({ method: "POST" })
	.validator(
		z.object({ id: idSchema, renderIds: z.array(idSchema).min(1).max(20) }),
	)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return sounds.addSoundToRenders(
			getDb(),
			data.id,
			data.renderIds,
			email,
			getRenderer(),
		);
	});

/** Fresh render rows for polling while videos are being made. */
export const getRendersFn = createServerFn()
	.validator(byId)
	.handler(async ({ data }) => {
		await requireUser();
		return currentRenders(data.id);
	});

/** The formats' props for the live preview on the campaign page. */
export const getPreviewFn = createServerFn()
	.validator(byId)
	.handler(async ({ data }) => {
		await requireUser();
		return renders.previewSpecs(getDb(), data.id);
	});

/**
 * Everything the After Effects export packs: the channel's formats' props (as the
 * preview gets them, with authenticated media URLs), names, Bedlam's renders
 * to compare against and the brand fonts' file names. A read; the files are
 * fetched through the same signed-in media endpoints.
 */
export const getAeExportFn = createServerFn()
	.validator(byId)
	.handler(async ({ data }) => {
		await requireUser();
		return aeExport.aeExportInfo(getDb(), getMedia(), getRenderer(), data.id);
	});

/**
 * Where the After Effects copies of the campaign's WebM footage stand
 * (asking for missing ones), polled while an export waits on them.
 */
export const getAeFootageFn = createServerFn()
	.validator(byId)
	.handler(async ({ data }) => {
		await requireUser();
		return aeExport.aeFootageInfo(getDb(), getMedia(), getRenderer(), data.id);
	});

export const saveRenderSettingsFn = createServerFn({ method: "POST" })
	.validator(
		z.object({
			id: idSchema,
			revision: z.number().int().positive(),
			settings: renderSettings,
		}),
	)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return campaigns.saveRenderSettings(getDb(), data, email);
	});

// Slot production -------------------------------------------------------------

const slotModel = z.enum(
	SLOT_MODELS.map((m) => m.id) as [SlotModelId, ...SlotModelId[]],
);

/** Starts the slot takes the script's moment doesn't have yet, or one model again. */
export const startSlotsFn = createServerFn({ method: "POST" })
	.validator(
		z.object({ id: idSchema, again: z.array(slotModel).max(10).default([]) }),
	)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return slots.startSlots(
			getDb(),
			getMedia(),
			data.id,
			email,
			getAiKeys(),
			data.again,
		);
	});

export const refreshSlotsFn = createServerFn({ method: "POST" })
	.validator(byId)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return slots.refreshSlots(getDb(), getMedia(), data.id, email, getAiKeys());
	});

export const selectSlotFn = createServerFn({ method: "POST" })
	.validator(z.object({ campaignId: idSchema, slotId: idSchema }))
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return slots.selectSlot(getDb(), data, email);
	});

/** A person's edit of a slot take, as it is, in words. */
export const editSlotFn = createServerFn({ method: "POST" })
	.validator(
		z.object({
			campaignId: idSchema,
			slotId: idSchema,
			request: z.string().trim().min(1).max(1000),
		}),
	)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return slots.editSlot(getDb(), getMedia(), data, email, getAiKeys());
	});

/** Removes a take from the picker. */
export const dismissSlotFn = createServerFn({ method: "POST" })
	.validator(z.object({ campaignId: idSchema, slotId: idSchema }))
	.handler(async ({ data }) => {
		await requireUser();
		return slots.dismissSlot(getDb(), data);
	});

/** The characters a new campaign of this game can be led by. */
export const getHeroChoicesFn = createServerFn()
	.validator(z.object({ gameId: idSchema }))
	.handler(async ({ data }) => {
		await requireUser();
		return campaigns.heroChoices(getDb(), data.gameId);
	});

/**
 * Picks the character that leads the campaign (null: the AI chooses). With
 * `rewrite`, a written script is written again around it.
 */
export const setHeroFn = createServerFn({ method: "POST" })
	.validator(
		z.object({
			id: idSchema,
			revision: z.number().int().positive(),
			heroAssetId: idSchema.nullable(),
			rewrite: z.boolean(),
		}),
	)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return campaigns.setHero(getDb(), getMedia(), data, email, getAiKeys());
	});
