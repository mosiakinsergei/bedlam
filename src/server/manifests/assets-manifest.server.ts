import {
	type AssetDescription,
	gameProfile,
} from "#/features/manifest/describe";
import {
	factsForPrompt,
	mergeProfileFacts,
} from "#/features/manifest/game-facts";
import { fail, ok, type Result } from "#/lib/result";
import * as repo from "../db/asset-descriptions.server";
import { getModels } from "../db/campaigns.server";
import {
	type DescribeDeps,
	describeImage,
	prepareImage,
	writeProfile,
} from "./describe.server";

/**
 * Glue between the library (D1 and R2) and the vision model: which bytes to
 * show it, what context goes along, and where answers are saved.
 */

interface Keys {
	openrouterKey: string;
	images: ImagesBinding | null;
}

async function describeDeps(db: D1Database, keys: Keys): Promise<DescribeDeps> {
	const { visionModel } = await getModels(db);
	return {
		openrouterKey: keys.openrouterKey,
		model: visionModel || "google/gemini-3.8-flash",
		images: keys.images,
	};
}

/** The bytes a model can read: the original for browser images, else the preview image. */
async function readableBytes(
	bucket: R2Bucket,
	asset: {
		object_key: string;
		mime_type: string;
		preview_key: string | null;
		preview_mime_type: string | null;
	},
) {
	const raster = [
		"image/png",
		"image/jpeg",
		"image/webp",
		"image/gif",
		"image/avif",
	];
	const useOriginal = raster.includes(asset.mime_type) || !asset.preview_key;
	const key = useOriginal ? asset.object_key : (asset.preview_key as string);
	const mime = useOriginal
		? asset.mime_type
		: (asset.preview_mime_type ?? "image/png");
	const object = await bucket.get(key);
	if (!object) return null;
	return { bytes: new Uint8Array(await object.arrayBuffer()), mime };
}

export async function describeAsset(
	db: D1Database,
	bucket: R2Bucket,
	assetId: string,
	keys: Keys,
): Promise<
	Result<{ label: string; description: AssetDescription; model: string }>
> {
	const asset = await repo.getDescribeAsset(db, assetId);
	if (!asset) return fail("not_found", "File not found.");
	const game = await repo.getDescribeGame(db, asset.game_id);
	if (!game) return fail("not_found", "Game not found.");
	const file = await readableBytes(bucket, asset);
	if (!file) return fail("not_found", "The stored file is missing.");
	const [profile, described] = await Promise.all([
		repo.getProfile(db, game.id),
		repo.describedAssets(db, game.id),
	]);
	return describeImage(
		await describeDeps(db, keys),
		{
			name: game.name,
			provider: game.provider,
			profile: profile?.profile ?? null,
			described: described
				.filter((d) => d.id !== assetId)
				.map((d) => ({
					file: d.original_filename,
					role: d.description.role,
					subject: d.description.subject,
				})),
		},
		{
			filename: asset.original_filename,
			width: asset.width,
			height: asset.height,
			...file,
		},
	);
}

/**
 * Backfill: describes an asset that has no description and saves the answer
 * as it is (source "ai"). Already described assets are left alone.
 */
export async function backgroundDescribe(
	db: D1Database,
	bucket: R2Bucket,
	assetId: string,
	editor: string,
	keys: Keys,
): Promise<Result<{ skipped: boolean }>> {
	const asset = await repo.getDescribeAsset(db, assetId);
	if (!asset) return fail("not_found", "File not found.");
	if (asset.described) return ok({ skipped: true });
	const answer = await describeAsset(db, bucket, assetId, keys);
	if (!answer.ok) return answer;
	const saved = await repo.saveDescriptions(
		db,
		asset.game_id,
		[
			{
				assetId,
				description: answer.value.description,
				source: "ai",
				model: answer.value.model,
			},
		],
		editor,
	);
	return saved.ok ? ok({ skipped: false }) : saved;
}

/**
 * Upload: describes a new file and saves the answer at once (source "ai"),
 * so nothing is lost when the person leaves before checking it. Their
 * corrections are saved over it (source "edit"). Returns the answer for
 * the review card.
 */
export async function describeAndSave(
	db: D1Database,
	bucket: R2Bucket,
	assetId: string,
	editor: string,
	keys: Keys,
): Promise<
	Result<{ label: string; description: AssetDescription; model: string }>
