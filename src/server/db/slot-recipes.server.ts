import {
	type ManifestSlot,
	manifestSlot,
	slotProblems,
} from "#/features/manifest/schema";
import { CONFLICT_MESSAGE, fail, ok, type Result } from "#/lib/result";
import { approvedManifest } from "./campaigns.server";
import { nowIso } from "./util.server";

/**
 * Each game's own slot recipe: how its video reels are made. Edited on the
 * game's Ad manifest page; read when a campaign's slot production starts.
 */

export async function getSlotRecipe(
	db: D1Database,
	gameId: string,
): Promise<{ recipe: ManifestSlot; revision: number } | null> {
	const row = await db
		.prepare("SELECT body, revision FROM game_slot_recipes WHERE game_id = ?")
		.bind(gameId)
		.first<{ body: string; revision: number }>();
	if (!row) return null;
	const parsed = manifestSlot.safeParse(JSON.parse(row.body));
	return parsed.success
		? { recipe: parsed.data, revision: row.revision }
		: null;
}

/**
 * Saves the recipe after checking it against the game's approved manifest.
 * `revision` is the one the person saw (0 for a game without a recipe), so
 * two people editing at once don't overwrite each other.
 */
export async function saveSlotRecipe(
	db: D1Database,
	input: { gameId: string; revision: number; recipe: ManifestSlot },
	editor: string,
): Promise<Result> {
	const manifest = await approvedManifest(db, input.gameId);
	if (!manifest)
		return fail("validation", "The game's images aren't described yet.");
	const problems = slotProblems(input.recipe, manifest.body);
	if (problems.length) return fail("validation", problems.join(" "), problems);
	const body = JSON.stringify(input.recipe);
	const now = nowIso();
	const result =
		input.revision === 0
			? await db
					.prepare(
						`INSERT INTO game_slot_recipes (game_id, body, revision, created_at, updated_at, updated_by)
						VALUES (?, ?, 1, ?, ?, ?) ON CONFLICT (game_id) DO NOTHING`,
					)
					.bind(input.gameId, body, now, now, editor)
					.run()
			: await db
					.prepare(
						`UPDATE game_slot_recipes SET body = ?, revision = revision + 1, updated_at = ?, updated_by = ?
						WHERE game_id = ? AND revision = ?`,
					)
					.bind(body, now, editor, input.gameId, input.revision)
					.run();
	return result.meta.changes === 1 ? ok() : fail("conflict", CONFLICT_MESSAGE);
}

/** Back to the recipe worked out from the game's assets. */
export async function clearSlotRecipe(
	db: D1Database,
	gameId: string,
): Promise<Result> {
	await db
		.prepare("DELETE FROM game_slot_recipes WHERE game_id = ?")
		.bind(gameId)
		.run();
	return ok();
}
