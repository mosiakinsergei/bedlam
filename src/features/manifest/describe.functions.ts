import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { idSchema } from "#/features/admin/schemas";
import { canModify } from "#/features/auth/permissions";
import { fail } from "#/lib/result";
import { requireAdmin, requireUser } from "#/server/auth/guards.server";
import {
	requireOwnerOrAdmin,
	requireOwnerOrAdminOfAll,
} from "#/server/auth/ownership.server";
import {
	getAiKeys,
	getDb,
	getImages,
	getMedia,
	keepAlive,
} from "#/server/config.server";
import * as descriptions from "#/server/db/asset-descriptions.server";
import {
	backgroundDescribe,
	describeAndSave,
	describeAsset,
	finishGame,
	generateProfile,
} from "#/server/manifests/assets-manifest.server";
import {
	describeClaimed,
	videoDescribeStatus,
} from "#/server/manifests/motion-describe.server";
import {
	describeInput,
	profileInput,
	saveDescriptionsInput,
	saveProfileInput,
} from "./describe";

/**
 * Asset descriptions and game profiles. Whoever added a file (or an admin)
 * can ask the model about it and save what they checked; anyone signed in
 * can write the game's profile; the library-wide backfill is admin-only.
 */

function deps() {
	return { ...getAiKeys(), images: getImages() };
}

/** The model's description of one uploaded file, for the person to check. Not saved. */
export const describeAssetFn = createServerFn({ method: "POST" })
	.validator(describeInput)
	.handler(async ({ data }) => {
		await requireOwnerOrAdmin("asset", data.assetId);
		return describeAsset(getDb(), getMedia(), data.assetId, deps());
	});

/** Upload: describes a new file and saves the answer at once. */
export const describeNewAssetFn = createServerFn({ method: "POST" })
	.validator(describeInput)
	.handler(async ({ data }) => {
		const { email } = await requireOwnerOrAdmin("asset", data.assetId);
		return describeAndSave(getDb(), getMedia(), data.assetId, email, deps());
	});

const videoMetaInput = z.object({
	width: z.number().int().positive().max(16000),
	height: z.number().int().positive().max(16000),
	duration: z.number().positive().max(36000),
});

/**
 * Runs a claimed video's description. waitUntil lets it finish for a while
 * after the browser leaves; a run cut short frees its claim after CLAIM_MS.
 */
function describeVideo(
	motionFileId: string,
	meta: z.infer<typeof videoMetaInput> | null,
	email: string,
	retry: boolean,
) {
	const run = describeClaimed(
		getDb(),
		getMedia(),
		motionFileId,
		meta,
		email,
		getAiKeys(),
		{ retry },
	);
	keepAlive(run);
	return run;
}

/**
 * Upload: a gameplay video's spins, saved as its manifest entry. A video
 * someone else's open game page is describing already answers "conflict".
 */
export const describeMotionFn = createServerFn({ method: "POST" })
	.validator(videoMetaInput.extend({ motionFileId: idSchema }))
	.handler(async ({ data }) => {
		const { email } = await requireOwnerOrAdmin("motion", data.motionFileId);
		const { motionFileId, ...meta } = data;
		const run = await describeVideo(motionFileId, meta, email, true);
		return run.claimed
			? run.result
			: fail("conflict", "It's being described already.");
	});

/**
 * The game page describes undescribed gameplay videos on its own, any
 * member's (owner, 2026-10-26: no "Describe them now" button). Filling in a
 * missing AI description changes nothing anyone added, so every member may
 * start it, as the scheduled catch-up does. The claim keeps several open
 * pages from describing one video twice; `retry` is a person's retry of a
 * video that ran out of tries. `meta` is the size and length the browser
 * read; without it the server reads them from the MP4.
 */
export const autoDescribeVideoFn = createServerFn({ method: "POST" })
	.validator(
		z.object({
			motionFileId: idSchema,
			meta: videoMetaInput.nullable(),
			retry: z.boolean().default(false),
		}),
	)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		const run = await describeVideo(
			data.motionFileId,
			data.meta,
			email,
			data.retry,
		);
		return run.claimed
			? run.result
			: fail("conflict", "It's being described already.");
	});

/** The game's undescribed gameplay videos and where each stands. */
export const videoDescribeStatusFn = createServerFn()
	.validator(profileInput)
	.handler(async ({ data }) => {
		await requireUser();
		return videoDescribeStatus(getDb(), data.gameId);
	});

/** After uploads: the game's profile if it has none, and its manifest. */
export const finishGameFn = createServerFn({ method: "POST" })
	.validator(profileInput)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return finishGame(getDb(), getMedia(), data.gameId, email, deps());
	});

/** What in this game the viewer may describe that has no description yet. */
export const describeGapsFn = createServerFn()
	.validator(profileInput)
	.handler(async ({ data }) => {
		const identity = await requireUser();
		return descriptions.describeGaps(getDb(), data.gameId, (createdBy) =>
			canModify(identity, createdBy),
		);
	});

/** Saves checked descriptions and rebuilds the game's manifest. */
export const saveDescriptionsFn = createServerFn({ method: "POST" })
	.validator(saveDescriptionsInput)
	.handler(async ({ data }) => {
		const { email } = await requireOwnerOrAdminOfAll(
			"asset",
			data.items.map((i) => i.assetId),
		);
		const db = getDb();
		const saved = await descriptions.saveDescriptions(
			db,
			data.gameId,
			data.items.map((i) => ({ ...i, source: "edit" as const })),
			email,
		);
		if (!saved.ok) return saved;
		const built = await descriptions.materializeManifest(
			db,
			data.gameId,
			email,
		);
		if (!built.ok) return built;
		const profile = await descriptions.getProfile(db, data.gameId);
		return { ...saved, value: { ...saved.value, needsProfile: !profile } };
	});

/** Writes the game's profile from its described assets and saves it. */
export const generateProfileFn = createServerFn({ method: "POST" })
	.validator(profileInput)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return generateProfile(getDb(), getMedia(), data.gameId, email, deps());
	});

export const saveProfileFn = createServerFn({ method: "POST" })
	.validator(saveProfileInput)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		const db = getDb();
		const saved = await descriptions.saveProfile(
			db,
			{ ...data, source: "edit" },
			email,
		);
		if (!saved.ok) return saved;
		return descriptions.materializeManifest(db, data.gameId, email);
	});

// Backfill (admin) ------------------------------------------------------------

export const backfillStatusFn = createServerFn().handler(async () => {
	await requireAdmin();
	return descriptions.backfillStatus(getDb());
});

/** Describes one undescribed asset and saves the answer as it is. */
export const backfillAssetFn = createServerFn({ method: "POST" })
	.validator(describeInput)
	.handler(async ({ data }) => {
		const { email } = await requireAdmin();
		return backgroundDescribe(getDb(), getMedia(), data.assetId, email, deps());
	});

/** Writes a missing profile, then rebuilds the game's manifest. */
export const backfillGameFn = createServerFn({ method: "POST" })
	.validator(profileInput)
	.handler(async ({ data }) => {
		const { email } = await requireAdmin();
		const db = getDb();
		if (!(await descriptions.getProfile(db, data.gameId))) {
			const written = await generateProfile(
				db,
				getMedia(),
				data.gameId,
				email,
				deps(),
			);
			if (!written.ok) return written;
		}
		return descriptions.materializeManifest(db, data.gameId, email);
	});