> {
	const asset = await repo.getDescribeAsset(db, assetId);
	if (!asset) return fail("not_found", "File not found.");
	const answer = await describeAsset(db, bucket, assetId, keys);
	if (!answer.ok) return answer;
	const saved = await repo.saveDescriptions(
		db,
		asset.game_id,
		[
			{
				assetId,
				label: answer.value.label,
				description: answer.value.description,
				source: "ai",
				model: answer.value.model,
			},
		],
		editor,
	);
	return saved.ok ? answer : saved;
}

/**
 * After uploads: writes the game's profile when it has none (which also
 * builds its manifest), else rebuilds the manifest from what is described.
 */
export async function finishGame(
	db: D1Database,
	bucket: R2Bucket,
	gameId: string,
	editor: string,
	keys: Keys,
): Promise<Result<{ version: number | null; wroteProfile: boolean }>> {
	const profile = await repo.getProfile(db, gameId);
	if (!profile) {
		const described = await repo.describedAssets(db, gameId);
		if (described.length === 0)
			return ok({ version: null, wroteProfile: false });
		const written = await generateProfile(db, bucket, gameId, editor, keys);
		return written.ok
			? ok({ version: written.value.version, wroteProfile: true })
			: written;
	}
	const built = await repo.materializeManifest(db, gameId, editor);
	return built.ok
		? ok({ version: built.value.version, wroteProfile: false })
		: built;
}

/** Picks the images that best show the game's look: logo, world, heroes. */
function keyAssets(
	described: Awaited<ReturnType<typeof repo.describedAssets>>,
) {
	const pick = (roles: string[], n: number) =>
		described.filter((d) => roles.includes(d.description.role)).slice(0, n);
	return [
		...pick(["logo"], 1),
		...pick(["background", "key_art"], 1),
		...pick(["character"], 1),
		...pick(["symbol"], 1),
	];
}

/** Writes and saves the game's profile, then rebuilds its manifest. */
export async function generateProfile(
	db: D1Database,
	bucket: R2Bucket,
	gameId: string,
	editor: string,
	keys: Keys,
): Promise<Result<{ version: number | null }>> {
	const game = await repo.getDescribeGame(db, gameId);
	if (!game) return fail("not_found", "Game not found.");
	const described = await repo.describedAssets(db, gameId);
	if (described.length === 0)
		return fail(
			"validation",
			"Describe at least one of the game's images before writing its profile.",
		);
	const images: string[] = [];
	for (const a of keyAssets(described)) {
		const file = await readableBytes(bucket, a);
		const prepared = file
			? await prepareImage(file.bytes, file.mime, keys.images)
			: null;
		if (prepared) images.push(prepared.url);
	}
	const deps = await describeDeps(db, keys);
	const facts = await repo.getGameFacts(db, gameId);
	const written = await writeProfile(
		deps,
		{ name: game.name, provider: game.provider },
		described.map((d) => ({
			file: d.original_filename,
			role: d.description.role,
			subject: d.description.subject,
			description: d.description.description,
		})),
		images,
		factsForPrompt(facts),
	);
	if (!written.ok) return written;
	// The pack's facts win over the model's guesses (mechanic, features, max
	// win, paytable), as at import.
	const merged = gameProfile.safeParse(
		mergeProfileFacts(written.value.profile, facts),
	);
	const current = await repo.getProfile(db, gameId);
	const saved = await repo.saveProfile(
		db,
		{
			gameId,
			revision: current?.revision ?? null,
			profile: merged.success ? merged.data : written.value.profile,
			source: "ai",
			model: written.value.model,
		},
		editor,
	);
	if (!saved.ok) return saved;
	return repo.materializeManifest(db, gameId, editor);
}

/**
 * Writes profiles for imported games that have none yet: a package import
 * stores the game's facts and image descriptions but no profile. A few per
 * run, oldest import first, so the cron stays well inside its time limit.
 */
export async function writeMissingProfiles(
	db: D1Database,
	bucket: R2Bucket,
	keys: Keys,
	limit = 2,
): Promise<{ gameId: string; ok: boolean; message?: string }[]> {
	if (!keys.openrouterKey) return [];
	const outcomes: { gameId: string; ok: boolean; message?: string }[] = [];
	for (const gameId of await repo.gamesMissingProfile(db, limit)) {
		const written = await generateProfile(
			db,
			bucket,
			gameId,
			"automatic",
			keys,
		);
		outcomes.push(
			written.ok
				? { gameId, ok: true }
				: { gameId, ok: false, message: written.message },
		);
	}
	return outcomes;
}
