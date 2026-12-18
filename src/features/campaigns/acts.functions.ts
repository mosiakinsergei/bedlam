import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { VALID_FORMATS } from "#/features/automation/formats";
import { requireUser } from "#/server/auth/guards.server";
import {
	getAiKeys,
	getDb,
	getMedia,
	getRenderer,
} from "#/server/config.server";
import * as acts from "#/server/db/campaign-acts.server";
import * as assembled from "#/server/db/campaign-acts-render.server";
import {
	actClipsClear,
	actClipsInput,
	actJobInput,
	actStillEdit,
	actStillInput,
	actsRef,
	actsSave,
} from "./acts";

/**
 * A video in acts (live casino campaigns): the script and the storyboard.
 * Everyone signed in works on campaigns; prompts and models stay with
 * admins (blanked in `getCampaignFn`).
 */

export const writeActsFn = createServerFn({ method: "POST" })
	.validator(actsRef)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return acts.writeActs(getDb(), getMedia(), data, email, getAiKeys());
	});

export const saveActsFn = createServerFn({ method: "POST" })
	.validator(actsSave)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return acts.saveActs(getDb(), data, email);
	});

/** One more still of an act; it becomes the act's pick. */
export const makeActStillFn = createServerFn({ method: "POST" })
	.validator(actStillInput)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return acts.makeActStill(getDb(), getMedia(), data, email, getAiKeys());
	});

/** Changes an act's still as the person asks. */
export const editActStillFn = createServerFn({ method: "POST" })
	.validator(actStillEdit)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return acts.editActStill(getDb(), getMedia(), data, email, getAiKeys());
	});

export const selectActStillFn = createServerFn({ method: "POST" })
	.validator(actJobInput)
	.handler(async ({ data }) => {
		await requireUser();
		return acts.selectActStill(getDb(), data);
	});

/** Approves the storyboard (or reopens it), which opens the clips. */
export const approveStoryboardFn = createServerFn({ method: "POST" })
	.validator(actsRef.extend({ approved: z.boolean() }))
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return acts.approveStoryboard(getDb(), data, email);
	});

/** One more video of the given acts (or of every act without one). */
export const startActClipsFn = createServerFn({ method: "POST" })
	.validator(actClipsInput)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return acts.startActClips(getDb(), getMedia(), data, email, getAiKeys());
	});

/** Checks the videos being made; the page calls it while any is in flight. */
export const refreshActJobsFn = createServerFn({ method: "POST" })
	.validator(z.object({ id: actJobInput.shape.campaignId }))
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return acts.refreshActJobs(
			getDb(),
			getMedia(),
			data.id,
			email,
			getAiKeys(),
		);
	});

export const selectActClipFn = createServerFn({ method: "POST" })
	.validator(actJobInput)
	.handler(async ({ data }) => {
		await requireUser();
		return acts.selectActClip(getDb(), data);
	});

/** The assembled video's props per format, for the live preview. */
export const getActsPreviewFn = createServerFn()
	.validator(z.object({ id: actJobInput.shape.campaignId }))
	.handler(async ({ data }) => {
		await requireUser();
		return assembled.actsPreview(getDb(), data.id);
	});

const formatIds = [
	...new Set(Object.values(VALID_FORMATS).flat()),
] as unknown as [string, ...string[]];

/** "Render videos": the saved assembly, in the version shown. */
export const startActsRendersFn = createServerFn({ method: "POST" })
	.validator(
		z.object({
			id: actJobInput.shape.campaignId,
			formats: z.array(z.enum(formatIds)).min(1).max(8).optional(),
		}),
	)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return assembled.startActsRenders(
			getDb(),
			{ id: data.id, formats: data.formats as never | undefined },
			email,
			getRenderer(),
		);
	});

/** Clears an act's videos (or all, or one take) so they can be made again. */
export const clearActClipsFn = createServerFn({ method: "POST" })
	.validator(actClipsClear)
	.handler(async ({ data }) => {
		await requireUser();
		return acts.clearActClips(getDb(), getMedia(), data, getAiKeys());
	});
